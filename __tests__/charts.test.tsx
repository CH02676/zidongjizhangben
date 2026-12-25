import { render, screen } from '@testing-library/react-native';
import { TrendBarChart } from '../src/components/charts/TrendBarChart';
import { CategoryPieChart } from '../src/components/charts/CategoryPieChart';

jest.mock('react-native-gifted-charts', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return {
    BarChart: (props: { data: { value: number; label: string }[] }) =>
      React.createElement(Text, { testID: 'bar-chart' }, JSON.stringify(props.data)),
    PieChart: (props: { data: { value: number; color: string }[] }) =>
      React.createElement(Text, { testID: 'pie-chart' }, JSON.stringify(props.data)),
  };
});

describe('图表组件', () => {
  it('TrendBarChart 把数据传给 BarChart', async () => {
    await render(<TrendBarChart data={[{ value: 25, label: '1月' }]} />);
    expect(screen.getByTestId('bar-chart').props.children).toBe(JSON.stringify([{ value: 25, label: '1月' }]));
  });

  it('CategoryPieChart 把占比数据传给 PieChart', async () => {
    await render(<CategoryPieChart slices={[{ value: 30, color: '#F76808', text: '60%', name: '餐饮', percent: 60 }]} />);
    const pie = JSON.parse(screen.getByTestId('pie-chart').props.children);
    expect(pie[0]).toEqual({ value: 30, color: '#F76808', text: '60%' });
  });
});
