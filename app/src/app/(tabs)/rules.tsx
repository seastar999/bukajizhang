import React from 'react';
import { View } from 'react-native';
import { PageBackground } from '../../components/Glass';
import { RulesScreen } from '../../screens/RulesScreen';
import { useRuleDraft } from '../../ruleDraft';

export default function RulesTab() {
  const { draft, clearDraft } = useRuleDraft();
  return (
    <View style={{ flex: 1 }}>
      <PageBackground />
      <RulesScreen draft={draft} onDraftUsed={clearDraft} />
    </View>
  );
}
