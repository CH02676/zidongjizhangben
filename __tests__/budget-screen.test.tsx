import { Linking } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import BudgetScreen from '../src/app/(tabs)/budget';
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { listBudgets, saveBudget } from '../src/db/repositories/budgets';
import { getSetting, setSetting } from '../src/db/repositories/settings';
import * as settingsRepo from '../src/db/repositories/settings';
import { createTransaction } from '../src/db/repositories/transactions';
import {
  cancelBudgetAlertNotifications,
  ensureNotificationPermission,
  getNotificationPermissionStatus,
  sendBudgetAlertNotification,
} from '../src/features/budget/notify';
import { toLocalIso } from '../src/lib/date';
import { createTestDb } from './helpers/testDb';

const mockNavigate = jest.fn();

jest.mock('expo-router', () => {
  const React = require('react');
  return {
    useRouter: () => ({ push: jest.fn(), navigate: mockNavigate, back: jest.fn() }),
    useFocusEffect: (effect: () => void | (() => void)) => {
      React.useEffect(effect, [effect]);
    },
  };
});
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../src/features/budget/notify', () => ({
  ensureNotificationPermission: jest.fn().mockResolvedValue(true),
  getNotificationPermissionStatus: jest.fn().mockResolvedValue('granted'),
  sendBudgetAlertNotification: jest.fn().mockResolvedValue(true),
  cancelBudgetAlertNotifications: jest.fn().mockResolvedValue(undefined),
}));

const mockEnsurePermission = ensureNotificationPermission as jest.Mock;
const mockGetPermissionStatus = getNotificationPermissionStatus as jest.Mock;
const mockCancel = cancelBudgetAlertNotifications as jest.Mock;
const mockSend = sendBudgetAlertNotification as jest.Mock;

async function setup() {
  const { db } = await createTestDb();
  const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
  const food = createCategory(db, { name: '餐饮', kind: 'expense', icon: '🍜', color: '#F76808' });
  const now = toLocalIso(new Date());
  const month = now.slice(0, 7);
  saveBudget(db, { month, categoryId: null, amount: 20000 });
  saveBudget(db, { month, categoryId: food.id, amount: 1000 });
  createTransaction(db, { type: 'expense', amount: 2500, categoryId: food.id, accountId: cash.id, toAccountId: null, occurredAt: now });
  return { db, month };
}

describe('预算页', () => {
  beforeEach(() => {
    mockNavigate.mockClear();
    mockEnsurePermission.mockReset().mockResolvedValue(true);
    mockGetPermissionStatus.mockReset().mockResolvedValue('granted');
    mockCancel.mockReset().mockResolvedValue(undefined);
    mockSend.mockReset().mockResolvedValue(true);
  });

  it('显示总预算与分类预算进度，超支标红', async () => {
    const { db } = await setup();
    await render(<DbProvider db={db}><BudgetScreen /></DbProvider>);
    expect(screen.getByText('总预算')).toBeTruthy();
    expect(screen.getAllByText('餐饮').length).toBeGreaterThan(0);
    expect(screen.getByText('超支 ¥15.00')).toBeTruthy();
    expect(screen.getAllByRole('progressbar')).toHaveLength(2);
  });

  it('点击预算进入编辑、点击设置预算进入新增', async () => {
    const { db, month } = await setup();
    await render(<DbProvider db={db}><BudgetScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('预算：总预算'));
    expect(mockNavigate.mock.calls[0][0].pathname).toBe('/budget-edit');
    expect(mockNavigate.mock.calls[0][0].params.id).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('新增预算'));
    expect(mockNavigate.mock.calls[1][0]).toEqual({ pathname: '/budget-edit', params: { month } });
  });

  it('切换提醒开关与修改提醒时间会写入设置', async () => {
    const { db } = await setup();
    await render(<DbProvider db={db}><BudgetScreen /></DbProvider>);
    await fireEvent(screen.getByRole('switch'), 'valueChange', false);
    expect(getSetting(db, 'budget_reminder_enabled')).toBe('0');
    await fireEvent.press(screen.getByLabelText('提醒时间'));
    await fireEvent.changeText(screen.getByLabelText('提醒时间输入'), '09:30');
    await fireEvent.press(screen.getByLabelText('保存提醒时间'));
    expect(getSetting(db, 'budget_reminder_time')).toBe('09:30');
    setSetting(db, 'budget_reminder_enabled', '1');
  });

  it('切换提醒开关写入失败时显示错误且可重试', async () => {
    const { db } = await setup();
    const spy = jest.spyOn(settingsRepo, 'setSetting').mockImplementation(() => {
      throw new Error('写入失败');
    });
    await render(<DbProvider db={db}><BudgetScreen /></DbProvider>);
    await fireEvent(screen.getByLabelText('预算提醒开关'), 'valueChange', false);
    expect(screen.getByText('写入失败')).toBeTruthy();
    expect(getSetting(db, 'budget_reminder_enabled')).toBeNull();

    spy.mockRestore();
    await fireEvent(screen.getByLabelText('预算提醒开关'), 'valueChange', false);
    expect(getSetting(db, 'budget_reminder_enabled')).toBe('0');
    expect(screen.queryByText('写入失败')).toBeNull();
  });

  it('保存提醒时间写入失败时显示错误且不关闭弹窗', async () => {
    const { db } = await setup();
    const spy = jest.spyOn(settingsRepo, 'setSetting').mockImplementation(() => {
      throw new Error('写入失败');
    });
    await render(<DbProvider db={db}><BudgetScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('提醒时间'));
    await fireEvent.changeText(screen.getByLabelText('提醒时间输入'), '09:30');
    await fireEvent.press(screen.getByLabelText('保存提醒时间'));
    expect(screen.getByText('写入失败')).toBeTruthy();
    expect(screen.getByLabelText('提醒时间输入')).toBeTruthy();
    expect(getSetting(db, 'budget_reminder_time')).toBeNull();

    spy.mockRestore();
    await fireEvent.press(screen.getByLabelText('保存提醒时间'));
    expect(getSetting(db, 'budget_reminder_time')).toBe('09:30');
    expect(screen.queryByLabelText('提醒时间输入')).toBeNull();
  });

  it('修改提醒时间后按新时间重排当月已挂起通知', async () => {
    const { db, month } = await setup();
    const foodBudget = listBudgets(db, month).find((b) => b.categoryId !== null);
    await render(<DbProvider db={db}><BudgetScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('提醒时间'));
    await fireEvent.changeText(screen.getByLabelText('提醒时间输入'), '09:30');
    await fireEvent.press(screen.getByLabelText('保存提醒时间'));
    await waitFor(() => expect(mockSend).toHaveBeenCalledTimes(1));
    expect(mockCancel).toHaveBeenCalledWith({ month });
    expect(mockSend.mock.calls[0][1]).toBe('09:30');
    expect(getSetting(db, `budget_alert:${month}:${foodBudget!.id}:exceeded`)).toBe('1');
  });

  it('权限未决定且提醒开启时聚焦后请求通知权限', async () => {
    const { db } = await setup();
    mockGetPermissionStatus
      .mockResolvedValueOnce('undetermined')
      .mockResolvedValueOnce('granted');
    await render(<DbProvider db={db}><BudgetScreen /></DbProvider>);
    await waitFor(() => expect(mockEnsurePermission).toHaveBeenCalledTimes(1));
    expect(mockGetPermissionStatus).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('系统通知未开启，预算提醒不会发送')).toBeNull();
  });

  it('权限被拒绝且提醒开启时提示并跳转系统设置', async () => {
    const { db } = await setup();
    mockGetPermissionStatus.mockResolvedValue('denied');
    const openSpy = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined as never);
    await render(<DbProvider db={db}><BudgetScreen /></DbProvider>);
    expect(await screen.findByText('系统通知未开启，预算提醒不会发送')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: '去开启' }));
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(mockEnsurePermission).not.toHaveBeenCalled();
    openSpy.mockRestore();
  });

  it('关闭提醒开关时即使权限被拒绝也不显示通知未开启提示', async () => {
    const { db } = await setup();
    setSetting(db, 'budget_reminder_enabled', '0');
    mockGetPermissionStatus.mockResolvedValue('denied');
    await render(<DbProvider db={db}><BudgetScreen /></DbProvider>);
    await waitFor(() => expect(mockGetPermissionStatus).toHaveBeenCalled());
    expect(screen.queryByText('系统通知未开启，预算提醒不会发送')).toBeNull();
  });
});
