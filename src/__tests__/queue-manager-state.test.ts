import { QueueManager } from '../core/queue-manager';
import { PersistedProcessingQueue } from '../types';

describe('QueueManager 状态持久化', () => {
  const mockApp = {
    vault: {
      getAbstractFileByPath: jest.fn(),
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

  test('已完成的重复任务在无确认回调时应默认重检', async () => {
    const manager = new QueueManager(mockApp as any, 2, 1.5);
    const decision = await (manager as any).handleDuplicateTask('attachments/dup.pdf', {
      id: 'done-1',
      pdfPath: 'attachments/dup.pdf',
      pdfHash: 'hash-dup',
      addedAt: new Date('2026-02-10T00:00:00.000Z'),
      status: 'completed',
      retryCount: 0
    });

    expect(decision).toBe('reprocess');
  });
});
