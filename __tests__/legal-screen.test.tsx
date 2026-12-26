import { render, screen } from '@testing-library/react-native';
import LegalScreen from '../src/app/legal';
import { LEGAL_VERSION } from '../src/features/legal/documents';

let mockParams: { doc?: string | string[] } = { doc: 'privacy' };

jest.mock('expo-router', () => {
  const Stack = ({ children }: { children?: React.ReactNode }) => children ?? null;
  Stack.Screen = () => null;
  return {
    Stack,
    useLocalSearchParams: () => mockParams,
  };
});

describe('协议文档页', () => {
  it('按 doc 参数展示隐私政策', async () => {
    mockParams = { doc: 'privacy' };
    await render(<LegalScreen />);
    expect(screen.getByText('隐私政策')).toBeTruthy();
    expect(screen.getByText(`版本：${LEGAL_VERSION}`)).toBeTruthy();
    expect(screen.getByText('五、第三方组件')).toBeTruthy();
  });

  it('按 doc 参数展示用户协议；未知参数回退隐私政策', async () => {
    mockParams = { doc: ['terms'] };
    const first = await render(<LegalScreen />);
    expect(screen.getByText('用户协议')).toBeTruthy();
    expect(screen.getByText('二、自动记账的准确性')).toBeTruthy();
    first.unmount();

    mockParams = { doc: 'unknown' };
    await render(<LegalScreen />);
    expect(screen.getByText('隐私政策')).toBeTruthy();
  });
});
