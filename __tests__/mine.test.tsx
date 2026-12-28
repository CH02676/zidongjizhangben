import { fireEvent, render, screen } from '@testing-library/react-native';
import MineScreen from '../src/app/(tabs)/mine';

const mockNavigate = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), navigate: mockNavigate, back: jest.fn() }),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

describe('我的页', () => {
  beforeEach(() => {
    mockNavigate.mockClear();
  });

  it('连续猛点分类管理只跳转一次', async () => {
    await render(<MineScreen />);
    const entry = screen.getByText('分类管理');
    await fireEvent.press(entry);
    await fireEvent.press(entry);
    await fireEvent.press(entry);
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith('/categories');
  });

  it('连续猛点账户管理只跳转一次', async () => {
    await render(<MineScreen />);
    const entry = screen.getByText('账户管理');
    await fireEvent.press(entry);
    await fireEvent.press(entry);
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith('/accounts');
  });

  it('点击自动记账与规则管理分别跳转', async () => {
    await render(<MineScreen />);
    await fireEvent.press(screen.getByText('自动记账'));
    expect(mockNavigate).toHaveBeenCalledWith('/auto-entry');
    await fireEvent.press(screen.getByText('规则管理'));
    expect(mockNavigate).toHaveBeenCalledWith('/auto-rules');
  });

  it('点击日结余跳转每日只读汇总页', async () => {
    await render(<MineScreen />);
    await fireEvent.press(screen.getByText('日结余'));
    expect(mockNavigate).toHaveBeenCalledWith('/daily-summary');
  });

  it('点击周期账单、CSV 导入与导出与备份跳转对应页面', async () => {
    await render(<MineScreen />);
    await fireEvent.press(screen.getByText('周期账单'));
    expect(mockNavigate).toHaveBeenCalledWith('/recurring');
    await fireEvent.press(screen.getByText('CSV 导入'));
    expect(mockNavigate).toHaveBeenCalledWith('/csv-import');
    await fireEvent.press(screen.getByText('导出与备份'));
    expect(mockNavigate).toHaveBeenCalledWith('/export');
  });

  it('点击隐私中心与关于跳转对应页面', async () => {
    await render(<MineScreen />);
    await fireEvent.press(screen.getByText('隐私中心'));
    expect(mockNavigate).toHaveBeenCalledWith('/privacy');
    await fireEvent.press(screen.getByText('关于'));
    expect(mockNavigate).toHaveBeenCalledWith('/about');
  });
});
