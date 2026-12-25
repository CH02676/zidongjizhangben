import { Alert } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import AccountEditScreen from '../src/app/account-edit';
import { createAccount, getAccount, listAccounts } from '../src/db/repositories/accounts';
import { createTestDb } from './helpers/testDb';

const mockBack = jest.fn();
let mockParams: { id?: string } = {};

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: mockBack }),
  useLocalSearchParams: () => mockParams,
}));

describe('账户编辑页', () => {
  beforeEach(() => {
    mockBack.mockClear();
    mockParams = {};
  });

  it('新建模式填写名称、类型与初始余额后创建账户并返回', async () => {
    const { db } = await createTestDb();

    await render(
      <DbProvider db={db}>
        <AccountEditScreen />
      </DbProvider>,
    );

    expect(screen.queryByLabelText('归档账户')).toBeNull();
    await fireEvent.changeText(screen.getByPlaceholderText('例如：招商银行储蓄卡'), '零钱通');
    await fireEvent.press(screen.getByText(/微信零钱/));
    await fireEvent.changeText(screen.getByPlaceholderText('0'), '123.45');
    await fireEvent.press(screen.getByLabelText('保存账户'));

    expect(mockBack).toHaveBeenCalledTimes(1);
    const accounts = listAccounts(db);
    expect(accounts).toHaveLength(1);
    expect(accounts[0]).toMatchObject({ name: '零钱通', type: 'wechat', initialBalance: 12345 });
  });

  it('名称为空或余额格式错误时提示且不保存', async () => {
    const { db } = await createTestDb();

    await render(
      <DbProvider db={db}>
        <AccountEditScreen />
      </DbProvider>,
    );

    await fireEvent.press(screen.getByLabelText('保存账户'));
    expect(screen.getByText('请输入账户名称')).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByPlaceholderText('例如：招商银行储蓄卡'), '现金');
    await fireEvent.changeText(screen.getByPlaceholderText('0'), '1.234');
    await fireEvent.press(screen.getByLabelText('保存账户'));
    expect(screen.getByText('初始余额格式不正确')).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
    expect(listAccounts(db)).toHaveLength(0);
  });

  it('编辑模式预填名称、类型与负初始余额，保存后更新原账户', async () => {
    const { db } = await createTestDb();
    const account = createAccount(db, { name: '信用卡', type: 'credit', initialBalance: -1250 });
    mockParams = { id: account.id };

    await render(
      <DbProvider db={db}>
        <AccountEditScreen />
      </DbProvider>,
    );

    expect(screen.getByDisplayValue('信用卡')).toBeTruthy();
    expect(screen.getByDisplayValue('-12.50')).toBeTruthy();
    expect(screen.getByLabelText('归档账户')).toBeTruthy();

    await fireEvent.changeText(screen.getByDisplayValue('信用卡'), '招行信用卡');
    await fireEvent.changeText(screen.getByDisplayValue('-12.50'), '500');
    await fireEvent.press(screen.getByLabelText('保存账户'));

    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(listAccounts(db)).toHaveLength(1);
    expect(getAccount(db, account.id)).toMatchObject({ name: '招行信用卡', type: 'credit', initialBalance: 50000 });
  });

  it('编辑模式确认归档后从账户列表隐藏并返回', async () => {
    const { db } = await createTestDb();
    const account = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    mockParams = { id: account.id };
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((_title, _msg, buttons) => {
      const destructive = buttons?.find((b) => b.style === 'destructive');
      destructive?.onPress?.();
    });

    await render(
      <DbProvider db={db}>
        <AccountEditScreen />
      </DbProvider>,
    );

    await fireEvent.press(screen.getByLabelText('归档账户'));

    expect(alertSpy).toHaveBeenCalled();
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(getAccount(db, account.id)?.archived).toBe(true);
    expect(listAccounts(db)).toHaveLength(0);
    alertSpy.mockRestore();
  });
});
