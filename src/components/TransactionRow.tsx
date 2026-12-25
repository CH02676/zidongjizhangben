import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { TransactionListItem } from '@/db/types';
import { AmountText } from '@/components/AmountText';
import { CategoryIcon } from '@/components/CategoryIcon';
import { colors, spacing } from '@/theme/tokens';

export function TransactionRow({ item, onPress }: { item: TransactionListItem; onPress?: () => void }) {
  const isTransfer = item.type === 'transfer';
  const icon = item.categoryIcon ?? (isTransfer ? '🔄' : '📦');
  const color = item.categoryColor ?? colors.transfer;
  const title = item.categoryName ?? (isTransfer ? `转账到${item.toAccountName ?? '账户'}` : '未分类');
  const subtitle = [item.accountName, item.note].filter(Boolean).join(' · ');
  const signedCents = item.type === 'expense' ? -item.amount : item.amount;
  const amountColor = item.type === 'expense' ? colors.expense : item.type === 'income' ? colors.income : colors.transfer;

  return (
    <Pressable accessibilityRole="button" android_ripple={{ color: colors.border }} style={styles.row} onPress={onPress}>
      <CategoryIcon icon={icon} color={color} />
      <View style={styles.mid}>
        <Text style={styles.title} numberOfLines={1}>{title}</Text>
        <Text style={styles.subtitle} numberOfLines={1}>{subtitle}</Text>
      </View>
      <AmountText cents={signedCents} signed={!isTransfer} color={amountColor} style={styles.amount} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.md, paddingHorizontal: spacing.lg, backgroundColor: colors.card, gap: spacing.md },
  mid: { flex: 1, gap: 2 },
  title: { fontSize: 15, color: colors.text, fontWeight: '500' },
  subtitle: { fontSize: 12, color: colors.textSecondary },
  amount: { fontSize: 16, fontWeight: '600' },
});
