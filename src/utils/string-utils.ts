import { CONSTANTS } from '../constants';
import { CSLJSON, CSLName } from '../types';

/**
 * 相似度计算工具类
 */
export class SimilarityUtils {
  /**
   * 计算两个字符串的相似度（0-1之间）
   */
  static calculateStringSimilarity(str1: string, str2: string): number {
    if (!str1 || !str2) return 0;
    
    const s1 = str1.toLowerCase().trim();
    const s2 = str2.toLowerCase().trim();
    
    if (s1 === s2) return 1;
    if (s1.length === 0 || s2.length === 0) return 0;
    
    // 使用编辑距离算法
    return this.calculateLevenshteinSimilarity(s1, s2);
  }

  /**
   * 基于 Levenshtein 距离的相似度计算
   */
  private static calculateLevenshteinSimilarity(s1: string, s2: string): number {
    const longer = s1.length > s2.length ? s1 : s2;
    const shorter = s1.length > s2.length ? s2 : s1;
    
    if (longer.length === 0) return 1.0;
    
    const distance = this.levenshteinDistance(longer, shorter);
    return (longer.length - distance) / longer.length;
  }

  /**
   * Levenshtein 距离计算
   */
  private static levenshteinDistance(s1: string, s2: string): number {
    const matrix = Array(s2.length + 1).fill(null).map(() => 
      Array(s1.length + 1).fill(null)
    );

    for (let i = 0; i <= s1.length; i++) {
      matrix[0][i] = i;
    }

    for (let j = 0; j <= s2.length; j++) {
      matrix[j][0] = j;
    }

    for (let j = 1; j <= s2.length; j++) {
      for (let i = 1; i <= s1.length; i++) {
        const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
        matrix[j][i] = Math.min(
          matrix[j][i - 1] + 1,     // insertion
          matrix[j - 1][i] + 1,     // deletion
          matrix[j - 1][i - 1] + cost // substitution
        );
      }
    }

    return matrix[s2.length][s1.length];
  }

  /**
   * 计算作者重合度
   */
  static calculateAuthorOverlap(authors1: CSLName[], authors2: CSLName[]): number {
    if (!authors1 || !authors2 || authors1.length === 0 || authors2.length === 0) {
      return 0;
    }

    const set1 = new Set(authors1.map(a => this.normalizeAuthorName(a)));
    const set2 = new Set(authors2.map(a => this.normalizeAuthorName(a)));

    const intersection = [...set1].filter(x => set2.has(x));
    const union = new Set([...set1, ...set2]);

    return union.size > 0 ? intersection.length / union.size : 0;
  }

  /**
   * 标准化作者姓名用于比较
   */
  private static normalizeAuthorName(author: CSLName): string {
    if (author.literal) {
      return author.literal.toLowerCase().replace(/\s+/g, '');
    }
    
    const parts = [];
    if (author.family) parts.push(author.family.toLowerCase());
    if (author.given) parts.push(author.given.toLowerCase());
    
    return parts.join('').replace(/\s+/g, '');
  }

  /**
   * 计算年份一致性
   */
  static calculateYearConsistency(year1: number | undefined, year2: number | undefined): number {
    if (year1 === undefined || year2 === undefined) return 0;
    if (year1 === year2) return 1;
    
    const diff = Math.abs(year1 - year2);
    if (diff <= 1) return 0.8;  // 相差1年
    if (diff <= 2) return 0.6;  // 相差2年
    if (diff <= 5) return 0.3;  // 相差5年以内
    return 0;                   // 相差超过5年
  }

  /**
   * 计算容器标题相似度
   */
  static calculateContainerSimilarity(container1: string | undefined, container2: string | undefined): number {
    if (!container1 || !container2) return 0;
    
    // 移除常见的期刊前缀/后缀进行比较
    const clean1 = this.cleanContainerName(container1);
    const clean2 = this.cleanContainerName(container2);
    
    return this.calculateStringSimilarity(clean1, clean2);
  }

  /**
   * 清理容器名称
   */
  private static cleanContainerName(name: string): string {
    return name
      .toLowerCase()
      .replace(/^the\s+/i, '')
      .replace(/\sjournal\b/i, '')
      .replace(/\smagazine\b/i, '')
      .replace(/\sreview\b/i, '')
      .replace(/\stransactions\b/i, '')
      .replace(/\sproceedings\b/i, '')
      .trim();
  }

  /**
   * 加权综合评分
   */
  static calculateWeightedScore(scores: {
    title: number;
    author: number;
    year: number;
    container: number;
    identifier: number;
  }): number {
    return (
      scores.title * CONSTANTS.SCORING_WEIGHTS.TITLE_SIMILARITY +
      scores.author * CONSTANTS.SCORING_WEIGHTS.AUTHOR_OVERLAP +
      scores.year * CONSTANTS.SCORING_WEIGHTS.YEAR_CONSISTENCY +
      scores.container * CONSTANTS.SCORING_WEIGHTS.CONTAINER_SIMILARITY +
      scores.identifier * CONSTANTS.SCORING_WEIGHTS.IDENTIFIER_MATCH
    );
  }
}

/**
 * 日期处理工具类
 */
export class DateUtils {
  /**
   * 解析日期字符串
   */
  static parseDate(dateStr: string): Date | null {
    if (!dateStr) return null;
    
    // 尝试多种日期格式
    for (const format of CONSTANTS.DATE_FORMATS) {
      const parsed = this.parseWithFormat(dateStr, format);
      if (parsed) return parsed;
    }
    
    // 尝试原生解析
    const nativeParsed = new Date(dateStr);
    if (!isNaN(nativeParsed.getTime())) {
      return nativeParsed;
    }
    
    return null;
  }

  /**
   * 按指定格式解析日期
   */
  private static parseWithFormat(dateStr: string, format: string): Date | null {
    // 简单的格式解析实现
    const cleaned = dateStr.replace(/[^\d\-\/]/g, '');
    
    if (format === 'YYYY') {
      const year = parseInt(cleaned);
      if (!isNaN(year) && year >= 1900 && year <= 2100) {
        return new Date(year, 0, 1);
      }
    } else if (format.includes('YYYY') && format.includes('MM') && format.includes('DD')) {
      const parts = cleaned.split(/[-\/]/);
      if (parts.length >= 3) {
        const year = parseInt(parts[0]);
        const month = parseInt(parts[1]) - 1; // JS月份从0开始
        const day = parseInt(parts[2]);
        
        if (!isNaN(year) && !isNaN(month) && !isNaN(day)) {
          const date = new Date(year, month, day);
          if (date.getFullYear() === year && date.getMonth() === month && date.getDate() === day) {
            return date;
          }
        }
      }
    }
    
    return null;
  }

  /**
   * 格式化日期为 CSL-JSON 格式
   */
  static formatForCSL(date: Date): any {
    return {
      'date-parts': [[date.getFullYear(), date.getMonth() + 1, date.getDate()]]
    };
  }

  /**
   * 从 CSL-JSON 日期对象提取年份
   */
  static extractYearFromCSL(cslDate: any): number | undefined {
    if (cslDate && cslDate['date-parts'] && cslDate['date-parts'][0]) {
      return cslDate['date-parts'][0][0];
    }
    return undefined;
  }
}

/**
 * 缓存工具类
 */
export class CacheUtils {
  private static cache: Map<string, { data: unknown; timestamp: number; size: number }> = new Map();
  private static namespace = 'global';
  private static ttlMs = CONSTANTS.CACHE.TTL;
  private static maxItems = CONSTANTS.CACHE.MAX_ITEMS;
  private static maxBytes = 4 * 1024 * 1024;

  static configure(options: {
    namespace?: string;
    ttlMs?: number;
    maxItems?: number;
    maxBytes?: number;
  }): void {
    if (options.namespace) {
      this.namespace = options.namespace;
    }
    if (Number.isFinite(options.ttlMs) && Number(options.ttlMs) > 0) {
      this.ttlMs = Number(options.ttlMs);
    }
    if (Number.isFinite(options.maxItems) && Number(options.maxItems) > 0) {
      this.maxItems = Math.floor(Number(options.maxItems));
    }
    if (Number.isFinite(options.maxBytes) && Number(options.maxBytes) > 0) {
      this.maxBytes = Math.floor(Number(options.maxBytes));
    }
    this.cleanup();
  }

  private static toNamespacedKey(key: string): string {
    return `${this.namespace}:${key}`;
  }

  private static estimateSize(data: unknown): number {
    try {
      return JSON.stringify(data).length;
    } catch {
      return 256;
    }
  }

  private static totalBytes(): number {
    let bytes = 0;
    for (const item of this.cache.values()) {
      bytes += item.size;
    }
    return bytes;
  }

  private static evictIfNeeded(incomingSize: number): void {
    while (
      this.cache.size >= this.maxItems ||
      this.totalBytes() + incomingSize > this.maxBytes
    ) {
      const oldestKey = this.cache.keys().next().value as string | undefined;
      if (!oldestKey) break;
      this.cache.delete(oldestKey);
    }
  }

  /**
   * 获取缓存项
   */
  static get<T>(key: string): T | null {
    const item = this.cache.get(this.toNamespacedKey(key));
    if (!item) return null;

    // 检查是否过期
    if (Date.now() - item.timestamp > this.ttlMs) {
      this.cache.delete(this.toNamespacedKey(key));
      return null;
    }

    return item.data as T;
  }

  /**
   * 设置缓存项
   */
  static set(key: string, data: unknown): void {
    const namespacedKey = this.toNamespacedKey(key);
    const estimatedSize = this.estimateSize(data);
    this.cache.delete(namespacedKey);
    this.evictIfNeeded(estimatedSize);

    this.cache.set(namespacedKey, {
      data,
      timestamp: Date.now(),
      size: estimatedSize
    });
  }

  /**
   * 清除所有缓存
   */
  static clear(): void {
    this.cache.clear();
  }

  /**
   * 清除过期项
   */
  static cleanup(): void {
    const now = Date.now();
    for (const [key, item] of this.cache.entries()) {
      if (now - item.timestamp > this.ttlMs) {
        this.cache.delete(key);
      }
    }
  }
}