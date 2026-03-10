import axios from 'axios';
import { Fetcher, Identifier, SearchQuery, Candidate, CSLJSON } from '../types';
import { CONSTANTS } from '../constants';
import { CacheUtils, SimilarityUtils } from '../utils/string-utils';

/**
 * Crossref 数据获取器
 */
export class CrossrefFetcher implements Fetcher {
  name = 'crossref';
  private baseUrl = CONSTANTS.API_ENDPOINTS.CROSSREF;
  private httpClient: any;

  constructor() {
    this.httpClient = axios.create({
      baseURL: this.baseUrl,
      timeout: CONSTANTS.TIMEOUTS.API_REQUEST
    });
  }

  isEnabled(): boolean {
    return true; // 默认启用
  }

  /**
   * 通过标识符解析文献
   */
  async resolveById(identifier: Identifier): Promise<Candidate[]> {
    try {
      const cacheKey = `crossref_${identifier.type}_${identifier.value}`;
      const cached = CacheUtils.get<Candidate[]>(cacheKey);
      if (cached) return cached;

      let endpoint = '';
      let params: any = {};

      switch (identifier.type) {
        case 'doi':
          endpoint = `/works/${encodeURIComponent(identifier.value)}`;
          break;
        case 'isbn':
          endpoint = '/works';
          params = { isbn: identifier.value };
          break;
        default:
          return [];
      }

      const response = await this.httpClient.get(endpoint, { params });
      const candidates = this.normalizeResponse(response.data, identifier);
      
      CacheUtils.set(cacheKey, candidates);
      return candidates;
    } catch (error) {
      if (axios.isAxiosError(error) && error.response?.status === 404) {
        console.log(`[Crossref] 未命中: ${identifier.type}=${identifier.value}`);
        return [];
      }
      console.error('Crossref 查询失败:', error);
      return [];
    }
  }

  /**
   * 通过查询搜索文献
   */
  async searchByQuery(query: SearchQuery): Promise<Candidate[]> {
    try {
      const queryString = this.buildQueryString(query);
      if (!queryString) return [];

      const cacheKey = `crossref_search_${queryString}`;
      const cached = CacheUtils.get<Candidate[]>(cacheKey);
      if (cached) return cached;

      const response = await this.httpClient.get('/works', {
        params: {
          query: queryString,
          'query.title': query.title,
          'query.author': query.author,
          'query.container-title': query.container,
          rows: 10
        }
      });

      const normalizedCandidates = this.normalizeResponse(response.data, null);
      const candidates = this.rankAndFilterCandidates(normalizedCandidates, query);
      CacheUtils.set(cacheKey, candidates);
      return candidates;
    } catch (error) {
      console.error('Crossref 搜索失败:', error);
      return [];
    }
  }

  /**
   * 构建查询字符串
   */
  private buildQueryString(query: SearchQuery): string {
    const parts = [];
    
    if (query.title) parts.push(query.title);
    if (query.author) parts.push(query.author);
    if (query.year) parts.push(query.year.toString());
    
    return parts.join(' ');
  }

  /**
   * 对查询结果按题名/作者/年份重排并过滤低相关候选，降低错配率
   */
  private rankAndFilterCandidates(candidates: Candidate[], query: SearchQuery): Candidate[] {
    if (!query.title) return candidates;

    const normalizedQueryTitle = this.normalizeForComparison(query.title);
    const hasChinese = /[\u4e00-\u9fff]/.test(query.title);
    const titleThreshold = hasChinese ? 0.2 : 0.15;

    const ranked = candidates.map((candidate) => {
      const candidateTitle = this.normalizeForComparison(candidate.cslJson.title || '');
      const titleSimilarity = SimilarityUtils.calculateStringSimilarity(normalizedQueryTitle, candidateTitle);
      const authorOverlap = this.calculateAuthorHintMatch(query.author, candidate.cslJson.author);
      const yearConsistency = this.calculateYearHintConsistency(query.year, candidate.cslJson.issued);
      const score = (titleSimilarity * 0.75) + (authorOverlap * 0.15) + (yearConsistency * 0.10);

      return {
        ...candidate,
        confidence: score,
        scoreDetails: {
          ...candidate.scoreDetails,
          titleSimilarity,
          authorOverlap,
          yearConsistency,
          overallScore: score
        }
      };
    });

    const filtered = ranked
      .filter((candidate) => candidate.scoreDetails.titleSimilarity >= titleThreshold)
      .sort((a, b) => b.confidence - a.confidence);

    return filtered;
  }

  private normalizeForComparison(text: string): string {
    return text
      .toLowerCase()
      .normalize('NFKC')
      .replace(/[^a-z0-9\u4e00-\u9fff]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private calculateAuthorHintMatch(queryAuthor: string | undefined, candidateAuthors: CSLJSON['author']): number {
    if (!queryAuthor || !candidateAuthors || candidateAuthors.length === 0) {
      return 0;
    }

    const query = this.normalizeForComparison(queryAuthor);
    const candidate = this.normalizeForComparison(candidateAuthors
      .map(author => author.literal || `${author.family || ''} ${author.given || ''}`.trim())
      .join(' '));

    if (!query || !candidate) return 0;
    return SimilarityUtils.calculateStringSimilarity(query, candidate);
  }

  private calculateYearHintConsistency(queryYear: number | undefined, issued: CSLJSON['issued']): number {
    if (!queryYear || !issued?.['date-parts']?.[0]?.[0]) {
      return 0;
    }

    const candidateYear = issued['date-parts'][0][0];
    return SimilarityUtils.calculateYearConsistency(queryYear, candidateYear);
  }

  /**
   * 标准化 Crossref 响应数据
   */
  normalize(rawData: any): CSLJSON {
    const work = rawData.message || rawData;
    
    const cslJson: CSLJSON = {
      id: work.DOI || `crossref_${Date.now()}`,
      type: this.mapType(work.type || work.reference?.type),
      title: work.title?.[0] || '',
      author: this.normalizeAuthors(work.author),
      issued: work.published?.['date-parts'] ? 
        { 'date-parts': work.published['date-parts'] } : undefined,
      'container-title': work['container-title']?.[0] || '',
      volume: work.volume,
      issue: work.issue,
      page: work.page,
      DOI: work.DOI,
      URL: work.URL,
      ISBN: work.ISBN?.[0],
      ISSN: work.ISSN?.[0],
      publisher: work.publisher,
      abstract: work.abstract
    };

    return cslJson;
  }

  /**
   * 标准化作者信息
   */
  private normalizeAuthors(authors: any[]): any[] {
    if (!authors) return [];
    
    return authors.map(author => ({
      family: author.family,
      given: author.given,
      literal: author.name
    })).filter(author => author.family || author.literal);
  }

  /**
   * 映射文献类型
   */
  private mapType(crossrefType: string): string {
    const typeMap: Record<string, string> = {
      'journal-article': 'article-journal',
      'book': 'book',
      'book-chapter': 'chapter',
      'conference-paper': 'paper-conference',
      'dissertation': 'thesis',
      'report': 'report',
      'dataset': 'dataset',
      'software': 'software'
    };
    
    return typeMap[crossrefType] || 'article-journal';
  }

  /**
   * 标准化响应数据
   */
  private normalizeResponse(responseData: any, identifier: Identifier | null): Candidate[] {
    const message = responseData.message;
    
    if (!message) return [];
    
    // 单个作品
    if (message.DOI) {
      return [{
        source: this.name,
        rawData: message,
        cslJson: this.normalize(message),
        confidence: identifier ? 0.95 : 0.8,
        provenance: {
          provider: this.name,
          recordId: message.DOI,
          retrievedAt: new Date().toISOString(),
          apiUrl: `${this.baseUrl}/works/${message.DOI}`
        },
        scoreDetails: {
          titleSimilarity: 0,
          authorOverlap: 0,
          yearConsistency: 0,
          containerSimilarity: 0,
          identifierMatch: identifier ? 1 : 0,
          overallScore: identifier ? 0.95 : 0.8
        }
      }];
    }
    
    // 多个作品
    if (message.items) {
      return message.items.map((item: any, index: number) => ({
        source: this.name,
        rawData: item,
        cslJson: this.normalize(item),
        confidence: 0.8 - (index * 0.05), // 按排名递减
        provenance: {
          provider: this.name,
          recordId: item.DOI,
          retrievedAt: new Date().toISOString(),
          apiUrl: `${this.baseUrl}/works/${item.DOI}`
        },
        scoreDetails: {
          titleSimilarity: 0,
          authorOverlap: 0,
          yearConsistency: 0,
          containerSimilarity: 0,
          identifierMatch: 0,
          overallScore: 0.8 - (index * 0.05)
        }
      }));
    }
    
    return [];
  }
}
