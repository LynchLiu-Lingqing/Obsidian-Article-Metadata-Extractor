import { App, Modal, Setting } from 'obsidian';
import { Candidate, ReferenceConflictResolution } from '../types';
import { tForLanguage } from '../i18n';

/**
 * 文献冲突决策模态框
 */
export class ReferenceConflictModal extends Modal {
  private readonly existingPath: string;
  private readonly candidate: Candidate;
  private readonly incomingPdfPaths: string[];
  private readonly language: 'zh' | 'en';
  private onResolveCallback: ((resolution: ReferenceConflictResolution) => void) | null = null;
  private resolved = false;

  constructor(
    app: App,
    existingPath: string,
    candidate: Candidate,
    incomingPdfPaths: string[],
    language: 'zh' | 'en' = 'zh'
  ) {
    super(app);
    this.existingPath = existingPath;
    this.candidate = candidate;
    this.incomingPdfPaths = incomingPdfPaths;
    this.language = language;
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass('reference-conflict-modal');

    contentEl.createEl('h2', { text: tForLanguage(this.language, 'reference_conflict_title') });
    contentEl.createEl('p', { text: tForLanguage(this.language, 'reference_conflict_desc') });

    const summary = contentEl.createDiv('reference-conflict-summary');
    summary.createEl('p', {
      text: tForLanguage(this.language, 'reference_conflict_existing_note', { value: this.existingPath })
    });
    summary.createEl('p', {
      text: tForLanguage(this.language, 'reference_conflict_incoming_files', { value: this.incomingPdfPaths.join(', ') || '-' })
    });
    summary.createEl('p', {
      text: tForLanguage(this.language, 'reference_conflict_candidate_title', {
        value: this.candidate.cslJson.title || tForLanguage(this.language, 'candidate_untitled')
      })
    });

    const buttonContainer = contentEl.createDiv('modal-button-container');
    new Setting(buttonContainer)
      .addButton((button) => button
        .setButtonText(tForLanguage(this.language, 'reference_conflict_merge_keep'))
        .setCta()
        .onClick(() => this.resolve('merge_keep_new_pdf')))
      .addButton((button) => button
        .setButtonText(tForLanguage(this.language, 'reference_conflict_merge_delete'))
        .onClick(() => this.resolve('merge_delete_new_pdf')))
      .addButton((button) => button
        .setButtonText(tForLanguage(this.language, 'reference_conflict_create_separate'))
        .onClick(() => this.resolve('create_separate')))
      .addButton((button) => button
        .setButtonText(tForLanguage(this.language, 'reference_conflict_cancel'))
        .onClick(() => this.resolve('cancel')));
  }

  onClose() {
    const { contentEl } = this;
    contentEl.empty();

    if (!this.resolved && this.onResolveCallback) {
      this.onResolveCallback('cancel');
    }
  }

  onResolve(callback: (resolution: ReferenceConflictResolution) => void) {
    this.onResolveCallback = callback;
  }

  private resolve(resolution: ReferenceConflictResolution): void {
    this.resolved = true;
    if (this.onResolveCallback) {
      this.onResolveCallback(resolution);
    }
    this.close();
  }
}
