import { validateStructuredExtraction } from '../utils/structured-extract-validator';

describe('validateStructuredExtraction', () => {
  test('应通过最小 OCR 结构化 JSON', () => {
    const result = validateStructuredExtraction({
      doc_id: 'abc123',
      language_hint: 'zh',
      title: '把革命带回来',
      first_author: '应星'
    });

    expect(result.ok).toBe(true);
    expect(result.value?.doc_id).toBe('abc123');
    expect(result.value?.title).toBe('把革命带回来');
    expect(result.value?.first_author).toBe('应星');
  });

  test('应拒绝缺标题且语言非法的最小 OCR JSON', () => {
    const result = validateStructuredExtraction({
      doc_id: '',
      language_hint: 'foo',
      title: '',
      first_author: 123
    });

    expect(result.ok).toBe(false);
    expect(result.errors).toEqual(expect.arrayContaining([
      'doc_id is required',
      'language_hint is invalid',
      'title is required',
      'first_author must be a string'
    ]));
  });
});
