export const TAP_GUARD_INTERVAL_MS = 600;

export type TapGuard = (key?: string) => boolean;

/**
 * 连续点击防重入：同一个 key 的动作在 intervalMs 内只允许触发一次；
 * key 不同的动作互不影响（例如快速点两个不同的列表项）。时间源可注入，便于测试。
 */
export function createTapGuard(intervalMs = TAP_GUARD_INTERVAL_MS, now: () => number = Date.now): TapGuard {
  const lastByKey = new Map<string, number>();
  return (key = '') => {
    const current = now();
    const last = lastByKey.get(key);
    if (last !== undefined && current - last < intervalMs) return false;
    lastByKey.set(key, current);
    return true;
  };
}
