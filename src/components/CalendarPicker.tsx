import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { monthMatrix, shiftCalendarMonth, WEEKDAY_HEADERS } from '@/lib/calendar';
import { dayKeyFromParts } from '@/lib/date';
import { colors, radius, spacing } from '@/theme/tokens';

export function CalendarPicker({ visible, dayKey, onSelect, onClose }: { visible: boolean; dayKey: string; onSelect: (dayKey: string) => void; onClose: () => void }) {
  const [view, setView] = useState(() => {
    const [year, month] = dayKey.split('-').map(Number);
    return { year, month };
  });
  const weeks = monthMatrix(view.year, view.month);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.card} onPress={() => {}}>
          <View style={styles.header}>
            <Pressable accessibilityLabel="上个月" hitSlop={12} onPress={() => setView((v) => shiftCalendarMonth(v.year, v.month, -1))}>
              <Text style={styles.arrow}>‹</Text>
            </Pressable>
            <Text style={styles.title}>{view.year}年{view.month}月</Text>
            <Pressable accessibilityLabel="下个月" hitSlop={12} onPress={() => setView((v) => shiftCalendarMonth(v.year, v.month, 1))}>
              <Text style={styles.arrow}>›</Text>
            </Pressable>
          </View>
          <View style={styles.weekRow}>
            {WEEKDAY_HEADERS.map((w) => <Text key={w} style={styles.weekday}>{w}</Text>)}
          </View>
          {weeks.map((week, wi) => (
            <View key={wi} style={styles.weekRow}>
              {week.map((day, di) => {
                if (day === null) return <View key={di} style={styles.cell} />;
                const key = dayKeyFromParts(view.year, view.month, day);
                const selected = key === dayKey;
                return (
                  <Pressable key={di} style={styles.cell} onPress={() => { onSelect(key); onClose(); }}>
                    <View style={[styles.dayCircle, selected && styles.dayCircleActive]}>
                      <Text style={[styles.dayText, selected && styles.dayTextActive]}>{day}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  card: { width: '100%', maxWidth: 360, backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: spacing.xs },
  arrow: { fontSize: 24, color: colors.text, paddingHorizontal: spacing.md },
  title: { fontSize: 16, fontWeight: '600', color: colors.text },
  weekRow: { flexDirection: 'row' },
  weekday: { width: '14.285%', textAlign: 'center', fontSize: 12, color: colors.textSecondary, paddingVertical: spacing.xs },
  cell: { width: '14.285%', alignItems: 'center', paddingVertical: spacing.xs },
  dayCircle: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  dayCircleActive: { backgroundColor: colors.primary },
  dayText: { fontSize: 15, color: colors.text },
  dayTextActive: { color: '#FFFFFF', fontWeight: '600' },
});
