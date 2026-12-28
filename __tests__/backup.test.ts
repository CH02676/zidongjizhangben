import { createAccount, listAccounts } from '../src/db/repositories/accounts';
import { createCategory, listCategories } from '../src/db/repositories/categories';
import { createRecurringRule, listRecurringRules } from '../src/db/repositories/recurringRules';
import { getSetting, setSetting } from '../src/db/repositories/settings';
import { createTransaction, listTransactionsByRange } from '../src/db/repositories/transactions';
import { upsertAutoImportRule, listAutoImportRules } from '../src/db/repositories/autoImportRules';
import { createPendingEntry, listPendingEntries } from '../src/db/repositories/pendingEntries';
import { saveBudget, listBudgets } from '../src/db/repositories/budgets';
import {
  BACKUP_FORMAT, BACKUP_VERSION, createBackup, parseBackup, restoreBackup, restoreBackupFromText,
} from '../src/features/backup/backup';
import { createTestDb } from './helpers/testDb';

async function seedFull(db: Awaited<ReturnType<typeof createTestDb>>['db']) {
  const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 12345 });
  const debit = createAccount(db, { name: '储蓄卡', type: 'debit', initialBalance: 50000 });
  const food = createCategory(db, { name: '餐饮', kind: 'expense' });
  const salary = createCategory(db, { name: '工资', kind: 'income' });
  createTransaction(db, {
    type: 'expense', amount: 1250, categoryId: food.id, accountId: cash.id, toAccountId: null,
    occurredAt: '2026-12-26T12:30:00', note: '午饭', merchant: '美团', source: 'wechat', externalId: 'wx-1',
  });
  createTransaction(db, {
    type: 'transfer', amount: 10000, categoryId: null, accountId: cash.id, toAccountId: debit.id,
    occurredAt: '2026-12-25T09:00:00', note: null, source: 'manual',
  });
  saveBudget(db, { month: '2026-12', categoryId: food.id, amount: 100000 });
  createRecurringRule(db, {
    type: 'income', amount: 800000, categoryId: salary.id, accountId: debit.id, toAccountId: null,
    note: '工资', frequency: 'monthly', nextRunAt: '2027-01-10T09:00:00',
  });
  upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: '美团', categoryId: food.id, accountId: cash.id, ignore: false });
  createPendingEntry(db, {
    source: 'wechat', channel: 'notification', type: 'expense', amount: 100, merchant: '待确认',
    occurredAt: '2026-12-26T10:00:00', externalId: null, categoryHint: null,
  });
  setSetting(db, 'budget_reminder_time', '20:00');
  return { cash, debit, food, salary };
}

describe('完整备份导出与恢复', () => {
  it('导出全部数据并可完整恢复（整体替换）', async () => {
    const { db } = await createTestDb();
    await seedFull(db);
    const backup = createBackup(db, '2026-12-26T15:00:00');
    expect(backup).toMatchObject({ format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: '2026-12-26T15:00:00' });
    expect(backup.data.accounts).toHaveLength(2);
    expect(backup.data.transactions).toHaveLength(2);
    expect(backup.data.budgets).toHaveLength(1);
    expect(backup.data.recurringRules).toHaveLength(1);
    expect(backup.data.autoImportRules).toHaveLength(1);
    expect(backup.data.pendingEntries).toHaveLength(1);
    expect(backup.data.settings.find((s) => s.key === 'budget_reminder_time')?.value).toBe('20:00');

    // 导出可序列化为 JSON 并重新解析恢复
    const text = JSON.stringify(backup);
    const parsed = parseBackup(text);
    const summary = restoreBackupFromText(db, text);
    expect(summary).toMatchObject({ accounts: 2, transactions: 2, budgets: 1, recurringRules: 1, autoImportRules: 1, pendingEntries: 1, settings: 1 });
    expect(listAccounts(db)).toHaveLength(2);
    expect(listCategories(db)).toHaveLength(2);
    expect(listTransactionsByRange(db, '2000-01-01T00:00:00', '2100-01-01T00:00:00')).toHaveLength(2);
    expect(listBudgets(db, '2026-12')).toHaveLength(1);
    expect(listRecurringRules(db)).toHaveLength(1);
    expect(listAutoImportRules(db)).toHaveLength(1);
    expect(listPendingEntries(db)).toHaveLength(1);
    expect(getSetting(db, 'budget_reminder_time')).toBe('20:00');
    expect(parsed.exportedAt).toBe('2026-12-26T15:00:00');
  });

  it('兼容缺少 eventKey 的旧备份，恢复后 eventKey 为 null', async () => {
    const { db } = await createTestDb();
    await seedFull(db);
    const backup = createBackup(db);
    const legacy = {
      ...backup,
      data: {
        ...backup.data,
        pendingEntries: backup.data.pendingEntries.map((row) => {
          const { eventKey: _omit, ...rest } = row;
          return rest;
        }),
      },
    };
    const parsed = parseBackup(JSON.stringify(legacy));
    expect(parsed.data.pendingEntries[0].eventKey).toBeNull();
    restoreBackup(db, parsed);
    expect(listPendingEntries(db)[0].eventKey).toBeNull();
  });

  it('恢复会清除备份中不存在的当前数据', async () => {
    const { db } = await createTestDb();
    const { cash } = await seedFull(db);
    const backup = createBackup(db);
    createTransaction(db, {
      type: 'expense', amount: 999, categoryId: backup.data.categories[0].id, accountId: cash.id, toAccountId: null,
      occurredAt: '2026-12-27T10:00:00', note: '额外', source: 'manual',
    });
    setSetting(db, 'extra_key', '1');
    restoreBackup(db, backup);
    expect(listTransactionsByRange(db, '2000-01-01T00:00:00', '2100-01-01T00:00:00')).toHaveLength(2);
    expect(getSetting(db, 'extra_key')).toBeNull();
  });

  it('拒绝非法 JSON、错误格式、不兼容版本与坏数据', async () => {
    const { db } = await createTestDb();
    await seedFull(db);
    const backup = createBackup(db);
    expect(() => parseBackup('not json')).toThrow('备份文件不是有效的 JSON');
    expect(() => parseBackup(JSON.stringify({ ...backup, format: 'other' }))).toThrow('无法识别的备份文件格式');
    expect(() => parseBackup(JSON.stringify({ ...backup, version: BACKUP_VERSION + 1 }))).toThrow('备份文件版本过新');
    expect(() => parseBackup(JSON.stringify({ ...backup, version: 0 }))).toThrow('不支持的备份文件版本');
    expect(() => parseBackup(JSON.stringify({ ...backup, data: { ...backup.data, accounts: 'bad' } }))).toThrow('备份文件格式不正确');
    const brokenRef = {
      ...backup,
      data: { ...backup.data, transactions: [{ ...backup.data.transactions[0], accountId: 'missing' }] },
    };
    expect(() => parseBackup(JSON.stringify(brokenRef))).toThrow('备份文件格式不正确');
    // 解析失败不应改动现有数据
    expect(listTransactionsByRange(db, '2000-01-01T00:00:00', '2100-01-01T00:00:00')).toHaveLength(2);
  });
});
