import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useDb } from '@/db/DbProvider';
import { createBackup, parseBackup, restoreBackup, summarizeBackup, type BackupFile } from '@/features/backup/backup';
import { exportTransactionsCsv } from '@/features/export/exportTransactions';
import { formatMonthTitle, monthKeyOf, toLocalIso } from '@/lib/date';
import { errorMessage } from '@/lib/errors';
import { pickTextFile, writeAndShareText } from '@/lib/files';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

function backupFilename(): string {
  const now = toLocalIso(new Date());
  return `jishib-backup-${now.slice(0, 10)}-${now.slice(11, 16).replace(':', '')}.json`;
}

export default function ExportScreen() {
  const db = useDb();
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [currentMonth] = useState(() => monthKeyOf(toLocalIso(new Date())));

  const onExportCsv = async (month: string | null) => {
    if (busy) return;
    setBusy(true);
    setMessage('');
    setError('');
    let result: ReturnType<typeof exportTransactionsCsv> | null = null;
    let failure: unknown = null;
    try {
      result = exportTransactionsCsv(db, { month });
    } catch (e) {
      failure = e;
    }
    if (failure) {
      setBusy(false);
      setError(errorMessage(failure, '导出失败，请重试'));
      return;
    }
    if (!result) {
      setBusy(false);
      return;
    }
    if (result.count === 0) {
      setBusy(false);
      setMessage('该范围内没有可导出的流水');
      return;
    }
    let shareFailure: unknown = null;
    try {
      await writeAndShareText(result.filename, result.csv, 'text/csv', '导出流水 CSV');
    } catch (e) {
      shareFailure = e;
    }
    setBusy(false);
    if (shareFailure) {
      setError(errorMessage(shareFailure, '导出失败，请重试'));
      return;
    }
    setMessage(`已生成 ${result.filename}（${result.count} 笔流水）`);
  };

  const onExportBackup = async () => {
    if (busy) return;
    setBusy(true);
    setMessage('');
    setError('');
    let summaryText = '';
    let filename = '';
    let failure: unknown = null;
    try {
      const backup = createBackup(db);
      const summary = summarizeBackup(backup);
      filename = backupFilename();
      await writeAndShareText(filename, JSON.stringify(backup, null, 2), 'application/json', '导出备份');
      summaryText = `${summary.transactions} 笔流水、${summary.accounts} 个账户、${summary.categories} 个分类、${summary.budgets} 条预算、${summary.recurringRules} 条周期规则`;
    } catch (e) {
      failure = e;
    }
    setBusy(false);
    if (failure) {
      setError(errorMessage(failure, '导出备份失败，请重试'));
      return;
    }
    setMessage(`已生成 ${filename}（${summaryText}）`);
  };

  const restore = (backup: BackupFile) => {
    let summaryText = '';
    let failure: unknown = null;
    try {
      const summary = restoreBackup(db, backup);
      summaryText = `恢复完成：${summary.transactions} 笔流水、${summary.accounts} 个账户、${summary.categories} 个分类、${summary.budgets} 条预算、${summary.recurringRules} 条周期规则`;
    } catch (e) {
      failure = e;
    }
    if (failure) {
      setMessage('');
      setError(errorMessage(failure, '恢复失败，原数据未改动'));
      return;
    }
    bumpRevision();
    setError('');
    setMessage(summaryText);
  };

  const onRestoreBackup = async () => {
    if (busy) return;
    setBusy(true);
    setMessage('');
    setError('');
    let picked: Awaited<ReturnType<typeof pickTextFile>> = null;
    let backup: BackupFile | null = null;
    let failure: unknown = null;
    try {
      picked = await pickTextFile();
    } catch (e) {
      failure = e;
    }
    if (failure) {
      setBusy(false);
      setError(errorMessage(failure, '无法读取备份文件'));
      return;
    }
    if (!picked) {
      setBusy(false);
      return;
    }
    try {
      backup = parseBackup(picked.content);
    } catch (e) {
      failure = e;
    }
    setBusy(false);
    if (failure) {
      setError(errorMessage(failure, '无法读取备份文件'));
      return;
    }
    if (!backup) return;
    const parsed = backup;
    Alert.alert(
      '从备份恢复？',
      `将用备份（${parsed.exportedAt.replace('T', ' ')}）覆盖当前全部数据，此操作不可撤销。`,
      [
        { text: '取消', style: 'cancel' },
        { text: '恢复', style: 'destructive', onPress: () => restore(parsed) },
      ],
    );
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      {message ? <Text style={styles.message}>{message}</Text> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}

      <View style={styles.card}>
        <Text style={styles.cardTitle}>导出流水 CSV</Text>
        <Text style={styles.hint}>导出后可通过系统分享保存到文件或发送到其它应用；包含全部流水的解析结果，不含通知原文。</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="导出本月 CSV"
          disabled={busy}
          style={[styles.primaryBtn, busy && styles.btnDisabled]}
          onPress={() => { void onExportCsv(currentMonth); }}
        >
          <Text style={styles.primaryText}>{`导出本月 CSV（${formatMonthTitle(currentMonth)}）`}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="导出全部流水 CSV"
          disabled={busy}
          style={[styles.secondaryBtn, busy && styles.btnDisabled]}
          onPress={() => { void onExportCsv(null); }}
        >
          <Text style={styles.secondaryText}>导出全部流水 CSV</Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>完整备份</Text>
        <Text style={styles.hint}>备份包含账户、分类、流水、预算、周期账单规则、自动记账规则、待确认与设置，仅保存在你选择的本地位置，不联网。</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="导出完整备份"
          disabled={busy}
          style={[styles.primaryBtn, busy && styles.btnDisabled]}
          onPress={() => { void onExportBackup(); }}
        >
          <Text style={styles.primaryText}>导出完整备份</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="从备份恢复"
          disabled={busy}
          style={[styles.dangerBtn, busy && styles.btnDisabled]}
          onPress={() => { void onRestoreBackup(); }}
        >
          <Text style={styles.dangerText}>从备份恢复</Text>
        </Pressable>
        <Text style={styles.hint}>恢复会用备份内容整体替换当前数据，请先确认备份文件来源可靠。</Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xl },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm },
  cardTitle: { fontSize: 16, fontWeight: '600', color: colors.text },
  hint: { fontSize: 12, color: colors.textSecondary, lineHeight: 18 },
  primaryBtn: { marginTop: spacing.xs, paddingVertical: spacing.md, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: 'center' },
  primaryText: { fontSize: 14, fontWeight: '600', color: '#FFFFFF' },
  secondaryBtn: { paddingVertical: spacing.md, borderRadius: radius.full, backgroundColor: colors.bg, alignItems: 'center' },
  secondaryText: { fontSize: 14, fontWeight: '600', color: colors.text },
  dangerBtn: { marginTop: spacing.xs, paddingVertical: spacing.md, borderRadius: radius.full, backgroundColor: colors.bg, alignItems: 'center' },
  dangerText: { fontSize: 14, fontWeight: '600', color: colors.danger },
  btnDisabled: { opacity: 0.5 },
  message: { fontSize: 13, color: colors.income },
  error: { fontSize: 13, color: colors.danger },
});
