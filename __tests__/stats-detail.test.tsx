import { render, screen } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import StatsDetailScreen from '../src/app/stats-detail';
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { createTransaction } from '../src/db/repositories/transactions';
import { createTestDb } from './helpers/testDb';

let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), navigate: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
}));

describe('分类下钻页', () => {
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
});
