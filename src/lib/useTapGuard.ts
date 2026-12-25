import { useMemo } from 'react';
import { createTapGuard, type TapGuard } from './tapGuard';

/** 页面内的连续点击保护（防重复跳转/重复提交）。返回函数：本次点击是否放行。 */
export function useTapGuard(): TapGuard {
  return useMemo(() => createTapGuard(), []);
}
