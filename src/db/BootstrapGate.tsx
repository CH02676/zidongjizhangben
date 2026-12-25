import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useMigrations } from 'drizzle-orm/expo-sqlite/migrator';
import type { AppDb } from './types';
import { errorMessage } from '@/lib/errors';
import { colors, radius, spacing } from '@/theme/tokens';

interface MigrationConfig {
  journal: {
    entries: { idx: number; when: number; tag: string; breakpoints: boolean }[];
  };
  migrations: Record<string, string>;
}

export interface BootstrapGateProps {
  db: AppDb;
  migrations: MigrationConfig;
  seed: (db: AppDb) => unknown;
  children: ReactNode;
}

interface InnerProps extends BootstrapGateProps {
  onRetry: () => void;
}

function BootstrapGateInner({ db, migrations, seed, onRetry, children }: InnerProps) {
  const { success, error } = useMigrations(db, migrations);
  const [seeded, setSeeded] = useState(false);
  const [seedError, setSeedError] = useState<Error | null>(null);

  useEffect(() => {
    if (!success) return;
    try {
      seed(db);
      setSeeded(true);
    } catch (e) {
      setSeedError(e instanceof Error ? e : new Error(errorMessage(e)));
    }
  }, [success, db, seed]);

  const failure = error ?? seedError;
  if (failure) {
    return (
      <View style={styles.center}>
        <Text accessibilityRole="alert" style={styles.error}>数据库初始化失败：{errorMessage(failure, '未知错误')}</Text>
        <Pressable accessibilityRole="button" style={styles.retryBtn} onPress={onRetry}>
          <Text style={styles.retryText}>重试</Text>
        </Pressable>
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
  return <>{children}</>;
}

/**
 * 数据库启动门禁：先跑迁移再执行种子，成功后渲染子节点。
 * useMigrations 没有重试 API，因此「重试」通过给内部组件换 key 重新挂载来实现。
 */
export function BootstrapGate(props: BootstrapGateProps) {
  const [attempt, setAttempt] = useState(0);
  return <BootstrapGateInner key={attempt} {...props} onRetry={() => setAttempt((n) => n + 1)} />;
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg, padding: spacing.xl, gap: spacing.md },
  error: { fontSize: 14, color: colors.danger, textAlign: 'center' },
  retryBtn: { paddingHorizontal: spacing.xl, paddingVertical: spacing.sm, borderRadius: radius.full, backgroundColor: colors.primary },
  retryText: { fontSize: 14, fontWeight: '600', color: '#FFFFFF' },
});
