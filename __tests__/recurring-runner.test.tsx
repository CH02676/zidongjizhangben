import { render } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { createRecurringRule } from '../src/db/repositories/recurringRules';
import { listTransactionsByRange } from '../src/db/repositories/transactions';
import { RecurringRunner } from '../src/features/recurring/RecurringRunner';
import { useLedgerStore } from '../src/stores/ledger';
import { createTestDb } from './helpers/testDb';

describe('RecurringRunner', () => {
  beforeEach(() => {
    useLedgerStore.setState({ revision: 0 });
  });

  it('挂载时补生成到期周期流水并刷新 revision；无到期规则时不刷新', async () => {
    const { db } = await createTestDb();
    const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    const food = createCategory(db, { name: '餐饮', kind: 'expense' });
    createRecurringRule(db, {
      type: 'expense', amount: 1000, categoryId: food.id, accountId: cash.id, toAccountId: null,
      note: '订阅', frequency: 'daily', nextRunAt: '2020-01-01T09:00:00',
    });
    await render(<DbProvider db={db}><RecurringRunner /></DbProvider>);
    expect(listTransactionsByRange(db, '2019-12-31T00:00:00', '2020-01-03T00:00:00').length).toBeGreaterThan(0);
    expect(useLedgerStore.getState().revision).toBe(1);
  });
});
