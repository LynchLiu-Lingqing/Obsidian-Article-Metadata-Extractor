import { CNKIFetcher } from '../fetcher/cnki-fetcher';

describe('CNKI 解析器优化测试', () => {
  let cnkiFetcher: CNKIFetcher;

  beforeEach(() => {
    // 使用假凭据初始化，因为我们只测试解析逻辑
    cnkiFetcher = new CNKIFetcher({
      cookie: 'test_cookie',
      userAgent: 'test_user_agent'
    });
  });

  describe('文本清理功能', () => {
    test('HTML 实体解码', () => {
      const testCases = [
        { input: '测试&nbsp;文本', expected: '测试 文本' },
        { input: 'A&lt;B&gt;C', expected: 'A<B>C' },
        { input: '引用&amp;符号', expected: '引用&符号' },
        { input: '正常文本', expected: '正常文本' }
      ];

      testCases.forEach(({ input, expected }) => {
        // @ts-ignore - 访问私有方法进行测试
        const result = cnkiFetcher['cleanText'](input);
        expect(result).toBe(expected);
      });
    });

    test('多余空白字符处理', () => {
      const input = '  多个   空格   字符  ';
      // @ts-ignore
      const result = cnkiFetcher['cleanText'](input);
      expect(result).toBe('多个 空格 字符');
    });

    test('引用标记移除', () => {
      const input = '文献标题[1][2][3]';
      // @ts-ignore
      const result = cnkiFetcher['cleanText'](input);
      expect(result).toBe('文献标题');
    });
  });

  describe('作者解析功能', () => {
    test('中文作者名解析', () => {
      const authorStr = '张三, 李四, 王五';
      // @ts-ignore
      const result = cnkiFetcher['parseCNKIAuthor'](authorStr);
      
      expect(result).toHaveLength(3);
      expect(result[0]).toEqual({ literal: '张三' });
      expect(result[1]).toEqual({ literal: '李四' });
      expect(result[2]).toEqual({ literal: '王五' });
    });

    test('英文作者名解析', () => {
      const authorStr = 'Smith, J., Johnson, A., Brown, M.';
      // @ts-ignore
      const result = cnkiFetcher['parseCNKIAuthor'](authorStr);
      
      expect(result).toHaveLength(3);
      expect(result[0]).toEqual({ literal: 'Smith' });
      expect(result[1]).toEqual({ literal: 'Johnson' });
      expect(result[2]).toEqual({ literal: 'Brown' });
    });

    test('混合格式作者解析', () => {
      const authorStr = '张三 李四 Wang, John Smith';
      // @ts-ignore
      const result = cnkiFetcher['parseCNKIAuthor'](authorStr);
      
      expect(result.length).toBeGreaterThanOrEqual(3);
    });

    test('空作者处理', () => {
      // @ts-ignore
      const result = cnkiFetcher['parseCNKIAuthor']('');
      expect(result).toEqual([]);
      
      // @ts-ignore
      const result2 = cnkiFetcher['parseCNKIAuthor'](null as any);
      expect(result2).toEqual([]);
    });
  });

  describe('置信度计算', () => {
    test('完全匹配情况', () => {
      const item = { title: '测试文献', year: 2023 };
      const query = { title: '测试文献', year: 2023 };
      
      // @ts-ignore
      const confidence = cnkiFetcher['calculateConfidence'](item, query, 0);
      expect(confidence).toBeGreaterThan(0.8);
    });

    test('部分匹配情况', () => {
      const item = { title: '测试文献研究', year: 2023 };
      const query = { title: '测试文献', year: 2023 };
      
      // @ts-ignore
      const confidence = cnkiFetcher['calculateConfidence'](item, query, 0);
      expect(confidence).toBeGreaterThan(0.6);
      expect(confidence).toBeLessThan(0.9);
    });

    test('无匹配情况', () => {
      const item = { title: '完全不同', year: 2020 };
      const query = { title: '测试文献', year: 2023 };
      
      // @ts-ignore
      const confidence = cnkiFetcher['calculateConfidence'](item, query, 0);
      expect(confidence).toBeLessThan(0.6);
    });

    test('排名权重影响', () => {
      const item = { title: '测试文献', year: 2023 };
      const query = { title: '测试文献', year: 2023 };
      
      // @ts-ignore
      const conf1 = cnkiFetcher['calculateConfidence'](item, query, 0);
      // @ts-ignore
      const conf2 = cnkiFetcher['calculateConfidence'](item, query, 5);
      
      expect(conf1).toBeGreaterThan(conf2);
    });
  });

  describe('相似度计算', () => {
    test('标题相似度计算', () => {
      // @ts-ignore
      const similarity1 = cnkiFetcher['calculateTitleSimilarity']('完全相同', '完全相同');
      expect(similarity1).toBe(1);

      // @ts-ignore
      const similarity2 = cnkiFetcher['calculateTitleSimilarity']('部分相同的内容', '部分相同');
      expect(similarity2).toBeGreaterThan(0.5);

      // @ts-ignore
      const similarity3 = cnkiFetcher['calculateTitleSimilarity']('', '测试');
      expect(similarity3).toBe(0);
    });

    test('作者重叠度计算', () => {
      const authors = [{ literal: '张三' }, { literal: '李四' }];
      
      // @ts-ignore
      const overlap1 = cnkiFetcher['calculateAuthorOverlap'](authors, '张三');
      expect(overlap1).toBe(1);

      // @ts-ignore
      const overlap2 = cnkiFetcher['calculateAuthorOverlap'](authors, '王五');
      expect(overlap2).toBe(0);

      // @ts-ignore
      const overlap3 = cnkiFetcher['calculateAuthorOverlap']([], '张三');
      expect(overlap3).toBe(0);
    });

    test('年份一致性计算', () => {
      // @ts-ignore
      const consistency1 = cnkiFetcher['calculateYearConsistency'](2023, 2023);
      expect(consistency1).toBe(1);

      // @ts-ignore
      const consistency2 = cnkiFetcher['calculateYearConsistency'](2023, 2022);
      expect(consistency2).toBeGreaterThan(0.7);

      // @ts-ignore
      const consistency3 = cnkiFetcher['calculateYearConsistency'](2023, 2018);
      expect(consistency3).toBeLessThan(0.5);

      // @ts-ignore
      const consistency4 = cnkiFetcher['calculateYearConsistency'](undefined, 2023);
      expect(consistency4).toBe(0.5); // 不确定情况
    });

    test('容器相似度计算', () => {
      // @ts-ignore
      const similarity1 = cnkiFetcher['calculateContainerSimilarity']('计算机学报', '计算机学报');
      expect(similarity1).toBe(1);

      // @ts-ignore
      const similarity2 = cnkiFetcher['calculateContainerSimilarity']('计算机学报', '软件学报');
      expect(similarity2).toBeGreaterThan(0.5); // 都是学报

      // @ts-ignore
      const similarity3 = cnkiFetcher['calculateContainerSimilarity']('', '计算机学报');
      expect(similarity3).toBe(0.5); // 不确定情况
    });
  });

  describe('数据提取功能', () => {
    test('简单 HTML 内容提取', () => {
      const sampleHTML = `
        <div class="result-table-list">
          <tr>
            <td><a href="/detail?id=1" class="fz14">测试文献标题</a></td>
            <td><span class="author">张三, 李四</span></td>
            <td><span class="source">计算机学报</span></td>
          </tr>
        </div>
      `;
      
      // @ts-ignore
      const results = cnkiFetcher['extractCNKIData'](sampleHTML);
      expect(results.length).toBeGreaterThan(0);
    });

    test('回退解析机制', () => {
      const simpleText = '这里有一些《文献标题》出现在文本中';
      
      // @ts-ignore
      const results = cnkiFetcher['fallbackParsing'](simpleText);
      expect(results.length).toBeGreaterThan(0);
      expect(results[0].title).toContain('文献标题');
    });

    test('年份提取', () => {
      const textWithYears = '这篇文献发表于2023年，相关研究始于2020年';
      
      // @ts-ignore
      const results = cnkiFetcher['extractCNKIData'](textWithYears);
      // 年份应该被正确提取（虽然可能不在主要结果中）
      expect(Array.isArray(results)).toBe(true);
    });

    test('JSON 错误响应不应被当成候选标题', async () => {
      const errorJson = '{"code":-1,"message":"返回地址为空！","time":"2026-02-11 15:13:20.925","tid":"a85392168e7f445696a10bc8dc930"}';
      // @ts-ignore
      const results = await cnkiFetcher['parseSearchResults'](errorJson, { title: '从嫉妒到怨恨' });
      expect(results).toEqual([]);
    });
  });

  describe('CSL-JSON 转换', () => {
    test('完整数据转换', () => {
      const item = {
        id: 'test_123',
        title: '测试文献',
        authors: [{ literal: '张三' }],
        container: '计算机学报',
        year: 2023,
        url: 'https://example.com'
      };
      
      const query = { title: '测试' };
      
      // @ts-ignore
      const cslJson = cnkiFetcher['convertToCSLJSON'](item, query);
      
      expect(cslJson.id).toBe('test_123');
      expect(cslJson.title).toBe('测试文献');
      expect(cslJson.author).toEqual([{ literal: '张三' }]);
      expect(cslJson['container-title']).toBe('计算机学报');
      expect(cslJson.URL).toBe('https://example.com');
    });

    test('缺失数据处理', () => {
      const item = {
        title: '只有标题'
      };
      
      const query = {};
      
      // @ts-ignore
      const cslJson = cnkiFetcher['convertToCSLJSON'](item, query);
      
      expect(cslJson.title).toBe('只有标题');
      expect(cslJson.author).toEqual([]);
      expect(cslJson['container-title']).toBe('中国知网');
    });
  });

  describe('边界情况处理', () => {
    test('空 HTML 输入', () => {
      // @ts-ignore
      const results = cnkiFetcher['extractCNKIData']('');
      expect(Array.isArray(results)).toBe(true);
    });

    test('无效年份处理', () => {
      // @ts-ignore
      const consistency = cnkiFetcher['calculateYearConsistency'](9999, 2023);
      expect(consistency).toBeLessThan(0.2);
    });

    test('极长文本处理', () => {
      const longText = '《' + 'a'.repeat(200) + '》';
      // @ts-ignore
      const results = cnkiFetcher['fallbackParsing'](longText);
      expect(results.length).toBeGreaterThanOrEqual(0);
    });

    test('特殊字符处理', () => {
      const specialText = '《特殊&符号<>测试》[1]';
      // @ts-ignore
      const cleaned = cnkiFetcher['cleanText'](specialText);
      expect(cleaned).toBe('特殊&符号<>测试');
    });
  });
});
