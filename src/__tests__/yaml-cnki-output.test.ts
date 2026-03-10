import { YAMLWriter } from '../store/yaml-writer';
import { Candidate, DEFAULT_SETTINGS, Evidence } from '../types';

describe('YAMLWriter 中文/CNKI 输出', () => {
  test('CNKI 来源且未显式语言时，自动写入 zh-CN，且不输出管理字段到 frontmatter', () => {
    const writer = new YAMLWriter({} as any, DEFAULT_SETTINGS);
    const evidence: Evidence = {
      identifiers: {},
      titleCandidates: [],
      authorCandidates: [],
      yearCandidates: [],
      containerCandidates: [],
      fileMeta: {
        hash: 'hash',
        path: 'a/b.pdf',
        fileName: 'b.pdf',
        size: 123,
        modified: new Date('2026-02-10T00:00:00.000Z'),
        originalFileName: 'b.pdf'
      }
    };

    const candidate: Candidate = {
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
        retrievedAt: '2026-02-10T00:00:00.000Z',
        apiUrl: 'https://kns.cnki.net/kcms2/article/abstract?v=abc'
      },
      scoreDetails: {
        titleSimilarity: 0.9,
        authorOverlap: 0.8,
        yearConsistency: 0.7,
        containerSimilarity: 0.6,
        identifierMatch: 0,
        overallScore: 0.9
      }
    };

    const yaml = writer.generateYAML(candidate.cslJson, evidence, candidate, []);
    expect(yaml).toContain('language: zh-CN');
    expect(yaml).not.toContain('attachments:');
    expect(yaml).not.toContain('source:');
    expect(yaml).not.toContain('confidence:');
    expect(yaml).not.toContain('evidence:');
    expect(yaml).not.toContain('original_filename:');
    expect(yaml).not.toContain('cssclasses:');
  });
});
