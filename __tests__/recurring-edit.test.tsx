import { Alert } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import RecurringEditScreen from '../src/app/recurring-edit';
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { createRecurringRule, listRecurringRules } from '../src/db/repositories/recurringRules';
import { createTestDb } from './helpers/testDb';

const mockBack = jest.fn();
let mockParams: { id?: string } = {};

jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  useRouter: () => ({ push: jest.fn(), navigate: jest.fn(), back: mockBack }),
  useLocalSearchParams: () => mockParams,
}));

async function setup() {
  const { db } = await createTestDb();
  const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
  const debit = createAccount(db, { name: '储蓄卡', type: 'debit', initialBalance: 0 });
  const food = createCategory(db, { name: '餐饮', kind: 'expense' });
  const salary = createCategory(db, { name: '工资', kind: 'income' });
  return { db, cash, debit, food, salary };
}

describe('周期账单编辑页', () => {
  beforeEach(() => {
    mockBack.mockClear();
    mockParams = {};
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('新增支出周期账单并保存（可选择未来日期）', async () => {
    const { db, cash, food } = await setup();
    const now = new Date();
    const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const expectedNextRunAt = `${nextMonth.getFullYear()}-${String(nextMonth.getMonth() + 1).padStart(2, '0')}-01T09:00:00`;
    await render(<DbProvider db={db}><RecurringEditScreen /></DbProvider>);
    await fireEvent.changeText(screen.getByLabelText('周期金额'), '35');
    await fireEvent.press(screen.getByLabelText('周期 每周'));
    await fireEvent.press(screen.getByLabelText('选择下次生成日期'));
    await fireEvent.press(screen.getByLabelText('下个月'));
    await fireEvent.press(screen.getByLabelText(`${nextMonth.getFullYear()}年${nextMonth.getMonth() + 1}月1日`));
    await fireEvent.press(screen.getByLabelText('分类：餐饮'));
    await fireEvent.press(screen.getByLabelText('账户：现金'));
    await fireEvent.changeText(screen.getByLabelText('周期备注'), '午饭');
    await fireEvent.press(screen.getByLabelText('保存周期账单'));
    expect(mockBack).toHaveBeenCalledTimes(1);
    const rules = listRecurringRules(db);
    expect(rules).toHaveLength(1);
    expect(rules[0]).toMatchObject({
      type: 'expense', amount: 3500, categoryId: food.id, accountId: cash.id, toAccountId: null,
      note: '午饭', frequency: 'weekly', nextRunAt: expectedNextRunAt, enabled: true,
    });
  });

  it('金额非法或未选分类时提示且不关闭', async () => {
    const { db } = await setup();
    await render(<DbProvider db={db}><RecurringEditScreen /></DbProvider>);
    await fireEvent.changeText(screen.getByLabelText('周期金额'), 'abc');
    await fireEvent.press(screen.getByLabelText('保存周期账单'));
    expect(screen.getByText('请输入大于 0 的金额')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('周期金额'), '50');
    await fireEvent.press(screen.getByLabelText('保存周期账单'));
    expect(screen.getByText('请选择分类')).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
    expect(listRecurringRules(db)).toHaveLength(0);
  });

  it('新增转账周期账单校验转入账户并保存', async () => {
    const { db, cash, debit } = await setup();
    await render(<DbProvider db={db}><RecurringEditScreen /></DbProvider>);
    await fireEvent.press(screen.getByText('转账'));
    await fireEvent.changeText(screen.getByLabelText('周期金额'), '500');
    await fireEvent.press(screen.getByLabelText('转出账户：现金'));
    await fireEvent.press(screen.getByLabelText('保存周期账单'));
    expect(screen.getByText('请选择转入账户')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('转入账户：储蓄卡'));
    await fireEvent.press(screen.getByLabelText('保存周期账单'));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(listRecurringRules(db)[0]).toMatchObject({
      type: 'transfer', amount: 50000, categoryId: null, accountId: cash.id, toAccountId: debit.id,
    });
  });

  it('编辑已有规则并保存', async () => {
    const { db, cash, food } = await setup();
    const rule = createRecurringRule(db, {
      type: 'expense', amount: 3500, categoryId: food.id, accountId: cash.id, toAccountId: null,
      note: '房租', frequency: 'monthly', nextRunAt: '2099-01-01T09:00:00',
    });
    mockParams = { id: rule.id };
    await render(<DbProvider db={db}><RecurringEditScreen /></DbProvider>);
    expect(screen.getByDisplayValue('35')).toBeTruthy();
    expect(screen.getByDisplayValue('房租')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('周期金额'), '40');
    await fireEvent.press(screen.getByLabelText('保存周期账单'));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(listRecurringRules(db)[0]).toMatchObject({ amount: 4000, note: '房租' });
  });

  it('删除规则并返回', async () => {
    const { db, cash, food } = await setup();
    const rule = createRecurringRule(db, {
      type: 'expense', amount: 3500, categoryId: food.id, accountId: cash.id, toAccountId: null,
      note: null, frequency: 'monthly', nextRunAt: '2099-01-01T09:00:00',
    });
    mockParams = { id: rule.id };
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((_title, _msg, buttons) => {
      buttons?.find((b) => b.style === 'destructive')?.onPress?.();
    });
    await render(<DbProvider db={db}><RecurringEditScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('删除周期账单'));
    expect(alertSpy).toHaveBeenCalled();
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(listRecurringRules(db)).toHaveLength(0);
  });

  it('规则不存在时显示提示', async () => {
    const { db } = await setup();
    mockParams = { id: 'missing' };
    await render(<DbProvider db={db}><RecurringEditScreen /></DbProvider>);
    expect(screen.getByText('周期账单不存在')).toBeTruthy();
  });
});
