import { Notice } from 'obsidian';
import { t } from '../i18n';

/**
 * 解析进度通知器
 * 提供实时进度反馈和详细错误提示
 */
export class ProgressNotifier {
  private notices: Map<string, any> = new Map();
  private progressBars: Map<string, HTMLElement> = new Map();
  private statusMessages: Map<string, HTMLElement> = new Map();

  /**
   * 显示进度通知
   */
  showProgress(id: string, message: string, progress: number = 0): void {
    // 如果已存在通知，更新它
    if (this.notices.has(id)) {
      this.updateProgress(id, message, progress);
      return;
    }

    // 创建新的进度通知
    const noticeEl = this.createProgressNotice(message, progress);
    this.notices.set(id, noticeEl.notice);
    this.progressBars.set(id, noticeEl.progressBar);
    this.statusMessages.set(id, noticeEl.statusMessage);
  }

  /**
   * 更新进度
   */
  updateProgress(id: string, message: string, progress: number): void {
    const progressBar = this.progressBars.get(id);
    const statusMessage = this.statusMessages.get(id);
    
    if (progressBar && statusMessage) {
      progressBar.style.width = `${Math.min(100, Math.max(0, progress))}%`;
      statusMessage.textContent = message;
    }
  }

  /**
   * 显示完成通知
   */
  showComplete(id: string, message: string, isSuccess: boolean = true): void {
    const notice = this.notices.get(id);
    if (notice) {
      // 更新样式
      const container = notice.containerEl;
      if (isSuccess) {
        container.addClass('progress-success');
      } else {
        container.addClass('progress-error');
      }
      
      // 更新消息
      const statusMessage = this.statusMessages.get(id);
      if (statusMessage) {
        statusMessage.textContent = message;
      }
      
      // 移除进度条
      const progressBar = this.progressBars.get(id);
      if (progressBar && progressBar.parentElement) {
        progressBar.parentElement.remove();
      }
      
      // 3秒后自动关闭
      setTimeout(() => {
        this.hide(id);
      }, 3000);
    }
  }

  /**
   * 显示错误通知
   */
  showError(id: string, title: string, error: Error | string, details?: string): void {
    const notice = this.notices.get(id);
    if (notice) {
      this.hide(id);
    }

    // 创建错误通知
    const errorMessage = typeof error === 'string' ? error : (error?.message || t('progress_unknown_error'));
    const errorNotice = this.createErrorNotice(title, errorMessage, details);
    
    // 5秒后自动关闭
    setTimeout(() => {
      if (errorNotice && typeof errorNotice.hide === 'function') {
        errorNotice.hide();
      }
    }, 5000);
  }

  /**
   * 隐藏通知
   */
  hide(id: string): void {
    const notice = this.notices.get(id);
    if (notice) {
      notice.hide();
      this.notices.delete(id);
      this.progressBars.delete(id);
      this.statusMessages.delete(id);
    }
  }

  /**
   * 隐藏所有通知
   */
  hideAll(): void {
    this.notices.forEach(notice => notice.hide());
    this.notices.clear();
    this.progressBars.clear();
    this.statusMessages.clear();
  }

  /**
   * 创建进度通知元素
   */
  private createProgressNotice(message: string, progress: number): {
    notice: any;
    progressBar: HTMLElement;
    statusMessage: HTMLElement;
  } {
    const notice = new Notice('', 0); // 0表示不自动关闭
    const container = notice.containerEl;
    
    // 添加进度通知样式
    container.addClass('pdf-metadata-progress-notice');
    
    // 创建内容容器
    container.empty();
    const contentEl = container.createDiv('progress-content');
    
    // 状态消息
    const statusMessage = contentEl.createEl('div', {
      cls: 'progress-message',
      text: message
    });
    
    // 进度条容器
    const progressContainer = contentEl.createDiv('progress-bar-container');
    const progressBar = progressContainer.createDiv('progress-bar');
    progressBar.style.width = `${progress}%`;
    
    return {
      notice,
      progressBar,
      statusMessage
    };
  }

  /**
   * 创建错误通知
   */
  private createErrorNotice(title: string, message: string, details?: string): any {
    const notice = new Notice('', 0);
    const container = notice.containerEl;
    
    container.addClass('pdf-metadata-error-notice');
    container.empty();
    
    // 标题
    container.createEl('div', {
      cls: 'error-title',
      text: title
    });
    
    // 错误消息
    container.createEl('div', {
      cls: 'error-message',
      text: message
    });
    
    // 详细信息（如果有）
    if (details) {
      const detailsEl = container.createEl('div', {
        cls: 'error-details'
      });
      detailsEl.innerHTML = `<strong>${t('progress_error_details')}</strong> ${details}`;
    }
    
    // 关闭按钮
    const closeBtn = container.createEl('button', {
      cls: 'error-close-btn',
      text: t('progress_close')
    });
    closeBtn.onclick = () => notice.hide();
    
    return notice;
  }
}

/**
 * 全局进度通知器实例
 */
export const progressNotifier = new ProgressNotifier();

/**
 * 解析任务状态枚举
 */
export enum ParseStatus {
  INITIALIZING = 'initializing',
  EXTRACTING = 'extracting',
  FETCHING = 'fetching',
  MATCHING = 'matching',
  COMPLETED = 'completed',
  FAILED = 'failed'
}

/**
 * 解析进度跟踪器
 */
export class ParseProgressTracker {
  private taskId: string;
  private currentStatus: ParseStatus = ParseStatus.INITIALIZING;
  private currentStep: number = 0;
  private totalSteps: number = 4;
  private fileName: string;

  constructor(fileName: string) {
    this.taskId = `parse_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    this.fileName = fileName;
    
    // 显示初始进度
    this.updateProgress(t('progress_initializing'), 0);
  }

  /**
   * 更新解析状态
   */
  updateStatus(status: ParseStatus, stepMessage: string): void {
    this.currentStatus = status;
    this.currentStep++;
    
    const progress = (this.currentStep / this.totalSteps) * 100;
    this.updateProgress(stepMessage, progress);
  }

  /**
   * 更新进度显示
   */
  private updateProgress(message: string, progress: number): void {
    const displayMessage = `${this.fileName}: ${message}`;
    progressNotifier.updateProgress(this.taskId, displayMessage, progress);
  }

  /**
   * 显示完成状态
   */
  showComplete(isSuccess: boolean = true, message: string = ''): void {
    const finalMessage = message || (isSuccess ? t('progress_done') : t('progress_failed'));
    const displayMessage = `${this.fileName}: ${finalMessage}`;
    progressNotifier.showComplete(this.taskId, displayMessage, isSuccess);
  }

  /**
   * 显示错误
   */
  showError(title: string, error: Error | string, details?: string): void {
    const errorMessage = typeof error === 'string' ? error : error.message;
    progressNotifier.showError(
      `${this.fileName} - ${title}`,
      errorMessage,
      details || ''
    );
  }

  /**
   * 获取任务ID
   */
  getTaskId(): string {
    return this.taskId;
  }

  /**
   * 获取当前状态
   */
  getCurrentStatus(): ParseStatus {
    return this.currentStatus;
  }
}
