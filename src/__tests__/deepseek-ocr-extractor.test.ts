import { DeepSeekOcrExtractor } from '../extractor/deepseek-ocr-extractor';
import { DEFAULT_SETTINGS } from '../types';
import { PDFDocument } from 'pdf-lib';

jest.mock('obsidian');

beforeEach(() => {
  (globalThis as typeof globalThis & {
    fetch?: jest.Mock;
  }).fetch = jest.fn().mockResolvedValue(undefined);
});

function createExtractor(settingsOverride: Partial<typeof DEFAULT_SETTINGS> = {}): DeepSeekOcrExtractor {
  return new DeepSeekOcrExtractor(
    {
      vault: {
        createFolder: jest.fn().mockResolvedValue(undefined),
        adapter: {
          getResourcePath: jest.fn(),
          exists: jest.fn().mockResolvedValue(false),
          list: jest.fn().mockResolvedValue({ files: [], folders: [] }),
          stat: jest.fn().mockResolvedValue(null),
          remove: jest.fn().mockResolvedValue(undefined),
          write: jest.fn().mockResolvedValue(undefined),
          writeBinary: jest.fn().mockResolvedValue(undefined)
        }
      }
    } as any,
    {
      ...DEFAULT_SETTINGS,
      deepseekOcrApiKey: 'test-key',
      ...settingsOverride
    },
    'pdf-metadata-extractor',
    'test-vault'
  );
}

describe('DeepSeekOcrExtractor.parseJsonContent', () => {
  test('应解包双重 JSON 字符串对象', () => {
    const extractor = createExtractor() as any;
    const raw = JSON.stringify(JSON.stringify({
      doc_id: 'doc-1',
      title: '测试标题'
    }));

    const parsed = extractor.parseJsonContent(raw, 'run-1');

    expect(parsed).toEqual({
      doc_id: 'doc-1',
      title: '测试标题'
    });
  });

  test('应解包单元素数组中的对象', () => {
    const extractor = createExtractor() as any;
    const raw = JSON.stringify([{
      doc_id: 'doc-2',
      title: '数组包装对象'
    }]);

    const parsed = extractor.parseJsonContent(raw, 'run-2');

    expect(parsed).toEqual({
      doc_id: 'doc-2',
      title: '数组包装对象'
    });
  });

  test('空数组应保留给上游做显式报错', () => {
    const extractor = createExtractor() as any;
    const parsed = extractor.parseJsonContent('[]', 'run-3');

    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed).toHaveLength(0);
  });

  test('最小 OCR JSON 应原样通过清洗器', () => {
    const extractor = createExtractor() as any;
    const sanitized = extractor.sanitizeParsedPayload({
      doc_id: 'doc-3',
      language_hint: 'zh',
      title: '测试标题',
      first_author: '王明'
    });

    expect(sanitized).toEqual({
      doc_id: 'doc-3',
      language_hint: 'zh',
      title: '测试标题',
      first_author: '王明'
    });
  });
});

describe('DeepSeekOcrExtractor 首页 PDF 提取', () => {
  test('应提取单页 PDF 并输出 base64 data URL', async () => {
    const extractor = createExtractor() as any;
    const fullPdf = await PDFDocument.create();
    fullPdf.addPage([400, 400]);
    fullPdf.addPage([500, 500]);
    const sourceBytes = await fullPdf.save();

    const dataUrl = await extractor.extractFirstPagePdfDataUrl(sourceBytes.buffer.slice(
      sourceBytes.byteOffset,
      sourceBytes.byteOffset + sourceBytes.byteLength
    ));

    expect(dataUrl.startsWith('data:application/pdf;base64,')).toBe(true);

    const base64 = dataUrl.replace('data:application/pdf;base64,', '');
    const extractedBytes = Buffer.from(base64, 'base64');
    const extractedPdf = await PDFDocument.load(Uint8Array.from(extractedBytes));
    expect(extractedPdf.getPageCount()).toBe(1);
  });
});

describe('DeepSeekOcrExtractor 模型回退', () => {
  test('主模型返回非法结构时应回退到 Qwen3-VL-32B-Instruct', async () => {
    const extractor = createExtractor({
      deepseekOcrModel: 'deepseek-ai/DeepSeek-OCR'
    }) as any;
    extractor.debugLog = jest.fn();
    const mockedFetch = globalThis.fetch as jest.Mock;
    mockedFetch
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          choices: [{ message: { content: '[]' } }]
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          choices: [{
            message: {
              content: JSON.stringify({
                doc_id: 'doc-fallback',
                language_hint: 'en',
                title: 'Recovered Title',
                first_author: 'Alice Smith'
              })
            }
          }]
        })
      });

    const pdf = await PDFDocument.create();
    pdf.addPage([400, 400]);
    const bytes = await pdf.save();
    const file = new File([bytes], 'fallback.pdf', {
      type: 'application/pdf',
      lastModified: Date.now()
    });

    const extraction = await extractor.extract(file, 'attachments/fallback.pdf');

    expect(extraction.title).toBe('Recovered Title');
    expect(extraction.first_author).toBe('Alice Smith');
    expect(
      mockedFetch.mock.calls.some((call) =>
        String(call?.[0]).includes('chat/completions') &&
        String(call?.[1]?.body || '').includes('Qwen/Qwen3-VL-32B-Instruct')
      )
    ).toBe(true);
  });
});

describe('DeepSeekOcrExtractor 调试文件写入策略', () => {
  test('非 debug 级别不应写入 llm-temp 调试文件', async () => {
    const extractor = createExtractor({
      logLevel: 'info'
    }) as any;
    extractor.requestStructuredExtraction = jest.fn().mockResolvedValue(JSON.stringify({
      doc_id: 'doc-info',
      language_hint: 'zh',
      title: 'Info Level Title',
      first_author: '王明'
    }));

    const writeJsonSpy = jest.spyOn(extractor.tempManager, 'writeJson');
    const writeDataUrlSpy = jest.spyOn(extractor.tempManager, 'writeDataUrl');

    const pdf = await PDFDocument.create();
    pdf.addPage([400, 400]);
    const bytes = await pdf.save();
    const file = new File([bytes], 'info.pdf', {
      type: 'application/pdf',
      lastModified: Date.now()
    });

    await extractor.extract(file, 'attachments/info.pdf');

    expect(writeJsonSpy).not.toHaveBeenCalled();
    expect(writeDataUrlSpy).not.toHaveBeenCalled();
  });

  test('debug 级别应写入 llm-temp 调试文件', async () => {
    const extractor = createExtractor({
      logLevel: 'debug'
    }) as any;
    extractor.requestStructuredExtraction = jest.fn().mockResolvedValue(JSON.stringify({
      doc_id: 'doc-debug',
      language_hint: 'zh',
      title: 'Debug Level Title',
      first_author: '王明'
    }));

    const writeJsonSpy = jest.spyOn(extractor.tempManager, 'writeJson');
    const writeDataUrlSpy = jest.spyOn(extractor.tempManager, 'writeDataUrl');

    const pdf = await PDFDocument.create();
    pdf.addPage([400, 400]);
    const bytes = await pdf.save();
    const file = new File([bytes], 'debug.pdf', {
      type: 'application/pdf',
      lastModified: Date.now()
    });

    await extractor.extract(file, 'attachments/debug.pdf');

    expect(writeJsonSpy).toHaveBeenCalled();
    expect(writeDataUrlSpy).toHaveBeenCalled();
  });
});
