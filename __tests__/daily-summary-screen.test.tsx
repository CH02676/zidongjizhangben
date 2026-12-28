import { fireEvent, render, screen } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import DailySummaryScreen from '../src/app/daily-summary';
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { createTransaction } from '../src/db/repositories/transactions';
import { dayKeyOf, shiftDay, toLocalIso } from '../src/lib/date';
import { useLedgerStore } from '../src/stores/ledger';
import { createTestDb } from './helpers/testDb';

jest.mock('expo-router', () => {
  const React = require('react');
  return {
    useFocusEffect: (effect: () => void | (() => void)) => { React.useEffect(effect, [effect]); },
  };
});

async function setup() {
  const { db } = await createTestDb();
  const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
  const debit = createAccount(db, { name: '储蓄卡', type: 'debit', initialBalance: 0 });
  const food = createCategory(db, { name: '餐饮', kind: 'expense' });
  const salary = createCategory(db, { name: '工资', kind: 'income' });
  return { db, cash, debit, food, salary };
}

describe('日结余页面', () => {
  beforeEach(() => {
    useLedgerStore.setState({ revision: 0 });
  });

  it('展示当天收入、支出、日结余与只读流水，不含其它日期', async () => {
    const { db, cash, debit, food, salary } = await setup();
    const today = dayKeyOf(toLocalIso(new Date()));
    const yesterday = shiftDay(today, -1);
    createTransaction(db, {
      type: 'expense', amount: 2500, categoryId: food.id, accountId: cash.id, toAccountId: null,
      occurredAt: `${today}T12:00:00`, note: '午饭',
    });
    createTransaction(db, {
      type: 'income', amount: 5000, categoryId: salary.id, accountId: cash.id, toAccountId: null,
      occurredAt: `${today}T09:00:00`, note: '补贴',
    });
    createTransaction(db, {
      type: 'transfer', amount: 10000, categoryId: null, accountId: cash.id, toAccountId: debit.id,
      occurredAt: `${today}T10:00:00`, note: '存钱',
    });
    createTransaction(db, {
      type: 'expense', amount: 1000, categoryId: food.id, accountId: cash.id, toAccountId: null,
      occurredAt: `${yesterday}T08:00:00`, note: '昨天早餐',
    });

    await render(<DbProvider db={db}><DailySummaryScreen /></DbProvider>);
    expect(screen.getByText('日结余')).toBeTruthy();
    expect(screen.getByLabelText('当日收入 ¥50.00')).toBeTruthy();
    expect(screen.getByLabelText('当日支出 ¥25.00')).toBeTruthy();
    expect(screen.getByLabelText('日结余 ¥25.00')).toBeTruthy();
    expect(screen.getByText('含转账 1 笔 ¥100.00（不计入日结余）')).toBeTruthy();
    expect(screen.getByText('当日流水 3 笔')).toBeTruthy();
    expect(screen.getByText(/午饭/)).toBeTruthy();
    expect(screen.getByText(/补贴/)).toBeTruthy();
    expect(screen.queryByText(/昨天早餐/)).toBeNull();
    expect(screen.queryByLabelText('删除这笔流水')).toBeNull();

    await fireEvent.press(screen.getByLabelText('上一天'));
    expect(screen.getByLabelText('当日支出 ¥10.00')).toBeTruthy();
    expect(screen.getByLabelText('日结余 -¥10.00')).toBeTruthy();
    expect(screen.getByText(/昨天早餐/)).toBeTruthy();
    expect(screen.getByLabelText('回到今天')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('下一天'));
    expect(screen.getByLabelText('日结余 ¥25.00')).toBeTruthy();
    expect(screen.queryByText(/昨天早餐/)).toBeNull();
  });

  it('今天不能继续切换到未来日期', async () => {
    const { db } = await setup();
    await render(<DbProvider db={db}><DailySummaryScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('下一天'));
    const today = dayKeyOf(toLocalIso(new Date()));
    expect(screen.getByText(`${today.slice(0, 4)}年`)).toBeTruthy();
    expect(screen.getByLabelText('当日收入 ¥0.00')).toBeTruthy();
  });

  it('可通过日期选择器切换日期', async () => {
    const { db, cash, food } = await setup();
    const today = dayKeyOf(toLocalIso(new Date()));
    const yesterday = shiftDay(today, -1);
    createTransaction(db, {
      type: 'expense', amount: 1200, categoryId: food.id, accountId: cash.id, toAccountId: null,
      occurredAt: `${yesterday}T08:00:00`, note: '早餐',
    });
    await render(<DbProvider db={db}><DailySummaryScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('选择日期'));
    const [year, month, day] = yesterday.split('-').map(Number);
    await fireEvent.press(screen.getByLabelText(`${year}年${month}月${day}日`));
    expect(screen.getByText(/早餐/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('回到今天'));
    expect(screen.queryByText(/早餐/)).toBeNull();
  });

  it('空日期显示空状态与 0 结余', async () => {
    const { db } = await setup();
    await render(<DbProvider db={db}><DailySummaryScreen /></DbProvider>);
    expect(screen.getByText('当天还没有记账')).toBeTruthy();
    expect(screen.getByLabelText('当日收入 ¥0.00')).toBeTruthy();
    expect(screen.getByLabelText('当日支出 ¥0.00')).toBeTruthy();
    expect(screen.getByLabelText('日结余 ¥0.00')).toBeTruthy();
  });
});
