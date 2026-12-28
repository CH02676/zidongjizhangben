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

export const pendingEntries = sqliteTable(
  'pending_entries',
  {
    id: text('id').primaryKey(),
    source: text('source', { enum: ['wechat', 'alipay', 'bank', 'sms', 'app'] }).notNull(),
    channel: text('channel', { enum: ['notification', 'accessibility', 'sms'] }).notNull(),
    type: text('type', { enum: ['expense', 'income', 'transfer'] }).notNull(),
    amount: integer('amount').notNull(),
    merchant: text('merchant'),
    occurredAt: text('occurred_at').notNull(),
    externalId: text('external_id'),
    eventKey: text('event_key'),
    categoryHint: text('category_hint'),
    status: text('status', { enum: ['pending', 'confirmed', 'ignored'] }).notNull().default('pending'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    index('idx_pending_entries_status').on(t.status),
    index('idx_pending_entries_occurred_at').on(t.occurredAt),
  ],
);

export const recurringRules = sqliteTable(
  'recurring_rules',
  {
    id: text('id').primaryKey(),
    type: text('type', { enum: ['expense', 'income', 'transfer'] }).notNull(),
    amount: integer('amount').notNull(),
    categoryId: text('category_id'),
    accountId: text('account_id').notNull(),
    toAccountId: text('to_account_id'),
    note: text('note'),
    frequency: text('frequency', { enum: ['daily', 'weekly', 'monthly', 'yearly'] }).notNull(),
    nextRunAt: text('next_run_at').notNull(),
    lastRunAt: text('last_run_at'),
    enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [index('idx_recurring_rules_next_run_at').on(t.nextRunAt)],
);

export const autoImportRules = sqliteTable(
  'auto_import_rules',
  {
    id: text('id').primaryKey(),
    source: text('source', { enum: ['wechat', 'alipay', 'bank', 'sms', 'app', 'any'] }).notNull(),
    matchType: text('match_type', { enum: ['merchant', 'keyword'] }).notNull(),
    matchValue: text('match_value').notNull(),
    categoryId: text('category_id'),
    accountId: text('account_id'),
    ignore: integer('ignore', { mode: 'boolean' }).notNull().default(false),
    hitCount: integer('hit_count').notNull().default(0),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('uq_auto_import_rules_source_type_value').on(t.source, t.matchType, t.matchValue),
    index('idx_auto_import_rules_match_value').on(t.matchValue),
  ],
);
