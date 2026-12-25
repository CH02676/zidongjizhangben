import { Text, type StyleProp, type TextStyle } from 'react-native';
import { formatYuan } from '@/lib/money';

export function AmountText({ cents, signed = false, color, style }: { cents: number; signed?: boolean; color?: string; style?: StyleProp<TextStyle> }) {
  const sign = signed && cents > 0 ? '+' : '';
  return <Text style={[{ fontVariant: ['tabular-nums'], color }, style]}>{sign}{formatYuan(cents)}</Text>;
}
