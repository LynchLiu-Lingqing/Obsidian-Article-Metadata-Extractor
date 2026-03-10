import { App, TFile } from 'obsidian';
import { PersistedProcessingQueue, PersistedProcessingTask, ProcessingQueue, ProcessingTask } from '../types';
import { ParseProgressTracker, ParseStatus } from '../ui/progress-notifier';
import { FileUtils, NotificationUtils } from '../utils/file-utils';
import { VaultUtils } from '../utils/vault-utils';
import { t } from '../i18n';

export interface QueueManagerOptions {
  taskHandler?: (pdfPath: string) => Promise<void>;
  onQueueChanged?: (state: PersistedProcessingQueue) => void;
  initialState?: PersistedProcessingQueue;
  onDuplicateTask?: (payload: { incomingPath: string; existingTask: ProcessingTask }) => Promise<'skip' | 'reprocess'>;
}

/**
 * 任务队列管理器
 */
export class QueueManager {
  private app: App;
  private vaultUtils: VaultUtils;
  private queue: ProcessingQueue;
  private processingTasks: Set<string> = new Set();
  private maxConcurrent: number;
  private rateLimit: number; // requests per second
  private lastRequestTime: number = 0;
  private taskHandler?: (pdfPath: string) => Promise<void>;
  private onQueueChanged?: (state: PersistedProcessingQueue) => void;
  private onDuplicateTask?: (payload: { incomingPath: string; existingTask: ProcessingTask }) => Promise<'skip' | 'reprocess'>;

  constructor(
    app: App,
    maxConcurrent: number = 2,
    rateLimit: number = 1.5,
    options?: QueueManagerOptions
  ) {
    this.app = app;
    this.vaultUtils = new VaultUtils(app);
    this.maxConcurrent = maxConcurrent;
    this.rateLimit = rateLimit;
    this.taskHandler = options?.taskHandler;
    this.onQueueChanged = options?.onQueueChanged;
    this.onDuplicateTask = options?.onDuplicateTask;
    
    this.queue = {
      pending: [],
      processing: [],
      completed: [],
      failed: []
    };

    if (options?.initialState) {
      this.restoreQueue(options.initialState);
    }
  }

  /**
   * 添加任务到队列
   */
  async addTask(pdfFile: TFile): Promise<void> {
    try {
      // 检查文件是否已经在处理中
      if (this.processingTasks.has(pdfFile.path)) {
        console.log(`文件已在处理队列中: ${pdfFile.path}`);
        return;
      }

      // 计算文件哈希用于去重
      const fileContent = await this.vaultUtils.readFile(pdfFile);
      const hash = await FileUtils.calculateFileHash(new File([fileContent], pdfFile.name));
      
      // 检查是否已存在相同哈希的任务
      const existingTask = this.findTaskByHash(hash);
      if (existingTask) {
        const duplicateDecision = await this.handleDuplicateTask(pdfFile.path, existingTask);
        if (duplicateDecision === 'skip') {
          console.log(`发现重复文件，按用户策略跳过: ${pdfFile.path}`);
          return;
        }
        this.removeTaskById(existingTask.id);
      }

      // 创建新任务
      const task: ProcessingTask = {
        id: this.generateTaskId(),
        pdfPath: pdfFile.path,
        pdfHash: hash,
        addedAt: new Date(),
        status: 'pending',
        retryCount: 0
      };

      this.queue.pending.push(task);
      this.processingTasks.add(pdfFile.path);
      this.emitQueueChange();
      
      NotificationUtils.showInfo(t('queue_added', { name: pdfFile.name }));
      
      // 尝试开始处理
      void this.processNext();
    } catch (error) {
      NotificationUtils.showError(t('queue_add_failed', { message: error.message }));
    }
  }

  /**
   * 处理下一个任务
   */
  private async processNext(): Promise<void> {
    // 检查并发限制
    if (this.queue.processing.length >= this.maxConcurrent) {
      return;
    }

    // 获取下一个待处理任务
    const nextTask = this.queue.pending.shift();
    if (!nextTask) {
      return;
    }

    // 应用速率限制
    const now = Date.now();
    const timeSinceLastRequest = now - this.lastRequestTime;
    const minInterval = 1000 / this.rateLimit;
    
    if (timeSinceLastRequest < minInterval) {
      const delay = minInterval - timeSinceLastRequest;
      setTimeout(() => {
        void this.processTask(nextTask);
      }, delay);
    } else {
      await this.processTask(nextTask);
    }
  }

  /**
   * 处理单个任务
   */
  private async processTask(task: ProcessingTask): Promise<void> {
    this.lastRequestTime = Date.now();
    task.status = 'processing';
    this.queue.processing.push(task);
    
    // 创建进度跟踪器
    const fileName = task.pdfPath.split('/').pop() || task.pdfPath;
    const progressTracker = new ParseProgressTracker(fileName);

    try {
      progressTracker.updateStatus(ParseStatus.EXTRACTING, t('progress_extracting_pdf'));

      if (this.taskHandler) {
        await this.taskHandler(task.pdfPath);
      } else {
        // 保底行为：若未注入处理器，不阻塞队列但给出告警
        console.warn(`任务处理器未注册，跳过实际处理: ${task.pdfPath}`);
      }
      
      progressTracker.updateStatus(ParseStatus.COMPLETED, t('progress_done'));
      task.status = 'completed';
      task.processedAt = new Date();
      
      // 移动任务到完成队列
      const index = this.queue.processing.findIndex(t => t.id === task.id);
      if (index !== -1) {
        this.queue.processing.splice(index, 1);
        this.queue.completed.push(task);
      }
      this.emitQueueChange();
      
      this.processingTasks.delete(task.pdfPath);
      progressTracker.showComplete(true);
      
    } catch (error) {
      task.status = 'failed';
      task.error = error.message;
      task.processedAt = new Date();
      
      // 移动任务到失败队列
      const index = this.queue.processing.findIndex(t => t.id === task.id);
      if (index !== -1) {
        this.queue.processing.splice(index, 1);
        this.queue.failed.push(task);
      }
      this.emitQueueChange();
      
      this.processingTasks.delete(task.pdfPath);
      progressTracker.showError(t('queue_failed'), error as Error, t('queue_file_label', { path: task.pdfPath }));
    } finally {
      // 尝试处理下一个任务
      void this.processNext();
    }
  }

  /**
   * 重试失败的任务
   */
  async retryFailedTasks(): Promise<void> {
    const failedTasks = [...this.queue.failed];
    this.queue.failed = [];
    
    for (const task of failedTasks) {
      task.retryCount++;
      task.status = 'pending';
      task.error = undefined;
      this.queue.pending.push(task);
    }
    this.emitQueueChange();
    
    NotificationUtils.showInfo(t('queue_retry_enqueued', { count: failedTasks.length }));
    await this.processNext();
  }

  /**
   * 清空队列
   */
  clearQueue(): void {
    this.queue.pending = [];
    this.queue.processing = [];
    this.queue.completed = [];
    this.queue.failed = [];
    this.processingTasks.clear();
    this.emitQueueChange();
    NotificationUtils.showInfo(t('queue_cleared'));
  }

  /**
   * 获取队列状态
   */
  getQueueStatus(): {
    pending: number;
    processing: number;
    completed: number;
    failed: number;
    total: number;
  } {
    return {
      pending: this.queue.pending.length,
      processing: this.queue.processing.length,
      completed: this.queue.completed.length,
      failed: this.queue.failed.length,
      total: this.queue.pending.length + this.queue.processing.length + 
             this.queue.completed.length + this.queue.failed.length
    };
  }

  /**
   * 获取可用于 UI 展示的完整队列快照
   */
  getQueueSnapshot(): ProcessingQueue {
    return {
      pending: [...this.queue.pending],
      processing: [...this.queue.processing],
      completed: [...this.queue.completed],
      failed: [...this.queue.failed]
    };
  }

  /**
   * 获取可持久化的队列状态
   */
  getPersistedState(): PersistedProcessingQueue {
    return {
      pending: this.queue.pending.map(task => this.toPersistedTask(task)),
      processing: this.queue.processing.map(task => this.toPersistedTask(task)),
      completed: this.queue.completed.map(task => this.toPersistedTask(task)),
      failed: this.queue.failed.map(task => this.toPersistedTask(task))
    };
  }

  /**
   * 根据哈希查找任务
   */
  private findTaskByHash(hash: string): ProcessingTask | undefined {
    const allTasks = [
      ...this.queue.pending,
      ...this.queue.processing,
      ...this.queue.completed,
      ...this.queue.failed
    ];
    return allTasks.find(task => task.pdfHash === hash);
  }

  private async handleDuplicateTask(incomingPath: string, existingTask: ProcessingTask): Promise<'skip' | 'reprocess'> {
    // 正在进行中的任务不允许重复排队，避免并发覆盖
    if (existingTask.status === 'pending' || existingTask.status === 'processing') {
      return 'skip';
    }

    if (this.onDuplicateTask) {
      try {
        return await this.onDuplicateTask({ incomingPath, existingTask });
      } catch (error) {
        console.warn('重复任务回调失败，默认跳过:', error);
      }
    }

    // 已完成任务默认跳过，避免插件重启或目录重扫时重复识别同一 PDF。
    if (existingTask.status === 'completed') {
      return 'skip';
    }

    NotificationUtils.showInfo(t('queue_duplicate_reprocessed', {
      name: incomingPath.split('/').pop() || incomingPath
    }));
    return 'reprocess';
  }

  private removeTaskById(taskId: string): void {
    this.queue.pending = this.queue.pending.filter(task => task.id !== taskId);
    this.queue.processing = this.queue.processing.filter(task => task.id !== taskId);
    this.queue.completed = this.queue.completed.filter(task => task.id !== taskId);
    this.queue.failed = this.queue.failed.filter(task => task.id !== taskId);
  }

  /**
   * 生成唯一任务ID
   */
  private generateTaskId(): string {
    return `task_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * 设置并发数量
   */
  setMaxConcurrent(max: number): void {
    this.maxConcurrent = max;
  }

  /**
   * 设置速率限制
   */
  setRateLimit(rate: number): void {
    this.rateLimit = rate;
  }

  private emitQueueChange(): void {
    if (!this.onQueueChanged) return;
    this.onQueueChanged(this.getPersistedState());
  }

  private restoreQueue(state: PersistedProcessingQueue): void {
    this.queue.pending = (state.pending ?? []).map(task => this.fromPersistedTask(task));
    this.queue.processing = (state.processing ?? []).map(task => this.fromPersistedTask(task));
    this.queue.completed = (state.completed ?? []).map(task => this.fromPersistedTask(task));
    this.queue.failed = (state.failed ?? []).map(task => this.fromPersistedTask(task));

    // 恢复后将处理中任务回收至待处理，避免插件重启后任务悬空
    if (this.queue.processing.length > 0) {
      const recovered = this.queue.processing.map(task => ({
        ...task,
        status: 'pending' as const
      }));
      this.queue.pending.unshift(...recovered);
      this.queue.processing = [];
    }

    this.processingTasks = new Set(
      [...this.queue.pending, ...this.queue.processing].map(task => task.pdfPath)
    );
  }

  private toPersistedTask(task: ProcessingTask): PersistedProcessingTask {
    return {
      id: task.id,
      pdfPath: task.pdfPath,
      pdfHash: task.pdfHash,
      addedAt: task.addedAt.toISOString(),
      status: task.status,
      retryCount: task.retryCount,
      error: task.error,
      processedAt: task.processedAt?.toISOString()
    };
  }

  private fromPersistedTask(task: PersistedProcessingTask): ProcessingTask {
    return {
      id: task.id,
      pdfPath: task.pdfPath,
      pdfHash: task.pdfHash,
      addedAt: new Date(task.addedAt),
      status: task.status,
      retryCount: task.retryCount,
      error: task.error,
      processedAt: task.processedAt ? new Date(task.processedAt) : undefined
    };
  }
}
