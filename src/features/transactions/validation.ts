import type { TransactionType } from '../../db/types';

export interface TransactionDraft {
  type: TransactionType;
  amount: number | null;
  categoryId: string | null;
  accountId: string | null;
  toAccountId: string | null;
  occurredAt: string;
  note: string;
}

export type TransactionField = 'amount' | 'categoryId' | 'accountId' | 'toAccountId';
export type FieldErrors = Partial<Record<TransactionField, string>>;

export function validateTransactionDraft(draft: TransactionDraft): FieldErrors {
  const errors: FieldErrors = {};
  if (draft.amount === null || !Number.isSafeInteger(draft.amount) || draft.amount <= 0) {
    errors.amount = '请输入大于 0 的金额';
  }
  if (draft.type === 'transfer') {
    if (!draft.accountId) errors.accountId = '请选择转出账户';
    if (!draft.toAccountId) errors.toAccountId = '请选择转入账户';
    if (draft.accountId && draft.toAccountId && draft.accountId === draft.toAccountId) {
      errors.toAccountId = '转出和转入账户不能相同';
    }
  } else {
    if (!draft.categoryId) errors.categoryId = '请选择分类';
    if (!draft.accountId) errors.accountId = '请选择账户';
  }
  return errors;
}
