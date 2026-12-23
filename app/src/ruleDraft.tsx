import React, { createContext, useContext, useMemo, useState } from 'react';

export type RuleDraft = { keyword: string; targetId: string };

type RuleDraftContextValue = {
  draft: RuleDraft | null;
  setDraft: (draft: RuleDraft | null) => void;
  clearDraft: () => void;
};

const RuleDraftContext = createContext<RuleDraftContextValue | null>(null);

export function RuleDraftProvider({ children }: { children: React.ReactNode }) {
  const [draft, setDraft] = useState<RuleDraft | null>(null);
  const value = useMemo(
    () => ({
      draft,
      setDraft,
      clearDraft: () => setDraft(null),
    }),
    [draft]
  );
  return <RuleDraftContext.Provider value={value}>{children}</RuleDraftContext.Provider>;
}

export function useRuleDraft() {
  const value = useContext(RuleDraftContext);
  if (!value) throw new Error('useRuleDraft must be used inside RuleDraftProvider');
  return value;
}
