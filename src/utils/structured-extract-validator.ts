import { DeepSeekStructuredExtraction, LanguageHint } from '../types';

export interface StructuredExtractValidationResult {
  ok: boolean;
  errors: string[];
  value?: DeepSeekStructuredExtraction;
}

const ALLOWED_LANGUAGES: LanguageHint[] = ['zh', 'en', 'mixed', 'unknown'];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateStructuredExtraction(input: unknown): StructuredExtractValidationResult {
  const errors: string[] = [];
  if (!isPlainObject(input)) {
    return {
      ok: false,
      errors: ['structured extraction must be an object']
    };
  }

  const docId = typeof input.doc_id === 'string' ? input.doc_id.trim() : '';
  if (!docId) {
    errors.push('doc_id is required');
  }

  const languageHint = input.language_hint;
  if (!ALLOWED_LANGUAGES.includes(languageHint as LanguageHint)) {
    errors.push('language_hint is invalid');
  }

  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!title) {
    errors.push('title is required');
  }

  const firstAuthor = typeof input.first_author === 'string' ? input.first_author.trim() : null;
  if (firstAuthor === null) {
    errors.push('first_author must be a string');
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    errors: [],
    value: {
      doc_id: docId,
      language_hint: languageHint as LanguageHint,
      title,
      first_author: firstAuthor || ''
    }
  };
}
