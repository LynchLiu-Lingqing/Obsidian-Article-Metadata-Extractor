import type { App } from 'obsidian';
import { PDFDocument } from 'pdf-lib';
import {
  AuthorCandidate,
  ContainerCandidate,
  DeepSeekStructuredExtraction,
  Evidence,
  EvidenceSearchQueries,
  FileMetadata,
  PluginSettings,
  TitleCandidate,
  YearCandidate
} from '../types';
import { FileUtils, StringUtils } from '../utils/file-utils';
import { validateStructuredExtraction } from '../utils/structured-extract-validator';
import { LlmTempManager } from '../utils/llm-temp-manager';

interface ChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: unknown;
    };
  }>;
}

const OCR_MODEL_FALLBACKS = ['Qwen/Qwen3-VL-32B-Instruct'];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export class StructuredExtractionDeclinedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StructuredExtractionDeclinedError';
  }
}

export class DeepSeekOcrExtractor {
  private app: App;
  private settings: PluginSettings;
  private pluginId: string;
  private tempManager: LlmTempManager;

  constructor(app: App, settings: PluginSettings, pluginId: string, vaultId: string) {
    this.app = app;
    this.settings = settings;
    this.pluginId = pluginId || 'pdf-metadata-extractor';
    this.tempManager = new LlmTempManager(app, pluginId, vaultId);
  }

  private debugLog(
    runId: string,
    hypothesisId: string,
    location: string,
    message: string,
    data: Record<string, unknown>
  ): void {
    if (this.settings.logLevel !== 'debug') {
      return;
    }

    console.debug('[extractor:debug]', {
      runId,
      hypothesisId,
      location,
      message,
      data
    });
  }

  private getDebugPreview(value: unknown): string {
    if (typeof value === 'string') {
      return value.slice(0, 300);
    }
    try {
      const serialized = JSON.stringify(value);
      return typeof serialized === 'string' ? serialized.slice(0, 300) : String(value);
    } catch {
      return String(value);
    }
  }

  private getDebugShape(value: unknown): Record<string, unknown> {
    return {
      typeofValue: typeof value,
      isArray: Array.isArray(value),
      isNull: value === null,
      objectKeys: value && typeof value === 'object' && !Array.isArray(value)
        ? Object.keys(value as Record<string, unknown>).slice(0, 10)
        : [],
      preview: this.getDebugPreview(value)
    };
  }

  async extract(file: File, filePath: string): Promise<DeepSeekStructuredExtraction> {
    if (!this.settings.deepseekOcrApiKey.trim()) {
      throw new Error('[extractor] DeepSeek-OCR API Key 未配置');
    }

    if (this.shouldPersistTempArtifacts()) {
      await this.tempManager.cleanupExpired();
    }

    const fileBuffer = await this.readFileAsArrayBuffer(file);
    const fileMeta = await this.buildFileMeta(file, filePath);
    const runId = fileMeta.hash.slice(0, 12);
    const firstPagePdfUrl = await this.extractFirstPagePdfDataUrl(fileBuffer);
    await this.persistFirstPagePdf(fileMeta.hash, firstPagePdfUrl);
    // #region agent log
    this.debugLog(runId, 'H4', 'src/extractor/deepseek-ocr-extractor.ts:107', 'extract pipeline input ready', {
      fileSize: file.size,
      payloadMime: 'application/pdf',
      firstPagePdfPrefix: firstPagePdfUrl.slice(0, 48)
    });
    // #endregion
    const prompt = this.buildPrompt(fileMeta.fileName, fileMeta.hash);
    const attemptErrors: string[] = [];

    for (const model of this.buildModelFallbackChain()) {
      try {
        const rawContent = await this.requestStructuredExtraction(prompt, firstPagePdfUrl, runId, model);
        const parsedPayload = this.parseJsonContent(rawContent, runId);
        const sanitizedPayload = this.sanitizeParsedPayload(parsedPayload);
        const validation = validateStructuredExtraction(sanitizedPayload);
        // #region agent log
        this.debugLog(runId, 'H1,H2,H3', 'src/extractor/deepseek-ocr-extractor.ts:119', 'validation result', {
          ok: validation.ok,
          errors: validation.errors,
          parsedShape: this.getDebugShape(sanitizedPayload),
          model
        });
        // #endregion

        if (this.shouldPersistTempArtifacts()) {
          await this.tempManager.writeJson(`${fileMeta.hash}-raw.json`, {
            file: fileMeta.path,
            model,
            content: rawContent
          });
        }

        if (!validation.ok || !validation.value) {
          throw new StructuredExtractionDeclinedError(
            `[extractor] ${model} JSON 校验失败: ${validation.errors.join('; ')}; parsed_shape=${this.describeValueShape(parsedPayload)}; raw_preview=${this.getDebugPreview(rawContent)}`
          );
        }

        if (this.shouldPersistTempArtifacts()) {
          await this.tempManager.writeJson(`${fileMeta.hash}-validated.json`, {
            model,
            extraction: validation.value
          });
        }
        return validation.value;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        attemptErrors.push(`${model}: ${message}`);
        console.warn(`[extractor] OCR 模型尝试失败，准备回退: ${model}`, error);
      }
    }

    throw new StructuredExtractionDeclinedError(attemptErrors.join(' | '));
  }

  private buildModelFallbackChain(): string[] {
    const configuredModel = (this.settings.deepseekOcrModel || '').trim();
    const models = [configuredModel, ...OCR_MODEL_FALLBACKS]
      .map((model) => model.trim())
      .filter(Boolean);

    return models.filter((model, index) => models.indexOf(model) === index);
  }

  async extractEvidence(file: File, filePath: string): Promise<Evidence> {
    const extraction = await this.extract(file, filePath);
    const fileMeta = await this.buildFileMeta(file, filePath);
    return this.toEvidence(extraction, fileMeta);
  }

  private async buildFileMeta(file: File, filePath: string): Promise<FileMetadata> {
    const hash = await FileUtils.calculateFileHash(file);
    return {
      hash,
      path: filePath,
      fileName: file.name,
      size: file.size,
      modified: new Date(file.lastModified),
      originalFileName: file.name
    };
  }

  private async persistFirstPagePdf(docHash: string, firstPagePdfUrl: string): Promise<void> {
    if (!this.shouldPersistTempArtifacts()) {
      return;
    }

    try {
      await this.tempManager.writeDataUrl(`${docHash}-page1.pdf`, firstPagePdfUrl);
    } catch (error) {
      console.warn('[extractor] 写入 DeepSeek-OCR 首页 PDF 调试文件失败:', error);
    }
  }

  private shouldPersistTempArtifacts(): boolean {
    return this.settings.logLevel === 'debug';
  }

  private async extractFirstPagePdfDataUrl(arrayBuffer: ArrayBuffer): Promise<string> {
    const fullPdf = await PDFDocument.load(arrayBuffer);
    if (fullPdf.getPageCount() < 1) {
      throw new Error('[extractor] PDF 不包含可提取页面');
    }

    const firstPagePdf = await PDFDocument.create();
    const [page] = await firstPagePdf.copyPages(fullPdf, [0]);
    firstPagePdf.addPage(page);
    const firstPageBytes = await firstPagePdf.save();
    const base64 = this.arrayBufferToBase64(firstPageBytes.buffer.slice(
      firstPageBytes.byteOffset,
      firstPageBytes.byteOffset + firstPageBytes.byteLength
    ));
    return `data:application/pdf;base64,${base64}`;
  }

  private buildPrompt(fileName: string, docId: string): string {
    return [
      'You are a document metadata extractor.',
      'Read the first page PDF of this academic paper and output one JSON object only.',
      'Do not output markdown fences, explanations, or any extra text.',
      'Rules:',
      '1. Return valid JSON only.',
      '2. Extract only the full title, the normalized first author name, and language_hint.',
      '3. title must be the full paper title string.',
      '4. first_author must be one author name string; use empty string if unavailable.',
      '5. language_hint must be one of zh, en, mixed, unknown.',
      `当前文件名: ${fileName}`,
      `doc_id: ${docId}`,
      '输出 JSON schema：',
      JSON.stringify({
        doc_id: docId,
        language_hint: 'unknown',
        title: '',
        first_author: ''
      })
    ].join('\n');
  }

  private async requestStructuredExtraction(
    prompt: string,
    firstPagePdfUrl: string,
    runId: string,
    model: string
  ): Promise<string> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.settings.deepseekOcrTimeoutMs);

    try {
      const response = await fetch(this.settings.deepseekOcrEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.settings.deepseekOcrApiKey.trim()}`
        },
        body: JSON.stringify({
          model,
          temperature: 0,
          response_format: { type: 'json_object' },
          messages: [{
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              {
                type: 'image_url',
                image_url: { url: firstPagePdfUrl }
              }
            ]
          }]
        }),
        signal: controller.signal
      });

      if (!response.ok) {
        throw new Error(`[extractor] DeepSeek-OCR 请求失败: HTTP ${response.status}`);
      }

      const json = await response.json() as ChatCompletionResponse;
      const contentRaw = json.choices?.[0]?.message?.content;
      // #region agent log
      this.debugLog(runId, 'H1,H2,H3', 'src/extractor/deepseek-ocr-extractor.ts:314', 'deepseek raw response shape', {
        status: response.status,
        choicesLength: json.choices?.length ?? 0,
        contentShape: this.getDebugShape(contentRaw),
        model
      });
      // #endregion
      const content = (contentRaw as string)?.trim();
      if (!content) {
        throw new Error('[extractor] DeepSeek-OCR 返回内容为空');
      }
      // #region agent log
      this.debugLog(runId, 'H2,H3', 'src/extractor/deepseek-ocr-extractor.ts:323', 'deepseek content string extracted', {
        contentLength: content.length,
        startsWithQuote: content.startsWith('"'),
        startsWithBracket: content.startsWith('['),
        startsWithBrace: content.startsWith('{'),
        preview: content.slice(0, 300)
      });
      // #endregion
      return content;
    } catch (error) {
      if ((error as Error).name === 'AbortError') {
        throw new Error(`[extractor] DeepSeek-OCR 请求超时 (${this.settings.deepseekOcrTimeoutMs}ms)`);
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  private parseJsonContent(rawContent: string, runId: string): unknown {
    const trimmed = rawContent.trim();
    const unwrapped = trimmed
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    // #region agent log
    this.debugLog(runId, 'H2,H3', 'src/extractor/deepseek-ocr-extractor.ts:340', 'parse input prepared', {
      trimmedPreview: trimmed.slice(0, 200),
      unwrappedPreview: unwrapped.slice(0, 200),
      changedByFenceRemoval: trimmed !== unwrapped
    });
    // #endregion
    const unwrapTrail: string[] = [];
    const parsed = this.unwrapParsedPayload(JSON.parse(unwrapped), unwrapTrail);
    // #region agent log
    this.debugLog(runId, 'H1,H2,H3', 'src/extractor/deepseek-ocr-extractor.ts:347', 'parse output shape', {
      parsedShape: this.getDebugShape(parsed),
      unwrapTrail
    });
    // #endregion
    return parsed;
  }

  private unwrapParsedPayload(input: unknown, unwrapTrail: string[]): unknown {
    let current = input;

    for (let depth = 0; depth < 3; depth += 1) {
      if (typeof current === 'string') {
        const trimmed = current.trim();
        if (!trimmed || !/^[\[{"]/.test(trimmed)) {
          break;
        }

        try {
          current = JSON.parse(trimmed);
          unwrapTrail.push('stringified_json');
          continue;
        } catch {
          break;
        }
      }

      if (Array.isArray(current) && current.length === 1) {
        current = current[0];
        unwrapTrail.push('single_item_array');
        continue;
      }

      break;
    }

    return current;
  }

  private sanitizeParsedPayload(input: unknown): unknown {
    return input;
  }

  private describeValueShape(value: unknown): string {
    if (Array.isArray(value)) {
      return `array(length=${value.length})`;
    }

    if (value === null) {
      return 'null';
    }

    if (isPlainObject(value)) {
      const keys = Object.keys(value).slice(0, 5);
      return `object(keys=${keys.join(',') || 'none'})`;
    }

    return typeof value;
  }

  private toEvidence(extraction: DeepSeekStructuredExtraction, fileMeta: FileMetadata): Evidence {
    const extractionConfidence = this.estimateExtractionConfidence(extraction);
    const titleCandidates = [extraction.title]
      .map((value, index) => this.toTitleCandidate(value, extractionConfidence, index))
      .filter((candidate): candidate is TitleCandidate => !!candidate);

    const authorCandidates = [extraction.first_author]
      .map((value, index) => this.toAuthorCandidate(value, extractionConfidence, index))
      .filter((candidate): candidate is AuthorCandidate => !!candidate);

    const yearCandidates: YearCandidate[] = [];
    const containerCandidates: ContainerCandidate[] = [];
    const searchQueries = this.normalizeSearchQueries(titleCandidates, authorCandidates);

    return {
      identifiers: {},
      titleCandidates,
      authorCandidates,
      yearCandidates,
      containerCandidates,
      fileMeta,
      languageHint: extraction.language_hint,
      overallConfidence: extractionConfidence,
      needsHumanReview: extraction.language_hint === 'unknown' || authorCandidates.length === 0,
      extractionStrategy: 'deepseek_ocr',
      searchQueries
    };
  }

  private normalizeSearchQueries(
    titleCandidates: TitleCandidate[],
    authorCandidates: AuthorCandidate[]
  ): EvidenceSearchQueries {
    const strictTitle = titleCandidates[0]?.value;
    const relaxedTitle = strictTitle?.replace(/[：:，,。!?！？（）()【】[\]<>《》]/g, ' ').replace(/\s+/g, ' ').trim();
    const topAuthor = authorCandidates[0]?.family;

    return {
      strictTitle,
      relaxedTitle,
      titleAuthor: [strictTitle, topAuthor].filter(Boolean).join(' '),
      titleYear: strictTitle,
      identifierQueries: []
    };
  }

  private estimateExtractionConfidence(extraction: DeepSeekStructuredExtraction): number {
    const hasAuthor = extraction.first_author.trim().length > 0;
    const languagePenalty = extraction.language_hint === 'unknown' ? 0.08 : 0;
    return Math.max(0.72, (hasAuthor ? 0.9 : 0.78) - languagePenalty);
  }

  private toTitleCandidate(value: string, confidence: number, index: number): TitleCandidate | null {
    const normalized = StringUtils.cleanText(value || '');
    if (!normalized) return null;
    return {
      value: normalized,
      source: 'deepseek_ocr',
      confidence: Math.max(0.4, confidence - (index * 0.05))
    };
  }

  private toAuthorCandidate(value: string, confidence: number, index: number): AuthorCandidate | null {
    const normalized = StringUtils.cleanText(value || '');
    if (!normalized) return null;

    const parts = normalized.split(/\s+/).filter(Boolean);
    const hasChinese = /[\u4e00-\u9fff]/.test(normalized);
    const family = hasChinese || parts.length === 1 ? normalized : parts[parts.length - 1];
    const given = hasChinese || parts.length <= 1 ? undefined : parts.slice(0, -1).join(' ');

    return {
      family,
      given,
      source: 'deepseek_ocr',
      confidence: Math.max(0.35, confidence - (index * 0.04))
    };
  }

  private toYearCandidate(value: number, confidence: number, index: number): YearCandidate | null {
    if (!Number.isInteger(value)) return null;
    return {
      value,
      source: 'deepseek_ocr',
      confidence: Math.max(0.3, confidence - (index * 0.03))
    };
  }

  private toContainerCandidate(value: string, confidence: number, index: number): ContainerCandidate | null {
    const normalized = StringUtils.cleanText(value || '');
    if (!normalized) return null;
    return {
      value: normalized,
      source: 'deepseek_ocr',
      confidence: Math.max(0.3, confidence - (index * 0.04))
    };
  }

  private async readFileAsArrayBuffer(file: File): Promise<ArrayBuffer> {
    const typedFile = file as File & { arrayBuffer?: () => Promise<ArrayBuffer> };
    if (typeof typedFile.arrayBuffer === 'function') {
      return typedFile.arrayBuffer();
    }

    return new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error || new Error('FileReader 读取失败'));
      reader.readAsArrayBuffer(file);
    });
  }

  private arrayBufferToBase64(buffer: ArrayBuffer): string {
    if (typeof Buffer !== 'undefined') {
      return Buffer.from(buffer).toString('base64');
    }

    let binary = '';
    const bytes = new Uint8Array(buffer);
    for (let index = 0; index < bytes.length; index += 1) {
      binary += String.fromCharCode(bytes[index]);
    }
    return btoa(binary);
  }
}
