import { Tabs } from 'expo-router';
import { Text } from 'react-native';
import { colors } from '@/theme/tokens';

function TabIcon({ emoji }: { emoji: string }) {
  return <Text style={{ fontSize: 20 }}>{emoji}</Text>;
}

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textSecondary,
        tabBarStyle: { backgroundColor: colors.card },
      }}
    >
      <Tabs.Screen name="index" options={{ title: '账单', tabBarIcon: () => <TabIcon emoji="📒" /> }} />
      <Tabs.Screen name="stats" options={{ title: '统计', tabBarIcon: () => <TabIcon emoji="📊" /> }} />
      <Tabs.Screen name="budget" options={{ title: '预算', tabBarIcon: () => <TabIcon emoji="🎯" /> }} />
      <Tabs.Screen name="mine" options={{ title: '我的', tabBarIcon: () => <TabIcon emoji="👤" /> }} />
    </Tabs>
  );
}
