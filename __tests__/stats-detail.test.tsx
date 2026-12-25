import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import StatsDetailScreen from '../src/app/stats-detail';
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { createTransaction } from '../src/db/repositories/transactions';
import { useLedgerStore } from '../src/stores/ledger';
import { createTestDb } from './helpers/testDb';

let mockParams: Record<string, string> = {};
const mockNavigate = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), navigate: mockNavigate, back: jest.fn() }),
  useLocalSearchParams: () => mockParams,
  useFocusEffect: jest.fn(),
  Stack: { Screen: () => null },
}));

describe('分类下钻页', () => {
  beforeEach(() => mockNavigate.mockClear());

  it('展示该分类及其子分类的流水与合计', async () => {
    const { db } = await createTestDb();
    const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    const food = createCategory(db, { name: '餐饮', kind: 'expense' });
    const lunch = createCategory(db, { name: '午餐', kind: 'expense', parentId: food.id });
    const transport = createCategory(db, { name: '交通', kind: 'expense' });
    createTransaction(db, { type: 'expense', amount: 3000, categoryId: lunch.id, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-10T12:00:00' });
    createTransaction(db, { type: 'expense', amount: 1000, categoryId: transport.id, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-10T13:00:00' });
    mockParams = { startIso: '2026-12-01T00:00:00', endIso: '2027-01-01T00:00:00', categoryId: food.id, name: '餐饮' };
    await render(<DbProvider db={db}><StatsDetailScreen /></DbProvider>);
    expect(screen.getByText('共 1 笔')).toBeTruthy();
    expect(screen.getByText('合计 ¥30.00')).toBeTruthy();
    expect(screen.getByText('午餐')).toBeTruthy();
    expect(screen.queryByText('交通')).toBeNull();
  });

  it('连续点击同一行只跳转一次', async () => {
    const { db } = await createTestDb();
    const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    const food = createCategory(db, { name: '餐饮', kind: 'expense' });
    const lunch = createCategory(db, { name: '午餐', kind: 'expense', parentId: food.id });
    const lunchTx = createTransaction(db, { type: 'expense', amount: 3000, categoryId: lunch.id, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-10T12:00:00' });
    mockParams = { startIso: '2026-12-01T00:00:00', endIso: '2027-01-01T00:00:00', categoryId: food.id, name: '餐饮' };
    await render(<DbProvider db={db}><StatsDetailScreen /></DbProvider>);

    const row = screen.getByText('午餐');
    await fireEvent.press(row);
    await fireEvent.press(row);

    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith({ pathname: '/entry', params: { id: lunchTx.id } });
  });

  it('revision 变化后重新读取流水并刷新列表', async () => {
    const { db } = await createTestDb();
    const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    const food = createCategory(db, { name: '餐饮', kind: 'expense' });
    const lunch = createCategory(db, { name: '午餐', kind: 'expense', parentId: food.id });
    createTransaction(db, { type: 'expense', amount: 3000, categoryId: lunch.id, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-10T12:00:00' });
    mockParams = { startIso: '2026-12-01T00:00:00', endIso: '2027-01-01T00:00:00', categoryId: food.id, name: '餐饮' };
    await render(<DbProvider db={db}><StatsDetailScreen /></DbProvider>);
    expect(screen.getByText('共 1 笔')).toBeTruthy();

    createTransaction(db, { type: 'expense', amount: 2000, categoryId: lunch.id, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-11T12:00:00' });
    await act(async () => {
      useLedgerStore.getState().bumpRevision();
    });

    expect(screen.getByText('共 2 笔')).toBeTruthy();
    expect(screen.getByText('合计 ¥50.00')).toBeTruthy();
  });
});
