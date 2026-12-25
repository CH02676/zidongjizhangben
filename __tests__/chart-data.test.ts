import { toDailyBarData, toMonthlyBarData, toPieData } from '../src/features/stats/chartData';

describe('chartData', () => {
  it('月度柱状图：分转元，标签为 N月', () => {
    const data = toMonthlyBarData(
      Array.from({ length: 12 }, (_, i) => ({ month: `2026-${String(i + 1).padStart(2, '0')}`, income: 0, expense: (i + 1) * 100 })),
      'expense',
    );
    expect(data).toHaveLength(12);
    expect(data[0]).toEqual({ value: 1, label: '1月' });
    expect(data[11]).toEqual({ value: 12, label: '12月' });
  });

  it('收入口径', () => {
    expect(toMonthlyBarData([{ month: '2026-01', income: 2550, expense: 0 }], 'income')[0]).toEqual({ value: 25.5, label: '1月' });
  });

  it('每日柱状图：只在 1 号和 5 的倍数给标签', () => {
    const data = toDailyBarData(Array.from({ length: 7 }, (_, i) => ({ day: String(i + 1), amount: 100 })));
    expect(data.map((d) => d.label)).toEqual(['1', '', '', '', '5', '', '']);
    expect(data[0].value).toBe(1);
  });

  it('分类饼图：不超过上限时全部保留', () => {
    const slices = toPieData([
      { categoryId: 'a', name: '餐饮', icon: '🍜', color: '#F76808', amount: 3000, percent: 60 },
      { categoryId: 'b', name: '交通', icon: '🚌', color: '#3B6CF6', amount: 2000, percent: 40 },
    ]);
    expect(slices).toEqual([
      { value: 30, color: '#F76808', text: '60%', name: '餐饮', percent: 60 },
      { value: 20, color: '#3B6CF6', text: '40%', name: '交通', percent: 40 },
    ]);
  });

  it('分类饼图：超过上限时末尾合并为其他', () => {
    const stats = ['A', 'B', 'C', 'D', 'E', 'F'].map((name, i) => ({
      categoryId: name, name, icon: '📦', color: '#111111', amount: (6 - i) * 1000, percent: (6 - i) * 100 / 21,
    }));
    const slices = toPieData(stats, 4);
    expect(slices).toHaveLength(4);
    expect(slices.slice(0, 3).map((s) => s.name)).toEqual(['A', 'B', 'C']);
    expect(slices[3]).toMatchObject({ name: '其他', color: '#6B7280', value: 60 });
    expect(slices[3].percent).toBeCloseTo((3 + 2 + 1) * 100 / 21, 0);
  });
});
