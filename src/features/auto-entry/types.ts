import type { PendingEntryType } from '../../db/types';

export type ParsedEntryType = PendingEntryType | 'refund';

export interface ParserInput {
  title: string;
  text: string;
}

export interface ParsedCandidate {
  type: ParsedEntryType;
  amount: number;
  merchant: string | null;
  externalId: string | null;
  categoryHint: string | null;
  /** 从界面文本中解析出的实际发生时间（如微信账单详情「支付时间」）；缺省用事件到达时间。 */
  occurredAt?: string | null;
  /** 微信红包阶段：发送成功（应独立记账）或详情页（应合并到已有同金额红包，避免反复点开重复/误并两笔同金额红包）。 */
  redPacketStage?: 'sent' | 'detail' | null;
}

export interface AutoEntryEvent {
  channel: 'notification' | 'accessibility';
  packageName: string | null;
  title: string;
  text: string;
  postedAt: string;
  eventId?: string | null;
}

export type PipelineOutcome =
  | { kind: 'ignored'; reason: 'filtered' | 'unparsed' | 'duplicate' | 'rule' | 'stale' }
  | { kind: 'pending'; pendingId: string; amount: number; type: PendingEntryType }
  | { kind: 'recorded'; transactionId: string; amount: number; type: PendingEntryType }
  | { kind: 'failed'; error: string };
