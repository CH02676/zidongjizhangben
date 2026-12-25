import { fireEvent, render, screen } from '@testing-library/react-native';
import { AmountInput } from '../src/components/AmountInput';
import { DbProvider } from '../src/db/DbProvider';
import EntryScreen from '../src/app/entry';
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { listTransactionsByRange } from '../src/db/repositories/transactions';
import { createTestDb } from './helpers/testDb';

const mockBack = jest.fn();
let mockParams: { id?: string } = {};

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), navigate: jest.fn(), back: mockBack }),
  useLocalSearchParams: () => mockParams,
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

describe('AmountInput', () => {
  it('点击数字字符会把光标放到该数字之后', async () => {
    const onCursorChange = jest.fn();
    await render(<AmountInput text="2000" cursor={4} onCursorChange={onCursorChange} />);
    // tokens: 0:'2' 1:',' 2:'0'(百位) 3:'0' 4:'0' 5:'.' 6:'0' 7:'0'
    await fireEvent.press(screen.getByTestId('amount-token-2'));
    expect(onCursorChange).toHaveBeenCalledWith(2);
    await fireEvent.press(screen.getByTestId('amount-token-0'));
    expect(onCursorChange).toHaveBeenLastCalledWith(1);
  });

  it('点击补零/补点的占位字符会把光标放到末尾', async () => {
    const onCursorChange = jest.fn();
    await render(<AmountInput text="2000" cursor={4} onCursorChange={onCursorChange} />);
    await fireEvent.press(screen.getByTestId('amount-token-6'));
    expect(onCursorChange).toHaveBeenCalledWith(4);
  });

  it('光标位置渲染光标条', async () => {
    await render(<AmountInput text="2000" cursor={2} onCursorChange={jest.fn()} />);
    expect(screen.getByTestId('amount-caret')).toBeTruthy();
  });
});

describe('记一笔页金额光标编辑', () => {
  beforeEach(() => {
    mockBack.mockClear();
    mockParams = {};
  });

  it('点到百位后输入数字，从光标处插入并保存正确金额', async () => {
    const { db } = await createTestDb();
    createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    createCategory(db, { name: '餐饮', kind: 'expense' });

    await render(
      <DbProvider db={db}>
        <EntryScreen />
      </DbProvider>,
    );

    await fireEvent.press(screen.getByLabelText('2'));
    await fireEvent.press(screen.getByLabelText('0'));
    await fireEvent.press(screen.getByLabelText('0'));
    await fireEvent.press(screen.getByLabelText('0'));
    // 此时金额为 2000，光标在末尾；点百位的 0（tokens 下标 2）把光标移到它后面（原始下标 2）
    await fireEvent.press(screen.getByTestId('amount-token-2'));
    await fireEvent.press(screen.getByLabelText('5'));
    await fireEvent.press(screen.getByText('餐饮'));
    await fireEvent.press(screen.getByLabelText('保存'));

    expect(mockBack).toHaveBeenCalledTimes(1);
    const rows = listTransactionsByRange(db, '0000-01-01T00:00:00', '9999-12-31T23:59:59');
    expect(rows).toHaveLength(1);
    expect(rows[0].amount).toBe(2050000); // 2000 → 20500 元
  });

  it('光标移到中间后退格只删光标左侧的数字', async () => {
    const { db } = await createTestDb();
    createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    createCategory(db, { name: '餐饮', kind: 'expense' });

    await render(
      <DbProvider db={db}>
        <EntryScreen />
      </DbProvider>,
    );

    for (const key of ['2', '0', '0', '0']) {
      await fireEvent.press(screen.getByLabelText(key));
    }
    await fireEvent.press(screen.getByTestId('amount-token-2')); // 光标放到百位 0 之后
    await fireEvent.press(screen.getByLabelText('删除'));
    await fireEvent.press(screen.getByText('餐饮'));
    await fireEvent.press(screen.getByLabelText('保存'));

    const rows = listTransactionsByRange(db, '0000-01-01T00:00:00', '9999-12-31T23:59:59');
    expect(rows[0].amount).toBe(20000); // 2000 → 删掉百位 0 → 200 元
  });
});
