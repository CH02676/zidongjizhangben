import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useDb } from '@/db/DbProvider';
import { listAccounts } from '@/db/repositories/accounts';
import { importParsedBill, type CsvImportReport } from '@/features/csv-import/import';
import { parseBillCsv, type CsvBillSource, type ParsedBill } from '@/features/csv-import/parse';
import { errorMessage } from '@/lib/errors';
import { pickTextFile } from '@/lib/files';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

function sourceTitle(source: CsvBillSource): string {
  return source === 'wechat' ? '微信支付账单' : '支付宝账单';
}

function defaultAccountIdFor(source: CsvBillSource, accountIds: string[], accountTypeById: Map<string, string>): string | null {
  const preferred = accountIds.find((id) => accountTypeById.get(id) === source);
  return preferred ?? accountIds[0] ?? null;
}

export default function CsvImportScreen() {
  const db = useDb();
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const [busy, setBusy] = useState(false);
  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState<ParsedBill | null>(null);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [report, setReport] = useState<CsvImportReport | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const accounts = listAccounts(db);

  const onPick = async () => {
    if (busy) return;
    setBusy(true);
    setMessage('');
    setError('');
    setReport(null);
    let picked: Awaited<ReturnType<typeof pickTextFile>> = null;
    let parsedBill: ParsedBill | null = null;
    let failure: unknown = null;
    try {
      picked = await pickTextFile();
    } catch (e) {
      failure = e;
    }
    if (failure) {
      setBusy(false);
      setFileName('');
      setParsed(null);
      setError(errorMessage(failure, '账单解析失败'));
      return;
    }
    if (!picked) {
      setBusy(false);
      return;
    }
    try {
      parsedBill = parseBillCsv(picked.content);
    } catch (e) {
      failure = e;
    }
    setBusy(false);
    if (failure) {
      setFileName('');
      setParsed(null);
      setError(errorMessage(failure, '账单解析失败'));
      return;
    }
    if (!parsedBill) return;
    const typeById = new Map(accounts.map((a) => [a.id, a.type]));
    setFileName(picked.name);
    setParsed(parsedBill);
    setAccountId(defaultAccountIdFor(parsedBill.source, accounts.map((a) => a.id), typeById));
  };

  const onImport = () => {
    if (busy || !parsed || !accountId) return;
    setBusy(true);
    setMessage('');
    setError('');
    let result: CsvImportReport | null = null;
    let failure: unknown = null;
    try {
      result = importParsedBill(db, parsed, accountId);
    } catch (e) {
      failure = e;
    }
    setBusy(false);
    if (failure) {
      setError(errorMessage(failure, '导入失败，请重试'));
      return;
    }
    if (!result) return;
    setReport(result);
    bumpRevision();
    setMessage(`导入完成：新增 ${result.imported} 笔，重复 ${result.duplicates} 笔，失败 ${result.failed} 笔，跳过 ${result.skipped} 笔`);
  };

  const canImport = Boolean(parsed && parsed.rows.length > 0 && accountId && !busy);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>选择账单文件</Text>
        <Text style={styles.hint}>
          支持微信支付账单明细 CSV 与支付宝交易记录明细 CSV（UTF-8）。按交易单号去重，已存在的流水不会重复导入；不计收支、已关闭等记录会跳过。
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="选择账单 CSV"
          disabled={busy}
          style={[styles.primaryBtn, busy && styles.btnDisabled]}
          onPress={() => { void onPick(); }}
        >
          <Text style={styles.primaryText}>选择账单 CSV</Text>
        </Pressable>
        {fileName ? <Text style={styles.fileName}>{`已选择：${fileName}`}</Text> : null}
      </View>

      {parsed ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>{`识别为${sourceTitle(parsed.source)}`}</Text>
          <Text style={styles.summary}>
            {`可导入 ${parsed.rows.length} 条，跳过 ${parsed.skipped} 条，解析失败 ${parsed.failures.length} 条`}
          </Text>
          <Text style={styles.label}>导入到账户</Text>
          {accounts.length === 0 ? (
            <Text style={styles.error}>请先在「账户管理」中创建账户</Text>
          ) : (
            <View style={styles.chipWrap}>
              {accounts.map((a) => {
                const active = a.id === accountId;
                return (
                  <Pressable
                    key={a.id}
                    accessibilityRole="button"
                    accessibilityLabel={`导入账户：${a.name}`}
                    accessibilityState={{ selected: active }}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => { setAccountId(a.id); setError(''); }}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{a.icon} {a.name}</Text>
                  </Pressable>
                );
              })}
            </View>
          )}
          <Text style={styles.hint}>导入后的分类默认为「其他」（收入为「其他收入」），可按需要到账单里修改；商户与备注来自账单。</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="开始导入"
            accessibilityState={{ disabled: !canImport }}
            disabled={!canImport}
            style={[styles.primaryBtn, !canImport && styles.btnDisabled]}
            onPress={onImport}
          >
            <Text style={styles.primaryText}>开始导入</Text>
          </Pressable>
        </View>
      ) : null}

      {message ? <Text style={styles.message}>{message}</Text> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}

      {report ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>导入报告</Text>
          <Text style={styles.summary}>
            {`共 ${report.total} 条：新增 ${report.imported}，重复 ${report.duplicates}，失败 ${report.failed}，跳过 ${report.skipped}`}
          </Text>
          {report.failures.slice(0, 5).map((failure) => (
            <Text key={`${failure.line}-${failure.reason}`} style={styles.failure}>{`第 ${failure.line} 行：${failure.reason}`}</Text>
          ))}
          {report.failures.length > 5 ? <Text style={styles.hint}>{`另有 ${report.failures.length - 5} 条失败记录`}</Text> : null}
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xl },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm },
  cardTitle: { fontSize: 16, fontWeight: '600', color: colors.text },
  label: { fontSize: 13, color: colors.textSecondary, marginTop: spacing.xs },
  hint: { fontSize: 12, color: colors.textSecondary, lineHeight: 18 },
  fileName: { fontSize: 12, color: colors.text },
  summary: { fontSize: 13, color: colors.text },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.full, backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border },
  chipActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  chipText: { fontSize: 13, color: colors.text },
  chipTextActive: { color: colors.primary, fontWeight: '600' },
  primaryBtn: { marginTop: spacing.xs, paddingVertical: spacing.md, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: 'center' },
  primaryText: { fontSize: 14, fontWeight: '600', color: '#FFFFFF' },
  btnDisabled: { opacity: 0.5 },
  message: { fontSize: 13, color: colors.income },
  error: { fontSize: 13, color: colors.danger },
  failure: { fontSize: 12, color: colors.warning },
});
