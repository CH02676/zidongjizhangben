import { fireEvent, render, screen } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import RecurringScreen from '../src/app/recurring';
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { createRecurringRule, getRecurringRule } from '../src/db/repositories/recurringRules';
import { useLedgerStore } from '../src/stores/ledger';
import { createTestDb } from './helpers/testDb';

const mockNavigate = jest.fn();

jest.mock('expo-router', () => {
  const React = require('react');
  return {
    useRouter: () => ({ push: jest.fn(), navigate: mockNavigate, back: jest.fn() }),
    useFocusEffect: (effect: () => void | (() => void)) => { React.useEffect(effect, [effect]); },
  };
});

describe('周期账单列表页', () => {
  beforeEach(() => {
    mockNavigate.mockClear();
    useLedgerStore.setState({ revision: 0 });
  });

  it('没有规则时显示空态与新增入口', async () => {
    const { db } = await createTestDb();
    await render(<DbProvider db={db}><RecurringScreen /></DbProvider>);
    expect(screen.getByText('还没有周期账单')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('新增周期账单'));
    expect(mockNavigate).toHaveBeenCalledWith('/recurring-edit');
  });

  it('展示类型、频率、下次时间与金额，支持暂停/恢复与进入编辑', async () => {
    const { db } = await createTestDb();
    const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    const food = createCategory(db, { name: '餐饮', kind: 'expense' });
    const rule = createRecurringRule(db, {
      type: 'expense', amount: 3500, categoryId: food.id, accountId: cash.id, toAccountId: null,
      note: '房租', frequency: 'monthly', nextRunAt: '2026-12-26T09:00:00',
    });
    await render(<DbProvider db={db}><RecurringScreen /></DbProvider>);
    expect(screen.getByText('房租')).toBeTruthy();
    expect(screen.getByText('支出 · 每月 · 下次 2026年12月26日 09:00')).toBeTruthy();
    expect(screen.getByText('-¥35.00')).toBeTruthy();

    await fireEvent(screen.getByLabelText('周期账单开关 房租'), 'valueChange', false);
    expect(getRecurringRule(db, rule.id)?.enabled).toBe(false);

    await fireEvent.press(screen.getByLabelText('周期账单 房租'));
    expect(mockNavigate).toHaveBeenCalledWith({ pathname: '/recurring-edit', params: { id: rule.id } });
  });

  it('转账规则显示账户流向', async () => {
    const { db } = await createTestDb();
    const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    const debit = createAccount(db, { name: '储蓄卡', type: 'debit', initialBalance: 0 });
    createRecurringRule(db, {
      type: 'transfer', amount: 50000, categoryId: null, accountId: cash.id, toAccountId: debit.id,
      note: null, frequency: 'monthly', nextRunAt: '2026-12-26T09:00:00',
    });
    await render(<DbProvider db={db}><RecurringScreen /></DbProvider>);
    expect(screen.getAllByText('现金 → 储蓄卡').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('转账 · 每月 · 下次 2026年12月26日 09:00')).toBeTruthy();
  });
});
