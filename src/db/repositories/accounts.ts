import { asc, eq, getTableColumns, sql } from 'drizzle-orm';
import { accounts } from '../schema';
import type { Account, AccountInput, AccountWithBalance, AppDb } from '../types';
import { newId } from '../../lib/id';
import { toLocalIso } from '../../lib/date';
import { ACCOUNT_TYPE_VALUES, accountTypeIcon } from '../../features/accounts/meta';

function assertAccountInput(input: AccountInput): void {
  if (!input.name.trim()) throw new Error('请输入账户名称');
  if (!ACCOUNT_TYPE_VALUES.includes(input.type)) throw new Error('账户类型不正确');
  if (!Number.isSafeInteger(input.initialBalance)) throw new Error('初始余额格式不正确');
}

export function listAccounts(db: AppDb, options: { includeArchived?: boolean } = {}): Account[] {
  const rows = db.select().from(accounts).orderBy(asc(accounts.sortOrder), asc(accounts.createdAt)).all() as Account[];
  return options.includeArchived ? rows : rows.filter((a) => !a.archived);
}

export function getAccount(db: AppDb, id: string): Account | null {
  return (db.select().from(accounts).where(eq(accounts.id, id)).get() as Account | undefined) ?? null;
}

export function createAccount(db: AppDb, input: AccountInput): Account {
  assertAccountInput(input);
  const maxRow = db.select({ max: sql<number>`coalesce(max(${accounts.sortOrder}), 0)` }).from(accounts).get();
  const now = toLocalIso(new Date());
  const row: Account = {
    id: newId(),
    name: input.name.trim(),
    type: input.type,
    initialBalance: input.initialBalance,
    icon: input.icon ?? accountTypeIcon(input.type),
    color: input.color ?? '#3B6CF6',
    sortOrder: (maxRow?.max ?? 0) + 1,
    archived: false,
    createdAt: now,
    updatedAt: now,
  };
  db.insert(accounts).values(row).run();
  return row;
}

export function updateAccount(db: AppDb, id: string, input: AccountInput): void {
  const existing = getAccount(db, id);
  if (!existing) throw new Error('账户不存在');
  assertAccountInput(input);
  db.update(accounts)
    .set({
      name: input.name.trim(),
      type: input.type,
      initialBalance: input.initialBalance,
      icon: input.icon ?? existing.icon,
      color: input.color ?? existing.color,
      updatedAt: toLocalIso(new Date()),
    })
    .where(eq(accounts.id, id))
    .run();
}

export function setAccountArchived(db: AppDb, id: string, archived: boolean): void {
  db.update(accounts).set({ archived, updatedAt: toLocalIso(new Date()) }).where(eq(accounts.id, id)).run();
}

export function listAccountsWithBalances(db: AppDb, options: { includeArchived?: boolean } = {}): AccountWithBalance[] {
  const balance = sql<number>`${accounts.initialBalance} + coalesce((
    select sum(case
      when t.type = 'income' then t.amount
      when t.type = 'expense' then -t.amount
      when t.type = 'transfer' and t.account_id = "accounts"."id" then -t.amount
      when t.type = 'transfer' and t.to_account_id = "accounts"."id" then t.amount
      else 0 end)
    from transactions t
    where t.account_id = "accounts"."id" or t.to_account_id = "accounts"."id"
  ), 0)`;
  const rows = db
    .select({ ...getTableColumns(accounts), balance })
    .from(accounts)
    .orderBy(asc(accounts.sortOrder), asc(accounts.createdAt))
    .all() as AccountWithBalance[];
  return options.includeArchived ? rows : rows.filter((a) => !a.archived);
}
