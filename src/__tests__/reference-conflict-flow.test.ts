import PdfMetadataPlugin from '../main';
import { DEFAULT_SETTINGS, Candidate, CSLJSON, Evidence } from '../types';

jest.mock('obsidian');

describe('文献冲突决策流程', () => {
  const cslJson: CSLJSON = {
    id: 'ref-1',
    type: 'article-journal',
    title: '重复文献测试',
    author: [{ family: 'Wang', given: 'Ming' }],
    issued: { 'date-parts': [[2024]] }
  };

  const candidate: Candidate = {
    source: 'crossref',
    rawData: {},
    cslJson,
    confidence: 0.96,
    provenance: {
      provider: 'crossref',
      recordId: 'ref-1',
      retrievedAt: '2026-03-19T00:00:00.000Z'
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

  const evidence: Evidence = {
    identifiers: {},
    titleCandidates: [],
    authorCandidates: [],
    yearCandidates: [],
    containerCandidates: [],
    fileMeta: {
      hash: 'hash',
      path: 'inbox/new.pdf',
      fileName: 'new.pdf',
      size: 1,
      modified: new Date('2026-03-19T00:00:00.000Z'),
      originalFileName: 'new.pdf'
    }
  };

  function createPlugin() {
    const app = {
      vault: {
        getAbstractFileByPath: jest.fn(),
        delete: jest.fn(async () => undefined)
      },
      workspace: {}
    };

    const plugin = new (PdfMetadataPlugin as any)(app);
    plugin.settings = { ...DEFAULT_SETTINGS };
    return { plugin, app };
  }

  test('命中已有 reference 时应等待用户决策后再处理', async () => {
    const { plugin } = createPlugin();
    const noteCreator = {
      findExistingReference: jest.fn().mockResolvedValue('references/existing/[reference]重复文献测试.md'),
      getManagedPdfPaths: jest.fn().mockResolvedValue(['references/existing/existing.pdf']),
      updateLiteratureNote: jest.fn().mockResolvedValue(undefined),
      createLiteratureNote: jest.fn().mockResolvedValue('references/new/[reference]重复文献测试.md'),
      generateReferenceFolderPath: jest.fn().mockReturnValue('references/2024 重复文献测试/'),
      ensureUniqueReferenceFolderPath: jest.fn().mockResolvedValue('references/2024 重复文献测试 (1)/')
    };

    plugin.noteCreator = noteCreator;
    plugin.organizePdfFiles = jest.fn().mockResolvedValue(['references/existing/new.pdf']);
    plugin.resolveReferenceConflict = jest.fn().mockResolvedValue('cancel');

    await (plugin as any).createOrUpdateNote(candidate, evidence, ['inbox/new.pdf']);

    expect(plugin.resolveReferenceConflict).toHaveBeenCalled();
    expect(noteCreator.updateLiteratureNote).not.toHaveBeenCalled();
    expect(noteCreator.createLiteratureNote).not.toHaveBeenCalled();
    expect(plugin.organizePdfFiles).not.toHaveBeenCalled();
  });

  test('选择并入且删除新 PDF 时应保留原附件链接并删除新文件', async () => {
    const { plugin, app } = createPlugin();
    const noteCreator = {
      findExistingReference: jest.fn().mockResolvedValue('references/existing/[reference]重复文献测试.md'),
      getManagedPdfPaths: jest.fn().mockResolvedValue(['references/existing/existing.pdf']),
      updateLiteratureNote: jest.fn().mockResolvedValue(undefined),
      createLiteratureNote: jest.fn().mockResolvedValue('references/new/[reference]重复文献测试.md'),
      generateReferenceFolderPath: jest.fn().mockReturnValue('references/2024 重复文献测试/'),
      ensureUniqueReferenceFolderPath: jest.fn().mockResolvedValue('references/2024 重复文献测试 (1)/')
    };

    plugin.noteCreator = noteCreator;
    plugin.resolveReferenceConflict = jest.fn().mockResolvedValue('merge_delete_new_pdf');
    plugin.removePdfFiles = jest.fn().mockResolvedValue(undefined);

    await (plugin as any).createOrUpdateNote(candidate, evidence, ['inbox/new.pdf']);

    expect(plugin.removePdfFiles).toHaveBeenCalledWith(['inbox/new.pdf'], ['references/existing/existing.pdf']);
    expect(noteCreator.updateLiteratureNote).toHaveBeenCalledWith(
      'references/existing/[reference]重复文献测试.md',
      cslJson,
      evidence,
      candidate,
      ['references/existing/existing.pdf']
    );
  });

  test('选择创建独立条目时应生成唯一目录而不是覆盖旧文献', async () => {
    const { plugin } = createPlugin();
    const noteCreator = {
      findExistingReference: jest.fn().mockResolvedValue('references/existing/[reference]重复文献测试.md'),
      getManagedPdfPaths: jest.fn().mockResolvedValue(['references/existing/existing.pdf']),
      updateLiteratureNote: jest.fn().mockResolvedValue(undefined),
      createLiteratureNote: jest.fn().mockResolvedValue('references/2024 重复文献测试 (1)/[reference]重复文献测试.md'),
      generateReferenceFolderPath: jest.fn().mockReturnValue('references/2024 重复文献测试/'),
      ensureUniqueReferenceFolderPath: jest.fn().mockResolvedValue('references/2024 重复文献测试 (1)/')
    };

    plugin.noteCreator = noteCreator;
    plugin.resolveReferenceConflict = jest.fn().mockResolvedValue('create_separate');
    plugin.organizePdfFiles = jest.fn().mockResolvedValue(['references/2024 重复文献测试 (1)/new.pdf']);

    await (plugin as any).createOrUpdateNote(candidate, evidence, ['inbox/new.pdf']);

    expect(noteCreator.ensureUniqueReferenceFolderPath).toHaveBeenCalledWith('references/2024 重复文献测试/');
    expect(plugin.organizePdfFiles).toHaveBeenCalledWith(
      cslJson,
      ['inbox/new.pdf'],
      'references/2024 重复文献测试 (1)/'
    );
    expect(noteCreator.createLiteratureNote).toHaveBeenCalledWith(
      cslJson,
      evidence,
      candidate,
      ['references/2024 重复文献测试 (1)/new.pdf'],
      { referenceFolderPath: 'references/2024 重复文献测试 (1)/' }
    );
    expect(noteCreator.updateLiteratureNote).not.toHaveBeenCalled();
  });
});
