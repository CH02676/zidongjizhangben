import { Vibration } from 'react-native';

const TAP_DURATION_MS = 10;

/** 轻触感反馈（保存、删除、确认等操作）；不支持或异常时静默忽略。 */
export function tapFeedback(): void {
  try {
    Vibration.vibrate(TAP_DURATION_MS);
  } catch {
    // 震动不可用时忽略，不影响主流程
  }
}
