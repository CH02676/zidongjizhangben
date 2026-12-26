import { Linking } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import AutoEntryGuideScreen from '../src/app/auto-entry-guide';
import { createPendingEntry } from '../src/db/repositories/pendingEntries';
import * as autoEntryLib from '../src/lib/auto-entry';
import { useLedgerStore } from '../src/stores/ledger';
import { createTestDb } from './helpers/testDb';

const mockBack = jest.fn();

jest.mock('expo-router', () => {
  const React = require('react');
  return {
    useRouter: () => ({ push: jest.fn(), navigate: jest.fn(), back: mockBack }),
    useFocusEffect: (effect: () => void | (() => void)) => { React.useEffect(effect, [effect]); },
  };
});
jest.mock('../src/lib/auto-entry', () => ({
  readAutoEntryStatus: jest.fn(),
  openNotificationListenerSettings: jest.fn(),
  readAccessibilityEnabled: jest.fn(),
  readAccessibilityConnected: jest.fn(),
  openAccessibilitySettings: jest.fn(),
  readSmsPermission: jest.fn(),
  requestSmsPermission: jest.fn(),
  readKeepAliveRunning: jest.fn(),
  readIgnoringBatteryOptimizations: jest.fn(),
  openBatteryOptimizationSettings: jest.fn(),
  openAutoStartSettings: jest.fn(),
}));

const mockReadStatus = autoEntryLib.readAutoEntryStatus as jest.Mock;
const mockOpenNotification = autoEntryLib.openNotificationListenerSettings as jest.Mock;
const mockReadAccessibility = autoEntryLib.readAccessibilityEnabled as jest.Mock;
const mockReadAccessibilityConnected = autoEntryLib.readAccessibilityConnected as jest.Mock;
const mockOpenAccessibility = autoEntryLib.openAccessibilitySettings as jest.Mock;
const mockReadSms = autoEntryLib.readSmsPermission as jest.Mock;
const mockRequestSms = autoEntryLib.requestSmsPermission as jest.Mock;
const mockReadKeepAlive = autoEntryLib.readKeepAliveRunning as jest.Mock;
const mockReadBatteryIgnored = autoEntryLib.readIgnoringBatteryOptimizations as jest.Mock;
const mockOpenBattery = autoEntryLib.openBatteryOptimizationSettings as jest.Mock;
const mockOpenAutoStart = autoEntryLib.openAutoStartSettings as jest.Mock;

describe('权限引导页', () => {
  beforeEach(() => {
    mockBack.mockClear();
    useLedgerStore.setState({ revision: 0 });
    mockReadStatus.mockReset().mockReturnValue({ loaded: true, supported: true, enabled: true });
    mockOpenNotification.mockReset().mockReturnValue(true);
    mockReadAccessibility.mockReset().mockReturnValue(true);
    mockReadAccessibilityConnected.mockReset().mockReturnValue(true);
    mockOpenAccessibility.mockReset().mockReturnValue(true);
    mockReadSms.mockReset().mockReturnValue(true);
    mockRequestSms.mockReset().mockResolvedValue(true);
    mockReadKeepAlive.mockReset().mockReturnValue(true);
    mockReadBatteryIgnored.mockReset().mockReturnValue(true);
    mockOpenBattery.mockReset().mockReturnValue(true);
    mockOpenAutoStart.mockReset().mockReturnValue(true);
  });

  it('全部就绪时显示各步已开启与待确认数量', async () => {
    const { db } = await createTestDb();
    createPendingEntry(db, {
      source: 'wechat', channel: 'notification', type: 'expense', amount: 1, merchant: null,
      occurredAt: '2026-12-26T12:00:00', externalId: null, categoryHint: null,
    });
    await render(<DbProvider db={db}><AutoEntryGuideScreen /></DbProvider>);
    expect(screen.getAllByText('已开启').length).toBeGreaterThanOrEqual(3);
    expect(screen.getByText('已授权')).toBeTruthy();
    expect(screen.getByText('待确认 1 条')).toBeTruthy();
    expect(screen.queryByLabelText('引导去开启通知')).toBeNull();
  });

  it('未开启各项时显示按钮并可跳转系统设置', async () => {
    const { db } = await createTestDb();
    mockReadStatus.mockReturnValue({ loaded: true, supported: true, enabled: false });
    mockReadAccessibility.mockReturnValue(false);
    mockReadSms.mockReturnValue(false);
    mockReadBatteryIgnored.mockReturnValue(false);
    const openSpy = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined as never);
    await render(<DbProvider db={db}><AutoEntryGuideScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('引导去开启通知'));
    expect(mockOpenNotification).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByLabelText('引导去开启无障碍'));
    expect(mockOpenAccessibility).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByLabelText('引导授权短信'));
    expect(mockRequestSms).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByLabelText('引导去设置电池优化'));
    expect(mockOpenBattery).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByLabelText('引导去设置自启动'));
    expect(mockOpenAutoStart).toHaveBeenCalledTimes(1);
    expect(openSpy).not.toHaveBeenCalled();
    openSpy.mockRestore();
  });

  it('点击完成返回上一页', async () => {
    const { db } = await createTestDb();
    await render(<DbProvider db={db}><AutoEntryGuideScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('完成引导'));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });
});
