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
  | { kind: 'ignored'; reason: 'filtered' | 'unparsed' | 'duplicate' | 'rule' }
  | { kind: 'pending'; pendingId: string; amount: number; type: PendingEntryType }
  | { kind: 'recorded'; transactionId: string; amount: number; type: PendingEntryType }
  | { kind: 'failed'; error: string };
