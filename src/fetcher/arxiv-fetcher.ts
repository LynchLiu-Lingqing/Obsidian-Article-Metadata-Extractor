import axios from 'axios';
import { Candidate, CSLJSON, Fetcher, Identifier, SearchQuery } from '../types';
import { CONSTANTS } from '../constants';
import { CacheUtils, SimilarityUtils } from '../utils/string-utils';

interface ArxivEntry {
  id: string;
  title: string;
  summary?: string;
  published?: string;
  updated?: string;
  authors: string[];
  primaryCategory?: string;
  url?: string;
}

export class ArxivFetcher implements Fetcher {
  name = 'arxiv';
  private baseUrl = CONSTANTS.API_ENDPOINTS.ARXIV;
  private httpClient = axios.create({
    baseURL: this.baseUrl,
    timeout: CONSTANTS.TIMEOUTS.API_REQUEST,
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': 'obsidian-pdf-metadata-extractor/1.0 (mailto:local@example.invalid)'
    }
  });

  isEnabled(): boolean {
    return true;
  }

  async resolveById(identifier: Identifier): Promise<Candidate[]> {
    if (identifier.type !== 'arxiv') {
      return [];
    }

    const normalizedId = this.normalizeArxivId(identifier.value);
    if (!normalizedId) {
      return [];
    }

    const cacheKey = `arxiv_id_${normalizedId}`;
    const cached = CacheUtils.get<Candidate[]>(cacheKey);
    if (cached) {
      return cached;
    }

    try {
      const response = await this.httpClient.get('/query', {
        params: {
          search_query: `id:${normalizedId}`,
          start: 0,
          max_results: 5
        },
        responseType: 'text'
      });
      const candidates = this.normalizeFeed(response.data, identifier, {
        title: normalizedId
      });
      CacheUtils.set(cacheKey, candidates);
      return candidates;
    } catch (error) {
      console.error('arXiv 按标识符查询失败:', error);
      return [];
    }
  }

  async searchByQuery(query: SearchQuery): Promise<Candidate[]> {
    const queryString = this.buildSearchQuery(query);
    if (!queryString) {
      return [];
    }

    const cacheKey = `arxiv_search_${queryString}`;
    const cached = CacheUtils.get<Candidate[]>(cacheKey);
    if (cached) {
      return cached;
    }

    try {
      const response = await this.httpClient.get('/query', {
        params: {
          search_query: queryString,
          start: 0,
          max_results: 10,
          sortBy: 'relevance',
          sortOrder: 'descending'
        },
        responseType: 'text'
      });
      const candidates = this.normalizeFeed(response.data, null, query);
      CacheUtils.set(cacheKey, candidates);
      return candidates;
    } catch (error) {
      console.error('arXiv 搜索失败:', error);
      return [];
    }
  }

  normalize(rawData: ArxivEntry): CSLJSON {
    const year = rawData.published ? Number.parseInt(rawData.published.slice(0, 4), 10) : undefined;
    const arxivId = this.extractArxivIdFromUrl(rawData.id);

    return {
      id: arxivId || rawData.id,
      type: 'article-journal',
      title: rawData.title,
      author: rawData.authors.map((name) => this.normalizeAuthor(name)),
      issued: year ? { 'date-parts': [[year]] } : undefined,
      'container-title': 'arXiv preprint',
      URL: rawData.url || rawData.id,
      arXiv: arxivId,
      abstract: rawData.summary,
      genre: rawData.primaryCategory
    };
  }

  private normalizeFeed(responseText: string, identifier: Identifier | null, query: SearchQuery): Candidate[] {
    const entries = this.parseEntries(responseText);
    const normalized = entries.map((entry) => {
      const cslJson = this.normalize(entry);
      const titleSimilarity = query.title
        ? SimilarityUtils.calculateStringSimilarity(
          this.normalizeForComparison(query.title),
          this.normalizeForComparison(cslJson.title || '')
        )
        : 0.75;
      const authorOverlap = this.calculateAuthorHintMatch(query.author, cslJson.author);
      const yearConsistency = this.calculateYearHintConsistency(query.year, cslJson.issued);
      const identifierMatch = identifier?.type === 'arxiv' && cslJson.arXiv
        ? Number(this.normalizeArxivId(identifier.value) === this.normalizeArxivId(cslJson.arXiv))
        : 0;
      const overallScore = identifierMatch === 1
        ? 0.97
        : (titleSimilarity * 0.75) + (authorOverlap * 0.15) + (yearConsistency * 0.1);

      const candidate: Candidate = {
        source: this.name,
        rawData: entry,
        cslJson,
        confidence: overallScore,
        provenance: {
          provider: this.name,
          recordId: cslJson.arXiv || cslJson.id,
          retrievedAt: new Date().toISOString(),
          apiUrl: entry.id
        },
        scoreDetails: {
          titleSimilarity,
          authorOverlap,
          yearConsistency,
          containerSimilarity: 1,
          identifierMatch,
          overallScore
        }
      };

      return candidate;
    });

    return normalized
      .filter((candidate) => candidate.scoreDetails.identifierMatch === 1 || candidate.scoreDetails.titleSimilarity >= 0.18)
      .sort((a, b) => b.confidence - a.confidence);
  }

  private buildSearchQuery(query: SearchQuery): string {
    const parts: string[] = [];

    if (query.title) {
      parts.push(`ti:"${query.title}"`);
    }
    if (query.author) {
      parts.push(`au:"${query.author}"`);
    }
    if (query.year) {
      parts.push(`${query.year}`);
    }

    return parts.join(' AND ');
  }

  private parseEntries(xmlText: string): ArxivEntry[] {
    if (typeof DOMParser !== 'undefined') {
      const parser = new DOMParser();
      const doc = parser.parseFromString(xmlText, 'application/xml');
      const nodes = Array.from(doc.getElementsByTagName('entry'));
      return nodes.map((node) => {
        const title = this.readNodeText(node, 'title');
        const summary = this.readNodeText(node, 'summary');
        const id = this.readNodeText(node, 'id');
        const published = this.readNodeText(node, 'published');
        const updated = this.readNodeText(node, 'updated');
        const authors = Array.from(node.getElementsByTagName('author'))
          .map((authorNode) => this.readNodeText(authorNode, 'name'))
          .filter(Boolean);
        const primaryCategory = node.getElementsByTagName('arxiv:primary_category')[0]?.getAttribute('term')
          || node.getElementsByTagName('primary_category')[0]?.getAttribute('term')
          || undefined;
        const url = Array.from(node.getElementsByTagName('link'))
          .find((link) => link.getAttribute('rel') === 'alternate')
          ?.getAttribute('href') || undefined;

        return {
          id,
          title: this.cleanText(title),
          summary: this.cleanText(summary),
          published,
          updated,
          authors,
          primaryCategory,
          url
        };
      }).filter((entry) => entry.id && entry.title);
    }

    return [];
  }

  private readNodeText(parent: Element, tagName: string): string {
    const node = parent.getElementsByTagName(tagName)[0];
    return this.cleanText(node?.textContent || '');
  }

  private cleanText(value: string): string {
    return value.replace(/\s+/g, ' ').trim();
  }

  private normalizeAuthor(name: string): { family?: string; given?: string; literal?: string } {
    const parts = this.cleanText(name).split(/\s+/).filter(Boolean);
    if (parts.length <= 1) {
      return { literal: name };
    }
    return {
      family: parts[parts.length - 1],
      given: parts.slice(0, -1).join(' ')
    };
  }

  private calculateAuthorHintMatch(queryAuthor: string | undefined, candidateAuthors: CSLJSON['author']): number {
    if (!queryAuthor || !candidateAuthors || candidateAuthors.length === 0) {
      return 0;
    }

    const query = this.normalizeForComparison(queryAuthor);
    const candidate = this.normalizeForComparison(candidateAuthors
      .map((author) => author.literal || `${author.family || ''} ${author.given || ''}`.trim())
      .join(' '));

    return query && candidate ? SimilarityUtils.calculateStringSimilarity(query, candidate) : 0;
  }

  private calculateYearHintConsistency(queryYear: number | undefined, issued: CSLJSON['issued']): number {
    if (!queryYear || !issued?.['date-parts']?.[0]?.[0]) {
      return 0;
    }
    return SimilarityUtils.calculateYearConsistency(queryYear, issued['date-parts'][0][0]);
  }

  private normalizeForComparison(text: string): string {
    return text
      .toLowerCase()
      .normalize('NFKC')
      .replace(/[^a-z0-9\u4e00-\u9fff]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private extractArxivIdFromUrl(url: string): string {
    const match = url.match(/\/(?:abs|pdf)\/([^/?#]+)(?:\.pdf)?$/i);
    return match?.[1]?.trim() || '';
  }

  private normalizeArxivId(value: string): string {
    return value.trim().replace(/^arxiv:/i, '').replace(/v\d+$/i, '');
  }
}
