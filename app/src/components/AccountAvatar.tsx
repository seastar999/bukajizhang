import React, { useEffect, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { IconBadge } from './Glass';
import { BANK_LOGOS } from '../bankLogos';
import { BRAND_LOGOS } from '../brandLogos';
import { resolveLocalImageUri } from '../localImages';
import { Account } from '../types';

/**
 * 账户头像：全 App 唯一的账户图标渲染入口。
 *
 * 优先级：相册自定义图 > 官方银行 PNG logo > 官方支付平台 App 图标 > 自定义银行字标 > 统一 Apple 浅底图标
 *
 * 我的资产 / 添加账户 / 规则页 / 账户规则新建 / 记一笔的账户 chips
 * 都走这里，保证任何地方长得都一样。
 */
export const AccountAvatar = React.memo(function AccountAvatar({
  account,
  color,
  size = 34,
}: {
  account: Partial<
    Pick<
      Account,
      'name' | 'icon' | 'imageUri' | 'bankId' | 'bankShort' | 'bankColor' | 'brand' | 'iconColor'
    >
  > & { icon: string };
  color: string;
  size?: number;
}) {
  const resolvedUri = resolveLocalImageUri(account.imageUri);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [resolvedUri]);

  if (resolvedUri && !failed) {
    return (
      <Image
        source={{ uri: resolvedUri }}
        onError={() => setFailed(true)}
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: color + '18',
        }}
      />
    );
  }

  // 银行卡与官方支付平台：统一圆角白底微描边容器，深浅模式边缘同样利落
  const logoSource =
    (account.bankId && BANK_LOGOS[account.bankId]) ||
    (account.brand && BRAND_LOGOS[account.brand]) ||
    undefined;
  if (logoSource) {
    return (
      <View
        style={[
          styles.logoBox,
          {
            width: size,
            height: size,
            borderRadius: size * 0.25,
          },
        ]}
      >
        <Image source={logoSource} resizeMode="cover" style={styles.fullImg} />
      </View>
    );
  }

  // 自定义银行：品牌色圆 + 一个字
  if (account.bankShort) {
    return (
      <View
        style={[
          styles.shortBox,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: account.bankColor ?? color,
          },
        ]}
      >
        <Text style={[styles.shortText, { fontSize: size * 0.44 }]}>
          {account.bankShort}
        </Text>
      </View>
    );
  }

  return <IconBadge name={account.icon} color={account.iconColor ?? color} size={size} />;
});

const styles = StyleSheet.create({
  logoBox: {
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(0,0,0,0.08)',
  },
  fullImg: { width: '100%', height: '100%' },
  shortBox: { alignItems: 'center', justifyContent: 'center' },
  shortText: { fontWeight: '700', color: '#fff' },
});
