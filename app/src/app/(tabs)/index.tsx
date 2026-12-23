import React, { useCallback } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { PageBackground } from '../../components/Glass';
import { HomeScreen } from '../../screens/HomeScreen';
import { useRuleDraft } from '../../ruleDraft';

export default function HomeTab() {
  const router = useRouter();
  const { setDraft } = useRuleDraft();

  const onCustomRule = useCallback(
    (keyword: string, targetId: string) => {
      setDraft({ keyword, targetId });
      router.navigate('/rules');
    },
    [router, setDraft]
  );

  return (
    <View style={{ flex: 1 }}>
      <PageBackground />
      <HomeScreen onCustomRule={onCustomRule} />
    </View>
  );
}
