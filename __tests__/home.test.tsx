import { render, screen } from '@testing-library/react-native';
import Index from '../src/app/index';

describe('首页', () => {
  it('显示应用标题、记第一笔入口，以及原生模块未加载状态', async () => {
    await render(<Index />);
    expect(screen.getByText('记账本')).toBeTruthy();
    expect(screen.getByText('记第一笔')).toBeTruthy();
    expect(screen.getByText('自动记账模块：未加载')).toBeTruthy();
  });
});
