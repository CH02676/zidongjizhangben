import { Alert } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import EntryScreen from '../src/app/entry';
import { createAccount, setAccountArchived } from '../src/db/repositories/accounts';
import { createCategory, setCategoryArchived } from '../src/db/repositories/categories';
import * as transactionsRepo from '../src/db/repositories/transactions';
import { createTransaction, listTransactionsByRange } from '../src/db/repositories/transactions';
import { triggerBudgetAlerts } from '../src/features/budget/trigger';
import { toLocalIso } from '../src/lib/date';
import { createTestDb } from './helpers/testDb';

const mockBack = jest.fn();
let mockParams: { id?: string } = {};

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), navigate: jest.fn(), back: mockBack }),
  useLocalSearchParams: () => mockParams,
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../src/features/budget/trigger', () => ({
  triggerBudgetAlerts: jest.fn().mockResolvedValue(0),
  DEFAULT_REMINDER_TIME: '20:00',
}));

const mockTriggerAlerts = triggerBudgetAlerts as jest.Mock;

function allTransactions(db: Parameters<typeof listTransactionsByRange>[0]) {
  return listTransactionsByRange(db, '0000-01-01T00:00:00', '9999-12-31T23:59:59');
}

describe('记一笔页', () => {
  beforeEach(() => {
    mockBack.mockClear();
    mockTriggerAlerts.mockClear();
    mockParams = {};
  });

  it('空金额保存时显示校验错误且不关闭页面', async () => {
    const { db } = await createTestDb();
    createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });

    await render(
      <DbProvider db={db}>
        <EntryScreen />
      </DbProvider>,
    );

    expect(screen.getByText('记一笔')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('保存'));

    expect(screen.getByText('请输入大于 0 的金额')).toBeTruthy();
    expect(screen.getByText('请选择分类')).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
    expect(allTransactions(db)).toHaveLength(0);
  });

  it('输入金额并选择分类后保存，写入流水并返回', async () => {
    const { db } = await createTestDb();
    createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    createCategory(db, { name: '餐饮', kind: 'expense' });

    await render(
      <DbProvider db={db}>
        <EntryScreen />
      </DbProvider>,
    );

    await fireEvent.press(screen.getByLabelText('2'));
    await fireEvent.press(screen.getByLabelText('5'));
    await fireEvent.press(screen.getByText('餐饮'));
    await fireEvent.press(screen.getByLabelText('保存'));

    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockTriggerAlerts).toHaveBeenCalledTimes(1);
    expect(mockTriggerAlerts).toHaveBeenCalledWith(expect.anything(), expect.stringMatching(/^\d{4}-\d{2}$/));
    const rows = allTransactions(db);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ type: 'expense', amount: 2500, accountName: '现金', categoryName: '餐饮' });
  });

  it('编辑模式预填金额与分类，保存后更新原记录', async () => {
    const { db } = await createTestDb();
    const account = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    const category = createCategory(db, { name: '餐饮', kind: 'expense' });
    const tx = createTransaction(db, {
      type: 'expense',
      amount: 1200,
      categoryId: category.id,
      accountId: account.id,
      toAccountId: null,
      occurredAt: toLocalIso(new Date()),
      note: '午饭',
    });
    mockParams = { id: tx.id };

    await render(
      <DbProvider db={db}>
        <EntryScreen />
      </DbProvider>,
    );

    expect(screen.getByText('编辑记录')).toBeTruthy();
    expect(screen.getByDisplayValue('午饭')).toBeTruthy();

    // 当前金额 12 → 追加 0 得到 120 元
    await fireEvent.press(screen.getByLabelText('0'));
    await fireEvent.press(screen.getByLabelText('保存'));

    expect(mockBack).toHaveBeenCalledTimes(1);
    const rows = allTransactions(db);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: tx.id, amount: 12000, note: '午饭' });
  });

  it('编辑模式确认删除后移除记录并返回', async () => {
    const { db } = await createTestDb();
    const account = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    const category = createCategory(db, { name: '餐饮', kind: 'expense' });
    const tx = createTransaction(db, {
      type: 'expense',
      amount: 800,
      categoryId: category.id,
      accountId: account.id,
      toAccountId: null,
      occurredAt: toLocalIso(new Date()),
      note: null,
    });
    mockParams = { id: tx.id };
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((_title, _msg, buttons) => {
      const destructive = buttons?.find((b) => b.style === 'destructive');
      destructive?.onPress?.();
    });

    await render(
      <DbProvider db={db}>
        <EntryScreen />
      </DbProvider>,
    );

    // 顶部删除按钮使用独立无障碍标签「删除记录」
    expect(screen.queryByLabelText('删除记录')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('删除记录'));

    expect(alertSpy).toHaveBeenCalled();
    expect(mockTriggerAlerts).toHaveBeenCalledTimes(1);
    expect(mockTriggerAlerts).toHaveBeenCalledWith(expect.anything(), expect.stringMatching(/^\d{4}-\d{2}$/));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(allTransactions(db)).toHaveLength(0);
    alertSpy.mockRestore();
  });

  it('新增模式不渲染可访问的删除记录按钮', async () => {
    const { db } = await createTestDb();
    createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });

    await render(
      <DbProvider db={db}>
        <EntryScreen />
      </DbProvider>,
    );

    expect(screen.queryByLabelText('删除记录')).toBeNull();
    expect(screen.queryByText('删除')).toBeNull();
  });

  it('编辑模式按整数分回填带小数的金额', async () => {
    const { db } = await createTestDb();
    const account = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    const category = createCategory(db, { name: '餐饮', kind: 'expense' });
    const tx = createTransaction(db, {
      type: 'expense',
      amount: 1205,
      categoryId: category.id,
      accountId: account.id,
      toAccountId: null,
      occurredAt: toLocalIso(new Date()),
      note: null,
    });
    mockParams = { id: tx.id };

    await render(
      <DbProvider db={db}>
        <EntryScreen />
      </DbProvider>,
    );

    expect(screen.getByDisplayValue('12.05')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('保存'));

    expect(mockBack).toHaveBeenCalledTimes(1);
    const rows = allTransactions(db);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: tx.id, amount: 1205 });
  });

  it('按键盘或切换账户后清除对应校验错误', async () => {
    const { db } = await createTestDb();
    createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    createAccount(db, { name: '微信', type: 'wechat', initialBalance: 0 });

    await render(
      <DbProvider db={db}>
        <EntryScreen />
      </DbProvider>,
    );

    // 空金额保存后同时出现金额与分类错误
    await fireEvent.press(screen.getByLabelText('保存'));
    expect(screen.getByText('请输入大于 0 的金额')).toBeTruthy();
    expect(screen.getByText('请选择分类')).toBeTruthy();
    // 按任意键清除金额错误，分类错误保留
    await fireEvent.press(screen.getByLabelText('5'));
    expect(screen.queryByText('请输入大于 0 的金额')).toBeNull();
    expect(screen.getByText('请选择分类')).toBeTruthy();

    // 转账：转出默认为「现金」，把转入也选为「现金」触发 toAccountId 错误
    await fireEvent.press(screen.getByText('转账'));
    await fireEvent.press(screen.getAllByText(/现金/)[1]);
    await fireEvent.press(screen.getByLabelText('保存'));
    expect(screen.getByText('转出和转入账户不能相同')).toBeTruthy();
    // 切换转出账户（微信）清除 accountId / toAccountId 错误
    await fireEvent.press(screen.getAllByText(/微信/)[0]);
    expect(screen.queryByText('转出和转入账户不能相同')).toBeNull();

    // 转入也选「微信」再次触发错误，再切换转入账户（现金）清除 toAccountId 错误
    await fireEvent.press(screen.getAllByText(/微信/)[1]);
    await fireEvent.press(screen.getByLabelText('保存'));
    expect(screen.getByText('转出和转入账户不能相同')).toBeTruthy();
    await fireEvent.press(screen.getAllByText(/现金/)[1]);
    expect(screen.queryByText('转出和转入账户不能相同')).toBeNull();
  });

  it('连续点击保存只写入一次', async () => {
    const { db } = await createTestDb();
    createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    createCategory(db, { name: '餐饮', kind: 'expense' });

    await render(
      <DbProvider db={db}>
        <EntryScreen />
      </DbProvider>,
    );

    await fireEvent.press(screen.getByLabelText('2'));
    await fireEvent.press(screen.getByText('餐饮'));
    const save = screen.getByLabelText('保存');
    await fireEvent.press(save);
    await fireEvent.press(save);

    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(allTransactions(db)).toHaveLength(1);
  });

  it('id 对应记录不存在时显示「记录不存在」与返回按钮，而不是进入新建模式', async () => {
    const { db } = await createTestDb();
    mockParams = { id: 'missing-transaction' };

    await render(
      <DbProvider db={db}>
        <EntryScreen />
      </DbProvider>,
    );

    expect(screen.getByText('记录不存在')).toBeTruthy();
    expect(screen.queryByLabelText('保存')).toBeNull();
    await fireEvent.press(screen.getByLabelText('返回'));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('编辑引用已归档账户与已隐藏分类的记录时显示标注并可正常保存', async () => {
    const { db } = await createTestDb();
    const account = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    const hiddenAccount = createAccount(db, { name: '闲置卡', type: 'debit', initialBalance: 0 });
    const parent = createCategory(db, { name: '餐饮', kind: 'expense' });
    const lunch = createCategory(db, { name: '午餐', kind: 'expense', parentId: parent.id });
    const hiddenCategory = createCategory(db, { name: '零食', kind: 'expense' });
    const tx = createTransaction(db, {
      type: 'expense',
      amount: 1500,
      categoryId: lunch.id,
      accountId: account.id,
      toAccountId: null,
      occurredAt: toLocalIso(new Date()),
      note: null,
    });
    setAccountArchived(db, account.id, true);
    setAccountArchived(db, hiddenAccount.id, true);
    setCategoryArchived(db, lunch.id, true);
    setCategoryArchived(db, hiddenCategory.id, true);
    mockParams = { id: tx.id };

    await render(
      <DbProvider db={db}>
        <EntryScreen />
      </DbProvider>,
    );

    expect(screen.getByText(/现金（已归档）/)).toBeTruthy();
    expect(screen.getByText(/午餐（已隐藏）/)).toBeTruthy();
    // 未被引用的已归档账户/分类不出现在可选项中
    expect(screen.queryByText(/闲置卡/)).toBeNull();
    expect(screen.queryByText(/零食/)).toBeNull();

    await fireEvent.press(screen.getByLabelText('保存'));
    expect(mockBack).toHaveBeenCalledTimes(1);
    const rows = allTransactions(db);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: tx.id, accountName: '现金', categoryName: '午餐', amount: 1500 });
  });

  it('保存写入失败时提示错误、保留页面并允许重试', async () => {
    const { db } = await createTestDb();
    createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    createCategory(db, { name: '餐饮', kind: 'expense' });
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const createSpy = jest.spyOn(transactionsRepo, 'createTransaction').mockImplementation(() => {
      throw new Error('磁盘已满');
    });

    await render(
      <DbProvider db={db}>
        <EntryScreen />
      </DbProvider>,
    );

    await fireEvent.press(screen.getByLabelText('2'));
    await fireEvent.press(screen.getByText('餐饮'));
    await fireEvent.press(screen.getByLabelText('保存'));

    expect(alertSpy).toHaveBeenCalledWith('保存失败', '磁盘已满');
    expect(screen.getByText('磁盘已满')).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
    expect(allTransactions(db)).toHaveLength(0);

    createSpy.mockRestore();
    await fireEvent.press(screen.getByLabelText('保存'));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(allTransactions(db)).toHaveLength(1);
    alertSpy.mockRestore();
  });

  it('删除失败时提示错误、保留记录并允许重试', async () => {
    const { db } = await createTestDb();
    const account = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    const category = createCategory(db, { name: '餐饮', kind: 'expense' });
    const tx = createTransaction(db, {
      type: 'expense', amount: 800, categoryId: category.id, accountId: account.id,
      toAccountId: null, occurredAt: toLocalIso(new Date()), note: null,
    });
    mockParams = { id: tx.id };
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((_title, _msg, buttons) => {
      buttons?.find((b) => b.style === 'destructive')?.onPress?.();
    });
    const deleteSpy = jest.spyOn(transactionsRepo, 'deleteTransaction').mockImplementation(() => {
      throw new Error('数据库被占用');
    });

    await render(
      <DbProvider db={db}>
        <EntryScreen />
      </DbProvider>,
    );

    await fireEvent.press(screen.getByLabelText('删除记录'));
    expect(alertSpy).toHaveBeenCalledWith('删除失败', '数据库被占用');
    expect(mockBack).not.toHaveBeenCalled();
    expect(allTransactions(db)).toHaveLength(1);

    deleteSpy.mockRestore();
    await fireEvent.press(screen.getByLabelText('删除记录'));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(allTransactions(db)).toHaveLength(0);
    alertSpy.mockRestore();
  });

  it('收入模式保存写入收入分类且 toAccountId 为空', async () => {
    const { db } = await createTestDb();
    const account = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    const salary = createCategory(db, { name: '工资', kind: 'income' });

    await render(
      <DbProvider db={db}>
        <EntryScreen />
      </DbProvider>,
    );

    await fireEvent.press(screen.getByText('收入'));
    await fireEvent.press(screen.getByLabelText('8'));
    await fireEvent.press(screen.getByLabelText('0'));
    await fireEvent.press(screen.getByText('工资'));
    await fireEvent.press(screen.getByLabelText('保存'));

    expect(mockBack).toHaveBeenCalledTimes(1);
    const rows = allTransactions(db);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      type: 'income', amount: 8000, accountId: account.id, categoryId: salary.id, toAccountId: null,
    });
  });

  it('转账模式保存写入转出与转入账户且分类为空', async () => {
    const { db } = await createTestDb();
    const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    const card = createAccount(db, { name: '银行卡', type: 'debit', initialBalance: 0 });
    createCategory(db, { name: '餐饮', kind: 'expense' });

    await render(
      <DbProvider db={db}>
        <EntryScreen />
      </DbProvider>,
    );

    await fireEvent.press(screen.getByText('转账'));
    await fireEvent.press(screen.getByLabelText('5'));
    await fireEvent.press(screen.getByLabelText('0'));
    // [0] 为转出账户，[1] 为转入账户
    await fireEvent.press(screen.getAllByText(/银行卡/)[1]);
    await fireEvent.press(screen.getByLabelText('保存'));

    expect(mockBack).toHaveBeenCalledTimes(1);
    const rows = allTransactions(db);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      type: 'transfer', amount: 5000, accountId: cash.id, toAccountId: card.id, categoryId: null,
    });
  });
  it('核心表单控件暴露按钮角色与选中态', async () => {
    const { db } = await createTestDb();
    createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
    createCategory(db, { name: '餐饮', kind: 'expense' });

    await render(
      <DbProvider db={db}>
        <EntryScreen />
      </DbProvider>,
    );

    expect(screen.getByRole('button', { name: '关闭' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /日期/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /现金/, selected: true })).toBeTruthy();
    expect(screen.getByRole('button', { name: /餐饮/, selected: false })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: /餐饮/ }));
    expect(screen.getByRole('button', { name: /餐饮/, selected: true })).toBeTruthy();
    expect(screen.getByRole('button', { name: '保存' })).toBeTruthy();
  });
});
