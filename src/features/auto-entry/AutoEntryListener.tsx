import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { useDb } from '../../db/DbProvider';
import { getSetting } from '../../db/repositories/settings';
import {
  drainAutoEntryEvents, readAutoEntryStatus, requestNotificationRebind, startKeepAlive,
  subscribeAutoEntryEvents, type NativeAutoEntryEvent,
} from '../../lib/auto-entry';
import { formatYuan } from '../../lib/money';
import { useLedgerStore } from '../../stores/ledger';
import { radius, spacing } from '../../theme/tokens';
import { toAutoEntryEvent } from './events';
import { processAutoEntryEvent } from './pipeline';
import type { AutoEntryEvent, PipelineOutcome } from './types';

const TOAST_DURATION_MS = 2500;
const REBIND_RETRY_DELAY_MS = 1500;

const CHANNEL_SETTING_KEYS = {
  notification: 'auto_entry_channel_notification',
  accessibility: 'auto_entry_channel_accessibility',
} as const;

export function outcomeToastText(outcome: PipelineOutcome): string | null {
  if (outcome.kind === 'recorded') return `已自动记账 ${formatYuan(outcome.amount)}`;
  if (outcome.kind === 'pending') return `已捕获 ${formatYuan(outcome.amount)}，请确认`;
  return null;
}

/** 根布局常驻：订阅原生通知事件 → 流水线 → 捕获轻提示；不渲染任何原文。 */
export function AutoEntryListener() {
  const db = useDb();
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const [toast, setToast] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  const showToast = useCallback((text: string) => {
    if (!mountedRef.current) return;
    setToast(text);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      if (mountedRef.current) setToast(null);
    }, TOAST_DURATION_MS);
  }, []);

  const handleEvent = useCallback((native: NativeAutoEntryEvent) => {
    const channel = native.channel === 'accessibility' ? 'accessibility' : 'notification';
    const settingKey = CHANNEL_SETTING_KEYS[channel];
    let enabled = false;
    try {
      enabled = getSetting(db, settingKey) !== '0';
    } catch {
      return;
    }
    if (!enabled) return;
    let event: AutoEntryEvent | null = null;
    try {
      event = toAutoEntryEvent(native);
    } catch {
      return;
    }
    if (!event) return;
    let outcome: PipelineOutcome | null = null;
    try {
      outcome = processAutoEntryEvent(db, event);
    } catch {
      return;
    }
    if (!outcome) return;
    const text = outcomeToastText(outcome);
    if (!text) {
      setToast(null);
      return;
    }
    bumpRevision();
    showToast(text);
  }, [db, bumpRevision, showToast]);

  useEffect(() => {
    mountedRef.current = true;
    startKeepAlive();
    // MIUI 在后台清理或覆盖安装后不会自动重绑通知监听；应用回到前台时主动请求系统重新绑定。
    const tryRebind = () => {
      if (typeof readAutoEntryStatus !== 'function' || typeof requestNotificationRebind !== 'function') return;
      try {
        const status = readAutoEntryStatus();
        if (status.loaded && status.enabled && status.connected === false) requestNotificationRebind();
      } catch {
        // 重新绑定失败不影响已有事件处理
      }
    };
    tryRebind();
    const rebindTimer = setTimeout(tryRebind, REBIND_RETRY_DELAY_MS);
    const appStateSub = AppState.addEventListener('change', (next) => {
      if (next === 'active') tryRebind();
    });
    drainAutoEntryEvents().forEach(handleEvent);
    const subscription = subscribeAutoEntryEvents(handleEvent);
    return () => {
      mountedRef.current = false;
      clearTimeout(rebindTimer);
      appStateSub.remove();
      if (timerRef.current) clearTimeout(timerRef.current);
      subscription.remove();
    };
  }, [handleEvent]);

  if (!toast) return null;
  return (
    <View pointerEvents="none" style={styles.wrap}>
      <View accessibilityRole="alert" style={styles.toast}>
        <Text style={styles.text}>{toast}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', top: 64, left: spacing.lg, right: spacing.lg, alignItems: 'center', zIndex: 100, elevation: 8 },
  toast: { backgroundColor: 'rgba(26,29,33,0.92)', borderRadius: radius.full, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  text: { color: '#FFFFFF', fontSize: 13, fontWeight: '500' },
});
