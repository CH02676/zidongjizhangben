import { PieChart } from 'react-native-gifted-charts';
import type { PieSlice } from '@/features/stats/chartData';

export function CategoryPieChart({ slices, radius = 80 }: { slices: PieSlice[]; radius?: number }) {
  const data = slices.map((s) => ({ value: s.value, color: s.color, text: s.text }));
  return <PieChart data={data} donut radius={radius} innerRadius={radius * 0.58} showText={false} />;
}
