import { Plugin, TFile } from 'obsidian';
import {
  Candidate,
  CSLJSON,
  Evidence,
  MatchResult,
  PluginPersistedData,
  PluginSettings,
  DEFAULT_SETTINGS,
  PersistedProcessedFileRecord,
  PersistedProcessingQueue,
  ReferenceConflictResolution
} from './types';
import { PdfMetadataSettingsTab } from './settings';
import { CoreProcessor } from './core/processor';
import { CNKIFetcher } from './fetcher/cnki-fetcher';
import { CrossrefFetcher } from './fetcher/crossref-fetcher';
import { OpenAlexFetcher } from './fetcher/openalex-fetcher';
import { ArxivFetcher } from './fetcher/arxiv-fetcher';
import { DeepSeekOcrExtractor } from './extractor/deepseek-ocr-extractor';
import { CandidateMatcher } from './matcher/candidate-matcher';
import { ChinesePipeline } from './pipeline/chinese-pipeline';
import { EnglishPipeline } from './pipeline/english-pipeline';
import { NoteCreator } from './store/note-creator';
import { CandidateSelectionModal } from './ui/candidate-modal';
import { ReferenceConflictModal } from './ui/reference-conflict-modal';
import { TaskStatusModal } from './ui/task-panel';
import { LitInfoRenderer } from './ui/litinfo-renderer';
import { FileUtils, NotificationUtils, StringUtils } from './utils/file-utils';
import { TemplateUtils } from './utils/template-utils';
import { CacheUtils } from './utils/string-utils';
import { VaultUtils } from './utils/vault-utils';
import { setUiLanguage, t } from './i18n';

/**
 * PDF 元数据提取插件主类
 */
export default class PdfMetadataPlugin extends Plugin {
  settings: PluginSettings = DEFAULT_SETTINGS;
  private queueState: PersistedProcessingQueue | undefined = undefined;
  private processedFilesState: PersistedProcessedFileRecord[] | undefined = undefined;
  coreProcessor: CoreProcessor | null = null;
  cnkiFetcher: CNKIFetcher | null = null;
  crossrefFetcher: CrossrefFetcher | null = null;
  openAlexFetcher: OpenAlexFetcher | null = null;
  arxivFetcher: ArxivFetcher | null = null;
  deepSeekOcrExtractor: DeepSeekOcrExtractor | null = null;
  chinesePipeline: ChinesePipeline | null = null;
  englishPipeline: EnglishPipeline | null = null;
  candidateMatcher: CandidateMatcher | null = null;
  noteCreator: NoteCreator | null = null;
  private vaultId = '';

  async onload() {
    console.log('加载 PDF 元数据提取插件');

    // 加载设置
    await this.loadSettings();
    setUiLanguage(this.settings.uiLanguage);

    // 初始化核心组件
    await this.initializeComponents();

    // 添加设置选项卡
    this.addSettingTab(new PdfMetadataSettingsTab(this.app, this));

    (this.app.workspace as any).onLayoutReady(() => {
      this.addRibbonIcon('book-open', t('ribbon_extract_current_pdf'), async () => {
        const activeFile = this.app.workspace.getActiveFile();
        if (!activeFile) {
          NotificationUtils.showWarning(t('warning_no_active_file'));
          return;
        }
        await this.processFile(activeFile.path);
      });
    });

    // 添加命令
    this.addCommands();

    this.registerEvent((this.app.workspace as any).on('file-menu', (menu: any, file: TFile) => {
      if (!(file instanceof TFile) || file.extension.toLowerCase() !== 'pdf') {
        return;
      }

      menu.addItem((item: any) => {
        item
          .setTitle(t('menu_extract_metadata'))
          .setIcon('book-open')
          .onClick(async () => {
            await this.processFile(file.path);
          });
      });
    }));

    // 初始化渲染器上下文
    LitInfoRenderer.initialize(this.app);

    // 注册代码块处理器
    this.registerMarkdownCodeBlockProcessor('litinfo', LitInfoRenderer.codeBlockProcessor);

    // 根据活动笔记动态挂载 reference 视图样式
    this.registerEvent((this.app.workspace as any).on('file-open', (file: TFile | null) => {
      this.updateReferenceNoteViewClass(file);
    }));
    this.updateReferenceNoteViewClass(this.app.workspace.getActiveFile());

    // 初始化核心处理器
    if (this.coreProcessor) {
      await this.coreProcessor.initialize();
    }

    console.log('PDF 元数据提取插件加载完成');
  }

  onunload() {
    console.log('卸载 PDF 元数据提取插件');
    
    if (this.coreProcessor) {
      this.coreProcessor.destroy();
    }
    document.body.removeClass('pdf-metadata-reference-note');
  }

  /**
   * 初始化所有组件
   */
  private async initializeComponents(): Promise<void> {
    try {
      this.vaultId = VaultUtils.getVaultId(this.app);
      CacheUtils.configure({
        namespace: this.vaultId
      });

      // 初始化核心处理器
      this.coreProcessor = new CoreProcessor(
        this.app,
        this.settings,
        async (filePath: string) => {
          await this.processFile(filePath);
        },
        (state: PersistedProcessingQueue) => {
          this.queueState = state;
          void this.persistPluginData();
        },
        this.queueState,
        this.processedFilesState
      );
      
      this.cnkiFetcher = this.createCnkiFetcher();
      this.crossrefFetcher = new CrossrefFetcher();
      this.openAlexFetcher = new OpenAlexFetcher();
      this.arxivFetcher = new ArxivFetcher();
      this.deepSeekOcrExtractor = new DeepSeekOcrExtractor(
        this.app,
        this.settings,
        this.manifest.id,
        this.vaultId
      );
      this.chinesePipeline = new ChinesePipeline(this.cnkiFetcher);
      this.englishPipeline = new EnglishPipeline([
        this.crossrefFetcher,
        this.openAlexFetcher,
        this.arxivFetcher
      ]);
      this.candidateMatcher = new CandidateMatcher({
        autoAcceptThreshold: this.settings.autoAcceptThreshold,
        candidatePanelThreshold: this.settings.candidatePanelThreshold
      });

      // 初始化笔记创建器
      this.noteCreator = new NoteCreator(this.app, this.settings);
      
    } catch (error) {
      console.error('组件初始化失败:', error);
      NotificationUtils.showError(t('error_plugin_init_failed'));
    }
  }

  /**
   * 添加命令
   */
  private addCommands(): void {
    // 处理当前文件
    this.addCommand({
      id: 'pdf-metadata-extractor:extract',
      name: t('command_extract_current_pdf'),
      callback: async () => {
        const activeFile = this.app.workspace.getActiveFile();
        if (activeFile) {
          await this.processFile(activeFile.path);
        } else {
          NotificationUtils.showWarning(t('warning_no_active_file'));
        }
      }
    });

    // 处理指定文件夹
    this.addCommand({
      id: 'process-folder',
      name: t('command_process_folder'),
      callback: async () => {
        const folderPath = await this.promptForFolderPath();
        if (folderPath) {
          await this.processFolder(folderPath);
        }
      }
    });

    // 重试失败队列
    this.addCommand({
      id: 'retry-failed-tasks',
      name: t('command_retry_failed_tasks'),
      callback: async () => {
        if (this.coreProcessor) {
          await this.coreProcessor.retryFailedTasks();
          NotificationUtils.showSuccess(t('success_retry_failed_started'));
        }
      }
    });

    // 清空队列
    this.addCommand({
      id: 'clear-queue',
      name: t('command_clear_queue'),
      callback: () => {
        if (this.coreProcessor) {
          this.coreProcessor.clearQueue();
        }
      }
    });

    // 打开任务状态面板
    this.addCommand({
      id: 'open-task-panel',
      name: t('command_open_task_panel'),
      callback: () => {
        if (this.coreProcessor) {
          const queueManager = this.coreProcessor.getQueueManager();
          new TaskStatusModal(this.app, () => queueManager.getQueueSnapshot()).open();
        }
      }
    });
  }

  /**
   * 处理单个文件
   */
  private async processFile(filePath: string): Promise<void> {
    try {
      if (!this.coreProcessor || !this.noteCreator || !this.deepSeekOcrExtractor || !this.candidateMatcher) {
        throw new Error('插件组件未初始化');
      }

      // 获取文件
      const file = this.app.vault.getAbstractFileByPath(filePath);
      if (!file || !(file instanceof TFile)) {
        throw new Error('文件不存在或无效');
      }
      if (!FileUtils.isSupportedFile(file.name)) {
        NotificationUtils.showWarning(t('warning_only_pdf_supported', { name: file.name }));
        return;
      }

      const fileContent = await this.app.vault.readBinary(file);
      const runtimeFile = new File([fileContent], file.name, {
        type: 'application/pdf',
        lastModified: file.stat?.mtime || Date.now()
      });
      const evidence = await this.deepSeekOcrExtractor.extractEvidence(runtimeFile, filePath);
      const candidates = await this.fetchCandidatesByLanguage(evidence);
      const match = this.candidateMatcher.match(evidence, candidates);
      await this.handleMatchResult(file.name, evidence, match, [filePath]);

    } catch (error) {
      console.error('处理文件失败:', error);
      NotificationUtils.showError(t('error_processing_failed', { message: (error as Error).message }));
    }
  }

  private async fetchCandidatesByLanguage(evidence: Evidence): Promise<Candidate[]> {
    if (evidence.languageHint === 'zh') {
      if (!this.chinesePipeline) {
        throw new Error('中文检索链路未初始化');
      }
      return this.chinesePipeline.search(evidence);
    }

    if (evidence.languageHint === 'en') {
      if (!this.englishPipeline) {
        throw new Error('英文检索链路未初始化');
      }
      return this.englishPipeline.search(evidence);
    }

    if (evidence.languageHint === 'mixed') {
      if (!this.chinesePipeline) {
        throw new Error('中文检索链路未初始化');
      }
      if (!this.englishPipeline) {
        throw new Error('英文检索链路未初始化');
      }

      const chineseCandidates = await this.chinesePipeline.search({
        ...evidence,
        languageHint: 'zh'
      });
      if (chineseCandidates.length > 0) {
        return chineseCandidates;
      }

      return this.englishPipeline.search({
        ...evidence,
        languageHint: 'en'
      });
    }

    throw new Error(`OCR 无法给出可执行的语言判定: ${evidence.languageHint || 'unknown'}`);
  }

  private async handleMatchResult(
    fileName: string,
    evidence: Evidence,
    match: MatchResult,
    pdfPaths: string[]
  ): Promise<void> {
    if (match.sortedCandidates.length === 0) {
      NotificationUtils.showWarning(t('warning_no_match_found', { name: fileName }));
      return;
    }

    if (match.autoPick && !evidence.needsHumanReview) {
      await this.createOrUpdateNote(match.autoPick, evidence, pdfPaths);
      NotificationUtils.showSuccess(t('success_auto_processed', { name: fileName }));
      return;
    }

    NotificationUtils.showInfo(t('warning_candidate_review_required'));
    this.showCandidateSelection(match.sortedCandidates.slice(0, 5), evidence, pdfPaths);
  }

  /**
   * 处理文件夹
   */
  private async processFolder(folderPath: string): Promise<void> {
    try {
      if (this.coreProcessor) {
        await this.coreProcessor.processDirectory(folderPath);
        NotificationUtils.showSuccess(t('success_folder_processing_started', { path: folderPath }));
      }
    } catch (error) {
      console.error('处理文件夹失败:', error);
      NotificationUtils.showError(t('error_process_folder_failed', { message: error.message }));
    }
  }

  /**
   * 创建或更新笔记
   */
  private async createOrUpdateNote(candidate: Candidate, evidence: Evidence, pdfPaths: string[]): Promise<void> {
    try {
      if (!this.noteCreator) return;

      const existingPath = await this.noteCreator.findExistingReference(candidate.cslJson);
      if (existingPath) {
        const existingPdfPaths = await this.noteCreator.getManagedPdfPaths(existingPath);
        const resolution = await this.resolveReferenceConflict(existingPath, candidate, pdfPaths);

        if (resolution === 'cancel') {
          NotificationUtils.showInfo(t('info_reference_conflict_cancelled'));
          return;
        }

        if (resolution === 'create_separate') {
          const baseBundleDir = this.noteCreator.generateReferenceFolderPath(candidate.cslJson, evidence);
          const uniqueBundleDir = await this.noteCreator.ensureUniqueReferenceFolderPath(baseBundleDir);
          const finalPdfPaths = await this.organizePdfFiles(candidate.cslJson, pdfPaths, uniqueBundleDir);
          const notePath = await this.noteCreator.createLiteratureNote(
            candidate.cslJson,
            evidence,
            candidate,
            finalPdfPaths,
            { referenceFolderPath: uniqueBundleDir }
          );
          NotificationUtils.showSuccess(t('success_reference_created', { path: notePath }));
          return;
        }

        const mergedPdfPaths = resolution === 'merge_keep_new_pdf'
          ? await this.mergeIncomingPdfIntoReference(candidate.cslJson, pdfPaths, existingPath, existingPdfPaths)
          : await this.keepExistingPdfOnly(pdfPaths, existingPdfPaths);

        await this.noteCreator.updateLiteratureNote(
          existingPath,
          candidate.cslJson,
          evidence,
          candidate,
          mergedPdfPaths
        );
        NotificationUtils.showSuccess(t('success_reference_updated', { path: existingPath }));
        return;
      }

      const targetBundleDir = this.noteCreator.generateReferenceFolderPath(candidate.cslJson, evidence);
      const finalPdfPaths = await this.organizePdfFiles(candidate.cslJson, pdfPaths, targetBundleDir);
      const notePath = await this.noteCreator.createLiteratureNote(
        candidate.cslJson,
        evidence,
        candidate,
        finalPdfPaths
      );
      NotificationUtils.showSuccess(t('success_reference_created', { path: notePath }));
    } catch (error) {
      console.error('创建/更新笔记失败:', error);
      throw error;
    }
  }

  private async mergeIncomingPdfIntoReference(
    cslJson: CSLJSON,
    incomingPdfPaths: string[],
    existingPath: string,
    existingPdfPaths: string[]
  ): Promise<string[]> {
    const targetBundleDir = this.normalizeDirPath(this.getParentPath(existingPath));
    const organizedIncomingPdfPaths = await this.organizePdfFiles(cslJson, incomingPdfPaths, targetBundleDir);
    return Array.from(new Set([...existingPdfPaths, ...organizedIncomingPdfPaths]));
  }

  private async keepExistingPdfOnly(
    incomingPdfPaths: string[],
    existingPdfPaths: string[]
  ): Promise<string[]> {
    await this.removePdfFiles(incomingPdfPaths, existingPdfPaths);
    return [...existingPdfPaths];
  }

  private async removePdfFiles(pdfPaths: string[], protectedPaths: string[] = []): Promise<void> {
    const protectedPathSet = new Set(protectedPaths);

    for (const path of pdfPaths) {
      if (!path || protectedPathSet.has(path)) {
        continue;
      }

      const file = this.app.vault.getAbstractFileByPath(path);
      if (file instanceof TFile) {
        await this.app.vault.delete(file);
      }
    }
  }

  private async organizePdfFiles(
    cslJson: CSLJSON,
    pdfPaths: string[],
    targetDirOverride?: string
  ): Promise<string[]> {
    if (!Array.isArray(pdfPaths) || pdfPaths.length === 0) {
      return [];
    }

    const organizedPaths: string[] = [];
    for (const rawPath of pdfPaths) {
      let path = rawPath;
      try {
        const abstractFile = this.app.vault.getAbstractFileByPath(path);
        if (!(abstractFile instanceof TFile)) {
          organizedPaths.push(path);
          continue;
        }

        let workingFile = abstractFile;
        const shouldMove = this.settings.movePdf;
        const shouldRename = this.settings.renamePdf;

        let targetDir = this.getParentPath(workingFile.path);
        if (shouldMove) {
          targetDir = this.normalizeDirPath(targetDirOverride || this.settings.attachmentsDir);
          await this.ensureDirectoryExists(targetDir);
        } else {
          targetDir = this.normalizeDirPath(targetDir || '');
        }

        let targetName = workingFile.name;
        if (shouldRename) {
          targetName = this.buildManagedPdfFilename(cslJson, workingFile.name);
        }

        const targetPath = `${targetDir}${targetName}`;
        if (targetPath !== workingFile.path) {
          const uniqueTargetPath = await this.ensureUniqueFilePath(targetPath, workingFile.path);
          await this.app.vault.rename(workingFile, uniqueTargetPath);
          const moved = this.app.vault.getAbstractFileByPath(uniqueTargetPath);
          if (moved instanceof TFile) {
            workingFile = moved;
          } else {
            path = uniqueTargetPath;
            organizedPaths.push(path);
            continue;
          }
          path = workingFile.path;
          console.log(`[Main] PDF 已整理: ${rawPath} -> ${path}`);
        }

        organizedPaths.push(path);
      } catch (error) {
        console.warn(`[Main] PDF 整理失败，保留原路径: ${rawPath}`, error);
        organizedPaths.push(rawPath);
      }
    }

    return Array.from(new Set(organizedPaths));
  }

  private buildManagedPdfFilename(cslJson: CSLJSON, originalName: string): string {
    const originalBase = originalName.replace(/\.pdf$/i, '').trim() || 'unnamed';
    const context = TemplateUtils.buildContext(cslJson);
    const citekeyTemplate = (this.settings.citekeyTemplate || '').trim();
    const citekeyRaw = citekeyTemplate
      ? TemplateUtils.render(citekeyTemplate, context)
      : String(context.citekey || '');
    const citekey = citekeyRaw.replace(/[^\u4e00-\u9fffA-Za-z0-9_-]/g, '').trim();

    const title = (cslJson.title || originalBase).trim();
    const composed = citekey ? `${citekey} ${title}` : title;
    const maxBaseLength = Math.max(20, this.settings.maxFilenameLength - 4);
    const safeBase = StringUtils.cleanText(composed).replace(/[\/\\:*?"<>|\x00-\x1f]/g, '');
    const truncated = safeBase.length > maxBaseLength ? safeBase.slice(0, maxBaseLength) : safeBase;

    return `${truncated || originalBase}.pdf`;
  }

  private async ensureUniqueFilePath(targetPath: string, sourcePath?: string): Promise<string> {
    if (targetPath === sourcePath) return targetPath;

    const exists = this.app.vault.getAbstractFileByPath(targetPath);
    if (!exists || targetPath === sourcePath) return targetPath;

    const dir = this.getParentPath(targetPath);
    const fileName = targetPath.split('/').pop() || 'file.pdf';
    const extIndex = fileName.lastIndexOf('.');
    const base = extIndex > 0 ? fileName.slice(0, extIndex) : fileName;
    const ext = extIndex > 0 ? fileName.slice(extIndex) : '';

    for (let i = 1; i <= 99; i++) {
      const candidateName = `${base} (${i})${ext}`;
      const candidatePath = `${this.normalizeDirPath(dir)}${candidateName}`;
      if (!this.app.vault.getAbstractFileByPath(candidatePath) || candidatePath === sourcePath) {
        return candidatePath;
      }
    }

    return targetPath;
  }

  private normalizeDirPath(dir: string): string {
    const normalized = (dir || '').replace(/^\/+/, '').trim();
    if (!normalized) return '';
    return normalized.endsWith('/') ? normalized : `${normalized}/`;
  }

  private getParentPath(path: string): string {
    const index = path.lastIndexOf('/');
    if (index < 0) return '';
    return path.slice(0, index);
  }

  private async ensureDirectoryExists(dirPathWithSlash: string): Promise<void> {
    const normalized = this.normalizeDirPath(dirPathWithSlash).replace(/\/$/, '');
    if (!normalized) return;

    const segments = normalized.split('/').filter(Boolean);
    let current = '';
    for (const segment of segments) {
      current = current ? `${current}/${segment}` : segment;
      const exists = await this.app.vault.adapter.exists(current);
      if (!exists) {
        await this.app.vault.createFolder(current);
      }
    }
  }

  /**
   * 显示候选选择面板
   */
  private showCandidateSelection(candidates: Candidate[], evidence: Evidence, pdfPaths: string[]): void {
    const modal = new CandidateSelectionModal(this.app, candidates, this.settings.uiLanguage);
    
    modal.onSelect(async (candidate) => {
      try {
        await this.createOrUpdateNote(candidate, evidence, pdfPaths);
      } catch (error) {
        NotificationUtils.showError(t('error_candidate_selection_failed', { message: (error as Error).message }));
      }
    });
    
    modal.onManualEdit((data) => {
      // 手动编辑逻辑
      NotificationUtils.showInfo(t('warning_manual_edit_todo'));
    });
    
    modal.open();
  }

  private async resolveReferenceConflict(
    existingPath: string,
    candidate: Candidate,
    pdfPaths: string[]
  ): Promise<ReferenceConflictResolution> {
    return new Promise((resolve) => {
      const modal = new ReferenceConflictModal(
        this.app,
        existingPath,
        candidate,
        pdfPaths,
        this.settings.uiLanguage
      );
      modal.onResolve((decision) => resolve(decision));
      modal.open();
    });
  }

  private async confirmWithDialog(message: string, defaultValue: boolean): Promise<boolean> {
    const dialogFn = typeof globalThis.confirm === 'function'
      ? globalThis.confirm.bind(globalThis)
      : null;

    if (dialogFn) {
      return dialogFn(message);
    }

    return defaultValue;
  }

  /**
   * 提示用户输入文件夹路径
   */
  private async promptForFolderPath(): Promise<string | null> {
    // 简化的实现，实际应该使用更好的 UI
    const folderPath = prompt(t('prompt_folder_path'));
    return folderPath || null;
  }

  private updateReferenceNoteViewClass(file: TFile | null): void {
    const fileName = file?.name || '';
    const isReferenceNote = fileName.startsWith('[reference]');
    document.body.toggleClass('pdf-metadata-reference-note', isReferenceNote);
  }

  /**
   * 加载设置
   */
  async loadSettings() {
    const data = await this.loadData() as PluginPersistedData | Partial<PluginSettings> | null;
    if (!data) {
      this.settings = { ...DEFAULT_SETTINGS };
      this.queueState = undefined;
      this.processedFilesState = undefined;
      setUiLanguage(this.settings.uiLanguage);
      return;
    }

    const maybePersistedData = data as PluginPersistedData;
    if (maybePersistedData.settings || maybePersistedData.queueState || maybePersistedData.processedFiles) {
      const rawSettings = maybePersistedData.settings || {};
      this.settings = Object.assign({}, DEFAULT_SETTINGS, rawSettings);
      this.migrateWatchDirsToWholeVaultIfNeeded();
      this.migrateCNKICredentials(rawSettings);
      this.queueState = maybePersistedData.queueState;
      this.processedFilesState = maybePersistedData.processedFiles
        || this.migrateProcessedFilesFromLegacyQueue(maybePersistedData.queueState);
      setUiLanguage(this.settings.uiLanguage);
      return;
    }

    // 兼容旧版本：loadData 直接保存 settings
    const rawLegacySettings = data as Partial<PluginSettings>;
    this.settings = Object.assign({}, DEFAULT_SETTINGS, rawLegacySettings);
    this.migrateWatchDirsToWholeVaultIfNeeded();
    this.migrateCNKICredentials(rawLegacySettings);
    this.queueState = undefined;
    this.processedFilesState = undefined;
    setUiLanguage(this.settings.uiLanguage);
  }

  /**
   * 迁移旧默认值：仅当仍是历史默认 attachments/ 时，切换为监听整个 Vault。
   */
  private migrateWatchDirsToWholeVaultIfNeeded(): void {
    const dirs = this.settings.ingestWatchDirs || [];
    if (dirs.length === 1 && dirs[0]?.trim() === 'attachments/') {
      this.settings.ingestWatchDirs = [];
      console.log('已将监听目录从 attachments/ 迁移为整个 Vault');
    }
  }

  /**
   * 迁移并统一 CNKI 凭据字段：
   * - 优先读取新结构 cnkiCredentials
   * - 兼容平铺字段 cnkiCookie/cnkiUserAgent
   * - 回写两种结构，避免不同版本读取差异导致凭据丢失
   */
  private migrateCNKICredentials(rawSettings: Partial<PluginSettings> & Record<string, unknown>): void {
    const cookie = this.pickFirstString([
      this.settings.cnkiCredentials?.cookie,
      this.settings.cnkiCookie,
      rawSettings?.cnkiCredentials?.cookie,
      rawSettings?.cnkiCookie,
      rawSettings?.cnki_cookie
    ]);
    const userAgent = this.pickFirstString([
      this.settings.cnkiCredentials?.userAgent,
      this.settings.cnkiUserAgent,
      rawSettings?.cnkiCredentials?.userAgent,
      rawSettings?.cnkiUserAgent,
      rawSettings?.cnki_user_agent,
      rawSettings?.cnkiUseragent
    ]);

    this.settings.cnkiCookie = cookie;
    this.settings.cnkiUserAgent = userAgent;
    if (cookie || userAgent) {
      this.settings.cnkiCredentials = {
        cookie,
        userAgent
      };
    } else {
      delete this.settings.cnkiCredentials;
    }
  }

  private pickFirstString(values: Array<unknown>): string {
    for (const value of values) {
      if (typeof value === 'string') {
        const trimmed = value.trim();
        if (trimmed) return trimmed;
      }
    }
    return '';
  }

  private migrateProcessedFilesFromLegacyQueue(
    queueState?: PersistedProcessingQueue
  ): PersistedProcessedFileRecord[] | undefined {
    const completed = queueState?.completed || [];
    if (completed.length === 0) {
      return undefined;
    }

    return completed
      .filter((task) => !!task.pdfHash)
      .map((task) => ({
        pdfPath: task.pdfPath,
        pdfHash: task.pdfHash,
        fileSize: task.fileSize,
        fileMtime: task.fileMtime,
        processedAt: task.processedAt || task.addedAt
      }));
  }

  /**
   * 保存设置
   */
  async saveSettings() {
    this.migrateCNKICredentials(this.settings as Partial<PluginSettings> & Record<string, unknown>);
    setUiLanguage(this.settings.uiLanguage);
    await this.persistPluginData();
    
    // 更新各组件的配置
    if (this.coreProcessor) {
      this.coreProcessor.updateSettings(this.settings);
    }
    
    this.cnkiFetcher = this.createCnkiFetcher();
    this.crossrefFetcher = new CrossrefFetcher();
    this.openAlexFetcher = new OpenAlexFetcher();
    this.arxivFetcher = new ArxivFetcher();
    this.deepSeekOcrExtractor = new DeepSeekOcrExtractor(
      this.app,
      this.settings,
      this.manifest.id,
      this.vaultId
    );
    this.chinesePipeline = new ChinesePipeline(this.cnkiFetcher);
    this.englishPipeline = new EnglishPipeline([
      this.crossrefFetcher,
      this.openAlexFetcher,
      this.arxivFetcher
    ]);
    this.candidateMatcher = new CandidateMatcher({
      autoAcceptThreshold: this.settings.autoAcceptThreshold,
      candidatePanelThreshold: this.settings.candidatePanelThreshold
    });
    
    if (this.noteCreator) {
      // 重新创建笔记创建器以应用新设置
      this.noteCreator = new NoteCreator(this.app, this.settings);
    }
  }

  private createCnkiFetcher(): CNKIFetcher {
    const cookie = this.settings.cnkiCredentials?.cookie || this.settings.cnkiCookie || '';
    const userAgent = this.settings.cnkiCredentials?.userAgent || this.settings.cnkiUserAgent || '';
    const credentials = cookie || userAgent
      ? { cookie, userAgent }
      : undefined;
    return new CNKIFetcher(credentials, true);
  }

  private async persistPluginData(): Promise<void> {
    if (this.coreProcessor) {
      this.queueState = this.coreProcessor.getQueuePersistedState();
      this.processedFilesState = this.coreProcessor.getProcessedFilePersistedState();
    }

    const payload: PluginPersistedData = {
      settings: this.settings,
      queueState: this.queueState,
      processedFiles: this.processedFilesState
    };
    await this.saveData(payload);
  }

  getQueueState(): PersistedProcessingQueue | undefined {
    return this.coreProcessor?.getQueuePersistedState() || this.queueState;
  }
}
