// CSL-JSON 标准类型定义
export interface CSLJSON {
  id: string;
  type: string;
  title?: string;
  author?: CSLName[];
  editor?: CSLName[];
  translator?: CSLName[];
  issued?: CSLDate;
  "container-title"?: string;
  volume?: string | number;
  issue?: string | number;
  page?: string;
  DOI?: string;
  URL?: string;
  ISBN?: string;
  ISSN?: string;
  PMID?: string;
  PMCID?: string;
  arXiv?: string;
  abstract?: string;
  keyword?: string | string[];
  language?: string;
  publisher?: string;
  "publisher-place"?: string;
  edition?: string | number;
  genre?: string;
}

export interface CSLName {
  family?: string;
  given?: string;
  literal?: string;
  "dropping-particle"?: string;
  "non-dropping-particle"?: string;
  suffix?: string;
}

export interface CSLDate {
  "date-parts"?: number[][];
  raw?: string;
  literal?: string;
  season?: number;
  circa?: boolean;
}

// 证据相关类型
export type LanguageHint = 'zh' | 'en' | 'mixed' | 'unknown';

export interface EvidenceIdentifiers {
  doi?: string;
  isbn?: string;
  pmid?: string;
  arxiv?: string;
  url?: string;
}

export interface EvidenceSearchQueries {
  strictTitle?: string;
  relaxedTitle?: string;
  titleAuthor?: string;
  titleYear?: string;
  identifierQueries: Identifier[];
}

export interface Evidence {
  identifiers: EvidenceIdentifiers;
  titleCandidates: TitleCandidate[];
  authorCandidates: AuthorCandidate[];
  yearCandidates: YearCandidate[];
  containerCandidates: ContainerCandidate[];
  fileMeta: FileMetadata;
  languageHint?: LanguageHint;
  overallConfidence?: number;
  needsHumanReview?: boolean;
  extractionStrategy?: string;
  searchQueries?: EvidenceSearchQueries;
}

export interface TitleCandidate {
  value: string;
  source: string;
  confidence: number;
}

export interface AuthorCandidate {
  family: string;
  given?: string;
  source: string;
  confidence: number;
}

export interface YearCandidate {
  value: number;
  source: string;
  confidence: number;
}

export interface ContainerCandidate {
  value: string;
  source: string;
  confidence: number;
}

export interface FileMetadata {
  hash: string;
  path: string;
  fileName: string;
  size: number;
  modified: Date;
  originalFileName: string;
}

// 候选结果类型
export interface Candidate {
  source: string;
  rawData: any;
  cslJson: CSLJSON;
  confidence: number;
  provenance: ProvenanceInfo;
  scoreDetails: ScoreDetails;
}

export interface ProvenanceInfo {
  provider: string;
  recordId: string;
  retrievedAt: string;
  apiUrl?: string;
  query_strategy?: string;
  extraction_strategy?: string;
}

export interface ScoreDetails {
  titleSimilarity: number;
  authorOverlap: number;
  yearConsistency: number;
  containerSimilarity: number;
  identifierMatch: number;
  overallScore: number;
}

// 任务队列类型
export interface ProcessingTask {
  id: string;
  pdfPath: string;
  pdfHash: string;
  fileSize?: number;
  fileMtime?: number;
  addedAt: Date;
  status: TaskStatus;
  retryCount: number;
  evidence?: Evidence;
  candidates?: Candidate[];
  selectedCandidate?: Candidate;
  error?: string;
  processedAt?: Date;
}

export type TaskStatus = 'pending' | 'processing' | 'completed' | 'failed';

export interface ProcessingQueue {
  pending: ProcessingTask[];
  processing: ProcessingTask[];
  completed: ProcessingTask[];
  failed: ProcessingTask[];
}

export interface PersistedProcessingTask {
  id: string;
  pdfPath: string;
  pdfHash: string;
  fileSize?: number;
  fileMtime?: number;
  addedAt: string;
  status: TaskStatus;
  retryCount: number;
  error?: string;
  processedAt?: string;
}

export interface PersistedProcessingQueue {
  pending: PersistedProcessingTask[];
  processing: PersistedProcessingTask[];
  completed: PersistedProcessingTask[];
  failed: PersistedProcessingTask[];
}

export interface PersistedProcessedFileRecord {
  pdfPath: string;
  pdfHash: string;
  fileSize?: number;
  fileMtime?: number;
  processedAt: string;
}

export type ReferenceConflictResolution =
  | 'merge_keep_new_pdf'
  | 'merge_delete_new_pdf'
  | 'create_separate'
  | 'cancel';

export interface PluginPersistedData {
  settings?: Partial<PluginSettings>;
  queueState?: PersistedProcessingQueue;
  processedFiles?: PersistedProcessedFileRecord[];
}

// 配置类型
export interface PluginSettings {
  uiLanguage: 'zh' | 'en';
  logLevel: 'silent' | 'info' | 'debug';
  referencesDir: string;
  attachmentsDir: string;
  ingestWatchDirs: string[];
  renamePdf: boolean;
  movePdf: boolean;
  maxConcurrent: number;
  rateLimit: number;
  deepseekOcrEndpoint: string;
  deepseekOcrApiKey: string;
  deepseekOcrModel: string;
  deepseekOcrTimeoutMs: number;
  structuredExtractMinConfidence: number;
  cnkiCookie: string;
  cnkiUserAgent: string;
  cnkiCredentials?: {
    cookie: string;
    userAgent: string;
  };
  noteFilenameTemplate: string;
  citekeyTemplate: string;
  maxFilenameLength: number;
  autoAcceptThreshold: number;
  candidatePanelThreshold: number;
}

// 默认设置
export const DEFAULT_SETTINGS: PluginSettings = {
  uiLanguage: 'zh',
  logLevel: 'info',
  referencesDir: 'references/',
  attachmentsDir: 'attachments/',
  ingestWatchDirs: [],
  renamePdf: true,
  movePdf: true,
  maxConcurrent: 2,
  rateLimit: 1.5,
  deepseekOcrEndpoint: 'https://api.siliconflow.cn/v1/chat/completions',
  deepseekOcrApiKey: '',
  deepseekOcrModel: 'Qwen/Qwen3-VL-32B-Instruct',
  deepseekOcrTimeoutMs: 45000,
  structuredExtractMinConfidence: 0.72,
  cnkiCookie: '',
  cnkiUserAgent: '',
  noteFilenameTemplate: '[reference]{{title}}',
  citekeyTemplate: '{{authors_family.0|lowercase}}{{year}}',
  maxFilenameLength: 180,
  autoAcceptThreshold: 0.92,
  candidatePanelThreshold: 0.75
};

// Fetcher 接口
export interface Fetcher {
  name: string;
  isEnabled(): boolean;
  resolveById(identifier: Identifier): Promise<Candidate[]>;
  searchByQuery(query: SearchQuery): Promise<Candidate[]>;
  normalize(rawData: any): CSLJSON;
}

export type Identifier = {
  type: 'doi' | 'isbn' | 'pmid' | 'arxiv';
  value: string;
};

export interface DeepSeekStructuredExtraction {
  doc_id: string;
  language_hint: LanguageHint;
  title: string;
  first_author: string;
}

export interface SearchQuery {
  title?: string;
  author?: string;
  year?: number;
  container?: string;
  languageHint?: LanguageHint;
}

// 匹配器接口
export interface Matcher {
  match(evidence: Evidence, candidates: Candidate[]): MatchResult;
}

export interface MatchResult {
  sortedCandidates: Candidate[];
  autoPick?: Candidate;
  confidence: 'high' | 'medium' | 'low';
  explanation: string;
}

// 存储接口
export interface Store {
  saveReference(cslJson: CSLJSON, evidence: Evidence, candidate: Candidate, pdfPath: string): Promise<string>;
  updateReference(notePath: string, cslJson: CSLJSON, evidence: Evidence, candidate: Candidate): Promise<void>;
  getExistingReference(identifier: string): Promise<string | null>;
}

// UI 组件接口
export interface UIModal {
  open(): void;
  close(): void;
  onSubmit(callback: (result: any) => void): void;
}

// 渲染器接口
export interface Renderer {
  render(element: HTMLElement, cslJson: CSLJSON): void;
}
