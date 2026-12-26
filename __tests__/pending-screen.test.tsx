import { fireEvent, render, screen } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import PendingScreen from '../src/app/pending';
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { listAutoImportRules } from '../src/db/repositories/autoImportRules';
import { createPendingEntry, getPendingEntry } from '../src/db/repositories/pendingEntries';
import { listTransactionsByRange } from '../src/db/repositories/transactions';
import type { PendingEntryInput } from '../src/db/types';
import { useLedgerStore } from '../src/stores/ledger';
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

async function setup() {
  const { db } = await createTestDb();
  const wechat = createAccount(db, { name: '微信零钱', type: 'wechat', initialBalance: 0 });
  createAccount(db, { name: '支付宝余额', type: 'alipay', initialBalance: 0 });
  createAccount(db, { name: '银行卡', type: 'debit', initialBalance: 0 });
  createAccount(db, { name: '信用卡', type: 'credit', initialBalance: 0 });
  createCategory(db, { name: '其他', kind: 'expense' });
  const transferCat = createCategory(db, { name: '转账与往来', kind: 'expense' });
  createCategory(db, { name: '其他收入', kind: 'income' });
  createCategory(db, { name: '退款', kind: 'income' });
  return { db, wechat, transferCat };
}

function pendingInput(overrides: Partial<PendingEntryInput> = {}): PendingEntryInput {
  return {
    source: 'wechat', channel: 'notification', type: 'expense', amount: 1250,
    merchant: '美团', occurredAt: '2026-12-25T12:00:00', externalId: null, categoryHint: null, ...overrides,
  };
}

describe('待确认页', () => {
  beforeEach(() => {
    mockNavigate.mockClear();
    useLedgerStore.setState({ revision: 0 });
  });

  it('无待确认时显示空态', async () => {
    const { db } = await setup();
    await render(<DbProvider db={db}><PendingScreen /></DbProvider>);
    expect(screen.getByText('没有待确认的账单')).toBeTruthy();
  });

  it('展示商户、来源、类型、时间与金额；点击确认生成流水并学习规则', async () => {
    const { db, transferCat } = await setup();
    const entry = createPendingEntry(db, { ...pendingInput(), categoryHint: '转账与往来' });
    await render(<DbProvider db={db}><PendingScreen /></DbProvider>);
    expect(screen.getByText('美团')).toBeTruthy();
    expect(screen.getByText('微信 · 支出 · 12-25 12:00')).toBeTruthy();
    expect(screen.getByText('-¥12.50')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('确认 美团'));
    expect(getPendingEntry(db, entry.id)?.status).toBe('confirmed');
    expect(listTransactionsByRange(db, '2026-12-25T00:00:00', '2026-12-26T00:00:00')).toHaveLength(1);
    expect(listAutoImportRules(db)[0]).toMatchObject({ matchValue: '美团', categoryId: transferCat.id });
    expect(screen.queryByText('美团')).toBeNull();
    expect(screen.getByText('没有待确认的账单')).toBeTruthy();
  });

  it('点击忽略置为 ignored 并写入 ignore 规则', async () => {
    const { db } = await setup();
    const entry = createPendingEntry(db, pendingInput());
    await render(<DbProvider db={db}><PendingScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('忽略 美团'));
    expect(getPendingEntry(db, entry.id)?.status).toBe('ignored');
    expect(listAutoImportRules(db)[0]).toMatchObject({ matchValue: '美团', ignore: true });
  });

  it('点击修改跳转到确认编辑页', async () => {
    const { db } = await setup();
    const entry = createPendingEntry(db, pendingInput());
    await render(<DbProvider db={db}><PendingScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('修改 美团'));
    expect(mockNavigate).toHaveBeenCalledWith({ pathname: '/pending-edit', params: { id: entry.id } });
  });

  it('全部确认：成功项落库，失败项保留并提示数量', async () => {
    const { db } = await createTestDb();
    createAccount(db, { name: '微信零钱', type: 'wechat', initialBalance: 0 });
    createCategory(db, { name: '其他', kind: 'expense' });
    createCategory(db, { name: '其他收入', kind: 'income' });
    const ok = createPendingEntry(db, pendingInput());
    const bad = createPendingEntry(db, { ...pendingInput(), type: 'transfer', merchant: '信用卡还款', occurredAt: '2026-12-25T11:00:00' });
    await render(<DbProvider db={db}><PendingScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('全部确认'));
    expect(getPendingEntry(db, ok.id)?.status).toBe('confirmed');
    expect(getPendingEntry(db, bad.id)?.status).toBe('pending');
    expect(screen.getByText('已确认 1 笔，1 笔需手动处理')).toBeTruthy();
  });

  it('确认失败时显示错误且保留待确认', async () => {
    const { db } = await createTestDb();
    createAccount(db, { name: '微信零钱', type: 'wechat', initialBalance: 0 });
    const entry = createPendingEntry(db, pendingInput());
    await render(<DbProvider db={db}><PendingScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('确认 美团'));
    expect(screen.getByText('请选择分类')).toBeTruthy();
    expect(getPendingEntry(db, entry.id)?.status).toBe('pending');
  });

  it('未知商户显示兜底标题', async () => {
    const { db } = await setup();
    createPendingEntry(db, { ...pendingInput(), merchant: null });
    await render(<DbProvider db={db}><PendingScreen /></DbProvider>);
    expect(screen.getByText('未知商户')).toBeTruthy();
    expect(screen.getByLabelText('确认 未知商户')).toBeTruthy();
  });
});
