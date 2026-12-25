import { Alert } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import BudgetEditScreen from '../src/app/budget-edit';
import { createCategory } from '../src/db/repositories/categories';
import { listBudgets, saveBudget } from '../src/db/repositories/budgets';
import { triggerBudgetAlerts } from '../src/features/budget/trigger';
import { createTestDb } from './helpers/testDb';

const mockBack = jest.fn();
let mockParams: { id?: string; month?: string } = {};

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), navigate: jest.fn(), back: mockBack }),
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
}));
jest.mock('../src/features/budget/notify', () => ({
  ensureNotificationPermission: jest.fn().mockResolvedValue(true),
  getNotificationPermissionStatus: jest.fn().mockResolvedValue('granted'),
  sendBudgetAlertNotification: jest.fn().mockResolvedValue(true),
  cancelBudgetAlertNotifications: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../src/features/budget/trigger', () => ({
  triggerBudgetAlerts: jest.fn().mockResolvedValue(0),
  DEFAULT_REMINDER_TIME: '20:00',
}));

const mockTriggerAlerts = triggerBudgetAlerts as jest.Mock;

describe('预算编辑页', () => {
  beforeEach(() => {
    mockBack.mockClear();
    mockTriggerAlerts.mockClear();
    mockParams = { month: '2026-12' };
  });

  it('新增总预算并触发预算提醒同步', async () => {
    const { db } = await createTestDb();
    await render(<DbProvider db={db}><BudgetEditScreen /></DbProvider>);
    await fireEvent.changeText(screen.getByLabelText('预算金额'), '500');
    await fireEvent.press(screen.getByLabelText('保存预算'));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockTriggerAlerts).toHaveBeenCalledWith(expect.anything(), '2026-12');
    const rows = listBudgets(db, '2026-12');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ categoryId: null, amount: 50000 });
  });

  it('新增分类预算；金额非法时提示且不关闭', async () => {
    const { db } = await createTestDb();
    const food = createCategory(db, { name: '餐饮', kind: 'expense' });
    await render(<DbProvider db={db}><BudgetEditScreen /></DbProvider>);
    await fireEvent.press(screen.getByText('分类预算'));
    await fireEvent.press(screen.getByText('餐饮'));
    await fireEvent.changeText(screen.getByLabelText('预算金额'), 'abc');
    await fireEvent.press(screen.getByLabelText('保存预算'));
    expect(screen.getByText('请输入大于 0 的金额')).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
    expect(mockTriggerAlerts).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByLabelText('预算金额'), '300');
    await fireEvent.press(screen.getByLabelText('保存预算'));
    expect(listBudgets(db, '2026-12')[0]).toMatchObject({ categoryId: food.id, amount: 30000 });
    expect(mockTriggerAlerts).toHaveBeenCalledWith(expect.anything(), '2026-12');
  });

  it('编辑已有预算并保存后触发预算提醒同步', async () => {
    const { db } = await createTestDb();
    const budget = saveBudget(db, { month: '2026-12', categoryId: null, amount: 10000 });
    mockParams = { id: budget.id };
    await render(<DbProvider db={db}><BudgetEditScreen /></DbProvider>);
    expect(screen.getByDisplayValue('100')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('预算金额'), '800');
    await fireEvent.press(screen.getByLabelText('保存预算'));
    expect(listBudgets(db, '2026-12')[0].amount).toBe(80000);
    expect(mockTriggerAlerts).toHaveBeenCalledWith(expect.anything(), '2026-12');
  });

  it('删除预算后触发预算提醒同步', async () => {
    const { db } = await createTestDb();
    const budget = saveBudget(db, { month: '2026-12', categoryId: null, amount: 10000 });
    mockParams = { id: budget.id };
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((_title, _msg, buttons) => {
      buttons?.find((b) => b.style === 'destructive')?.onPress?.();
    });
    await render(<DbProvider db={db}><BudgetEditScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('删除预算'));
    expect(alertSpy).toHaveBeenCalled();
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(listBudgets(db, '2026-12')).toHaveLength(0);
    expect(mockTriggerAlerts).toHaveBeenCalledWith(expect.anything(), '2026-12');
    expect(mockTriggerAlerts).toHaveBeenCalledTimes(1);
    alertSpy.mockRestore();
  });
});
