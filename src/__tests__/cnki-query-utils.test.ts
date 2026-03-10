import { buildCnkiQueriesFromFilename } from '../utils/cnki-query-utils';

describe('buildCnkiQueriesFromFilename', () => {
  test('应优先提取中文标题主干作为 CNKI 查询词', () => {
    const queries = buildCnkiQueriesFromFilename('从嫉妒到怨恨——论中国社会情绪氛围的一个侧面_成伯清.pdf');

    expect(queries[0]).toBe('从嫉妒到怨恨——论中国社会情绪氛围的一个侧面');
    expect(queries).toContain('从嫉妒到怨恨——论中国社会情绪氛围的一个侧面 成伯清');
  });

  test('非中文文件名不应生成 CNKI 查询词', () => {
    expect(buildCnkiQueriesFromFilename('A Laboratory as the infrastructure of engagement.pdf')).toEqual([]);
  });
});
