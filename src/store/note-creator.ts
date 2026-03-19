import { App } from 'obsidian';
import { CSLJSON, Evidence, Candidate, PluginSettings } from '../types';
import { VaultUtils } from '../utils/vault-utils';
import { FileUtils } from '../utils/file-utils';
import { YAMLWriter } from './yaml-writer';
import { TemplateUtils } from '../utils/template-utils';
import { formatApa7Citation } from '../utils/apa7';

const AUTO_BLOCK_START = '<!-- pdf-metadata-extractor:auto:start -->';
const AUTO_BLOCK_END = '<!-- pdf-metadata-extractor:auto:end -->';

/**
 * 文献笔记创建器
 */
export class NoteCreator {
  private app: App;
  private vaultUtils: VaultUtils;
  private yamlWriter: YAMLWriter;
  private settings: PluginSettings;

  constructor(app: App, settings: PluginSettings) {
    this.app = app;
    this.vaultUtils = new VaultUtils(app);
    this.yamlWriter = new YAMLWriter(app, settings);
    this.settings = settings;
  }

  /**
   * 创建新的文献笔记
   */
  async createLiteratureNote(
    cslJson: CSLJSON,
    evidence: Evidence,
    candidate: Candidate,
    pdfPaths: string[],
    options?: {
      referenceFolderPath?: string;
    }
  ): Promise<string> {
    try {
      const referenceFolderPath = options?.referenceFolderPath || this.generateReferenceFolderPath(cslJson, evidence);
      await this.vaultUtils.ensureDirectoryExists(referenceFolderPath.replace(/\/$/, ''));
      const noteFilename = this.generateNoteFilename(cslJson, evidence);
      const notePath = `${referenceFolderPath}${noteFilename}`;
      const yamlContent = this.yamlWriter.generateYAML(cslJson, evidence, candidate, pdfPaths);
      const noteContent = this.generateNoteContent(cslJson, evidence, candidate, pdfPaths);
      const fullContent = `---\n${yamlContent}\n---\n\n${noteContent}`;

      await this.vaultUtils.writeFile(notePath, new TextEncoder().encode(fullContent));
      return notePath;
    } catch (error) {
      throw new Error(`创建文献笔记失败: ${error.message}`);
    }
  }

  /**
   * 生成笔记文件名
   */
  generateNoteFilename(cslJson: CSLJSON, evidence: Evidence): string {
    const context = TemplateUtils.buildContext(cslJson);
    const template = (this.settings.noteFilenameTemplate || '').trim();
    const fallbackBaseName = cslJson.title || evidence.fileMeta.fileName;
    const rendered = template
      ? TemplateUtils.render(template, context)
      : `[reference]${fallbackBaseName}`;

    const noExt = rendered.replace(/\.md$/i, '').trim() || fallbackBaseName;
    const baseName = FileUtils.sanitizeFilename(noExt, this.settings.maxFilenameLength);
    return `${baseName}.md`;
  }

  generateReferenceFolderPath(cslJson: CSLJSON, evidence: Evidence): string {
    const year = this.extractIssuedYear(cslJson) || 'undated';
    const rawTitle = cslJson.title || evidence.fileMeta.fileName.replace(/\.pdf$/i, '');
    const folderName = FileUtils.sanitizeFilename(
      `${year} ${rawTitle}`.trim(),
      this.settings.maxFilenameLength
    );
    const baseDir = this.settings.referencesDir.endsWith('/')
      ? this.settings.referencesDir
      : `${this.settings.referencesDir}/`;

    return `${baseDir}${folderName}/`;
  }

  async ensureUniqueReferenceFolderPath(referenceFolderPath: string): Promise<string> {
    const normalized = referenceFolderPath.endsWith('/') ? referenceFolderPath : `${referenceFolderPath}/`;
    const base = normalized.replace(/\/$/, '');

    if (!(await this.vaultUtils.fileExists(base))) {
      return normalized;
    }

    for (let index = 1; index <= 99; index++) {
      const candidate = `${base} (${index})`;
      if (!(await this.vaultUtils.fileExists(candidate))) {
        return `${candidate}/`;
      }
    }

    return normalized;
  }

  /**
   * 生成笔记正文内容
   */
  private generateNoteContent(
    cslJson: CSLJSON,
    _evidence: Evidence,
    _candidate: Candidate,
    pdfPaths: string[] = []
  ): string {
    return [
      this.buildManagedBlock(cslJson, pdfPaths),
      '',
      this.buildNotesSection()
    ].join('\n').trim();
  }

  private buildManagedBlock(cslJson: CSLJSON, pdfPaths: string[]): string {
    const content: string[] = [AUTO_BLOCK_START, '## 引用', formatApa7Citation(cslJson), '', '## 摘要'];

    if (cslJson.abstract) {
      content.push(cslJson.abstract);
    } else {
      content.push('// 文献摘要将在这里显示...');
    }

    content.push('');
    content.push('## 关键词');
    if (cslJson.keyword) {
      const keywords = Array.isArray(cslJson.keyword) ? cslJson.keyword : [cslJson.keyword];
      content.push(`- ${keywords.join('\n- ')}`);
    } else {
      content.push('// 暂无关键词');
    }

    content.push('');
    content.push('## 附件');
    if (pdfPaths.length > 0) {
      content.push(...pdfPaths.map((path) => `- [[${path}]]`));
    } else {
      content.push('// 暂无附件链接');
    }

    content.push(AUTO_BLOCK_END);
    return content.join('\n');
  }

  private buildNotesSection(): string {
    return ['## 笔记', '', '// 在这里添加你的阅读笔记...'].join('\n');
  }

  /**
   * 清理历史版本遗留的 litinfo 代码块，避免与 Obsidian 属性区重复展示
   */
  private async removeLegacyLitInfoBlock(notePath: string): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(notePath);
    if (!file) return;

    try {
      const content = await this.app.vault.read(file as any);

      if (!content.includes('```litinfo')) {
        return;
      }

      const cleaned = content
        .replace(/\n{0,2}```litinfo[\s\S]*?```\n{0,2}/g, '\n\n')
        .replace(/\n{3,}/g, '\n\n');
      await this.app.vault.modify(file as any, cleaned.trimEnd());
    } catch (error) {
      console.warn('清理历史 litinfo 代码块失败:', error);
    }
  }

  /**
   * 更新现有文献笔记
   */
  async updateLiteratureNote(
    notePath: string,
    cslJson: CSLJSON,
    evidence: Evidence,
    candidate: Candidate,
    pdfPaths: string[]
  ): Promise<void> {
    try {
      await this.yamlWriter.updateYAML(notePath, cslJson, evidence, candidate, pdfPaths);
      await this.removeLegacyLitInfoBlock(notePath);
      await this.updateManagedBlock(notePath, cslJson, evidence, candidate, pdfPaths);
    } catch (error) {
      throw new Error(`更新文献笔记失败: ${error.message}`);
    }
  }

  private async updateManagedBlock(
    notePath: string,
    cslJson: CSLJSON,
    evidence: Evidence,
    candidate: Candidate,
    pdfPaths: string[]
  ): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(notePath);
    if (!file) {
      return;
    }

    const content = await this.app.vault.read(file as any);
    const { frontmatter, body } = this.splitNoteContent(content);
    const managedBlock = this.buildManagedBlock(cslJson, pdfPaths);
    const updatedBody = this.mergeManagedBlockIntoBody(
      body,
      this.generateNoteContent(cslJson, evidence, candidate, pdfPaths),
      managedBlock
    );
    const nextContent = frontmatter
      ? `---\n${frontmatter}\n---\n\n${updatedBody}`
      : updatedBody;

    await this.app.vault.modify(file as any, nextContent);
  }

  /**
   * 检查是否存在相同的文献（基于 DOI、arXiv、标题+作者）
   */
  async findExistingReference(cslJson: CSLJSON): Promise<string | null> {
    try {
      if (cslJson.DOI) {
        const existingPath = await this.findByDOI(cslJson.DOI);
        if (existingPath) return existingPath;
      }

      if (cslJson.arXiv) {
        const existingPath = await this.findByArxiv(cslJson.arXiv);
        if (existingPath) return existingPath;
      }

      if (cslJson.title && cslJson.author && cslJson.author.length > 0) {
        const existingPath = await this.findByTitleAndAuthors(cslJson.title, cslJson.author);
        if (existingPath) return existingPath;
      }

      if (cslJson.title) {
        const existingPath = await this.findByTitle(cslJson.title);
        if (existingPath) return existingPath;
      }

      return null;
    } catch (error) {
      console.warn('查找现有文献失败:', error);
      return null;
    }
  }

  async getManagedPdfPaths(notePath: string): Promise<string[]> {
    const file = this.app.vault.getAbstractFileByPath(notePath);
    if (!file) {
      return [];
    }

    const content = await this.app.vault.read(file as any);
    const managedBlockMatch = content.match(
      new RegExp(`${this.escapeRegExp(AUTO_BLOCK_START)}([\\s\\S]*?)${this.escapeRegExp(AUTO_BLOCK_END)}`)
    );

    if (!managedBlockMatch?.[1]) {
      return [];
    }

    return Array.from(
      new Set(
        Array.from(managedBlockMatch[1].matchAll(/\[\[([^\]]+?\.pdf)\]\]/gi))
          .map((match) => match[1].trim())
          .filter(Boolean)
      )
    );
  }

  /**
   * 基于 DOI 查找文献
   */
  private async findByDOI(doi: string): Promise<string | null> {
    const files = await this.vaultUtils.getFilesInDirectory(this.settings.referencesDir);
    const normalizedDoi = this.normalizeIdentifier(doi);

    for (const file of files) {
      try {
        const metadata = await this.readReferenceFrontmatter(file.path);
        if (metadata.doi && this.normalizeIdentifier(metadata.doi) === normalizedDoi) {
          return file.path;
        }
      } catch (_error) {
        continue;
      }
    }

    return null;
  }

  private async findByArxiv(arxivId: string): Promise<string | null> {
    const files = await this.vaultUtils.getFilesInDirectory(this.settings.referencesDir);
    const normalizedArxiv = this.normalizeArxivId(arxivId);

    for (const file of files) {
      try {
        const metadata = await this.readReferenceFrontmatter(file.path);
        if (metadata.arxiv && this.normalizeArxivId(metadata.arxiv) === normalizedArxiv) {
          return file.path;
        }
      } catch (_error) {
        continue;
      }
    }

    return null;
  }

  private async findByTitleAndAuthors(title: string, authors: NonNullable<CSLJSON['author']>): Promise<string | null> {
    const files = await this.vaultUtils.getFilesInDirectory(this.settings.referencesDir);
    const normalizedTitle = this.normalizeTextForMatch(title);
    const normalizedAuthors = new Set(
      authors.map((author) => this.normalizeAuthorForMatch(author)).filter(Boolean)
    );

    if (!normalizedTitle || normalizedAuthors.size === 0) {
      return null;
    }

    for (const file of files) {
      try {
        const metadata = await this.readReferenceFrontmatter(file.path);
        const titleMatches = this.normalizeTextForMatch(metadata.title) === normalizedTitle;
        const authorOverlap = metadata.authors.filter((author) => normalizedAuthors.has(author)).length;

        if (titleMatches && authorOverlap > 0) {
          return file.path;
        }
      } catch (_error) {
        continue;
      }
    }

    return null;
  }

  /**
   * 基于标题查找文献
   */
  private async findByTitle(title: string): Promise<string | null> {
    const files = await this.vaultUtils.getFilesInDirectory(this.settings.referencesDir);
    const cleanTitle = this.normalizeTextForMatch(title);

    for (const file of files) {
      try {
        const metadata = await this.readReferenceFrontmatter(file.path);
        if (this.normalizeTextForMatch(metadata.title) === cleanTitle) {
          return file.path;
        }
      } catch (_error) {
        continue;
      }
    }

    return null;
  }

  private splitNoteContent(content: string): { frontmatter: string; body: string } {
    const frontmatterMatch = content.match(/^---\n([\s\S]*?)\n---\n?/);
    if (!frontmatterMatch) {
      return { frontmatter: '', body: content.trim() };
    }

    const frontmatter = frontmatterMatch[1].trim();
    const body = content.slice(frontmatterMatch[0].length).trim();
    return { frontmatter, body };
  }

  private mergeManagedBlockIntoBody(existingBody: string, generatedBody: string, managedBlock: string): string {
    const trimmedBody = existingBody.trim();
    if (!trimmedBody) {
      return generatedBody;
    }

    const managedBlockPattern = new RegExp(
      `${this.escapeRegExp(AUTO_BLOCK_START)}[\\s\\S]*?${this.escapeRegExp(AUTO_BLOCK_END)}`,
      'm'
    );

    if (managedBlockPattern.test(trimmedBody)) {
      return trimmedBody.replace(managedBlockPattern, managedBlock).trim();
    }

    return `${managedBlock}\n\n${trimmedBody}`.trim();
  }

  private async readReferenceFrontmatter(notePath: string): Promise<{
    title: string;
    doi: string;
    arxiv: string;
    authors: string[];
  }> {
    const file = this.app.vault.getAbstractFileByPath(notePath);
    if (!file) {
      return { title: '', doi: '', arxiv: '', authors: [] };
    }

    const content = await this.app.vault.read(file as any);
    const { frontmatter } = this.splitNoteContent(content);
    const title = this.readFrontmatterScalar(frontmatter, 'title');
    const doi = this.readFrontmatterScalar(frontmatter, 'DOI');
    const arxiv = this.readFrontmatterScalar(frontmatter, 'arXiv');
    const authors = this.readFrontmatterAuthors(frontmatter);

    return { title, doi, arxiv, authors };
  }

  private readFrontmatterScalar(frontmatter: string, key: string): string {
    const match = frontmatter.match(new RegExp(`^${this.escapeRegExp(key)}:\\s*(.+)$`, 'm'));
    if (!match?.[1]) {
      return '';
    }

    return match[1].trim().replace(/^["']|["']$/g, '');
  }

  private readFrontmatterAuthors(frontmatter: string): string[] {
    const authors: string[] = [];
    const lines = frontmatter.split('\n');
    let current: { family?: string; given?: string; literal?: string } | null = null;
    let inAuthorBlock = false;

    for (const rawLine of lines) {
      const line = rawLine.replace(/\r/g, '');

      if (/^author:\s*$/.test(line)) {
        inAuthorBlock = true;
        current = null;
        continue;
      }

      if (inAuthorBlock && /^[A-Za-z][A-Za-z-]*:/.test(line)) {
        break;
      }

      if (!inAuthorBlock) {
        continue;
      }

      if (/^\s*-\s*$/.test(line)) {
        if (current) {
          authors.push(this.serializeFrontmatterAuthor(current));
        }
        current = {};
        continue;
      }

      const fieldMatch = line.match(/^\s+(family|given|literal):\s*(.+)$/);
      if (fieldMatch) {
        current ||= {};
        current[fieldMatch[1] as 'family' | 'given' | 'literal'] = fieldMatch[2]
          .trim()
          .replace(/^["']|["']$/g, '');
      }
    }

    if (current) {
      authors.push(this.serializeFrontmatterAuthor(current));
    }

    return authors.filter(Boolean);
  }

  private serializeFrontmatterAuthor(author: { family?: string; given?: string; literal?: string }): string {
    if (author.literal) {
      return this.normalizeTextForMatch(author.literal);
    }

    return this.normalizeTextForMatch([author.family, author.given].filter(Boolean).join(' '));
  }

  private normalizeAuthorForMatch(author: NonNullable<CSLJSON['author']>[number]): string {
    if (author.literal) {
      return this.normalizeTextForMatch(author.literal);
    }

    return this.normalizeTextForMatch([author.family, author.given].filter(Boolean).join(' '));
  }

  private normalizeTextForMatch(text?: string): string {
    return (text || '')
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\s\p{P}\p{S}]+/gu, '');
  }

  private normalizeIdentifier(value: string): string {
    return value.trim().toLowerCase();
  }

  private normalizeArxivId(value: string): string {
    return value
      .trim()
      .toLowerCase()
      .replace(/^arxiv:/, '')
      .replace(/v\d+$/, '');
  }

  private extractIssuedYear(cslJson: CSLJSON): string {
    const year = cslJson.issued?.['date-parts']?.[0]?.[0];
    return typeof year === 'number' && Number.isFinite(year) ? String(year) : '';
  }

  private escapeRegExp(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
}
