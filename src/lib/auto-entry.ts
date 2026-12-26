import type { NativeAutoEntryEvent } from '../../modules/auto-entry';

export type { NativeAutoEntryEvent };

export type AutoEntryStatus = {
  loaded: boolean;
  supported: boolean;
  enabled: boolean;
  error?: string;
};

interface AutoEntryNativeModule {
  getAutoEntryStatus?: () => { supported: boolean; enabled: boolean };
  drainAutoEntryNativeEvents?: () => NativeAutoEntryEvent[];
  openNotificationListenerSettings?: () => boolean;
  isAccessibilityEnabled?: () => boolean;
  openAccessibilitySettings?: () => boolean;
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
    return { loaded: true, supported: status.supported, enabled: status.enabled };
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
