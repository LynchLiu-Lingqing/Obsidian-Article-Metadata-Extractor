import { App, TFile } from 'obsidian';
import {
  PersistedProcessedFileRecord,
  PersistedProcessingQueue,
  PersistedProcessingTask,
  ProcessingQueue,
  ProcessingTask
} from '../types';
import { ParseProgressTracker, ParseStatus } from '../ui/progress-notifier';
import { FileUtils, NotificationUtils } from '../utils/file-utils';
import { VaultUtils } from '../utils/vault-utils';
import { t } from '../i18n';

export interface QueueManagerOptions {
  taskHandler?: (pdfPath: string) => Promise<void>;
  onQueueChanged?: (state: PersistedProcessingQueue) => void;
  initialState?: PersistedProcessingQueue;
  initialProcessedFiles?: PersistedProcessedFileRecord[];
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
  private processedFiles: PersistedProcessedFileRecord[] = [];
  private processedFileByPath: Map<string, PersistedProcessedFileRecord> = new Map();
  private processedFileByHash: Map<string, PersistedProcessedFileRecord> = new Map();
  private readonly recentCompletedLimit = 20;
  private readonly processedFileLimit = 2000;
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

    if (options?.initialProcessedFiles) {
      this.restoreProcessedFiles(options.initialProcessedFiles);
    } else if (options?.initialState?.completed?.length) {
      this.restoreProcessedFiles(
        options.initialState.completed
          .filter((task) => !!task.pdfHash)
          .map((task) => ({
            pdfPath: task.pdfPath,
            pdfHash: task.pdfHash,
            fileSize: task.fileSize,
            fileMtime: task.fileMtime,
            processedAt: task.processedAt || task.addedAt
          }))
      );
    }
  }

  /**
   * 添加任务到队列
   */
  async addTask(pdfFile: TFile): Promise<void> {
    try {
      if (this.processingTasks.has(pdfFile.path)) {
        return;
      }

      const processedByPath = this.processedFileByPath.get(pdfFile.path);
      if (this.isSameFileSnapshot(pdfFile, processedByPath)) {
        return;
      }

      const fileContent = await this.vaultUtils.readFile(pdfFile);
      const hash = await FileUtils.calculateFileHash(new File([fileContent], pdfFile.name));

      const activeTask = this.findActiveTaskByHash(hash);
      if (activeTask) {
        const duplicateDecision = await this.handleDuplicateTask(pdfFile.path, activeTask);
        if (duplicateDecision === 'skip') {
          return;
        }
      }

      if (this.processedFileByHash.has(hash)) {
        return;
      }

      const task: ProcessingTask = {
        id: this.generateTaskId(),
        pdfPath: pdfFile.path,
        pdfHash: hash,
        fileSize: pdfFile.stat?.size,
        fileMtime: pdfFile.stat?.mtime,
        addedAt: new Date(),
        status: 'pending',
        retryCount: 0
      };

      this.queue.pending.push(task);
      this.processingTasks.add(pdfFile.path);
      this.emitQueueChange();

      NotificationUtils.showInfo(t('queue_added', { name: pdfFile.name }));
      void this.processNext();
    } catch (error) {
      NotificationUtils.showError(t('queue_add_failed', { message: error.message }));
    }
  }

  /**
   * 处理下一个任务
   */
  private async processNext(): Promise<void> {
    if (this.queue.processing.length >= this.maxConcurrent) {
      return;
    }

    const nextTask = this.queue.pending.shift();
    if (!nextTask) {
      return;
    }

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

    const fileName = task.pdfPath.split('/').pop() || task.pdfPath;
    const progressTracker = new ParseProgressTracker(fileName);

    try {
      progressTracker.updateStatus(ParseStatus.EXTRACTING, t('progress_extracting_pdf'));

      if (this.taskHandler) {
        await this.taskHandler(task.pdfPath);
      } else {
        console.warn(`任务处理器未注册，跳过实际处理: ${task.pdfPath}`);
      }

      progressTracker.updateStatus(ParseStatus.COMPLETED, t('progress_done'));
      task.status = 'completed';
      task.processedAt = new Date();
      this.rememberProcessedFile(task);

      const index = this.queue.processing.findIndex((currentTask) => currentTask.id === task.id);
      if (index !== -1) {
        this.queue.processing.splice(index, 1);
        this.queue.completed.push(task);
        if (this.queue.completed.length > this.recentCompletedLimit) {
          this.queue.completed = this.queue.completed.slice(-this.recentCompletedLimit);
        }
      }
      this.emitQueueChange();

      this.processingTasks.delete(task.pdfPath);
      progressTracker.showComplete(true);
    } catch (error) {
      task.status = 'failed';
      task.error = error.message;
      task.processedAt = new Date();

      const index = this.queue.processing.findIndex((currentTask) => currentTask.id === task.id);
      if (index !== -1) {
        this.queue.processing.splice(index, 1);
        this.queue.failed.push(task);
      }
      this.emitQueueChange();

      this.processingTasks.delete(task.pdfPath);
      progressTracker.showError(t('queue_failed'), error as Error, t('queue_file_label', { path: task.pdfPath }));
    } finally {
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
      this.processingTasks.add(task.pdfPath);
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
      total: this.queue.pending.length + this.queue.processing.length
        + this.queue.completed.length + this.queue.failed.length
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
      pending: this.queue.pending.map((task) => this.toPersistedTask(task)),
      processing: this.queue.processing.map((task) => this.toPersistedTask(task)),
      completed: this.queue.completed.map((task) => this.toPersistedTask(task)),
      failed: this.queue.failed.map((task) => this.toPersistedTask(task))
    };
  }

  getPersistedProcessedFiles(): PersistedProcessedFileRecord[] {
    return [...this.processedFiles];
  }

  private findActiveTaskByHash(hash: string): ProcessingTask | undefined {
    return [...this.queue.pending, ...this.queue.processing].find((task) => task.pdfHash === hash);
  }

  private async handleDuplicateTask(incomingPath: string, existingTask: ProcessingTask): Promise<'skip' | 'reprocess'> {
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

    if (existingTask.status === 'completed') {
      return 'skip';
    }

    NotificationUtils.showInfo(t('queue_duplicate_reprocessed', {
      name: incomingPath.split('/').pop() || incomingPath
    }));
    return 'reprocess';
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
    this.queue.pending = (state.pending ?? []).map((task) => this.fromPersistedTask(task));
    this.queue.processing = (state.processing ?? []).map((task) => this.fromPersistedTask(task));
    this.queue.completed = (state.completed ?? []).map((task) => this.fromPersistedTask(task)).slice(-this.recentCompletedLimit);
    this.queue.failed = (state.failed ?? []).map((task) => this.fromPersistedTask(task));

    if (this.queue.processing.length > 0) {
      const recovered = this.queue.processing.map((task) => ({
        ...task,
        status: 'pending' as const
      }));
      this.queue.pending.unshift(...recovered);
      this.queue.processing = [];
    }

    this.processingTasks = new Set(
      [...this.queue.pending, ...this.queue.processing].map((task) => task.pdfPath)
    );
  }

  private restoreProcessedFiles(records: PersistedProcessedFileRecord[]): void {
    this.processedFiles = [...records]
      .sort((left, right) => new Date(left.processedAt).getTime() - new Date(right.processedAt).getTime())
      .slice(-this.processedFileLimit);
    this.rebuildProcessedFileIndexes();
  }

  private toPersistedTask(task: ProcessingTask): PersistedProcessingTask {
    return {
      id: task.id,
      pdfPath: task.pdfPath,
      pdfHash: task.pdfHash,
      fileSize: task.fileSize,
      fileMtime: task.fileMtime,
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
      fileSize: task.fileSize,
      fileMtime: task.fileMtime,
      addedAt: new Date(task.addedAt),
      status: task.status,
      retryCount: task.retryCount,
      error: task.error,
      processedAt: task.processedAt ? new Date(task.processedAt) : undefined
    };
  }

  private rememberProcessedFile(task: ProcessingTask): void {
    const processedAt = task.processedAt?.toISOString();
    if (!processedAt) {
      return;
    }

    this.processedFiles.push({
      pdfPath: task.pdfPath,
      pdfHash: task.pdfHash,
      fileSize: task.fileSize,
      fileMtime: task.fileMtime,
      processedAt
    });

    if (this.processedFiles.length > this.processedFileLimit) {
      this.processedFiles = this.processedFiles.slice(-this.processedFileLimit);
    }

    this.rebuildProcessedFileIndexes();
  }

  private isSameFileSnapshot(
    pdfFile: TFile,
    existingRecord?: PersistedProcessedFileRecord
  ): boolean {
    return !!existingRecord
      && existingRecord.pdfPath === pdfFile.path
      && typeof existingRecord.fileSize === 'number'
      && typeof existingRecord.fileMtime === 'number'
      && existingRecord.fileSize === pdfFile.stat?.size
      && existingRecord.fileMtime === pdfFile.stat?.mtime;
  }

  private rebuildProcessedFileIndexes(): void {
    this.processedFileByPath.clear();
    this.processedFileByHash.clear();

    for (const record of this.processedFiles) {
      const existingPathRecord = this.processedFileByPath.get(record.pdfPath);
      if (!existingPathRecord || this.isRecordNewer(record, existingPathRecord)) {
        this.processedFileByPath.set(record.pdfPath, record);
      }

      const existingHashRecord = this.processedFileByHash.get(record.pdfHash);
      if (!existingHashRecord || this.isRecordNewer(record, existingHashRecord)) {
        this.processedFileByHash.set(record.pdfHash, record);
      }
    }
  }

  private isRecordNewer(candidate: PersistedProcessedFileRecord, current: PersistedProcessedFileRecord): boolean {
    return new Date(candidate.processedAt).getTime() >= new Date(current.processedAt).getTime();
  }
}
