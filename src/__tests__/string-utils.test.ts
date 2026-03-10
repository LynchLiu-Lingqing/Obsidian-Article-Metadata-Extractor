import { DateUtils, SimilarityUtils } from '../utils/string-utils';

describe('SimilarityUtils', () => {
  describe('calculateStringSimilarity', () => {
    test('should return 1 for identical strings', () => {
      const similarity = SimilarityUtils.calculateStringSimilarity('test', 'test');
      expect(similarity).toBe(1);
    });

    test('should return 0 for completely different strings', () => {
      const similarity = SimilarityUtils.calculateStringSimilarity('abc', 'xyz');
      expect(similarity).toBe(0);
    });

    test('should handle case insensitive comparison', () => {
      const similarity = SimilarityUtils.calculateStringSimilarity('Test', 'test');
      expect(similarity).toBe(1);
    });

    test('should calculate partial similarity', () => {
      const similarity = SimilarityUtils.calculateStringSimilarity(
        'machine learning algorithms',
        'machine learning techniques'
      );
      expect(similarity).toBeGreaterThan(0.7);
      expect(similarity).toBeLessThan(1);
    });
  });

  describe('calculateAuthorOverlap', () => {
    test('should return 1 for identical author sets', () => {
      const authors1 = [{ family: 'Smith', given: 'John' }];
      const authors2 = [{ family: 'Smith', given: 'John' }];
      const overlap = SimilarityUtils.calculateAuthorOverlap(authors1, authors2);
      expect(overlap).toBe(1);
    });

    test('should return 0 for completely different authors', () => {
      const authors1 = [{ family: 'Smith', given: 'John' }];
      const authors2 = [{ family: 'Johnson', given: 'Jane' }];
      const overlap = SimilarityUtils.calculateAuthorOverlap(authors1, authors2);
      expect(overlap).toBe(0);
    });

    test('should handle partial overlap', () => {
      const authors1 = [
        { family: 'Smith', given: 'John' },
        { family: 'Brown', given: 'Alice' }
      ];
      const authors2 = [
        { family: 'Smith', given: 'John' },
        { family: 'Wilson', given: 'Bob' }
      ];
      const overlap = SimilarityUtils.calculateAuthorOverlap(authors1, authors2);
      expect(overlap).toBeCloseTo(1 / 3, 5);
    });
  });

  describe('calculateYearConsistency', () => {
    test('should return 1 for identical years', () => {
      const consistency = SimilarityUtils.calculateYearConsistency(2023, 2023);
      expect(consistency).toBe(1);
    });

    test('should return 0.8 for years differing by 1', () => {
      const consistency = SimilarityUtils.calculateYearConsistency(2023, 2024);
      expect(consistency).toBe(0.8);
    });

    test('should return 0 for years differing by more than 5', () => {
      const consistency = SimilarityUtils.calculateYearConsistency(2020, 2026);
      expect(consistency).toBe(0);
    });

    test('should handle undefined values', () => {
      const consistency1 = SimilarityUtils.calculateYearConsistency(undefined, 2023);
      const consistency2 = SimilarityUtils.calculateYearConsistency(2023, undefined);
      expect(consistency1).toBe(0);
      expect(consistency2).toBe(0);
    });
  });
});

describe('DateUtils', () => {
  describe('parseDate', () => {
    test('should parse valid date strings', () => {
      const date1 = DateUtils.parseDate('2023-12-25');
      const date2 = DateUtils.parseDate('2023/12/25');
      
      expect(date1).toBeInstanceOf(Date);
      expect(date2).toBeInstanceOf(Date);
      expect(date1?.getFullYear()).toBe(2023);
      expect(date1?.getMonth()).toBe(11); // December is 11
      expect(date1?.getDate()).toBe(25);
    });

    test('should return null for invalid dates', () => {
      const date = DateUtils.parseDate('invalid-date');
      expect(date).toBeNull();
    });

    test('should parse year-only dates', () => {
      const date = DateUtils.parseDate('2023');
      expect(date).toBeInstanceOf(Date);
      expect(date?.getFullYear()).toBe(2023);
    });
  });

  describe('formatForCSL', () => {
    test('should format date for CSL-JSON', () => {
      const date = new Date(2023, 11, 25); // December 25, 2023
      const cslFormat = DateUtils.formatForCSL(date);
      
      expect(cslFormat).toEqual({
        'date-parts': [[2023, 12, 25]]
      });
    });
  });

  describe('extractYearFromCSL', () => {
    test('should extract year from CSL-JSON date', () => {
      const cslDate = { 'date-parts': [[2023, 12, 25]] };
      const year = DateUtils.extractYearFromCSL(cslDate);
      expect(year).toBe(2023);
    });

    test('should return undefined for invalid CSL dates', () => {
      const year1 = DateUtils.extractYearFromCSL({});
      const year2 = DateUtils.extractYearFromCSL(null);
      expect(year1).toBeUndefined();
      expect(year2).toBeUndefined();
    });
  });
});
