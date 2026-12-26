import { fireEvent, render, screen } from '@testing-library/react-native';
import { AmountText } from '../src/components/AmountText';
import { CalendarPicker } from '../src/components/CalendarPicker';
import { EmptyState } from '../src/components/EmptyState';
import { NumericKeypad } from '../src/components/NumericKeypad';
import { SegmentedControl } from '../src/components/SegmentedControl';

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

  it('EmptyState 支持可选主按钮', async () => {
    const onAction = jest.fn();
    await render(<EmptyState icon="📒" title="还没有账单" hint="提示" actionLabel="记第一笔" onAction={onAction} />);
    await fireEvent.press(screen.getByLabelText('记第一笔'));
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('NumericKeypad 按下按键回调对应值', async () => {
    const onKey = jest.fn();
    await render(<NumericKeypad onKey={onKey} />);
    await fireEvent.press(screen.getByLabelText('7'));
    await fireEvent.press(screen.getByLabelText('删除'));
    expect(onKey).toHaveBeenNthCalledWith(1, '7');
    expect(onKey).toHaveBeenNthCalledWith(2, 'backspace');
  });

  it('AmountText 零值带 signed 仍显示 ¥0.00', async () => {
    await render(<AmountText cents={0} signed />);
    expect(screen.getByText('¥0.00')).toBeTruthy();
  });

  it('AmountText 负数带 signed 显示负号', async () => {
    await render(<AmountText cents={-2500} signed />);
    expect(screen.getByText('-¥25.00')).toBeTruthy();
  });

  it('SegmentedControl 点击已选中项不触发 onChange，点击其他项触发', async () => {
    const onChange = jest.fn();
    await render(
      <SegmentedControl
        options={[{ value: 'expense', label: '支出' }, { value: 'income', label: '收入' }]}
        value="expense"
        onChange={onChange}
      />
    );
    expect(screen.getByRole('button', { name: '支出', selected: true })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: '支出' }));
    expect(onChange).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: '收入' }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('income');
  });

  it('CalendarPicker 显示选中月份与日期格可访问性标签', async () => {
    await render(<CalendarPicker visible dayKey="2026-12-25" onSelect={jest.fn()} onClose={jest.fn()} />);
    expect(screen.getByText('2026年12月')).toBeTruthy();
    expect(screen.getByRole('button', { name: '上个月' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '下个月' })).toBeTruthy();
    const cell = screen.getByRole('button', { name: '2026年12月25日' });
    expect(cell.props.accessibilityState).toEqual({ selected: true });
    expect(screen.getByRole('button', { name: '2026年12月24日' }).props.accessibilityState).toEqual({ selected: false });
  });

  it('CalendarPicker 关闭后以新 dayKey 重新打开显示新月份', async () => {
    const onSelect = jest.fn();
    const onClose = jest.fn();
    const result = await render(<CalendarPicker visible dayKey="2026-12-25" onSelect={onSelect} onClose={onClose} />);
    expect(screen.getByText('2026年12月')).toBeTruthy();
    await result.rerender(<CalendarPicker visible={false} dayKey="2026-10-05" onSelect={onSelect} onClose={onClose} />);
    await result.rerender(<CalendarPicker visible dayKey="2026-10-05" onSelect={onSelect} onClose={onClose} />);
    expect(screen.getByText('2026年10月')).toBeTruthy();
    expect(screen.getByRole('button', { name: '2026年10月5日' }).props.accessibilityState).toEqual({ selected: true });
  });

  it('CalendarPicker 切换月份后重新打开重置为 dayKey 所在月份', async () => {
    const onSelect = jest.fn();
    const onClose = jest.fn();
    const result = await render(<CalendarPicker visible dayKey="2026-12-25" onSelect={onSelect} onClose={onClose} />);
    await fireEvent.press(screen.getByRole('button', { name: '上个月' }));
    expect(screen.getByText('2026年11月')).toBeTruthy();
    await result.rerender(<CalendarPicker visible={false} dayKey="2026-12-25" onSelect={onSelect} onClose={onClose} />);
    await result.rerender(<CalendarPicker visible dayKey="2026-12-25" onSelect={onSelect} onClose={onClose} />);
    expect(screen.getByText('2026年12月')).toBeTruthy();
  });
});
