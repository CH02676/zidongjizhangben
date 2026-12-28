import {
  accounts, autoImportRules, budgets, categories, pendingEntries, recurringRules, settings, transactions,
} from '../../db/schema';
import type {
  Account, AppDb, AutoImportRule, Budget, Category, PendingEntry, RecurringRule, Transaction,
} from '../../db/types';
import { toLocalIso } from '../../lib/date';

export const BACKUP_FORMAT = 'jishib-backup';
export const BACKUP_VERSION = 1;

export interface BackupData {
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  recurringRules: RecurringRule[];
  autoImportRules: AutoImportRule[];
  pendingEntries: PendingEntry[];
  settings: { key: string; value: string }[];
}

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  data: BackupData;
}

export interface BackupSummary {
  accounts: number;
  categories: number;
  transactions: number;
  budgets: number;
  recurringRules: number;
  autoImportRules: number;
  pendingEntries: number;
  settings: number;
}

export function summarizeBackupData(data: BackupData): BackupSummary {
  return {
    accounts: data.accounts.length,
    categories: data.categories.length,
    transactions: data.transactions.length,
    budgets: data.budgets.length,
    recurringRules: data.recurringRules.length,
    autoImportRules: data.autoImportRules.length,
    pendingEntries: data.pendingEntries.length,
    settings: data.settings.length,
  };
}

/** 读取当前数据库全部数据生成备份对象（不含通知/界面原文，仅解析后的业务数据）。 */
export function createBackup(db: AppDb, nowIso: string = toLocalIso(new Date())): BackupFile {
  const data: BackupData = {
    accounts: db.select().from(accounts).all() as Account[],
    categories: db.select().from(categories).all() as Category[],
    transactions: db.select().from(transactions).all() as Transaction[],
    budgets: db.select().from(budgets).all() as Budget[],
    recurringRules: db.select().from(recurringRules).all() as RecurringRule[],
    autoImportRules: db.select().from(autoImportRules).all() as AutoImportRule[],
    pendingEntries: db.select().from(pendingEntries).all() as PendingEntry[],
    settings: db.select().from(settings).all() as { key: string; value: string }[],
  };
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: nowIso, data };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertFormat(condition: boolean): asserts condition {
  if (!condition) throw new Error('备份文件格式不正确');
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function isInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

function isBool(value: unknown): value is boolean {
  return typeof value === 'boolean';
}

function isOneOf(value: unknown, allowed: readonly string[]): boolean {
  return typeof value === 'string' && allowed.includes(value);
}

function assertArray(value: unknown): asserts value is unknown[] {
  assertFormat(Array.isArray(value));
}

function assertRows(rows: unknown[], check: (row: Record<string, unknown>) => void): void {
  for (const row of rows) {
    assertFormat(isRecord(row));
    check(row);
  }
}

function validateData(raw: unknown): BackupData {
  assertFormat(isRecord(raw));
  assertArray(raw.accounts);
  assertArray(raw.categories);
  assertArray(raw.transactions);
  assertArray(raw.budgets);
  assertArray(raw.recurringRules);
  assertArray(raw.autoImportRules);
  assertArray(raw.pendingEntries);
  assertArray(raw.settings);

  assertRows(raw.accounts, (r) => {
    assertFormat(isString(r.id) && isString(r.name));
    assertFormat(isOneOf(r.type, ['cash', 'debit', 'credit', 'wechat', 'alipay', 'other']));
    assertFormat(isInt(r.initialBalance) && isString(r.icon) && isString(r.color));
    assertFormat(isInt(r.sortOrder) && isBool(r.archived) && isString(r.createdAt) && isString(r.updatedAt));
  });
  assertRows(raw.categories, (r) => {
    assertFormat(isString(r.id) && isString(r.name) && isOneOf(r.kind, ['expense', 'income']));
    assertFormat(isNullableString(r.parentId) && isString(r.icon) && isString(r.color));
    assertFormat(isInt(r.sortOrder) && isBool(r.archived) && isBool(r.isSystem));
    assertFormat(isString(r.createdAt) && isString(r.updatedAt));
  });
  assertRows(raw.transactions, (r) => {
    assertFormat(isString(r.id) && isOneOf(r.type, ['expense', 'income', 'transfer']) && isInt(r.amount));
    assertFormat(isNullableString(r.categoryId) && isString(r.accountId) && isNullableString(r.toAccountId));
    assertFormat(isString(r.occurredAt) && isNullableString(r.note) && isNullableString(r.merchant));
    assertFormat(isString(r.source) && isNullableString(r.externalId) && isString(r.status));
    assertFormat(isNullableString(r.relatedId) && isString(r.createdAt) && isString(r.updatedAt));
  });
  assertRows(raw.budgets, (r) => {
    assertFormat(isString(r.id) && isString(r.month) && isNullableString(r.categoryId));
    assertFormat(isInt(r.amount) && isString(r.createdAt) && isString(r.updatedAt));
  });
  assertRows(raw.recurringRules, (r) => {
    assertFormat(isString(r.id) && isOneOf(r.type, ['expense', 'income', 'transfer']) && isInt(r.amount));
    assertFormat(isNullableString(r.categoryId) && isString(r.accountId) && isNullableString(r.toAccountId));
    assertFormat(isNullableString(r.note) && isOneOf(r.frequency, ['daily', 'weekly', 'monthly', 'yearly']));
    assertFormat(isString(r.nextRunAt) && isNullableString(r.lastRunAt) && isBool(r.enabled));
    assertFormat(isString(r.createdAt) && isString(r.updatedAt));
  });
  assertRows(raw.autoImportRules, (r) => {
    assertFormat(isString(r.id) && isString(r.source) && isOneOf(r.matchType, ['merchant', 'keyword']));
    assertFormat(isString(r.matchValue) && isNullableString(r.categoryId) && isNullableString(r.accountId));
    assertFormat(isBool(r.ignore) && isInt(r.hitCount) && isString(r.createdAt) && isString(r.updatedAt));
  });
  assertRows(raw.pendingEntries, (r) => {
    assertFormat(isString(r.id) && isString(r.source) && isString(r.channel));
    assertFormat(isOneOf(r.type, ['expense', 'income', 'transfer']) && isInt(r.amount));
    assertFormat(isNullableString(r.merchant) && isString(r.occurredAt) && isNullableString(r.externalId));
    assertFormat(r.eventKey === undefined || isNullableString(r.eventKey));
    assertFormat(isNullableString(r.categoryHint) && isOneOf(r.status, ['pending', 'confirmed', 'ignored']));
    assertFormat(isString(r.createdAt) && isString(r.updatedAt));
  });
  assertRows(raw.settings, (r) => {
    assertFormat(isString(r.key) && isString(r.value));
  });

  const accountIds = new Set(raw.accounts.map((r) => (r as { id: string }).id));
  const categoryIds = new Set(raw.categories.map((r) => (r as { id: string }).id));
  for (const row of raw.transactions as Transaction[]) {
    assertFormat(accountIds.has(row.accountId));
    assertFormat(row.toAccountId === null || accountIds.has(row.toAccountId));
    assertFormat(row.categoryId === null || categoryIds.has(row.categoryId));
  }
  for (const row of raw.recurringRules as RecurringRule[]) {
    assertFormat(accountIds.has(row.accountId));
    assertFormat(row.toAccountId === null || accountIds.has(row.toAccountId));
    assertFormat(row.categoryId === null || categoryIds.has(row.categoryId));
  }
  for (const row of raw.budgets as Budget[]) {
    assertFormat(row.categoryId === null || categoryIds.has(row.categoryId));
  }
  for (const row of raw.pendingEntries as PendingEntry[]) {
    assertFormat(row.source !== undefined && row.channel !== undefined);
  }

  const pendingEntries = (raw.pendingEntries as PendingEntry[]).map((row) => ({
    ...row,
    eventKey: row.eventKey ?? null,
  }));

  return {
    accounts: raw.accounts as Account[],
    categories: raw.categories as Category[],
    transactions: raw.transactions as Transaction[],
    budgets: raw.budgets as Budget[],
    recurringRules: raw.recurringRules as RecurringRule[],
    autoImportRules: raw.autoImportRules as AutoImportRule[],
    pendingEntries,
    settings: raw.settings as { key: string; value: string }[],
  };
}

/** 解析并校验备份文本；格式错误或版本不兼容时抛出中文错误。 */
export function parseBackup(text: string): BackupFile {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('备份文件不是有效的 JSON');
  }
  assertFormat(isRecord(raw));
  if (raw.format !== BACKUP_FORMAT) throw new Error('无法识别的备份文件格式');
  if (typeof raw.version !== 'number' || !Number.isInteger(raw.version)) throw new Error('备份文件格式不正确');
  if (raw.version > BACKUP_VERSION) throw new Error('备份文件版本过新，请更新应用后再恢复');
  if (raw.version !== BACKUP_VERSION) throw new Error('不支持的备份文件版本');
  assertFormat(isString(raw.exportedAt));
  const data = validateData(raw.data);
  return { format: BACKUP_FORMAT, version: raw.version, exportedAt: raw.exportedAt, data };
}

/** 用备份整体替换当前数据（单事务，失败回滚）；返回恢复后的数据条数。 */
export function restoreBackup(db: AppDb, backup: BackupFile): BackupSummary {
  const data = validateData(backup.data);
  db.transaction((tx) => {
    const txDb = tx as unknown as AppDb;
    txDb.delete(transactions).run();
    txDb.delete(pendingEntries).run();
    txDb.delete(autoImportRules).run();
    txDb.delete(recurringRules).run();
    txDb.delete(budgets).run();
    txDb.delete(categories).run();
    txDb.delete(accounts).run();
    txDb.delete(settings).run();
    if (data.accounts.length > 0) txDb.insert(accounts).values(data.accounts).run();
    if (data.categories.length > 0) txDb.insert(categories).values(data.categories).run();
    if (data.transactions.length > 0) txDb.insert(transactions).values(data.transactions).run();
    if (data.budgets.length > 0) txDb.insert(budgets).values(data.budgets).run();
    if (data.recurringRules.length > 0) txDb.insert(recurringRules).values(data.recurringRules).run();
    if (data.autoImportRules.length > 0) txDb.insert(autoImportRules).values(data.autoImportRules).run();
    if (data.pendingEntries.length > 0) txDb.insert(pendingEntries).values(data.pendingEntries).run();
    if (data.settings.length > 0) txDb.insert(settings).values(data.settings).run();
  });
  return summarizeBackupData(data);
}

export function restoreBackupFromText(db: AppDb, text: string): BackupSummary {
  return restoreBackup(db, parseBackup(text));
}

export function summarizeBackup(backup: BackupFile): BackupSummary {
  return summarizeBackupData(backup.data);
}
