import React from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { IconBadge } from './Glass';
import { BRAND_LOGOS } from '../brandLogos';
import { AccountGroup } from '../types';

type GroupMeta = {
  key?: AccountGroup;
  name?: string;
  icon: string;
  color: string;
  brand?: string;
};

/** 账户分组大类徽标：平台大类使用官方真实 App PNG（圆角白底微描边） */
export const GroupBadge = React.memo(function GroupBadge({
  group,
  size = 20,
}: {
  group: GroupMeta;
  size?: number;
}) {
  if (group.brand && BRAND_LOGOS[group.brand]) {
    return (
      <View
        style={[
          styles.brandBox,
          { width: size, height: size, borderRadius: size * 0.26 },
        ]}
      >
        <Image
          source={BRAND_LOGOS[group.brand]}
          resizeMode="cover"
          style={styles.img}
        />
      </View>
    );
  }
  return <IconBadge name={group.icon} color={group.color} size={size} />;
});

const styles = StyleSheet.create({
  brandBox: {
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(0,0,0,0.08)',
  },
  img: { width: '100%', height: '100%' },
});
