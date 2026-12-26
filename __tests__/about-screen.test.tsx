import { fireEvent, render, screen } from '@testing-library/react-native';
import AboutScreen, { getAppVersion } from '../src/app/about';

const mockNavigate = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), navigate: mockNavigate, back: jest.fn() }),
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { version: '9.9.9' } },
}));

describe('关于页', () => {
  beforeEach(() => {
    mockNavigate.mockClear();
  });

  it('展示版本、解锁状态、隐私承诺、SDK 清单与开源致谢', async () => {
    expect(getAppVersion()).toBe('9.9.9');
    await render(<AboutScreen />);
    expect(screen.getByText('版本 9.9.9')).toBeTruthy();
    expect(screen.getByText('全部功能已解锁')).toBeTruthy();
    expect(screen.getByText(/Google ML Kit 中文文字识别/)).toBeTruthy();
    expect(screen.getByText(/不申请 INTERNET/)).toBeTruthy();
    expect(screen.getByText('开源致谢')).toBeTruthy();
  });

  it('点击隐私政策与用户协议跳转对应文档', async () => {
    await render(<AboutScreen />);
    await fireEvent.press(screen.getByLabelText('打开隐私政策'));
    expect(mockNavigate).toHaveBeenCalledWith({ pathname: '/legal', params: { doc: 'privacy' } });
    await fireEvent.press(screen.getByLabelText('打开用户协议'));
    expect(mockNavigate).toHaveBeenCalledWith({ pathname: '/legal', params: { doc: 'terms' } });
  });
});
