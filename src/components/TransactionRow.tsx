import { useMemo, useRef } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import type { TransactionListItem } from '@/db/types';
import { AmountText } from '@/components/AmountText';
import { CategoryIcon } from '@/components/CategoryIcon';
import { colors, spacing } from '@/theme/tokens';

const DELETE_WIDTH = 76;

export function TransactionRow({ item, onPress, onDelete }: { item: TransactionListItem; onPress?: () => void; onDelete?: () => void }) {
  const isTransfer = item.type === 'transfer';
  const icon = item.categoryIcon ?? (isTransfer ? '🔄' : '📦');
  const color = item.categoryColor ?? colors.transfer;
  const title = item.categoryName ?? (isTransfer ? `转账到${item.toAccountName ?? '账户'}` : '未分类');
  const subtitle = [item.accountName, item.note].filter(Boolean).join(' · ');
  const signedCents = item.type === 'expense' ? -item.amount : item.amount;
  const amountColor = item.type === 'expense' ? colors.expense : item.type === 'income' ? colors.income : colors.transfer;

  const translateX = useRef(new Animated.Value(0)).current;
  const openRef = useRef(false);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_event, gesture) =>
          Math.abs(gesture.dx) > 10 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
        onPanResponderMove: (_event, gesture) => {
          const base = openRef.current ? -DELETE_WIDTH : 0;
          translateX.setValue(Math.max(-DELETE_WIDTH, Math.min(0, base + gesture.dx)));
        },
        onPanResponderRelease: (_event, gesture) => {
          const base = openRef.current ? -DELETE_WIDTH : 0;
          const shouldOpen = base + gesture.dx < -DELETE_WIDTH / 2;
          openRef.current = shouldOpen;
          Animated.spring(translateX, { toValue: shouldOpen ? -DELETE_WIDTH : 0, useNativeDriver: true, bounciness: 0 }).start();
        },
        onPanResponderTerminate: () => {
          Animated.spring(translateX, { toValue: openRef.current ? -DELETE_WIDTH : 0, useNativeDriver: true, bounciness: 0 }).start();
        },
      }),
    [translateX],
  );

  const handlePress = () => {
    if (openRef.current) {
      openRef.current = false;
      Animated.spring(translateX, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start();
      return;
    }
    onPress?.();
  };

  const closeRow = () => {
    openRef.current = false;
    translateX.setValue(0);
  };

  const handleDelete = () => {
    closeRow();
    onDelete?.();
  };

  return (
    <View style={styles.wrap}>
      {onDelete ? (
        <Pressable accessibilityRole="button" accessibilityLabel="删除这笔流水" style={styles.deleteBtn} onPress={handleDelete}>
          <Text style={styles.deleteText}>删除</Text>
        </Pressable>
      ) : null}
      <Animated.View style={[styles.foreground, { transform: [{ translateX }] }]} {...(onDelete ? panResponder.panHandlers : {})}>
        <Pressable
          accessibilityRole="button"
          accessibilityActions={onDelete ? [{ name: 'delete', label: '删除' }] : undefined}
          onAccessibilityAction={(event) => {
            if (onDelete && event.nativeEvent.actionName === 'delete') handleDelete();
          }}
          android_ripple={{ color: colors.border }}
          style={styles.row}
          onPress={handlePress}
        >
          <CategoryIcon icon={icon} color={color} />
          <View style={styles.mid}>
            <Text style={styles.title} numberOfLines={1}>{title}</Text>
            <Text style={styles.subtitle} numberOfLines={1}>{subtitle}</Text>
          </View>
          <AmountText cents={signedCents} signed={!isTransfer} color={amountColor} style={styles.amount} />
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { overflow: 'hidden', backgroundColor: colors.card },
  foreground: { backgroundColor: colors.card },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.md, paddingHorizontal: spacing.lg, backgroundColor: colors.card, gap: spacing.md },
  mid: { flex: 1, gap: 2 },
  title: { fontSize: 15, color: colors.text, fontWeight: '500' },
  subtitle: { fontSize: 12, color: colors.textSecondary },
  amount: { fontSize: 16, fontWeight: '600' },
  deleteBtn: { position: 'absolute', top: 0, bottom: 0, right: 0, width: DELETE_WIDTH, backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center' },
  deleteText: { fontSize: 14, fontWeight: '600', color: '#FFFFFF' },
});
