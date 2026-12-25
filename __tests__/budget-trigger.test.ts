import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { listBudgets, saveBudget } from '../src/db/repositories/budgets';
import { setSetting, getSetting } from '../src/db/repositories/settings';
import { createTransaction, deleteTransaction } from '../src/db/repositories/transactions';
import { rescheduleBudgetReminders, triggerBudgetAlerts } from '../src/features/budget/trigger';
import { createTestDb } from './helpers/testDb';

const mockSend = jest.fn();
const mockCancel = jest.fn();
jest.mock('../src/features/budget/notify', () => ({
  sendBudgetAlertNotification: (...args: unknown[]) => mockSend(...args),
  cancelBudgetAlertNotifications: (...args: unknown[]) => mockCancel(...args),
}));

async function setupAlert() {
  const { db } = await createTestDb();
  const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
  const food = createCategory(db, { name: '餐饮', kind: 'expense' });
  const tx = createTransaction(db, {
    type: 'expense', amount: 9000, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-10T12:00:00',
  });
  const budget = saveBudget(db, { month: '2026-12', categoryId: null, amount: 10000 });
  return { db, tx, budget, markerKey: `budget_alert:2026-12:${budget.id}:warning` };
}

describe('triggerBudgetAlerts', () => {
  beforeEach(() => {
    mockSend.mockReset().mockResolvedValue(true);
    mockCancel.mockReset().mockResolvedValue(undefined);
  });

  it('超过阈值时调用通知并记录已提醒；关闭提醒时不发送', async () => {
    const { db } = await createTestDb();
    const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    const food = createCategory(db, { name: '餐饮', kind: 'expense' });
    createTransaction(db, { type: 'expense', amount: 9000, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-10T12:00:00' });
    saveBudget(db, { month: '2026-12', categoryId: null, amount: 10000 });
    expect(await triggerBudgetAlerts(db, '2026-12')).toBe(1);
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(mockSend.mock.calls[0][1]).toBe('20:00');
    expect(getSetting(db, 'budget_alert:2026-12:' + listBudgets(db, '2026-12')[0].id + ':warning')).toBe('1');
    expect(await triggerBudgetAlerts(db, '2026-12')).toBe(0);
  });

  it('读取自定义提醒时间；关闭开关后不发送', async () => {
    const { db } = await createTestDb();
    const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    const food = createCategory(db, { name: '餐饮', kind: 'expense' });
    createTransaction(db, { type: 'expense', amount: 9000, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-10T12:00:00' });
    saveBudget(db, { month: '2026-12', categoryId: null, amount: 10000 });
    setSetting(db, 'budget_reminder_time', '09:30');
    setSetting(db, 'budget_reminder_enabled', '0');
    expect(await triggerBudgetAlerts(db, '2026-12')).toBe(0);
    expect(mockSend).not.toHaveBeenCalled();
    setSetting(db, 'budget_reminder_enabled', '1');
    expect(await triggerBudgetAlerts(db, '2026-12')).toBe(1);
    expect(mockSend.mock.calls[0][1]).toBe('09:30');
  });

  it('通知未发送时不标记已提醒，下次仍可重试', async () => {
    const { db } = await createTestDb();
    const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    const food = createCategory(db, { name: '餐饮', kind: 'expense' });
    createTransaction(db, { type: 'expense', amount: 9000, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: '2026-12-10T12:00:00' });
    const budget = saveBudget(db, { month: '2026-12', categoryId: null, amount: 10000 });
    const settingKey = `budget_alert:2026-12:${budget.id}:warning`;

    mockSend.mockResolvedValue(false);
    expect(await triggerBudgetAlerts(db, '2026-12')).toBe(0);
    expect(getSetting(db, settingKey)).toBeNull();

    mockSend.mockResolvedValue(true);
    expect(await triggerBudgetAlerts(db, '2026-12')).toBe(1);
    expect(mockSend).toHaveBeenCalledTimes(2);
    expect(getSetting(db, settingKey)).toBe('1');
  });

  it('支出回落到阈值以下时取消已调度通知并清除已提醒标记', async () => {
    const { db, tx, markerKey } = await setupAlert();
    expect(await triggerBudgetAlerts(db, '2026-12')).toBe(1);
    expect(getSetting(db, markerKey)).toBe('1');

    deleteTransaction(db, tx.id);
    mockCancel.mockClear();
    expect(await triggerBudgetAlerts(db, '2026-12')).toBe(0);
    expect(mockCancel).toHaveBeenLastCalledWith({ month: '2026-12', exceptKeys: [] });
    expect(getSetting(db, markerKey)).toBeNull();
  });

  it('关闭提醒后取消当月已调度通知并清除已提醒标记', async () => {
    const { db, markerKey } = await setupAlert();
    expect(await triggerBudgetAlerts(db, '2026-12')).toBe(1);
    expect(getSetting(db, markerKey)).toBe('1');

    setSetting(db, 'budget_reminder_enabled', '0');
    mockCancel.mockClear();
    expect(await triggerBudgetAlerts(db, '2026-12')).toBe(0);
    expect(mockCancel).toHaveBeenCalledWith({ month: '2026-12' });
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(getSetting(db, markerKey)).toBeNull();
  });

  it('提醒时间为空字符串时回退到默认 20:00', async () => {
    const { db } = await setupAlert();
    setSetting(db, 'budget_reminder_time', '');
    expect(await triggerBudgetAlerts(db, '2026-12')).toBe(1);
    expect(mockSend.mock.calls[0][1]).toBe('20:00');
  });

  it('修改提醒时间后取消旧排期并按新时间重新调度', async () => {
    const { db, markerKey } = await setupAlert();
    const firstNow = new Date(2026, 11, 25, 20, 23, 51);
    expect(await triggerBudgetAlerts(db, '2026-12', firstNow)).toBe(1);
    expect(getSetting(db, markerKey)).toBe('1');

    setSetting(db, 'budget_reminder_time', '08:00');
    mockCancel.mockClear();
    mockSend.mockClear();
    const secondNow = new Date(2026, 11, 25, 20, 26, 0);
    expect(await rescheduleBudgetReminders(db, '2026-12', secondNow)).toBe(1);
    expect(mockCancel).toHaveBeenCalledWith({ month: '2026-12' });
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(mockSend.mock.calls[0][1]).toBe('08:00');
    expect(mockSend.mock.calls[0][2]).toBe(secondNow);
    expect(getSetting(db, markerKey)).toBe('1');
  });

  it('提醒时间变更时关闭提醒开关则不重新调度', async () => {
    const { db } = await setupAlert();
    setSetting(db, 'budget_reminder_enabled', '0');
    expect(await rescheduleBudgetReminders(db, '2026-12')).toBe(0);
    expect(mockCancel).toHaveBeenCalledWith({ month: '2026-12' });
    expect(mockSend).not.toHaveBeenCalled();
  });
});
