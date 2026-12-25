import { parseYuanToCents } from '../../lib/money';

export type KeypadKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '.' | 'backspace';

/** 金额输入状态：原始输入串 + 光标位置（原始串下标，0..text.length）。 */
export interface AmountInputState {
  text: string;
  cursor: number;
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

export interface AmountSelection {
  start: number;
  end: number;
}

/** 把输入中的原始串格式化为带千分位逗号的展示串（不补小数零）；空串返回空串。 */
export function formatAmountDisplay(text: string): string {
  if (text === '') return '';
  const dotIndex = text.indexOf('.');
  const intText = dotIndex >= 0 ? text.slice(0, dotIndex) : text;
  const rest = dotIndex >= 0 ? text.slice(dotIndex) : '';
  return `${intText.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${rest}`;
}

/** 展示串（带千分位逗号）下标 → 原始串下标。 */
export function displayIndexToRaw(text: string, displayIndex: number): number {
  const display = formatAmountDisplay(text);
  if (display === '') return 0;
  let raw = 0;
  let d = 0;
  const limit = Math.min(displayIndex, display.length);
  while (d < limit) {
    if (display[d] !== ',') raw += 1;
    d += 1;
  }
  return Math.min(raw, text.length);
}

/** 原始串下标 → 展示串（带千分位逗号）下标。 */
export function rawIndexToDisplay(text: string, rawIndex: number): number {
  const display = formatAmountDisplay(text);
  if (display === '') return 0;
  const limit = Math.max(0, Math.min(rawIndex, text.length));
  let raw = 0;
  let d = 0;
  while (d < display.length && raw < limit) {
    if (display[d] !== ',') raw += 1;
    d += 1;
  }
  return d;
}
