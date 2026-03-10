import axios from 'axios';
import { Fetcher, Identifier, SearchQuery, Candidate, CSLJSON } from '../types';
import { CONSTANTS } from '../constants';
import { CacheUtils, SimilarityUtils } from '../utils/string-utils';

/**
 * OpenAlex 数据获取器
 */
export class OpenAlexFetcher implements Fetcher {
  name = 'openalex';
  private baseUrl = CONSTANTS.API_ENDPOINTS.OPENALEX;
  private httpClient: any;

  constructor() {
    this.httpClient = axios.create({
      baseURL: this.baseUrl,
      timeout: CONSTANTS.TIMEOUTS.API_REQUEST,
      headers: {
        'Content-Type': 'application/json'
      }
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
      const cacheKey = `openalex_${identifier.type}_${identifier.value}`;
      const cached = CacheUtils.get<Candidate[]>(cacheKey);
      if (cached) return cached;

      let endpoint = '';
      
      switch (identifier.type) {
        case 'doi':
          // OpenAlex DOI 查询需要特殊处理
          endpoint = `/works/doi:${encodeURIComponent(identifier.value)}`;
          break;
        case 'pmid':
          endpoint = `/works/pmid:${identifier.value}`;
          break;
        default:
          return [];
      }

      const response = await this.httpClient.get(endpoint);
      const candidates = this.normalizeResponse(response.data, identifier);
      
      CacheUtils.set(cacheKey, candidates);
      return candidates;
    } catch (error) {
      if (axios.isAxiosError(error) && error.response?.status === 404) {
        console.log(`[OpenAlex] 未命中: ${identifier.type}=${identifier.value}`);
        return [];
      }
      console.error('OpenAlex 查询失败:', error);
      return [];
    }
  }

  /**
   * 通过查询搜索文献
   */
  async searchByQuery(query: SearchQuery): Promise<Candidate[]> {
    try {
      const queryString = this.buildSearchQuery(query);
      if (!queryString) return [];

      const cacheKey = `openalex_search_${queryString}`;
      const cached = CacheUtils.get<Candidate[]>(cacheKey);
      if (cached) return cached;

      const response = await this.httpClient.get('/works', {
        params: {
          search: queryString,
          per_page: 10,
          sort: 'relevance_score:desc'
        }
      });

      const normalizedCandidates = this.normalizeResponse(response.data, null);
      const candidates = this.rankAndFilterCandidates(normalizedCandidates, query);
      CacheUtils.set(cacheKey, candidates);
      return candidates;
    } catch (error) {
      console.error('OpenAlex 搜索失败:', error);
      return [];
    }
  }

  /**
   * 构建搜索查询
   */
  private buildSearchQuery(query: SearchQuery): string {
    const parts = [];
    
    if (query.title) {
      parts.push(`${query.title}`);
    }
    
    if (query.author) {
      parts.push(`author:"${query.author}"`);
    }
    
    if (query.year) {
      parts.push(`publication_year:${query.year}`);
    }
    
    return parts.join(' ');
  }

  private rankAndFilterCandidates(candidates: Candidate[], query: SearchQuery): Candidate[] {
    if (!query.title) return candidates;

    const normalizedQueryTitle = this.normalizeForComparison(query.title);
    const titleThreshold = /[\u4e00-\u9fff]/.test(query.title) ? 0.2 : 0.18;

    return candidates
      .map((candidate) => {
        const titleSimilarity = SimilarityUtils.calculateStringSimilarity(
          normalizedQueryTitle,
          this.normalizeForComparison(candidate.cslJson.title || '')
        );
        const authorOverlap = this.calculateAuthorHintMatch(query.author, candidate.cslJson.author);
        const yearConsistency = this.calculateYearHintConsistency(query.year, candidate.cslJson.issued);
        const score = (titleSimilarity * 0.72) + (authorOverlap * 0.18) + (yearConsistency * 0.1);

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
      })
      .filter((candidate) => candidate.scoreDetails.titleSimilarity >= titleThreshold)
      .sort((a, b) => b.confidence - a.confidence);
  }

  private normalizeForComparison(text: string): string {
    return text
      .toLowerCase()
      .normalize('NFKC')
      .replace(/[:：\-–—]+/g, ' ')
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

    return SimilarityUtils.calculateYearConsistency(queryYear, issued['date-parts'][0][0]);
  }

  /**
   * 标准化 OpenAlex 响应数据
   */
  normalize(rawData: any): CSLJSON {
    // 处理单个作品或作品数组
    const work = Array.isArray(rawData) ? rawData[0] : rawData;
    if (!work) return {} as CSLJSON;

    const cslJson: CSLJSON = {
      id: work.id?.split('/').pop() || `openalex_${Date.now()}`,
      type: this.mapType(work.type),
      title: work.title || '',
      author: this.normalizeAuthors(work.authorships),
      issued: work.publication_date ? 
        { 'date-parts': [[parseInt(work.publication_date.substring(0, 4))]] } : undefined,
      'container-title': work.primary_location?.source?.display_name || '',
      volume: work.biblio?.volume,
      issue: work.biblio?.issue,
      page: work.biblio?.first_page ? 
        `${work.biblio.first_page}-${work.biblio.last_page}` : undefined,
      DOI: work.doi?.replace('https://doi.org/', ''),
      URL: work.id,
      ISSN: work.primary_location?.source?.issn_l,
      publisher: work.primary_location?.source?.host_organization_name,
      abstract: work.abstract
    };

    return cslJson;
  }

  /**
   * 标准化作者信息
   */
  private normalizeAuthors(authorships: any[]): any[] {
    if (!authorships) return [];
    
    return authorships.map(au => {
      const author = au.author;
      if (!author) return null;
      
      // 从 displayName 中分离姓名
      const displayName = author.display_name || '';
      const nameParts = displayName.split(' ');
      
      if (nameParts.length >= 2) {
        return {
          family: nameParts[nameParts.length - 1],
          given: nameParts.slice(0, -1).join(' ')
        };
      } else {
        return {
          literal: displayName
        };
      }
    }).filter(Boolean);
  }

  /**
   * 映射文献类型
   */
  private mapType(openAlexType: string): string {
    const typeMap: Record<string, string> = {
      'article': 'article-journal',
      'book': 'book',
      'book-chapter': 'chapter',
      'conference-paper': 'paper-conference',
      'dissertation': 'thesis',
      'report': 'report',
      'dataset': 'dataset',
      'software': 'software',
      'editorial': 'article-journal',
      'letter': 'article-journal',
      'review': 'article-journal'
    };
    
    return typeMap[openAlexType] || 'article-journal';
  }

  /**
   * 标准化响应数据
   */
  private normalizeResponse(responseData: any, identifier: Identifier | null): Candidate[] {
    const results = responseData.results || (Array.isArray(responseData) ? responseData : [responseData]);
    
    if (!results || results.length === 0) return [];
    
    return results.map((work: any, index: number) => ({
      source: this.name,
      rawData: work,
      cslJson: this.normalize(work),
      confidence: identifier ? 0.93 : (0.85 - (index * 0.05)),
      provenance: {
        provider: this.name,
        recordId: work.id?.split('/').pop() || work.doi?.replace('https://doi.org/', ''),
        retrievedAt: new Date().toISOString(),
        apiUrl: work.id
      },
      scoreDetails: {
        titleSimilarity: 0,
        authorOverlap: 0,
        yearConsistency: 0,
        containerSimilarity: 0,
        identifierMatch: identifier ? 1 : 0,
        overallScore: identifier ? 0.93 : (0.85 - (index * 0.05))
      }
    }));
  }
}
