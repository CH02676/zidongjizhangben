import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTapGuard } from '@/lib/useTapGuard';
import { colors, radius, spacing } from '@/theme/tokens';

const ITEMS = [
  { icon: '🏦', label: '账户管理', href: '/accounts' },
  { icon: '📅', label: '日结余', href: '/daily-summary' },
  { icon: '🔁', label: '周期账单', href: '/recurring' },
  { icon: '📥', label: 'CSV 导入', href: '/csv-import' },
  { icon: '📤', label: '导出与备份', href: '/export' },
  { icon: '🏷️', label: '分类管理', href: '/categories' },
  { icon: '🤖', label: '自动记账', href: '/auto-entry' },
  { icon: '🧠', label: '规则管理', href: '/auto-rules' },
  { icon: '🔒', label: '隐私中心', href: '/privacy' },
  { icon: 'ℹ️', label: '关于', href: '/about' },
] as const;

export default function MineScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const allowTap = useTapGuard();
  const go = (href: Parameters<typeof router.navigate>[0]) => {
    const key = typeof href === 'string' ? href : JSON.stringify(href);
    if (allowTap(key)) router.navigate(href);
  };
  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.lg }]}>
      <Text style={styles.title}>我的</Text>
      <View style={styles.card}>
        {ITEMS.map((item) => (
          <Pressable key={item.href} accessibilityRole="button" android_ripple={{ color: colors.border }} style={styles.row} onPress={() => go(item.href)}>
            <Text style={styles.icon}>{item.icon}</Text>
            <Text style={styles.label}>{item.label}</Text>
            <Text style={styles.chevron}>›</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg, padding: spacing.lg },
  title: { fontSize: 24, fontWeight: '700', color: colors.text, marginBottom: spacing.lg },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, paddingHorizontal: spacing.lg },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.lg, gap: spacing.md },
  icon: { fontSize: 20 },
  label: { flex: 1, fontSize: 16, color: colors.text },
  chevron: { fontSize: 20, color: colors.textSecondary },
});
