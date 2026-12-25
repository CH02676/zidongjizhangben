import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius, spacing } from '@/theme/tokens';

const ITEMS = [
  { icon: '🏦', label: '账户管理', href: '/accounts' },
  { icon: '🏷️', label: '分类管理', href: '/categories' },
] as const;

export default function MineScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.lg }]}>
      <Text style={styles.title}>我的</Text>
      <View style={styles.card}>
        {ITEMS.map((item) => (
          <Pressable key={item.href} accessibilityRole="button" style={styles.row} onPress={() => router.push(item.href)}>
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
