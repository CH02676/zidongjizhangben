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
});
