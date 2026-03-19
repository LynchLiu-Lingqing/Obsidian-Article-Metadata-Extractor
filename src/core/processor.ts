import { App } from 'obsidian';
import {
  PersistedProcessedFileRecord,
  PersistedProcessingQueue,
  PluginSettings,
  ProcessingQueue,
  ProcessingTask
} from '../types';
import { ParseProgressTracker, ParseStatus } from '../ui/progress-notifier';
import { PDFWatcher } from './pdf-watcher';
import { QueueManager } from './queue-manager';
import { t } from '../i18n';

/**
 * 核心处理器 - 协调各个组件
 */
export class CoreProcessor {
  private app: App;
  private settings: PluginSettings;
  private queueManager: QueueManager;
  private pdfWatcher: PDFWatcher;
  private isInitialized: boolean = false;

  constructor(
    app: App,
    settings: PluginSettings,
    taskHandler?: (pdfPath: string) => Promise<void>,
    onQueueChanged?: (state: PersistedProcessingQueue) => void,
    initialQueueState?: PersistedProcessingQueue,
    initialProcessedFiles?: PersistedProcessedFileRecord[],
    onDuplicateTask?: (payload: { incomingPath: string; existingTask: ProcessingTask }) => Promise<'skip' | 'reprocess'>
  ) {
    this.app = app;
    this.settings = settings;
    
    // 初始化队列管理器
    this.queueManager = new QueueManager(
      app,
      settings.maxConcurrent,
      settings.rateLimit,
      {
        taskHandler,
        onQueueChanged,
        initialState: initialQueueState,
        initialProcessedFiles,
        onDuplicateTask
      }
    );
    
    // 初始化 PDF 监听器
    this.pdfWatcher = new PDFWatcher(
      app,
      this.queueManager,
      settings.ingestWatchDirs
    );
  }

  /**
   * 初始化核心处理器
   */
  async initialize(): Promise<void> {
    if (this.isInitialized) return;
    
    try {
      // 启动 PDF 监听器
      this.pdfWatcher.start();
      
      this.isInitialized = true;
      console.log('核心处理器初始化完成');
    } catch (error) {
      console.error('核心处理器初始化失败:', error);
      throw error;
    }
  }

  /**
   * 销毁核心处理器
   */
  destroy(): void {
    if (!this.isInitialized) return;
    
    try {
      // 停止 PDF 监听器
      this.pdfWatcher.stop();
      
      this.isInitialized = false;
      console.log('核心处理器已销毁');
    } catch (error) {
      console.error('核心处理器销毁失败:', error);
    }
  }

  /**
   * 更新设置
   */
  updateSettings(newSettings: PluginSettings): void {
    this.settings = newSettings;
    
    // 更新队列管理器配置
    this.queueManager.setMaxConcurrent(newSettings.maxConcurrent);
    this.queueManager.setRateLimit(newSettings.rateLimit);
    
    // 更新 PDF 监听器配置
    this.pdfWatcher.setWatchDirectories(newSettings.ingestWatchDirs);
  }

  /**
   * 获取队列管理器
   */
  getQueueManager(): QueueManager {
    return this.queueManager;
  }

  /**
   * 获取 PDF 监听器
   */
  getPDFWatcher(): PDFWatcher {
    return this.pdfWatcher;
  }

  /**
   * 获取当前状态
   */
  getStatus(): {
    isInitialized: boolean;
    queueStatus: any;
    watcherStatus: any;
  } {
    return {
      isInitialized: this.isInitialized,
      queueStatus: this.queueManager.getQueueStatus(),
      watcherStatus: this.pdfWatcher.getStatus()
    };
  }

  getQueueSnapshot(): ProcessingQueue {
    return this.queueManager.getQueueSnapshot();
  }

  getQueuePersistedState(): PersistedProcessingQueue {
    return this.queueManager.getPersistedState();
  }

  getProcessedFilePersistedState(): PersistedProcessedFileRecord[] {
    return this.queueManager.getPersistedProcessedFiles();
  }

  /**
   * 处理单个文件
   */
  async processFile(filePath: string): Promise<void> {
    const fileName = filePath.split('/').pop() || filePath;
    const progressTracker = new ParseProgressTracker(fileName);
    
    try {
      progressTracker.updateStatus(ParseStatus.EXTRACTING, t('progress_extracting_pdf'));
      await this.pdfWatcher.processSingleFile(filePath);
      progressTracker.showComplete(true);
    } catch (error) {
      progressTracker.showError(t('queue_failed'), error as Error);
      throw error;
    }
  }

  /**
   * 处理目录
   */
  async processDirectory(dirPath: string): Promise<void> {
    const dirName = dirPath.split('/').pop() || dirPath;
    const progressTracker = new ParseProgressTracker(`${dirName}/`);
    
    try {
      progressTracker.updateStatus(ParseStatus.INITIALIZING, t('progress_scanning_directory'));
      await this.pdfWatcher.processDirectory(dirPath);
      progressTracker.showComplete(true, t('progress_directory_done'));
    } catch (error) {
      progressTracker.showError(t('progress_directory_failed'), error as Error, `路径: ${dirPath}`);
      throw error;
    }
  }

  /**
   * 重试失败任务
   */
  async retryFailedTasks(): Promise<void> {
    await this.queueManager.retryFailedTasks();
  }

  /**
   * 清空队列
   */
  clearQueue(): void {
    this.queueManager.clearQueue();
  }
}
