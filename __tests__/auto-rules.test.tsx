import { fireEvent, render, screen } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import AutoRulesScreen from '../src/app/auto-rules';
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { upsertAutoImportRule } from '../src/db/repositories/autoImportRules';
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

describe('规则管理页', () => {
  beforeEach(() => {
    mockNavigate.mockClear();
    useLedgerStore.setState({ revision: 0 });
  });

  it('没有规则时显示空态', async () => {
    const { db } = await createTestDb();
    await render(<DbProvider db={db}><AutoRulesScreen /></DbProvider>);
    expect(screen.getByText('还没有规则')).toBeTruthy();
  });

  it('展示来源、目标分类/账户、忽略标记与命中次数，点击进入编辑', async () => {
    const { db } = await createTestDb();
    const wechat = createAccount(db, { name: '微信零钱', type: 'wechat', initialBalance: 0 });
    const food = createCategory(db, { name: '餐饮', kind: 'expense' });
    const auto = upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: '美团', categoryId: food.id, accountId: wechat.id, ignore: false });
    upsertAutoImportRule(db, { source: 'sms', matchType: 'merchant', matchValue: '广告', categoryId: null, accountId: null, ignore: true });
    await render(<DbProvider db={db}><AutoRulesScreen /></DbProvider>);
    expect(screen.getByText('美团')).toBeTruthy();
    expect(screen.getByText('微信 · 餐饮 · 微信零钱 · 命中 1 次')).toBeTruthy();
    expect(screen.getByText('广告')).toBeTruthy();
    expect(screen.getByText('短信 · 直接忽略 · 命中 1 次')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('规则 美团'));
    expect(mockNavigate).toHaveBeenCalledWith({ pathname: '/auto-rule-edit', params: { id: auto.id } });
  });

  it('规则未指定分类/账户时显示默认兜底文案', async () => {
    const { db } = await createTestDb();
    upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: '张三', categoryId: null, accountId: null, ignore: false });
    await render(<DbProvider db={db}><AutoRulesScreen /></DbProvider>);
    expect(screen.getByText('微信 · 默认分类 · 默认账户 · 命中 1 次')).toBeTruthy();
  });
});
