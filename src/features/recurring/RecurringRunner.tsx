import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useDb } from '../../db/DbProvider';
import { useLedgerStore } from '../../stores/ledger';
import { runDueRecurring } from './run';

/** 根布局常驻：应用启动/回到前台时补生成到期的周期账单流水；异常不影响其它功能。 */
export function RecurringRunner() {
  const db = useDb();
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);

  useEffect(() => {
    let mounted = true;
    const run = () => {
      try {
        const created = runDueRecurring(db);
        if (created > 0 && mounted) bumpRevision();
      } catch {
        // 周期账单生成失败不阻断应用启动
      }
    };
    run();
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') run();
    });
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, [db, bumpRevision]);

  return null;
}
