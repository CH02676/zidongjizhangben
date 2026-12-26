import { Linking } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import AutoEntryScreen from '../src/app/auto-entry';
import { createPendingEntry } from '../src/db/repositories/pendingEntries';
import { getSetting, setSetting } from '../src/db/repositories/settings';
import * as settingsRepo from '../src/db/repositories/settings';
import * as autoEntryLib from '../src/lib/auto-entry';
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
jest.mock('../src/lib/auto-entry', () => ({
  readAutoEntryStatus: jest.fn(),
  openNotificationListenerSettings: jest.fn(),
  readAccessibilityEnabled: jest.fn(),
  readAccessibilityConnected: jest.fn(),
  openAccessibilitySettings: jest.fn(),
  openWechatApp: jest.fn(),
  readKeepAliveRunning: jest.fn(),
  readIgnoringBatteryOptimizations: jest.fn(),
  openBatteryOptimizationSettings: jest.fn(),
  openAutoStartSettings: jest.fn(),
  requestNotificationRebind: jest.fn(),
}));

const mockReadStatus = autoEntryLib.readAutoEntryStatus as jest.Mock;
const mockOpen = autoEntryLib.openNotificationListenerSettings as jest.Mock;
const mockReadAccessibility = autoEntryLib.readAccessibilityEnabled as jest.Mock;
const mockReadAccessibilityConnected = autoEntryLib.readAccessibilityConnected as jest.Mock;
const mockOpenAccessibility = autoEntryLib.openAccessibilitySettings as jest.Mock;
const mockOpenWechat = autoEntryLib.openWechatApp as jest.Mock;
const mockReadKeepAlive = autoEntryLib.readKeepAliveRunning as jest.Mock;
const mockReadBatteryIgnored = autoEntryLib.readIgnoringBatteryOptimizations as jest.Mock;
const mockOpenBattery = autoEntryLib.openBatteryOptimizationSettings as jest.Mock;
const mockOpenAutoStart = autoEntryLib.openAutoStartSettings as jest.Mock;

describe('自动记账页', () => {
  beforeEach(() => {
    mockNavigate.mockClear();
    useLedgerStore.setState({ revision: 0 });
    mockReadStatus.mockReset().mockReturnValue({ loaded: true, supported: true, enabled: true });
    mockOpen.mockReset().mockReturnValue(true);
    mockReadAccessibility.mockReset().mockReturnValue(true);
    mockReadAccessibilityConnected.mockReset().mockReturnValue(true);
    mockOpenAccessibility.mockReset().mockReturnValue(true);
    mockOpenWechat.mockReset().mockReturnValue(true);
    mockReadKeepAlive.mockReset().mockReturnValue(true);
    mockReadBatteryIgnored.mockReset().mockReturnValue(true);
    mockOpenBattery.mockReset().mockReturnValue(true);
    mockOpenAutoStart.mockReset().mockReturnValue(true);
  });

  it('展示微信通知显示详情提示与打开微信入口；检测到隐藏通知时提示已关闭', async () => {
    const { db } = await createTestDb();
    await render(<DbProvider db={db}><AutoEntryScreen /></DbProvider>);
    expect(screen.getByText('微信通知显示详情')).toBeTruthy();
    expect(screen.getByText('请保持开启')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('打开微信设置'));
    expect(mockOpenWechat).toHaveBeenCalledTimes(1);

    setSetting(db, 'wechat_notice_hidden_detected', '1');
    useLedgerStore.setState({ revision: 1 });
    await render(<DbProvider db={db}><AutoEntryScreen /></DbProvider>);
    expect(screen.getByText('检测到已关闭')).toBeTruthy();
  });

  it('不再展示银行短信卡片，保活与电池优化状态展示并可跳转设置', async () => {
    const { db } = await createTestDb();
    mockReadBatteryIgnored.mockReturnValue(false);
    await render(<DbProvider db={db}><AutoEntryScreen /></DbProvider>);
    expect(screen.queryByText('银行短信')).toBeNull();
    expect(screen.queryByLabelText('短信捕获开关')).toBeNull();
    expect(screen.getByText('未忽略电池优化')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('去设置电池优化'));
    expect(mockOpenBattery).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByLabelText('去设置自启动'));
    expect(mockOpenAutoStart).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByLabelText('权限引导'));
    expect(mockNavigate).toHaveBeenCalledWith('/auto-entry-guide');
  });

  it('无障碍已授权但未连接时显示已断开', async () => {
    const { db } = await createTestDb();
    mockReadAccessibilityConnected.mockReturnValue(false);
    await render(<DbProvider db={db}><AutoEntryScreen /></DbProvider>);
    expect(screen.getByText('无障碍已断开')).toBeTruthy();
    expect(screen.getByLabelText('去开启无障碍')).toBeTruthy();
  });

  it('无障碍未开启时显示去开启入口并可跳转系统无障碍设置', async () => {
    const { db } = await createTestDb();
    mockReadAccessibility.mockReturnValue(false);
    const openSpy = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined as never);
    await render(<DbProvider db={db}><AutoEntryScreen /></DbProvider>);
    expect(screen.getByText('无障碍未开启')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('去开启无障碍'));
    expect(mockOpenAccessibility).toHaveBeenCalledTimes(1);
    expect(openSpy).not.toHaveBeenCalled();
    openSpy.mockRestore();
  });

  it('无障碍已开启时显示「无障碍已开启」且不显示去开启按钮', async () => {
    const { db } = await createTestDb();
    await render(<DbProvider db={db}><AutoEntryScreen /></DbProvider>);
    expect(screen.getByText('无障碍已开启')).toBeTruthy();
    expect(screen.queryByLabelText('去开启无障碍')).toBeNull();
  });

  it('通知监听已开启但未连接时显示「已开启 · 未连接」并可手动重新连接', async () => {
    const { db } = await createTestDb();
    const mockRebind = (autoEntryLib as unknown as { requestNotificationRebind: jest.Mock }).requestNotificationRebind;
    mockRebind.mockReset().mockReturnValue(true);
    mockReadStatus.mockReturnValue({ loaded: true, supported: true, enabled: true, connected: false });
    await render(<DbProvider db={db}><AutoEntryScreen /></DbProvider>);
    expect(screen.getByText('已开启 · 未连接')).toBeTruthy();
    expect(mockRebind).toHaveBeenCalled();
    expect(screen.getByLabelText('去系统设置重新开关通知使用权')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('重新连接通知监听'));
    expect(mockRebind.mock.calls.length).toBeGreaterThanOrEqual(1);
    await fireEvent.press(screen.getByLabelText('去系统设置重新开关通知使用权'));
    expect(mockOpen).toHaveBeenCalled();
  });

  it('已开启时显示「已开启」，展示待确认数量并可跳转待确认与规则管理', async () => {
    const { db } = await createTestDb();
    createPendingEntry(db, { source: 'wechat', channel: 'notification', type: 'expense', amount: 100, merchant: 'A', occurredAt: '2026-12-25T12:00:00', externalId: null, categoryHint: null });
    createPendingEntry(db, { source: 'alipay', channel: 'notification', type: 'expense', amount: 200, merchant: 'B', occurredAt: '2026-12-25T12:00:00', externalId: null, categoryHint: null });
    await render(<DbProvider db={db}><AutoEntryScreen /></DbProvider>);
    expect(screen.getByText('已开启')).toBeTruthy();
    expect(screen.queryByLabelText('去开启')).toBeNull();
    expect(screen.getByText('待确认（2）')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('待确认'));
    expect(mockNavigate).toHaveBeenCalledWith('/pending');
    await fireEvent.press(screen.getByLabelText('规则管理'));
    expect(mockNavigate).toHaveBeenCalledWith('/auto-rules');
  });

  it('未开启时显示「未开启」并可跳转系统通知使用权设置', async () => {
    const { db } = await createTestDb();
    mockReadStatus.mockReturnValue({ loaded: true, supported: true, enabled: false });
    const openSpy = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined as never);
    await render(<DbProvider db={db}><AutoEntryScreen /></DbProvider>);
    expect(screen.getByText('未开启')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('去开启'));
    expect(mockOpen).toHaveBeenCalledTimes(1);
    expect(openSpy).not.toHaveBeenCalled();
    openSpy.mockRestore();
  });

  it('原生打不开设置页时回退到应用设置', async () => {
    const { db } = await createTestDb();
    mockReadStatus.mockReturnValue({ loaded: true, supported: true, enabled: false });
    mockOpen.mockReturnValue(false);
    const openSpy = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined as never);
    await render(<DbProvider db={db}><AutoEntryScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('去开启'));
    await waitFor(() => expect(openSpy).toHaveBeenCalledTimes(1));
    openSpy.mockRestore();
  });

  it('不支持通知监听时显示提示且不显示去开启', async () => {
    const { db } = await createTestDb();
    mockReadStatus.mockReturnValue({ loaded: false, supported: false, enabled: false });
    await render(<DbProvider db={db}><AutoEntryScreen /></DbProvider>);
    expect(screen.getByText('当前环境不支持通知监听')).toBeTruthy();
    expect(screen.queryByLabelText('去开启')).toBeNull();
  });

  it('切换通知监听捕获开关写入设置，失败时显示错误并保留原值', async () => {
    const { db } = await createTestDb();
    await render(<DbProvider db={db}><AutoEntryScreen /></DbProvider>);
    await fireEvent(screen.getByLabelText('通知监听捕获开关'), 'valueChange', false);
    expect(getSetting(db, 'auto_entry_channel_notification')).toBe('0');

    const spy = jest.spyOn(settingsRepo, 'setSetting').mockImplementation(() => { throw new Error('写入失败'); });
    await fireEvent(screen.getByLabelText('通知监听捕获开关'), 'valueChange', true);
    expect(screen.getByText('写入失败')).toBeTruthy();
    expect(getSetting(db, 'auto_entry_channel_notification')).toBe('0');
    spy.mockRestore();

    await fireEvent(screen.getByLabelText('通知监听捕获开关'), 'valueChange', true);
    expect(getSetting(db, 'auto_entry_channel_notification')).toBe('1');
    expect(screen.queryByText('写入失败')).toBeNull();
    setSetting(db, 'auto_entry_channel_notification', '1');
  });
});
