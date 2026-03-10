import { FileUtils, StringUtils, ValidationUtils } from '../utils/file-utils';

describe('FileUtils', () => {
  describe('calculateFileHash', () => {
    test('should hash File objects via arrayBuffer when available', async () => {
      const file = new File(['hash-me'], 'hash.txt', {
        type: 'text/plain'
      });

      const result = await FileUtils.calculateFileHash(file);

      expect(result).toHaveLength(64);
    });
  });

  describe('sanitizeFilename', () => {
    test('should remove illegal characters', () => {
      const input = 'test/file:name?.pdf';
      const result = FileUtils.sanitizeFilename(input);
      expect(result).toBe('testfilename.pdf');
    });

    test('should compress whitespace', () => {
      const input = 'test   file   name.pdf';
      const result = FileUtils.sanitizeFilename(input);
      expect(result).toBe('test file name.pdf');
    });

    test('should respect max length', () => {
      const input = 'a'.repeat(150) + '.pdf';
      const result = FileUtils.sanitizeFilename(input, 50);
      expect(result.length).toBeLessThanOrEqual(50);
    });
  });

  describe('isSupportedFile', () => {
    test('should accept PDF files', () => {
      expect(FileUtils.isSupportedFile('document.pdf')).toBe(true);
      expect(FileUtils.isSupportedFile('Document.PDF')).toBe(true);
    });

    test('should reject unsupported files', () => {
      expect(FileUtils.isSupportedFile('document.txt')).toBe(false);
      expect(FileUtils.isSupportedFile('document.docx')).toBe(false);
    });
  });

  describe('isValidFileSize', () => {
    test('should accept valid file sizes', () => {
      const validSize = 1024 * 1024; // 1MB
      expect(FileUtils.isValidFileSize(validSize)).toBe(true);
    });

    test('should reject invalid file sizes', () => {
      const tooSmall = 100; // 100 bytes
      const tooLarge = 200 * 1024 * 1024; // 200MB
      expect(FileUtils.isValidFileSize(tooSmall)).toBe(false);
      expect(FileUtils.isValidFileSize(tooLarge)).toBe(false);
    });
  });
});

describe('StringUtils', () => {
  describe('extractDOI', () => {
    test('should extract valid DOI', () => {
      const text = 'This paper has DOI 10.1234/example.2023 and more text';
      const doi = StringUtils.extractDOI(text);
      expect(doi).toBe('10.1234/example.2023');
    });

    test('should return null for invalid DOI', () => {
      const text = 'This is just regular text without DOI';
      const doi = StringUtils.extractDOI(text);
      expect(doi).toBeNull();
    });
  });

  describe('cleanText', () => {
    test('should trim and normalize whitespace', () => {
      const text = '  This   has   extra   spaces  ';
      const cleaned = StringUtils.cleanText(text);
      expect(cleaned).toBe('This has extra spaces');
    });
  });

  describe('normalizeChinesePunctuation', () => {
    test('should convert Chinese punctuation to English', () => {
      const text = '这是一个测试，包含中文标点符号！';
      const normalized = StringUtils.normalizeChinesePunctuation(text);
      expect(normalized).toBe('这是一个测试,包含中文标点符号!');
    });
  });

});

describe('ValidationUtils', () => {
  describe('isValidDOI', () => {
    test('should validate correct DOI format', () => {
      expect(ValidationUtils.isValidDOI('10.1234/test.123')).toBe(true);
      expect(ValidationUtils.isValidDOI('10.5555/12345678')).toBe(true);
    });

    test('should reject invalid DOI format', () => {
      expect(ValidationUtils.isValidDOI('invalid-doi')).toBe(false);
      expect(ValidationUtils.isValidDOI('10.123')).toBe(false);
    });
  });

  describe('isValidYear', () => {
    const currentYear = new Date().getFullYear();

    test('should validate reasonable years', () => {
      expect(ValidationUtils.isValidYear(2023)).toBe(true);
      expect(ValidationUtils.isValidYear(currentYear)).toBe(true);
      expect(ValidationUtils.isValidYear(currentYear + 1)).toBe(true);
    });

    test('should reject unreasonable years', () => {
      expect(ValidationUtils.isValidYear(1800)).toBe(false);
      expect(ValidationUtils.isValidYear(currentYear + 10)).toBe(false);
    });
  });
});
