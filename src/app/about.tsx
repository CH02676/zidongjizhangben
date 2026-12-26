import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import Constants from 'expo-constants';
import { getEntitlementSummary } from '@/features/entitlements';
import { useTapGuard } from '@/lib/useTapGuard';
import { colors, radius, spacing } from '@/theme/tokens';

export function getAppVersion(): string {
  return Constants.expoConfig?.version ?? '0.1.0';
}

const SDK_LIST: { name: string; purpose: string }[] = [
  { name: 'Expo / React Native', purpose: '应用框架与界面' },
  { name: 'expo-sqlite + Drizzle ORM', purpose: '本机数据库与迁移' },
  { name: 'expo-notifications', purpose: '预算提醒本地通知' },
  { name: 'expo-file-system / expo-document-picker / expo-sharing', purpose: 'CSV 导入导出与备份文件' },
  { name: 'Google ML Kit 中文文字识别', purpose: '微信截屏文字在本机离线识别（不联网、不保存截图与原文）' },
  { name: 'iconv-lite', purpose: 'CSV 账单 GBK/GB18030 编码解码（本机）' },
];

export default function AboutScreen() {
  const router = useRouter();
  const allowTap = useTapGuard();
  const go = (href: Parameters<typeof router.navigate>[0], key: string) => {
    if (allowTap(key)) router.navigate(href);
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.hero}>
        <Text style={styles.logo}>📒</Text>
        <Text style={styles.name}>记账本</Text>
        <Text style={styles.version}>版本 {getAppVersion()}</Text>
        <Text style={styles.entitlement}>{getEntitlementSummary()}</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>隐私承诺</Text>
        <Text style={styles.desc}>
          本地优先：数据只保存在本机；不申请 INTERNET、存储与短信权限；不保存通知原文、界面原文与截图；不集成统计、广告或崩溃上报 SDK。
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>第三方 SDK 与组件</Text>
        {SDK_LIST.map((item) => (
          <View key={item.name} style={styles.sdkRow}>
            <Text style={styles.sdkName}>{item.name}</Text>
            <Text style={styles.sdkPurpose}>{item.purpose}</Text>
          </View>
        ))}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>开源致谢</Text>
        <Text style={styles.desc}>
          感谢 Expo、React Native、Drizzle ORM、Zustand、iconv-lite、react-native-gifted-charts、react-native-svg、react-native-reanimated、react-native-gesture-handler、react-native-screens 等开源项目及其贡献者。
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>协议与反馈</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="打开隐私政策"
          style={styles.linkRow}
          onPress={() => go({ pathname: '/legal', params: { doc: 'privacy' } }, 'about-privacy')}
        >
          <Text style={styles.linkText}>隐私政策</Text>
          <Text style={styles.chevron}>›</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="打开用户协议"
          style={styles.linkRow}
          onPress={() => go({ pathname: '/legal', params: { doc: 'terms' } }, 'about-terms')}
        >
          <Text style={styles.linkText}>用户协议</Text>
          <Text style={styles.chevron}>›</Text>
        </Pressable>
        <Text style={styles.feedback}>联系反馈：暂未提供在线反馈渠道，请通过应用商店或项目仓库反馈（草案阶段占位）。</Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xl * 2 },
  hero: { alignItems: 'center', paddingVertical: spacing.lg, gap: spacing.xs },
  logo: { fontSize: 48 },
  name: { fontSize: 20, fontWeight: '700', color: colors.text },
  version: { fontSize: 13, color: colors.textSecondary },
  entitlement: { fontSize: 12, color: colors.primary, marginTop: spacing.xs },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.xs },
  cardTitle: { fontSize: 15, fontWeight: '600', color: colors.text, marginBottom: spacing.xs },
  desc: { fontSize: 13, lineHeight: 21, color: colors.textSecondary },
  sdkRow: { paddingVertical: spacing.sm, gap: 2 },
  sdkName: { fontSize: 14, color: colors.text },
  sdkPurpose: { fontSize: 12, color: colors.textSecondary },
  linkRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.md },
  linkText: { flex: 1, fontSize: 14, color: colors.text },
  chevron: { fontSize: 18, color: colors.textSecondary },
  feedback: { fontSize: 12, lineHeight: 18, color: colors.textSecondary, marginTop: spacing.xs },
});
