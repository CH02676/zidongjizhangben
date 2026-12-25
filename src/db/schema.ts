import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const accounts = sqliteTable('accounts', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  type: text('type', { enum: ['cash', 'debit', 'credit', 'wechat', 'alipay', 'other'] }).notNull(),
  initialBalance: integer('initial_balance').notNull().default(0),
  icon: text('icon').notNull().default('💰'),
  color: text('color').notNull().default('#3B6CF6'),
  sortOrder: integer('sort_order').notNull().default(0),
  archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const categories = sqliteTable(
  'categories',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    kind: text('kind', { enum: ['expense', 'income'] }).notNull(),
    parentId: text('parent_id'),
    icon: text('icon').notNull().default('📦'),
    color: text('color').notNull().default('#6B7280'),
    sortOrder: integer('sort_order').notNull().default(0),
    archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
    isSystem: integer('is_system', { mode: 'boolean' }).notNull().default(false),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [index('idx_categories_kind_parent').on(t.kind, t.parentId)],
);

export const transactions = sqliteTable(
  'transactions',
  {
    id: text('id').primaryKey(),
    type: text('type', { enum: ['expense', 'income', 'transfer'] }).notNull(),
    amount: integer('amount').notNull(),
    categoryId: text('category_id'),
    accountId: text('account_id').notNull(),
    toAccountId: text('to_account_id'),
    occurredAt: text('occurred_at').notNull(),
    note: text('note'),
    merchant: text('merchant'),
    source: text('source').notNull().default('manual'),
    externalId: text('external_id'),
    status: text('status').notNull().default('normal'),
    relatedId: text('related_id'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    index('idx_transactions_occurred_at').on(t.occurredAt),
    index('idx_transactions_account_id').on(t.accountId),
    index('idx_transactions_category_id').on(t.categoryId),
    uniqueIndex('uq_transactions_external_id').on(t.externalId),
  ],
);

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

export const budgets = sqliteTable(
  'budgets',
  {
    id: text('id').primaryKey(),
    month: text('month').notNull(),
    categoryId: text('category_id'),
    amount: integer('amount').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [index('idx_budgets_month').on(t.month)],
);
