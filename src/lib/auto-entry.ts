import type { NativeAutoEntryEvent } from '../../modules/auto-entry';

export type { NativeAutoEntryEvent };

export type AutoEntryStatus = {
  loaded: boolean;
  supported: boolean;
  enabled: boolean;
  connected?: boolean;
  error?: string;
};

interface AutoEntryNativeModule {
  getAutoEntryStatus?: () => { supported: boolean; enabled: boolean; connected?: boolean };
  drainAutoEntryNativeEvents?: () => NativeAutoEntryEvent[];
  openNotificationListenerSettings?: () => boolean;
  isAccessibilityEnabled?: () => boolean;
  isAccessibilityConnected?: () => boolean;
  openAccessibilitySettings?: () => boolean;
  hasSmsPermission?: () => boolean;
  startKeepAlive?: () => boolean;
  isKeepAliveRunning?: () => boolean;
  isIgnoringBatteryOptimizations?: () => boolean;
  openBatteryOptimizationSettings?: () => boolean;
  openAutoStartSettings?: () => boolean;
  subscribeAutoEntryNativeEvents?: (listener: (event: NativeAutoEntryEvent) => void) => { remove: () => void };
}

function loadNativeModule(): AutoEntryNativeModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('../../modules/auto-entry') as AutoEntryNativeModule;
  } catch {
    return null;
  }
}

export function readAutoEntryStatus(): AutoEntryStatus {
  const mod = loadNativeModule();
  if (!mod) return { loaded: false, supported: false, enabled: false };
  if (!mod.getAutoEntryStatus) return { loaded: true, supported: false, enabled: false, error: '原生模块缺少状态接口' };
  try {
    const status = mod.getAutoEntryStatus();
    const result: AutoEntryStatus = { loaded: true, supported: status.supported, enabled: status.enabled };
    if (typeof status.connected === 'boolean') result.connected = status.connected;
    return result;
  } catch (error) {
    return {
      loaded: true,
      supported: false,
      enabled: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/** 取出原生内存队列里暂存的通知事件；原生不可用时返回空数组。 */
export function drainAutoEntryEvents(): NativeAutoEntryEvent[] {
  const mod = loadNativeModule();
  if (!mod?.drainAutoEntryNativeEvents) return [];
  try {
    const events = mod.drainAutoEntryNativeEvents();
    return Array.isArray(events) ? events : [];
  } catch {
    return [];
  }
}

/** 打开系统「通知使用权」设置页；打不开返回 false，由调用方回退到应用设置页。 */
export function openNotificationListenerSettings(): boolean {
  const mod = loadNativeModule();
  if (!mod?.openNotificationListenerSettings) return false;
  try {
    return Boolean(mod.openNotificationListenerSettings());
  } catch {
    return false;
  }
}

/** 无障碍服务是否已开启；原生不可用时返回 false。 */
export function readAccessibilityEnabled(): boolean {
  const mod = loadNativeModule();
  if (!mod?.isAccessibilityEnabled) return false;
  try {
    return Boolean(mod.isAccessibilityEnabled());
  } catch {
    return false;
  }
}

/** 无障碍服务当前是否实际连接（已授权但被系统解绑时为 false）。 */
export function readAccessibilityConnected(): boolean {
  const mod = loadNativeModule();
  if (!mod?.isAccessibilityConnected) return false;
  try {
    return Boolean(mod.isAccessibilityConnected());
  } catch {
    return false;
  }
}

/** 打开系统无障碍设置页；打不开返回 false，由调用方回退到应用设置页。 */
export function openAccessibilitySettings(): boolean {
  const mod = loadNativeModule();
  if (!mod?.openAccessibilitySettings) return false;
  try {
    return Boolean(mod.openAccessibilitySettings());
  } catch {
    return false;
  }
}

/** 是否已授予读取银行短信权限；原生不可用时返回 false。 */
export function readSmsPermission(): boolean {
  const mod = loadNativeModule();
  if (!mod?.hasSmsPermission) return false;
  try {
    return Boolean(mod.hasSmsPermission());
  } catch {
    return false;
  }
}

/** 请求读取短信运行时权限（仅用于识别银行扣款/入账短信）。 */
export async function requestSmsPermission(): Promise<boolean> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { PermissionsAndroid } = require('react-native') as typeof import('react-native');
    const permission = PermissionsAndroid.PERMISSIONS.RECEIVE_SMS;
    if (await PermissionsAndroid.check(permission)) return true;
    const result = await PermissionsAndroid.request(permission, {
      title: '短信权限',
      message: '仅用于识别银行扣款与入账短信，验证码与营销短信会被忽略',
      buttonPositive: '允许',
      buttonNegative: '取消',
    });
    return result === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}

/** 启动前台常驻保活服务；原生不可用时返回 false。 */
export function startKeepAlive(): boolean {
  const mod = loadNativeModule();
  if (!mod?.startKeepAlive) return false;
  try {
    return Boolean(mod.startKeepAlive());
  } catch {
    return false;
  }
}

export function readKeepAliveRunning(): boolean {
  const mod = loadNativeModule();
  if (!mod?.isKeepAliveRunning) return false;
  try {
    return Boolean(mod.isKeepAliveRunning());
  } catch {
    return false;
  }
}

export function readIgnoringBatteryOptimizations(): boolean {
  const mod = loadNativeModule();
  if (!mod?.isIgnoringBatteryOptimizations) return false;
  try {
    return Boolean(mod.isIgnoringBatteryOptimizations());
  } catch {
    return false;
  }
}

export function openBatteryOptimizationSettings(): boolean {
  const mod = loadNativeModule();
  if (!mod?.openBatteryOptimizationSettings) return false;
  try {
    return Boolean(mod.openBatteryOptimizationSettings());
  } catch {
    return false;
  }
}

export function openAutoStartSettings(): boolean {
  const mod = loadNativeModule();
  if (!mod?.openAutoStartSettings) return false;
  try {
    return Boolean(mod.openAutoStartSettings());
  } catch {
    return false;
  }
}

export function subscribeAutoEntryEvents(listener: (event: NativeAutoEntryEvent) => void): { remove: () => void } {
  const mod = loadNativeModule();
  if (!mod?.subscribeAutoEntryNativeEvents) return { remove: () => {} };
  try {
    const subscription = mod.subscribeAutoEntryNativeEvents(listener);
    return {
      remove: () => {
        try {
          subscription.remove();
        } catch {
          // 取消订阅失败可忽略
        }
      },
    };
  } catch {
    return { remove: () => {} };
  }
}
