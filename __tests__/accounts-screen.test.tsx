import { fireEvent, render, screen } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import AccountsScreen from '../src/app/accounts';
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { createTransaction } from '../src/db/repositories/transactions';
import { toLocalIso } from '../src/lib/date';
import { createTestDb } from './helpers/testDb';

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn() }),
  useFocusEffect: jest.fn(),
}));

describe('账户管理页', () => {
  beforeEach(() => {
    mockPush.mockClear();
  });

  it('展示账户名称、类型与含流水的余额', async () => {
    const { db } = await createTestDb();
    const account = createAccount(db, { name: '招行卡', type: 'debit', initialBalance: 10000 });
    const category = createCategory(db, { name: '餐饮', kind: 'expense' });
    createTransaction(db, {
      type: 'expense',
      amount: 2500,
      categoryId: category.id,
      accountId: account.id,
      toAccountId: null,
      occurredAt: toLocalIso(new Date()),
      note: null,
    });

    await render(
      <DbProvider db={db}>
        <AccountsScreen />
      </DbProvider>,
    );

    expect(screen.getByText('招行卡')).toBeTruthy();
    expect(screen.getByText('储蓄卡')).toBeTruthy();
    // 初始余额 100.00 - 支出 25.00 = 75.00
    expect(screen.getByText('¥75.00')).toBeTruthy();
  });

  it('无账户时显示空态', async () => {
    const { db } = await createTestDb();

    await render(
      <DbProvider db={db}>
        <AccountsScreen />
      </DbProvider>,
    );

    expect(screen.getByText('还没有账户')).toBeTruthy();
    expect(screen.queryByText('招行卡')).toBeNull();
  });

  it('点击新增账户与账户行分别跳转到新建与编辑页', async () => {
    const { db } = await createTestDb();
    const account = createAccount(db, { name: '钱包', type: 'debit', initialBalance: 0 });

    await render(
      <DbProvider db={db}>
        <AccountsScreen />
      </DbProvider>,
    );

    await fireEvent.press(screen.getByLabelText('新增账户'));
    expect(mockPush).toHaveBeenCalledWith('/account-edit');

    await fireEvent.press(screen.getByText('钱包'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/account-edit', params: { id: account.id } });
  });
});
