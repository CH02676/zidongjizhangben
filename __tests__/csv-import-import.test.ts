import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { listTransactionsByRange } from '../src/db/repositories/transactions';
import { importParsedBill } from '../src/features/csv-import/import';
import { parseBillCsv } from '../src/features/csv-import/parse';
import { createTestDb } from './helpers/testDb';

const CSV = `交易时间,交易类型,交易对方,商品,收/支,金额(元),支付方式,当前状态,交易单号,商户单号,备注
2026-12-26 12:30:00,商户消费,美团,午饭,支出,¥12.50,零钱,支付成功,4200001,10001,/
2026-12-25 09:00:00,微信红包,李四,/,收入,¥66.00,零钱,已存入零钱,4200002,10002,新年
2026-12-24 08:00:00,商户消费,超市,日用品,支出,abc,零钱,支付成功,4200003,10003,/
`;

describe('CSV 账单导入', () => {
  it('导入新增流水并按单号去重，保留解析失败统计', async () => {
    const { db } = await createTestDb();
    const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    createCategory(db, { name: '其他', kind: 'expense' });
    createCategory(db, { name: '其他收入', kind: 'income' });
    const parsed = parseBillCsv(CSV);

    const first = importParsedBill(db, parsed, cash.id);
    expect(first).toMatchObject({ source: 'wechat', total: 3, imported: 2, duplicates: 0, failed: 1, skipped: 0 });
    expect(first.failures).toEqual([{ line: 4, reason: '金额格式无法识别' }]);
    const txs = listTransactionsByRange(db, '2026-12-01T00:00:00', '2027-01-01T00:00:00');
    expect(txs).toHaveLength(2);
    expect(txs.find((t) => t.externalId === '4200001')).toMatchObject({
      type: 'expense', amount: 1250, merchant: '美团', note: '午饭', source: 'csv', accountId: cash.id, categoryName: '其他',
    });
    expect(txs.find((t) => t.externalId === '4200002')).toMatchObject({
      type: 'income', amount: 6600, categoryName: '其他收入',
    });

    const second = importParsedBill(db, parsed, cash.id);
    expect(second).toMatchObject({ imported: 0, duplicates: 2, failed: 1 });
    expect(listTransactionsByRange(db, '2026-12-01T00:00:00', '2027-01-01T00:00:00')).toHaveLength(2);
  });

  it('缺少分类时失败并报告，不中断其它行；账户不存在报错', async () => {
    const { db } = await createTestDb();
    const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    const parsed = parseBillCsv(`交易时间,交易类型,交易对方,商品,收/支,金额(元),支付方式,当前状态,交易单号,商户单号,备注
2026-12-26 12:30:00,商户消费,美团,午饭,支出,¥12.50,零钱,支付成功,4200001,10001,/
`);
    expect(() => importParsedBill(db, parsed, 'missing')).toThrow('导入账户不存在');
    const report = importParsedBill(db, parsed, cash.id);
    expect(report).toMatchObject({ imported: 0, failed: 1 });
    expect(report.failures[0].reason).toContain('缺少可用分类');
  });
});
