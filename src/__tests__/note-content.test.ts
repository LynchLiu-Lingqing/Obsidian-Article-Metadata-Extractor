import { NoteCreator } from '../store/note-creator';
import { Candidate, CSLJSON, DEFAULT_SETTINGS, Evidence } from '../types';

describe('NoteCreator 笔记正文输出', () => {
  test('不再输出处理信息区块', () => {
    const creator = new NoteCreator({} as any, DEFAULT_SETTINGS) as any;

    const cslJson: CSLJSON = {
      id: 'id-1',
      type: 'article-journal',
      title: '测试标题'
    };

    const evidence: Evidence = {
      identifiers: {},
      titleCandidates: [],
      authorCandidates: [],
      yearCandidates: [],
      containerCandidates: [],
      fileMeta: {
        hash: 'hash',
        path: 'attachments/a.pdf',
        fileName: 'a.pdf',
        size: 1,
        modified: new Date('2026-02-11T00:00:00.000Z'),
        originalFileName: 'a.pdf'
      }
    };

    const candidate: Candidate = {
      source: 'crossref',
      rawData: {},
      cslJson,
      confidence: 0.95,
      provenance: {
        provider: 'crossref',
        recordId: 'id-1',
        retrievedAt: new Date('2026-02-11T00:00:00.000Z').toISOString()
      },
      scoreDetails: {
        titleSimilarity: 1,
        authorOverlap: 0,
        yearConsistency: 0,
        containerSimilarity: 0,
        identifierMatch: 1,
        overallScore: 0.95
      }
    };

    const content = creator.generateNoteContent(cslJson, evidence, candidate, ['attachments/a.pdf']);

    expect(content).toContain('## 笔记');
    expect(content).toContain('## 摘要');
    expect(content).toContain('## 引用');
    expect(content).toContain('## 附件');
    expect(content).not.toContain('## 处理信息');
    expect(content).not.toContain('原始文件');
    expect(content).not.toContain('数据来源');
  });

  test('应输出 APA 7 引用块和附件链接', () => {
    const creator = new NoteCreator({} as any, DEFAULT_SETTINGS) as any;

    const cslJson: CSLJSON = {
      id: 'id-2',
      type: 'article-journal',
      title: 'From Envy to Resentment',
      author: [{ family: 'Cheng', given: 'Li' }, { family: 'Wang', given: 'Bo' }],
      issued: { 'date-parts': [[2016]] },
      'container-title': 'Journal of Social Psychology',
      volume: '12',
      issue: '3',
      page: '44-59',
      DOI: '10.1234/example.2016.001'
    };

    const evidence: Evidence = {
      identifiers: {},
      titleCandidates: [],
      authorCandidates: [],
      yearCandidates: [],
      containerCandidates: [],
      fileMeta: {
        hash: 'hash',
        path: 'attachments/article.pdf',
        fileName: 'article.pdf',
        size: 1,
        modified: new Date('2026-02-11T00:00:00.000Z'),
        originalFileName: 'article.pdf'
      }
    };

    const candidate: Candidate = {
      source: 'crossref',
      rawData: {},
      cslJson,
      confidence: 0.96,
      provenance: {
        provider: 'crossref',
        recordId: 'id-2',
        retrievedAt: new Date('2026-02-11T00:00:00.000Z').toISOString()
      },
      scoreDetails: {
        titleSimilarity: 1,
        authorOverlap: 1,
        yearConsistency: 1,
        containerSimilarity: 1,
        identifierMatch: 1,
        overallScore: 0.96
      }
    };

    const content = creator.generateNoteContent(cslJson, evidence, candidate, ['attachments/article.pdf']);

    expect(content).toContain('Cheng, L., & Wang, B. (2016). From Envy to Resentment. *Journal of Social Psychology*, *12*(3), 44-59. https://doi.org/10.1234/example.2016.001');
    expect(content).toContain('[[attachments/article.pdf]]');
  });
});
