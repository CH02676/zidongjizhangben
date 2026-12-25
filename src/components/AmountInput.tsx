import { Pressable, StyleSheet, Text, View } from 'react-native';
import { amountDisplayTokens } from '@/features/transactions/keypad';
import { colors } from '@/theme/tokens';

interface AmountInputProps {
  text: string;
  cursor: number;
  onCursorChange: (cursor: number) => void;
  fontSize?: number;
}

/**
 * 可点击定位光标的金额展示条：¥ + 带千分位的整数 + 两位小数；
 * 光标位置是原始输入串下标，点击某个字符会把光标放到它后面（补零/补点等占位字符放到末尾）。
 */
export function AmountInput({ text, cursor, onCursorChange, fontSize = 34 }: AmountInputProps) {
  const tokens = amountDisplayTokens(text);
  const clampedCursor = Math.max(0, Math.min(cursor, text.length));
  const caretIndex = tokens.findIndex((t) => t.cursorBefore >= clampedCursor);
  const caretHeight = fontSize + 4;

  return (
    <View style={styles.row} accessibilityLabel="金额输入">
      <Text style={[styles.char, { fontSize, color: colors.text }]}>¥</Text>
      {tokens.map((token, index) => (
        <View key={token.key} style={styles.tokenWrap}>
          {index === caretIndex ? <View testID="amount-caret" style={[styles.caret, { height: caretHeight }]} /> : null}
          {token.pressable ? (
            <Pressable
              testID={`amount-token-${index}`}
              accessibilityRole="button"
              accessibilityLabel={`金额 ${token.char}`}
              hitSlop={6}
              onPress={() => onCursorChange(token.ghost ? text.length : token.cursorAfter)}
            >
              <Text style={[styles.char, { fontSize, color: token.ghost ? colors.textSecondary : colors.text }]}>{token.char}</Text>
            </Pressable>
          ) : (
            <Text style={[styles.char, { fontSize, color: colors.text }]}>{token.char}</Text>
          )}
        </View>
      ))}
      {caretIndex === -1 ? <View testID="amount-caret" style={[styles.caret, { height: caretHeight }]} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', flexWrap: 'nowrap' },
  tokenWrap: { flexDirection: 'row', alignItems: 'center' },
  char: { fontWeight: '700', fontVariant: ['tabular-nums'] },
  caret: { width: 2, borderRadius: 1, marginHorizontal: 1, backgroundColor: colors.primary },
});
