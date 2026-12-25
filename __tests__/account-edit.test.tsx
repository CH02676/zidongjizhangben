import { Alert } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import AccountEditScreen from '../src/app/account-edit';
import * as accountsRepo from '../src/db/repositories/accounts';
import {
  createAccount, getAccount, listAccounts, setAccountArchived,
} from '../src/db/repositories/accounts';
import { createTestDb } from './helpers/testDb';

const mockBack = jest.fn();
let mockParams: { id?: string | string[]; type?: string | string[] } = {};
let mockScreenOptions: { title?: string } | undefined;

jest.mock('expo-router', () => ({
  Stack: {
    Screen: ({ options }: { options?: { title?: string } }) => {
      mockScreenOptions = options;
      return null;
    },
  },
  useRouter: () => ({ push: jest.fn(), navigate: jest.fn(), back: mockBack }),
  useLocalSearchParams: () => mockParams,
}));

describe('账户编辑页', () => {
  beforeEach(() => {
    mockBack.mockClear();
    mockParams = {};
    mockScreenOptions = undefined;
  });

  afterEach(() => {
    jest.restoreAllMocks();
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

  it('保存按钮防重入：连续两次点击只创建一个账户', async () => {
    const { db } = await createTestDb();

    await render(
      <DbProvider db={db}>
        <AccountEditScreen />
      </DbProvider>,
    );

    await fireEvent.changeText(screen.getByPlaceholderText('例如：招商银行储蓄卡'), '零钱通');
    await fireEvent.changeText(screen.getByPlaceholderText('0'), '10');

    const saveButton = screen.getByLabelText('保存账户');
    await fireEvent.press(saveButton);
    await fireEvent.press(saveButton);

    expect(listAccounts(db)).toHaveLength(1);
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('新建模式读取 type 查询参数（含数组形式）预选类型，非法值回退为现金', async () => {
    const { db } = await createTestDb();
    mockParams = { type: ['credit'] };

    const first = await render(
      <DbProvider db={db}>
        <AccountEditScreen />
      </DbProvider>,
    );

    await fireEvent.changeText(screen.getByPlaceholderText('例如：招商银行储蓄卡'), '信用卡A');
    await fireEvent.press(screen.getByLabelText('保存账户'));
    expect(listAccounts(db)).toEqual([expect.objectContaining({ name: '信用卡A', type: 'credit' })]);
    await first.unmount();

    const { db: db2 } = await createTestDb();
    mockParams = { type: 'bitcoin' };
    await render(
      <DbProvider db={db2}>
        <AccountEditScreen />
      </DbProvider>,
    );

    await fireEvent.changeText(screen.getByPlaceholderText('例如：招商银行储蓄卡'), '现金B');
    await fireEvent.press(screen.getByLabelText('保存账户'));
    expect(listAccounts(db2)).toEqual([expect.objectContaining({ name: '现金B', type: 'cash' })]);
  });

  it('名称为空或余额格式错误时提示且不保存，修改输入后清除对应错误', async () => {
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
    expect(screen.queryByText('请输入账户名称')).toBeNull();

    await fireEvent.changeText(screen.getByPlaceholderText('0'), '1.234');
    await fireEvent.press(screen.getByLabelText('保存账户'));
    expect(screen.getByText('初始余额格式不正确')).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
    expect(listAccounts(db)).toHaveLength(0);

    await fireEvent.changeText(screen.getByPlaceholderText('0'), '12.34');
    expect(screen.queryByText('初始余额格式不正确')).toBeNull();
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

  it('id 为数组形式时也能进入编辑模式', async () => {
    const { db } = await createTestDb();
    const account = createAccount(db, { name: '钱包', type: 'cash', initialBalance: 0 });
    mockParams = { id: [account.id] };

    await render(
      <DbProvider db={db}>
        <AccountEditScreen />
      </DbProvider>,
    );

    expect(screen.getByDisplayValue('钱包')).toBeTruthy();
    expect(mockScreenOptions?.title).toBe('编辑账户');
  });

  it('id 对应的账户不存在时显示错误状态而不是进入新建模式', async () => {
    const { db } = await createTestDb();
    mockParams = { id: 'missing-account' };

    await render(
      <DbProvider db={db}>
        <AccountEditScreen />
      </DbProvider>,
    );

    expect(screen.getByText('账户不存在')).toBeTruthy();
    expect(screen.queryByLabelText('保存账户')).toBeNull();
    expect(mockScreenOptions?.title).toBe('编辑账户');
  });

  it('标题随模式变化：新建为「新增账户」，编辑为「编辑账户」', async () => {
    const { db } = await createTestDb();
    const first = await render(
      <DbProvider db={db}>
        <AccountEditScreen />
      </DbProvider>,
    );
    expect(mockScreenOptions?.title).toBe('新增账户');
    await first.unmount();

    const account = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    mockParams = { id: account.id };
    await render(
      <DbProvider db={db}>
        <AccountEditScreen />
      </DbProvider>,
    );
    expect(mockScreenOptions?.title).toBe('编辑账户');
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
  });

  it('已归档账户显示「恢复账户」按钮，确认后恢复并返回', async () => {
    const { db } = await createTestDb();
    const account = createAccount(db, { name: '旧卡', type: 'debit', initialBalance: 0 });
    setAccountArchived(db, account.id, true);
    mockParams = { id: account.id };
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((_title, _msg, buttons) => {
      const confirm = buttons?.find((b) => b.style !== 'cancel');
      confirm?.onPress?.();
    });

    await render(
      <DbProvider db={db}>
        <AccountEditScreen />
      </DbProvider>,
    );

    expect(screen.queryByLabelText('归档账户')).toBeNull();
    await fireEvent.press(screen.getByLabelText('恢复账户'));

    expect(alertSpy).toHaveBeenCalledWith(
      '恢复账户？',
      expect.any(String),
      expect.any(Array),
    );
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(getAccount(db, account.id)?.archived).toBe(false);
    expect(listAccounts(db)).toHaveLength(1);
  });

  it('归档确认回调被重复触发时只执行一次且不抛错', async () => {
    const { db } = await createTestDb();
    const account = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    mockParams = { id: account.id };
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((_title, _msg, buttons) => {
      const confirm = buttons?.find((b) => b.style !== 'cancel');
      confirm?.onPress?.();
      confirm?.onPress?.();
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
  });

  it('保存写入失败时显示错误并允许重试', async () => {
    const { db } = await createTestDb();
    const createSpy = jest.spyOn(accountsRepo, 'createAccount').mockImplementation(() => {
      throw new Error('写入失败');
    });

    await render(
      <DbProvider db={db}>
        <AccountEditScreen />
      </DbProvider>,
    );

    await fireEvent.changeText(screen.getByPlaceholderText('例如：招商银行储蓄卡'), '现金');
    await fireEvent.press(screen.getByLabelText('保存账户'));
    expect(screen.getByText('写入失败')).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
    expect(listAccounts(db)).toHaveLength(0);

    createSpy.mockRestore();
    await fireEvent.press(screen.getByLabelText('保存账户'));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(listAccounts(db)).toHaveLength(1);
  });

  it('归档失败时显示错误、保留账户并允许重试', async () => {
    const { db } = await createTestDb();
    const account = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    mockParams = { id: account.id };
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((_title, _msg, buttons) => {
      buttons?.find((b) => b.style === 'destructive')?.onPress?.();
    });
    const archiveSpy = jest.spyOn(accountsRepo, 'setAccountArchived').mockImplementation(() => {
      throw new Error('归档失败啦');
    });

    await render(
      <DbProvider db={db}>
        <AccountEditScreen />
      </DbProvider>,
    );

    await fireEvent.press(screen.getByLabelText('归档账户'));
    expect(screen.getByText('归档失败啦')).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
    expect(getAccount(db, account.id)?.archived).toBe(false);

    archiveSpy.mockRestore();
    await fireEvent.press(screen.getByLabelText('归档账户'));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(getAccount(db, account.id)?.archived).toBe(true);
    alertSpy.mockRestore();
  });
  it('账户类型选项暴露按钮角色与选中态', async () => {
    const { db } = await createTestDb();

    await render(
      <DbProvider db={db}>
        <AccountEditScreen />
      </DbProvider>,
    );

    expect(screen.getByRole('button', { name: /现金/, selected: true })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: /信用卡/ }));
    expect(screen.getByRole('button', { name: /信用卡/, selected: true })).toBeTruthy();
    expect(screen.getByRole('button', { name: /现金/, selected: false })).toBeTruthy();
  });
});
