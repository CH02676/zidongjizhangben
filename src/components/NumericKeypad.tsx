import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { KeypadKey } from '@/features/transactions/keypad';
import { colors } from '@/theme/tokens';

const KEYS: KeypadKey[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'backspace'];

export function NumericKeypad({ onKey }: { onKey: (key: KeypadKey) => void }) {
  return (
    <View style={styles.grid}>
      {KEYS.map((key) => (
        <Pressable
          key={key}
          accessibilityRole="button"
          accessibilityLabel={key === 'backspace' ? '删除' : key}
          style={styles.key}
          onPress={() => onKey(key)}
        >
          <Text style={styles.keyText}>{key === 'backspace' ? '⌫' : key}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', backgroundColor: colors.card },
  key: { width: '33.333%', height: 56, alignItems: 'center', justifyContent: 'center', borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  keyText: { fontSize: 22, color: colors.text },
});
