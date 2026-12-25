import { fireEvent, render, screen } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import StatsScreen from '../src/app/(tabs)/stats';
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { createTransaction } from '../src/db/repositories/transactions';
import { toLocalIso } from '../src/lib/date';
import { createTestDb } from './helpers/testDb';

const mockNavigate = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), navigate: mockNavigate, back: jest.fn() }),
  useFocusEffect: jest.fn(),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('react-native-gifted-charts', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return {
    BarChart: (props: { data: unknown }) => React.createElement(Text, { testID: 'bar-chart' }, JSON.stringify(props.data)),
    PieChart: (props: { data: unknown }) => React.createElement(Text, { testID: 'pie-chart' }, JSON.stringify(props.data)),
  };
});

async function setup() {
  const { db } = await createTestDb();
  const cash = createAccount(db, { name: '现金', type: 'cash', initialBalance: 0 });
  const food = createCategory(db, { name: '餐饮', kind: 'expense', icon: '🍜', color: '#F76808' });
  const lunch = createCategory(db, { name: '午餐', kind: 'expense', parentId: food.id });
  const transport = createCategory(db, { name: '交通', kind: 'expense', icon: '🚌', color: '#3B6CF6' });
  const now = toLocalIso(new Date());
  createTransaction(db, { type: 'expense', amount: 3000, categoryId: lunch.id, accountId: cash.id, toAccountId: null, occurredAt: now });
  createTransaction(db, { type: 'expense', amount: 1000, categoryId: transport.id, accountId: cash.id, toAccountId: null, occurredAt: now });
  return { db };
}

describe('统计页', () => {
  beforeEach(() => mockNavigate.mockClear());

  it('显示分类排行，点击分类跳转到下钻页并带参数', async () => {
    const { db } = await setup();
    await render(<DbProvider db={db}><StatsScreen /></DbProvider>);
    expect(screen.getByText('餐饮')).toBeTruthy();
    expect(screen.getByText('75%')).toBeTruthy();
    expect(screen.getByText('交通')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(/餐饮，75%/));
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    const arg = mockNavigate.mock.calls[0][0];
    expect(arg.pathname).toBe('/stats-detail');
    expect(arg.params.name).toBe('餐饮');
    expect(arg.params.startIso).toMatch(/^\d{4}-\d{2}-01T00:00:00$/);
  });

  it('月/年、支出/收入切换与期间切换', async () => {
    const { db } = await setup();
    await render(<DbProvider db={db}><StatsScreen /></DbProvider>);
    expect(screen.getByText('每日支出趋势')).toBeTruthy();
    expect(JSON.parse(screen.getByTestId('bar-chart').props.children).length).toBeGreaterThanOrEqual(28);
    await fireEvent.press(screen.getByText('年'));
    expect(screen.getByText('每月支出趋势')).toBeTruthy();
    expect(JSON.parse(screen.getByTestId('bar-chart').props.children)).toHaveLength(12);
    // 汇总卡也有「收入」文字，取最后一个（分类口径切换控件）
    const incomeLabels = screen.getAllByText('收入');
    await fireEvent.press(incomeLabels[incomeLabels.length - 1]);
    expect(screen.getByText('还没有数据')).toBeTruthy();
  });
});
