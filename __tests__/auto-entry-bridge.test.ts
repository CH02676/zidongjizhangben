type MockState = {
  throwOnRequire?: Error;
  status?: () => { supported: boolean; enabled: boolean };
  drain?: () => unknown;
  rebind?: () => boolean;
  open?: () => boolean;
  accessibility?: () => boolean;
  accessibilityConnected?: () => boolean;
  openAccessibility?: () => boolean;
  openWechat?: () => boolean;
  keepAlive?: () => boolean;
  keepAliveRunning?: () => boolean;
  batteryIgnored?: () => boolean;
  openBattery?: () => boolean;
  openAutoStart?: () => boolean;
  subscribe?: (listener: (event: unknown) => void) => { remove: () => void };
};

const mockState: MockState = {};

jest.mock('../modules/auto-entry', () => {
  if (mockState.throwOnRequire) throw mockState.throwOnRequire;
  return {
    getAutoEntryStatus: () => (mockState.status ?? (() => ({ supported: true, enabled: true })))(),
    drainAutoEntryNativeEvents: () => (mockState.drain ?? (() => []))(),
    requestNotificationRebind: () => (mockState.rebind ?? (() => true))(),
    openNotificationListenerSettings: () => (mockState.open ?? (() => true))(),
    isAccessibilityEnabled: () => (mockState.accessibility ?? (() => true))(),
    isAccessibilityConnected: () => (mockState.accessibilityConnected ?? (() => true))(),
    openAccessibilitySettings: () => (mockState.openAccessibility ?? (() => true))(),
    openWechat: () => (mockState.openWechat ?? (() => true))(),
    startKeepAlive: () => (mockState.keepAlive ?? (() => true))(),
    isKeepAliveRunning: () => (mockState.keepAliveRunning ?? (() => true))(),
    isIgnoringBatteryOptimizations: () => (mockState.batteryIgnored ?? (() => true))(),
    openBatteryOptimizationSettings: () => (mockState.openBattery ?? (() => true))(),
    openAutoStartSettings: () => (mockState.openAutoStart ?? (() => true))(),
    subscribeAutoEntryNativeEvents: (listener: (event: unknown) => void) =>
      (mockState.subscribe ?? (() => ({ remove: () => {} })))(listener),
  };
});

import {
  drainAutoEntryEvents, openAccessibilitySettings, openAutoStartSettings, requestNotificationRebind,
  openBatteryOptimizationSettings, openNotificationListenerSettings, openWechatApp,
  readAccessibilityConnected, readAccessibilityEnabled, readAutoEntryStatus,
  readIgnoringBatteryOptimizations, readKeepAliveRunning,
  startKeepAlive, subscribeAutoEntryEvents, type NativeAutoEntryEvent,
} from '../src/lib/auto-entry';

const event: NativeAutoEntryEvent = {
  packageName: 'com.tencent.mm', title: '微信支付', text: '已支付¥12.00', postedAt: 1798179820938, key: 'k1',
};

describe('auto-entry 原生桥', () => {
  beforeEach(() => {
    jest.resetModules();
    delete mockState.throwOnRequire;
    delete mockState.status;
    delete mockState.drain;
    delete mockState.rebind;
    delete mockState.open;
    delete mockState.accessibility;
    delete mockState.accessibilityConnected;
    delete mockState.openAccessibility;
    delete mockState.openWechat;
    delete mockState.keepAlive;
    delete mockState.keepAliveRunning;
    delete mockState.batteryIgnored;
    delete mockState.openBattery;
    delete mockState.openAutoStart;
    delete mockState.subscribe;
  });

  it('保活与电池优化桥接透传并安全降级', () => {
    expect(startKeepAlive()).toBe(true);
    expect(readKeepAliveRunning()).toBe(true);
    expect(readIgnoringBatteryOptimizations()).toBe(true);
    expect(openBatteryOptimizationSettings()).toBe(true);
    expect(openAutoStartSettings()).toBe(true);
    mockState.keepAlive = () => { throw new Error('boom'); };
    mockState.keepAliveRunning = () => { throw new Error('boom'); };
    mockState.batteryIgnored = () => { throw new Error('boom'); };
    mockState.openBattery = () => false;
    mockState.openAutoStart = () => false;
    expect(startKeepAlive()).toBe(false);
    expect(readKeepAliveRunning()).toBe(false);
    expect(readIgnoringBatteryOptimizations()).toBe(false);
    expect(openBatteryOptimizationSettings()).toBe(false);
    expect(openAutoStartSettings()).toBe(false);
  });

  it('readAccessibilityEnabled 与 openAccessibilitySettings 透传并安全降级', () => {
    expect(readAccessibilityEnabled()).toBe(true);
    expect(readAccessibilityConnected()).toBe(true);
    expect(openAccessibilitySettings()).toBe(true);
    mockState.accessibility = () => { throw new Error('disabled'); };
    mockState.accessibilityConnected = () => { throw new Error('boom'); };
    mockState.openAccessibility = () => false;
    expect(readAccessibilityEnabled()).toBe(false);
    expect(readAccessibilityConnected()).toBe(false);
    expect(openAccessibilitySettings()).toBe(false);
  });

  it('openWechatApp 透传并安全降级', () => {
    expect(openWechatApp()).toBe(true);
    mockState.openWechat = () => false;
    expect(openWechatApp()).toBe(false);
    mockState.openWechat = () => { throw new Error('boom'); };
    expect(openWechatApp()).toBe(false);
  });

  it('requestNotificationRebind 透传布尔值，异常或缺失返回 false', () => {
    expect(requestNotificationRebind()).toBe(true);
    mockState.rebind = () => false;
    expect(requestNotificationRebind()).toBe(false);
    mockState.rebind = () => { throw new Error('boom'); };
    expect(requestNotificationRebind()).toBe(false);
    mockState.throwOnRequire = new Error('missing');
    expect(requestNotificationRebind()).toBe(false);
  });

  it('drainAutoEntryEvents 返回事件数组，异常、非数组或缺失返回空数组', () => {
    mockState.drain = () => [event];
    expect(drainAutoEntryEvents()).toEqual([event]);
    mockState.drain = () => { throw new Error('boom'); };
    expect(drainAutoEntryEvents()).toEqual([]);
    mockState.drain = () => 'not-array';
    expect(drainAutoEntryEvents()).toEqual([]);
    mockState.throwOnRequire = new Error('missing');
    expect(drainAutoEntryEvents()).toEqual([]);
  });

  it('openNotificationListenerSettings 透传布尔值，异常或缺失返回 false', () => {
    expect(openNotificationListenerSettings()).toBe(true);
    mockState.open = () => false;
    expect(openNotificationListenerSettings()).toBe(false);
    mockState.open = () => { throw new Error('no activity'); };
    expect(openNotificationListenerSettings()).toBe(false);
    mockState.throwOnRequire = new Error('missing');
    expect(openNotificationListenerSettings()).toBe(false);
  });

  it('subscribeAutoEntryEvents 转发事件并支持取消订阅', () => {
    const remove = jest.fn();
    const listeners: ((event: unknown) => void)[] = [];
    mockState.subscribe = (listener) => { listeners.push(listener); return { remove }; };
    const received: NativeAutoEntryEvent[] = [];
    const subscription = subscribeAutoEntryEvents((e) => received.push(e));
    listeners[0](event);
    expect(received).toEqual([event]);
    subscription.remove();
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('原生模块缺失或订阅/取消订阅抛错时都安全降级', () => {
    mockState.throwOnRequire = new Error('missing');
    expect(() => subscribeAutoEntryEvents(() => {})).not.toThrow();
    delete mockState.throwOnRequire;
    mockState.subscribe = () => { throw new Error('subscribe failed'); };
    const broken = subscribeAutoEntryEvents(() => {});
    expect(() => broken.remove()).not.toThrow();
    mockState.subscribe = () => ({ remove: () => { throw new Error('remove failed'); } });
    const brokenRemove = subscribeAutoEntryEvents(() => {});
    expect(() => brokenRemove.remove()).not.toThrow();
  });

  it('readAutoEntryStatus 保持既有行为并读取新状态', () => {
    expect(readAutoEntryStatus()).toEqual({ loaded: true, supported: true, enabled: true });
    mockState.status = () => ({ supported: true, enabled: false });
    expect(readAutoEntryStatus()).toEqual({ loaded: true, supported: true, enabled: false });
  });
});
