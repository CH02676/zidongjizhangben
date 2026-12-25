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
  it('展示带千分位的金额，并把展示选区映射回原始下标', async () => {
    const onSelectionChange = jest.fn();
    await render(<AmountInput value="2000" selection={{ start: 4, end: 4 }} onSelectionChange={onSelectionChange} />);
    expect(screen.getByDisplayValue('2,000')).toBeTruthy();
    // 展示串 2,000 下标 3 位于百位 0 之后，映射到原始下标 2
    await fireEvent(screen.getByTestId('amount-input'), 'selectionChange', {
      nativeEvent: { selection: { start: 3, end: 3 } },
    });
    expect(onSelectionChange).toHaveBeenCalledWith({ start: 2, end: 2 });
  });

  it('空值显示占位 0.00', async () => {
    await render(<AmountInput value="" selection={{ start: 0, end: 0 }} onSelectionChange={jest.fn()} />);
    expect(screen.getByPlaceholderText('0.00')).toBeTruthy();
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

    for (const key of ['2', '0', '0', '0']) {
      await fireEvent.press(screen.getByLabelText(key));
    }
    expect(screen.getByDisplayValue('2,000')).toBeTruthy();
    // 选区落在百位 0 之后（展示下标 3 → 原始下标 2）
    await fireEvent(screen.getByTestId('amount-input'), 'selectionChange', {
      nativeEvent: { selection: { start: 3, end: 3 } },
    });
    await fireEvent.press(screen.getByLabelText('5'));
    expect(screen.getByDisplayValue('20,500')).toBeTruthy();
    await fireEvent.press(screen.getByText('餐饮'));
    await fireEvent.press(screen.getByLabelText('保存'));

    expect(mockBack).toHaveBeenCalledTimes(1);
    const rows = listTransactionsByRange(db, '0000-01-01T00:00:00', '9999-12-31T23:59:59');
    expect(rows).toHaveLength(1);
    expect(rows[0].amount).toBe(2050000);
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
    await fireEvent(screen.getByTestId('amount-input'), 'selectionChange', {
      nativeEvent: { selection: { start: 3, end: 3 } },
    });
    await fireEvent.press(screen.getByLabelText('删除'));
    expect(screen.getByDisplayValue('200')).toBeTruthy();
    await fireEvent.press(screen.getByText('餐饮'));
    await fireEvent.press(screen.getByLabelText('保存'));

    const rows = listTransactionsByRange(db, '0000-01-01T00:00:00', '9999-12-31T23:59:59');
    expect(rows[0].amount).toBe(20000);
  });
});
