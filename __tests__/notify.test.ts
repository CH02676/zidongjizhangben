import type { BudgetAlert } from '../src/features/budget/alerts';
import { nextReminderDate } from '../src/features/budget/time';

jest.mock('expo-notifications', () => ({
  SchedulableTriggerInputTypes: { DATE: 'date' },
  AndroidImportance: { DEFAULT: 3 },
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  scheduleNotificationAsync: jest.fn(),
  getAllScheduledNotificationsAsync: jest.fn(),
  cancelScheduledNotificationAsync: jest.fn(),
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(),
}));

interface MockedNotifications {
  SchedulableTriggerInputTypes: { DATE: string };
  AndroidImportance: { DEFAULT: number };
  getPermissionsAsync: jest.Mock;
  requestPermissionsAsync: jest.Mock;
  scheduleNotificationAsync: jest.Mock;
  getAllScheduledNotificationsAsync: jest.Mock;
  cancelScheduledNotificationAsync: jest.Mock;
  setNotificationHandler: jest.Mock;
  setNotificationChannelAsync: jest.Mock;
}

type NotifyModule = typeof import('../src/features/budget/notify');

let Notifications: MockedNotifications;
let notifyModule: NotifyModule;

function loadNotify(): NotifyModule {
  jest.resetModules();
  jest.clearAllMocks();
  Notifications = require('expo-notifications') as MockedNotifications;
  Notifications.getPermissionsAsync.mockResolvedValue({ granted: true, status: 'granted' });
  Notifications.requestPermissionsAsync.mockResolvedValue({ granted: true, status: 'granted' });
  Notifications.scheduleNotificationAsync.mockResolvedValue('scheduled-id');
  Notifications.getAllScheduledNotificationsAsync.mockResolvedValue([]);
  Notifications.cancelScheduledNotificationAsync.mockResolvedValue(undefined);
  Notifications.setNotificationHandler.mockReturnValue(undefined);
  Notifications.setNotificationChannelAsync.mockResolvedValue(undefined);
  notifyModule = require('../src/features/budget/notify') as NotifyModule;
  return notifyModule;
}

const alert: BudgetAlert = {
  key: '2026-12:b1:warning',
  month: '2026-12',
  budgetId: 'b1',
  level: 'warning',
  title: '预算提醒',
  body: '本月总预算已使用 85%',
};

function scheduledRequests() {
  return [
    { identifier: 'a', content: { data: { kind: 'budget-alert', key: '2026-12:b1:warning', month: '2026-12' } } },
    { identifier: 'b', content: { data: { kind: 'budget-alert', key: '2026-12:b2:exceeded', month: '2026-12' } } },
    { identifier: 'c', content: { data: { kind: 'budget-alert', key: '2026-11:b1:warning', month: '2026-11' } } },
    { identifier: 'd', content: { data: { kind: 'other', key: '2026-12:b1:warning', month: '2026-12' } } },
    { identifier: 'e', content: { data: undefined } },
  ];
}

describe('通知层 notify', () => {
  describe('ensureNotificationPermission', () => {
    it('已授权时返回 true 且不请求权限', async () => {
      const mod = loadNotify();
      Notifications.getPermissionsAsync.mockResolvedValue({ granted: true, status: 'granted' });
      await expect(mod.ensureNotificationPermission()).resolves.toBe(true);
      expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
    });

    it('未决定时请求权限并返回请求结果', async () => {
      const mod = loadNotify();
      Notifications.getPermissionsAsync.mockResolvedValue({ granted: false, status: 'undetermined' });
      Notifications.requestPermissionsAsync.mockResolvedValue({ granted: true, status: 'granted' });
      await expect(mod.ensureNotificationPermission()).resolves.toBe(true);
      expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    });

    it('已拒绝且请求仍被拒绝时返回 false', async () => {
      const mod = loadNotify();
      Notifications.getPermissionsAsync.mockResolvedValue({ granted: false, status: 'denied' });
      Notifications.requestPermissionsAsync.mockResolvedValue({ granted: false, status: 'denied' });
      await expect(mod.ensureNotificationPermission()).resolves.toBe(false);
      expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    });
  });

  describe('getNotificationPermissionStatus', () => {
    it('已授权返回 granted', async () => {
      const mod = loadNotify();
      Notifications.getPermissionsAsync.mockResolvedValue({ granted: true, status: 'granted' });
      await expect(mod.getNotificationPermissionStatus()).resolves.toBe('granted');
    });

    it('未决定返回 undetermined', async () => {
      const mod = loadNotify();
      Notifications.getPermissionsAsync.mockResolvedValue({ granted: false, status: 'undetermined' });
      await expect(mod.getNotificationPermissionStatus()).resolves.toBe('undetermined');
    });

    it('已拒绝返回 denied', async () => {
      const mod = loadNotify();
      Notifications.getPermissionsAsync.mockResolvedValue({ granted: false, status: 'denied' });
      await expect(mod.getNotificationPermissionStatus()).resolves.toBe('denied');
    });

    it('读取权限失败时返回 unavailable', async () => {
      const mod = loadNotify();
      Notifications.getPermissionsAsync.mockRejectedValue(new Error('权限读取失败'));
      await expect(mod.getNotificationPermissionStatus()).resolves.toBe('unavailable');
    });
  });

  describe('sendBudgetAlertNotification', () => {
    it('授权后按提醒时间调度通知，标识与数据完整', async () => {
      const mod = loadNotify();
      const now = new Date(2026, 11, 25, 10, 0, 0);
      const expected = nextReminderDate(now, { hour: 20, minute: 0 });
      await expect(mod.sendBudgetAlertNotification(alert, '20:00', now)).resolves.toBe(true);
      expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
      expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith({
        identifier: 'budget-alert:2026-12:b1:warning',
        content: {
          title: '预算提醒',
          body: '本月总预算已使用 85%',
          data: { kind: 'budget-alert', key: '2026-12:b1:warning', month: '2026-12', budgetId: 'b1', level: 'warning' },
        },
        trigger: { type: 'date', date: expected, channelId: 'budget-alerts' },
      });
    });

    it('未授权时返回 false 且不调度通知', async () => {
      const mod = loadNotify();
      Notifications.getPermissionsAsync.mockResolvedValue({ granted: false, status: 'denied' });
      await expect(mod.sendBudgetAlertNotification(alert, '20:00', new Date(2026, 11, 25, 10, 0, 0))).resolves.toBe(false);
      expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
    });

    it('调度失败时返回 false', async () => {
      const mod = loadNotify();
      Notifications.scheduleNotificationAsync.mockRejectedValue(new Error('调度失败'));
      await expect(mod.sendBudgetAlertNotification(alert, '20:00', new Date(2026, 11, 25, 10, 0, 0))).resolves.toBe(false);
    });

    it('提醒时间非法时以当前时间作为触发时间', async () => {
      const mod = loadNotify();
      const now = new Date(2026, 11, 25, 10, 0, 0);
      await expect(mod.sendBudgetAlertNotification(alert, '不合法', now)).resolves.toBe(true);
      expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          trigger: { type: 'date', date: now, channelId: 'budget-alerts' },
        }),
      );
    });
  });

  it('通知处理器与 Android 通知渠道只配置一次', async () => {
    const mod = loadNotify();
    const { Platform } = require('react-native') as typeof import('react-native');
    const platform = Platform as unknown as { OS: string };
    const originalOS = platform.OS;
    platform.OS = 'android';
    try {
      await mod.ensureNotificationPermission();
      await mod.getNotificationPermissionStatus();
      expect(Notifications.setNotificationHandler).toHaveBeenCalledTimes(1);
      expect(Notifications.setNotificationChannelAsync).toHaveBeenCalledTimes(1);
      expect(Notifications.setNotificationChannelAsync).toHaveBeenCalledWith(
        'budget-alerts',
        expect.objectContaining({ name: '预算提醒' }),
      );
    } finally {
      platform.OS = originalOS;
    }
  });

  describe('cancelBudgetAlertNotifications', () => {
    it('只取消预算提醒类通知，忽略其他数据和空数据', async () => {
      const mod = loadNotify();
      Notifications.getAllScheduledNotificationsAsync.mockResolvedValue(scheduledRequests());
      await mod.cancelBudgetAlertNotifications();
      expect(Notifications.cancelScheduledNotificationAsync.mock.calls.map((c) => c[0])).toEqual(['a', 'b', 'c']);
    });

    it('按月份过滤，并跳过 exceptKeys 中的通知', async () => {
      const mod = loadNotify();
      Notifications.getAllScheduledNotificationsAsync.mockResolvedValue(scheduledRequests());
      await mod.cancelBudgetAlertNotifications({ month: '2026-12' });
      expect(Notifications.cancelScheduledNotificationAsync.mock.calls.map((c) => c[0])).toEqual(['a', 'b']);

      Notifications.cancelScheduledNotificationAsync.mockClear();
      await mod.cancelBudgetAlertNotifications({
        month: '2026-12',
        exceptKeys: ['2026-12:b1:warning'],
      });
      expect(Notifications.cancelScheduledNotificationAsync.mock.calls.map((c) => c[0])).toEqual(['b']);
    });

    it('读取或取消失败时吞掉异常', async () => {
      const mod = loadNotify();
      Notifications.getAllScheduledNotificationsAsync.mockRejectedValue(new Error('读取失败'));
      await expect(mod.cancelBudgetAlertNotifications()).resolves.toBeUndefined();

      Notifications.getAllScheduledNotificationsAsync.mockResolvedValue(scheduledRequests());
      Notifications.cancelScheduledNotificationAsync.mockRejectedValue(new Error('取消失败'));
      await expect(mod.cancelBudgetAlertNotifications()).resolves.toBeUndefined();
    });
  });

  it('通知模块加载失败时权限状态返回 unavailable', async () => {
    jest.resetModules();
    jest.doMock('expo-notifications', () => {
      throw new Error('模块不可用');
    });
    const mod = require('../src/features/budget/notify') as NotifyModule;
    await expect(mod.getNotificationPermissionStatus()).resolves.toBe('unavailable');
    await expect(mod.ensureNotificationPermission()).resolves.toBe(false);
    await expect(mod.sendBudgetAlertNotification(alert, '20:00')).resolves.toBe(false);
    await expect(mod.cancelBudgetAlertNotifications()).resolves.toBeUndefined();
  });
});
