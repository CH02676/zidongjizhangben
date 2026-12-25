import { and, desc, eq, gte, lt, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { accounts, categories, transactions } from '../schema';
import type { AppDb, Transaction, TransactionInput, TransactionListItem } from '../types';
import { newId } from '../../lib/id';
import { monthRange, toLocalIso } from '../../lib/date';

const toAccounts = alias(accounts, 'to_accounts');

function assertValidInput(input: TransactionInput): void {
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) throw new Error('金额必须大于 0');
  if (!input.occurredAt) throw new Error('缺少发生时间');
  if (input.type === 'transfer') {
    if (!input.toAccountId) throw new Error('请选择转入账户');
    if (input.toAccountId === input.accountId) throw new Error('转出和转入账户不能相同');
  } else if (!input.categoryId) {
    throw new Error('请选择分类');
  }
}

export function createTransaction(db: AppDb, input: TransactionInput): Transaction {
  assertValidInput(input);
  const now = toLocalIso(new Date());
  const row: Transaction = {
    id: newId(), type: input.type, amount: input.amount,
    categoryId: input.type === 'transfer' ? null : input.categoryId,
    accountId: input.accountId,
    toAccountId: input.type === 'transfer' ? input.toAccountId : null,
    occurredAt: input.occurredAt, note: input.note ?? null, merchant: null,
    source: 'manual', externalId: null, status: 'normal', relatedId: null,
    createdAt: now, updatedAt: now,
  };
  db.insert(transactions).values(row).run();
  return row;
}

export function getTransaction(db: AppDb, id: string): Transaction | null {
  return (db.select().from(transactions).where(eq(transactions.id, id)).get() as Transaction | undefined) ?? null;
}

export function updateTransaction(db: AppDb, id: string, input: TransactionInput): void {
  assertValidInput(input);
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
  db.delete(transactions).where(eq(transactions.id, id)).run();
}

export function listTransactionsByRange(db: AppDb, startIso: string, endIso: string): TransactionListItem[] {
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
    .where(and(gte(transactions.occurredAt, startIso), lt(transactions.occurredAt, endIso)))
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
