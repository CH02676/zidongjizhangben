import { parseYuanToCents } from '../../lib/money';

export type KeypadKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '.' | 'backspace';

/** 金额输入状态：原始输入串 + 光标位置（原始串下标，0..text.length）。 */
export interface AmountInputState {
  text: string;
  cursor: number;
}

/** 金额展示的一个字符单元（含千分位逗号、补零的小数位与小数点）。 */
export interface AmountToken {
  key: string;
  char: string;
  /** 光标位于该字符之前时所对应的原始串下标。 */
  cursorBefore: number;
  /** 点击该字符后光标应落到的原始串下标（补零/补点等 ghost 单元落到末尾）。 */
  cursorAfter: number;
  pressable: boolean;
  ghost: boolean;
  kind: 'digit' | 'dot' | 'comma';
}

function clampCursor(text: string, cursor: number): number {
  return Math.max(0, Math.min(cursor, text.length));
}

/** 在光标处退格，删掉光标左侧一个字符；空串或光标在 0 时不变。 */
export function backspaceAtCursor(text: string, cursor: number): AmountInputState {
  if (text === '' || cursor <= 0) return { text, cursor: clampCursor(text, cursor) };
  const pos = clampCursor(text, cursor);
  let next = text.slice(0, pos - 1) + text.slice(pos);
  let nextCursor = pos - 1;
  if (next.startsWith('.')) {
    next = `0${next}`;
    nextCursor += 1;
  } else if (next.length > 1 && next[0] === '0' && next[1] !== '.') {
    const stripped = next.replace(/^0+/, '');
    const removed = next.length - stripped.length;
    next = stripped === '' ? '0' : stripped;
    nextCursor = Math.max(0, nextCursor - removed);
  }
  return { text: next, cursor: nextCursor };
}

/**
 * 在光标处输入一位数字或小数点。
 * 规则：整数最多 9 位、小数最多 2 位、小数点只能有一个；不接受前导零（整数部分保留单个 0）。
 */
export function insertAtCursor(text: string, cursor: number, key: KeypadKey): AmountInputState {
  if (key === 'backspace') return backspaceAtCursor(text, cursor);
  const pos = clampCursor(text, cursor);
  const dotIndex = text.indexOf('.');

  if (key === '.') {
    if (dotIndex >= 0) return { text, cursor: pos };
    if (pos === 0 && text === '') return { text: '0.', cursor: 2 };
    if (pos === 0) return { text: `0.${text}`, cursor: 2 };
    return { text: `${text.slice(0, pos)}.${text.slice(pos)}`, cursor: pos + 1 };
  }

  const inDecimal = dotIndex >= 0 && pos > dotIndex;
  if (inDecimal) {
    const decLen = text.length - dotIndex - 1;
    if (decLen >= 2) return { text, cursor: pos };
  } else {
    const intLen = dotIndex >= 0 ? dotIndex : text.length;
    if (intLen >= 9) return { text, cursor: pos };
    if (pos === 0 && text !== '' && key === '0') return { text, cursor: pos };
    if (text === '0') {
      if (key === '0') return { text, cursor: pos };
      return pos === 0 ? { text: key, cursor: 1 } : { text: key, cursor: 1 };
    }
    if (text.startsWith('0.') && pos === 1) {
      if (key === '0') return { text, cursor: pos };
      return { text: `${key}${text.slice(1)}`, cursor: 1 };
    }
  }

  return { text: `${text.slice(0, pos)}${key}${text.slice(pos)}`, cursor: pos + 1 };
}

/** 纯函数键盘状态机：等价于在输入串末尾进行的输入操作（保留给无光标的旧调用方与测试）。 */
export function applyKeypadKey(current: string, key: KeypadKey): string {
  return insertAtCursor(current, current.length, key).text;
}

/** 把键盘输入串转为整数分；空串返回 null；末尾的 '.' 会被忽略。 */
export function keypadTextToCents(text: string): number | null {
  if (text === '') return null;
  const normalized = text.endsWith('.') ? text.slice(0, -1) : text;
  return parseYuanToCents(normalized);
}

/**
 * 把原始输入串展开成可渲染的字符单元：整数加千分位逗号、小数补齐两位（ghost）、
 * 没有小数点时补一个 ghost 小数点。每个单元带有原始串下标，供光标定位与点击定位使用。
 */
export function amountDisplayTokens(text: string): AmountToken[] {
  const tokens: AmountToken[] = [];
  const dotIndex = text.indexOf('.');
  const intText = dotIndex >= 0 ? text.slice(0, dotIndex) : text;
  const decText = dotIndex >= 0 ? text.slice(dotIndex + 1) : '';
  const end = text.length;

  if (intText === '') {
    tokens.push({ key: 'ghost-int', char: '0', cursorBefore: 0, cursorAfter: 0, pressable: true, ghost: true, kind: 'digit' });
  } else {
    for (let i = 0; i < intText.length; i++) {
      const remaining = intText.length - i;
      if (i > 0 && remaining % 3 === 0) {
        tokens.push({ key: `comma-${i}`, char: ',', cursorBefore: i, cursorAfter: i, pressable: false, ghost: false, kind: 'comma' });
      }
      tokens.push({ key: `int-${i}`, char: intText[i], cursorBefore: i, cursorAfter: i + 1, pressable: true, ghost: false, kind: 'digit' });
    }
  }

  if (dotIndex >= 0) {
    tokens.push({ key: 'dot', char: '.', cursorBefore: dotIndex, cursorAfter: dotIndex + 1, pressable: true, ghost: false, kind: 'dot' });
  } else {
    tokens.push({ key: 'dot-ghost', char: '.', cursorBefore: end, cursorAfter: end, pressable: true, ghost: true, kind: 'dot' });
  }

  const decStart = dotIndex >= 0 ? dotIndex + 1 : end;
  for (let j = 0; j < decText.length; j++) {
    const idx = decStart + j;
    tokens.push({ key: `dec-${j}`, char: decText[j], cursorBefore: idx, cursorAfter: idx + 1, pressable: true, ghost: false, kind: 'digit' });
  }
  const missing = Math.max(0, 2 - decText.length);
  for (let j = 0; j < missing; j++) {
    tokens.push({ key: `dec-ghost-${j}`, char: '0', cursorBefore: end, cursorAfter: end, pressable: true, ghost: true, kind: 'digit' });
  }
  return tokens;
}
