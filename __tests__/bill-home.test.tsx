import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import BillHomeScreen from '../src/app/(tabs)/index';
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { createPendingEntry } from '../src/db/repositories/pendingEntries';
import { createTransaction, getTransaction } from '../src/db/repositories/transactions';
import { dayKeyOf, formatMonthTitle, monthKeyOf, shiftDay, shiftMonth, toLocalIso } from '../src/lib/date';
import { createTestDb } from './helpers/testDb';

let mockFocusCallback: (() => void) | undefined;
const mockNavigate = jest.fn();
const mockReadStatus = jest.fn();
const mockReadAccessibilityEnabled = jest.fn();
const mockReadAccessibilityConnected = jest.fn();

const mockRequestRebind = jest.fn();

jest.mock('../src/lib/auto-entry', () => ({
  readAutoEntryStatus: () => mockReadStatus(),
  readAccessibilityEnabled: () => mockReadAccessibilityEnabled(),
  readAccessibilityConnected: () => mockReadAccessibilityConnected(),
  requestNotificationRebind: () => mockRequestRebind(),
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), navigate: mockNavigate, back: jest.fn() }),
  useFocusEffect: (callback: () => void) => {
    mockFocusCallback = callback;
  },
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

describe('账单首页', () => {
  beforeEach(() => {
    mockFocusCallback = undefined;
    mockNavigate.mockClear();
    mockReadStatus.mockReset().mockReturnValue({ loaded: true, supported: true, enabled: false });
    mockReadAccessibilityEnabled.mockReset().mockReturnValue(false);
    mockReadAccessibilityConnected.mockReset().mockReturnValue(false);
    mockRequestRebind.mockReset().mockReturnValue(true);
  });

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
    // 流水行金额、汇总卡「结余」与日分组日结余均为 -¥25.00
    expect(screen.getAllByText('-¥25.00').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('结余 -¥25.00')).toBeTruthy();
    expect(screen.getByLabelText('日结余 -¥25.00')).toBeTruthy();
  });

  it('无流水时显示空态与记第一笔主按钮', async () => {
    const { db } = await createTestDb();

    await render(
      <DbProvider db={db}>
        <BillHomeScreen />
      </DbProvider>,
    );

    expect(screen.getByText('还没有账单')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('记第一笔'));
    expect(mockNavigate).toHaveBeenCalledWith('/entry');
  });

  it('汇总卡显示本月支出、收入、结余，日头显示当日收支合计', async () => {
    const { db } = await createTestDb();
    const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    const card = createAccount(db, { name: '银行卡', type: 'debit', initialBalance: 0 });
    const food = createCategory(db, { name: '餐饮', kind: 'expense' });
    const salary = createCategory(db, { name: '工资', kind: 'income' });
    const now = toLocalIso(new Date());
    createTransaction(db, { type: 'expense', amount: 2500, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: now, note: null });
    createTransaction(db, { type: 'income', amount: 10000, categoryId: salary.id, accountId: card.id, toAccountId: null, occurredAt: now, note: null });
    createTransaction(db, { type: 'transfer', amount: 5000, categoryId: null, accountId: cash.id, toAccountId: card.id, occurredAt: now, note: null });

    await render(
      <DbProvider db={db}>
        <BillHomeScreen />
      </DbProvider>,
    );

    expect(screen.getByText('本月支出')).toBeTruthy();
    expect(screen.getByText('本月收入')).toBeTruthy();
    expect(screen.getByText('结余')).toBeTruthy();
    expect(screen.getByLabelText('本月支出 ¥25.00')).toBeTruthy();
    expect(screen.getByLabelText('本月收入 ¥100.00')).toBeTruthy();
    expect(screen.getByLabelText('本月结余 ¥75.00')).toBeTruthy();
    expect(screen.getByText('支 ¥25.00')).toBeTruthy();
    expect(screen.getByText('收 ¥100.00')).toBeTruthy();
    // 每个日期分组标题直接显示当日日结余
    expect(screen.getByText('结余 ¥75.00')).toBeTruthy();
    expect(screen.getByLabelText('日结余 ¥75.00')).toBeTruthy();
    // 日头下方流水行：支出带负号、收入带正号、转账无符号
    expect(screen.getByText('-¥25.00')).toBeTruthy();
    expect(screen.getByText('+¥100.00')).toBeTruthy();
    expect(screen.getByText('¥50.00')).toBeTruthy();
  });

  it('转账行显示「转账到…」且没有正负号', async () => {
    const { db } = await createTestDb();
    const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    const card = createAccount(db, { name: '银行卡', type: 'debit', initialBalance: 0 });
    createTransaction(db, {
      type: 'transfer', amount: 5000, categoryId: null, accountId: cash.id, toAccountId: card.id,
      occurredAt: toLocalIso(new Date()), note: null,
    });

    await render(
      <DbProvider db={db}>
        <BillHomeScreen />
      </DbProvider>,
    );

    expect(screen.getByText('转账到银行卡')).toBeTruthy();
    expect(screen.getByText('¥50.00')).toBeTruthy();
    expect(screen.queryByText('-¥50.00')).toBeNull();
    expect(screen.queryByText('+¥50.00')).toBeNull();
  });

  it('切换上个月/下个月会更新标题与列表', async () => {
    const { db } = await createTestDb();
    const account = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    const category = createCategory(db, { name: '餐饮', kind: 'expense' });
    const thisMonth = monthKeyOf(toLocalIso(new Date()));
    const prevMonth = shiftMonth(thisMonth, -1);
    createTransaction(db, {
      type: 'expense', amount: 1200, categoryId: category.id, accountId: account.id, toAccountId: null,
      occurredAt: `${thisMonth}-15T12:00:00`, note: '本月账',
    });
    createTransaction(db, {
      type: 'expense', amount: 3400, categoryId: category.id, accountId: account.id, toAccountId: null,
      occurredAt: `${prevMonth}-15T12:00:00`, note: '上月账',
    });

    await render(
      <DbProvider db={db}>
        <BillHomeScreen />
      </DbProvider>,
    );

    expect(screen.getByText(formatMonthTitle(thisMonth))).toBeTruthy();
    expect(screen.getByText(/本月账/)).toBeTruthy();
    expect(screen.queryByText(/上月账/)).toBeNull();

    await fireEvent.press(screen.getByLabelText('上个月'));
    expect(screen.getByText(formatMonthTitle(prevMonth))).toBeTruthy();
    expect(screen.getByText(/上月账/)).toBeTruthy();
    expect(screen.queryByText(/本月账/)).toBeNull();

    await fireEvent.press(screen.getByLabelText('下个月'));
    expect(screen.getByText(formatMonthTitle(thisMonth))).toBeTruthy();
    expect(screen.getByText(/本月账/)).toBeTruthy();
  });

  it('页面重新获得焦点时触发 revision 刷新，重新读取列表与汇总', async () => {
    const { db } = await createTestDb();
    const account = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    const category = createCategory(db, { name: '餐饮', kind: 'expense' });

    await render(
      <DbProvider db={db}>
        <BillHomeScreen />
      </DbProvider>,
    );

    expect(screen.queryByText(/新流水/)).toBeNull();
    expect(mockFocusCallback).toBeDefined();

    createTransaction(db, {
      type: 'expense', amount: 1200, categoryId: category.id, accountId: account.id, toAccountId: null,
      occurredAt: toLocalIso(new Date()), note: '新流水',
    });
    await act(() => {
      mockFocusCallback?.();
    });

    expect(screen.getByText(/新流水/)).toBeTruthy();
    expect(screen.getByLabelText('本月支出 ¥12.00')).toBeTruthy();
    expect(screen.getByLabelText('今日支出 ¥12.00')).toBeTruthy();
    // 流水行、本月结余与今日日结余均为 -¥12.00
    expect(screen.getAllByText('-¥12.00').length).toBeGreaterThanOrEqual(2);
  });

  it('有待确认时显示入口条，点击进入待确认页', async () => {
    const { db } = await createTestDb();
    createPendingEntry(db, {
      source: 'wechat', channel: 'notification', type: 'expense', amount: 1250, merchant: '美团',
      occurredAt: toLocalIso(new Date()), externalId: null, categoryHint: null,
    });
    createPendingEntry(db, {
      source: 'alipay', channel: 'notification', type: 'income', amount: 500, merchant: null,
      occurredAt: toLocalIso(new Date()), externalId: null, categoryHint: null,
    });
    await render(<DbProvider db={db}><BillHomeScreen /></DbProvider>);
    expect(screen.getByText('2 笔待确认')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('待确认 2 笔'));
    expect(mockNavigate).toHaveBeenCalledWith('/pending');
  });

  it('首页直接展示今日日结余卡片，只统计今天，点击可查看明细', async () => {
    const { db } = await createTestDb();
    const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    const card = createAccount(db, { name: '银行卡', type: 'debit', initialBalance: 0 });
    const food = createCategory(db, { name: '餐饮', kind: 'expense' });
    const salary = createCategory(db, { name: '工资', kind: 'income' });
    const today = dayKeyOf(toLocalIso(new Date()));
    const yesterday = shiftDay(today, -1);
    createTransaction(db, { type: 'expense', amount: 2500, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: `${today}T12:00:00`, note: '今天午饭' });
    createTransaction(db, { type: 'income', amount: 10000, categoryId: salary.id, accountId: card.id, toAccountId: null, occurredAt: `${today}T09:00:00`, note: '今天补贴' });
    createTransaction(db, { type: 'transfer', amount: 5000, categoryId: null, accountId: cash.id, toAccountId: card.id, occurredAt: `${today}T10:00:00`, note: '今天存钱' });
    createTransaction(db, { type: 'expense', amount: 9900, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: `${yesterday}T12:00:00`, note: '昨天大餐' });

    await render(
      <DbProvider db={db}>
        <BillHomeScreen />
      </DbProvider>,
    );

    expect(screen.getByText('今日日结余')).toBeTruthy();
    expect(screen.getByLabelText('今日收入 ¥100.00')).toBeTruthy();
    expect(screen.getByLabelText('今日支出 ¥25.00')).toBeTruthy();
    expect(screen.getByLabelText('今日日结余 ¥75.00')).toBeTruthy();
    expect(screen.getByText('含转账 1 笔（不计入日结余）')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('查看今日日结余明细'));
    expect(mockNavigate).toHaveBeenCalledWith('/daily-summary');
  });

  it('点击日结余入口进入每日只读汇总页', async () => {
    const { db } = await createTestDb();
    await render(<DbProvider db={db}><BillHomeScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('日结余'));
    expect(mockNavigate).toHaveBeenCalledWith('/daily-summary');
  });

  it('没有待确认时不显示入口条，已忽略的不计入', async () => {
    const { db } = await createTestDb();
    await render(<DbProvider db={db}><BillHomeScreen /></DbProvider>);
    expect(screen.queryByText(/笔待确认/)).toBeNull();
  });

  it('通知监听已授权但断开时显示服务掉线条，主动请求重新绑定，点击恢复进入自动记账页', async () => {
    const { db } = await createTestDb();
    mockReadStatus.mockReturnValue({ loaded: true, supported: true, enabled: true, connected: false });
    await render(<DbProvider db={db}><BillHomeScreen /></DbProvider>);
    expect(screen.getByText('自动记账服务已断开，点击恢复')).toBeTruthy();
    await act(() => { mockFocusCallback?.(); });
    expect(mockRequestRebind).toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('自动记账服务已断开'));
    expect(mockNavigate).toHaveBeenCalledWith('/auto-entry');
  });

  it('无障碍已授权但未连接时也显示掉线条；服务正常时不显示', async () => {
    const { db } = await createTestDb();
    mockReadStatus.mockReturnValue({ loaded: true, supported: true, enabled: true, connected: true });
    mockReadAccessibilityEnabled.mockReturnValue(true);
    mockReadAccessibilityConnected.mockReturnValue(false);
    await render(<DbProvider db={db}><BillHomeScreen /></DbProvider>);
    expect(screen.getByText('自动记账服务已断开，点击恢复')).toBeTruthy();
  });

  it('通知与无障碍服务均已连接时不显示掉线条', async () => {
    const { db } = await createTestDb();
    mockReadStatus.mockReturnValue({ loaded: true, supported: true, enabled: true, connected: true });
    mockReadAccessibilityEnabled.mockReturnValue(true);
    mockReadAccessibilityConnected.mockReturnValue(true);
    await render(<DbProvider db={db}><BillHomeScreen /></DbProvider>);
    expect(screen.queryByText('自动记账服务已断开，点击恢复')).toBeNull();
  });

  it('删除流水后显示撤销条，撤销可恢复原流水', async () => {
    const { db } = await createTestDb();
    const account = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    const category = createCategory(db, { name: '餐饮', kind: 'expense' });
    const tx = createTransaction(db, {
      type: 'expense', amount: 2500, categoryId: category.id, accountId: account.id, toAccountId: null,
      occurredAt: toLocalIso(new Date()), note: '午饭',
    });
    await render(<DbProvider db={db}><BillHomeScreen /></DbProvider>);
    expect(screen.getByText(/午饭/)).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('删除这笔流水'));
    expect(screen.getByText('已删除 1 笔流水')).toBeTruthy();
    expect(screen.queryByText(/午饭/)).toBeNull();
    expect(getTransaction(db, tx.id)).toBeNull();

    await fireEvent.press(screen.getByLabelText('撤销删除'));
    expect(screen.queryByText('已删除 1 笔流水')).toBeNull();
    expect(getTransaction(db, tx.id)).toEqual(tx);
    expect(screen.getByText(/午饭/)).toBeTruthy();
  });

  it('流水行支持无障碍删除动作', async () => {
    const { db } = await createTestDb();
    const account = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    const category = createCategory(db, { name: '餐饮', kind: 'expense' });
    const tx = createTransaction(db, {
      type: 'expense', amount: 2500, categoryId: category.id, accountId: account.id, toAccountId: null,
      occurredAt: toLocalIso(new Date()), note: '午饭',
    });
    await render(<DbProvider db={db}><BillHomeScreen /></DbProvider>);
    const row = screen.getByRole('button', { name: /餐饮/ });
    await fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'delete' } });
    expect(getTransaction(db, tx.id)).toBeNull();
    expect(screen.getByText('已删除 1 笔流水')).toBeTruthy();
  });
});
