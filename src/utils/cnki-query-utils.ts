import { FileUtils, StringUtils } from './file-utils';

const CHINESE_TEXT_RE = /[\u4e00-\u9fff]/;

function normalizeFilenameFragment(value: string): string {
  return StringUtils.cleanText(value)
    .normalize('NFKC')
    .replace(/[“”"《》]/g, '')
    .replace(/_+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildCnkiQueriesFromFilename(filename: string): string[] {
  const baseName = FileUtils.getBaseName(filename || '').trim();
  if (!baseName) {
    return [];
  }

  const rawVariants = [
    baseName.includes('_') ? baseName.split('_')[0] : '',
    baseName
  ];

  const queries = new Set<string>();
  for (const rawVariant of rawVariants) {
    const normalized = normalizeFilenameFragment(rawVariant);
    if (!normalized || !CHINESE_TEXT_RE.test(normalized)) {
      continue;
    }

    queries.add(normalized);

    const compact = normalized.replace(/\s+/g, '');
    if (compact && compact !== normalized) {
      queries.add(compact);
    }
  }

  return Array.from(queries).slice(0, 3);
}
