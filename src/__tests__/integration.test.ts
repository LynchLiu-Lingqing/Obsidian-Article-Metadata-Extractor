import { PDFWatcher } from '../core/pdf-watcher';
import { QueueManager } from '../core/queue-manager';
import { CrossrefFetcher } from '../fetcher/crossref-fetcher';
import { OpenAlexFetcher } from '../fetcher/openalex-fetcher';
import { CandidateMatcher } from '../matcher/candidate-matcher';

// Mock Obsidian API
const mockApp = {
  vault: {
    getAbstractFileByPath: jest.fn(),
    on: jest.fn(),
    offref: jest.fn(),
    recurseChildren: jest.fn()
  }
};

describe('集成测试', () => {
  describe('队列管理器测试', () => {
    let queueManager: QueueManager;

    beforeEach(() => {
      queueManager = new QueueManager(mockApp as any, 2, 1.5);
    });

    test('队列状态管理', () => {
      const status = queueManager.getQueueStatus();
      expect(status).toHaveProperty('pending');
      expect(status).toHaveProperty('processing');
      expect(status).toHaveProperty('completed');
      expect(status).toHaveProperty('failed');
      expect(status).toHaveProperty('total');
    });

    test('并发控制', () => {
      queueManager.setMaxConcurrent(1);
      expect(() => queueManager.setMaxConcurrent(1)).not.toThrow();
    });

    test('速率限制设置', () => {
      queueManager.setRateLimit(2);
      expect(() => queueManager.setRateLimit(2)).not.toThrow();
    });
  });

  describe('PDF 监听器测试', () => {
    let pdfWatcher: PDFWatcher;
    let mockQueueManager: any;

    beforeEach(() => {
      mockQueueManager = {
        addTask: jest.fn().mockResolvedValue(undefined)
      };
      pdfWatcher = new PDFWatcher(mockApp as any, mockQueueManager, ['attachments/']);
    });

    test('监听状态管理', () => {
      const status = pdfWatcher.getStatus();
      expect(status).toHaveProperty('isEnabled');
      expect(status).toHaveProperty('watchDirs');
      expect(Array.isArray(status.watchDirs)).toBe(true);
    });

    test('目录设置更新', () => {
      pdfWatcher.setWatchDirectories(['test/', 'documents/']);
      const status = pdfWatcher.getStatus();
      expect(status.watchDirs).toContain('test/');
      expect(status.watchDirs).toContain('documents/');
    });
  });

  describe('数据获取器测试', () => {
    test('Crossref 获取器初始化', () => {
      const fetcher = new CrossrefFetcher();
      expect(fetcher.name).toBe('crossref');
      expect(fetcher.isEnabled()).toBe(true);
    });

    test('OpenAlex 获取器初始化', () => {
      const fetcher = new OpenAlexFetcher();
      expect(fetcher.name).toBe('openalex');
      expect(fetcher.isEnabled()).toBe(true);
    });

    test('获取器错误处理', async () => {
      const fetcher = new CrossrefFetcher();
      
      // 测试无效标识符
      const results = await fetcher.resolveById({ type: 'doi', value: 'invalid-doi' });
      expect(Array.isArray(results)).toBe(true);
    });
  });

  describe('匹配器测试', () => {
    let matcher: CandidateMatcher;

    beforeEach(() => {
      matcher = new CandidateMatcher();
    });

    test('匹配结果结构', () => {
      const mockEvidence: any = {
        identifiers: {},
        titleCandidates: [],
        authorCandidates: [],
        yearCandidates: [],
        containerCandidates: [],
        fileMeta: { hash: 'test' }
      };
      
      const mockCandidates: any[] = [];
      
      const result = matcher.match(mockEvidence, mockCandidates);
      
      expect(result).toHaveProperty('sortedCandidates');
      expect(result).toHaveProperty('confidence');
      expect(result).toHaveProperty('explanation');
    });

    test('空候选处理', () => {
      const mockEvidence: any = {
        identifiers: {},
        titleCandidates: [],
        authorCandidates: [],
        yearCandidates: [],
        containerCandidates: [],
        fileMeta: { hash: 'test' }
      };
      
      const result = matcher.match(mockEvidence, []);
      expect(result.confidence).toBe('low');
      expect(result.sortedCandidates).toHaveLength(0);
    });
  });


  describe('组件集成测试', () => {
    test('完整处理流程模拟', async () => {
      const crossrefFetcher = new CrossrefFetcher();
      const matcher = new CandidateMatcher();
      const evidence = {
        identifiers: {
          doi: '10.9999/invalid-doi'
        },
        titleCandidates: [{
          value: 'Test Article Title',
          source: 'deepseek_ocr',
          confidence: 0.9
        }],
        authorCandidates: [{
          family: 'Smith',
          source: 'deepseek_ocr',
          confidence: 0.8
        }],
        yearCandidates: [{
          value: 2024,
          source: 'deepseek_ocr',
          confidence: 0.8
        }],
        containerCandidates: [],
        fileMeta: {
          hash: 'hash',
          path: 'test/test.pdf',
          fileName: 'test.pdf',
          size: 100,
          modified: new Date('2026-01-01T00:00:00.000Z'),
          originalFileName: 'test.pdf'
        },
        extractionStrategy: 'deepseek_ocr'
      };
      
      try {
        const candidates = await crossrefFetcher.resolveById({
          type: 'doi',
          value: '10.9999/invalid-doi'
        });
        expect(Array.isArray(candidates)).toBe(true);
        const matchResult = matcher.match(evidence, candidates);
        expect(matchResult).toBeDefined();
      } catch (error) {
        expect(error).toBeDefined();
      }
    });

    test('错误恢复能力', () => {
      // 测试组件在错误情况下的恢复能力
      const queueManager = new QueueManager(mockApp as any, 1, 1);
      
      // 清空队列不应该抛出异常
      expect(() => queueManager.clearQueue()).not.toThrow();
      
      // 获取状态不应该抛出异常
      expect(() => queueManager.getQueueStatus()).not.toThrow();
    });
  });
});
