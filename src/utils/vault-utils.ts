import { App, TFile, Vault, TFolder, TAbstractFile } from 'obsidian';
import { FileUtils, NotificationUtils } from './file-utils';
import { CSLJSON } from '../types';

/**
 * Obsidian Vault 操作工具类
 */
export class VaultUtils {
  private app: App;
  private vault: Vault;

  constructor(app: App) {
    this.app = app;
    this.vault = app.vault;
  }

  /**
   * 检查目录是否存在，如果不存在则创建
   */
  async ensureDirectoryExists(dirPath: string): Promise<void> {
    if (!(await this.vault.adapter.exists(dirPath))) {
      await this.vault.createFolder(dirPath);
      NotificationUtils.showInfo(`创建目录: ${dirPath}`);
    }
  }

  /**
   * 获取目录中的所有文件
   */
  async getFilesInDirectory(dirPath: string): Promise<TFile[]> {
    const folder = this.app.vault.getAbstractFileByPath(dirPath);
    if (!folder || !(folder instanceof TFolder)) {
      return [];
    }
    
    const files: TFile[] = [];
    Vault.recurseChildren(folder, (file: TAbstractFile) => {
      if (file instanceof TFile) {
        files.push(file);
      }
    });
    
    return files;
  }

  /**
   * 读取文件内容
   */
  async readFile(file: TFile): Promise<ArrayBuffer> {
    try {
      const content = await this.vault.readBinary(file);
      return content;
    } catch (error) {
      throw new Error(`无法读取文件 ${file.path}: ${error.message}`);
    }
  }

  /**
   * 写入文件
   */
  async writeFile(path: string, data: ArrayBuffer): Promise<TFile> {
    try {
      const file = await this.vault.createBinary(path, data);
      return file;
    } catch (error) {
      throw new Error(`无法写入文件 ${path}: ${error.message}`);
    }
  }

  /**
   * 移动文件
   */
  async moveFile(sourcePath: string, targetPath: string): Promise<void> {
    try {
      await this.vault.rename(this.vault.getAbstractFileByPath(sourcePath)!, targetPath);
    } catch (error) {
      throw new Error(`无法移动文件 ${sourcePath} 到 ${targetPath}: ${error.message}`);
    }
  }

  /**
   * 重命名文件
   */
  async renameFile(oldPath: string, newName: string): Promise<void> {
    try {
      const file = this.vault.getAbstractFileByPath(oldPath);
      if (!file) {
        throw new Error(`文件不存在: ${oldPath}`);
      }
      
      const parentPath = oldPath.substring(0, oldPath.lastIndexOf('/'));
      const newPath = parentPath ? `${parentPath}/${newName}` : newName;
      
      await this.vault.rename(file, newPath);
    } catch (error) {
      throw new Error(`无法重命名文件: ${error.message}`);
    }
  }

  /**
   * 删除文件
   */
  async deleteFile(path: string): Promise<void> {
    try {
      const file = this.vault.getAbstractFileByPath(path);
      if (file) {
        await this.vault.delete(file);
      }
    } catch (error) {
      throw new Error(`无法删除文件 ${path}: ${error.message}`);
    }
  }

  /**
   * 检查文件是否存在
   */
  async fileExists(path: string): Promise<boolean> {
    return await this.vault.adapter.exists(path);
  }

  /**
   * 获取文件统计信息
   */
  async getFileStats(path: string): Promise<{ size: number; mtime: number } | null> {
    try {
      const stat = await this.vault.adapter.stat(path);
      return stat ? { size: stat.size, mtime: stat.mtime } : null;
    } catch {
      return null;
    }
  }

  /**
   * 创建文献笔记
   */
  async createLiteratureNote(
    path: string,
    cslJson: CSLJSON,
    content: string = ''
  ): Promise<TFile> {
    try {
      // 构造 YAML frontmatter
      const yamlFrontmatter = this.generateYAMLFrontmatter(cslJson);
      
      // 构造完整的笔记内容
      const noteContent = `---\n${yamlFrontmatter}---\n\n${content}`;
      
      // 创建文件
      const file = await this.vault.create(path, noteContent);
      return file;
    } catch (error) {
      throw new Error(`无法创建文献笔记 ${path}: ${error.message}`);
    }
  }

  /**
   * 更新现有文献笔记
   */
  async updateLiteratureNote(
    file: TFile,
    cslJson: CSLJSON,
    content: string = ''
  ): Promise<void> {
    try {
      // 读取现有内容
      const existingContent = await this.vault.read(file);
      
      // 分离 frontmatter 和正文
      const frontmatterEnd = existingContent.indexOf('---', 3);
      const bodyContent = frontmatterEnd !== -1 
        ? existingContent.substring(frontmatterEnd + 3).trim()
        : existingContent.trim();
      
      // 生成新的 YAML frontmatter
      const newYaml = this.generateYAMLFrontmatter(cslJson);
      const newContent = `---\n${newYaml}---\n\n${bodyContent}${content}`;
      
      // 更新文件
      await this.vault.modify(file, newContent);
    } catch (error) {
      throw new Error(`无法更新文献笔记 ${file.path}: ${error.message}`);
    }
  }

  /**
   * 生成 YAML frontmatter
   */
  private generateYAMLFrontmatter(cslJson: CSLJSON): string {
    const lines: string[] = [];
    
    // 基本字段
    lines.push(`id: ${cslJson.id}`);
    lines.push(`type: ${cslJson.type}`);
    
    if (cslJson.title) {
      lines.push(`title: ${this.escapeYAMLString(cslJson.title)}`);
    }
    
    // 作者字段
    if (cslJson.author && cslJson.author.length > 0) {
      lines.push('author:');
      cslJson.author.forEach(author => {
        lines.push('  -');
        if (author.family) lines.push(`    family: ${this.escapeYAMLString(author.family)}`);
        if (author.given) lines.push(`    given: ${this.escapeYAMLString(author.given)}`);
        if (author.literal) lines.push(`    literal: ${this.escapeYAMLString(author.literal)}`);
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
    
    // 其他字段
    if (cslJson.publisher) {
      lines.push(`publisher: ${this.escapeYAMLString(cslJson.publisher)}`);
    }
    if (cslJson.volume) lines.push(`volume: ${cslJson.volume}`);
    if (cslJson.issue) lines.push(`issue: ${cslJson.issue}`);
    if (cslJson.page) lines.push(`page: ${cslJson.page}`);
    if (cslJson.abstract) {
      lines.push(`abstract: ${this.escapeYAMLString(cslJson.abstract)}`);
    }
    
    return lines.join('\n') + '\n';
  }

  /**
   * 转义 YAML 字符串
   */
  private escapeYAMLString(str: string): string {
    // 如果字符串包含特殊字符，用引号包围
    if (/[:{}[\],&*#?|<>!=\-%@`]/.test(str) || str.includes('\n')) {
      return `"${str.replace(/"/g, '\\"')}"`;
    }
    return str;
  }

  /**
   * 获取相对路径（相对于 vault 根目录）
   */
  getRelativePath(absolutePath: string): string {
    // 移除 vault 根路径前缀
    const vaultRoot = this.vault.getRoot().path;
    if (absolutePath.startsWith(vaultRoot)) {
      return absolutePath.substring(vaultRoot.length).replace(/^\/+/, '');
    }
    return absolutePath;
  }

  /**
   * 获取绝对路径（相对于 vault 根目录）
   */
  getAbsolutePath(relativePath: string): string {
    const vaultRoot = this.vault.getRoot().path;
    return `${vaultRoot}/${relativePath}`.replace(/\/+/g, '/');
  }

  static getVaultId(app: App): string {
    const vaultName = typeof (app.vault as Vault & { getName?: () => string }).getName === 'function'
      ? (app.vault as Vault & { getName?: () => string }).getName?.() || 'vault'
      : 'vault';
    const rootPath = app.vault.getRoot().path || '/';
    const normalized = `${vaultName}:${rootPath}`;

    let hash = 0;
    for (let index = 0; index < normalized.length; index += 1) {
      hash = ((hash << 5) - hash) + normalized.charCodeAt(index);
      hash |= 0;
    }

    const slug = vaultName
      .normalize('NFKC')
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase() || 'vault';

    return `${slug}-${Math.abs(hash)}`;
  }
}
