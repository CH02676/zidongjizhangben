import { BarChart } from 'react-native-gifted-charts';
import type { BarDatum } from '@/features/stats/chartData';
import { colors } from '@/theme/tokens';

export function TrendBarChart({ data, color = colors.primary, height = 170 }: { data: BarDatum[]; color?: string; height?: number }) {
  const count = Math.max(data.length, 1);
  const spacing = count > 20 ? 1 : 8;
  const barWidth = Math.max(3, Math.floor((260 - (count - 1) * spacing) / count));
  return (
    <BarChart
      data={data}
      width={280}
      height={height}
      barWidth={barWidth}
      spacing={spacing}
      initialSpacing={6}
      frontColor={color}
      barBorderRadius={4}
      noOfSections={3}
      yAxisThickness={0}
      xAxisThickness={1}
      xAxisColor={colors.border}
      yAxisTextStyle={{ color: colors.textSecondary, fontSize: 10 }}
      xAxisLabelTextStyle={{ color: colors.textSecondary, fontSize: 10 }}
      rulesColor={colors.border}
      disablePress
    />
  );
}
