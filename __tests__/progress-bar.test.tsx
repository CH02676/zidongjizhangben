import { render, screen } from '@testing-library/react-native';
import { ProgressBar } from '../src/components/ProgressBar';

describe('ProgressBar', () => {
  it('按比例显示进度与无障碍值', async () => {
    await render(<ProgressBar ratio={0.5} color="#3B6CF6" />);
    expect(screen.getByRole('progressbar').props.accessibilityValue).toEqual({ min: 0, max: 100, now: 50 });
  });

  it('超过 100% 钳制为 100%，非法值按 0', async () => {
    await render(<ProgressBar ratio={1.6} color="#E5484D" />);
    expect(screen.getByRole('progressbar').props.accessibilityValue.now).toBe(100);
  });

  it('NaN 比例为 0', async () => {
    await render(<ProgressBar ratio={Number.NaN} color="#E5484D" />);
    expect(screen.getByRole('progressbar').props.accessibilityValue.now).toBe(0);
  });
});
