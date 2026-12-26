import { clearPrivacyData, loadPrivacySummary, revokeAutoEntryConsent } from '../src/features/privacy/privacyCenter';
import { acceptLegal, hasAcceptedLegal } from '../src/features/legal/consent';
import { WECHAT_NOTICE_HIDDEN_SETTING } from '../src/features/auto-entry/wechat-notice';
import { createAccount, listAccounts } from '../src/db/repositories/accounts';
import { createCategory, listCategories } from '../src/db/repositories/categories';
import { createTransaction, listTransactionsByRange } from '../src/db/repositories/transactions';
import { createPendingEntry, listPendingEntries } from '../src/db/repositories/pendingEntries';
import { listAutoImportRules, upsertAutoImportRule } from '../src/db/repositories/autoImportRules';
import { listBudgets, saveBudget } from '../src/db/repositories/budgets';
import { createRecurringRule, listRecurringRules } from '../src/db/repositories/recurringRules';
import { getSetting, setSetting } from '../src/db/repositories/settings';
import { ensureSeeded } from '../src/db/seed';
import { createTestDb } from './helpers/testDb';

async function seedAll() {
  const { db } = await createTestDb();
  ensureSeeded(db);
  const cash = listAccounts(db)[0];
  const food = listCategories(db).find((c) => c.kind === 'expense')!;
  createTransaction(db, {
    type: 'expense', amount: 1250, categoryId: food.id, accountId: cash.id, toAccountId: null,
    occurredAt: '2026-12-26T12:00:00', note: '午饭', source: 'manual',
  });
  createPendingEntry(db, {
    source: 'wechat', channel: 'notification', type: 'expense', amount: 100, merchant: '美团',
    occurredAt: '2026-12-26T12:01:00', externalId: null,
  });
  upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: '美团', categoryId: food.id, accountId: cash.id, ignore: false });
  saveBudget(db, { month: '2026-12', categoryId: null, amount: 100000 });
  createRecurringRule(db, {
    type: 'expense', amount: 100, categoryId: food.id, accountId: cash.id, toAccountId: null, note: null,
    frequency: 'daily', nextRunAt: '2026-12-27T09:00:00', enabled: true,
  });
  acceptLegal(db, '2026-12-26T10:00:00');
  setSetting(db, WECHAT_NOTICE_HIDDEN_SETTING, '1');
  return { db, cash, food };
}

describe('隐私中心数据层', () => {
  it('统计各类数据数量与自动记账渠道/协议同意状态', async () => {
    const { db } = await seedAll();
    const summary = loadPrivacySummary(db, 1);
    expect(summary.transactions).toBe(1);
    expect(summary.pendingEntries).toBe(1);
    expect(summary.autoImportRules).toBe(1);
    expect(summary.budgets).toBe(1);
    expect(summary.recurringRules).toBe(1);
    expect(summary.accounts).toBeGreaterThan(0);
    expect(summary.categories).toBeGreaterThan(0);
    expect(summary.settings).toBeGreaterThan(0);
    expect(summary.notificationChannel).toBe(true);
    expect(summary.accessibilityChannel).toBe(true);
    expect(summary.consentVersion).toBe('2026-12-26');
    expect(summary.consentAcceptedAt).toBe('2026-12-26T10:00:00');
  });

  it('按范围清空流水、待确认与自动记账规则，不影响其他数据', async () => {
    const { db } = await seedAll();
    clearPrivacyData(db, 'transactions');
    expect(loadPrivacySummary(db, 1).transactions).toBe(0);
    expect(loadPrivacySummary(db, 1).pendingEntries).toBe(1);

    clearPrivacyData(db, 'pending');
    expect(listPendingEntries(db)).toHaveLength(0);
    expect(listAutoImportRules(db)).toHaveLength(1);

    clearPrivacyData(db, 'autoRules');
    expect(listAutoImportRules(db)).toHaveLength(0);
    expect(listBudgets(db, '2026-12')).toHaveLength(1);
    expect(listRecurringRules(db)).toHaveLength(1);
    expect(hasAcceptedLegal(db)).toBe(true);
  });

  it('清空全部数据后业务表清空并重新种子默认账户与分类，协议同意被清除', async () => {
    const { db } = await seedAll();
    clearPrivacyData(db, 'all');
    expect(listTransactionsByRange(db, '2000-01-01T00:00:00', '2100-01-01T00:00:00')).toHaveLength(0);
    expect(listPendingEntries(db)).toHaveLength(0);
    expect(listAutoImportRules(db)).toHaveLength(0);
    expect(listBudgets(db, '2026-12')).toHaveLength(0);
    expect(listRecurringRules(db)).toHaveLength(0);
    expect(listAccounts(db).length).toBeGreaterThan(0);
    expect(listCategories(db).length).toBeGreaterThan(0);
    expect(hasAcceptedLegal(db)).toBe(false);
    expect(getSetting(db, 'auto_entry_channel_notification')).toBeNull();
  });

  it('撤回自动记账同意：关闭两个自动记账通道并清除微信隐藏提示标记', async () => {
    const { db } = await seedAll();
    revokeAutoEntryConsent(db);
    expect(getSetting(db, 'auto_entry_channel_notification')).toBe('0');
    expect(getSetting(db, 'auto_entry_channel_accessibility')).toBe('0');
    expect(getSetting(db, WECHAT_NOTICE_HIDDEN_SETTING)).toBeNull();
    expect(getSetting(db, 'auto_entry_channel_accessibility')).not.toBe('1');
    const summary = loadPrivacySummary(db, 1);
    expect(summary.notificationChannel).toBe(false);
    expect(summary.accessibilityChannel).toBe(false);
    expect(summary.transactions).toBe(1);
  });
});
