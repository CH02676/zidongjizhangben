import { Alert } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import AutoRuleEditScreen from '../src/app/auto-rule-edit';
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { getAutoImportRule, upsertAutoImportRule } from '../src/db/repositories/autoImportRules';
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
  const wechat = createAccount(db, { name: '微信零钱', type: 'wechat', initialBalance: 0 });
  const alipay = createAccount(db, { name: '支付宝余额', type: 'alipay', initialBalance: 0 });
  const food = createCategory(db, { name: '餐饮', kind: 'expense' });
  const shopping = createCategory(db, { name: '购物', kind: 'expense' });
  const salary = createCategory(db, { name: '工资', kind: 'income' });
  return { db, wechat, alipay, food, shopping, salary };
}

describe('规则编辑页', () => {
  beforeEach(() => {
    mockBack.mockClear();
    mockParams = {};
    useLedgerStore.setState({ revision: 0 });
  });

  it('修改分类与账户后保存并返回', async () => {
    const { db, wechat, food, shopping, alipay } = await setup();
    const rule = upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: '美团', categoryId: food.id, accountId: wechat.id, ignore: false });
    mockParams = { id: rule.id };
    await render(<DbProvider db={db}><AutoRuleEditScreen /></DbProvider>);
    expect(screen.getByText('美团')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('规则分类：购物'));
    await fireEvent.press(screen.getByLabelText('规则账户：支付宝余额'));
    await fireEvent.press(screen.getByLabelText('保存规则'));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(getAutoImportRule(db, rule.id)).toMatchObject({ categoryId: shopping.id, accountId: alipay.id, ignore: false });
  });

  it('切换收入分类后保存使用收入分类；账户可选默认', async () => {
    const { db, food, salary } = await setup();
    const rule = upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: '兼职', categoryId: food.id, accountId: null, ignore: false });
    mockParams = { id: rule.id };
    await render(<DbProvider db={db}><AutoRuleEditScreen /></DbProvider>);
    await fireEvent.press(screen.getByText('收入'));
    await fireEvent.press(screen.getByLabelText('规则分类：工资'));
    await fireEvent.press(screen.getByLabelText('保存规则'));
    expect(getAutoImportRule(db, rule.id)).toMatchObject({ categoryId: salary.id, accountId: null });
  });

  it('开启忽略后保存清空分类与账户', async () => {
    const { db, wechat, food } = await setup();
    const rule = upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: '美团', categoryId: food.id, accountId: wechat.id, ignore: false });
    mockParams = { id: rule.id };
    await render(<DbProvider db={db}><AutoRuleEditScreen /></DbProvider>);
    await fireEvent(screen.getByLabelText('忽略该商户'), 'valueChange', true);
    await fireEvent.press(screen.getByLabelText('保存规则'));
    expect(getAutoImportRule(db, rule.id)).toMatchObject({ ignore: true, categoryId: null, accountId: null });
  });

  it('未选择分类时提示错误且不关闭', async () => {
    const { db, wechat } = await setup();
    const rule = upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: '美团', categoryId: null, accountId: wechat.id, ignore: false });
    mockParams = { id: rule.id };
    await render(<DbProvider db={db}><AutoRuleEditScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('保存规则'));
    expect(screen.getByText('请选择分类')).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('删除规则：确认后删除并返回', async () => {
    const { db, wechat, food } = await setup();
    const rule = upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: '美团', categoryId: food.id, accountId: wechat.id, ignore: false });
    mockParams = { id: rule.id };
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((_title, _msg, buttons) => {
      buttons?.find((b) => b.style === 'destructive')?.onPress?.();
    });
    await render(<DbProvider db={db}><AutoRuleEditScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('删除规则'));
    expect(alertSpy).toHaveBeenCalled();
    expect(getAutoImportRule(db, rule.id)).toBeNull();
    expect(mockBack).toHaveBeenCalledTimes(1);
    alertSpy.mockRestore();
  });

  it('规则不存在时显示提示并可返回', async () => {
    const { db } = await setup();
    mockParams = { id: 'missing' };
    await render(<DbProvider db={db}><AutoRuleEditScreen /></DbProvider>);
    expect(screen.getByText('规则不存在')).toBeTruthy();
    await fireEvent.press(screen.getByText('返回'));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });
});
