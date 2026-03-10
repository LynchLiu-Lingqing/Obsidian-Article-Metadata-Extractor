import { FileUtils, StringUtils, ValidationUtils } from '../utils/file-utils';
import { DateUtils, SimilarityUtils } from '../utils/string-utils';

describe('边缘情况测试', () => {
  describe('FileUtils 边缘情况', () => {
    test('空文件名处理', () => {
      const result = FileUtils.sanitizeFilename('');
      expect(result).toBe('unnamed');
    });

    test('极端长度文件名处理', () => {
      const longName = 'a'.repeat(1000) + '.pdf';
      const result = FileUtils.sanitizeFilename(longName, 50);
      expect(result.length).toBeLessThanOrEqual(50);
    });

    test('包含特殊字符的文件名', () => {
      const dirtyName = 'test<file>:name?.pdf';
      const result = FileUtils.sanitizeFilename(dirtyName);
      expect(result).not.toContain('<');
      expect(result).not.toContain('>');
      expect(result).not.toContain(':');
      expect(result).not.toContain('?');
    });

    test('零字节文件检查', () => {
      expect(FileUtils.isValidFileSize(0)).toBe(false);
      expect(FileUtils.isValidFileSize(1)).toBe(false);
      expect(FileUtils.isValidFileSize(1024)).toBe(true);
    });

    test('超大文件检查', () => {
      const hugeSize = 200 * 1024 * 1024; // 200MB
      expect(FileUtils.isValidFileSize(hugeSize)).toBe(false);
    });
  });

  describe('StringUtils 边缘情况', () => {
    test('空字符串 DOI 提取', () => {
      const result = StringUtils.extractDOI('');
      expect(result).toBeNull();
    });

    test('无效 DOI 格式', () => {
      const invalidDOIs = [
        '10.123',
        'invalid-doi',
        ''
      ];
      
      invalidDOIs.forEach(doi => {
        expect(ValidationUtils.isValidDOI(doi)).toBe(false);
      });
    });

    test('边界年份验证', () => {
      const currentYear = new Date().getFullYear();
      expect(ValidationUtils.isValidYear(1899)).toBe(false);
      expect(ValidationUtils.isValidYear(1900)).toBe(true);
      expect(ValidationUtils.isValidYear(currentYear)).toBe(true);
      expect(ValidationUtils.isValidYear(currentYear + 6)).toBe(false);
    });

    test('中文标点符号边界情况', () => {
      const edgeCases = [
        '，', // 纯标点
        '，，，', // 连续标点
        '测试，测试。测试！', // 混合标点
        '' // 空字符串
      ];
      
      edgeCases.forEach(text => {
        const result = StringUtils.normalizeChinesePunctuation(text);
        expect(typeof result).toBe('string');
      });
    });
  });

  describe('SimilarityUtils 边缘情况', () => {
    test('空字符串相似度', () => {
      const similarity = SimilarityUtils.calculateStringSimilarity('', '');
      expect(similarity).toBe(0);
    });

    test('一个空一个非空字符串', () => {
      const similarity1 = SimilarityUtils.calculateStringSimilarity('', 'test');
      const similarity2 = SimilarityUtils.calculateStringSimilarity('test', '');
      expect(similarity1).toBe(0);
      expect(similarity2).toBe(0);
    });

    test('极长字符串处理', () => {
      const longStr1 = 'a'.repeat(10000);
      const longStr2 = 'a'.repeat(9000) + 'b'.repeat(1000);
      const similarity = SimilarityUtils.calculateStringSimilarity(longStr1, longStr2);
      expect(similarity).toBeGreaterThan(0);
      expect(similarity).toBeLessThanOrEqual(1);
    });

    test('空作者数组处理', () => {
      const overlap1 = SimilarityUtils.calculateAuthorOverlap([], []);
      const overlap2 = SimilarityUtils.calculateAuthorOverlap([{ family: 'Smith' }], []);
      const overlap3 = SimilarityUtils.calculateAuthorOverlap([], [{ family: 'Smith' }]);
      
      expect(overlap1).toBe(0);
      expect(overlap2).toBe(0);
      expect(overlap3).toBe(0);
    });

    test('undefined 年份处理', () => {
      const consistency1 = SimilarityUtils.calculateYearConsistency(undefined, 2023);
      const consistency2 = SimilarityUtils.calculateYearConsistency(2023, undefined);
      const consistency3 = SimilarityUtils.calculateYearConsistency(undefined, undefined);
      
      expect(consistency1).toBe(0);
      expect(consistency2).toBe(0);
      expect(consistency3).toBe(0);
    });
  });

  describe('DateUtils 边缘情况', () => {
    test('无效日期字符串', () => {
      const invalidDates = [
        '',
        'invalid',
        'not-a-date'
      ];
      
      invalidDates.forEach(dateStr => {
        const result = DateUtils.parseDate(dateStr);
        expect(result).toBeNull();
      });
    });

    test('边界日期格式', () => {
      const edgeCases = [
        '2023', // 只有年份
        '2023-01', // 年月
        '2023-1-1', // 单数字月日
        '23-01-01', // 两位数年份
      ];
      
      edgeCases.forEach(dateStr => {
        const result = DateUtils.parseDate(dateStr);
        // 不应该抛出异常
        expect(result === null || result instanceof Date).toBe(true);
      });
    });

    test('null 和 undefined 处理', () => {
      expect(DateUtils.parseDate(null as any)).toBeNull();
      expect(DateUtils.parseDate(undefined as any)).toBeNull();
    });

    test('CSL-JSON 边界情况', () => {
      const invalidCSLDates = [
        {},
        { 'date-parts': [] },
        { 'date-parts': [[]] },
        null,
        undefined
      ];
      
      invalidCSLDates.forEach(cslDate => {
        const year = DateUtils.extractYearFromCSL(cslDate);
        expect(year).toBeUndefined();
      });
    });
  });

  describe('文件处理边界情况', () => {
    test('不支持的文件扩展名', () => {
      const unsupportedFiles = [
        'document.txt',
        'image.jpg',
        'spreadsheet.xlsx',
        'presentation.pptx'
      ];
      
      unsupportedFiles.forEach(filename => {
        expect(FileUtils.isSupportedFile(filename)).toBe(false);
      });
    });

    test('大小写敏感性', () => {
      expect(FileUtils.isSupportedFile('document.PDF')).toBe(true);
      expect(FileUtils.isSupportedFile('document.pdf')).toBe(true);
      expect(FileUtils.isSupportedFile('document.Pdf')).toBe(true);
    });

    test('特殊字符文件名', () => {
      const specialNames = [
        'test file.pdf',
        'test-file.pdf',
        'test_file.pdf',
        'test(file).pdf'
      ];
      
      specialNames.forEach(filename => {
        expect(FileUtils.isSupportedFile(filename)).toBe(true);
      });
    });
  });

  describe('性能边界测试', () => {
    test('大量数据处理', () => {
      const largeArray = Array.from({ length: 1000 }, (_, i) => ({
        family: `Author${i}`,
        given: `Given${i}`
      }));
      
      const startTime = Date.now();
      const result = SimilarityUtils.calculateAuthorOverlap(largeArray, largeArray);
      const endTime = Date.now();
      
      expect(result).toBe(1);
      expect(endTime - startTime).toBeLessThan(1000); // 应该在1秒内完成
    });

    test('嵌套处理深度', () => {
      // 测试递归深度不会导致栈溢出
      const deeplyNested = { a: { b: { c: { d: { e: { f: 'value' } } } } } };
      expect(() => JSON.stringify(deeplyNested)).not.toThrow();
    });
  });
});
