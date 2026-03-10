import { CandidateMatcher } from '../matcher/candidate-matcher';
import { Candidate, Evidence } from '../types';

function createBaseEvidence(): Evidence {
  return {
    identifiers: {},
    titleCandidates: [{
      value: '把革命带回来',
      source: 'filename_fallback',
      confidence: 0.65
    }],
    authorCandidates: [],
    yearCandidates: [{ value: 1970, source: 'mock', confidence: 0.5 }],
    containerCandidates: [],
    fileMeta: {
      hash: 'hash',
      path: 'attachments/test.pdf',
      fileName: 'test.pdf',
      size: 1,
      modified: new Date('2026-02-11T00:00:00.000Z'),
      originalFileName: 'test.pdf'
    }
  };
}

function createCandidate(partial?: Partial<Candidate>): Candidate {
  return {
    source: 'crossref',
    rawData: {},
    cslJson: {
      id: 'c1',
      type: 'article-journal',
      title: 'Completely Unrelated Title',
      issued: { 'date-parts': [[1970]] }
    },
    confidence: 0.8,
    provenance: {
      provider: 'crossref',
      recordId: 'c1',
      retrievedAt: new Date('2026-02-11T00:00:00.000Z').toISOString()
    },
    scoreDetails: {
      titleSimilarity: 0,
      authorOverlap: 0,
      yearConsistency: 0,
      containerSimilarity: 0,
      identifierMatch: 0,
      overallScore: 0
    },
    ...partial
  };
}

describe('CandidateMatcher 回归测试', () => {
  test('标题严重不匹配时应保持低置信度，避免高分错配', () => {
    const matcher = new CandidateMatcher();
    const evidence = createBaseEvidence();
    const candidates = [createCandidate()];

    const result = matcher.match(evidence, candidates);

    expect(result.confidence).toBe('low');
    expect(result.autoPick).toBeUndefined();
    expect(result.sortedCandidates[0].confidence).toBeLessThan(0.5);
    expect(result.sortedCandidates[0].scoreDetails.titleSimilarity).toBeLessThan(0.15);
  });

  test('DOI 精确命中时应提升到可自动接收区间', () => {
    const matcher = new CandidateMatcher();
    const evidence: Evidence = {
      ...createBaseEvidence(),
      identifiers: { doi: '10.1038/s41586-021-03659-0' },
      titleCandidates: []
    };
    const candidate = createCandidate({
      cslJson: {
        id: '10.1038/s41586-021-03659-0',
        type: 'article-journal',
        title: 'Integrating explanation and prediction in computational social science',
        DOI: '10.1038/s41586-021-03659-0'
      }
    });

    const result = matcher.match(evidence, [candidate]);

    expect(result.confidence).toBe('high');
    expect(result.autoPick).toBeDefined();
    expect(result.sortedCandidates[0].scoreDetails.identifierMatch).toBe(1);
    expect(result.sortedCandidates[0].confidence).toBeGreaterThanOrEqual(0.95);
  });

  test('仅有标题证据时，CNKI 候选应进入可人工确认区间而非被判为低置信度', () => {
    const matcher = new CandidateMatcher();
    const evidence: Evidence = {
      ...createBaseEvidence(),
      titleCandidates: [{
        value: '从嫉妒到怨恨—论中国社会情绪氛围的一个侧面',
        source: 'filename_fallback',
        confidence: 0.65
      }],
      yearCandidates: [],
      authorCandidates: [],
      containerCandidates: []
    };
    const candidate = createCandidate({
      source: 'cnki',
      confidence: 0.88,
      provenance: {
        provider: 'cnki',
        recordId: 'cnki_1',
        retrievedAt: new Date('2026-02-11T00:00:00.000Z').toISOString()
      },
      cslJson: {
        id: 'cnki_1',
        type: 'article-journal',
        title: '从嫉妒到怨恨——论中国社会情绪氛围的一个侧面'
      }
    });

    const result = matcher.match(evidence, [candidate]);

    expect(result.confidence).toBe('medium');
    expect(result.autoPick).toBeUndefined();
    expect(result.sortedCandidates[0].scoreDetails.titleSimilarity).toBeGreaterThan(0.6);
    expect(result.sortedCandidates[0].confidence).toBeGreaterThanOrEqual(0.75);
    expect(result.sortedCandidates[0].confidence).toBeLessThan(0.92);
  });

  test('应支持从设置注入自定义阈值', () => {
    const matcher = new CandidateMatcher({
      autoAcceptThreshold: 0.85,
      candidatePanelThreshold: 0.6
    });
    const evidence = createBaseEvidence();
    const candidate = createCandidate({
      confidence: 0.86,
      cslJson: {
        id: 'c2',
        type: 'article-journal',
        title: '把革命带回来'
      }
    });

    const result = matcher.match(evidence, [candidate]);
    expect(result.confidence).toBe('high');
    expect(result.autoPick).toBeDefined();
  });
});
