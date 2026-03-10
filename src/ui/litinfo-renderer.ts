import { App, MarkdownPostProcessorContext, TFile } from 'obsidian';
import { CSLJSON } from '../types';

/**
 * 文献信息卡片渲染器
 */
export class LitInfoRenderer {
  private static app: App | null = null;

  static initialize(app: App): void {
    this.app = app;
  }

  /**
   * 渲染文献信息卡片
   */
  static render(element: HTMLElement, cslJson: CSLJSON): void {
    // 清空元素内容
    element.empty();
    
    // 创建卡片容器
    const card = element.createDiv('litinfo-card');
    
    // 渲染头部信息
    this.renderHeader(card, cslJson);
    
    // 渲染作者信息
    this.renderAuthors(card, cslJson);
    
    // 渲染元数据
    this.renderMetadata(card, cslJson);
    
    // 渲染链接
    this.renderLinks(card, cslJson);
  }

  /**
   * 渲染卡片头部
   */
  private static renderHeader(container: HTMLElement, cslJson: CSLJSON): void {
    const header = container.createDiv('litinfo-header');
    
    // 标题
    const title = header.createDiv('litinfo-title');
    title.setText(cslJson.title || '无标题');
    
    // 类型和年份
    const typeYear = header.createDiv('litinfo-type-year');
    const typeText = this.getTypeDisplayName(cslJson.type);
    const year = this.extractYear(cslJson);
    
    const infoText = year ? `${typeText} (${year})` : typeText;
    typeYear.setText(infoText);
  }

  /**
   * 渲染作者信息
   */
  private static renderAuthors(container: HTMLElement, cslJson: CSLJSON): void {
    if (!cslJson.author || cslJson.author.length === 0) return;
    
    const authorsContainer = container.createDiv('litinfo-authors');
    
    const authors = cslJson.author
      .map(author => {
        if (author.literal) return author.literal;
        if (author.family && author.given) {
          return `${author.family}, ${author.given}`;
        }
        return author.family || author.given || '';
      })
      .filter(name => name.trim() !== '')
      .join('; ');
    
    authorsContainer.setText(authors);
  }

  /**
   * 渲染元数据
   */
  private static renderMetadata(container: HTMLElement, cslJson: CSLJSON): void {
    const metaContainer = container.createDiv('litinfo-meta');
    
    // 出版物信息
    if (cslJson['container-title']) {
      this.addMetaItem(metaContainer, '📰', cslJson['container-title'], 'container');
    }
    
    // 卷期信息
    const volumeInfo = this.getVolumeInfo(cslJson);
    if (volumeInfo) {
      this.addMetaItem(metaContainer, '📚', volumeInfo, 'volume');
    }
    
    // 页码信息
    if (cslJson.page) {
      this.addMetaItem(metaContainer, '📄', cslJson.page, 'page');
    }
    
    // 出版商
    if (cslJson.publisher) {
      this.addMetaItem(metaContainer, '🏢', cslJson.publisher, 'publisher');
    }
    
    // 语言
    if (cslJson.language) {
      this.addMetaItem(metaContainer, '🌐', cslJson.language.toUpperCase(), 'language');
    }
  }

  /**
   * 渲染链接
   */
  private static renderLinks(container: HTMLElement, cslJson: CSLJSON): void {
    const linksContainer = container.createDiv('litinfo-links');
    
    // DOI 链接
    if (cslJson.DOI) {
      const doiUrl = `https://doi.org/${cslJson.DOI}`;
      this.addLink(linksContainer, 'DOI', doiUrl, '🔗');
    }
    
    // URL 链接
    if (cslJson.URL && cslJson.URL !== `https://doi.org/${cslJson.DOI}`) {
      this.addLink(linksContainer, 'URL', cslJson.URL, '🌐');
    }
    
    // 附件链接（如果有）
    // 这里需要从 YAML 中获取附件信息
    
    // Google Scholar 搜索链接
    const scholarQuery = this.buildScholarQuery(cslJson);
    if (scholarQuery) {
      const scholarUrl = `https://scholar.google.com/scholar?q=${encodeURIComponent(scholarQuery)}`;
      this.addLink(linksContainer, 'Google Scholar', scholarUrl, '🎓');
    }
  }

  /**
   * 添加元数据项目
   */
  private static addMetaItem(container: HTMLElement, icon: string, text: string, className: string): void {
    const item = container.createDiv(`litinfo-meta-item ${className}`);
    item.createSpan('litinfo-icon').setText(icon);
    item.createSpan('litinfo-text').setText(text);
  }

  /**
   * 添加链接
   */
  private static addLink(container: HTMLElement, text: string, url: string, icon: string): void {
    const link = container.createEl('a', {
      href: url,
      text: `${icon} ${text}`,
      attr: {
        target: '_blank',
        rel: 'noopener noreferrer'
      }
    });
  }

  /**
   * 获取文献类型显示名称
   */
  private static getTypeDisplayName(type: string): string {
    const typeMap: Record<string, string> = {
      'article-journal': '期刊文章',
      'book': '图书',
      'chapter': '章节',
      'paper-conference': '会议论文',
      'thesis': '学位论文',
      'report': '报告',
      'webpage': '网页',
      'dataset': '数据集',
      'software': '软件'
    };
    
    return typeMap[type] || type;
  }

  /**
   * 提取年份
   */
  private static extractYear(cslJson: CSLJSON): number | undefined {
    if (cslJson.issued && cslJson.issued['date-parts'] && cslJson.issued['date-parts'][0]) {
      return cslJson.issued['date-parts'][0][0];
    }
    return undefined;
  }

  /**
   * 获取卷期信息
   */
  private static getVolumeInfo(cslJson: CSLJSON): string | undefined {
    const parts = [];
    
    if (cslJson.volume) parts.push(`卷 ${cslJson.volume}`);
    if (cslJson.issue) parts.push(`期 ${cslJson.issue}`);
    
    return parts.length > 0 ? parts.join(', ') : undefined;
  }

  /**
   * 构建 Google Scholar 查询
   */
  private static buildScholarQuery(cslJson: CSLJSON): string {
    const parts = [];
    
    // 添加标题
    if (cslJson.title) {
      parts.push(cslJson.title);
    }
    
    // 添加作者
    if (cslJson.author && cslJson.author.length > 0) {
      const firstAuthor = cslJson.author[0];
      if (firstAuthor.family) {
        parts.push(firstAuthor.family);
      }
    }
    
    // 添加年份
    const year = this.extractYear(cslJson);
    if (year) {
      parts.push(year.toString());
    }
    
    return parts.join(' ');
  }

  /**
   * Markdown 代码块处理器
   */
  static codeBlockProcessor(source: string, el: HTMLElement, ctx: MarkdownPostProcessorContext): void {
    try {
      // 从上下文中获取 YAML 数据
      // 这里需要访问笔记的 frontmatter
      const yamlData = LitInfoRenderer.getYAMLData(ctx);
      
      if (yamlData && yamlData.id) {
        // 转换为 CSLJSON 格式
        const cslJson = LitInfoRenderer.convertToCSLJSON(yamlData);
        LitInfoRenderer.render(el, cslJson);
      } else {
        // 显示错误信息
        el.createEl('div', { 
          text: '未找到文献元数据', 
          cls: 'litinfo-error' 
        });
      }
    } catch (error) {
      console.error('文献卡片渲染失败:', error);
      el.createEl('div', { 
        text: '渲染错误: ' + error.message, 
        cls: 'litinfo-error' 
      });
    }
  }

  /**
   * 从上下文获取 YAML 数据
   */
  private static getYAMLData(ctx: MarkdownPostProcessorContext): any {
    if (!this.app) return null;
    const sourcePath = (ctx as any)?.sourcePath as string | undefined;
    if (!sourcePath) return null;

    const file = this.app.vault.getAbstractFileByPath(sourcePath);
    if (!(file instanceof TFile)) return null;

    const metadataCache = (this.app as any).metadataCache;
    const cache = metadataCache?.getFileCache?.(file);
    return cache?.frontmatter ?? null;
  }

  /**
   * 转换为 CSLJSON 格式
   */
  private static convertToCSLJSON(yamlData: any): CSLJSON {
    const author = this.normalizeAuthors(yamlData?.author);
    const issued = this.normalizeIssued(yamlData?.issued, yamlData?.year);

    return {
      id: yamlData?.id || 'unknown',
      type: yamlData?.type || 'article-journal',
      title: yamlData?.title,
      author,
      issued,
      'container-title': yamlData?.['container-title'],
      volume: yamlData?.volume,
      issue: yamlData?.issue,
      page: yamlData?.page,
      DOI: yamlData?.DOI,
      URL: yamlData?.URL,
      abstract: yamlData?.abstract,
      keyword: yamlData?.keyword,
      language: yamlData?.language,
      publisher: yamlData?.publisher
    };
  }

  private static normalizeAuthors(rawAuthors: any): CSLJSON['author'] | undefined {
    if (!Array.isArray(rawAuthors)) return undefined;

    const authors = rawAuthors.map((author: any): { family?: string; given?: string; literal?: string } | null => {
      if (typeof author === 'string') {
        return { literal: author };
      }

      if (author && typeof author === 'object') {
        return {
          family: author.family,
          given: author.given,
          literal: author.literal
        };
      }

      return null;
    }).filter((author): author is { family?: string; given?: string; literal?: string } => author !== null);

    return authors.length > 0 ? authors : undefined;
  }

  private static normalizeIssued(rawIssued: any, rawYear: any): CSLJSON['issued'] | undefined {
    if (rawIssued && typeof rawIssued === 'object' && Array.isArray(rawIssued['date-parts'])) {
      return rawIssued;
    }

    const yearNum = Number(rawYear);
    if (!Number.isNaN(yearNum) && yearNum > 0) {
      return {
        'date-parts': [[yearNum]]
      };
    }

    return undefined;
  }
}
