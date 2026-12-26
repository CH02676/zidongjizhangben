import { asc, eq } from 'drizzle-orm';
import { recurringRules } from '../schema';
import type { AppDb, RecurringFrequency, RecurringRule, RecurringRuleInput } from '../types';
import { getAccount } from './accounts';
import { getCategory } from './categories';
import { newId } from '../../lib/id';
import { toLocalIso } from '../../lib/date';

const RECURRING_TYPES: readonly string[] = ['expense', 'income', 'transfer'];
const RECURRING_FREQUENCIES: readonly string[] = ['daily', 'weekly', 'monthly', 'yearly'];
const LOCAL_ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;

function isValidLocalIso(value: string): boolean {
  if (!LOCAL_ISO_RE.test(value)) return false;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return false;
  return toLocalIso(date) === value;
}

function normalizeInput(db: AppDb, input: RecurringRuleInput): RecurringRuleInput {
  const isTransfer = input.type === 'transfer';
  if (!RECURRING_TYPES.includes(input.type)) throw new Error('交易类型不正确');
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) throw new Error('金额必须大于 0');
  if (!RECURRING_FREQUENCIES.includes(input.frequency)) throw new Error('周期频率不正确');
  if (!isValidLocalIso(input.nextRunAt)) throw new Error('下次生成时间格式不正确');
  if (!input.accountId) throw new Error('请选择账户');
  if (!getAccount(db, input.accountId)) throw new Error('账户不存在');
  if (isTransfer) {
    if (!input.toAccountId) throw new Error('请选择转入账户');
    if (input.toAccountId === input.accountId) throw new Error('转出和转入账户不能相同');
    if (!getAccount(db, input.toAccountId)) throw new Error('账户不存在');
  } else {
    if (!input.categoryId) throw new Error('请选择分类');
    const category = getCategory(db, input.categoryId);
    if (!category) throw new Error('分类不存在');
    if (category.kind !== input.type) throw new Error('分类类型与交易类型不匹配');
  }
  const note = input.note?.trim() ? input.note.trim() : null;
  return {
    ...input,
    categoryId: isTransfer ? null : input.categoryId,
    toAccountId: isTransfer ? input.toAccountId : null,
    note,
    enabled: input.enabled ?? true,
  };
}

export function listRecurringRules(db: AppDb): RecurringRule[] {
  return db.select().from(recurringRules).orderBy(asc(recurringRules.createdAt)).all() as RecurringRule[];
}

export function getRecurringRule(db: AppDb, id: string): RecurringRule | null {
  return (db.select().from(recurringRules).where(eq(recurringRules.id, id)).get() as RecurringRule | undefined) ?? null;
}

export function createRecurringRule(db: AppDb, input: RecurringRuleInput): RecurringRule {
  const normalized = normalizeInput(db, input);
  const now = toLocalIso(new Date());
  const row: RecurringRule = {
    id: newId(),
    type: normalized.type,
    amount: normalized.amount,
    categoryId: normalized.categoryId,
    accountId: normalized.accountId,
    toAccountId: normalized.toAccountId,
    note: normalized.note,
    frequency: normalized.frequency as RecurringFrequency,
    nextRunAt: normalized.nextRunAt,
    lastRunAt: null,
    enabled: normalized.enabled ?? true,
    createdAt: now,
    updatedAt: now,
  };
  db.insert(recurringRules).values(row).run();
  return row;
}

export function updateRecurringRule(db: AppDb, id: string, input: RecurringRuleInput): RecurringRule {
  const existing = getRecurringRule(db, id);
  if (!existing) throw new Error('周期账单不存在');
  const normalized = normalizeInput(db, input);
  const now = toLocalIso(new Date());
  const next: RecurringRule = {
    ...existing,
    type: normalized.type,
    amount: normalized.amount,
    categoryId: normalized.categoryId,
    accountId: normalized.accountId,
    toAccountId: normalized.toAccountId,
    note: normalized.note,
    frequency: normalized.frequency as RecurringFrequency,
    nextRunAt: normalized.nextRunAt,
    enabled: normalized.enabled ?? existing.enabled,
    updatedAt: now,
  };
  db.update(recurringRules)
    .set({
      type: next.type,
      amount: next.amount,
      categoryId: next.categoryId,
      accountId: next.accountId,
      toAccountId: next.toAccountId,
      note: next.note,
      frequency: next.frequency,
      nextRunAt: next.nextRunAt,
      enabled: next.enabled,
      updatedAt: now,
    })
    .where(eq(recurringRules.id, id))
    .run();
  return next;
}

export function setRecurringRuleEnabled(db: AppDb, id: string, enabled: boolean): void {
  if (!getRecurringRule(db, id)) throw new Error('周期账单不存在');
  db.update(recurringRules).set({ enabled, updatedAt: toLocalIso(new Date()) }).where(eq(recurringRules.id, id)).run();
}

export function deleteRecurringRule(db: AppDb, id: string): void {
  if (!getRecurringRule(db, id)) throw new Error('周期账单不存在');
  db.delete(recurringRules).where(eq(recurringRules.id, id)).run();
}

/** 生成到期流水后推进规则进度（仅由周期账单执行器调用）。 */
export function updateRecurringRuleRun(db: AppDb, id: string, lastRunAt: string, nextRunAt: string): void {
  db.update(recurringRules)
    .set({ lastRunAt, nextRunAt, updatedAt: toLocalIso(new Date()) })
    .where(eq(recurringRules.id, id))
    .run();
}
