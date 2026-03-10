import { App, Modal, Setting } from 'obsidian';
import { ProcessingQueue } from '../types';
import { t } from '../i18n';

/**
 * 任务状态面板
 */
export class TaskStatusModal extends Modal {
  private readonly getQueue: () => ProcessingQueue;
  private refreshInterval: number | null = null;

  constructor(app: App, getQueue: () => ProcessingQueue) {
    super(app);
    this.getQueue = getQueue;
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    
    contentEl.className = 'task-panel';
    
    // 标题
    contentEl.createEl('h2', { text: t('task_panel_title') });
    
    // 状态概览
    this.renderStatusOverview(contentEl);
    
    // 详细队列信息
    this.renderQueueDetails(contentEl);
    
    // 操作按钮
    const buttonContainer = contentEl.createDiv('modal-button-container');
    
    new Setting(buttonContainer)
        .addButton(btn => btn
        .setButtonText(t('task_panel_refresh'))
        .onClick(() => this.refresh()))
      .addButton(btn => btn
        .setButtonText(t('task_panel_close'))
        .onClick(() => this.close()));

    // 设置自动刷新
    this.startAutoRefresh();
  }

  onClose() {
    const { contentEl } = this;
    contentEl.empty();
    
    // 停止自动刷新
    this.stopAutoRefresh();
  }

  /**
   * 渲染状态概览
   */
  private renderStatusOverview(container: any) {
    const queue = this.getQueue();
    const overviewEl = container.createDiv('queue-status');
    
    // 待处理
    const pendingEl = overviewEl.createDiv('status-item');
    pendingEl.createDiv('status-count').setText(queue.pending.length.toString());
    pendingEl.createDiv('status-label').setText(t('task_panel_pending'));
    
    // 处理中
    const processingEl = overviewEl.createDiv('status-item');
    processingEl.createDiv('status-count').setText(queue.processing.length.toString());
    processingEl.createDiv('status-label').setText(t('task_panel_processing'));
    
    // 已完成
    const completedEl = overviewEl.createDiv('status-item');
    completedEl.createDiv('status-count').setText(queue.completed.length.toString());
    completedEl.createDiv('status-label').setText(t('task_panel_completed'));
    
    // 失败
    const failedEl = overviewEl.createDiv('status-item');
    failedEl.createDiv('status-count').setText(queue.failed.length.toString());
    failedEl.createDiv('status-label').setText(t('task_panel_failed'));
  }

  /**
   * 渲染队列详情
   */
  private renderQueueDetails(container: any) {
    const queue = this.getQueue();
    // 待处理队列
    if (queue.pending.length > 0) {
      const pendingSection = container.createEl('h3', { text: t('task_panel_pending_tasks') });
      const pendingList = container.createDiv('task-list');
      
      queue.pending.slice(0, 10).forEach(task => {
        const taskEl = pendingList.createDiv('task-item');
        taskEl.createDiv('task-file').setText(task.pdfPath);
        taskEl.createDiv('task-added').setText(t('task_panel_added_at', { value: task.addedAt.toLocaleTimeString() }));
      });
      
      if (queue.pending.length > 10) {
        container.createEl('p', { text: t('task_panel_more_tasks', { value: queue.pending.length - 10 }) });
      }
    }

    // 处理中队列
    if (queue.processing.length > 0) {
      const processingSection = container.createEl('h3', { text: t('task_panel_processing_tasks') });
      const processingList = container.createDiv('task-list');
      
      queue.processing.forEach(task => {
        const taskEl = processingList.createDiv('task-item processing');
        taskEl.createDiv('task-file').setText(task.pdfPath);
        taskEl.createDiv('task-retry').setText(t('task_panel_retry_count', { value: task.retryCount }));
      });
    }

    // 失败队列
    if (queue.failed.length > 0) {
      const failedSection = container.createEl('h3', { text: t('task_panel_failed_tasks') });
      const failedList = container.createDiv('task-list');
      
      queue.failed.slice(0, 5).forEach(task => {
        const taskEl = failedList.createDiv('task-item failed');
        taskEl.createDiv('task-file').setText(task.pdfPath);
        if (task.error) {
          taskEl.createDiv('task-error').setText(t('task_panel_error', { value: task.error }));
        }
        taskEl.createDiv('task-retry-info').setText(t('task_panel_retry_count', { value: task.retryCount }));
      });
      
      if (queue.failed.length > 5) {
        container.createEl('p', { text: t('task_panel_more_failed_tasks', { value: queue.failed.length - 5 }) });
      }
    }

    // 最近完成的任务
    if (queue.completed.length > 0) {
      const completedSection = container.createEl('h3', { text: t('task_panel_recent_completed') });
      const completedList = container.createDiv('task-list');
      
      queue.completed
        .slice(-5)
        .reverse()
        .forEach(task => {
          const taskEl = completedList.createDiv('task-item completed');
          taskEl.createDiv('task-file').setText(task.pdfPath);
          if (task.processedAt) {
            taskEl.createDiv('task-completed').setText(t('task_panel_completed_at', { value: task.processedAt.toLocaleTimeString() }));
          }
        });
    }
  }

  /**
   * 刷新显示
   */
  private refresh() {
    const { contentEl } = this;
    contentEl.empty();
    
    // 重新渲染
    contentEl.createEl('h2', { text: t('task_panel_title') });
    this.renderStatusOverview(contentEl);
    this.renderQueueDetails(contentEl);
    
    const buttonContainer = contentEl.createDiv('modal-button-container');
    new Setting(buttonContainer)
      .addButton(btn => btn
        .setButtonText(t('task_panel_refresh'))
        .onClick(() => this.refresh()))
      .addButton(btn => btn
        .setButtonText(t('task_panel_close'))
        .onClick(() => this.close()));
  }

  /**
   * 开始自动刷新
   */
  private startAutoRefresh() {
    this.refreshInterval = window.setInterval(() => {
      if (this.isOpen) {
        this.refresh();
      }
    }, 5000); // 每5秒刷新一次
  }

  /**
   * 停止自动刷新
   */
  private stopAutoRefresh() {
    if (this.refreshInterval) {
      clearInterval(this.refreshInterval);
      this.refreshInterval = null;
    }
  }
}
