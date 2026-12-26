import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useDb } from '@/db/DbProvider';
import { countPendingEntries } from '@/db/repositories/pendingEntries';
import type { AppDb } from '@/db/types';
import {
  openAccessibilitySettings, openAutoStartSettings, openBatteryOptimizationSettings,
  openNotificationListenerSettings, openWechatApp, readAccessibilityConnected, readAccessibilityEnabled,
  readAutoEntryStatus, readIgnoringBatteryOptimizations, readKeepAliveRunning, type AutoEntryStatus,
} from '@/lib/auto-entry';
import { getSetting } from '@/db/repositories/settings';
import { WECHAT_NOTICE_GUIDE_PATH, WECHAT_NOTICE_HIDDEN_SETTING } from '@/features/auto-entry/wechat-notice';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

export interface AutoEntryGuideView {
  pendingCount: number;
  wechatNoticeHidden: boolean;
}

/** 权限引导页视图读取。revision 必须被函数体真实读取，供 React Compiler 推导缓存依赖。 */
export function loadAutoEntryGuideView(db: AppDb, revision: number): AutoEntryGuideView {
  if (revision < 0) return { pendingCount: 0, wechatNoticeHidden: false };
  return {
    pendingCount: countPendingEntries(db),
    wechatNoticeHidden: getSetting(db, WECHAT_NOTICE_HIDDEN_SETTING) === '1',
  };
}

function statusColor(ok: boolean): string {
  return ok ? colors.income : colors.warning;
}

export default function AutoEntryGuideScreen() {
  const db = useDb();
  const router = useRouter();
  const revision = useLedgerStore((s) => s.revision);
  const [status, setStatus] = useState<AutoEntryStatus>(() => readAutoEntryStatus());
  const [accessibilityEnabled, setAccessibilityEnabled] = useState(() => readAccessibilityEnabled());
  const [accessibilityConnected, setAccessibilityConnected] = useState(() => readAccessibilityConnected());
  const [keepAliveRunning, setKeepAliveRunning] = useState(() => readKeepAliveRunning());
  const [batteryIgnored, setBatteryIgnored] = useState(() => readIgnoringBatteryOptimizations());

  const refreshStatus = useCallback(() => {
    setStatus(readAutoEntryStatus());
    setAccessibilityEnabled(readAccessibilityEnabled());
    setAccessibilityConnected(readAccessibilityConnected());
    setKeepAliveRunning(readKeepAliveRunning());
    setBatteryIgnored(readIgnoringBatteryOptimizations());
  }, []);

  useFocusEffect(useCallback(() => {
    refreshStatus();
  }, [refreshStatus]));

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') refreshStatus();
    });
    return () => subscription.remove();
  }, [refreshStatus]);

  const view = useMemo(() => loadAutoEntryGuideView(db, revision), [db, revision]);

  const openNotification = () => {
    const opened = openNotificationListenerSettings();
    if (!opened) Promise.resolve(Linking.openSettings()).catch(() => {});
  };

  const openAccessibility = () => {
    const opened = openAccessibilitySettings();
    if (!opened) Promise.resolve(Linking.openSettings()).catch(() => {});
  };

  const openWechat = () => {
    const opened = openWechatApp();
    if (!opened) Promise.resolve(Linking.openURL('weixin://')).catch(() => {});
  };

  const openBattery = () => {
    const opened = openBatteryOptimizationSettings();
    if (!opened) Promise.resolve(Linking.openSettings()).catch(() => {});
  };

  const openAutoStart = () => {
    const opened = openAutoStartSettings();
    if (!opened) Promise.resolve(Linking.openSettings()).catch(() => {});
  };

  const accessibilityOk = accessibilityEnabled && accessibilityConnected;
  const keepAliveOk = keepAliveRunning && batteryIgnored;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <View style={styles.titleRow}>
          <Text style={styles.stepNo}>1</Text>
          <Text style={styles.cardTitle}>通知使用权</Text>
          <Text style={[styles.badge, { color: statusColor(status.enabled) }]}>{status.enabled ? '已开启' : '未开启'}</Text>
        </View>
        <Text style={styles.desc}>记账本通过系统通知使用权识别微信、支付宝、银行 App 与常用消费类 App 的付款通知。</Text>
        <Text style={styles.privacy}>隐私承诺：只在本机内存解析，不保存通知原文，不联网。</Text>
        {status.connected === false ? (
          <>
            <Text style={styles.privacy}>检测到通知监听未连接：应用回到前台时会自动尝试重新连接；若仍显示未连接，请到系统设置里关闭再重新开启「通知使用权」。</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="引导去重新开关通知使用权" style={styles.primaryBtn} onPress={openNotification}>
              <Text style={styles.primaryText}>去系统设置重新开关通知使用权</Text>
            </Pressable>
          </>
        ) : null}
        {!status.enabled ? (
          <Pressable accessibilityRole="button" accessibilityLabel="引导去开启通知" style={styles.primaryBtn} onPress={openNotification}>
            <Text style={styles.primaryText}>去开启通知使用权</Text>
          </Pressable>
        ) : null}
      </View>

      <View style={styles.card}>
        <View style={styles.titleRow}>
          <Text style={styles.stepNo}>2</Text>
          <Text style={styles.cardTitle}>微信通知显示详情</Text>
          <Text style={[styles.badge, { color: statusColor(!view.wechatNoticeHidden) }]}>
            {view.wechatNoticeHidden ? '检测到已关闭' : '请保持开启'}
          </Text>
        </View>
        <Text style={styles.desc}>
          {`微信关闭「通知显示消息详情」时，付款通知只显示“1个联系人发来1条消息”，无法从通知识别金额。保持开启最稳妥；关闭时打开支付成功页、交易详情或退款详情页也会截屏并由本机 ML Kit 中文 OCR 离线识别补记。开启路径：${WECHAT_NOTICE_GUIDE_PATH}。`}
        </Text>
        <Text style={styles.privacy}>隐私承诺：界面文字只在内存解析；截屏仅在本机由 ML Kit 中文 OCR 离线识别并立即回收，不保存截图与原文、不写日志、不联网。</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="引导打开微信" style={styles.secondaryBtn} onPress={openWechat}>
          <Text style={styles.secondaryText}>打开微信</Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        <View style={styles.titleRow}>
          <Text style={styles.stepNo}>3</Text>
          <Text style={styles.cardTitle}>无障碍服务</Text>
          <Text style={[styles.badge, { color: statusColor(accessibilityOk) }]}>{accessibilityOk ? '已开启' : '未开启'}</Text>
        </View>
        <Text style={styles.desc}>当通知内容被隐藏或没有弹出通知时，读取微信/支付宝支付与退款页面文本兜底；仅加载微信、支付宝。</Text>
        <Text style={styles.privacy}>隐私承诺：只在本机内存解析，不写日志、不保存页面原文；微信截屏识别由本机 ML Kit 中文 OCR 离线完成（截屏立即回收）。</Text>
        {!accessibilityOk ? (
          <Pressable accessibilityRole="button" accessibilityLabel="引导去开启无障碍" style={styles.primaryBtn} onPress={openAccessibility}>
            <Text style={styles.primaryText}>去开启无障碍服务</Text>
          </Pressable>
        ) : null}
      </View>

      <View style={styles.card}>
        <View style={styles.titleRow}>
          <Text style={styles.stepNo}>4</Text>
          <Text style={styles.cardTitle}>后台保活</Text>
          <Text style={[styles.badge, { color: statusColor(keepAliveOk) }]}>{keepAliveOk ? '已开启' : '待设置'}</Text>
        </View>
        <Text style={styles.desc}>允许后台运行并关闭电池优化、允许自启动，降低监听服务被系统回收的概率。小米/红米（MIUI）上滑清理后台会关闭无障碍服务：请在最近任务里长按或下拉记账本卡片选择「锁定」，并把省电策略设为「无限制」。</Text>
        <View style={styles.row}>
          <Text style={styles.label}>前台服务</Text>
          <Text style={[styles.value, { color: statusColor(keepAliveRunning) }]}>{keepAliveRunning ? '运行中' : '未运行'}</Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.label}>电池优化</Text>
          <Text style={[styles.value, { color: statusColor(batteryIgnored) }]}>{batteryIgnored ? '已忽略' : '未忽略'}</Text>
        </View>
        {!batteryIgnored ? (
          <Pressable accessibilityRole="button" accessibilityLabel="引导去设置电池优化" style={styles.primaryBtn} onPress={openBattery}>
            <Text style={styles.primaryText}>允许后台运行</Text>
          </Pressable>
        ) : null}
        <Pressable accessibilityRole="button" accessibilityLabel="引导去设置自启动" style={styles.secondaryBtn} onPress={openAutoStart}>
          <Text style={styles.secondaryText}>设置自启动</Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        <View style={styles.titleRow}>
          <Text style={styles.stepNo}>5</Text>
          <Text style={styles.cardTitle}>测试验证</Text>
          <Text style={[styles.badge, { color: statusColor(view.pendingCount > 0) }]}>{`待确认 ${view.pendingCount} 条`}</Text>
        </View>
        <Text style={styles.desc}>用微信支付 1 分钱，回到本页查看待确认数量变化；也可以返回首页进入待确认列表核对。</Text>
      </View>

      <Pressable accessibilityRole="button" accessibilityLabel="完成引导" style={styles.secondaryBtn} onPress={() => router.back()}>
        <Text style={styles.secondaryText}>完成</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xl },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  stepNo: { width: 22, height: 22, borderRadius: 11, backgroundColor: colors.primarySoft, color: colors.primary, fontSize: 12, fontWeight: '700', textAlign: 'center', lineHeight: 22 },
  cardTitle: { flex: 1, fontSize: 16, fontWeight: '600', color: colors.text },
  badge: { fontSize: 13, fontWeight: '600' },
  desc: { fontSize: 13, color: colors.textSecondary, lineHeight: 19 },
  privacy: { fontSize: 12, color: colors.textSecondary },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  label: { fontSize: 14, color: colors.text },
  value: { fontSize: 13, fontWeight: '600' },
  primaryBtn: { paddingVertical: spacing.md, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: 'center' },
  primaryText: { fontSize: 14, fontWeight: '600', color: '#FFFFFF' },
  secondaryBtn: { paddingVertical: spacing.md, borderRadius: radius.full, backgroundColor: colors.card, alignItems: 'center' },
  secondaryText: { fontSize: 14, fontWeight: '600', color: colors.text },
});
