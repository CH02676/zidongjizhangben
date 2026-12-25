import {
  backspaceAtCursor,
  displayIndexToRaw,
  formatAmountDisplay,
  insertAtCursor,
  rawIndexToDisplay,
} from '../src/features/transactions/keypad';

describe('insertAtCursor', () => {
  it('在光标处插入数字，光标后移一位', () => {
    expect(insertAtCursor('2000', 2, '5')).toEqual({ text: '20500', cursor: 3 });
    expect(insertAtCursor('', 0, '2')).toEqual({ text: '2', cursor: 1 });
  });

  it('整数最多 9 位，超出时忽略（含中间插入）', () => {
    expect(insertAtCursor('123456789', 3, '0')).toEqual({ text: '123456789', cursor: 3 });
  });

  it('小数最多 2 位，中间插入超出时忽略', () => {
    expect(insertAtCursor('12.5', 4, '5')).toEqual({ text: '12.55', cursor: 5 });
    expect(insertAtCursor('12.55', 4, '9')).toEqual({ text: '12.55', cursor: 4 });
  });

  it('小数位可以插在整数位之后（光标在点的位置）', () => {
    expect(insertAtCursor('12.5', 2, '3')).toEqual({ text: '123.5', cursor: 3 });
  });

  it('小数点只能有一个', () => {
    expect(insertAtCursor('12.5', 4, '.')).toEqual({ text: '12.5', cursor: 4 });
  });

  it('空串或开头输入小数点得到 0.', () => {
    expect(insertAtCursor('', 0, '.')).toEqual({ text: '0.', cursor: 2 });
    expect(insertAtCursor('25', 0, '.')).toEqual({ text: '0.25', cursor: 2 });
  });

  it('中间插入小数点', () => {
    expect(insertAtCursor('2000', 2, '.')).toEqual({ text: '20.00', cursor: 3 });
  });

  it('前导零规则：0 后输入非零替换，开头不能插入 0', () => {
    expect(insertAtCursor('0', 1, '5')).toEqual({ text: '5', cursor: 1 });
    expect(insertAtCursor('0', 1, '0')).toEqual({ text: '0', cursor: 1 });
    expect(insertAtCursor('200', 0, '0')).toEqual({ text: '200', cursor: 0 });
    expect(insertAtCursor('0.5', 1, '5')).toEqual({ text: '5.5', cursor: 1 });
  });
});

describe('backspaceAtCursor', () => {
  it('删除光标左侧字符', () => {
    expect(backspaceAtCursor('2000', 3)).toEqual({ text: '200', cursor: 2 });
    expect(backspaceAtCursor('2000', 2)).toEqual({ text: '200', cursor: 1 });
    expect(backspaceAtCursor('12.5', 4)).toEqual({ text: '12.', cursor: 3 });
  });

  it('光标在 0 或空串时不变', () => {
    expect(backspaceAtCursor('2000', 0)).toEqual({ text: '2000', cursor: 0 });
    expect(backspaceAtCursor('', 0)).toEqual({ text: '', cursor: 0 });
  });

  it('删除小数点', () => {
    expect(backspaceAtCursor('12.5', 3)).toEqual({ text: '125', cursor: 2 });
  });

  it('删除开头 0 后补回 0', () => {
    expect(backspaceAtCursor('0.5', 1)).toEqual({ text: '0.5', cursor: 1 });
  });

  it('删除后不留下前导零', () => {
    expect(backspaceAtCursor('105', 1)).toEqual({ text: '5', cursor: 0 });
    expect(backspaceAtCursor('100', 1)).toEqual({ text: '0', cursor: 0 });
  });
});

describe('金额展示串与下标映射', () => {
  it('格式化千分位，不补小数零', () => {
    expect(formatAmountDisplay('')).toBe('');
    expect(formatAmountDisplay('25')).toBe('25');
    expect(formatAmountDisplay('2000')).toBe('2,000');
    expect(formatAmountDisplay('1234567')).toBe('1,234,567');
    expect(formatAmountDisplay('2000.5')).toBe('2,000.5');
    expect(formatAmountDisplay('0.25')).toBe('0.25');
  });

  it('展示下标 → 原始下标（跳过逗号）', () => {
    expect(displayIndexToRaw('2000', 0)).toBe(0);
    expect(displayIndexToRaw('2000', 1)).toBe(1);
    expect(displayIndexToRaw('2000', 2)).toBe(1);
    expect(displayIndexToRaw('2000', 3)).toBe(2); // 千位后第一个 0（百位）之后
    expect(displayIndexToRaw('2000', 5)).toBe(4);
    expect(displayIndexToRaw('2000.5', 6)).toBe(5);
    expect(displayIndexToRaw('', 0)).toBe(0);
  });

  it('原始下标 → 展示下标', () => {
    expect(rawIndexToDisplay('2000', 0)).toBe(0);
    expect(rawIndexToDisplay('2000', 1)).toBe(1);
    expect(rawIndexToDisplay('2000', 2)).toBe(3);
    expect(rawIndexToDisplay('2000', 4)).toBe(5);
    expect(rawIndexToDisplay('1234567', 4)).toBe(5);
    expect(rawIndexToDisplay('', 0)).toBe(0);
  });

  it('两个方向的映射互为逆运算', () => {
    for (const text of ['25', '2000', '1234567', '2000.5', '0.25']) {
      for (let raw = 0; raw <= text.length; raw++) {
        expect(displayIndexToRaw(text, rawIndexToDisplay(text, raw))).toBe(raw);
      }
    }
  });
});
