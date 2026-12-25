import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import AccountsScreen from '../src/app/accounts';
import { createAccount, setAccountArchived } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { createTransaction } from '../src/db/repositories/transactions';
import { toLocalIso } from '../src/lib/date';
import { useLedgerStore } from '../src/stores/ledger';
import { createTestDb } from './helpers/testDb';

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, navigate: mockPush, back: jest.fn() }),
  useFocusEffect: jest.fn(),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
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

  it('revision 变化后刷新账户列表（新增账户立即显示）', async () => {
    const { db } = await createTestDb();

    await render(
      <DbProvider db={db}>
        <AccountsScreen />
      </DbProvider>,
    );

    expect(screen.queryByText('新账户')).toBeNull();

    createAccount(db, { name: '新账户', type: 'cash', initialBalance: 0 });
    await act(() => {
      useLedgerStore.getState().bumpRevision();
    });

    expect(screen.getByText('新账户')).toBeTruthy();
  });

  it('已归档账户显示在「已归档」分区且可点击进入编辑页', async () => {
    const { db } = await createTestDb();
    createAccount(db, { name: '在用账户', type: 'debit', initialBalance: 0 });
    const archived = createAccount(db, { name: '旧账户', type: 'cash', initialBalance: 500 });
    setAccountArchived(db, archived.id, true);

    await render(
      <DbProvider db={db}>
        <AccountsScreen />
      </DbProvider>,
    );

    expect(screen.getByText('已归档')).toBeTruthy();
    expect(screen.getByText('在用账户')).toBeTruthy();
    expect(screen.getByText('旧账户')).toBeTruthy();
    // 已归档行带无障碍标签说明状态
    expect(screen.getByLabelText('旧账户（已归档）')).toBeTruthy();

    await fireEvent.press(screen.getByText('旧账户'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/account-edit', params: { id: archived.id } });
  });

  it('归档后账户移动到「已归档」分区而不会消失', async () => {
    const { db } = await createTestDb();
    const account = createAccount(db, { name: '招行卡', type: 'debit', initialBalance: 0 });

    await render(
      <DbProvider db={db}>
        <AccountsScreen />
      </DbProvider>,
    );

    expect(screen.queryByText('已归档')).toBeNull();
    expect(screen.getByText('招行卡')).toBeTruthy();

    setAccountArchived(db, account.id, true);
    await act(() => {
      useLedgerStore.getState().bumpRevision();
    });

    expect(screen.getByText('已归档')).toBeTruthy();
    expect(screen.getByText('招行卡')).toBeTruthy();
  });
});
