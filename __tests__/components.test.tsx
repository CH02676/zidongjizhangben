import { fireEvent, render, screen } from '@testing-library/react-native';
import { AmountText } from '../src/components/AmountText';
import { EmptyState } from '../src/components/EmptyState';
import { NumericKeypad } from '../src/components/NumericKeypad';

describe('共享组件', () => {
  it('AmountText 显示带符号金额', async () => {
    await render(<AmountText cents={2500} signed />);
    expect(screen.getByText('+¥25.00')).toBeTruthy();
  });

  it('AmountText 负数显示负号', async () => {
    await render(<AmountText cents={-123456} />);
    expect(screen.getByText('-¥1,234.56')).toBeTruthy();
  });

  it('EmptyState 显示标题与提示', async () => {
    await render(<EmptyState icon="📒" title="还没有账单" hint="点击右下角 + 记第一笔" />);
    expect(screen.getByText('还没有账单')).toBeTruthy();
    expect(screen.getByText('点击右下角 + 记第一笔')).toBeTruthy();
  });

  it('NumericKeypad 按下按键回调对应值', async () => {
    const onKey = jest.fn();
    await render(<NumericKeypad onKey={onKey} />);
    await fireEvent.press(screen.getByLabelText('7'));
    await fireEvent.press(screen.getByLabelText('删除'));
    expect(onKey).toHaveBeenNthCalledWith(1, '7');
    expect(onKey).toHaveBeenNthCalledWith(2, 'backspace');
  });
});
