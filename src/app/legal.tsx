import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { getLegalDocument, LEGAL_DOCUMENTS } from '@/features/legal/documents';
import { colors, spacing } from '@/theme/tokens';

export default function LegalScreen() {
  const params = useLocalSearchParams<{ doc?: string | string[] }>();
  const raw = Array.isArray(params.doc) ? params.doc[0] : params.doc;
  const doc = getLegalDocument(raw) ?? LEGAL_DOCUMENTS.privacy;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: doc.title }} />
      <Text style={styles.title}>{doc.title}</Text>
      <Text style={styles.version}>版本：{doc.version}</Text>
      <Text style={styles.summary}>{doc.summary}</Text>
      {doc.sections.map((section) => (
        <View key={section.heading} style={styles.section}>
          <Text style={styles.heading}>{section.heading}</Text>
          {section.paragraphs.map((paragraph) => (
            <Text key={paragraph} style={styles.paragraph}>{paragraph}</Text>
          ))}
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, gap: spacing.sm, paddingBottom: spacing.xl * 2 },
  title: { fontSize: 22, fontWeight: '700', color: colors.text },
  version: { fontSize: 12, color: colors.textSecondary },
  summary: { fontSize: 14, lineHeight: 22, color: colors.textSecondary, marginBottom: spacing.sm },
  section: { gap: spacing.xs, marginBottom: spacing.md },
  heading: { fontSize: 15, fontWeight: '600', color: colors.text },
  paragraph: { fontSize: 14, lineHeight: 22, color: colors.text },
});
