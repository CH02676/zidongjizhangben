import { act, render, screen } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import { AutoEntryListener } from '../src/features/auto-entry/AutoEntryListener';
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { upsertAutoImportRule } from '../src/db/repositories/autoImportRules';
import { listPendingEntries } from '../src/db/repositories/pendingEntries';
import { setSetting } from '../src/db/repositories/settings';
import { createTransaction, listTransactionsByRange } from '../src/db/repositories/transactions';
import type { NativeAutoEntryEvent } from '../src/lib/auto-entry';
import { createTestDb } from './helpers/testDb';

const mockDrain = jest.fn();
const mockSubscribe = jest.fn();
const mockRemove = jest.fn();
let mockActiveListener: ((event: NativeAutoEntryEvent) => void) | null = null;

jest.mock('../src/lib/auto-entry', () => ({
  startKeepAlive: () => true,
  drainAutoEntryEvents: () => mockDrain(),
  subscribeAutoEntryEvents: (listener: (event: NativeAutoEntryEvent) => void) => {
    mockActiveListener = listener;
    mockSubscribe(listener);
    return { remove: mockRemove };
  },
}));

async function setup() {
  const { db } = await createTestDb();
  const wechat = createAccount(db, { name: '微信零钱', type: 'wechat', initialBalance: 0 });
  const other = createCategory(db, { name: '其他', kind: 'expense' });
  const transferCat = createCategory(db, { name: '转账与往来', kind: 'expense' });
  createCategory(db, { name: '其他收入', kind: 'income' });
  createCategory(db, { name: '退款', kind: 'income' });
  return { db, wechat, other, transferCat };
}

function nativeEvent(overrides: Partial<NativeAutoEntryEvent> = {}): NativeAutoEntryEvent {
  return {
    packageName: 'com.tencent.mm', title: '微信支付', text: '已支付¥12.50',
    postedAt: new Date(2026, 11, 25, 12, 0, 0).getTime(), key: 'k1', ...overrides,
  };
}

async function emit(event: NativeAutoEntryEvent) {
  await act(async () => { mockActiveListener?.(event); });
}

describe('AutoEntryListener', () => {
  beforeEach(() => {
    mockActiveListener = null;
    mockDrain.mockReset().mockReturnValue([]);
    mockSubscribe.mockReset();
    mockRemove.mockReset();
  });

  it('订阅原生事件，未命中规则时创建待确认并显示捕获提示', async () => {
    const { db } = await setup();
    await render(<DbProvider db={db}><AutoEntryListener /></DbProvider>);
    expect(mockSubscribe).toHaveBeenCalledTimes(1);
    expect(mockActiveListener).toBeTruthy();
    await emit(nativeEvent());
    expect(screen.getByText('已捕获 ¥12.50，请确认')).toBeTruthy();
    expect(listPendingEntries(db, 'pending')).toHaveLength(1);
  });

  it('命中规则时自动落账并提示', async () => {
    const { db, wechat, transferCat } = await setup();
    upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: '美团', categoryId: transferCat.id, accountId: wechat.id, ignore: false });
    await render(<DbProvider db={db}><AutoEntryListener /></DbProvider>);
    await emit(nativeEvent({ text: '向美团付款¥35.00' }));
    expect(screen.getByText('已自动记账 ¥35.00')).toBeTruthy();
    expect(listPendingEntries(db, 'pending')).toHaveLength(0);
    expect(listTransactionsByRange(db, '2026-12-25T00:00:00', '2026-12-26T00:00:00')).toHaveLength(1);
  });

  it('同渠道同金额 90 秒内两次通知视为两笔并各自提示', async () => {
    const { db } = await setup();
    await render(<DbProvider db={db}><AutoEntryListener /></DbProvider>);
    await emit(nativeEvent());
    await emit(nativeEvent({ postedAt: new Date(2026, 11, 25, 12, 0, 30).getTime() }));
    expect(listPendingEntries(db, 'pending')).toHaveLength(2);
    expect(screen.getByText('已捕获 ¥12.50，请确认')).toBeTruthy();
  });

  it('同单号重复通知不重复入队也不提示', async () => {
    const { db } = await setup();
    await render(<DbProvider db={db}><AutoEntryListener /></DbProvider>);
    await emit(nativeEvent({ text: '向美团付款¥12.50，交易单号 420000000001' }));
    await emit(nativeEvent({ text: '向美团付款¥12.50，交易单号 420000000001', postedAt: new Date(2026, 11, 25, 12, 0, 30).getTime() }));
    expect(listPendingEntries(db, 'pending')).toHaveLength(1);
    expect(screen.queryByText(/已捕获/)).toBeNull();
  });

  it('挂载时冲刷原生队列里的事件', async () => {
    const { db } = await setup();
    mockDrain.mockReturnValue([nativeEvent()]);
    await render(<DbProvider db={db}><AutoEntryListener /></DbProvider>);
    expect(listPendingEntries(db, 'pending')).toHaveLength(1);
    expect(screen.getByText('已捕获 ¥12.50，请确认')).toBeTruthy();
  });

  it('关闭通知监听捕获开关后不处理事件', async () => {
    const { db } = await setup();
    setSetting(db, 'auto_entry_channel_notification', '0');
    await render(<DbProvider db={db}><AutoEntryListener /></DbProvider>);
    await emit(nativeEvent());
    expect(listPendingEntries(db, 'pending')).toHaveLength(0);
    expect(screen.queryByText(/已捕获/)).toBeNull();
  });

  it('退款通知按普通收入提示待确认，不改动原支出流水', async () => {
    const { db, wechat, other } = await setup();
    createTransaction(db, {
      type: 'expense', amount: 1200, categoryId: other.id, accountId: wechat.id, toAccountId: null,
      occurredAt: '2026-12-20T10:00:00', source: 'wechat', merchant: '美团',
    });
    await render(<DbProvider db={db}><AutoEntryListener /></DbProvider>);
    await emit(nativeEvent({ text: '已退款¥12.00' }));
    expect(screen.getByText('已捕获 ¥12.00，请确认')).toBeTruthy();
    expect(listPendingEntries(db, 'pending')[0]).toMatchObject({ type: 'income', categoryHint: '退款' });
  });

  it('关闭无障碍通道开关后不处理无障碍事件', async () => {
    const { db } = await setup();
    setSetting(db, 'auto_entry_channel_accessibility', '0');
    await render(<DbProvider db={db}><AutoEntryListener /></DbProvider>);
    await emit(nativeEvent({ channel: 'accessibility', text: '支付成功 ¥0.01' }));
    expect(listPendingEntries(db, 'pending')).toHaveLength(0);
  });

  it('无障碍事件按渠道进入流水线', async () => {
    const { db } = await setup();
    await render(<DbProvider db={db}><AutoEntryListener /></DbProvider>);
    await emit(nativeEvent({ channel: 'accessibility', text: '支付成功 ¥0.01 收款方 曹光乾' }));
    const pending = listPendingEntries(db, 'pending');
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ channel: 'accessibility', type: 'expense', amount: 1, merchant: '曹光乾' });
  });

  it('卸载时取消订阅', async () => {
    const { db } = await setup();
    const { unmount } = await render(<DbProvider db={db}><AutoEntryListener /></DbProvider>);
    await unmount();
    expect(mockRemove).toHaveBeenCalledTimes(1);
  });
});
