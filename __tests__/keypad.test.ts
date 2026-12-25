import { applyKeypadKey, keypadTextToCents, type KeypadKey } from '../src/features/transactions/keypad';

describe('applyKeypadKey', () => {
  it('依次输入数字', () => {
    expect((['1', '2', '.', '5'] as KeypadKey[]).reduce(applyKeypadKey, '')).toBe('12.5');
  });

  it('不允许前导零和前导多个零', () => {
    expect(applyKeypadKey('0', '5')).toBe('5');
    expect(applyKeypadKey('0', '0')).toBe('0');
  });

  it('小数点只能有一个，空串输入点变成 0.', () => {
    expect(applyKeypadKey('', '.')).toBe('0.');
    expect(applyKeypadKey('12.', '.')).toBe('12.');
    expect(applyKeypadKey('12.5', '.')).toBe('12.5');
  });

  it('最多两位小数', () => {
    expect(applyKeypadKey('12.5', '5')).toBe('12.55');
    expect(applyKeypadKey('12.55', '5')).toBe('12.55');
  });

  it('整数最多 9 位', () => {
    expect(applyKeypadKey('123456789', '0')).toBe('123456789');
  });

  it('退格删一个字符，空串保持空', () => {
    expect(applyKeypadKey('12.5', 'backspace')).toBe('12.');
    expect(applyKeypadKey('', 'backspace')).toBe('');
  });
});

describe('keypadTextToCents', () => {
  it.each([
    ['25', 2500],
    ['25.', 2500],
    ['0.5', 50],
    ['12.34', 1234],
  ])('%s → %i 分', (text, expected) => {
    expect(keypadTextToCents(text)).toBe(expected);
  });

  it('空串返回 null', () => {
    expect(keypadTextToCents('')).toBeNull();
  });
});
