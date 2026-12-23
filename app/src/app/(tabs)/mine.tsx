import React from 'react';
import { View } from 'react-native';
import { PageBackground } from '../../components/Glass';
import { MineScreen } from '../../screens/MineScreen';

export default function MineTab() {
  return (
    <View style={{ flex: 1 }}>
      <PageBackground />
      <MineScreen />
    </View>
  );
}
