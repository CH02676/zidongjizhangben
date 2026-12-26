import type { AccountType, AppDb, AutoEntrySource, CategoryKind, PendingEntry } from '../../db/types';
import { listAccounts } from '../../db/repositories/accounts';
import { listCategories } from '../../db/repositories/categories';

const SOURCE_ACCOUNT_TYPE: Record<AutoEntrySource, AccountType> = {
  wechat: 'wechat',
  alipay: 'alipay',
  bank: 'debit',
  sms: 'debit',
  app: 'debit',
};

export function resolveDefaultAccountId(db: AppDb, source: AutoEntrySource): string | null {
  const accounts = listAccounts(db);
  const preferredType = SOURCE_ACCOUNT_TYPE[source];
  const preferred = accounts.find((a) => a.type === preferredType);
  if (preferred) return preferred.id;
  const debit = accounts.find((a) => a.type === 'debit');
  return debit?.id ?? accounts[0]?.id ?? null;
}

export function resolveDefaultCategoryId(db: AppDb, kind: CategoryKind, hint: string | null): string | null {
  const categories = listCategories(db, kind).filter((c) => !c.archived);
  if (hint) {
    const hinted = categories.find((c) => c.name === hint && c.parentId === null) ?? categories.find((c) => c.name === hint);
    if (hinted) return hinted.id;
  }
  const fallbackName = kind === 'expense' ? '其他' : '其他收入';
  const fallback = categories.find((c) => c.name === fallbackName && c.parentId === null) ?? categories.find((c) => c.name === fallbackName);
  if (fallback) return fallback.id;
  const topLevel = categories.find((c) => c.parentId === null);
  return topLevel?.id ?? categories[0]?.id ?? null;
}

const CREDIT_TARGET_RE = /(信用卡|花呗|还款)/;
const DEBIT_TARGET_RE = /(提现|余额宝|零钱通|本人)/;

export function suggestTransferTargetId(db: AppDb, fromAccountId: string | null, merchant: string | null): string | null {
  const accounts = listAccounts(db).filter((a) => a.id !== fromAccountId);
  if (accounts.length === 0) return null;
  const text = merchant ?? '';
  if (CREDIT_TARGET_RE.test(text)) {
    const credit = accounts.find((a) => a.type === 'credit');
    if (credit) return credit.id;
  }
  if (DEBIT_TARGET_RE.test(text)) {
    const debit = accounts.find((a) => a.type === 'debit');
    if (debit) return debit.id;
  }
  return accounts[0].id;
}

export interface PendingDefaults {
  categoryId: string | null;
  accountId: string | null;
  toAccountId: string | null;
}

export function getPendingDefaults(db: AppDb, pending: PendingEntry): PendingDefaults {
  const accountId = resolveDefaultAccountId(db, pending.source);
  if (pending.type === 'transfer') {
    return { categoryId: null, accountId, toAccountId: suggestTransferTargetId(db, accountId, pending.merchant) };
  }
  return {
    categoryId: resolveDefaultCategoryId(db, pending.type, pending.categoryHint),
    accountId,
    toAccountId: null,
  };
}
