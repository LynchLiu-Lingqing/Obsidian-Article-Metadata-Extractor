import { CNKIFetcher } from '../fetcher/cnki-fetcher';
import { Candidate } from '../types';

function createCandidate(): Candidate {
  return {
    source: 'cnki',
    rawData: {},
    cslJson: {
      id: 'cnki-1',
      type: 'article-journal',
      title: '中文标题'
    },
    confidence: 0.9,
    provenance: {
      provider: 'cnki',
      recordId: 'cnki-1',
      retrievedAt: new Date('2026-02-11T00:00:00.000Z').toISOString()
    },
    scoreDetails: {
      titleSimilarity: 0.9,
      authorOverlap: 0,
      yearConsistency: 0,
      containerSimilarity: 0,
      identifierMatch: 0,
      overallScore: 0.9
    }
  };
}

describe('CNKIFetcher POST fallback', () => {
  test('GET 命中验证页时应尝试 brief/grid POST 通道', async () => {
    const fetcher = new CNKIFetcher(undefined, true) as any;
    const expected = [createCandidate()];

    fetcher.fetchByDefaultResultIndex = jest.fn().mockResolvedValue('<html>安全验证</html>');
    fetcher.fetchByBriefGrid = jest.fn().mockResolvedValue('POST_OK');
    fetcher.parseSearchResults = jest.fn((html: string) => html === 'POST_OK' ? expected : []);

    const results = await fetcher.searchByQuery({ title: '中文关键词 oversea' });

    expect(fetcher.fetchByBriefGrid).toHaveBeenCalledTimes(1);
    expect(results).toEqual(expected);
  });

  test('POST 返回验证错误时应继续尝试 oversea 通道', async () => {
    const fetcher = new CNKIFetcher(undefined, true) as any;
    const expected = [createCandidate()];
    const verifyJson = JSON.stringify({
      code: -1,
      message: 'https://kns.cnki.net/verify/home?captchaType=blockPuzzle&ident=abc'
    });

    fetcher.fetchByDefaultResultIndex = jest.fn().mockResolvedValue('<html>安全验证</html>');
    fetcher.fetchByBriefGrid = jest.fn().mockResolvedValue(verifyJson);
    fetcher.fetchByOverseaGrid = jest.fn().mockResolvedValue('OVERSEA_OK');
    fetcher.parseSearchResults = jest.fn((html: string) => html === 'OVERSEA_OK' ? expected : []);

    const results = await fetcher.searchByQuery({ title: '中文关键词 blocked' });

    expect(fetcher.fetchByBriefGrid).toHaveBeenCalledTimes(1);
    expect(fetcher.fetchByOverseaGrid).toHaveBeenCalledTimes(1);
    expect(results).toEqual(expected);
    expect(fetcher.lastVerificationUrl).toContain('/verify/home');
  });

  test('brief/grid 被客户端拦截时应继续尝试 oversea 通道', async () => {
    const fetcher = new CNKIFetcher(undefined, true) as any;
    const expected = [createCandidate()];

    fetcher.fetchByDefaultResultIndex = jest.fn().mockResolvedValue('<html>安全验证</html>');
    fetcher.fetchByBriefGrid = jest.fn().mockRejectedValue(new Error('net::ERR_BLOCKED_BY_CLIENT'));
    fetcher.fetchByOverseaGrid = jest.fn().mockResolvedValue('OVERSEA_OK');
    fetcher.parseSearchResults = jest.fn((html: string) => html === 'OVERSEA_OK' ? expected : []);

    const results = await fetcher.searchByQuery({ title: '中文关键词' });

    expect(fetcher.fetchByBriefGrid).toHaveBeenCalledTimes(1);
    expect(fetcher.fetchByOverseaGrid).toHaveBeenCalledTimes(1);
    expect(results).toEqual(expected);
  });

  test('查询词应优先使用标题，避免作者/年份降低 CNKI 精确匹配', () => {
    const fetcher = new CNKIFetcher(undefined, true) as any;
    expect(fetcher.buildCNKIQuery({ title: '中文标题', author: '张三', year: 2024 })).toBe('中文标题');
    expect(fetcher.buildCNKIQuery({ author: '张三', year: 2024 })).toBe('张三 2024');
  });

  test('GET 非验证页但无结果时也应尝试 POST 回退链路', async () => {
    const fetcher = new CNKIFetcher(undefined, true) as any;
    const expected = [createCandidate()];

    fetcher.fetchByDefaultResultIndex = jest.fn().mockResolvedValue('<html><body>普通结果页但无结构化结果</body></html>');
    fetcher.fetchByBriefGrid = jest.fn().mockResolvedValue('POST_OK');
    fetcher.parseSearchResults = jest.fn((html: string) => {
      if (html === 'POST_OK') return expected;
      return [];
    });

    const results = await fetcher.searchByQuery({ title: '中文标题精确匹配' });

    expect(fetcher.fetchByBriefGrid).toHaveBeenCalledTimes(1);
    expect(results).toEqual(expected);
  });
});
