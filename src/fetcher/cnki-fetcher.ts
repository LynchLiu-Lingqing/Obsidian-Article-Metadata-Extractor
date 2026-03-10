import { Candidate, CSLJSON, Fetcher, Identifier, SearchQuery } from '../types';
import { NotificationUtils } from '../utils/file-utils';
import { CacheUtils } from '../utils/string-utils';
import { parseCnkiRefworksToCsl } from '../utils/cnki-refworks-parser';
import {
  readCnkiSessionCredentials
} from '../utils/cnki-session-utils';
import * as http from 'http';
import * as https from 'https';

/**
 * CNKI (中国知网) 数据获取器
 * 注意：此功能需要用户主动启用；无凭据可尝试但命中率与稳定性较低
 */
export class CNKIFetcher implements Fetcher {
  name = 'cnki';
  private baseUrl = 'https://kns.cnki.net';
  private overseaUrl = 'https://chn.oversea.cnki.net';
  private isEnabledFlag: boolean = false;
  private credentials: { cookie: string; userAgent?: string } | null = null;
  private lastVerificationUrl: string | null = null;
  private readonly defaultKuaKuCode =
    'YSTT4HG0,LSTPFY1C,JUP3MUPD,MPMFIG1A,WQ0UVIAA,BLZOG7CK,PWFIRAGL,EMRPGLPA,NLBO1Z6R,NN3FJMUV';
  private readonly defaultUserAgent =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:131.0) Gecko/20100101 Firefox/131.0';

  constructor(credentials?: { cookie: string; userAgent?: string }, enabled: boolean = false) {
    this.credentials = credentials || null;
    this.isEnabledFlag = enabled;
  }

  /**
   * 检查是否启用
   */
  isEnabled(): boolean {
    return this.isEnabledFlag;
  }

  /**
   * 启用 CNKI 集成
   */
  enable(credentials: { cookie: string; userAgent: string }): void {
    this.credentials = credentials;
    this.isEnabledFlag = true;
  }

  /**
   * 禁用 CNKI 集成
   */
  disable(): void {
    this.isEnabledFlag = false;
    this.credentials = null;
  }

  /**
   * 通过标识符解析文献（CNKI 主要通过标题搜索）
   */
  async resolveById(identifier: Identifier): Promise<Candidate[]> {
    if (!this.isEnabled()) {
      return [];
    }

    try {
      if (identifier.type === 'doi') {
        console.log(`[CNKI] 收到 DOI 查询请求: ${identifier.value}，尝试 DOI 关键词检索`);
        const candidates = await this.searchByQuery({ title: identifier.value });
        if (candidates.length === 0) return [];

        return candidates.map(candidate => ({
          ...candidate,
          confidence: Math.max(candidate.confidence, 0.88),
          scoreDetails: {
            ...candidate.scoreDetails,
            identifierMatch: 1,
            overallScore: Math.max(candidate.scoreDetails.overallScore, 0.88)
          }
        }));
      }
      
      return [];
    } catch (error) {
      console.error('CNKI 标识符查询失败:', error);
      NotificationUtils.showWarning('CNKI 查询失败，请检查网络连接和凭据');
      return [];
    }
  }

  /**
   * 通过查询搜索文献
   */
  async searchByQuery(
    query: SearchQuery
  ): Promise<Candidate[]> {
    if (!this.isEnabled()) {
      return [];
    }

    try {
      await this.tryAutoSyncCnkiSession();
      const normalizedCookie = this.normalizeCookieHeader(this.credentials?.cookie || '');
      const normalizedUserAgent = this.normalizeUserAgent(this.credentials?.userAgent || '');
      const hasCookie = !!normalizedCookie;
      const hasUserAgent = !!normalizedUserAgent;
      console.log(
        `[CNKI] 凭据状态: cookie=${hasCookie ? `provided(${normalizedCookie.length})` : 'missing'}, userAgent=${hasUserAgent ? 'provided' : 'missing'}`
      );

      const queryStrings = this.buildCNKIQueryVariants(query);
      if (queryStrings.length === 0) return [];

      const dbCodes = ['SCDB', 'CJFD', 'CDFD', 'CMFD', 'CCND', 'CPFD', 'CFLS'];
      let blockedByClientDetected = false;
      let postFallbackTriedAny = false;
      let verificationUrlHintAny: string | null = null;

      for (const queryString of queryStrings) {
        const cacheKey = `cnki_search_${queryString}`;
        const cached = CacheUtils.get<Candidate[]>(cacheKey);
        if (Array.isArray(cached) && cached.length > 0) {
          return cached;
        }

        console.log(`[CNKI] 开始检索: ${queryString}`);
        this.lastVerificationUrl = null;

        let candidates: Candidate[] = [];
        let postFallbackTried = false;
        let verificationUrlHint: string | null = null;

        const safeRequest = async (label: string, requestFn: () => Promise<string>): Promise<string> => {
          try {
            return await requestFn();
          } catch (error) {
            const errMessage = (error as Error)?.message || String(error);
            if (this.isClientBlockedError(error)) {
              blockedByClientDetected = true;
              console.warn(`[CNKI] ${label} 被客户端拦截: ${errMessage}`);
            } else {
              console.warn(`[CNKI] ${label} 请求失败: ${errMessage}`);
            }
            return '';
          }
        };

        const tryPostFallback = async (): Promise<Candidate[]> => {
          if (postFallbackTried) {
            return [];
          }
          postFallbackTried = true;
          console.warn('[CNKI] 尝试 POST brief/grid 通道');

          const postHtml = await safeRequest('POST brief/grid', () =>
            this.fetchByBriefGrid(queryString, query)
          );
          if (postHtml) {
            verificationUrlHint = verificationUrlHint || this.extractVerificationUrl(postHtml);
            if (verificationUrlHint) {
              this.lastVerificationUrl = verificationUrlHint;
              verificationUrlHintAny = verificationUrlHintAny || verificationUrlHint;
            }
            if (!this.isVerificationPage(postHtml)) {
              const postParsed = await this.parseSearchResults(postHtml, query, this.baseUrl);
              if (postParsed.length > 0) {
                return postParsed;
              }
            }
          }

          const overseaHtml = await safeRequest('POST oversea/grid', () =>
            this.fetchByOverseaGrid(queryString, query)
          );
          if (overseaHtml) {
            verificationUrlHint = verificationUrlHint || this.extractVerificationUrl(overseaHtml);
            if (verificationUrlHint) {
              this.lastVerificationUrl = verificationUrlHint;
              verificationUrlHintAny = verificationUrlHintAny || verificationUrlHint;
            }
            if (!this.isVerificationPage(overseaHtml)) {
              const overseaParsed = await this.parseSearchResults(overseaHtml, query, this.overseaUrl);
              if (overseaParsed.length > 0) {
                return overseaParsed;
              }
            }
          }

          return [];
        };

        const postFirstCandidates = await tryPostFallback();
        if (postFirstCandidates.length > 0) {
          console.log(`[CNKI] POST-first 命中: ${queryString} -> ${postFirstCandidates.length} 条`);
          CacheUtils.set(cacheKey, postFirstCandidates);
          return postFirstCandidates;
        }

        for (const dbcode of dbCodes) {
          const html = await safeRequest(`GET defaultresult(${dbcode})`, () =>
            this.fetchByDefaultResultIndex(queryString, dbcode)
          );
          if (!html) continue;

          verificationUrlHint = verificationUrlHint || this.extractVerificationUrl(html);
          if (verificationUrlHint) {
            this.lastVerificationUrl = verificationUrlHint;
            verificationUrlHintAny = verificationUrlHintAny || verificationUrlHint;
          }

          if (this.isVerificationPage(html)) {
            console.warn('[CNKI] GET 路径命中安全验证页，尝试 POST 回退');
            const postCandidates = await tryPostFallback();
            if (postCandidates.length > 0) {
              candidates = postCandidates;
              break;
            }
            continue;
          }

          const parsed = await this.parseSearchResults(html, query, this.baseUrl);
          if (parsed.length > 0) {
            candidates = parsed;
            break;
          }

          // 某些页面 GET 不返回可解析结果（非验证页），也尝试一次 POST 回退链路。
          const postCandidates = await tryPostFallback();
          if (postCandidates.length > 0) {
            candidates = postCandidates;
            break;
          }
        }

        if (candidates.length > 0) {
          console.log(`[CNKI] 检索完成: ${queryString} -> ${candidates.length} 条`);
          CacheUtils.set(cacheKey, candidates);
          return candidates;
        }

        postFallbackTriedAny = postFallbackTriedAny || postFallbackTried;
      }

      if (blockedByClientDetected) {
        console.warn('[CNKI] 请求被客户端拦截（ERR_BLOCKED_BY_CLIENT），跳过 CNKI 检索');
      } else if (postFallbackTriedAny) {
        console.warn('[CNKI] GET/POST 均未获得可解析结果，可能受安全验证或会话限制，跳过 CNKI 检索');
        if (verificationUrlHintAny) {
          console.warn(`[CNKI] 识别到安全验证地址: ${verificationUrlHintAny}`);
        }
      }

      return [];
    } catch (error) {
      console.error('CNKI 搜索失败:', error);
      NotificationUtils.showWarning('CNKI 搜索失败，请检查网络连接和凭据');
      return [];
    }
  }

  /**
   * 构建 CNKI 查询字符串
   */
  private buildCNKIQuery(query: SearchQuery): string {
    // 参考 translators_CN 与 jasminum：优先使用标题做 TI 匹配，作者/年份作为兜底。
    const title = query.title?.trim();
    if (title) {
      return title;
    }

    const parts: string[] = [];

    if (query.author?.trim()) {
      parts.push(query.author.trim());
    }

    if (query.year) {
      parts.push(String(query.year));
    }

    return parts.join(' ').trim();
  }

  private buildCNKIQueryVariants(query: SearchQuery): string[] {
    const base = this.buildCNKIQuery(query);
    if (!base) return [];

    const variants = new Set<string>();
    variants.add(base);

    if (query.title?.trim()) {
      const normalizedTitle = this.normalizeQueryTitle(query.title);
      if (normalizedTitle && normalizedTitle !== base) {
        variants.add(normalizedTitle);
      }
    }

    return Array.from(variants).slice(0, 3);
  }

  private normalizeQueryTitle(title: string): string {
    return title
      .normalize('NFKC')
      .replace(/[“”"《》]/g, '')
      .replace(/[—–]{2,}/g, '—')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private isClientBlockedError(error: unknown): boolean {
    const message = (error as Error)?.message || String(error || '');
    return /err_blocked_by_client/i.test(message);
  }

  /**
   * 解析搜索结果
   */
  private async parseSearchResults(rawResponse: string, originalQuery: SearchQuery, sourceBaseUrl: string = this.baseUrl): Promise<Candidate[]> {
    try {
      const normalized = this.normalizeSearchPayload(rawResponse);
      if (normalized.errorMessage) {
        console.warn(`[CNKI] 接口返回错误: ${normalized.errorMessage}`);
        const verifyUrl = this.extractVerificationUrl(rawResponse);
        if (verifyUrl) {
          this.lastVerificationUrl = verifyUrl;
          console.warn(`[CNKI] 错误响应包含安全验证地址: ${verifyUrl}`);
        }
      }
      if (!normalized.html) {
        return [];
      }

      const candidates: Candidate[] = [];
        
      // 对齐 Jasminum：优先按 result-table-list 表格行抽取结构化结果
      const parsedData = await this.enrichSearchResults(this.extractCNKIData(normalized.html, sourceBaseUrl));
      console.log('[CNKI] 结构化候选预览:', parsedData.slice(0, 3).map((item: any) => ({
        title: item.title,
        authors: Array.isArray(item.authors) ? item.authors.map((author: any) => author.literal || author.family).filter(Boolean).slice(0, 3) : [],
        container: item.container,
        year: item.year
      })));
        
      // 为每个找到的结果创建候选
      for (let i = 0; i < Math.min(parsedData.length, 8); i++) {
        const item = parsedData[i];
        if (!this.isValidCandidateTitle(item.title)) {
          continue;
        }
        const cslJson: CSLJSON = this.convertToCSLJSON(item, originalQuery);
          
        // 计算置信度
        const confidence = this.calculateConfidence(item, originalQuery, i);
          
        candidates.push({
          source: this.name,
          rawData: item,
          cslJson,
          confidence,
          provenance: {
            provider: this.name,
            recordId: item.id || `cnki_result_${i}_${Date.now()}`,
            retrievedAt: new Date().toISOString(),
            apiUrl: item.url
          },
          scoreDetails: {
            titleSimilarity: this.calculateTitleSimilarity(item.title, originalQuery.title),
            authorOverlap: this.calculateAuthorOverlap(item.authors, originalQuery.author),
            yearConsistency: this.calculateYearConsistency(item.year, originalQuery.year),
            containerSimilarity: this.calculateContainerSimilarity(item.container, originalQuery.container),
            identifierMatch: 0, // CNKI 通常不直接提供 DOI
            overallScore: confidence
          }
        });
      }
        
      return candidates;
    } catch (error) {
      console.error('CNKI 结果解析失败:', error);
      return [];
    }
  }

  private async enrichSearchResults(items: any[]): Promise<any[]> {
    const enriched: any[] = [];

    for (const item of items.slice(0, 8)) {
      try {
        const refworksText = await this.fetchRefworksText(item);
        if (!refworksText) {
          enriched.push(item);
          continue;
        }

        const cslJson = parseCnkiRefworksToCsl(refworksText, this.convertToCSLJSON(item, { title: item.title }));
        enriched.push({
          ...item,
          title: cslJson.title || item.title,
          authors: Array.isArray(cslJson.author) && cslJson.author.length > 0 ? cslJson.author : item.authors,
          container: cslJson['container-title'] || item.container,
          year: cslJson.issued?.['date-parts']?.[0]?.[0] || item.year,
          abstract: cslJson.abstract || item.abstract,
          keywords: this.normalizeKeywords(cslJson.keyword),
          doi: cslJson.DOI || item.doi,
          isbn: cslJson.ISBN || item.isbn,
          issn: cslJson.ISSN || item.issn,
          publisher: cslJson.publisher || item.publisher,
          type: cslJson.type || item.type,
          cslJson,
          refworksText
        });
      } catch (error) {
        console.warn('[CNKI] RefWorks 富化失败，回退搜索页解析:', error);
        enriched.push(item);
      }
    }

    return enriched;
  }

  private async fetchRefworksText(item: any): Promise<string | null> {
    const mainlandText = await this.fetchRefworksFromGetExport(item);
    if (mainlandText) {
      return mainlandText;
    }

    return this.fetchRefworksFromShowExport(item);
  }

  private async fetchRefworksFromGetExport(item: any): Promise<string | null> {
    if (!item.exportID) {
      return null;
    }

    const body = [
      `filename=${encodeURIComponent(item.exportID)}`,
      `uniplatform=${encodeURIComponent(this.getUniplatform())}`,
      'displaymode=GBTREFER%2Celearning%2CEndNote'
    ].join('&');

    const headers = {
      ...this.buildRequestHeaders(),
      Accept: 'text/plain, */*; q=0.01',
      'Content-Type': 'application/x-www-form-urlencoded',
      Origin: 'https://www.cnki.net',
      Referer: item.url || `${this.baseUrl}/kns8s/defaultresult/index`
    };

    const responseText = await this.sendObsidianRequest({
      url: `${this.baseUrl}/dm8/API/GetExport`,
      method: 'POST',
      headers,
      body,
      throw: false as any
    });

    if (!responseText) {
      return null;
    }

    if (this.looksLikeJSON(responseText)) {
      try {
        const payload = JSON.parse(responseText) as {
          code?: number;
          data?: Array<{ key?: string; value?: string[] }>;
          message?: string;
        };

        if (payload.code === 403 && payload.message) {
          this.lastVerificationUrl = payload.message;
          return null;
        }

        const endnoteField = payload.data?.find((entry) => String(entry.key).toLowerCase() === 'endnote');
        const firstValue = endnoteField?.value?.[0];
        return typeof firstValue === 'string' ? firstValue.replace(/<br\s*\/?>/gi, '\n') : null;
      } catch {
        return null;
      }
    }

    return null;
  }

  private async fetchRefworksFromShowExport(item: any): Promise<string | null> {
    if (!item.dbname || !item.filename) {
      return null;
    }

    const cookieName = `${item.dbname}!${item.filename}!1!0`;
    const body = [
      `FileName=${encodeURIComponent(cookieName)}`,
      'DisplayMode=EndNote',
      'OrderParam=0',
      'OrderType=desc',
      'SelectField=',
      'PageIndex=1',
      'PageSize=20',
      `language=${encodeURIComponent(this.getLanguage().toUpperCase())}`,
      `uniplatform=${encodeURIComponent(this.getUniplatform())}`,
      `random=${Date.now()}`
    ].join('&');

    const headers = {
      ...this.buildRequestHeaders(),
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      Referer: `${this.baseUrl}/dm8/manage/export.html?`
    };

    const responseText = await this.sendObsidianRequest({
      url: `${this.baseUrl}/dm8/api/ShowExport`,
      method: 'POST',
      headers,
      body,
      throw: false as any
    });

    if (!responseText) {
      return null;
    }

    const match = responseText.match(/<li>([\s\S]*?)<\/li>/i);
    if (!match?.[1]) {
      return null;
    }

    return match[1]
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/?[^>]+>/g, '')
      .trim();
  }

  private normalizeKeywords(value: CSLJSON['keyword']): string[] {
    if (!value) return [];
    const raw = Array.isArray(value) ? value : String(value).split(/[;,，；]/);
    return raw.map((keyword) => String(keyword).trim()).filter(Boolean);
  }

  /**
   * 识别 CNKI 安全验证页
   */
  private isVerificationPage(html: string): boolean {
    const text = html.toLowerCase();
    return (
      text.includes('安全验证') ||
      text.includes('/verify/js/') ||
      text.includes('verify/cnki.ico') ||
      text.includes('/verify/home') ||
      text.includes('captchatype=blockpuzzle') ||
      text.includes('知网节超时验证')
    );
  }

  private buildRequestHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8'
    };

    const normalizedCookie = this.normalizeCookieHeader(this.credentials?.cookie || '');
    if (normalizedCookie) {
      headers.Cookie = normalizedCookie;
    }
    const normalizedUserAgent = this.normalizeUserAgent(this.credentials?.userAgent || '');
    if (normalizedUserAgent) {
      headers['User-Agent'] = normalizedUserAgent;
    }

    return headers;
  }

  private normalizeCookieHeader(rawCookie: string): string {
    if (!rawCookie) return '';

    return rawCookie
      .replace(/[\r\n]+/g, '; ')
      .split(';')
      .map(part => part.trim())
      .filter(Boolean)
      .join('; ');
  }

  private normalizeUserAgent(rawUserAgent: string): string {
    const normalized = rawUserAgent.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
    const looksLikeCookieString = normalized.includes('=') && normalized.split(';').length >= 2;
    if (looksLikeCookieString) {
      return this.defaultUserAgent;
    }
    return normalized || this.defaultUserAgent;
  }

  private async tryAutoSyncCnkiSession(): Promise<void> {
    const currentCookie = this.normalizeCookieHeader(this.credentials?.cookie || '');
    const currentUserAgent = this.credentials?.userAgent || '';
    const sessionCredentials = await readCnkiSessionCredentials();
    const syncedCookie = this.normalizeCookieHeader(sessionCredentials.cookie || '');

    if (!syncedCookie) {
      if (!currentCookie) {
        console.warn('[CNKI] 当前没有可用的 Electron 会话 Cookie');
      }
      return;
    }

    if (syncedCookie === currentCookie && this.credentials?.userAgent) {
      return;
    }

    this.credentials = {
      cookie: syncedCookie,
      userAgent: currentUserAgent || sessionCredentials.userAgent || this.defaultUserAgent
    };
    console.log(
      `[CNKI] 已同步最新 Electron 会话 Cookie: count=${sessionCredentials.cookieCount}, chars=${syncedCookie.length}`
    );
  }


  private getQueryParam(name: string): string | null {
    if (typeof window === 'undefined' || !window?.location?.search) return null;
    try {
      return new URLSearchParams(window.location.search).get(name);
    } catch {
      return null;
    }
  }

  private getUniplatform(): string {
    return this.getQueryParam('uniplatform') || 'NZKPT';
  }

  private getLanguage(): string {
    return this.getQueryParam('language') || 'chs';
  }

  private async fetchByDefaultResultIndex(queryString: string, dbcode: string): Promise<string> {
    const params = new URLSearchParams({
      dbcode,
      kw: queryString,
      korder: '1',
      page: '1'
    });

    const url = `${this.baseUrl}/kns8/defaultresult/index?${params.toString()}`;
    const responseText = await this.sendObsidianRequest({
      url,
      method: 'GET',
      headers: this.buildRequestHeaders(),
      throw: false as any
    });
    return responseText || '';
  }

  private async fetchByBriefGrid(queryString: string, query?: SearchQuery): Promise<string> {
    const uniplatform = this.getUniplatform();
    const language = this.getLanguage();
    const expression = this.buildCNKISearchExpression(queryString, query?.author);
    const expressionEscaped = expression.replace(/'/g, '&#39;');

    const legacyPayload = {
      boolSearch: 'true',
      QueryJson: {
        Platform: uniplatform,
        Resource: 'CROSSDB',
        Classid: 'WD0FTY92',
        QNode: {
          QGroup: [
            {
              Key: 'Subject',
              Title: '',
              Logic: 0,
              Items: [
                {
                  Key: 'Expert',
                  Title: '',
                  Logic: 0,
                  Field: 'EXPERT',
                  Operator: 0,
                  Value: expression,
                  Value2: ''
                }
              ],
              ChildItems: []
            },
            {
              Key: 'ControlGroup',
              Title: '',
              Logic: 0,
              Items: [],
              ChildItems: []
            }
          ]
        },
        ExScope: '1',
        SearchType: 4,
        Rlang: 'CHINESE',
        KuaKuCode: this.defaultKuaKuCode,
        SearchFrom: 1
      },
      pageNum: '1',
      pageSize: '20',
      sortField: '',
      sortType: '',
      dstyle: 'listmode',
      boolSortSearch: 'false',
      sentenceSearch: 'false',
      productStr: this.defaultKuaKuCode,
      aside: `(${expressionEscaped})`,
      searchFrom: '',
      CurPage: '1',
      uniplatform,
      language,
      subject: ''
    };

    const postHeaders = this.buildBriefGridHeaders(queryString, this.lastVerificationUrl || undefined);
    const legacyResponse = await this.postBriefGridRequest(legacyPayload, postHeaders);
    this.lastVerificationUrl = this.lastVerificationUrl || this.extractVerificationUrl(legacyResponse);
    if (!this.isRetriableBriefGridError(legacyResponse)) {
      return legacyResponse;
    }

    console.warn('[CNKI] brief/grid 返回“返回地址为空”，切换官方参数风格重试');
    if (this.lastVerificationUrl) {
      postHeaders.Referer = this.lastVerificationUrl;
    }
    const officialPayload = this.buildOfficialBriefGridPayload(queryString, query, uniplatform, language);
    const officialResponse = await this.postBriefGridRequest(officialPayload, postHeaders);
    this.lastVerificationUrl = this.lastVerificationUrl || this.extractVerificationUrl(officialResponse);
    return officialResponse;
  }

  private buildOfficialBriefGridPayload(
    queryString: string,
    query: SearchQuery | undefined,
    uniplatform: string,
    language: string
  ): Record<string, any> {
    const subjectItems: Array<Record<string, any>> = [{
      Key: 'MajorKeyWord',
      Title: '',
      Logic: 0,
      Field: 'SU',
      Operator: 'TOPRANK',
      Value: queryString,
      Value2: ''
    }];

    const author = query?.author?.trim();
    if (author) {
      subjectItems.push({
        Key: 'Author',
        Title: '',
        Logic: 0,
        Field: 'AU',
        Operator: 'DEFAULT',
        Value: author,
        Value2: ''
      });
    }

    const queryJson = {
      Platform: uniplatform,
      Resource: 'CROSSDB',
      Classid: 'WD0FTY92',
      Products: this.defaultKuaKuCode,
      QNode: {
        QGroup: [
          {
            Key: 'Subject',
            Title: '',
            Logic: 0,
            Items: subjectItems,
            ChildItems: []
          },
          {
            Key: 'ControlGroup',
            Title: '',
            Logic: 0,
            Items: [],
            ChildItems: []
          }
        ]
      },
      ExScope: '1',
      SearchType: 2,
      Rlang: 'CHINESE',
      KuaKuCode: this.defaultKuaKuCode,
      Expands: {},
      SearchFrom: 1
    };

    return {
      boolSearch: true,
      QueryJson: queryJson,
      pageNum: '1',
      pageSize: '20',
      sortField: '',
      sortType: '',
      dstyle: 'listmode',
      boolSortSearch: 'false',
      sentenceSearch: 'false',
      productStr: this.defaultKuaKuCode,
      aside: queryString,
      searchFrom: '',
      CurPage: '1',
      uniplatform,
      language,
      subject: ''
    };
  }

  private buildBriefGridHeaders(queryString: string, refererOverride?: string): Record<string, string> {
    const refererParams = new URLSearchParams({
      classid: 'WD0FTY92',
      korder: '1',
      kw: queryString
    });

    return {
      ...this.buildRequestHeaders(),
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'X-Requested-With': 'XMLHttpRequest',
      Referer: refererOverride || `${this.baseUrl}/kns8/defaultresult/index?${refererParams.toString()}`,
      Origin: this.baseUrl
    };
  }

  private async postBriefGridRequest(payload: Record<string, any>, headers: Record<string, string>): Promise<string> {
    return this.postFormRequest(`${this.baseUrl}/kns8s/brief/grid`, payload, headers);
  }

  private async fetchByOverseaGrid(queryString: string, query?: SearchQuery): Promise<string> {
    const expression = this.buildCNKISearchExpression(queryString, query?.author);
    const payload = {
      IsSearch: 'true',
      QueryJson: {
        Platform: '',
        DBCode: 'CFLS',
        KuaKuCode: 'CJFQ,CDMD,CIPD,CCND,CYFD,CCJD,BDZK,CISD,CJFQ,CDMD,CIPD,CCND,CYFD,CCJD,BDZK,CISD,CJFN',
        QNode: {
          QGroup: [
            {
              Key: 'Subject',
              Title: '',
              Logic: 4,
              Items: [
                {
                  Key: 'Expert',
                  Title: '',
                  Logic: 0,
                  Name: '',
                  Operate: '',
                  Value: expression,
                  ExtendType: 12,
                  ExtendValue: '中英文对照',
                  Value2: '',
                  BlurType: ''
                }
              ],
              ChildItems: []
            },
            {
              Key: 'ControlGroup',
              Title: '',
              Logic: 1,
              Items: [],
              ChildItems: []
            }
          ]
        },
        ExScope: 1,
        CodeLang: ''
      },
      PageName: 'AdvSearch',
      DBCode: 'CFLS',
      KuaKuCodes: 'CJFQ,CDMD,CIPD,CCND,CYFD,CCJD,BDZK,CISD,CJFQ,CDMD,CIPD,CCND,CYFD,CCJD,BDZK,CISD,CJFN',
      CurPage: '1',
      RecordsCntPerPage: '20',
      CurDisplayMode: 'listmode',
      CurrSortField: '',
      CurrSortFieldType: 'desc',
      IsSentenceSearch: 'false',
      Subject: ''
    };
    const headers = {
      ...this.buildRequestHeaders(),
      Accept: 'text/html, */*; q=0.01',
      'Accept-Language': 'zh-CN,zh;q=0.9',
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'X-Requested-With': 'XMLHttpRequest',
      Origin: 'https://www.cnki.net',
      Referer: this.lastVerificationUrl || 'https://www.cnki.net/kns/defaultresult/index'
    };
    const response = await this.postFormRequest(`${this.overseaUrl}/kns/Brief/GetGridTableHtml`, payload, headers);
    this.lastVerificationUrl = this.lastVerificationUrl || this.extractVerificationUrl(response);
    return response;
  }

  private async postFormRequest(url: string, payload: Record<string, any>, headers: Record<string, string>): Promise<string> {
    const postBody = this.toFormUrlEncoded(payload);
    return this.sendObsidianRequest({
      url,
      method: 'POST',
      headers,
      body: postBody,
      throw: false as any
    });
  }

  private isRetriableBriefGridError(rawResponse: string): boolean {
    const normalized = this.normalizeSearchPayload(rawResponse || '');
    if (!normalized.errorMessage) return false;
    return /返回地址为空|return address|地址为空/i.test(normalized.errorMessage);
  }

  private buildCNKISearchExpression(queryString: string, author?: string): string {
    const cleaned = queryString.replace(/'/g, "''").trim();
    const parts = cleaned.split(/\s+/).filter(token => token.length > 4);
    let searchExp: string;
    if (parts.length === 0) {
      searchExp = `TI %= '${cleaned}'`;
    } else if (parts.length === 1) {
      searchExp = `TI %= '${parts[0]}'`;
    } else {
      const titleByTerms = parts.map(token => `'${token}'`).join(' % ');
      const subjectJoined = parts.join('+');
      searchExp = `(TI %= ${titleByTerms} OR SU %= ${subjectJoined})`;
    }

    const normalizedAuthor = author?.trim();
    if (normalizedAuthor) {
      searchExp = `${searchExp} AND AU='${normalizedAuthor.replace(/'/g, "''")}'`;
    }

    return searchExp;
  }

  private toFormUrlEncoded(payload: Record<string, any>): string {
    const form = new URLSearchParams();
    Object.entries(payload).forEach(([key, value]) => {
      if (value === null || value === undefined) {
        form.append(key, '');
      } else if (typeof value === 'object') {
        form.append(key, JSON.stringify(value));
      } else {
        form.append(key, String(value));
      }
    });
    return form.toString();
  }

  private normalizeSearchPayload(rawResponse: string): { html: string; errorMessage?: string } {
    const text = (rawResponse || '').trim();
    if (!text) {
      return { html: '' };
    }

    if (!this.looksLikeJSON(text)) {
      return { html: text };
    }

    try {
      const parsed = JSON.parse(text) as {
        code?: number;
        message?: string;
        data?: unknown;
        result?: unknown;
      };

      if (typeof parsed.code === 'number' && parsed.code !== 1) {
        return {
          html: '',
          errorMessage: parsed.message || `code=${parsed.code}`
        };
      }

      const htmlFromData = this.extractHtmlString(parsed.data);
      if (htmlFromData) {
        return { html: htmlFromData };
      }

      const htmlFromResult = this.extractHtmlString(parsed.result);
      if (htmlFromResult) {
        return { html: htmlFromResult };
      }

      return { html: '' };
    } catch {
      // JSON parse 失败时按普通 HTML 处理
      return { html: text };
    }
  }

  private extractVerificationUrl(rawResponse: string): string | null {
    const text = (rawResponse || '').trim();
    if (!text) return null;

    const normalizedText = text.replace(/\\\//g, '/').replace(/\\u0026/g, '&');
    const urlRegex = /https?:\/\/(?:[\w-]+\.)*cnki\.(?:net|com\.cn)\/verify\/[^\s"'<>]+/i;
    const directMatch = normalizedText.match(urlRegex);
    if (directMatch?.[0]) {
      return directMatch[0];
    }

    if (!this.looksLikeJSON(text)) {
      return null;
    }

    try {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      const candidates = [parsed.message, parsed.data, parsed.result];
      for (const candidate of candidates) {
        if (typeof candidate === 'string') {
          const nestedMatch = candidate.replace(/\\\//g, '/').replace(/\\u0026/g, '&').match(urlRegex);
          if (nestedMatch?.[0]) {
            return nestedMatch[0];
          }
        }
      }
    } catch {
      return null;
    }

    return null;
  }

  private looksLikeJSON(payload: string): boolean {
    const first = payload[0];
    const last = payload[payload.length - 1];
    return (first === '{' && last === '}') || (first === '[' && last === ']');
  }

  private extractHtmlString(value: unknown): string {
    if (typeof value === 'string' && value.includes('<')) {
      return value;
    }

    if (value && typeof value === 'object') {
      const maybeHtml = (value as Record<string, unknown>).html;
      if (typeof maybeHtml === 'string' && maybeHtml.includes('<')) {
        return maybeHtml;
      }
    }

    return '';
  }

  /**
   * 解析 CNKI 作者格式
   */
  private parseCNKIAuthor(authorStr: string): any[] {
    if (!authorStr) return [];

    // CNKI 作者通常是逗号/顿号/分号分隔，空格仅作为兜底分隔
    const byPunctuation = authorStr.split(/[，,；;、]/).map(name => name.trim()).filter(Boolean);
    const rawCandidates = byPunctuation.length > 0 ? byPunctuation : authorStr.split(/\s+/).map(name => name.trim()).filter(Boolean);
    const expanded = rawCandidates.flatMap((token: string) => {
      // 处理“张三 李四 Wang”这类同一 token 内多个作者
      const parts = token.split(/\s+/).map(s => s.trim()).filter(Boolean);
      if (parts.length > 1) return parts;
      return [token];
    });

    return expanded
      .filter(name => !/^[A-Za-z]\.?$/.test(name)) // 排除英语名字中的首字母缩写片段
      .map(name => ({
        literal: name.trim()
      }));
  }

  /**
   * 提取 CNKI 数据（对齐 Jasminum：基于 result-table-list 行解析）
   */
  private extractCNKIData(html: string, sourceBaseUrl: string = this.baseUrl): any[] {
    const results: any[] = [];
    
    try {
      if (!html || !html.includes('<')) {
        return [];
      }

      const parser = new DOMParser();
      const doc = parser.parseFromString(html, 'text/html');
      let rows = Array.from(doc.querySelectorAll('table.result-table-list > tbody > tr, div.result-table-list tr'));
      if (rows.length === 0) {
        rows = Array.from(doc.querySelectorAll('tr')).filter((row) =>
          !!row.querySelector('td.name a, a.fz14, td.data a')
        );
      }

      if (rows.length > 0) {
        rows.slice(0, 10).forEach((row, index) => {
          const titleEl = row.querySelector('td.name a, a.fz14, td.data a');
          const title = this.cleanText(titleEl?.textContent || '');
          if (!this.isValidCandidateTitle(title)) {
            return;
          }

          const url = this.normalizeCNKIUrl(titleEl?.getAttribute('href') || '', sourceBaseUrl);
          const authorText = this.cleanText(row.querySelector('td.author')?.textContent || '');
          const sourceText = this.cleanText(row.querySelector('td.source')?.textContent || '');
          const dateText = this.cleanText(row.querySelector('td.date')?.textContent || '');
          const seqText = this.cleanText(row.querySelector('td.seq')?.textContent || String(index + 1));
          const exportId = this.cleanText((row.querySelector('td.seq input') as HTMLInputElement | null)?.value || '');
          const operatEl = row.querySelector('td.operat [data-dbname], td.operat [data-filename]');
          const dbname = this.cleanText(operatEl?.getAttribute('data-dbname') || '');
          const filename = this.cleanText(operatEl?.getAttribute('data-filename') || '');
          const year = this.extractYearFromDateText(dateText);

          results.push({
            id: `cnki_${Date.now()}_${index}`,
            title,
            url,
            authors: this.parseCNKIAuthor(authorText),
            container: sourceText || '中国知网',
            year,
            date: dateText || undefined,
            seq: seqText,
            exportID: exportId || undefined,
            dbname: dbname || undefined,
            filename: filename || undefined,
            abstract: '',
            keywords: []
          });
        });
      }

      if (results.length === 0) {
        // 对结构异常页面做保守回退，但严格过滤无意义文本
        results.push(...this.fallbackParsing(html));
      }
      
    } catch (error) {
      console.warn('CNKI 数据提取警告:', error);
      results.push(...this.fallbackParsing(html));
    }
    
    return results;
  }

  /**
   * 回退解析策略
   */
  private fallbackParsing(html: string): any[] {
    const results: any[] = [];

    const titleLinkRegex = /<a\b([^>]*)>([^<]+)<\/a>/gi;
    let linkMatch: RegExpExecArray | null = null;
    while ((linkMatch = titleLinkRegex.exec(html)) !== null && results.length < 5) {
      const attrs = linkMatch[1] || '';
      if (!/class\s*=\s*["'][^"']*fz14[^"']*["']/i.test(attrs)) {
        continue;
      }

      const hrefMatch = attrs.match(/href\s*=\s*["']([^"']+)["']/i);
      const title = this.cleanText(linkMatch[2] || '');
      if (!this.isValidCandidateTitle(title)) continue;
      results.push({
        id: `cnki_fallback_link_${Date.now()}_${results.length}`,
        title,
        url: this.normalizeCNKIUrl(hrefMatch?.[1] || '', this.baseUrl),
        authors: [],
        container: '中国知网',
        year: undefined,
        abstract: '',
        keywords: []
      });
    }

    if (results.length > 0) {
      return results;
    }
    
    // 只接受《标题》格式，避免把 JSON 错误文本当成标题
    const simpleTitleRegex = /《([^《》]{4,200})》/g;
    const matches = html.match(simpleTitleRegex);
    
    if (matches) {
      matches.slice(0, 3).forEach((title, index) => {
        const cleanTitle = this.cleanText(title.replace(/[《》]/g, '').trim());
        if (this.isValidCandidateTitle(cleanTitle)) {
          results.push({
            id: `cnki_fallback_${Date.now()}_${index}`,
            title: cleanTitle,
            url: '',
            authors: [],
            container: '中国知网',
            year: undefined,
            abstract: '',
            keywords: [],
            rawHtml: html.substring(0, 300)
          });
        }
      });
    }
    
    return results;
  }

  private isValidCandidateTitle(title: string): boolean {
    const clean = this.cleanText(title);
    if (clean.length < 4 || clean.length > 300) return false;
    if (!/[\u4e00-\u9fffA-Za-z]/.test(clean)) return false;

    const lowered = clean.toLowerCase();
    if (lowered.startsWith('{"code"') || lowered.includes('"message"') || lowered.includes('"tid"')) {
      return false;
    }
    if (clean.includes('返回地址为空')) {
      return false;
    }

    return true;
  }

  private extractYearFromDateText(dateText: string): number | undefined {
    if (!dateText) return undefined;
    const match = dateText.match(/\b(19|20)\d{2}\b/);
    if (!match) return undefined;

    const year = Number(match[0]);
    const maxYear = new Date().getFullYear() + 5;
    if (year < 1900 || year > maxYear) return undefined;
    return year;
  }

  /**
   * 清理文本内容
   */
  private cleanText(text: string): string {
    if (!text) return '';
    
    return text
      .replace(/\s+/g, ' ') // 合并空白字符
      .replace(/&nbsp;/g, ' ') // 替换 HTML 空格
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&')
      .replace(/[《》]/g, '')
      .replace(/\[\d+\]/g, '') // 移除引用标记
      .trim();
  }

  /**
   * 标准化 CNKI 链接，统一为绝对地址
   */
  private normalizeCNKIUrl(url: string, sourceBaseUrl: string = this.baseUrl): string {
    if (!url) return '';
    const origin = this.getUrlOrigin(sourceBaseUrl);
    if (url.startsWith('http://') || url.startsWith('https://')) return url;
    if (url.startsWith('//')) return `https:${url}`;
    if (url.startsWith('/')) return `${origin}${url}`;
    return `${origin}/${url}`;
  }

  private getUrlOrigin(input: string): string {
    try {
      return new URL(input).origin;
    } catch {
      return input.replace(/\/+$/, '');
    }
  }

  /**
   * 转换为 CSL-JSON 格式
   */
  private convertToCSLJSON(item: any, originalQuery: SearchQuery): CSLJSON {
    if (item.cslJson) {
      return item.cslJson;
    }

    const normalizedUrl = this.normalizeCNKIUrl(item.url || '');
    const containerTitle = item.container || '中国知网';
    const inferredLanguage =
      /[\u4e00-\u9fff]/.test((item.title || '') + (item.container || '') + (originalQuery.title || ''))
        ? 'zh-CN'
        : undefined;

    return {
      id: item.id || `cnki_${Date.now()}`,
      type: item.type || 'article-journal',
      title: item.title || '未知标题',
      author: Array.isArray(item.authors) ? item.authors : this.parseCNKIAuthor(item.authors || ''),
      'container-title': containerTitle,
      issued: item.year ? { 'date-parts': [[item.year]] } : undefined,
      abstract: item.abstract || undefined,
      keyword: Array.isArray(item.keywords) && item.keywords.length > 0 ? item.keywords.join(', ') : undefined,
      URL: normalizedUrl || undefined,
      DOI: item.doi || undefined,
      ISBN: item.isbn || undefined,
      ISSN: item.issn || undefined,
      language: inferredLanguage,
      publisher: item.publisher || '中国知网'
    };
  }

  /**
   * 计算置信度
   */
  private calculateConfidence(item: any, query: SearchQuery, itemIndex: number = 0): number {
    const titleSimilarity = this.calculateTitleSimilarity(item.title, query.title);
    const authorOverlap = this.calculateAuthorOverlap(item.authors, query.author);
    const yearConsistency = this.calculateYearConsistency(item.year, query.year);
    const containerSimilarity = this.calculateContainerSimilarity(item.container, query.container);
    
    let confidence = 0.2;
    confidence += titleSimilarity * 0.45;
    confidence += authorOverlap * 0.2;
    confidence += (query.year ? yearConsistency : 0) * 0.15;
    confidence += (query.container ? containerSimilarity : 0) * 0.1;

    // 排名加权（首页结果更高）
    const rankBonus = Math.max(0, 0.1 - (itemIndex * 0.015));
    confidence += rankBonus;

    // 标题基本不相关时强制降权，避免把噪声结果推到前列
    if (titleSimilarity < 0.15) {
      confidence = Math.min(confidence, 0.35);
    }
    
    return Math.min(1, Math.max(0, confidence));
  }

  /**
   * 计算标题相似度
   */
  private calculateTitleSimilarity(title1: string = '', title2: string = ''): number {
    if (!title1 || !title2) return 0;
    
    const clean1 = this.cleanText(title1.toLowerCase());
    const clean2 = this.cleanText(title2.toLowerCase());
    
    // 精确匹配
    if (clean1 === clean2) return 1;
    
    // 包含关系
    if (clean1.includes(clean2) || clean2.includes(clean1)) {
      return 0.8;
    }
    
    // 长度加权的模糊匹配
    const minLength = Math.min(clean1.length, clean2.length);
    const maxLength = Math.max(clean1.length, clean2.length);
    
    if (minLength < 5) return 0;
    
    // 简单的字符重叠计算
    let commonChars = 0;
    for (let i = 0; i < minLength; i++) {
      if (clean1[i] === clean2[i]) {
        commonChars++;
      }
    }
    
    return (commonChars / maxLength) * 0.7;
  }

  /**
   * 计算作者重叠度
   */
  private calculateAuthorOverlap(authors1: any[] = [], authorQuery: string = ''): number {
    if (!authors1.length || !authorQuery) return 0;
    
    const queryAuthors = authorQuery.split(/[,\s]+/)
      .map(a => a.trim().toLowerCase())
      .filter(a => a.length > 1);
    
    if (queryAuthors.length === 0) return 0;
    
    const itemAuthors = authors1.map(a => 
      (a.literal || a.family || '').toLowerCase().trim()
    ).filter(a => a.length > 1);
    
    let matches = 0;
    queryAuthors.forEach(qAuthor => {
      if (itemAuthors.some(iAuthor => iAuthor.includes(qAuthor) || qAuthor.includes(iAuthor))) {
        matches++;
      }
    });
    
    return matches / queryAuthors.length;
  }

  /**
   * 计算年份一致性
   */
  private calculateYearConsistency(year1: number | undefined, year2: number | undefined): number {
    if (year1 === undefined || year2 === undefined) return 0.5; // 不确定时给中等分数
    
    const diff = Math.abs(year1 - year2);
    if (diff === 0) return 1;
    if (diff === 1) return 0.8;
    if (diff <= 2) return 0.6;
    if (diff <= 5) return 0.3;
    return 0.1;
  }

  /**
   * 计算容器相似度
   */
  private calculateContainerSimilarity(container1: string = '', container2: string = ''): number {
    if (!container1 || !container2) return 0.5;
    
    const clean1 = this.cleanText(container1.toLowerCase());
    const clean2 = this.cleanText(container2.toLowerCase());
    
    if (clean1 === clean2) return 1;
    if (clean1.includes(clean2) || clean2.includes(clean1)) return 0.8;
    
    // 关键词匹配
    const keywords = ['学报', '期刊', '杂志', '会议', '论文集'];
    let keywordMatches = 0;
    
    keywords.forEach(keyword => {
      if (clean1.includes(keyword) && clean2.includes(keyword)) {
        keywordMatches++;
      }
    });
    
    if (keywordMatches > 0) {
      return 0.6;
    }

    return 0.2;
  }

  /**
   * 标准化为 CSL-JSON 格式
   */
  normalize(rawData: any): CSLJSON {
    // 这里应该实现从 CNKI 特定格式到 CSL-JSON 的转换
    // 由于 CNKI 的数据结构复杂，这需要根据实际返回的数据结构调整
    
    return {
      id: `cnki_${Date.now()}`,
      type: 'article-journal',
      title: rawData.title || '未知标题',
      author: rawData.authors || [],
      'container-title': rawData.source || '中国知网',
      issued: rawData.year ? { 'date-parts': [[rawData.year]] } : undefined
    };
  }

  /**
   * 验证凭据有效性
   */
  async validateCredentials(): Promise<boolean> {
    if (!this.isEnabled()) return false;
    
    try {
      await this.tryAutoSyncCnkiSession();
      const responseText = await this.sendObsidianRequest({
        url: `${this.baseUrl}/kns8/`,
        method: 'GET',
        headers: this.buildRequestHeaders(),
        throw: false as any
      });
      const body = responseText || '';
      
      // 检查是否成功登录（通过检查页面内容）
      return body.includes('退出') || body.includes('个人中心');
    } catch (error) {
      console.error('CNKI 凭据验证失败:', error);
      return false;
    }
  }

  /**
   * 获取使用统计信息
   */
  getUsageStats(): { 
    requests: number; 
    lastRequest: Date | null; 
    errors: number 
  } {
    // 这里可以实现请求统计
    return {
      requests: 0,
      lastRequest: null,
      errors: 0
    };
  }

  private async sendObsidianRequest(options: any): Promise<string> {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const obsidianApi = require('obsidian') as {
      request?: (request: any) => Promise<string>;
      requestUrl?: (request: any) => Promise<{ text?: string }>;
    };

    const methods: Array<'requestUrl' | 'request'> = ['requestUrl', 'request'];
    let lastError: unknown;
    let clientBlockedDetected = false;

    for (const method of methods) {
      try {
        if (method === 'requestUrl' && typeof obsidianApi.requestUrl === 'function') {
          const response = await obsidianApi.requestUrl(options);
          return response?.text || '';
        }

        if (method === 'request' && typeof obsidianApi.request === 'function') {
          return await obsidianApi.request(options);
        }
      } catch (error) {
        lastError = error;
        const message = (error as Error)?.message || String(error || '');
        const isBlocked = /err_blocked_by_client/i.test(message);
        if (isBlocked) {
          clientBlockedDetected = true;
          console.warn(`[CNKI] ${method} 请求被拦截，尝试备用请求实现`);
          continue;
        }
        throw error;
      }
    }

    if (clientBlockedDetected) {
      console.warn('[CNKI] Obsidian request/requestUrl 均被拦截，尝试 Node HTTP 兜底');
      return this.sendNodeHttpRequest(options);
    }

    if (lastError) {
      throw lastError;
    }
    return this.sendNodeHttpRequest(options);
  }

  private async sendNodeHttpRequest(options: {
    url: string;
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    timeout?: number;
  }): Promise<string> {
    const targetUrl = new URL(options.url);
    const requestImpl = targetUrl.protocol === 'https:' ? https.request : http.request;
    const method = (options.method || 'GET').toUpperCase();
    const body = typeof options.body === 'string' ? options.body : '';
    const timeoutMs = Number.isFinite(Number(options.timeout)) ? Math.max(3000, Number(options.timeout)) : 20000;

    const headers: Record<string, string> = {
      ...(options.headers || {})
    };
    if (body && !headers['Content-Length'] && !headers['content-length']) {
      headers['Content-Length'] = String(Buffer.byteLength(body));
    }

    return await new Promise<string>((resolve, reject) => {
      const request = requestImpl(
        {
          protocol: targetUrl.protocol,
          hostname: targetUrl.hostname,
          port: targetUrl.port || undefined,
          path: `${targetUrl.pathname}${targetUrl.search}`,
          method,
          headers
        },
        (response: http.IncomingMessage) => {
          const chunks: Buffer[] = [];
          response.on('data', (chunk: Buffer | string) => {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          });
          response.on('end', () => {
            resolve(Buffer.concat(chunks).toString('utf8'));
          });
          response.on('error', reject);
        }
      );

      request.setTimeout(timeoutMs, () => {
        request.destroy(new Error(`Node HTTP 请求超时 (${timeoutMs}ms)`));
      });

      request.on('error', reject);
      if (body) {
        request.write(body);
      }
      request.end();
    });
  }
}
