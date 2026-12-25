import { fireEvent, render, screen } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import PendingEditScreen from '../src/app/pending-edit';
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { createPendingEntry, getPendingEntry } from '../src/db/repositories/pendingEntries';
import { listTransactionsByRange } from '../src/db/repositories/transactions';
import { useLedgerStore } from '../src/stores/ledger';
import { createTestDb } from './helpers/testDb';

const mockBack = jest.fn();
let mockParams: { id?: string } = {};

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), navigate: jest.fn(), back: mockBack }),
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
}));

async function setup() {
  const { db } = await createTestDb();
  const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
  const wechat = createAccount(db, { name: '微信零钱', type: 'wechat', initialBalance: 0 });
  createAccount(db, { name: '银行卡', type: 'debit', initialBalance: 0 });
  const credit = createAccount(db, { name: '信用卡', type: 'credit', initialBalance: 0 });
  const other = createCategory(db, { name: '其他', kind: 'expense' });
  const food = createCategory(db, { name: '餐饮', kind: 'expense' });
  const transferCat = createCategory(db, { name: '转账与往来', kind: 'expense' });
  createCategory(db, { name: '其他收入', kind: 'income' });
  return { db, cash, wechat, credit, other, food, transferCat };
}

const base = {
  source: 'wechat' as const, channel: 'notification' as const, type: 'expense' as const, amount: 2500,
  merchant: '美团', occurredAt: '2026-12-25T12:00:00', externalId: null, categoryHint: null,
};

describe('确认编辑页', () => {
  beforeEach(() => {
    mockBack.mockClear();
    mockParams = {};
    useLedgerStore.setState({ revision: 0 });
  });

  it('默认使用建议分类与账户，直接保存生成流水并返回', async () => {
    const { db, wechat, other } = await setup();
    const entry = createPendingEntry(db, base);
    mockParams = { id: entry.id };
    await render(<DbProvider db={db}><PendingEditScreen /></DbProvider>);
    expect(screen.getByText('美团')).toBeTruthy();
    expect(screen.getByText('¥25.00')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('确认并保存'));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(getPendingEntry(db, entry.id)?.status).toBe('confirmed');
    const txs = listTransactionsByRange(db, '2026-12-25T00:00:00', '2026-12-26T00:00:00');
    expect(txs).toHaveLength(1);
    expect(txs[0]).toMatchObject({ type: 'expense', amount: 2500, categoryId: other.id, accountId: wechat.id, merchant: '美团', source: 'wechat' });
  });

  it('修改分类与账户后保存使用新值', async () => {
    const { db, cash, food } = await setup();
    const entry = createPendingEntry(db, base);
    mockParams = { id: entry.id };
    await render(<DbProvider db={db}><PendingEditScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('分类：餐饮'));
    await fireEvent.press(screen.getByLabelText('账户：现金'));
    await fireEvent.press(screen.getByLabelText('确认并保存'));
    const txs = listTransactionsByRange(db, '2026-12-25T00:00:00', '2026-12-26T00:00:00');
    expect(txs[0]).toMatchObject({ categoryId: food.id, accountId: cash.id });
    expect(getPendingEntry(db, entry.id)?.status).toBe('confirmed');
  });

  it('转账类型显示转出/转入账户并保存为转账流水', async () => {
    const { db, wechat, credit } = await setup();
    const entry = createPendingEntry(db, { ...base, type: 'transfer', amount: 50000, merchant: '信用卡还款' });
    mockParams = { id: entry.id };
    await render(<DbProvider db={db}><PendingEditScreen /></DbProvider>);
    expect(screen.getByText('转出账户')).toBeTruthy();
    expect(screen.getByText('转入账户')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('转入账户：信用卡'));
    await fireEvent.press(screen.getByLabelText('确认并保存'));
    const txs = listTransactionsByRange(db, '2026-12-25T00:00:00', '2026-12-26T00:00:00');
    expect(txs[0]).toMatchObject({ type: 'transfer', amount: 50000, accountId: wechat.id, toAccountId: credit.id, categoryId: null });
  });

  it('转出与转入账户相同时提示错误且不关闭', async () => {
    const { db } = await setup();
    const entry = createPendingEntry(db, { ...base, type: 'transfer', amount: 50000, merchant: '信用卡还款' });
    mockParams = { id: entry.id };
    await render(<DbProvider db={db}><PendingEditScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('转出账户：信用卡'));
    await fireEvent.press(screen.getByLabelText('转入账户：信用卡'));
    await fireEvent.press(screen.getByLabelText('确认并保存'));
    expect(screen.getByText('转出和转入账户不能相同')).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
    expect(getPendingEntry(db, entry.id)?.status).toBe('pending');
  });

  it('转账缺少可用转入账户时提示；确认失败不关闭', async () => {
    const { db } = await createTestDb();
    createAccount(db, { name: '微信零钱', type: 'wechat', initialBalance: 0 });
    const entry = createPendingEntry(db, { ...base, type: 'transfer', amount: 50000, merchant: '信用卡还款' });
    mockParams = { id: entry.id };
    await render(<DbProvider db={db}><PendingEditScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('确认并保存'));
    expect(screen.getByText('请选择转出和转入账户')).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
    expect(getPendingEntry(db, entry.id)?.status).toBe('pending');
  });

  it('记录不存在或已处理时显示提示并可返回', async () => {
    const { db } = await setup();
    mockParams = { id: 'missing' };
    await render(<DbProvider db={db}><PendingEditScreen /></DbProvider>);
    expect(screen.getByText('记录不存在或已处理')).toBeTruthy();
    await fireEvent.press(screen.getByText('返回'));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });
});
