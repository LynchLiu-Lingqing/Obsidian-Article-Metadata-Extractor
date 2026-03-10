import { App, Modal, Setting } from 'obsidian';
import { Candidate } from '../types';
import { tForLanguage } from '../i18n';

/**
 * 候选选择模态框
 */
export class CandidateSelectionModal extends Modal {
  private candidates: Candidate[];
  private language: 'zh' | 'en';
  private selectedCandidate: Candidate | null = null;
  private onSelectCallback: ((candidate: Candidate) => void) | null = null;
  private onManualEditCallback: ((data: any) => void) | null = null;

  constructor(app: App, candidates: Candidate[], language: 'zh' | 'en' = 'zh') {
    super(app);
    this.candidates = candidates.sort((a, b) => b.confidence - a.confidence);
    this.language = language;
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    
    this.containerEl.addClass('candidate-modal-shell');
    contentEl.addClass('candidate-modal');
    
    // 标题
    contentEl.createEl('h2', { text: tForLanguage(this.language, 'candidate_modal_title') });
    
    // 说明
    contentEl.createEl('p', { 
      text: tForLanguage(this.language, 'candidate_modal_desc')
    });
    
    // 候选列表
    const candidatesContainer = contentEl.createDiv('candidate-list');
    
    this.candidates.forEach((candidate, index) => {
      const candidateEl = candidatesContainer.createDiv('candidate-item');
      candidateEl.onclick = () => this.selectCandidate(candidate, candidateEl);
      
      this.renderCandidate(candidateEl, candidate, index);
    });
    
    // 操作按钮
    const buttonContainer = contentEl.createDiv('modal-button-container');
    
    new Setting(buttonContainer)
      .addButton(btn => btn
        .setButtonText(tForLanguage(this.language, 'candidate_manual_edit'))
        .setCta()
        .onClick(() => this.openManualEdit()))
      .addButton(btn => btn
        .setButtonText(tForLanguage(this.language, 'candidate_cancel'))
        .onClick(() => this.close()));
  }

  onClose() {
    const { contentEl } = this;
    contentEl.empty();
    this.containerEl.removeClass('candidate-modal-shell');
  }

  /**
   * 渲染单个候选项目
   */
  private renderCandidate(container: HTMLElement, candidate: Candidate, index: number) {
    const cslJson = candidate.cslJson;
    
    // 置信度显示
    const confidenceClass = this.getConfidenceClass(candidate.confidence);
    const confidenceEl = container.createDiv(`confidence-badge ${confidenceClass}`);
    confidenceEl.setText(`${(candidate.confidence * 100).toFixed(1)}%`);
    
    // 标题
    const titleEl = container.createEl('h3', 'candidate-title');
    titleEl.setText(cslJson.title || tForLanguage(this.language, 'candidate_untitled'));
    
    // 作者
    if (cslJson.author && cslJson.author.length > 0) {
      const authors = cslJson.author
        .map(author => author.literal || `${author.family || ''} ${author.given || ''}`.trim())
        .join(', ');
      container.createEl('div', {
        text: tForLanguage(this.language, 'candidate_authors', { value: authors }),
        cls: 'candidate-authors'
      });
    }
    
    // 发表信息
    const pubInfo = [];
    if (cslJson['container-title']) pubInfo.push(cslJson['container-title']);
    if (cslJson.issued) {
      const year = this.extractYearFromCSL(cslJson.issued);
      if (year) pubInfo.push(year.toString());
    }
    if (pubInfo.length > 0) {
      container.createEl('div', {
        text: tForLanguage(this.language, 'candidate_publication', { value: pubInfo.join(', ') }),
        cls: 'candidate-publication'
      });
    }
    
    // 标识符
    const identifiers = [];
    if (cslJson.DOI) identifiers.push(`DOI: ${cslJson.DOI}`);
    if (cslJson.ISBN) identifiers.push(`ISBN: ${cslJson.ISBN}`);
    if (cslJson.URL) identifiers.push(`URL: ${cslJson.URL}`);
    if (identifiers.length > 0) {
      container.createEl('div', { text: identifiers.join(' | '), cls: 'candidate-identifiers' });
    }
    
    // 数据源
    container.createEl('div', { 
      text: tForLanguage(this.language, 'candidate_source', { value: candidate.provenance.provider }),
      cls: 'candidate-source' 
    });
    
    // 评分详情
    if (candidate.scoreDetails) {
      const detailsEl = container.createDiv('candidate-details');
      detailsEl.createEl('small', { 
        text: tForLanguage(this.language, 'candidate_score_details', {
          title: `${(candidate.scoreDetails.titleSimilarity * 100).toFixed(1)}%`,
          author: `${(candidate.scoreDetails.authorOverlap * 100).toFixed(1)}%`,
          year: `${(candidate.scoreDetails.yearConsistency * 100).toFixed(1)}%`
        })
      });
    }
  }

  /**
   * 选择候选
   */
  private selectCandidate(candidate: Candidate, element: HTMLElement) {
    // 清除之前的选中状态
    this.contentEl.querySelectorAll('.candidate-item').forEach((el: Element) => {
      el.removeClass('selected');
    });
    
    // 设置选中状态
    element.addClass('selected');
    this.selectedCandidate = candidate;
    
    // 自动确认（可选）
    setTimeout(() => {
      if (this.selectedCandidate && this.onSelectCallback) {
        this.onSelectCallback(this.selectedCandidate);
        this.close();
      }
    }, 500);
  }

  /**
   * 手动编辑
   */
  private openManualEdit() {
    // 这里可以打开一个更详细的编辑模态框
    if (this.onManualEditCallback) {
      this.onManualEditCallback({
        title: '',
        authors: [],
        year: new Date().getFullYear(),
        doi: ''
      });
    }
    this.close();
  }

  /**
   * 获取置信度对应的 CSS 类
   */
  private getConfidenceClass(confidence: number): string {
    if (confidence >= 0.9) return 'confidence-high';
    if (confidence >= 0.7) return 'confidence-medium';
    return 'confidence-low';
  }

  /**
   * 从 CSL-JSON 提取年份
   */
  private extractYearFromCSL(issued: any): number | undefined {
    if (issued && issued['date-parts'] && issued['date-parts'][0]) {
      return issued['date-parts'][0][0];
    }
    return undefined;
  }

  /**
   * 设置选择回调
   */
  onSelect(callback: (candidate: Candidate) => void) {
    this.onSelectCallback = callback;
  }

  /**
   * 设置手动编辑回调
   */
  onManualEdit(callback: (data: any) => void) {
    this.onManualEditCallback = callback;
  }

}
