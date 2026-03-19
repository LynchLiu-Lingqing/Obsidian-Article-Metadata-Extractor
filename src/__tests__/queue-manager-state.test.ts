import { QueueManager } from '../core/queue-manager';
import { PersistedProcessingQueue } from '../types';

describe('QueueManager 状态持久化', () => {
  const mockApp = {
    vault: {
      getAbstractFileByPath: jest.fn(),
      readBinary: jest.fn(),
      on: jest.fn(),
      offref: jest.fn(),
      recurseChildren: jest.fn()
    }
  };

  test('应当从持久化状态恢复，并将 processing 回收到 pending', () => {
    const persistedState: PersistedProcessingQueue = {
      pending: [
        {
          id: 'p1',
          pdfPath: 'attachments/pending.pdf',
          pdfHash: 'hash-p1',
          addedAt: '2026-02-10T00:00:00.000Z',
          status: 'pending',
          retryCount: 0
        }
      ],
      processing: [
        {
          id: 'x1',
          pdfPath: 'attachments/processing.pdf',
          pdfHash: 'hash-x1',
          addedAt: '2026-02-10T00:01:00.000Z',
          status: 'processing',
          retryCount: 1
        }
      ],
      completed: [],
      failed: []
    };

    const manager = new QueueManager(mockApp as any, 2, 1.5, {
      initialState: persistedState
    });

    const snapshot = manager.getQueueSnapshot();
    expect(snapshot.processing).toHaveLength(0);
    expect(snapshot.pending).toHaveLength(2);
    expect(snapshot.pending[0].pdfPath).toBe('attachments/processing.pdf');
    expect(snapshot.pending[1].pdfPath).toBe('attachments/pending.pdf');
  });

  test('应当导出 ISO 字符串格式的持久化状态', () => {
    const persistedState: PersistedProcessingQueue = {
      pending: [
        {
          id: 'p2',
          pdfPath: 'attachments/a.pdf',
          pdfHash: 'hash-a',
          addedAt: '2026-02-10T00:00:00.000Z',
          status: 'pending',
          retryCount: 0
        }
      ],
      processing: [],
      completed: [],
      failed: []
    };

    const manager = new QueueManager(mockApp as any, 2, 1.5, {
      initialState: persistedState
    });

    const exported = manager.getPersistedState();
    expect(exported.pending[0].addedAt).toBe('2026-02-10T00:00:00.000Z');
    expect(typeof exported.pending[0].addedAt).toBe('string');
  });

  test('已完成的重复任务在无确认回调时应默认跳过，避免重启后重复识别', async () => {
    const manager = new QueueManager(mockApp as any, 2, 1.5);
    const decision = await (manager as any).handleDuplicateTask('attachments/dup.pdf', {
      id: 'done-1',
      pdfPath: 'attachments/dup.pdf',
      pdfHash: 'hash-dup',
      addedAt: new Date('2026-02-10T00:00:00.000Z'),
      status: 'completed',
      retryCount: 0
    });

    expect(decision).toBe('skip');
  });

  test('默认跳过重复任务时不应弹出提示', async () => {
    const manager = new QueueManager(mockApp as any, 2, 1.5);
    const showInfoSpy = jest.spyOn(require('../utils/file-utils').NotificationUtils, 'showInfo');

    const decision = await (manager as any).handleDuplicateTask('attachments/dup.pdf', {
      id: 'done-2',
      pdfPath: 'attachments/dup.pdf',
      pdfHash: 'hash-dup-2',
      addedAt: new Date('2026-02-10T00:00:00.000Z'),
      status: 'completed',
      retryCount: 0
    });

    expect(decision).toBe('skip');
    expect(showInfoSpy).not.toHaveBeenCalled();
    showInfoSpy.mockRestore();
  });

  test('同路径且文件快照未变化的已完成任务不应重新读取整个 PDF', async () => {
    const readBinary = jest.fn().mockResolvedValue(new ArrayBuffer(16));
    const app = {
      vault: {
        getAbstractFileByPath: jest.fn(),
        readBinary,
        on: jest.fn(),
        offref: jest.fn(),
        recurseChildren: jest.fn()
      }
    };

    const manager = new QueueManager(app as any, 2, 1.5, {
      initialState: {
        pending: [],
        processing: [],
        completed: [
          {
            id: 'done-same-path',
            pdfPath: 'attachments/already-done.pdf',
            pdfHash: 'hash-same-path',
            addedAt: '2026-02-10T00:00:00.000Z',
            status: 'completed',
            retryCount: 0,
            fileSize: 2048,
            fileMtime: 1700000000000
          } as any
        ],
        failed: []
      }
    });

    await manager.addTask({
      path: 'attachments/already-done.pdf',
      name: 'already-done.pdf',
      stat: {
        size: 2048,
        mtime: 1700000000000
      }
    } as any);

    expect(readBinary).not.toHaveBeenCalled();
    expect(manager.getQueueSnapshot().pending).toHaveLength(0);
  });

  test('文件去重索引应独立于 completed 历史存在', async () => {
    const readBinary = jest.fn().mockResolvedValue(new ArrayBuffer(16));
    const app = {
      vault: {
        getAbstractFileByPath: jest.fn(),
        readBinary,
        on: jest.fn(),
        offref: jest.fn(),
        recurseChildren: jest.fn()
      }
    };

    const manager = new QueueManager(app as any, 2, 1.5, {
      initialState: {
        pending: [],
        processing: [],
        completed: [],
        failed: []
      },
      initialProcessedFiles: [
        {
          pdfPath: 'attachments/indexed.pdf',
          pdfHash: 'hash-indexed',
          fileSize: 4096,
          fileMtime: 1800000000000,
          processedAt: '2026-03-18T00:00:00.000Z'
        } as any
      ]
    } as any);

    await manager.addTask({
      path: 'attachments/indexed.pdf',
      name: 'indexed.pdf',
      stat: {
        size: 4096,
        mtime: 1800000000000
      }
    } as any);

    expect(readBinary).not.toHaveBeenCalled();
    expect(manager.getQueueSnapshot().completed).toHaveLength(0);
  });
});
