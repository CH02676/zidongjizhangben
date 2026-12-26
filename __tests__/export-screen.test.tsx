import { Alert } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import ExportScreen from '../src/app/export';
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { createTransaction, listTransactionsByRange } from '../src/db/repositories/transactions';
import { createBackup, parseBackup, BACKUP_VERSION } from '../src/features/backup/backup';
import * as files from '../src/lib/files';
import { monthKeyOf, toLocalIso } from '../src/lib/date';
import { useLedgerStore } from '../src/stores/ledger';
import { createTestDb } from './helpers/testDb';

jest.mock('../src/lib/files', () => ({
  writeAndShareText: jest.fn(),
  pickTextFile: jest.fn(),
}));

const mockWrite = files.writeAndShareText as jest.Mock;
const mockPick = files.pickTextFile as jest.Mock;

async function setup() {
  const { db } = await createTestDb();
  const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
  const food = createCategory(db, { name: '餐饮', kind: 'expense' });
  createTransaction(db, {
    type: 'expense', amount: 1250, categoryId: food.id, accountId: cash.id, toAccountId: null,
    occurredAt: `${monthKeyOf(toLocalIso(new Date()))}-10T12:00:00`, note: '午饭', merchant: '美团', source: 'manual',
  });
  return { db, cash, food };
}

describe('导出与备份页', () => {
  beforeEach(() => {
    mockWrite.mockReset().mockResolvedValue({ uri: 'file:///cache/x', shared: true });
    mockPick.mockReset().mockResolvedValue(null);
    useLedgerStore.setState({ revision: 0 });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('导出本月与全部流水 CSV', async () => {
    const { db } = await setup();
    const month = monthKeyOf(toLocalIso(new Date()));
    await render(<DbProvider db={db}><ExportScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('导出本月 CSV'));
    await waitFor(() => expect(mockWrite).toHaveBeenCalledTimes(1));
    expect(mockWrite.mock.calls[0][0]).toBe(`jishib-transactions-${month}.csv`);
    expect(mockWrite.mock.calls[0][1]).toContain('美团');
    expect(mockWrite.mock.calls[0][2]).toBe('text/csv');
    expect(await screen.findByText(`已生成 jishib-transactions-${month}.csv（1 笔流水）`)).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('导出全部流水 CSV'));
    await waitFor(() => expect(mockWrite).toHaveBeenCalledTimes(2));
    expect(mockWrite.mock.calls[1][0]).toBe('jishib-transactions-all.csv');
    expect(await screen.findByText('已生成 jishib-transactions-all.csv（1 笔流水）')).toBeTruthy();
  });

  it('导出完整备份文件，内容可被解析', async () => {
    const { db } = await setup();
    await render(<DbProvider db={db}><ExportScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('导出完整备份'));
    await waitFor(() => expect(mockWrite).toHaveBeenCalledTimes(1));
    const [filename, content, mime] = mockWrite.mock.calls[0];
    expect(filename).toMatch(/^jishib-backup-\d{4}-\d{2}-\d{2}-\d{4}\.json$/);
    expect(mime).toBe('application/json');
    const parsed = parseBackup(content);
    expect(parsed.data.transactions).toHaveLength(1);
    expect(parsed.data.accounts).toHaveLength(1);
    expect(await screen.findByText(/已生成 jishib-backup-/)).toBeTruthy();
  });

  it('选择备份文件、确认后恢复并提示结果', async () => {
    const { db, cash, food } = await setup();
    const backupText = JSON.stringify(createBackup(db));
    mockPick.mockResolvedValue({ name: 'backup.json', content: backupText });
    createTransaction(db, {
      type: 'expense', amount: 9999, categoryId: food.id, accountId: cash.id, toAccountId: null,
      occurredAt: '2026-12-27T10:00:00', note: '额外', source: 'manual',
    });
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((_title, _msg, buttons) => {
      buttons?.find((b) => b.style === 'destructive')?.onPress?.();
    });
    await render(<DbProvider db={db}><ExportScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('从备份恢复'));
    await waitFor(() => expect(alertSpy).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/恢复完成：1 笔流水/)).toBeTruthy();
    expect(listTransactionsByRange(db, '2000-01-01T00:00:00', '2100-01-01T00:00:00')).toHaveLength(1);
    expect(useLedgerStore.getState().revision).toBe(1);
  });

  it('备份版本不兼容或取消选择时不恢复', async () => {
    const { db } = await setup();
    const backup = { ...createBackup(db), version: BACKUP_VERSION + 1 };
    mockPick.mockResolvedValue({ name: 'backup.json', content: JSON.stringify(backup) });
    const alertSpy = jest.spyOn(Alert, 'alert');
    await render(<DbProvider db={db}><ExportScreen /></DbProvider>);
    await fireEvent.press(screen.getByLabelText('从备份恢复'));
    expect(await screen.findByText('备份文件版本过新，请更新应用后再恢复')).toBeTruthy();
    expect(alertSpy).not.toHaveBeenCalled();

    mockPick.mockResolvedValue(null);
    await fireEvent.press(screen.getByLabelText('从备份恢复'));
    await waitFor(() => expect(mockPick).toHaveBeenCalledTimes(2));
    expect(alertSpy).not.toHaveBeenCalled();
  });
});
