import { App } from 'obsidian';
import { CSLJSON, Evidence, Candidate, PluginSettings } from '../types';
import { VaultUtils } from '../utils/vault-utils';
import { FileUtils } from '../utils/file-utils';
import { CONSTANTS } from '../constants';
import { TemplateUtils } from '../utils/template-utils';

/**
 * YAML 写入器
 */
export class YAMLWriter {
  private app: App;
  private vaultUtils: VaultUtils;
  private settings: PluginSettings;

  constructor(app: App, settings: PluginSettings) {
    this.app = app;
    this.vaultUtils = new VaultUtils(app);
    this.settings = settings;
  }

  /**
   * 生成完整的 YAML frontmatter
   */
  generateYAML(cslJson: CSLJSON, evidence: Evidence, candidate: Candidate, attachments: string[]): string {
    const lines: string[] = [];
    const isCNKISource = candidate.provenance.provider === 'cnki';
    const hasChineseText = /[\u4e00-\u9fff]/.test(
      `${cslJson.title || ''} ${cslJson['container-title'] || ''}`
    );

    // 标准 CSL-JSON 字段
    lines.push(`id: ${this.escapeYAMLString(cslJson.id)}`);
    lines.push(`type: ${cslJson.type}`);

    const citekey = this.resolveCitekey(cslJson);
    if (citekey) {
      lines.push(`citekey: ${this.escapeYAMLString(citekey)}`);
    }

    if (cslJson.title) {
      lines.push(`title: ${this.escapeYAMLString(cslJson.title)}`);
    }

    // 作者字段
    if (cslJson.author && cslJson.author.length > 0) {
      lines.push('author:');
      cslJson.author.forEach(author => {
        lines.push('  -');
        if (author.family) {
          lines.push(`    family: ${this.escapeYAMLString(author.family)}`);
        }
        if (author.given) {
          lines.push(`    given: ${this.escapeYAMLString(author.given)}`);
        }
        if (author.literal) {
          lines.push(`    literal: ${this.escapeYAMLString(author.literal)}`);
        }
      });
    }

    // 发布日期
    if (cslJson.issued) {
      lines.push('issued:');
      if (cslJson.issued['date-parts']) {
        lines.push('  date-parts:');
        cslJson.issued['date-parts'].forEach(datePart => {
          lines.push(`    - [${datePart.join(', ')}]`);
        });
      }
    }

    // 容器标题
    if (cslJson['container-title']) {
      lines.push(`container-title: ${this.escapeYAMLString(cslJson['container-title'])}`);
    }

    // 标识符
    if (cslJson.DOI) lines.push(`DOI: ${cslJson.DOI}`);
    if (cslJson.URL) lines.push(`URL: ${cslJson.URL}`);
    if (cslJson.ISBN) lines.push(`ISBN: ${cslJson.ISBN}`);
    if (cslJson.ISSN) lines.push(`ISSN: ${cslJson.ISSN}`);
    if (cslJson.PMID) lines.push(`PMID: ${cslJson.PMID}`);
    if (cslJson.PMCID) lines.push(`PMCID: ${cslJson.PMCID}`);
    if (cslJson.arXiv) lines.push(`arXiv: ${cslJson.arXiv}`);

    // 出版信息
    if (cslJson.publisher) {
      lines.push(`publisher: ${this.escapeYAMLString(cslJson.publisher)}`);
    }
    if (cslJson['publisher-place']) {
      lines.push(`publisher-place: ${this.escapeYAMLString(cslJson['publisher-place'])}`);
    }

    // 卷期页码
    if (cslJson.volume) lines.push(`volume: ${cslJson.volume}`);
    if (cslJson.issue) lines.push(`issue: ${cslJson.issue}`);
    if (cslJson.page) lines.push(`page: "${cslJson.page}"`);

    // 摘要和其他字段
    if (cslJson.abstract) {
      lines.push(`abstract: ${this.escapeYAMLString(cslJson.abstract)}`);
    }
    if (cslJson.keyword) {
      const keywords = Array.isArray(cslJson.keyword) ? cslJson.keyword : [cslJson.keyword];
      lines.push(`keyword: [${keywords.map(k => `"${this.escapeYAMLString(k)}"`).join(', ')}]`);
    }
    if (cslJson.language) {
      lines.push(`language: ${cslJson.language}`);
    } else if (isCNKISource || hasChineseText) {
      lines.push('language: zh-CN');
    }

    // 标签
    lines.push(`tags: [${CONSTANTS.DEFAULT_TAGS.map((tag: string) => `"${tag}"`).join(', ')}]`);

    return lines.join('\n');
  }

  private resolveCitekey(cslJson: CSLJSON): string {
    const context = TemplateUtils.buildContext(cslJson);
    const template = (this.settings.citekeyTemplate || '').trim();
    const rendered = template
      ? TemplateUtils.render(template, context)
      : String(context.citekey || '');
    const base = (rendered || String(context.citekey || '')).trim();
    if (!base) return '';

    const sanitized = FileUtils.sanitizeFilename(base, 80).replace(/\s+/g, '');
    if (!sanitized || sanitized === 'unnamed') {
      return '';
    }
    return sanitized;
  }

  /**
   * 转义 YAML 字符串
   */
  private escapeYAMLString(str: string): string {
    if (typeof str !== 'string') return String(str);
    
    // 如果字符串包含特殊字符，用引号包围
    if (/[:{}[\],&*#?|<>!=\-%@`]/.test(str) || str.includes('\n') || str.includes('"')) {
      return `"${str.replace(/"/g, '\\"')}"`;
    }
    return str;
  }

  /**
   * 更新现有的 YAML frontmatter
   */
  async updateYAML(notePath: string, cslJson: CSLJSON, evidence: Evidence, candidate: Candidate, attachments: string[]): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(notePath);
    if (!file) {
      throw new Error(`文件不存在: ${notePath}`);
    }

    // 读取现有内容
    const content = await this.app.vault.read(file as any);
    
    // 分离 frontmatter 和正文
    const frontmatterEnd = content.indexOf('---', 3);
    const bodyContent = frontmatterEnd !== -1 
      ? content.substring(frontmatterEnd + 3).trim()
      : content.trim();
    
    // 生成新的 YAML
    const newYAML = this.generateYAML(cslJson, evidence, candidate, attachments);
    const newContent = `---\n${newYAML}\n---\n\n${bodyContent}`;
    
    // 更新文件
    await this.app.vault.modify(file as any, newContent);
  }
}
