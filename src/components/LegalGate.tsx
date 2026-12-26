import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDb } from '@/db/DbProvider';
import type { AppDb } from '@/db/types';
import { acceptLegal, hasAcceptedLegal } from '@/features/legal/consent';
import { getLegalDocument, type LegalDocId } from '@/features/legal/documents';
import { errorMessage } from '@/lib/errors';
import { useLedgerStore } from '@/stores/ledger';
import { colors, radius, spacing } from '@/theme/tokens';

/** 协议同意状态读取。revision 必须被函数体真实读取，供 React Compiler 推导缓存依赖。 */
export function loadLegalAccepted(db: AppDb, revision: number): boolean {
  if (revision < 0) return false;
  return hasAcceptedLegal(db);
}

export function LegalGate({ children }: { children: ReactNode }) {
  const db = useDb();
  const insets = useSafeAreaInsets();
  const revision = useLedgerStore((s) => s.revision);
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const accepted = useMemo(() => loadLegalAccepted(db, revision), [db, revision]);
  const [openDoc, setOpenDoc] = useState<LegalDocId | null>(null);
  const [declined, setDeclined] = useState(false);
  const [saveError, setSaveError] = useState('');

  if (accepted) return <>{children}</>;

  const onAccept = () => {
    try {
      acceptLegal(db);
      setSaveError('');
      setDeclined(false);
      bumpRevision();
    } catch (e) {
      setSaveError(errorMessage(e, '保存失败，请重试'));
    }
  };

  const doc = openDoc ? getLegalDocument(openDoc) : null;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + spacing.xl, paddingBottom: insets.bottom + spacing.xl }]}
    >
      {doc ? (
        <>
          <Pressable accessibilityRole="button" accessibilityLabel="返回协议同意页" hitSlop={12} onPress={() => setOpenDoc(null)}>
            <Text style={styles.back}>‹ 返回</Text>
          </Pressable>
          <Text style={styles.docTitle}>{doc.title}</Text>
          <Text style={styles.docVersion}>版本：{doc.version}</Text>
          {doc.sections.map((section) => (
            <View key={section.heading} style={styles.section}>
              <Text style={styles.sectionHeading}>{section.heading}</Text>
              {section.paragraphs.map((paragraph) => (
                <Text key={paragraph} style={styles.paragraph}>{paragraph}</Text>
              ))}
            </View>
          ))}
        </>
      ) : (
        <>
          <Text style={styles.logo}>📒</Text>
          <Text style={styles.title}>欢迎使用记账本</Text>
          <Text style={styles.subtitle}>
            在使用前，请阅读并同意《隐私政策》与《用户协议》。你的数据只保存在本机，应用不联网，不保存通知/界面原文与截图。
          </Text>
          <View style={styles.docLinks}>
            <Pressable accessibilityRole="button" accessibilityLabel="查看隐私政策" style={styles.docLink} onPress={() => setOpenDoc('privacy')}>
              <Text style={styles.docLinkText}>《隐私政策》</Text>
              <Text style={styles.chevron}>›</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="查看用户协议" style={styles.docLink} onPress={() => setOpenDoc('terms')}>
              <Text style={styles.docLinkText}>《用户协议》</Text>
              <Text style={styles.chevron}>›</Text>
            </Pressable>
          </View>
          {declined ? (
            <Text style={styles.declined}>需要同意《隐私政策》与《用户协议》后才能使用记账本；你仍然可以查看上述文档。</Text>
          ) : null}
          {saveError ? <Text accessibilityRole="alert" style={styles.error}>{saveError}</Text> : null}
          <Pressable accessibilityRole="button" accessibilityLabel="同意并开始使用" style={styles.primaryBtn} onPress={onAccept}>
            <Text style={styles.primaryText}>同意并开始使用</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="不同意" style={styles.secondaryBtn} onPress={() => setDeclined(true)}>
            <Text style={styles.secondaryText}>不同意</Text>
          </Pressable>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: spacing.xl, gap: spacing.md },
  logo: { fontSize: 48, textAlign: 'center' },
  title: { fontSize: 24, fontWeight: '700', color: colors.text, textAlign: 'center' },
  subtitle: { fontSize: 14, lineHeight: 22, color: colors.textSecondary, textAlign: 'center' },
  docLinks: { backgroundColor: colors.card, borderRadius: radius.lg, paddingHorizontal: spacing.lg, marginTop: spacing.md },
  docLink: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.lg, gap: spacing.sm },
  docLinkText: { flex: 1, fontSize: 15, fontWeight: '600', color: colors.primary },
  chevron: { fontSize: 20, color: colors.textSecondary },
  declined: { fontSize: 13, color: colors.warning, textAlign: 'center' },
  error: { fontSize: 13, color: colors.danger, textAlign: 'center' },
  primaryBtn: { marginTop: spacing.md, paddingVertical: spacing.md, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: 'center' },
  primaryText: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  secondaryBtn: { paddingVertical: spacing.md, alignItems: 'center' },
  secondaryText: { fontSize: 14, color: colors.textSecondary },
  back: { fontSize: 15, color: colors.primary, marginBottom: spacing.sm },
  docTitle: { fontSize: 22, fontWeight: '700', color: colors.text },
  docVersion: { fontSize: 12, color: colors.textSecondary, marginBottom: spacing.sm },
  section: { gap: spacing.xs, marginBottom: spacing.md },
  sectionHeading: { fontSize: 15, fontWeight: '600', color: colors.text },
  paragraph: { fontSize: 14, lineHeight: 22, color: colors.text },
});
