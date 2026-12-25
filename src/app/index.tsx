import { StyleSheet, Text, View } from 'react-native';
import { readAutoEntryStatus } from '@/lib/auto-entry';

export default function Index() {
  const status = readAutoEntryStatus();
  return (
    <View style={styles.container}>
      <Text style={styles.title}>记账本</Text>
      <Text style={styles.button}>记第一笔</Text>
      <Text style={styles.status}>
        自动记账模块：{status.loaded ? '已加载' : '未加载'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, backgroundColor: '#F6F7F9' },
  title: { fontSize: 28, fontWeight: '700', color: '#1A1D21' },
  button: { fontSize: 16, color: '#3B6CF6' },
  status: { fontSize: 12, color: '#6B7280' },
});
