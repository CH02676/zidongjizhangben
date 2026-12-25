import { parseYuanToCents } from '../../lib/money';

export type KeypadKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '.' | 'backspace';

/** 纯函数键盘状态机：根据当前输入串和按键返回新的输入串。整数最多 9 位、小数最多 2 位。 */
export function applyKeypadKey(current: string, key: KeypadKey): string {
  if (key === 'backspace') return current.slice(0, -1);
  if (key === '.') {
    if (current.includes('.')) return current;
    return current === '' ? '0.' : `${current}.`;
  }
  const [intPart, decPart] = current.split('.');
  if (decPart !== undefined) {
    return decPart.length >= 2 ? current : current + key;
  }
  if (intPart === '0') return key;
  if (intPart.length >= 9) return current;
  return current + key;
}

/** 把键盘输入串转为整数分；空串返回 null；末尾的 '.' 会被忽略。 */
export function keypadTextToCents(text: string): number | null {
  if (text === '') return null;
  const normalized = text.endsWith('.') ? text.slice(0, -1) : text;
  return parseYuanToCents(normalized);
}
