import { Alert } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import EntryScreen from '../src/app/entry';
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { createTransaction, listTransactionsByRange } from '../src/db/repositories/transactions';
import { toLocalIso } from '../src/lib/date';
import { createTestDb } from './helpers/testDb';

const mockBack = jest.fn();
let mockParams: { id?: string } = {};

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: mockBack }),
  useLocalSearchParams: () => mockParams,
}));

function allTransactions(db: Parameters<typeof listTransactionsByRange>[0]) {
  return listTransactionsByRange(db, '0000-01-01T00:00:00', '9999-12-31T23:59:59');
}

describe('记一笔页', () => {
  beforeEach(() => {
    mockBack.mockClear();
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

    // 顶部「删除」按钮与键盘退格共享无障碍标签「删除」，这里按可见文字定位顶部按钮
    await fireEvent.press(screen.getByText('删除'));

    expect(alertSpy).toHaveBeenCalled();
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(allTransactions(db)).toHaveLength(0);
    alertSpy.mockRestore();
  });
});
