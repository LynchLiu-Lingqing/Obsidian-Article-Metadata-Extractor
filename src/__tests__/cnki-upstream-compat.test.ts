import { CNKIFetcher } from '../fetcher/cnki-fetcher';

describe('CNKIFetcher 上游兼容性', () => {
  let fetcher: CNKIFetcher;

  beforeEach(() => {
    fetcher = new CNKIFetcher({
      cookie: 'test_cookie',
      userAgent: 'test_user_agent'
    }, true);
  });

  test('官方 brief/grid payload 应与 Jasminum 的 QNode 结构一致', () => {
    const payload = (fetcher as any).buildOfficialBriefGridPayload(
      '乡村治理 经验研究',
      { title: '乡村治理 经验研究', author: '张三' },
      'NZKPT',
      'chs'
    );

    expect(payload.boolSearch).toBe(true);
    expect(payload.QueryJson.Resource).toBe('CROSSDB');
    expect(payload.QueryJson.SearchType).toBe(2);
    expect(payload.QueryJson.QNode.QGroup[0].Items[0]).toMatchObject({
      Key: 'MajorKeyWord',
      Field: 'SU',
      Operator: 'TOPRANK',
      Value: '乡村治理 经验研究'
    });
    expect(payload.QueryJson.QNode.QGroup[0].Items[1]).toMatchObject({
      Key: 'Author',
      Field: 'AU',
      Value: '张三'
    });
  });

  test('应从 JSON 错误响应中提取验证地址', () => {
    const verifyUrl = (fetcher as any).extractVerificationUrl(JSON.stringify({
      code: -1,
      message: 'https://kns.cnki.net/verify/home?captchaType=blockPuzzle&ident=test-token'
    }));

    expect(verifyUrl).toBe('https://kns.cnki.net/verify/home?captchaType=blockPuzzle&ident=test-token');
  });

  test('应保留 oversea 搜索结果的相对链接主机', () => {
    const html = `
      <table class="result-table-list">
        <tbody>
          <tr>
            <td class="seq"><input value="1" /></td>
            <td class="name"><a href="/kns/detail/detail.aspx?dbcode=CJFD&filename=TEST202401001">乡村治理与组织化</a></td>
            <td class="author">张三, 李四</td>
            <td class="source">社会学研究</td>
            <td class="date">2024-02-10</td>
            <td class="operat"><span data-dbname="CJFD2024" data-filename="TEST202401001"></span></td>
          </tr>
        </tbody>
      </table>
    `;

    const results = (fetcher as any).extractCNKIData(html, 'https://chn.oversea.cnki.net/kns/Brief/GetGridTableHtml');

    expect(results[0].url).toBe('https://chn.oversea.cnki.net/kns/detail/detail.aspx?dbcode=CJFD&filename=TEST202401001');
    expect(results[0].dbname).toBe('CJFD2024');
    expect(results[0].filename).toBe('TEST202401001');
  });
});
