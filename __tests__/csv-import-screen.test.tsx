import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import CsvImportScreen from '../src/app/csv-import';
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { listTransactionsByRange } from '../src/db/repositories/transactions';
import * as files from '../src/lib/files';
import { useLedgerStore } from '../src/stores/ledger';
import { createTestDb } from './helpers/testDb';

jest.mock('../src/lib/files', () => ({
  pickTextFile: jest.fn(),
}));

const mockPick = files.pickTextFile as jest.Mock;

const WECHAT_CSV = `交易时间,交易类型,交易对方,商品,收/支,金额(元),支付方式,当前状态,交易单号,商户单号,备注
2026-12-26 12:30:00,商户消费,美团,午饭,支出,¥12.50,零钱,支付成功,4200001,10001,/
2026-12-25 09:00:00,微信红包,李四,/,收入,¥66.00,零钱,已存入零钱,4200002,10002,新年
`;

async function setup(seedCategories = true) {
  const { db } = await createTestDb();
  const wechat = createAccount(db, { name: '微信零钱', type: 'wechat', initialBalance: 0 });
  const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
  if (seedCategories) {
    createCategory(db, { name: '其他', kind: 'expense' });
    createCategory(db, { name: '其他收入', kind: 'income' });
  }
  return { db, wechat, cash };
}

describe('CSV 导入页', () => {
  beforeEach(() => {
    mockPick.mockReset().mockResolvedValue(null);
    useLedgerStore.setState({ revision: 0 });
  });

  it('选择微信账单后展示摘要、选择账户并导入；重复导入计为重复', async () => {
    const { db, wechat, cash } = await setup();
    mockPick.mockResolvedValue({ name: '微信支付账单.csv', content: WECHAT_CSV });
    await render(<DbProvider db={db}><CsvImportScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('选择账单 CSV'));
    expect(await screen.findByText('识别为微信支付账单')).toBeTruthy();
    expect(screen.getByText('可导入 2 条，跳过 0 条，解析失败 0 条')).toBeTruthy();
    expect(screen.getByText('已选择：微信支付账单.csv')).toBeTruthy();
    expect(screen.getByLabelText('导入账户：微信零钱')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('导入账户：现金'));
    await fireEvent.press(screen.getByLabelText('开始导入'));
    expect(await screen.findByText('导入完成：新增 2 笔，重复 0 笔，失败 0 笔，跳过 0 笔')).toBeTruthy();
    const txs = listTransactionsByRange(db, '2026-12-01T00:00:00', '2027-01-01T00:00:00');
    expect(txs).toHaveLength(2);
    expect(txs.every((t) => t.source === 'csv' && t.accountId === cash.id)).toBe(true);
    expect(useLedgerStore.getState().revision).toBe(1);

    await fireEvent.press(screen.getByLabelText('开始导入'));
    expect(await screen.findByText('导入完成：新增 0 笔，重复 2 笔，失败 0 笔，跳过 0 笔')).toBeTruthy();
    expect(listTransactionsByRange(db, '2026-12-01T00:00:00', '2027-01-01T00:00:00')).toHaveLength(2);
  });

  it('无法识别的文件显示解析错误', async () => {
    const { db } = await setup();
    mockPick.mockResolvedValue({ name: 'bad.csv', content: '日期,金额\n2026-12-26,10' });
    await render(<DbProvider db={db}><CsvImportScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('选择账单 CSV'));
    expect(await screen.findByText('无法识别的账单格式，请选择微信或支付宝导出的 CSV 账单')).toBeTruthy();
    expect(screen.queryByLabelText('开始导入')).toBeNull();
  });

  it('没有账户时提示先创建账户且不能导入', async () => {
    const { db } = await createTestDb();
    createCategory(db, { name: '其他', kind: 'expense' });
    mockPick.mockResolvedValue({ name: '微信支付账单.csv', content: WECHAT_CSV });
    await render(<DbProvider db={db}><CsvImportScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('选择账单 CSV'));
    expect(await screen.findByText('请先在「账户管理」中创建账户')).toBeTruthy();
    expect(screen.getByLabelText('开始导入').props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('取消选择文件不显示解析结果', async () => {
    const { db } = await setup();
    await render(<DbProvider db={db}><CsvImportScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('选择账单 CSV'));
    await waitFor(() => expect(mockPick).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(/识别为/)).toBeNull();
  });
});
