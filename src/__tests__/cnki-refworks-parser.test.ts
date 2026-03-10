import { parseCnkiRefworksToCsl } from '../utils/cnki-refworks-parser';

describe('CNKI RefWorks 解析', () => {
  test('应解析期刊文章核心字段', () => {
    const refworks = [
      'RT Journal Article',
      'SR 1',
      'A1 薛婉钰;刘娜;苑鑫',
      'T1 黄瓜胚性愈伤组织的诱导保存和再生',
      'JF 西北农林科技大学学报(自然科学版)',
      'YR 2024',
      'IS 07',
      'VO 52',
      'OP 1-7',
      'K1 黄瓜;遗传转化;胚性愈伤组织',
      'AB 文摘内容',
      'SN 1671-9387',
      'DS CNKI',
      'LK https://link.cnki.net/doi/10.13207/j.cnki.jnwafu.2024.07.011',
      'DO 10.13207/j.cnki.jnwafu.2024.07.011'
    ].join('\n');

    const csl = parseCnkiRefworksToCsl(refworks);

    expect(csl.type).toBe('article-journal');
    expect(csl.title).toBe('黄瓜胚性愈伤组织的诱导保存和再生');
    expect(csl['container-title']).toBe('西北农林科技大学学报（自然科学版）');
    expect(csl.volume).toBe('52');
    expect(csl.issue).toBe('7');
    expect(csl.page).toBe('1-7');
    expect(csl.DOI).toBe('10.13207/j.cnki.jnwafu.2024.07.011');
    expect(csl.URL).toBe('https://link.cnki.net/doi/10.13207/j.cnki.jnwafu.2024.07.011');
    expect(csl.author?.map((author) => author.literal)).toEqual(['薛婉钰', '刘娜', '苑鑫']);
  });

  test('应解析学位论文字段并保留导师', () => {
    const refworks = [
      'RT Dissertation/Thesis',
      'SR 1',
      'A1 林行众',
      'A3 黄三文;杨清',
      'PB 南京农业大学',
      'T1 黄瓜共表达基因模块的识别及其特点分析',
      'CL 硕士',
      'YR 2015',
      'K1 黄瓜;共表达;网络',
      'AB 摘要',
      'LA 中文;',
      'DS CNKI',
      'LK https://kns.cnki.net/kcms2/article/abstract?v=demo'
    ].join('\n');

    const csl = parseCnkiRefworksToCsl(refworks);

    expect(csl.type).toBe('thesis');
    expect(csl.title).toBe('黄瓜共表达基因模块的识别及其特点分析');
    expect(csl.publisher).toBe('南京农业大学');
    expect(csl.genre).toBe('硕士学位论文');
    expect(csl.author?.map((author) => author.literal)).toEqual(['林行众']);
    expect(csl.editor?.map((author) => author.literal)).toEqual(['黄三文', '杨清']);
  });

  test('应处理跨行摘要与页码规范化', () => {
    const refworks = [
      'RT Journal Article',
      'A1 辛宁;陈建康',
      'T1 多芯片联合分析2型糖尿病发病相关基因及其与阿尔茨海默病的关系',
      'JF 中国医科大学学报',
      'YR 2020',
      'IS 12',
      'VO 49',
      'OP 1106-1111+1117',
      'AB 目的利用生物信息学方法探索',
      '方法基因表达汇编数据库下载数据集',
      'DS CNKI',
      'LK https://link.cnki.net/urlid/21.1227.R.20201202.1234.022'
    ].join('\n');

    const csl = parseCnkiRefworksToCsl(refworks);

    expect(csl.page).toBe('1106-1111, 1117');
    expect(csl.abstract).toContain('目的利用生物信息学方法探索');
    expect(csl.abstract).toContain('方法基因表达汇编数据库下载数据集');
  });
});
