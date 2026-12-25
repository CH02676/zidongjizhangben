import { validateTransactionDraft, type TransactionDraft } from '../src/features/transactions/validation';

const base: TransactionDraft = {
  type: 'expense', amount: 2500, categoryId: 'c1', accountId: 'a1', toAccountId: null,
  occurredAt: '2026-12-25T09:00:00', note: '',
};

describe('validateTransactionDraft', () => {
  it('合法的支出、收入返回空错误', () => {
    expect(validateTransactionDraft(base)).toEqual({});
    expect(validateTransactionDraft({ ...base, type: 'income' })).toEqual({});
  });

  it('合法的转账不要求分类', () => {
    expect(validateTransactionDraft({ ...base, type: 'transfer', categoryId: null, toAccountId: 'a2' })).toEqual({});
  });

  it.each([null, 0, -1, 1.5, Number.NaN])('金额非法 %p', (amount) => {
    expect(validateTransactionDraft({ ...base, amount }).amount).toBeTruthy();
  });

  it('支出/收入缺分类或账户', () => {
    expect(validateTransactionDraft({ ...base, categoryId: null }).categoryId).toBeTruthy();
    expect(validateTransactionDraft({ ...base, accountId: null }).accountId).toBeTruthy();
  });

  it('转账缺账户或转出转入相同', () => {
    const transfer = { ...base, type: 'transfer' as const, categoryId: null, toAccountId: 'a2' };
    expect(validateTransactionDraft({ ...transfer, accountId: null }).accountId).toBeTruthy();
    expect(validateTransactionDraft({ ...transfer, toAccountId: null }).toAccountId).toBeTruthy();
    expect(validateTransactionDraft({ ...transfer, toAccountId: 'a1' }).toAccountId).toBeTruthy();
  });
});
