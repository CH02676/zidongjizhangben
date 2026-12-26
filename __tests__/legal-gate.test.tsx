import { Text } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import { LegalGate } from '../src/components/LegalGate';
import { acceptLegal } from '../src/features/legal/consent';
import { useLedgerStore } from '../src/stores/ledger';
import { createTestDb } from './helpers/testDb';

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

describe('LegalGate 首启协议同意', () => {
  beforeEach(() => {
    useLedgerStore.setState({ revision: 0 });
  });

  it('未同意时显示同意页，可查看隐私政策并返回，同意后进入主界面', async () => {
    const { db } = await createTestDb();
    await render(<DbProvider db={db}><LegalGate><Text>主界面</Text></LegalGate></DbProvider>);
    expect(screen.getByText('欢迎使用记账本')).toBeTruthy();
    expect(screen.queryByText('主界面')).toBeNull();

    await fireEvent.press(screen.getByLabelText('查看隐私政策'));
    expect(screen.getByText('隐私政策')).toBeTruthy();
    expect(screen.getByText('三、自动记账与权限说明')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('返回协议同意页'));
    await fireEvent.press(screen.getByLabelText('查看用户协议'));
    expect(screen.getByText('用户协议')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('返回协议同意页'));
    expect(screen.getByLabelText('同意并开始使用')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('同意并开始使用'));
    expect(await screen.findByText('主界面')).toBeTruthy();
  });

  it('点不同意时提示必须同意，但保留继续同意的入口', async () => {
    const { db } = await createTestDb();
    await render(<DbProvider db={db}><LegalGate><Text>主界面</Text></LegalGate></DbProvider>);
    await fireEvent.press(screen.getByLabelText('不同意'));
    expect(screen.getByText(/需要同意《隐私政策》与《用户协议》后才能使用记账本/)).toBeTruthy();
    expect(screen.queryByText('主界面')).toBeNull();
    expect(screen.getByLabelText('同意并开始使用')).toBeTruthy();
  });

  it('已同意当前版本时直接渲染主界面', async () => {
    const { db } = await createTestDb();
    acceptLegal(db, '2026-12-26T10:00:00');
    await render(<DbProvider db={db}><LegalGate><Text>主界面</Text></LegalGate></DbProvider>);
    expect(screen.getByText('主界面')).toBeTruthy();
    expect(screen.queryByText('欢迎使用记账本')).toBeNull();
  });
});
