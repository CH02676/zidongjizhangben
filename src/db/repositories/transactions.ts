import { and, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { accounts, categories, transactions } from '../schema';
import type { AppDb, Transaction, TransactionInput, TransactionListItem } from '../types';
import { newId } from '../../lib/id';
import { monthRange, toLocalIso } from '../../lib/date';

const toAccounts = alias(accounts, 'to_accounts');

const TRANSACTION_TYPES: readonly string[] = ['expense', 'income', 'transfer'];
const TRANSACTION_SOURCES: readonly string[] = ['manual', 'wechat', 'alipay', 'bank', 'sms', 'app', 'csv'];
const TRANSACTION_STATUSES: readonly string[] = ['normal', 'pending_receipt', 'refunded'];
const OCCURRED_AT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;

function accountExists(db: AppDb, id: string): boolean {
  return Boolean(db.select({ id: accounts.id }).from(accounts).where(eq(accounts.id, id)).get());
}

function assertValidInput(db: AppDb, input: TransactionInput): void {
  if (!TRANSACTION_TYPES.includes(input.type)) throw new Error('交易类型不正确');
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) throw new Error('金额必须大于 0');
  if (!input.occurredAt) throw new Error('缺少发生时间');
  if (!OCCURRED_AT_RE.test(input.occurredAt)) throw new Error('发生时间格式不正确');
  if (input.source !== undefined && !TRANSACTION_SOURCES.includes(input.source)) throw new Error('来源不正确');
  if (input.status !== undefined && !TRANSACTION_STATUSES.includes(input.status)) throw new Error('状态不正确');
  if (input.externalId !== undefined && input.externalId !== null && !input.externalId.trim()) throw new Error('交易单号格式不正确');
  if (input.type === 'transfer') {
    if (!input.accountId) throw new Error('请选择转出账户');
    if (!input.toAccountId) throw new Error('请选择转入账户');
    if (input.toAccountId === input.accountId) throw new Error('转出和转入账户不能相同');
    if (!accountExists(db, input.accountId)) throw new Error('账户不存在');
    if (!accountExists(db, input.toAccountId)) throw new Error('账户不存在');
    return;
  }
  if (!input.accountId) throw new Error('请选择账户');
  if (!input.categoryId) throw new Error('请选择分类');
  if (!accountExists(db, input.accountId)) throw new Error('账户不存在');
  const category = db
    .select({ kind: categories.kind })
    .from(categories)
    .where(eq(categories.id, input.categoryId))
    .get();
  if (!category) throw new Error('分类不存在');
  if (category.kind !== input.type) throw new Error('分类类型与交易类型不匹配');
}

export function createTransaction(db: AppDb, input: TransactionInput): Transaction {
  assertValidInput(db, input);
  const externalId = input.externalId ?? null;
  if (externalId && getTransactionByExternalId(db, externalId)) throw new Error('交易单号已存在');
  const now = toLocalIso(new Date());
  const row: Transaction = {
    id: newId(), type: input.type, amount: input.amount,
    categoryId: input.type === 'transfer' ? null : input.categoryId,
    accountId: input.accountId,
    toAccountId: input.type === 'transfer' ? input.toAccountId : null,
    occurredAt: input.occurredAt, note: input.note ?? null,
    merchant: input.merchant ?? null,
    source: input.source ?? 'manual', externalId, status: input.status ?? 'normal', relatedId: input.relatedId ?? null,
    createdAt: now, updatedAt: now,
  };
  db.insert(transactions).values(row).run();
  return row;
}

export function getTransaction(db: AppDb, id: string): Transaction | null {
  return (db.select().from(transactions).where(eq(transactions.id, id)).get() as Transaction | undefined) ?? null;
}

export function getTransactionByExternalId(db: AppDb, externalId: string): Transaction | null {
  if (!externalId) return null;
  return (db.select().from(transactions).where(eq(transactions.externalId, externalId)).get() as Transaction | undefined) ?? null;
}

export function setTransactionStatus(db: AppDb, id: string, status: string): void {
  if (!TRANSACTION_STATUSES.includes(status)) throw new Error('状态不正确');
  if (!getTransaction(db, id)) throw new Error('记录不存在');
  db.update(transactions).set({ status, updatedAt: toLocalIso(new Date()) }).where(eq(transactions.id, id)).run();
}

export function updateTransaction(db: AppDb, id: string, input: TransactionInput): void {
  if (!getTransaction(db, id)) throw new Error('记录不存在');
  assertValidInput(db, input);
  db.update(transactions)
    .set({
      type: input.type, amount: input.amount,
      categoryId: input.type === 'transfer' ? null : input.categoryId,
      accountId: input.accountId,
      toAccountId: input.type === 'transfer' ? input.toAccountId : null,
      occurredAt: input.occurredAt, note: input.note ?? null,
      updatedAt: toLocalIso(new Date()),
    })
    .where(eq(transactions.id, id))
    .run();
}

export function deleteTransaction(db: AppDb, id: string): void {
  if (!getTransaction(db, id)) throw new Error('记录不存在');
  db.delete(transactions).where(eq(transactions.id, id)).run();
}

/** 撤销删除：按原样恢复流水（保留原 id、时间、来源、单号与状态）。 */
export function restoreTransaction(db: AppDb, row: Transaction): void {
  if (!row.id || !row.accountId) throw new Error('记录不存在');
  if (getTransaction(db, row.id)) throw new Error('记录已存在');
  db.insert(transactions).values({
    id: row.id, type: row.type, amount: row.amount, categoryId: row.categoryId, accountId: row.accountId,
    toAccountId: row.toAccountId, occurredAt: row.occurredAt, note: row.note, merchant: row.merchant,
    source: row.source, externalId: row.externalId, status: row.status, relatedId: row.relatedId,
    createdAt: row.createdAt, updatedAt: row.updatedAt,
  }).run();
}

export interface TransactionRangeFilter {
  categoryIds?: string[];
  type?: 'expense' | 'income';
}

export function listTransactionsByRange(
  db: AppDb,
  startIso: string,
  endIso: string,
  filter: TransactionRangeFilter = {},
): TransactionListItem[] {
  const conditions = [gte(transactions.occurredAt, startIso), lt(transactions.occurredAt, endIso)];
  if (filter.type) conditions.push(eq(transactions.type, filter.type));
  if (filter.categoryIds && filter.categoryIds.length > 0) conditions.push(inArray(transactions.categoryId, filter.categoryIds));
  return db
    .select({
      id: transactions.id, type: transactions.type, amount: transactions.amount, categoryId: transactions.categoryId,
      accountId: transactions.accountId, toAccountId: transactions.toAccountId, occurredAt: transactions.occurredAt,
      note: transactions.note, merchant: transactions.merchant, source: transactions.source, externalId: transactions.externalId,
      status: transactions.status, relatedId: transactions.relatedId, createdAt: transactions.createdAt, updatedAt: transactions.updatedAt,
      categoryName: categories.name, categoryIcon: categories.icon, categoryColor: categories.color,
      accountName: accounts.name, toAccountName: toAccounts.name,
    })
    .from(transactions)
    .leftJoin(categories, eq(transactions.categoryId, categories.id))
    .innerJoin(accounts, eq(transactions.accountId, accounts.id))
    .leftJoin(toAccounts, eq(transactions.toAccountId, toAccounts.id))
    .where(and(...conditions))
    .orderBy(desc(transactions.occurredAt), desc(transactions.createdAt))
    .all() as TransactionListItem[];
}

export function getMonthSummary(db: AppDb, monthKey: string): { income: number; expense: number; balance: number } {
  const { startIso, endIso } = monthRange(monthKey);
  const row = db
    .select({
      income: sql<number>`coalesce(sum(case when ${transactions.type} = 'income' then ${transactions.amount} else 0 end), 0)`,
      expense: sql<number>`coalesce(sum(case when ${transactions.type} = 'expense' then ${transactions.amount} else 0 end), 0)`,
    })
    .from(transactions)
    .where(and(gte(transactions.occurredAt, startIso), lt(transactions.occurredAt, endIso)))
    .get();
  const income = row?.income ?? 0;
  const expense = row?.expense ?? 0;
  return { income, expense, balance: income - expense };
}
