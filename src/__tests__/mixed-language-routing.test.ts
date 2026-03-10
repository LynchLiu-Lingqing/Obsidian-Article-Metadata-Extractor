import PdfMetadataPlugin from '../main';
import { Candidate, Evidence } from '../types';

function createEvidence(): Evidence {
  return {
    identifiers: {},
    titleCandidates: [
      {
        value: 'A Mixed Language Paper Title',
        source: 'ocr',
        confidence: 0.95
      }
    ],
    authorCandidates: [
      {
        family: 'Zhang',
        source: 'ocr',
        confidence: 0.8
      }
    ],
    yearCandidates: [],
    containerCandidates: [],
    fileMeta: {
      hash: 'hash-1',
      path: 'attachments/paper.pdf',
      fileName: 'paper.pdf',
      size: 1024,
      modified: new Date('2026-03-01T00:00:00.000Z'),
      originalFileName: 'paper.pdf'
    },
    languageHint: 'mixed',
    searchQueries: {
      strictTitle: 'A Mixed Language Paper Title',
      identifierQueries: []
    }
  };
}

function createCandidate(source: string, title: string): Candidate {
  return {
    source,
    rawData: {},
    confidence: 0.9,
    cslJson: {
      id: `${source}-1`,
      type: 'article-journal',
      title
    },
    provenance: {
      provider: source,
      recordId: `${source}-1`,
      retrievedAt: '2026-03-01T00:00:00.000Z'
    },
    scoreDetails: {
      titleSimilarity: 1,
      authorOverlap: 0.5,
      yearConsistency: 0,
      containerSimilarity: 0,
      identifierMatch: 0,
      overallScore: 0.9
    }
  };
}

describe('mixed 语言检索路由', () => {
  test('CNKI 有结果时应停止，不再请求英文链路', async () => {
    const plugin = new PdfMetadataPlugin({} as any);
    const cnkiCandidate = createCandidate('cnki', '中文命中');
    const chineseSearch = jest.fn().mockResolvedValue([cnkiCandidate]);
    const englishSearch = jest.fn().mockResolvedValue([createCandidate('crossref', 'English fallback')]);

    (plugin as any).chinesePipeline = { search: chineseSearch };
    (plugin as any).englishPipeline = { search: englishSearch };

    const result = await (plugin as any).fetchCandidatesByLanguage(createEvidence());

    expect(chineseSearch).toHaveBeenCalledTimes(1);
    expect(englishSearch).not.toHaveBeenCalled();
    expect(result).toEqual([cnkiCandidate]);
  });

  test('CNKI 无结果时应回退到英文链路', async () => {
    const plugin = new PdfMetadataPlugin({} as any);
    const englishCandidate = createCandidate('crossref', 'English fallback');
    const chineseSearch = jest.fn().mockResolvedValue([]);
    const englishSearch = jest.fn().mockResolvedValue([englishCandidate]);

    (plugin as any).chinesePipeline = { search: chineseSearch };
    (plugin as any).englishPipeline = { search: englishSearch };

    const result = await (plugin as any).fetchCandidatesByLanguage(createEvidence());

    expect(chineseSearch).toHaveBeenCalledTimes(1);
    expect(englishSearch).toHaveBeenCalledTimes(1);
    expect(result).toEqual([englishCandidate]);
  });
});
