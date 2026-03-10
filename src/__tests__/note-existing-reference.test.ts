import { TFile, TFolder } from 'obsidian';
import { NoteCreator } from '../store/note-creator';
import { CSLJSON, DEFAULT_SETTINGS } from '../types';

jest.mock('obsidian');

function buildAppWithReferenceFiles(files: Array<{ path: string; content: string }>) {
  const folder = new TFolder('references/', 'references');
  const fileMap = new Map<string, TFile>();
  const contentMap = new Map<string, string>();

  files.forEach((item) => {
    const file = new TFile(item.path, item.path.split('/').pop() || 'note.md');
    folder.children.push(file);
    fileMap.set(item.path, file);
    contentMap.set(item.path, item.content);
  });

  return {
    vault: {
      getAbstractFileByPath: jest.fn((path: string) => {
        if (path === 'references/') return folder;
        return fileMap.get(path) || null;
      }),
      read: jest.fn(async (file: TFile) => contentMap.get(file.path) || ''),
      adapter: {
        exists: jest.fn(async () => true)
      }
    }
  } as any;
}

describe('NoteCreator 已有笔记匹配', () => {
  test('应优先按 arXiv 匹配现有笔记', async () => {
    const app = buildAppWithReferenceFiles([
      {
        path: 'references/a.md',
        content: [
          '---',
          'title: Example Preprint',
          'arXiv: 2112.12345',
          '---'
        ].join('\n')
      }
    ]);
    const creator = new NoteCreator(app, DEFAULT_SETTINGS);

    const existing = await creator.findExistingReference({
      id: 'x',
      type: 'article-journal',
      title: 'Example Preprint',
      arXiv: '2112.12345v2'
    } as CSLJSON);

    expect(existing).toBe('references/a.md');
  });

  test('应按 标题+作者 匹配现有笔记', async () => {
    const app = buildAppWithReferenceFiles([
      {
        path: 'references/b.md',
        content: [
          '---',
          'title: 从嫉妒到怨恨',
          'author:',
          '  -',
          '    literal: 程强',
          '  -',
          '    literal: 王博',
          '---'
        ].join('\n')
      }
    ]);
    const creator = new NoteCreator(app, DEFAULT_SETTINGS);

    const existing = await creator.findExistingReference({
      id: 'y',
      type: 'article-journal',
      title: '从嫉妒到怨恨',
      author: [{ literal: '程强' }, { literal: '王博' }]
    } as CSLJSON);

    expect(existing).toBe('references/b.md');
  });
});
