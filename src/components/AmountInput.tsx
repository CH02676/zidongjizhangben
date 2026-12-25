import { StyleSheet, Text, TextInput, View } from 'react-native';
import {
  displayIndexToRaw,
  formatAmountDisplay,
  rawIndexToDisplay,
  type AmountSelection,
} from '@/features/transactions/keypad';
import { colors } from '@/theme/tokens';

interface AmountInputProps {
  /** 原始输入串（如 "2000"、"12.5"），不带千分位。 */
  value: string;
  /** 选区，使用原始串下标。 */
  selection: AmountSelection;
  onSelectionChange: (selection: AmountSelection) => void;
}

/**
 * 金额输入条：用原生 TextInput 承担点击定位光标、拖动选区等交互（系统输入法通过
 * showSoftInputOnFocus={false} 屏蔽），展示串带千分位逗号并做下标与原串的映射。
 */
export function AmountInput({ value, selection, onSelectionChange }: AmountInputProps) {
  const display = formatAmountDisplay(value);
  const displaySelection = {
    start: rawIndexToDisplay(value, selection.start),
    end: rawIndexToDisplay(value, selection.end),
  };
  // 宽度随字符数变化，保证整条居中且点击区域足够大
  const width = Math.max(display.length, 4) * 24 + 16;

  return (
    <View style={styles.row}>
      <Text style={styles.yen}>¥</Text>
      <TextInput
        testID="amount-input"
        accessibilityLabel="金额输入"
        value={display}
        selection={displaySelection}
        onSelectionChange={(event) => {
          const sel = event.nativeEvent.selection;
          onSelectionChange({
            start: displayIndexToRaw(value, sel.start),
            end: displayIndexToRaw(value, sel.end),
          });
        }}
        showSoftInputOnFocus={false}
        caretHidden={false}
        contextMenuHidden
        autoCorrect={false}
        autoCapitalize="none"
        keyboardType="decimal-pad"
        placeholder="0.00"
        placeholderTextColor={colors.textSecondary}
        maxLength={14}
        style={[styles.input, { width }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  yen: { fontSize: 34, fontWeight: '700', color: colors.text, marginRight: 2 },
  input: {
    fontSize: 34,
    fontWeight: '700',
    color: colors.text,
    textAlign: 'center',
    padding: 0,
    includeFontPadding: false,
    fontVariant: ['tabular-nums'],
  },
});
