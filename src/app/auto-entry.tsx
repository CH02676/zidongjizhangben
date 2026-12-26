import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Linking, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useDb } from '@/db/DbProvider';
import { countPendingEntries } from '@/db/repositories/pendingEntries';
import { getSetting, setSetting } from '@/db/repositories/settings';
import type { AppDb } from '@/db/types';
import {
  openAccessibilitySettings, openAutoStartSettings, openBatteryOptimizationSettings,
  openNotificationListenerSettings, openWechatApp, readAccessibilityEnabled, readAccessibilityConnected,
  readAutoEntryStatus, readIgnoringBatteryOptimizations, readKeepAliveRunning, requestNotificationRebind, type AutoEntryStatus,
} from '@/lib/auto-entry';
import { WECHAT_NOTICE_GUIDE_PATH, WECHAT_NOTICE_HIDDEN_SETTING } from '@/features/auto-entry/wechat-notice';
import { errorMessage } from '@/lib/errors';
import { useTapGuard } from '@/lib/useTapGuard';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

export interface AutoEntryView {
  enabled: boolean;
  accessibilityChannel: boolean;
  wechatNoticeHidden: boolean;
  pendingCount: number;
}

/** 自动记账视图读取。revision 必须被函数体真实读取，供 React Compiler 推导缓存依赖。 */
export function loadAutoEntryView(db: AppDb, revision: number): AutoEntryView {
  if (revision < 0) return { enabled: true, accessibilityChannel: true, wechatNoticeHidden: false, pendingCount: 0 };
  return {
    enabled: getSetting(db, 'auto_entry_channel_notification') !== '0',
    accessibilityChannel: getSetting(db, 'auto_entry_channel_accessibility') !== '0',
    wechatNoticeHidden: getSetting(db, WECHAT_NOTICE_HIDDEN_SETTING) === '1',
    pendingCount: countPendingEntries(db),
  };
}

export default function AutoEntryScreen() {
  const db = useDb();
  const router = useRouter();
  const allowTap = useTapGuard();
  const revision = useLedgerStore((s) => s.revision);
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const [status, setStatus] = useState<AutoEntryStatus>(() => readAutoEntryStatus());
  const [accessibilityEnabled, setAccessibilityEnabled] = useState(() => readAccessibilityEnabled());
  const [accessibilityConnected, setAccessibilityConnected] = useState(() => readAccessibilityConnected());
  const [keepAliveRunning, setKeepAliveRunning] = useState(() => readKeepAliveRunning());
  const [batteryIgnored, setBatteryIgnored] = useState(() => readIgnoringBatteryOptimizations());
  const [settingError, setSettingError] = useState('');
  const [reconnectMessage, setReconnectMessage] = useState('');
  const reconnectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refreshStatus = useCallback(() => {
    setStatus(readAutoEntryStatus());
    setAccessibilityEnabled(readAccessibilityEnabled());
    setAccessibilityConnected(readAccessibilityConnected());
    setKeepAliveRunning(readKeepAliveRunning());
    setBatteryIgnored(readIgnoringBatteryOptimizations());
  }, []);

  useEffect(() => () => {
    if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
  }, []);

  const requestRebindAndRefresh = useCallback(() => {
    if (typeof requestNotificationRebind !== 'function') return false;
    const ok = requestNotificationRebind();
    if (!ok) return false;
    if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
    reconnectTimer.current = setTimeout(() => {
      reconnectTimer.current = null;
      refreshStatus();
    }, 1200);
    return true;
  }, [refreshStatus]);

  const onReconnectListener = () => {
    const ok = requestRebindAndRefresh();
    setReconnectMessage(ok ? '正在重新连接通知监听…' : '当前环境不支持自动重连，请在系统设置中关闭再开启通知使用权');
  };

  useFocusEffect(useCallback(() => {
    bumpRevision();
    refreshStatus();
    const current = readAutoEntryStatus();
    if (current.loaded && current.enabled && current.connected === false) {
      setReconnectMessage('通知监听未连接，正在尝试重新连接…');
      requestRebindAndRefresh();
    }
  }, [bumpRevision, refreshStatus, requestRebindAndRefresh]));

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') refreshStatus();
    });
    return () => subscription.remove();
  }, [refreshStatus]);

  const view = useMemo(() => loadAutoEntryView(db, revision), [db, revision]);

  const go = (href: Parameters<typeof router.navigate>[0], key: string) => {
    if (allowTap(key)) router.navigate(href);
  };

  const setChannel = (key: string, next: boolean) => {
    const value = next ? '1' : '0';
    try {
      setSetting(db, key, value);
      setSettingError('');
      bumpRevision();
    } catch (e) {
      setSettingError(errorMessage(e, '保存失败，请重试'));
    }
  };

  const onOpenSettings = () => {
    const opened = openNotificationListenerSettings();
    if (!opened) {
      Promise.resolve(Linking.openSettings()).catch(() => {});
    }
  };

  const onOpenAccessibility = () => {
    const opened = openAccessibilitySettings();
    if (!opened) {
      Promise.resolve(Linking.openSettings()).catch(() => {});
    }
  };

  const onOpenWechat = () => {
    const opened = openWechatApp();
    if (!opened) {
      Promise.resolve(Linking.openURL('weixin://')).catch(() => {});
    }
  };

  const onOpenBattery = () => {
    const opened = openBatteryOptimizationSettings();
    if (!opened) {
      Promise.resolve(Linking.openSettings()).catch(() => {});
    }
  };

  const onOpenAutoStart = () => {
    const opened = openAutoStartSettings();
    if (!opened) {
      Promise.resolve(Linking.openSettings()).catch(() => {});
    }
  };

  const listenerDisconnected = status.supported && status.enabled && status.connected === false;
  const statusText = !status.supported
    ? '当前环境不支持通知监听'
    : !status.enabled
      ? '未开启'
      : listenerDisconnected
        ? '已开启 · 未连接'
        : '已开启';
  const accessibilityOk = accessibilityEnabled && accessibilityConnected;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>通知监听</Text>
        <View style={styles.row}>
          <Text style={styles.label}>通知使用权</Text>
          <Text style={[styles.value, status.enabled ? styles.valueOk : styles.valueOff]}>{statusText}</Text>
        </View>
        {status.supported && !status.enabled ? (
          <Pressable accessibilityRole="button" accessibilityLabel="去开启" style={styles.primaryBtn} onPress={onOpenSettings}>
            <Text style={styles.primaryText}>去开启通知使用权</Text>
          </Pressable>
        ) : null}
        {listenerDisconnected ? (
          <>
            <Pressable accessibilityRole="button" accessibilityLabel="重新连接通知监听" style={styles.primaryBtn} onPress={onReconnectListener}>
              <Text style={styles.primaryText}>重新连接通知监听</Text>
            </Pressable>
            {reconnectMessage ? <Text style={styles.hint}>{reconnectMessage}</Text> : null}
            <Text style={styles.hint}>部分小米/红米机型在后台清理或覆盖安装后需要重新开关通知使用权：请到系统设置里把记账本的通知使用权关闭再打开。</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="去系统设置重新开关通知使用权" style={styles.secondaryBtn} onPress={onOpenSettings}>
              <Text style={styles.secondaryText}>去系统设置重新开关通知使用权</Text>
            </Pressable>
          </>
        ) : null}
        <View style={styles.row}>
          <Text style={styles.label}>通知监听捕获</Text>
          <Switch accessibilityLabel="通知监听捕获开关" value={view.enabled} onValueChange={(v) => setChannel('auto_entry_channel_notification', v)} />
        </View>
        {settingError ? <Text style={styles.error}>{settingError}</Text> : null}
        <Text style={styles.hint}>开启后自动识别微信支付、支付宝、银行 App 与常用消费类 App 的付款通知；解析与去重只在本机完成，不保存通知原文。</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>微信通知显示详情</Text>
        <View style={styles.row}>
          <Text style={styles.label}>消息详情</Text>
          <Text style={[styles.value, view.wechatNoticeHidden ? styles.valueOff : styles.value]}>
            {view.wechatNoticeHidden ? '检测到已关闭' : '请保持开启'}
          </Text>
        </View>
        <Text style={styles.hint}>
          {`微信关闭「通知显示消息详情」时，付款通知只显示“1个联系人发来1条消息”，无法从通知识别金额。保持开启最稳妥；关闭时打开微信支付成功页、交易详情或退款详情页，会截屏并由 ML Kit 中文 OCR 在本机离线识别补记（截屏只在内存处理并立即回收，不保存截图与原文、不写日志、不联网）。开启路径：${WECHAT_NOTICE_GUIDE_PATH}。`}
        </Text>
        <Pressable accessibilityRole="button" accessibilityLabel="打开微信设置" style={styles.primaryBtn} onPress={onOpenWechat}>
          <Text style={styles.primaryText}>打开微信</Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>无障碍读取</Text>
        <View style={styles.row}>
          <Text style={styles.label}>无障碍服务</Text>
          <Text style={[styles.value, accessibilityOk ? styles.valueOk : styles.valueOff]}>
            {accessibilityOk ? '无障碍已开启' : accessibilityEnabled ? '无障碍已断开' : '无障碍未开启'}
          </Text>
        </View>
        {!accessibilityOk ? (
          <Pressable accessibilityRole="button" accessibilityLabel="去开启无障碍" style={styles.primaryBtn} onPress={onOpenAccessibility}>
            <Text style={styles.primaryText}>去开启无障碍服务</Text>
          </Pressable>
        ) : null}
        <View style={styles.row}>
          <Text style={styles.label}>无障碍读取</Text>
          <Switch accessibilityLabel="无障碍读取开关" value={view.accessibilityChannel} onValueChange={(v) => setChannel('auto_entry_channel_accessibility', v)} />
        </View>
        <Text style={styles.hint}>通知内容被隐藏或未弹出时，读取微信/支付宝支付与退款页面文本兜底；微信不暴露界面节点时由本机 ML Kit 中文 OCR 离线识别截屏文字（截屏立即回收）。只在本机内存解析，不保存页面原文、不保存截图、不写日志。</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>后台保活</Text>
        <View style={styles.row}>
          <Text style={styles.label}>前台服务</Text>
          <Text style={[styles.value, keepAliveRunning ? styles.valueOk : styles.valueOff]}>
            {keepAliveRunning ? '保活运行中' : '保活未运行'}
          </Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.label}>电池优化</Text>
          <Text style={[styles.value, batteryIgnored ? styles.valueOk : styles.valueOff]}>
            {batteryIgnored ? '已忽略电池优化' : '未忽略电池优化'}
          </Text>
        </View>
        {!batteryIgnored ? (
          <Pressable accessibilityRole="button" accessibilityLabel="去设置电池优化" style={styles.primaryBtn} onPress={onOpenBattery}>
            <Text style={styles.primaryText}>允许后台运行</Text>
          </Pressable>
        ) : null}
        <Pressable accessibilityRole="button" accessibilityLabel="去设置自启动" style={styles.secondaryBtn} onPress={onOpenAutoStart}>
          <Text style={styles.secondaryText}>设置自启动</Text>
        </Pressable>
        <Text style={styles.hint}>开启保活可降低监听服务被系统回收的概率；部分机型需在自启动管理里允许本应用。小米/红米（MIUI）上滑清理后台会关闭无障碍服务，请在最近任务里长按或下拉记账本卡片选择「锁定」，并把省电策略设为「无限制」。</Text>
      </View>

      <View style={styles.card}>
        <Pressable accessibilityRole="button" accessibilityLabel="权限引导" android_ripple={{ color: colors.border }} style={styles.linkRow} onPress={() => go('/auto-entry-guide', '/auto-entry-guide')}>
          <Text style={styles.label}>权限引导</Text>
          <Text style={styles.chevron}>›</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="待确认" android_ripple={{ color: colors.border }} style={styles.linkRow} onPress={() => go('/pending', '/pending')}>
          <Text style={styles.label}>{`待确认${view.pendingCount > 0 ? `（${view.pendingCount}）` : ''}`}</Text>
          <Text style={styles.chevron}>›</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="规则管理" android_ripple={{ color: colors.border }} style={styles.linkRow} onPress={() => go('/auto-rules', '/auto-rules')}>
          <Text style={styles.label}>规则管理</Text>
          <Text style={styles.chevron}>›</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, gap: spacing.md },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md },
  cardTitle: { fontSize: 16, fontWeight: '600', color: colors.text },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  linkRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: spacing.xs },
  label: { fontSize: 15, color: colors.text },
  value: { fontSize: 14, fontWeight: '600' },
  valueOk: { color: colors.income },
  valueOff: { color: colors.warning },
  primaryBtn: { paddingVertical: spacing.md, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: 'center' },
  primaryText: { fontSize: 14, fontWeight: '600', color: '#FFFFFF' },
  secondaryBtn: { paddingVertical: spacing.md, borderRadius: radius.full, backgroundColor: colors.bg, alignItems: 'center' },
  secondaryText: { fontSize: 14, fontWeight: '600', color: colors.text },
  hint: { fontSize: 12, color: colors.textSecondary },
  error: { fontSize: 12, color: colors.danger },
  chevron: { fontSize: 20, color: colors.textSecondary },
});
