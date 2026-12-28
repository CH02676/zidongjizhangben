import type { ExpoSQLiteDatabase } from 'drizzle-orm/expo-sqlite/driver';
import type * as schema from './schema';

export type AppDb = ExpoSQLiteDatabase<typeof schema>;

export type AccountType = 'cash' | 'debit' | 'credit' | 'wechat' | 'alipay' | 'other';
export type CategoryKind = 'expense' | 'income';
export type TransactionType = 'expense' | 'income' | 'transfer';

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  initialBalance: number;
  icon: string;
  color: string;
  sortOrder: number;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AccountInput {
  name: string;
  type: AccountType;
  initialBalance: number;
  icon?: string;
  color?: string;
}

export interface AccountWithBalance extends Account {
  balance: number;
}

export interface Category {
  id: string;
  name: string;
  kind: CategoryKind;
  parentId: string | null;
  icon: string;
  color: string;
  sortOrder: number;
  archived: boolean;
  isSystem: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CategoryInput {
  name: string;
  kind: CategoryKind;
  parentId?: string | null;
  icon?: string;
  color?: string;
}

export interface Transaction {
  id: string;
  type: TransactionType;
  amount: number;
  categoryId: string | null;
  accountId: string;
  toAccountId: string | null;
  occurredAt: string;
  note: string | null;
  merchant: string | null;
  source: string;
  externalId: string | null;
  status: string;
  relatedId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TransactionInput {
  type: TransactionType;
  amount: number;
  categoryId: string | null;
  accountId: string;
  toAccountId: string | null;
  occurredAt: string;
  note?: string | null;
  source?: string;
  externalId?: string | null;
  merchant?: string | null;
  status?: string;
  relatedId?: string | null;
}

export interface TransactionListItem extends Transaction {
  categoryName: string | null;
  categoryIcon: string | null;
  categoryColor: string | null;
  accountName: string;
  toAccountName: string | null;
}

export interface Budget {
  id: string;
  month: string;
  categoryId: string | null;
  amount: number;
  createdAt: string;
  updatedAt: string;
}

export interface BudgetInput {
  month: string;
  categoryId: string | null;
  amount: number;
}

export type RecurringFrequency = 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface RecurringRule {
  id: string;
  type: TransactionType;
  amount: number;
  categoryId: string | null;
  accountId: string;
  toAccountId: string | null;
  note: string | null;
  frequency: RecurringFrequency;
  nextRunAt: string;
  lastRunAt: string | null;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RecurringRuleInput {
  type: TransactionType;
  amount: number;
  categoryId: string | null;
  accountId: string;
  toAccountId: string | null;
  note: string | null;
  frequency: RecurringFrequency;
  nextRunAt: string;
  enabled?: boolean;
}

export type AutoEntrySource = 'wechat' | 'alipay' | 'bank' | 'sms' | 'app';
export type AutoEntryChannel = 'notification' | 'accessibility' | 'sms';
export type PendingEntryType = 'expense' | 'income' | 'transfer';
export type PendingEntryStatus = 'pending' | 'confirmed' | 'ignored';
export type AutoImportRuleSource = AutoEntrySource | 'any';
export type AutoImportMatchType = 'merchant' | 'keyword';

export interface PendingEntry {
  id: string;
  source: AutoEntrySource;
  channel: AutoEntryChannel;
  type: PendingEntryType;
  amount: number;
  merchant: string | null;
  occurredAt: string;
  externalId: string | null;
  eventKey: string | null;
  categoryHint: string | null;
  status: PendingEntryStatus;
  createdAt: string;
  updatedAt: string;
}

export interface PendingEntryInput {
  source: AutoEntrySource;
  channel: AutoEntryChannel;
  type: PendingEntryType;
  amount: number;
  merchant: string | null;
  occurredAt: string;
  externalId: string | null;
  eventKey?: string | null;
  categoryHint?: string | null;
}

export interface AutoImportRule {
  id: string;
  source: AutoImportRuleSource;
  matchType: AutoImportMatchType;
  matchValue: string;
  categoryId: string | null;
  accountId: string | null;
  ignore: boolean;
  hitCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AutoImportRuleInput {
  source: AutoImportRuleSource;
  matchType: AutoImportMatchType;
  matchValue: string;
  categoryId: string | null;
  accountId: string | null;
  ignore: boolean;
}
