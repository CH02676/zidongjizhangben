import { Alert } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import PrivacyScreen from '../src/app/privacy';
import { acceptLegal, hasAcceptedLegal } from '../src/features/legal/consent';
import { listTransactionsByRange } from '../src/db/repositories/transactions';
import { createTransaction } from '../src/db/repositories/transactions';
import { listAccounts } from '../src/db/repositories/accounts';
import { listCategories } from '../src/db/repositories/categories';
import { createPendingEntry, listPendingEntries } from '../src/db/repositories/pendingEntries';
import { useLedgerStore } from '../src/stores/ledger';
import { ensureSeeded } from '../src/db/seed';
import { createTestDb } from './helpers/testDb';

const mockNavigate = jest.fn();

jest.mock('expo-router', () => {
  const React = require('react');
  return {
    useRouter: () => ({ push: jest.fn(), navigate: mockNavigate, back: jest.fn() }),
    useFocusEffect: (effect: () => void | (() => void)) => { React.useEffect(effect, [effect]); },
  };
});

async function setup() {
  const { db } = await createTestDb();
  ensureSeeded(db);
  const cash = listAccounts(db)[0];
  const food = listCategories(db).find((c) => c.kind === 'expense')!;
  createTransaction(db, {
    type: 'expense', amount: 1250, categoryId: food.id, accountId: cash.id, toAccountId: null,
    occurredAt: '2026-12-26T12:00:00', note: '午饭', source: 'manual',
  });
  createPendingEntry(db, {
    source: 'wechat', channel: 'notification', type: 'expense', amount: 100, merchant: '美团',
    occurredAt: '2026-12-26T12:01:00', externalId: null,
  });
  acceptLegal(db, '2026-12-26T10:00:00');
  return { db };
}

describe('隐私中心页', () => {
  beforeEach(() => {
    mockNavigate.mockClear();
    useLedgerStore.setState({ revision: 0 });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('展示数据统计、协议同意与隐私承诺，并可跳转导出与协议页', async () => {
    const { db } = await setup();
    await render(<DbProvider db={db}><PrivacyScreen /></DbProvider>);
    expect(screen.getByText('隐私承诺')).toBeTruthy();
    expect(screen.getByText(/ML Kit 中文 OCR 离线完成/)).toBeTruthy();
    expect(screen.getByText('已同意（2026-12-26）')).toBeTruthy();
    expect(screen.getByText('流水')).toBeTruthy();
    expect(screen.getAllByText('1 条').length).toBeGreaterThanOrEqual(2);

    await fireEvent.press(screen.getByLabelText('导出个人数据副本'));
    expect(mockNavigate).toHaveBeenCalledWith('/export');
    await fireEvent.press(screen.getByLabelText('查看隐私政策'));
    expect(mockNavigate).toHaveBeenCalledWith({ pathname: '/legal', params: { doc: 'privacy' } });
    await fireEvent.press(screen.getByLabelText('查看用户协议'));
    expect(mockNavigate).toHaveBeenCalledWith({ pathname: '/legal', params: { doc: 'terms' } });
  });

  it('二次确认后清空流水并提示结果，待确认保留', async () => {
    const { db } = await setup();
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((_title, _msg, buttons) => {
      buttons?.find((b) => b.style === 'destructive')?.onPress?.();
    });
    await render(<DbProvider db={db}><PrivacyScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('清空流水'));
    expect(alertSpy).toHaveBeenCalledWith('清空流水？', expect.stringContaining('将删除全部流水记录'), expect.any(Array));
    await waitFor(() => expect(screen.getByText('已执行：清空流水')).toBeTruthy());
    expect(listTransactionsByRange(db, '2000-01-01T00:00:00', '2100-01-01T00:00:00')).toHaveLength(0);
    expect(listPendingEntries(db)).toHaveLength(1);
    expect(screen.getAllByText('0 条').length).toBeGreaterThanOrEqual(1);
  });

  it('二次确认后清空全部数据并恢复默认账户与分类', async () => {
    const { db } = await setup();
    jest.spyOn(Alert, 'alert').mockImplementation((_title, _msg, buttons) => {
      buttons?.find((b) => b.style === 'destructive')?.onPress?.();
    });
    await render(<DbProvider db={db}><PrivacyScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('清空全部数据'));
    await waitFor(() => expect(screen.getByText('已执行：清空全部数据')).toBeTruthy());
    expect(listAccounts(db).length).toBeGreaterThan(0);
    expect(listCategories(db).length).toBeGreaterThan(0);
    expect(hasAcceptedLegal(db)).toBe(false);
  });

  it('撤回自动记账同意后关闭两个通道，撤回协议同意后清除同意记录', async () => {
    const { db } = await setup();
    jest.spyOn(Alert, 'alert').mockImplementation((_title, _msg, buttons) => {
      buttons?.find((b) => b.style === 'destructive')?.onPress?.();
    });
    await render(<DbProvider db={db}><PrivacyScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('撤回自动记账同意'));
    await waitFor(() => expect(screen.getByText(/已撤回自动记账同意/)).toBeTruthy());
    expect(screen.getAllByText('已关闭')).toHaveLength(2);

    await fireEvent.press(screen.getByLabelText('撤回协议同意'));
    await waitFor(() => expect(screen.getByText('已撤回协议同意')).toBeTruthy());
    expect(hasAcceptedLegal(db)).toBe(false);
  });
});
