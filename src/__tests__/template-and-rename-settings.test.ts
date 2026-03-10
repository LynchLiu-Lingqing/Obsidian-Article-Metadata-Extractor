import PdfMetadataPlugin from '../main';
import { NoteCreator } from '../store/note-creator';
import { YAMLWriter } from '../store/yaml-writer';
import { CSLJSON, DEFAULT_SETTINGS, Evidence } from '../types';
import { TFile } from 'obsidian';

jest.mock('obsidian');

describe('模板设置生效', () => {
  const evidence: Evidence = {
    identifiers: {},
    titleCandidates: [],
    authorCandidates: [],
    yearCandidates: [],
    containerCandidates: [],
    fileMeta: {
      hash: 'hash',
      path: 'attachments/input.pdf',
      fileName: 'input.pdf',
      size: 1,
      modified: new Date('2026-02-12T00:00:00.000Z'),
      originalFileName: 'input.pdf'
    }
  };

  const cslJson: CSLJSON = {
    id: 'cnki_1',
    type: 'article-journal',
    title: '从嫉妒到怨恨',
    author: [{ family: 'Cheng' }],
    issued: { 'date-parts': [[2016]] }
  };

  test('noteFilenameTemplate 应用于笔记文件名', () => {
    const creator = new NoteCreator({} as any, {
      ...DEFAULT_SETTINGS,
      noteFilenameTemplate: '[reference]{{citekey}}-{{title}}',
      citekeyTemplate: '{{authors_family.0|lowercase}}{{year}}'
    }) as any;

    const filename = creator.generateNoteFilename(cslJson, evidence);
    expect(filename).toBe('[reference]cheng2016-从嫉妒到怨恨.md');
  });

  test('文献笔记应落在 年份+标题 文件夹下', () => {
    const creator = new NoteCreator({} as any, DEFAULT_SETTINGS);

    const folderPath = creator.generateReferenceFolderPath(cslJson, evidence);
    expect(folderPath).toBe('references/2016 从嫉妒到怨恨/');
  });

  test('citekeyTemplate 应写入 YAML frontmatter', () => {
    const writer = new YAMLWriter({} as any, {
      ...DEFAULT_SETTINGS,
      citekeyTemplate: '{{authors_family.0|lowercase}}{{year}}'
    });

    const yaml = writer.generateYAML(
      cslJson,
      evidence,
      {
        source: 'cnki',
        rawData: {},
        cslJson,
        confidence: 0.9,
        provenance: {
          provider: 'cnki',
          recordId: 'cnki_1',
          retrievedAt: new Date('2026-02-12T00:00:00.000Z').toISOString()
        },
        scoreDetails: {
          titleSimilarity: 1,
          authorOverlap: 1,
          yearConsistency: 1,
          containerSimilarity: 0,
          identifierMatch: 0,
          overallScore: 0.9
        }
      },
      []
    );

    expect(yaml).toContain('citekey: cheng2016');
  });
});

describe('renamePdf 设置生效', () => {
  test('命中后应按设置移动并重命名 PDF', async () => {
    const fileMap = new Map<string, TFile>();
    const original = new TFile('inbox/raw.pdf', 'raw.pdf');
    (original as any).path = 'inbox/raw.pdf';
    fileMap.set('inbox/raw.pdf', original);

    const mockVault = {
      getAbstractFileByPath: jest.fn((path: string) => fileMap.get(path) || null),
      rename: jest.fn(async (file: TFile, newPath: string) => {
        fileMap.delete((file as any).path);
        const moved = new TFile(newPath, newPath.split('/').pop() || 'moved.pdf');
        (moved as any).path = newPath;
        fileMap.set(newPath, moved);
      }),
      createFolder: jest.fn(async (_path: string) => undefined),
      adapter: {
        exists: jest.fn(async (_path: string) => false)
      }
    };

    const plugin = new (PdfMetadataPlugin as any)({ vault: mockVault, workspace: {} });
    plugin.settings = {
      ...DEFAULT_SETTINGS,
      movePdf: true,
      renamePdf: true,
      attachmentsDir: 'attachments/',
      citekeyTemplate: '{{authors_family.0|lowercase}}{{year}}'
    };

    const cslJson: CSLJSON = {
      id: 'x',
      type: 'article-journal',
      title: '从嫉妒到怨恨',
      author: [{ family: 'Cheng' }],
      issued: { 'date-parts': [[2016]] }
    };

    const paths = await plugin.organizePdfFiles(
      cslJson,
      ['inbox/raw.pdf'],
      'references/2016 从嫉妒到怨恨/'
    );
    expect(paths).toHaveLength(1);
    expect(paths[0]).toContain('references/2016 从嫉妒到怨恨/');
    expect(paths[0]).toContain('cheng2016');
    expect(mockVault.rename).toHaveBeenCalledTimes(1);
  });
});
