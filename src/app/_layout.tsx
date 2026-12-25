import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { useMigrations } from 'drizzle-orm/expo-sqlite/migrator';
import migrations from '../../drizzle/migrations';
import { db } from '@/db/client';
import { DbProvider } from '@/db/DbProvider';
import { ensureSeeded } from '@/db/seed';
import { colors } from '@/theme/tokens';

export default function RootLayout() {
  const { success, error } = useMigrations(db, migrations);
  const [seeded, setSeeded] = useState(false);
  const [seedError, setSeedError] = useState<Error | null>(null);

  useEffect(() => {
    if (!success) return;
    try {
      ensureSeeded(db);
      setSeeded(true);
    } catch (e) {
      setSeedError(e as Error);
    }
  }, [success]);

  const failure = error ?? seedError;
  if (failure) {
    return (
      <View style={styles.center}>
        <Text style={styles.error}>数据库初始化失败：{failure.message}</Text>
      </View>
    );
  }
  if (!success || !seeded) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return (
    <DbProvider db={db}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="entry" options={{ presentation: 'fullScreenModal' }} />
        <Stack.Screen name="accounts" options={{ presentation: 'modal', headerShown: true, title: '账户管理' }} />
        <Stack.Screen name="account-edit" options={{ presentation: 'modal', headerShown: true, title: '编辑账户' }} />
        <Stack.Screen name="categories" options={{ presentation: 'modal', headerShown: true, title: '分类管理' }} />
        <Stack.Screen name="category-edit" options={{ presentation: 'modal', headerShown: true, title: '编辑分类' }} />
      </Stack>
    </DbProvider>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg, padding: 24 },
  error: { fontSize: 14, color: colors.danger, textAlign: 'center' },
});
