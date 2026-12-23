import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { FREE_RULE_LIMIT, useStore } from '../store';
import { useTheme } from '../theme';
import { GlassCard, Hairline } from '../components/Glass';
import { AnimatedFillBar, SpringPressable, ThinkingDots } from '../components/Motion';
import {
  VIP_PRICE_FULL,
  VIP_PRICE_PROMO,
  VIP_PROMO_DAYS,
  isVipPromoActive,
  vipPromoDaysLeft,
} from '../vip';

const FREE_AUTO_DAILY = 5;
const GRAD_START = { x: 0, y: 0 } as const;
const GRAD_END = { x: 1, y: 1 } as const;

const FEATURES: Array<{
  icon: string;
  title: string;
  free: string;
  vip: string;
}> = [
  {
    icon: 'options-outline',
    title: '自定义规则',
    free: `最多 ${FREE_RULE_LIMIT} 条`,
    vip: '不限条数',
  },
  {
    icon: 'flash-outline',
    title: '自动记账',
    free: `每天 ${FREE_AUTO_DAILY} 次`,
    vip: '不限次数',
  },
  {
    icon: 'sparkles-outline',
    title: '本地 AI 规则拓词',
    free: '—',
    vip: '千问/\nDeepSeek/\n混元',
  },
  {
    icon: 'construct-outline',
    title: 'AI 解析规则自进化',
    free: '仅查看内置',
    vip: '深度思考 + 进化',
  },
  {
    icon: 'cloud-offline-outline',
    title: '离线使用',
    free: '支持',
    vip: '支持',
  },
  {
    icon: 'download-outline',
    title: '导入 / 导出',
    free: '支持',
    vip: '支持',
  },
];

export const VipSheet = React.memo(function VipSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      {visible ? <VipSheetContent onClose={onClose} /> : null}
    </Modal>
  );
});

function VipSheetContent({ onClose }: { onClose: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { state, purchaseVip, setVip } = useStore();
  const isVip = !!state.profile.vip;
  const promoDays = vipPromoDaysLeft(state.profile.firstOpenAt);
  const promoActive = isVipPromoActive(state.profile.firstOpenAt);
  const listedPrice = isVip
    ? state.profile.vipPromo
      ? VIP_PRICE_PROMO
      : VIP_PRICE_FULL
    : promoActive
      ? VIP_PRICE_PROMO
      : VIP_PRICE_FULL;
  const customRuleCount = useMemo(
    () => state.rules.reduce((n, r) => n + (r.provenance !== 'seed' ? 1 : 0), 0),
    [state.rules]
  );

  const [paying, setPaying] = useState(false);
  const payTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (payTimerRef.current) {
        clearTimeout(payTimerRef.current);
        payTimerRef.current = null;
      }
    };
  }, []);

  const buy = useCallback(
    (promo: boolean) => {
      const usePromo = promo && promoActive;
      const price = usePromo ? VIP_PRICE_PROMO : VIP_PRICE_FULL;
      Alert.alert(
        '确认购买',
        `记账 VIP · 永久解锁\n\n本次支付 ¥${price.toFixed(2)}（一次性，不再续费）\n\n当前为开发版，未接入真实支付，点「模拟支付成功」会直接解锁用于体验。`,
        [
          { text: '取消', style: 'cancel' },
          {
            text: '模拟支付成功',
            onPress: () => {
              if (payTimerRef.current) clearTimeout(payTimerRef.current);
              setPaying(true);
              payTimerRef.current = setTimeout(() => {
                payTimerRef.current = null;
                purchaseVip(usePromo);
                setPaying(false);
                Alert.alert('已解锁', '记账 VIP 已生效，永久有效');
                onClose();
              }, 600);
            },
          },
        ]
      );
    },
    [promoActive, purchaseVip, onClose]
  );

  const handleBuyPrimary = useCallback(() => buy(promoActive), [buy, promoActive]);
  const handleBuyFull = useCallback(() => buy(false), [buy]);
  const handleDebugDisableVip = useCallback(() => {
    Alert.alert('关闭 VIP？', '仅用于开发调试，正式版不会出现这个入口。', [
      { text: '取消', style: 'cancel' },
      { text: '关闭', style: 'destructive', onPress: () => setVip(false) },
    ]);
  }, [setVip]);

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
        <ScrollView
          contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 30 }}
          showsVerticalScrollIndicator={false}
        >
          {/* 头部 */}
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={{ fontSize: 20, fontWeight: '700', color: t.text }}>记账 VIP</Text>
            <View style={{ flex: 1 }} />
            <SpringPressable onPress={onClose} hitSlop={10} scaleTo={0.93}>
              <Text style={{ fontSize: 15, fontWeight: '600', color: t.accent }}>
                {isVip ? '完成' : '取消'}
              </Text>
            </SpringPressable>
          </View>

          {/* 状态卡 */}
          <LinearGradient
            colors={['#262B58', t.accent]}
            start={GRAD_START}
            end={GRAD_END}
            style={vipStyles.heroCard}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Ionicons name="star" size={14} color="#FFD24A" />
              <Text style={{ fontSize: 14, fontWeight: '700', color: '#FFD24A' }}>
                {isVip ? '您已开通 VIP · 永久有效' : '永久解锁 · 无订阅'}
              </Text>
              <View style={{ flex: 1 }} />
              {isVip ? (
                <View
                  style={{
                    paddingHorizontal: 9,
                    paddingVertical: 3,
                    borderRadius: 99,
                    backgroundColor: 'rgba(255,255,255,0.18)',
                  }}
                >
                  <Text style={{ fontSize: 10.5, fontWeight: '600', color: '#fff' }}>
                    {(() => {
                      const since = state.profile.vipSince;
                      if (since) {
                        const d = new Date(since);
                        const pad = (n: number) => String(n).padStart(2, '0');
                        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} 开通`;
                      }
                      return state.profile.vipPromo ? '首购优惠价' : '标准价';
                    })()}
                  </Text>
                </View>
              ) : promoActive ? (
                <View
                  style={{
                    paddingHorizontal: 9,
                    paddingVertical: 3,
                    borderRadius: 99,
                    backgroundColor: 'rgba(255,255,255,0.18)',
                  }}
                >
                  <Text
                    style={{
                      fontSize: 10.5,
                      fontWeight: '600',
                      color: '#fff',
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    首购剩 {promoDays} 天
                  </Text>
                </View>
              ) : null}
            </View>

            <View style={{ flexDirection: 'row', alignItems: 'baseline', marginTop: 14 }}>
              <Text
                style={{
                  fontSize: 32,
                  fontWeight: '700',
                  color: '#fff',
                  letterSpacing: -0.7,
                  fontVariant: ['tabular-nums'],
                }}
              >
                ¥{listedPrice.toFixed(1)}
              </Text>
              <Text style={{ fontSize: 12, color: 'rgba(255,255,255,0.88)', marginLeft: 7 }}>
                {isVip
                  ? '已支付'
                  : promoActive
                    ? '首购优惠 · 一次买断'
                    : '一次买断 · 永久有效'}
              </Text>
              <View style={{ flex: 1 }} />
              {!isVip && promoActive ? (
                <Text
                  style={{
                    fontSize: 12,
                    color: 'rgba(255,255,255,0.62)',
                    textDecorationLine: 'line-through',
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  原价 ¥{VIP_PRICE_FULL.toFixed(1)}
                </Text>
              ) : null}
            </View>
          </LinearGradient>

          {/* 当前规则用量条 */}
          {!isVip ? (
            <GlassCard radius={18} padding={14} style={{ marginTop: 14 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <View>
                  <Text style={{ fontSize: 11.5, color: t.text3 }}>当前自定义规则用量</Text>
                  <Text
                    style={{
                      fontSize: 14.5,
                      fontWeight: '700',
                      color: t.text,
                      marginTop: 2,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {customRuleCount} / {FREE_RULE_LIMIT} 条
                  </Text>
                </View>
                <View style={{ width: 116 }}>
                  <AnimatedFillBar
                    ratio={Math.min(1, customRuleCount / Math.max(1, FREE_RULE_LIMIT))}
                    color={customRuleCount >= FREE_RULE_LIMIT ? '#FF3B30' : t.accent}
                    trackColor={t.fill}
                    height={6}
                    animateKey={`vip-usage-${customRuleCount}`}
                    animated
                  />
                  <Text
                    style={{
                      fontSize: 11,
                      color: t.text3,
                      textAlign: 'right',
                      marginTop: 5,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    剩余 {Math.max(0, FREE_RULE_LIMIT - customRuleCount)} 条
                  </Text>
                </View>
              </View>
            </GlassCard>
          ) : null}

          {/* 对比表 */}
          <Text style={{ fontSize: 12.5, fontWeight: '600', color: t.text2, marginTop: 20, marginBottom: 8 }}>
            普通用户 vs VIP
          </Text>

          <GlassCard radius={20} padding={0} style={{ overflow: 'hidden' }}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'stretch',
                backgroundColor: t.fill,
              }}
            >
              <View style={{ flex: 1, paddingLeft: 14, paddingVertical: 10, justifyContent: 'center' }}>
                <Text style={{ fontSize: 11.5, fontWeight: '600', color: t.text2 }}>权益</Text>
              </View>
              <View style={{ width: 88, paddingVertical: 10, justifyContent: 'center', alignItems: 'center' }}>
                <Text style={{ fontSize: 11.5, fontWeight: '600', color: t.text2 }}>普通</Text>
              </View>
              <View
                style={{
                  width: 102,
                  paddingVertical: 10,
                  justifyContent: 'center',
                  alignItems: 'center',
                  backgroundColor: t.accent + '14',
                }}
              >
                <Text style={{ fontSize: 11.5, color: t.accent, fontWeight: '700' }}>VIP</Text>
              </View>
            </View>

            {FEATURES.map((f, i) => (
              <View key={f.title}>
                {i > 0 ? <Hairline style={{ marginLeft: 14, marginRight: 0 }} /> : null}
                <View style={{ flexDirection: 'row', alignItems: 'stretch' }}>
                  <View
                    style={{
                      flex: 1,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 8,
                      paddingLeft: 14,
                      paddingRight: 6,
                      paddingVertical: 12,
                    }}
                  >
                    <Ionicons name={f.icon as any} size={14} color={t.text3} />
                    <Text style={{ fontSize: 13, fontWeight: '500', color: t.text, flexShrink: 1 }}>
                      {f.title}
                    </Text>
                  </View>
                  <View
                    style={{
                      width: 88,
                      paddingVertical: 12,
                      paddingHorizontal: 4,
                      justifyContent: 'center',
                      alignItems: 'center',
                    }}
                  >
                    <Text style={{ fontSize: 12, color: t.text2, textAlign: 'center' }}>
                      {f.free}
                    </Text>
                  </View>
                  <View
                    style={{
                      width: 102,
                      paddingVertical: 12,
                      paddingHorizontal: 6,
                      justifyContent: 'center',
                      alignItems: 'center',
                      backgroundColor: t.accent + '10',
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        lineHeight: 16,
                        color: t.accent,
                        textAlign: 'center',
                        fontWeight: '600',
                      }}
                    >
                      {f.vip}
                    </Text>
                  </View>
                </View>
              </View>
            ))}
          </GlassCard>

          {/* 付款区 */}
          {!isVip ? (
            <>
              <Text style={{ fontSize: 12.5, fontWeight: '600', color: t.text2, marginTop: 22, marginBottom: 8 }}>
                购买
              </Text>

              <SpringPressable onPress={handleBuyPrimary} disabled={paying} scaleTo={0.975}>
                <View
                  style={{
                    borderRadius: 16,
                    overflow: 'hidden',
                    opacity: paying ? 0.8 : 1,
                  }}
                >
                  <LinearGradient
                    colors={[t.accent, t.accent + 'CC']}
                    start={GRAD_START}
                    end={GRAD_END}
                    style={vipStyles.buyPrimaryGrad}
                  >
                    {paying ? (
                      <ThinkingDots color="#fff" size={5} gap={5} />
                    ) : (
                      <Text
                        style={{
                          fontSize: 15,
                          fontWeight: '700',
                          color: '#fff',
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        {promoActive
                          ? `¥${VIP_PRICE_PROMO.toFixed(1)} 首购优惠价 · 永久解锁`
                          : `¥${VIP_PRICE_FULL.toFixed(1)} 标准价 · 永久解锁`}
                      </Text>
                    )}
                  </LinearGradient>
                </View>
              </SpringPressable>

              {promoActive ? (
                <SpringPressable
                  onPress={handleBuyFull}
                  disabled={paying}
                  scaleTo={0.98}
                  style={{ marginTop: 10 }}
                >
                  <View
                    style={{
                      paddingVertical: 13,
                      borderRadius: 16,
                      alignItems: 'center',
                      backgroundColor: t.fill,
                      opacity: paying ? 0.7 : 1,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 14,
                        fontWeight: '600',
                        color: t.text,
                        fontVariant: ['tabular-nums'],
                      }}
                    >
                      ¥{VIP_PRICE_FULL.toFixed(1)} 标准价
                    </Text>
                  </View>
                </SpringPressable>
              ) : null}

              <Text
                style={{
                  fontSize: 10.5,
                  color: t.text3,
                  textAlign: 'center',
                  marginTop: 10,
                  lineHeight: 16,
                }}
              >
                一次性买断，永久有效 · 不会自动续费{'\n'}
                {promoActive
                  ? `首购优惠按首次打开 App 起 ${VIP_PROMO_DAYS} 天计算。`
                  : '首购优惠已结束，当前按标准价购买。'}
                {'\n'}当前为开发版，未接入真实支付
              </Text>
            </>
          ) : (
            <View style={{ marginTop: 22 }}>
              <GlassCard radius={18}>
                <View style={{ padding: 14, alignItems: 'center' }}>
                  <Ionicons name="checkmark-circle" size={26} color={t.accent} />
                  <Text style={{ fontSize: 14, fontWeight: '600', color: t.text, marginTop: 8 }}>
                    您已开通记账 VIP
                  </Text>
                  <Text style={{ fontSize: 11.5, color: t.text3, marginTop: 4, textAlign: 'center' }}>
                    规则与自动记账不限 · 多模型离线拓词与解析自进化已全部解锁
                  </Text>
                  <Pressable onPress={handleDebugDisableVip} style={{ marginTop: 12 }}>
                    <Text style={{ fontSize: 11.5, color: t.text3 }}>开发调试：关闭 VIP</Text>
                  </Pressable>
                </View>
              </GlassCard>
            </View>
          )}

          {isVip ? (
            <Text
              style={{
                fontSize: 10.5,
                color: t.text3,
                textAlign: 'center',
                marginTop: 20,
                lineHeight: 16,
                fontVariant: ['tabular-nums'],
              }}
            >
              当前自定义规则 {customRuleCount} / 不限
            </Text>
          ) : null}
        </ScrollView>
      </View>
  );
}

const vipStyles = StyleSheet.create({
  heroCard: {
    borderRadius: 24,
    padding: 20,
    marginTop: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  buyPrimaryGrad: {
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
  },
});
