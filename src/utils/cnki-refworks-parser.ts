import { CSLJSON, CSLName } from '../types';

type RefworksFields = Record<string, string[]>;

const TYPE_MAP: Record<string, CSLJSON['type']> = {
  'journal article': 'article-journal',
  'conference proceeding': 'paper-conference',
  'conference proceedings': 'paper-conference',
  dissertation: 'thesis',
  'dissertation/thesis': 'thesis',
  'newspaper article': 'article-newspaper',
  standard: 'standard',
  laws: 'standard',
  'other article': 'report',
  report: 'report',
  book: 'book',
  'book section': 'chapter'
};

export function parseCnkiRefworksToCsl(refworksText: string, fallback: Partial<CSLJSON> = {}): CSLJSON {
  const fields = parseRefworksFields(refworksText);
  const rawType = firstField(fields, 'RT').toLowerCase();
  const type = TYPE_MAP[rawType] || fallback.type || inferTypeFromPublisher(fields);
  const title = normalizeTitle(firstField(fields, 'T1') || fallback.title || '');
  const publicationTitle = normalizePublicationTitle(firstField(fields, 'JF') || firstField(fields, 'JO'));
  const page = normalizePages(firstField(fields, 'OP') || firstField(fields, 'SP'));
  const year = toYear(firstField(fields, 'YR'));
  const url = firstField(fields, 'LK') || firstField(fields, 'UL') || fallback.URL || '';
  const doi = firstField(fields, 'DO') || fallback.DOI || '';
  const issnOrIsbn = firstField(fields, 'SN');
  const authors = parseAuthorFields(fields, ['A1']);
  const thesisSupervisors = parseAuthorFields(fields, ['A3']);
  const keywords = splitMultiValue(firstField(fields, 'K1'));
  const abstract = firstField(fields, 'AB');
  const publisher = normalizePublicationTitle(firstField(fields, 'PB') || firstField(fields, 'PP'));
  const thesisGenre = normalizeThesisGenre(firstField(fields, 'CL'));

  const csl: CSLJSON = {
    id: doi || url || title || `cnki-refworks-${Date.now()}`,
    type,
    title,
    author: authors.length > 0 ? authors : fallback.author,
    issued: year ? { 'date-parts': [[year]] } : fallback.issued,
    abstract: abstract || fallback.abstract,
    URL: url || fallback.URL,
    DOI: doi || fallback.DOI,
    language: inferLanguage(fields, title, publicationTitle, fallback.language),
    publisher: publisher || fallback.publisher,
    keyword: keywords.length > 0 ? keywords : fallback.keyword,
    genre: thesisGenre || fallback.genre
  };

  if (type === 'article-journal') {
    csl['container-title'] = publicationTitle || fallback['container-title'];
    csl.volume = trimLeadingZero(firstField(fields, 'VO')) || fallback.volume;
    csl.issue = trimLeadingZero(firstField(fields, 'IS')) || fallback.issue;
    csl.page = page || fallback.page;
    if (issnOrIsbn) {
      csl.ISSN = issnOrIsbn;
    }
  } else if (type === 'paper-conference') {
    csl['container-title'] = publicationTitle || fallback['container-title'];
    csl.page = page || fallback.page;
  } else if (type === 'thesis') {
    csl.publisher = publisher || fallback.publisher;
    if (thesisSupervisors.length > 0) {
      csl.editor = thesisSupervisors;
    }
  } else if (type === 'book' || type === 'chapter') {
    csl['container-title'] = publicationTitle || fallback['container-title'];
    csl.page = page || fallback.page;
    if (issnOrIsbn) {
      csl.ISBN = issnOrIsbn;
    }
  } else if (type === 'report') {
    csl.page = page || fallback.page;
  } else if (issnOrIsbn) {
    csl.ISSN = issnOrIsbn;
  }

  return stripEmptyFields(csl);
}

function parseRefworksFields(input: string): RefworksFields {
  const normalized = normalizeRefworksText(input);
  const fields: RefworksFields = {};
  let currentTag = '';

  normalized.split('\n').forEach((rawLine) => {
    const line = rawLine.trimEnd();
    if (!line.trim()) {
      return;
    }

    const tagMatch = line.match(/^([A-Z0-9]{2,3})\s+(.*)$/);
    if (tagMatch) {
      currentTag = tagMatch[1];
      const value = tagMatch[2].trim();
      if (!fields[currentTag]) {
        fields[currentTag] = [];
      }
      fields[currentTag].push(value);
      return;
    }

    if (!currentTag || !fields[currentTag]?.length) {
      return;
    }

    const lastIndex = fields[currentTag].length - 1;
    fields[currentTag][lastIndex] = `${fields[currentTag][lastIndex]} ${line.trim()}`.trim();
  });

  return fields;
}

function normalizeRefworksText(input: string): string {
  return input
    .replace(/\r\n/g, '\n')
    .replace(/^RT\s+Conference Proceeding/gim, 'RT Conference Proceedings')
    .replace(/^RT\s+Dissertation\/Thesis/gim, 'RT Dissertation')
    .replace(/^RT\s+Standard/gim, 'RT Laws')
    .replace(/^RT Other Article/gim, 'RT Report')
    .replace(/^(A\d|K1)\s+(.*)$/gm, (_full, tag, value) => {
      return String(value)
        .split(/[;，；]\s*/g)
        .filter(Boolean)
        .map((entry: string) => `${tag} ${entry.trim()}`)
        .join('\n');
    });
}

function parseAuthorFields(fields: RefworksFields, tags: string[]): CSLName[] {
  return tags
    .flatMap((tag) => fields[tag] || [])
    .flatMap((value) => splitMultiValue(value))
    .map((name) => name.trim())
    .filter(Boolean)
    .map((name) => ({ literal: name }));
}

function splitMultiValue(value: string): string[] {
  return value
    .split(/[;；，]/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function normalizePages(value: string): string | undefined {
  const cleaned = value.trim();
  if (!cleaned) return undefined;
  return cleaned
    .replace(/\d+/g, (match) => match.replace(/^0+(\d)/, '$1'))
    .replace(/~/g, '-')
    .replace(/\+/g, ', ');
}

function normalizeTitle(value: string): string {
  return value.trim();
}

function normalizePublicationTitle(value: string): string {
  return value.trim().replace(/\(([\u4e00-\u9fff]+)\)/g, '（$1）');
}

function normalizeThesisGenre(value: string): string | undefined {
  const cleaned = value.trim();
  if (!cleaned) return undefined;
  if (cleaned.endsWith('学位论文')) return cleaned;
  if (cleaned === '硕士' || cleaned === '博士') {
    return `${cleaned}学位论文`;
  }
  return cleaned;
}

function inferTypeFromPublisher(fields: RefworksFields): CSLJSON['type'] {
  const publisher = firstField(fields, 'PB').toLowerCase();
  if (publisher.includes('大学')) {
    return 'thesis';
  }
  return 'article-journal';
}

function inferLanguage(fields: RefworksFields, title: string, publicationTitle: string, fallback?: string): string | undefined {
  const explicit = firstField(fields, 'LA').toLowerCase();
  if (explicit.includes('中文')) return 'zh-CN';
  if (explicit.includes('english')) return 'en-US';
  if (/[\u4e00-\u9fff]/.test(`${title}${publicationTitle}`)) return 'zh-CN';
  return fallback;
}

function firstField(fields: RefworksFields, tag: string): string {
  return (fields[tag]?.[0] || '').trim();
}

function trimLeadingZero(value: string): string | undefined {
  const cleaned = value.trim();
  if (!cleaned) return undefined;
  return cleaned.replace(/^0+(\d)/, '$1');
}

function toYear(value: string): number | undefined {
  const match = value.match(/\b(19|20)\d{2}\b/);
  return match ? Number(match[0]) : undefined;
}

function stripEmptyFields(csl: CSLJSON): CSLJSON {
  return Object.fromEntries(
    Object.entries(csl).filter(([, value]) => {
      if (value === undefined || value === null) return false;
      if (typeof value === 'string') return value.trim().length > 0;
      if (Array.isArray(value)) return value.length > 0;
      return true;
    })
  ) as CSLJSON;
}
