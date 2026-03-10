import { createHash } from 'crypto';
import { Notice } from 'obsidian';
import { CONSTANTS } from '../constants';
import { CSLName } from '../types';

/**
 * 文件操作工具函数
 */
export class FileUtils {
  /**
   * 计算文件 SHA256 哈希值
   */
  static async calculateFileHash(file: File): Promise<string> {
    if (typeof file.arrayBuffer === 'function') {
      const buffer = await file.arrayBuffer();
      const hash = createHash('sha256');
      hash.update(new Uint8Array(buffer));
      return hash.digest('hex');
    }

    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const hash = createHash('sha256');
          hash.update(new Uint8Array(reader.result as ArrayBuffer));
          resolve(hash.digest('hex'));
        } catch (error) {
          reject(error);
        }
      };
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(file);
    });
  }

  /**
   * 检查文件扩展名是否支持
   */
  static isSupportedFile(filename: string): boolean {
    const ext = filename.toLowerCase().slice(filename.lastIndexOf('.'));
    return CONSTANTS.SUPPORTED_EXTENSIONS.includes(ext);
  }

  /**
   * 获取文件扩展名
   */
  static getFileExtension(filename: string): string {
    return filename.slice(filename.lastIndexOf('.')).toLowerCase();
  }

  /**
   * 获取不带扩展名的文件名
   */
  static getBaseName(filename: string): string {
    return filename.slice(0, filename.lastIndexOf('.'));
  }

  /**
   * 使文件名安全化（移除非法字符）
   */
  static sanitizeFilename(filename: string, maxLength: number = CONSTANTS.CACHE.MAX_ITEMS): string {
    // 移除非法字符
    let sanitized = filename.replace(CONSTANTS.ILLEGAL_FILENAME_CHARS, '');
    
    // 压缩多余空白字符
    sanitized = sanitized.replace(/\s+/g, ' ').trim();
    
    // 限制长度
    if (sanitized.length > maxLength) {
      sanitized = sanitized.substring(0, maxLength);
    }
    
    return sanitized || 'unnamed';
  }

  /**
   * 生成唯一的文件名（处理冲突）
   */
  static generateUniqueFilename(baseName: string, existingNames: Set<string>, suffix?: string): string {
    let filename = baseName;
    let counter = 1;
    
    while (existingNames.has(filename)) {
      if (suffix) {
        filename = `${baseName}-${suffix}`;
      } else {
        filename = `${baseName} (${counter})`;
        counter++;
      }
    }
    
    return filename;
  }

  /**
   * 构建相对路径
   */
  static buildRelativePath(baseDir: string, filename: string): string {
    return `${baseDir}${filename}`;
  }

  /**
   * 检查文件大小是否在允许范围内
   */
  static isValidFileSize(size: number): boolean {
    return size >= CONSTANTS.FILE_SIZE_LIMITS.PDF_MIN_SIZE && 
           size <= CONSTANTS.FILE_SIZE_LIMITS.PDF_MAX_SIZE;
  }
}

/**
 * 字符串处理工具函数
 */
export class StringUtils {
  /**
   * 提取 DOI
   */
  static extractDOI(text: string): string | null {
    const match = text.match(CONSTANTS.DOI_REGEX);
    return match ? match[1] : null;
  }

  /**
   * 提取 ISBN
   */
  static extractISBN(text: string): string | null {
    const match = text.match(CONSTANTS.ISBN_REGEX);
    return match ? match[1].replace(/[-\s]/g, '') : null;
  }

  /**
   * 提取 PMID
   */
  static extractPMID(text: string): string | null {
    const match = text.match(CONSTANTS.PMID_REGEX);
    return match ? match[1] : null;
  }

  /**
   * 提取 arXiv ID
   */
  static extractArXiv(text: string): string | null {
    const match = text.match(CONSTANTS.ARXIV_REGEX);
    return match ? match[1] : null;
  }

  /**
   * 中文标点符号标准化
   */
  static normalizeChinesePunctuation(text: string): string {
    let normalized = text;
    for (const [chinese, english] of Object.entries(CONSTANTS.CHINESE_PUNCTUATION_MAP)) {
      normalized = normalized.replace(new RegExp(chinese, 'g'), english);
    }
    return normalized;
  }

  /**
   * 全半角字符转换
   */
  static convertFullWidthToHalfWidth(text: string): string {
    let converted = text;
    for (const [full, half] of Object.entries(CONSTANTS.FULL_HALF_WIDTH_MAP)) {
      converted = converted.replace(new RegExp(full, 'g'), half);
    }
    return converted;
  }

  /**
   * 文本清理和标准化
   */
  static cleanText(text: string): string {
    return text
      .trim()
      .replace(/\s+/g, ' ')
      .normalize('NFKC'); // Unicode 标准化
  }

  /**
   * 标题大小写标准化
   */
  static titleCase(text: string): string {
    return text.toLowerCase().split(' ').map(word => 
      word.charAt(0).toUpperCase() + word.slice(1)
    ).join(' ');
  }

  /**
   * 作者姓名格式化
   */
  static formatAuthorName(author: CSLName): string {
    if (author.literal) return author.literal;
    if (author.family && author.given) {
      return `${author.family}, ${author.given}`;
    }
    return author.family || author.given || '';
  }

  /**
   * 生成 citekey
   */
  static generateCitekey(authors: CSLName[], year?: number, title?: string): string {
    let citekey = '';
    
    // 添加作者信息
    if (authors && authors.length > 0) {
      const firstAuthor = authors[0];
      const authorName = (firstAuthor.family || firstAuthor.literal || '').trim();
      if (authorName) {
        citekey += authorName
          .normalize('NFKC')
          .toLowerCase()
          .replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, '');
      }
    }
    
    // 添加年份
    if (year) {
      citekey += year.toString();
    }
    
    // 如果没有足够的信息，使用标题的一部分
    if (!citekey && title) {
      const cleanTitle = title
        .normalize('NFKC')
        .toLowerCase()
        .replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, '');
      citekey = cleanTitle.substring(0, 8);
    }
    
    return citekey || 'unknown';
  }
}

/**
 * 验证工具函数
 */
export class ValidationUtils {
  /**
   * 验证 DOI 格式
   */
  static isValidDOI(doi: string): boolean {
    return CONSTANTS.DOI_REGEX.test(doi);
  }

  /**
   * 验证 ISBN 格式
   */
  static isValidISBN(isbn: string): boolean {
    const cleanISBN = isbn.replace(/[-\s]/g, '');
    if (cleanISBN.length === 10) {
      return this.isValidISBN10(cleanISBN);
    } else if (cleanISBN.length === 13) {
      return this.isValidISBN13(cleanISBN);
    }
    return false;
  }

  private static isValidISBN10(isbn: string): boolean {
    if (!/^\d{9}[\dX]$/.test(isbn)) return false;
    
    let sum = 0;
    for (let i = 0; i < 9; i++) {
      sum += parseInt(isbn[i]) * (10 - i);
    }
    
    const checkDigit = isbn[9] === 'X' ? 10 : parseInt(isbn[9]);
    sum += checkDigit;
    
    return sum % 11 === 0;
  }

  private static isValidISBN13(isbn: string): boolean {
    if (!/^\d{13}$/.test(isbn)) return false;
    
    let sum = 0;
    for (let i = 0; i < 12; i++) {
      const digit = parseInt(isbn[i]);
      sum += i % 2 === 0 ? digit : digit * 3;
    }
    
    const checkDigit = (10 - (sum % 10)) % 10;
    return checkDigit === parseInt(isbn[12]);
  }

  /**
   * 验证年份格式
   */
  static isValidYear(year: number): boolean {
    const currentYear = new Date().getFullYear();
    return year >= 1900 && year <= currentYear + 5;
  }

  /**
   * 验证 CSL-JSON 对象的基本完整性
   */
  static isValidCSLJSON(csl: any): boolean {
    return csl && 
           typeof csl.id === 'string' && 
           typeof csl.type === 'string' &&
           csl.title;
  }
}

/**
 * 通知工具函数
 */
export class NotificationUtils {
  static showSuccess(message: string): void {
    new Notice(`✅ ${message}`, 5000);
  }

  static showError(message: string): void {
    new Notice(`❌ ${message}`, 10000);
  }

  static showWarning(message: string): void {
    new Notice(`⚠️ ${message}`, 7000);
  }

  static showInfo(message: string): void {
    new Notice(`ℹ️ ${message}`, 5000);
  }
}
