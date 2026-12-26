import { sql } from 'drizzle-orm';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';
import {
  accounts, autoImportRules, budgets, categories, pendingEntries, recurringRules, settings, transactions,
} from '../../db/schema';
import { ensureSeeded } from '../../db/seed';
import { deleteSetting, getSetting, setSetting } from '../../db/repositories/settings';
import type { AppDb } from '../../db/types';
import { WECHAT_NOTICE_HIDDEN_SETTING } from '../auto-entry/wechat-notice';
import { getLegalConsentInfo } from '../legal/consent';

export const AUTO_ENTRY_NOTIFICATION_SETTING = 'auto_entry_channel_notification';
export const AUTO_ENTRY_ACCESSIBILITY_SETTING = 'auto_entry_channel_accessibility';

export interface PrivacySummary {
  transactions: number;
  pendingEntries: number;
  autoImportRules: number;
  budgets: number;
  recurringRules: number;
  accounts: number;
  categories: number;
  settings: number;
  notificationChannel: boolean;
  accessibilityChannel: boolean;
  consentVersion: string | null;
  consentAcceptedAt: string | null;
}

function countRows(db: AppDb, table: SQLiteTable): number {
  return db.select({ count: sql<number>`count(*)` }).from(table).get()?.count ?? 0;
}

export function loadPrivacySummary(db: AppDb, revision: number): PrivacySummary {
  if (revision < 0) {
    return {
      transactions: 0, pendingEntries: 0, autoImportRules: 0, budgets: 0, recurringRules: 0,
      accounts: 0, categories: 0, settings: 0, notificationChannel: false, accessibilityChannel: false,
      consentVersion: null, consentAcceptedAt: null,
    };
  }
  const consent = getLegalConsentInfo(db);
  return {
    transactions: countRows(db, transactions),
    pendingEntries: countRows(db, pendingEntries),
    autoImportRules: countRows(db, autoImportRules),
    budgets: countRows(db, budgets),
    recurringRules: countRows(db, recurringRules),
    accounts: countRows(db, accounts),
    categories: countRows(db, categories),
    settings: countRows(db, settings),
    notificationChannel: getSetting(db, AUTO_ENTRY_NOTIFICATION_SETTING) !== '0',
    accessibilityChannel: getSetting(db, AUTO_ENTRY_ACCESSIBILITY_SETTING) !== '0',
    consentVersion: consent.version,
    consentAcceptedAt: consent.acceptedAt,
  };
}

export type ClearPrivacyScope = 'transactions' | 'pending' | 'autoRules' | 'all';

export function clearPrivacyData(db: AppDb, scope: ClearPrivacyScope): void {
  if (scope === 'transactions') {
    db.delete(transactions).run();
    return;
  }
  if (scope === 'pending') {
    db.delete(pendingEntries).run();
    return;
  }
  if (scope === 'autoRules') {
    db.delete(autoImportRules).run();
    return;
  }
  db.transaction((tx) => {
    tx.delete(transactions).run();
    tx.delete(pendingEntries).run();
    tx.delete(autoImportRules).run();
    tx.delete(budgets).run();
    tx.delete(recurringRules).run();
    tx.delete(accounts).run();
    tx.delete(categories).run();
    tx.delete(settings).run();
  });
  ensureSeeded(db);
}

/** 撤回自动记账同意：关闭通知监听与无障碍通道，并清除微信隐藏通知提示标记。 */
export function revokeAutoEntryConsent(db: AppDb): void {
  setSetting(db, AUTO_ENTRY_NOTIFICATION_SETTING, '0');
  setSetting(db, AUTO_ENTRY_ACCESSIBILITY_SETTING, '0');
  deleteSetting(db, WECHAT_NOTICE_HIDDEN_SETTING);
}
