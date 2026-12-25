import type { CategoryStat, DailyPoint, MonthTrendPoint } from '../../db/repositories/stats';

export interface BarDatum {
  value: number;
  label: string;
}

/** 图表库入参使用「元」：这里把整数分换算成元（仅展示用，不回写数据库）。 */
export function toMonthlyBarData(points: MonthTrendPoint[], kind: 'income' | 'expense'): BarDatum[] {
  return points.map((p) => ({ value: p[kind] / 100, label: `${Number(p.month.slice(5, 7))}月` }));
}

export function toDailyBarData(points: DailyPoint[]): BarDatum[] {
  return points.map((p) => ({
    value: p.amount / 100,
    label: p.day === '1' || Number(p.day) % 5 === 0 ? p.day : '',
  }));
}

export interface PieSlice {
  value: number;
  color: string;
  text: string;
  name: string;
  percent: number;
}

export function toPieData(stats: CategoryStat[], maxSlices = 5): PieSlice[] {
  if (stats.length <= maxSlices) {
    return stats.map((s) => ({ value: s.amount / 100, color: s.color, text: `${s.percent}%`, name: s.name, percent: s.percent }));
  }
  const head = stats.slice(0, maxSlices - 1);
  const rest = stats.slice(maxSlices - 1);
  const restAmount = rest.reduce((sum, s) => sum + s.amount, 0);
  const restPercent = Math.round(rest.reduce((sum, s) => sum + s.percent, 0) * 10) / 10;
  return [
    ...head.map((s) => ({ value: s.amount / 100, color: s.color, text: `${s.percent}%`, name: s.name, percent: s.percent })),
    { value: restAmount / 100, color: '#6B7280', text: `${restPercent}%`, name: '其他', percent: restPercent },
  ];
}
