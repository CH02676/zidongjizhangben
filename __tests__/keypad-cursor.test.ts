import {
  amountDisplayTokens,
  backspaceAtCursor,
  insertAtCursor,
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

describe('amountDisplayTokens', () => {
  it('整数加千分位逗号并补齐 .00', () => {
    expect(amountDisplayTokens('2000').map((t) => t.char)).toEqual(['2', ',', '0', '0', '0', '.', '0', '0']);
    expect(amountDisplayTokens('2000').slice(5).every((t) => t.ghost)).toBe(true);
  });

  it('有小数时不补零，ghost 标记正确', () => {
    const tokens = amountDisplayTokens('12.5');
    expect(tokens.map((t) => t.char)).toEqual(['1', '2', '.', '5', '0']);
    expect(tokens.map((t) => t.ghost)).toEqual([false, false, false, false, true]);
  });

  it('空串显示为 ¥0.00 的 ghost 单元', () => {
    expect(amountDisplayTokens('').map((t) => t.char)).toEqual(['0', '.', '0', '0']);
    expect(amountDisplayTokens('').every((t) => t.ghost)).toBe(true);
  });

  it('每个数字单元带正确原始下标：点击后光标落在该数字之后', () => {
    const tokens = amountDisplayTokens('2000');
    const hundredDigit = tokens.find((t) => t.char === '0' && !t.ghost)!; // 百位（第一个 0）
    expect(hundredDigit.cursorBefore).toBe(1);
    expect(hundredDigit.cursorAfter).toBe(2);
    expect(tokens[0]).toMatchObject({ char: '2', cursorBefore: 0, cursorAfter: 1 });
  });
});
