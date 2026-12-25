import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, radius, spacing } from '@/theme/tokens';

export function SegmentedControl<T extends string>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <View style={styles.wrap}>
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <Pressable key={opt.value} accessibilityRole="button" accessibilityState={{ selected: active }} style={[styles.item, active && styles.active]} onPress={() => { if (!active) onChange(opt.value); }}>
            <Text style={[styles.label, active && styles.activeLabel]}>{opt.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', backgroundColor: colors.card, borderRadius: radius.full, padding: spacing.xs, gap: spacing.xs },
  item: { flex: 1, paddingVertical: spacing.sm, alignItems: 'center', borderRadius: radius.full },
  active: { backgroundColor: colors.primary },
  label: { fontSize: 15, color: colors.textSecondary },
  activeLabel: { color: '#FFFFFF', fontWeight: '600' },
});
