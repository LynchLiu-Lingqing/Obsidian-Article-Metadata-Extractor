import { TFile } from 'obsidian';
import { NoteCreator } from '../store/note-creator';
import { Candidate, CSLJSON, DEFAULT_SETTINGS, Evidence } from '../types';

jest.mock('obsidian');

describe('NoteCreator 自动区块更新', () => {
  test('更新已有笔记时应只替换自动区块并保留手写笔记', async () => {
    const noteFile = new TFile('references/example.md', 'example.md');
    let storedContent = [
      '---',
      'title: 旧标题',
      '---',
      '',
      '<!-- pdf-metadata-extractor:auto:start -->',
      '## 引用',
      'Old Citation',
      '<!-- pdf-metadata-extractor:auto:end -->',
      '',
      '## 笔记',
      '',
      '这里是用户手写内容。'
    ].join('\n');

    const app = {
      vault: {
        getAbstractFileByPath: jest.fn((path: string) => path === noteFile.path ? noteFile : null),
        read: jest.fn(async () => storedContent),
        modify: jest.fn(async (_file: TFile, nextContent: string) => {
          storedContent = nextContent;
        }),
        adapter: {
          exists: jest.fn(async () => true)
        }
      }
    } as any;

    const creator = new NoteCreator(app, DEFAULT_SETTINGS);
    const cslJson: CSLJSON = {
      id: 'id-3',
      type: 'article-journal',
      title: 'Updated Title',
      author: [{ family: 'Cheng', given: 'Li' }],
      issued: { 'date-parts': [[2016]] },
      DOI: '10.1234/updated'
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
      confidence: 0.97,
      provenance: {
        provider: 'crossref',
        recordId: 'id-3',
        retrievedAt: new Date('2026-02-11T00:00:00.000Z').toISOString()
      },
      scoreDetails: {
        titleSimilarity: 1,
        authorOverlap: 1,
        yearConsistency: 1,
        containerSimilarity: 0,
        identifierMatch: 1,
        overallScore: 0.97
      }
    };

    await creator.updateLiteratureNote(noteFile.path, cslJson, evidence, candidate, ['attachments/article.pdf']);

    expect(storedContent).toContain('Updated Title');
    expect(storedContent).toContain('https://doi.org/10.1234/updated');
    expect(storedContent).toContain('[[attachments/article.pdf]]');
    expect(storedContent).toContain('这里是用户手写内容。');
    expect(storedContent).not.toContain('Old Citation');
  });
});
