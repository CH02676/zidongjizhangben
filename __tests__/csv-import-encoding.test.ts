import iconv from 'iconv-lite';
import { Buffer } from 'buffer';
import { decodeCsvBase64, decodeCsvBytes } from '../src/features/csv-import/encoding';
import { parseBillCsv } from '../src/features/csv-import/parse';

describe('账单文件编码解码', () => {
  it('UTF-8 字节直接解码', () => {
    const text = '交易时间,交易对方,收/支,金额(元)\n2026-12-26 12:00:00,美团,支出,¥12.50';
    expect(decodeCsvBytes(Buffer.from(text, 'utf8'))).toBe(text);
  });

  it('GBK/GB18030 编码（支付宝常见）自动识别并解析', () => {
    const text = '交易号,交易创建时间,交易对方,商品名称,金额（元）,收/支,交易状态\n20261226001,2026-12-26 12:30:00,淘宝卖家,日用品,25.80,支出,交易成功';
    const gbk = iconv.encode(text, 'gb18030');
    const decoded = decodeCsvBase64(Buffer.from(gbk).toString('base64'));
    expect(decoded).toBe(text);
    const parsed = parseBillCsv(decoded);
    expect(parsed.source).toBe('alipay');
    expect(parsed.rows[0]).toMatchObject({ type: 'expense', amount: 2580, merchant: '淘宝卖家' });
  });
});
