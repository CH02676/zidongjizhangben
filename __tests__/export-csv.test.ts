import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { createTransaction } from '../src/db/repositories/transactions';
import { buildTransactionsCsv, csvEscape, formatAmountPlain } from '../src/features/export/csv';
import { exportTransactionsCsv } from '../src/features/export/exportTransactions';
import { createTestDb } from './helpers/testDb';

describe('流水 CSV 导出', () => {
  it('金额格式化与 CSV 转义', () => {
    expect(formatAmountPlain(1250)).toBe('12.50');
    expect(formatAmountPlain(5)).toBe('0.05');
    expect(formatAmountPlain(100000)).toBe('1000.00');
    expect(csvEscape('普通文本')).toBe('普通文本');
    expect(csvEscape('含,逗号')).toBe('"含,逗号"');
    expect(csvEscape('含"引号"')).toBe('"含""引号"""');
    expect(csvEscape('含\n换行')).toBe('"含\n换行"');
  });

  it('按月份与全部导出流水，字段完整且带 BOM', async () => {
    const { db } = await createTestDb();
    const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    const debit = createAccount(db, { name: '储蓄卡', type: 'debit', initialBalance: 0 });
    const food = createCategory(db, { name: '餐饮', kind: 'expense' });
    const salary = createCategory(db, { name: '工资', kind: 'income' });
    createTransaction(db, {
      type: 'expense', amount: 1250, categoryId: food.id, accountId: cash.id, toAccountId: null,
      occurredAt: '2026-12-26T12:30:00', note: '午饭,加饮料', merchant: '美团', source: 'wechat', externalId: 'wx-1',
    });
    createTransaction(db, {
      type: 'transfer', amount: 50000, categoryId: null, accountId: cash.id, toAccountId: debit.id,
      occurredAt: '2026-12-01T09:00:00', note: null, merchant: null, source: 'manual',
    });
    createTransaction(db, {
      type: 'income', amount: 300000, categoryId: salary.id, accountId: debit.id, toAccountId: null,
      occurredAt: '2026-11-10T08:00:00', note: '上月', source: 'manual',
    });

    const month = exportTransactionsCsv(db, { month: '2026-12' });
    expect(month.filename).toBe('jishib-transactions-2026-12.csv');
    expect(month.count).toBe(2);
    expect(month.csv.startsWith('﻿交易时间,类型,金额(元),分类,账户,转入账户,商户,备注,来源,交易单号\r\n')).toBe(true);
    expect(month.csv).toContain('2026-12-01 09:00:00,转账,500.00,,现金,储蓄卡,,,手动,');
    expect(month.csv).toContain('2026-12-26 12:30:00,支出,12.50,餐饮,现金,,美团,"午饭,加饮料",微信,wx-1');
    expect(month.csv).not.toContain('上月');

    const all = exportTransactionsCsv(db);
    expect(all.filename).toBe('jishib-transactions-all.csv');
    expect(all.count).toBe(3);
    expect(all.csv.indexOf('2026-11-10')).toBeLessThan(all.csv.indexOf('2026-12-26'));
    expect(() => exportTransactionsCsv(db, { month: '2026-13' })).toThrow('月份格式不正确');
  });

  it('没有流水时仍生成表头', async () => {
    const { db } = await createTestDb();
    const result = exportTransactionsCsv(db);
    expect(result.count).toBe(0);
    expect(buildTransactionsCsv([])).toContain('交易时间,类型');
  });
});
