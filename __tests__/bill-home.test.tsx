import { render, screen } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import BillHomeScreen from '../src/app/(tabs)/index';
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { createTransaction } from '../src/db/repositories/transactions';
import { createTestDb } from './helpers/testDb';
import { toLocalIso } from '../src/lib/date';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  useFocusEffect: jest.fn(),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

describe('账单首页', () => {
  it('有流水时按日分组渲染分类、备注与金额', async () => {
    const { db } = await createTestDb();
    const account = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    const category = createCategory(db, { name: '餐饮', kind: 'expense' });
    createTransaction(db, {
      type: 'expense',
      amount: 2500,
      categoryId: category.id,
      accountId: account.id,
      toAccountId: null,
      occurredAt: toLocalIso(new Date()),
      note: '午饭',
    });

    await render(
      <DbProvider db={db}>
        <BillHomeScreen />
      </DbProvider>,
    );

    expect(screen.getByText('餐饮')).toBeTruthy();
    expect(screen.getByText(/午饭/)).toBeTruthy();
    // 流水行金额与汇总卡「结余」均为 -¥25.00
    expect(screen.getAllByText('-¥25.00').length).toBeGreaterThanOrEqual(1);
  });

  it('无流水时显示空态', async () => {
    const { db } = await createTestDb();

    await render(
      <DbProvider db={db}>
        <BillHomeScreen />
      </DbProvider>,
    );

    expect(screen.getByText('还没有账单')).toBeTruthy();
  });
});
