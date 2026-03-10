import { App, TAbstractFile, TFile, TFolder, Vault } from 'obsidian';
import { FileUtils } from '../utils/file-utils';
import { QueueManager } from './queue-manager';

/**
 * PDF 文件监听器
 */
export class PDFWatcher {
  private app: App;
  private queueManager: QueueManager;
  private watchDirs: string[];
  private isEnabled: boolean = false;
  private fileEventRefs: any[] = [];
  private recentlyQueued: Map<string, number> = new Map();
  private readonly queueDebounceMs: number = 3000;

  constructor(app: App, queueManager: QueueManager, watchDirs: string[] = ['attachments/']) {
    this.app = app;
    this.queueManager = queueManager;
    this.watchDirs = watchDirs.filter(dir => dir.trim() !== '');
  }

  /**
   * 启动监听器
   */
  start(): void {
    if (this.isEnabled) return;
    
    // 注册文件系统事件监听
    this.fileEventRefs.push(this.app.vault.on('create', this.handleFileCreate.bind(this)));
    this.fileEventRefs.push(this.app.vault.on('rename', this.handleFileRename.bind(this)));
    this.fileEventRefs.push(this.app.vault.on('modify', this.handleFileModify.bind(this)));
    
    this.isEnabled = true;
    console.log('PDF 监听器已启动');
  }

  /**
   * 停止监听器
   */
  stop(): void {
    if (!this.isEnabled) return;
    
    if (this.fileEventRefs.length > 0) {
      this.fileEventRefs.forEach(ref => this.app.vault.offref(ref));
      this.fileEventRefs = [];
    }
    
    this.isEnabled = false;
    console.log('PDF 监听器已停止');
  }

  /**
   * 处理文件创建事件
   */
  private async handleFileCreate(file: TAbstractFile): Promise<void> {
    await this.enqueueIfEligible(file, 'create');
  }

  /**
   * 处理文件重命名事件
   */
  private async handleFileRename(file: TAbstractFile, oldPath: string): Promise<void> {
    if (!(file instanceof TFile)) return;
    
    // 检查是否为支持的文件类型
    if (!FileUtils.isSupportedFile(file.name)) return;
    
    // 检查是否在监听目录中
    if (!this.isInWatchDirectory(file.path)) return;
    
    // 如果文件之前不在监听目录中，现在在了，则添加到队列
    if (!this.isInWatchDirectory(oldPath)) {
      console.log(`PDF 文件移动到监听目录: ${file.path}`);
      await this.enqueueIfEligible(file, 'rename');
    }
  }

  /**
   * 处理文件修改事件
   * 说明：某些上传流程会先创建空文件，再写入内容；仅监听 create 会错过实际可处理时机。
   */
  private async handleFileModify(file: TAbstractFile): Promise<void> {
    await this.enqueueIfEligible(file, 'modify');
  }

  /**
   * 在满足条件时将文件加入处理队列
   */
  private async enqueueIfEligible(file: TAbstractFile, trigger: 'create' | 'rename' | 'modify'): Promise<void> {
    if (!(file instanceof TFile)) return;

    // 检查是否为支持的文件类型
    if (!FileUtils.isSupportedFile(file.name)) return;

    // 检查是否在监听目录中
    if (!this.isInWatchDirectory(file.path)) return;

    // create/modify 期间可能拿到未写完文件，先跳过并等待后续 modify 重试
    if (!FileUtils.isValidFileSize(file.stat.size)) {
      if (trigger !== 'modify') {
        console.warn(`PDF 文件尚未写入完成，等待后续事件: ${file.path} (size=${file.stat.size})`);
      }
      return;
    }

    // 轻量去重，避免 create+modify 高频重复入队
    if (this.isRecentlyQueued(file.path)) {
      return;
    }

    console.log(`检测到 PDF 文件(${trigger}): ${file.path}`);
    this.markQueued(file.path);
    await this.queueManager.addTask(file);
  }

  private isRecentlyQueued(path: string): boolean {
    const lastQueuedAt = this.recentlyQueued.get(path);
    if (!lastQueuedAt) return false;
    return Date.now() - lastQueuedAt < this.queueDebounceMs;
  }

  private markQueued(path: string): void {
    this.recentlyQueued.set(path, Date.now());

    // 清理过期记录，避免 map 长期增长
    const now = Date.now();
    for (const [key, timestamp] of this.recentlyQueued.entries()) {
      if (now - timestamp > this.queueDebounceMs * 4) {
        this.recentlyQueued.delete(key);
      }
    }
  }

  /**
   * 检查文件是否在监听目录中
   */
  private isInWatchDirectory(filePath: string): boolean {
    if (this.watchDirs.length === 0) return true;
    
    return this.watchDirs.some(dir => {
      // 确保目录路径以斜杠结尾进行准确匹配
      const normalizedDir = dir.endsWith('/') ? dir : dir + '/';
      return filePath.startsWith(normalizedDir);
    });
  }

  /**
   * 手动处理指定目录中的所有 PDF 文件
   */
  async processDirectory(dirPath: string): Promise<void> {
    try {
      const files = await this.getAllPDFFiles(dirPath);
      
      if (files.length === 0) {
        console.log(`目录中没有找到 PDF 文件: ${dirPath}`);
        return;
      }
      
      console.log(`开始处理目录中的 ${files.length} 个 PDF 文件: ${dirPath}`);
      
      // 逐个添加到队列
      for (const file of files) {
        await this.queueManager.addTask(file);
      }
      
    } catch (error) {
      console.error(`处理目录失败 ${dirPath}:`, error);
      throw error;
    }
  }

  /**
   * 获取目录中的所有 PDF 文件
   */
  private async getAllPDFFiles(dirPath: string): Promise<TFile[]> {
    const folder = this.app.vault.getAbstractFileByPath(dirPath);
    if (!folder || !(folder instanceof TFolder)) {
      throw new Error(`目录不存在或不是文件夹: ${dirPath}`);
    }
    
    const pdfFiles: TFile[] = [];
    
    Vault.recurseChildren(folder, (file: TAbstractFile) => {
      if (file instanceof TFile && FileUtils.isSupportedFile(file.name)) {
        pdfFiles.push(file);
      }
    });
    
    return pdfFiles;
  }

  /**
   * 处理单个文件
   */
  async processSingleFile(filePath: string): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(filePath);
    
    if (!file || !(file instanceof TFile)) {
      throw new Error(`文件不存在或不是有效文件: ${filePath}`);
    }
    
    if (!FileUtils.isSupportedFile(file.name)) {
      throw new Error(`不支持的文件类型: ${file.name}`);
    }
    
    await this.queueManager.addTask(file);
  }

  /**
   * 设置监听目录
   */
  setWatchDirectories(dirs: string[]): void {
    this.watchDirs = dirs.filter(dir => dir.trim() !== '');
  }

  /**
   * 获取当前监听状态
   */
  getStatus(): {
    isEnabled: boolean;
    watchDirs: string[];
  } {
    return {
      isEnabled: this.isEnabled,
      watchDirs: [...this.watchDirs]
    };
  }
}
