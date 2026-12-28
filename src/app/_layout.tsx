import { Stack } from 'expo-router';
import migrations from '../../drizzle/migrations';
import { LegalGate } from '@/components/LegalGate';
import { BootstrapGate } from '@/db/BootstrapGate';
import { db } from '@/db/client';
import { DbProvider } from '@/db/DbProvider';
import { ensureSeeded } from '@/db/seed';
import { AutoEntryListener } from '@/features/auto-entry/AutoEntryListener';
import { RecurringRunner } from '@/features/recurring/RecurringRunner';

export default function RootLayout() {
  return (
    <BootstrapGate db={db} migrations={migrations} seed={ensureSeeded}>
      <DbProvider db={db}>
        <LegalGate>
          <AutoEntryListener />
          <RecurringRunner />
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="entry" options={{ presentation: 'fullScreenModal' }} />
            <Stack.Screen name="accounts" options={{ presentation: 'modal', headerShown: true, title: '账户管理' }} />
            <Stack.Screen name="account-edit" options={{ presentation: 'modal', headerShown: true, title: '编辑账户' }} />
            <Stack.Screen name="categories" options={{ presentation: 'modal', headerShown: true, title: '分类管理' }} />
            <Stack.Screen name="category-edit" options={{ presentation: 'modal', headerShown: true, title: '编辑分类' }} />
            <Stack.Screen name="stats-detail" options={{ presentation: 'modal', headerShown: true, title: '分类明细' }} />
            <Stack.Screen name="budget-edit" options={{ presentation: 'modal', headerShown: true, title: '预算' }} />
            <Stack.Screen name="pending" options={{ presentation: 'modal', headerShown: true, title: '待确认' }} />
            <Stack.Screen name="pending-edit" options={{ presentation: 'modal', headerShown: true, title: '确认账单' }} />
            <Stack.Screen name="auto-entry" options={{ presentation: 'modal', headerShown: true, title: '自动记账' }} />
            <Stack.Screen name="auto-rules" options={{ presentation: 'modal', headerShown: true, title: '规则管理' }} />
            <Stack.Screen name="auto-rule-edit" options={{ presentation: 'modal', headerShown: true, title: '编辑规则' }} />
            <Stack.Screen name="auto-entry-guide" options={{ presentation: 'modal', headerShown: true, title: '权限引导' }} />
            <Stack.Screen name="recurring" options={{ presentation: 'modal', headerShown: true, title: '周期账单' }} />
            <Stack.Screen name="recurring-edit" options={{ presentation: 'modal', headerShown: true, title: '编辑周期账单' }} />
            <Stack.Screen name="export" options={{ presentation: 'modal', headerShown: true, title: '导出与备份' }} />
            <Stack.Screen name="csv-import" options={{ presentation: 'modal', headerShown: true, title: 'CSV 导入' }} />
            <Stack.Screen name="legal" options={{ presentation: 'modal', headerShown: true, title: '协议文档' }} />
            <Stack.Screen name="privacy" options={{ presentation: 'modal', headerShown: true, title: '隐私中心' }} />
            <Stack.Screen name="about" options={{ presentation: 'modal', headerShown: true, title: '关于' }} />
            <Stack.Screen name="daily-summary" options={{ presentation: 'modal', headerShown: true, title: '日结余' }} />
          </Stack>
        </LegalGate>
      </DbProvider>
    </BootstrapGate>
  );
}
