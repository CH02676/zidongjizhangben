import { and, eq, gte, lt } from 'drizzle-orm';
import { transactions } from '../schema';
import type { AppDb, CategoryKind, TransactionListItem } from '../types';
import { listCategories } from './categories';
import { getMonthSummary, listTransactionsByRange } from './transactions';
import { categoryWithDescendantIds } from '../../features/categories/tree';
import { monthRange } from '../../lib/date';

export interface CategoryStat {
  categoryId: string | null;
  name: string;
  icon: string;
  color: string;
  amount: number;
  percent: number;
}

export interface MonthTrendPoint {
  month: string;
  income: number;
  expense: number;
}

export interface DailyPoint {
  day: string;
  amount: number;
}

export function getCategoryBreakdown(db: AppDb, startIso: string, endIso: string, kind: CategoryKind): CategoryStat[] {
  const allCategories = listCategories(db);
  const byId = new Map(allCategories.map((c) => [c.id, c]));
  const rows = db
    .select({ amount: transactions.amount, categoryId: transactions.categoryId })
    .from(transactions)
    .where(and(eq(transactions.type, kind), gte(transactions.occurredAt, startIso), lt(transactions.occurredAt, endIso)))
    .all();
  const totals = new Map<string, number>();
  let total = 0;
  for (const row of rows) {
    const cat = row.categoryId ? byId.get(row.categoryId) : undefined;
    const root = cat ? (cat.parentId ? byId.get(cat.parentId) ?? cat : cat) : undefined;
    const key = root ? root.id : '__none__';
    totals.set(key, (totals.get(key) ?? 0) + row.amount);
    total += row.amount;
  }
  return [...totals.entries()]
    .map(([key, amount]) => {
      const root = key === '__none__' ? undefined : byId.get(key);
      return {
        categoryId: root ? root.id : null,
        name: root ? root.name : '未分类',
        icon: root ? root.icon : '📦',
        color: root ? root.color : '#6B7280',
        amount,
        percent: total > 0 ? Math.round((amount / total) * 1000) / 10 : 0,
      };
    })
    .sort((a, b) => b.amount - a.amount);
}

export function getMonthlyTrend(db: AppDb, year: string): MonthTrendPoint[] {
  return Array.from({ length: 12 }, (_, i) => {
    const month = `${year}-${String(i + 1).padStart(2, '0')}`;
    const summary = getMonthSummary(db, month);
    return { month, income: summary.income, expense: summary.expense };
  });
}

export function getDailyExpenseSeries(db: AppDb, monthKey: string): DailyPoint[] {
  const { startIso, endIso } = monthRange(monthKey);
  const rows = db
    .select({ occurredAt: transactions.occurredAt, amount: transactions.amount })
    .from(transactions)
    .where(and(eq(transactions.type, 'expense'), gte(transactions.occurredAt, startIso), lt(transactions.occurredAt, endIso)))
    .all();
  const daysInMonth = new Date(Number(monthKey.slice(0, 4)), Number(monthKey.slice(5, 7)), 0).getDate();
  const sums = new Array<number>(daysInMonth).fill(0);
  for (const row of rows) {
    const day = Number(row.occurredAt.slice(8, 10));
    if (day >= 1 && day <= daysInMonth) sums[day - 1] += row.amount;
  }
  return sums.map((amount, i) => ({ day: String(i + 1), amount }));
}

export function listCategoryTransactions(db: AppDb, startIso: string, endIso: string, rootCategoryId: string): TransactionListItem[] {
  const ids = categoryWithDescendantIds(listCategories(db), rootCategoryId);
  return listTransactionsByRange(db, startIso, endIso, { categoryIds: ids });
}
