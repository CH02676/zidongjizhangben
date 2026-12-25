import { and, eq, isNull } from 'drizzle-orm';
import { budgets } from '../schema';
import type { AppDb, Budget, BudgetInput, Category } from '../types';
import { newId } from '../../lib/id';
import { monthRange, toLocalIso } from '../../lib/date';
import { getCategory, listCategories } from './categories';
import { listTransactionsByRange } from './transactions';

export type BudgetStatus = 'ok' | 'warning' | 'exceeded';

export interface BudgetProgressItem {
  budget: Budget;
  category: Category | null;
  spent: number;
  remaining: number;
  ratio: number;
  status: BudgetStatus;
}

export interface BudgetOverview {
  month: string;
  total: BudgetProgressItem | null;
  categories: BudgetProgressItem[];
}

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function listBudgets(db: AppDb, month: string): Budget[] {
  const rows = db.select().from(budgets).where(eq(budgets.month, month)).all() as Budget[];
  return rows.sort(
    (a, b) => Number(a.categoryId !== null) - Number(b.categoryId !== null) || a.createdAt.localeCompare(b.createdAt),
  );
}

export function getBudget(db: AppDb, id: string): Budget | null {
  return (db.select().from(budgets).where(eq(budgets.id, id)).get() as Budget | undefined) ?? null;
}

export function saveBudget(db: AppDb, input: BudgetInput): Budget {
  if (!MONTH_RE.test(input.month)) throw new Error('月份格式不正确');
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) throw new Error('预算金额必须大于 0');
  if (input.categoryId) {
    const category = getCategory(db, input.categoryId);
    if (!category) throw new Error('分类不存在');
    if (category.kind !== 'expense') throw new Error('只能为支出分类设置预算');
    if (category.parentId !== null) throw new Error('只能为一级支出分类设置预算');
  }
  const existing = db
    .select()
    .from(budgets)
    .where(
      and(
        eq(budgets.month, input.month),
        input.categoryId ? eq(budgets.categoryId, input.categoryId) : isNull(budgets.categoryId),
      ),
    )
    .get() as Budget | undefined;
  const now = toLocalIso(new Date());
  if (existing) {
    db.update(budgets).set({ amount: input.amount, updatedAt: now }).where(eq(budgets.id, existing.id)).run();
    return { ...existing, amount: input.amount, updatedAt: now };
  }
  const row: Budget = {
    id: newId(), month: input.month, categoryId: input.categoryId, amount: input.amount, createdAt: now, updatedAt: now,
  };
  db.insert(budgets).values(row).run();
  return row;
}

export function deleteBudget(db: AppDb, id: string): void {
  const existing = getBudget(db, id);
  if (!existing) throw new Error('预算不存在');
  db.delete(budgets).where(eq(budgets.id, id)).run();
}

function buildProgress(budget: Budget, category: Category | null, spent: number): BudgetProgressItem {
  const ratio = budget.amount > 0 ? spent / budget.amount : 0;
  const status: BudgetStatus = spent > budget.amount ? 'exceeded' : ratio >= 0.8 ? 'warning' : 'ok';
  return { budget, category, spent, remaining: budget.amount - spent, ratio, status };
}

export function getBudgetOverview(db: AppDb, month: string): BudgetOverview {
  const list = listBudgets(db, month);
  const { startIso, endIso } = monthRange(month);
  const expenseItems = listTransactionsByRange(db, startIso, endIso, { type: 'expense' });
  const expenseCategories = listCategories(db, 'expense');
  const byId = new Map(expenseCategories.map((c) => [c.id, c]));
  let totalExpense = 0;
  const spentByRoot = new Map<string, number>();
  for (const item of expenseItems) {
    totalExpense += item.amount;
    const cat = item.categoryId ? byId.get(item.categoryId) : undefined;
    const rootId = cat ? cat.parentId ?? cat.id : null;
    if (rootId) spentByRoot.set(rootId, (spentByRoot.get(rootId) ?? 0) + item.amount);
  }
  let total: BudgetProgressItem | null = null;
  const categories: BudgetProgressItem[] = [];
  for (const budget of list) {
    if (budget.categoryId === null) {
      total = buildProgress(budget, null, totalExpense);
    } else {
      categories.push(buildProgress(budget, getCategory(db, budget.categoryId), spentByRoot.get(budget.categoryId) ?? 0));
    }
  }
  return { month, total, categories };
}
