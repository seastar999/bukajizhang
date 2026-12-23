import React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AddScreen } from '../../screens/AddScreen';
import { useTheme } from '../../theme';

/**
 * `add` Tab 在底栏里是 disabled 的，正常只会触发 tabPress 打开面板。
 * 保留这个路由作为兜底，避免极端情况下进入空页面。
 */
export default function AddTab() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const t = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: insets.top }}>
      <AddScreen onClose={() => router.replace('/')} />
    </View>
  );
}
