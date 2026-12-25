import { create } from 'zustand';

interface LedgerState {
  revision: number;
  bumpRevision: () => void;
}

export const useLedgerStore = create<LedgerState>((set) => ({
  revision: 0,
  bumpRevision: () => set((s) => ({ revision: s.revision + 1 })),
}));
