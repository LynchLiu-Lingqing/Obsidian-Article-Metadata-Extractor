// 常量定义
export const CONSTANTS = {
  // 文件扩展名
  PDF_EXTENSIONS: ['.pdf'],
  SUPPORTED_EXTENSIONS: ['.pdf'],
  
  // 正则表达式
  DOI_REGEX: /\b(10\.\d{4,9}\/[-._;()/:A-Z0-9]+)\b/i,
  ISBN_REGEX: /^(?:ISBN[-]?1[03])?:?\s*([0-9X]{10}|[0-9X]{13})$/i,
  PMID_REGEX: /\bPMID:\s*(\d+)\b/i,
  ARXIV_REGEX: /\barXiv:(\d{4}\.\d{4,5}(?:v\d+)?)\b/i,
  
  // 日期格式
  DATE_FORMATS: [
    'YYYY-MM-DD',
    'YYYY/MM/DD',
    'MM/DD/YYYY',
    'DD/MM/YYYY',
    'YYYY',
  ],
  
  // 中文标点符号映射
  CHINESE_PUNCTUATION_MAP: {
    '，': ',',
    '。': '.',
    '；': ';',
    '：': ':',
    '？': '?',
    '！': '!',
    '“': '"',
    '”': '"',
    '‘': "'",
    '’': "'",
    '（': '(',
    '）': ')',
    '【': '[',
    '】': ']',
    '《': '<',
    '》': '>',
  },
  
  // 全半角字符映射
  FULL_HALF_WIDTH_MAP: {
    '　': ' ', // 全角空格
    '０': '0', '１': '1', '２': '2', '３': '3', '４': '4',
    '５': '5', '６': '6', '７': '7', '８': '8', '９': '9',
    'Ａ': 'A', 'Ｂ': 'B', 'Ｃ': 'C', 'Ｄ': 'D', 'Ｅ': 'E',
    'Ｆ': 'F', 'Ｇ': 'G', 'Ｈ': 'H', 'Ｉ': 'I', 'Ｊ': 'J',
    'Ｋ': 'K', 'Ｌ': 'L', 'Ｍ': 'M', 'Ｎ': 'N', 'Ｏ': 'O',
    'Ｐ': 'P', 'Ｑ': 'Q', 'Ｒ': 'R', 'Ｓ': 'S', 'Ｔ': 'T',
    'Ｕ': 'U', 'Ｖ': 'V', 'Ｗ': 'W', 'Ｘ': 'X', 'Ｙ': 'Y', 'Ｚ': 'Z',
    'ａ': 'a', 'ｂ': 'b', 'ｃ': 'c', 'ｄ': 'd', 'ｅ': 'e',
    'ｆ': 'f', 'ｇ': 'g', 'ｈ': 'h', 'ｉ': 'i', 'ｊ': 'j',
    'ｋ': 'k', 'ｌ': 'l', 'ｍ': 'm', 'ｎ': 'n', 'ｏ': 'o',
    'ｐ': 'p', 'ｑ': 'q', 'ｒ': 'r', 'ｓ': 's', 'ｔ': 't',
    'ｕ': 'u', 'ｖ': 'v', 'ｗ': 'w', 'ｘ': 'x', 'ｙ': 'y', 'ｚ': 'z',
  },
  
  // 不合法文件名字符
  ILLEGAL_FILENAME_CHARS: /[\/\\\:*?"<>|\x00-\x1f]/g,
  
  // API 端点
  API_ENDPOINTS: {
    CROSSREF: 'https://api.crossref.org',
    OPENALEX: 'https://api.openalex.org',
    ARXIV: 'https://export.arxiv.org/api',
  },
  
  // 请求超时设置（毫秒）
  TIMEOUTS: {
    API_REQUEST: 10000,
    PDF_PARSE: 30000,
    RATE_LIMIT_WINDOW: 1000,
  },
  
  // 重试配置
  RETRY_CONFIG: {
    MAX_RETRIES: 3,
    BASE_DELAY: 1000,
    MAX_DELAY: 10000,
    BACKOFF_MULTIPLIER: 2,
  },
  
  // 评分权重
  SCORING_WEIGHTS: {
    TITLE_SIMILARITY: 0.3,
    AUTHOR_OVERLAP: 0.25,
    YEAR_CONSISTENCY: 0.15,
    CONTAINER_SIMILARITY: 0.2,
    IDENTIFIER_MATCH: 0.1,
  },
  
  // 置信度阈值
  CONFIDENCE_THRESHOLDS: {
    AUTO_ACCEPT: 0.92,
    CANDIDATE_PANEL: 0.75,
    LOW_CONFIDENCE: 0.5,
  },
  
  // CSL 类型映射
  CSL_TYPES: {
    JOURNAL_ARTICLE: 'article-journal',
    BOOK: 'book',
    BOOK_CHAPTER: 'chapter',
    CONFERENCE_PAPER: 'paper-conference',
    THESIS: 'thesis',
    REPORT: 'report',
    WEBPAGE: 'webpage',
  },
  
  // 默认标签
  DEFAULT_TAGS: ['literature_note'],
  
  // 文件大小限制（字节）
  FILE_SIZE_LIMITS: {
    PDF_MAX_SIZE: 100 * 1024 * 1024, // 100MB
    PDF_MIN_SIZE: 1024, // 1KB
  },
  
  // 缓存设置
  CACHE: {
    TTL: 24 * 60 * 60 * 1000, // 24小时
    MAX_ITEMS: 1000,
  }
};
