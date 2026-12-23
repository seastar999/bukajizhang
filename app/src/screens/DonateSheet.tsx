import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  Image,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import { useTheme } from '../theme';
import { SpringPressable } from '../components/Motion';
import { openSystemSettings, saveImageToPhotosNative } from '../nativeSystem';

const QR_WECHAT = require('../../assets/donate/qr_wechat.png');
const QR_ALIPAY = require('../../assets/donate/qr_alipay.png');

type DonateChannel = 'wechat' | 'alipay';

const WECHAT_COLOR = '#07C160';
const ALIPAY_COLOR = '#1677FF';
const MINT_COLOR = '#18A96B';
const MINT_DEEP = '#118453';
const SEG_WIDTH = 244;
const SEG_PAD = 4;
const THUMB_WIDTH = (SEG_WIDTH - SEG_PAD * 2) / 2;

export const DonateSheet = React.memo(function DonateSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  if (!visible) return null;
  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <DonateSheetContent onClose={onClose} />
    </Modal>
  );
});

const DonateSheetContent = React.memo(function DonateSheetContent({
  onClose,
}: {
  onClose: () => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [channel, setChannel] = useState<DonateChannel>('wechat');
  const [saving, setSaving] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const thumbX = useRef(new Animated.Value(0)).current;
  const qrOpacity = useRef(new Animated.Value(1)).current;
  const qrScale = useRef(new Animated.Value(1)).current;
  const targetChannelRef = useRef<DonateChannel>('wechat');
  const switchGenRef = useRef(0);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      toastTimerRef.current = null;
      setToastMsg(null);
    }, 2400);
  }, []);

  const switchChannel = useCallback(
    (next: DonateChannel) => {
      if (next === targetChannelRef.current) return;
      targetChannelRef.current = next;
      const gen = ++switchGenRef.current;

      thumbX.stopAnimation();
      qrOpacity.stopAnimation();
      qrScale.stopAnimation();

      Animated.spring(thumbX, {
        toValue: next === 'wechat' ? 0 : THUMB_WIDTH,
        useNativeDriver: true,
        stiffness: 260,
        damping: 24,
        mass: 0.9,
      }).start();

      Animated.parallel([
        Animated.timing(qrOpacity, {
          toValue: 0,
          duration: 110,
          useNativeDriver: true,
        }),
        Animated.timing(qrScale, {
          toValue: 0.95,
          duration: 110,
          useNativeDriver: true,
        }),
      ]).start(({ finished }) => {
        if (switchGenRef.current !== gen) return;
        setChannel(next);
        if (!finished) {
          qrOpacity.setValue(1);
          qrScale.setValue(1);
          return;
        }
        Animated.parallel([
          Animated.timing(qrOpacity, {
            toValue: 1,
            duration: 180,
            useNativeDriver: true,
          }),
          Animated.spring(qrScale, {
            toValue: 1,
            useNativeDriver: true,
            stiffness: 240,
            damping: 20,
          }),
        ]).start();
      });
    },
    [thumbX, qrOpacity, qrScale]
  );

  const handleSelectWechat = useCallback(() => switchChannel('wechat'), [switchChannel]);
  const handleSelectAlipay = useCallback(() => switchChannel('alipay'), [switchChannel]);

  const handleSaveQr = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    try {
      const src = Image.resolveAssetSource(channel === 'wechat' ? QR_WECHAT : QR_ALIPAY);
      const uri = src?.uri;
      if (!uri) {
        Alert.alert('无法读取二维码', '请直接截屏保存后扫码。');
        return;
      }

      if (Platform.OS === 'ios') {
        const res = await saveImageToPhotosNative(uri);
        if (res.ok) {
          showToast(
            channel === 'wechat'
              ? '微信赞赏码已保存到相册'
              : '支付宝赞赏码已保存到相册'
          );
          return;
        }
        if (res.denied) {
          Alert.alert('需要相册权限', '请在系统设置中允许「仅添加照片」以保存赞赏码。', [
            { text: '取消', style: 'cancel' },
            { text: '去设置', onPress: () => void openSystemSettings() },
          ]);
          return;
        }
      }

      // 降级：拷贝到临时目录后调系统分享面板（可点「存储图像」）
      const cacheDir = FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
      if (cacheDir && (await Sharing.isAvailableAsync())) {
        const target = `${cacheDir}buka_donate_${channel}.png`;
        if (uri.startsWith('http://') || uri.startsWith('https://')) {
          await FileSystem.downloadAsync(uri, target);
        } else {
          await FileSystem.copyAsync({ from: uri, to: target });
        }
        await Sharing.shareAsync(target, {
          mimeType: 'image/png',
          UTI: 'public.png',
        });
      } else {
        Alert.alert('保存提示', '可直接截屏保存当前二维码后扫码。');
      }
    } catch {
      Alert.alert('保存提示', '可直接截屏保存当前二维码后扫码。');
    } finally {
      setSaving(false);
    }
  }, [channel, saving, showToast]);

  const handleOpenScanner = useCallback(async () => {
    const isWechat = channel === 'wechat';
    const primaryUrl = isWechat
      ? 'weixin://scanqrcode'
      : 'alipayqr://platformapi/startapp?saId=10000007';
    const fallbackUrl = isWechat ? 'weixin://' : 'alipays://';
    try {
      await Linking.openURL(primaryUrl);
    } catch {
      try {
        await Linking.openURL(fallbackUrl);
      } catch {
        Alert.alert(
          `未检测到${isWechat ? '微信' : '支付宝'}`,
          `保存赞赏码后，打开${isWechat ? '微信' : '支付宝'}扫一扫选择相册图片即可。`
        );
      }
    }
  }, [channel]);

  const isWechat = channel === 'wechat';
  const activeColor = isWechat ? WECHAT_COLOR : ALIPAY_COLOR;
  const cornerColor = isWechat ? 'rgba(7,193,96,0.34)' : 'rgba(22,119,255,0.34)';
  const mistColors: [string, string, string] = isWechat
    ? t.isDark
      ? ['rgba(7,193,96,0.18)', 'rgba(24,169,107,0.05)', 'rgba(24,169,107,0)']
      : ['rgba(7,193,96,0.14)', 'rgba(24,169,107,0.04)', 'rgba(24,169,107,0)']
    : t.isDark
      ? ['rgba(22,119,255,0.20)', 'rgba(22,119,255,0.05)', 'rgba(22,119,255,0)']
      : ['rgba(22,119,255,0.14)', 'rgba(22,119,255,0.04)', 'rgba(22,119,255,0)'];

  return (
    <View style={[styles.root, { backgroundColor: t.bg }]}>
      <LinearGradient
        colors={mistColors}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={styles.topMist}
        pointerEvents="none"
      />

      {/* 顶部抓手横条直接挂在全宽 root 下绝对居中，完全不受 headerRow 内边距与关闭按钮影响 */}
      <View style={styles.grabberWrap} pointerEvents="none">
        <View style={styles.grabber} />
      </View>

      {/* 顶部栏 */}
      <View style={styles.headerRow}>
        <SpringPressable onPress={onClose} hitSlop={10} scaleTo={0.9}>
          <View
            style={[
              styles.closeBtn,
              {
                backgroundColor: t.isDark
                  ? 'rgba(255,255,255,0.09)'
                  : 'rgba(255,255,255,0.85)',
                borderColor: t.hair,
              },
            ]}
          >
            <Ionicons name="close" size={16} color={t.text2} />
          </View>
        </SpringPressable>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom + 24, 30) },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* 清新主视觉与克制赞助说明 */}
        <View style={styles.hero}>
          <View
            style={[
              styles.heroEmblem,
              {
                backgroundColor: t.surface,
                borderColor: t.hair,
              },
            ]}
          >
            <MaterialCommunityIcons
              name="coffee-outline"
              size={27}
              color={t.isDark ? '#34D38C' : MINT_COLOR}
            />
          </View>
          <Text style={[styles.heroTitle, { color: t.text }]}>支持 咘咔记账</Text>
          <View
            style={[
              styles.heroTag,
              {
                backgroundColor: t.isDark
                  ? 'rgba(24,169,107,0.16)'
                  : '#ECF9F3',
              },
            ]}
          >
            <Text
              style={[
                styles.heroTagText,
                { color: t.isDark ? '#6EE7B7' : MINT_DEEP },
              ]}
            >
              独立开发 · 无广告 · 纯本地
            </Text>
          </View>

          <Text style={[styles.letter, { color: t.text2 }]}>
            所有功能全部免费，不收订阅费，也不联网上传数据。{'\n'}
            如果它对你有用，欢迎随心请我喝杯咖啡。
          </Text>
        </View>

        {/* 微信 / 支付宝弹性分段切换 */}
        <View
          style={[
            styles.segmentWrap,
            {
              backgroundColor: t.isDark ? 'rgba(255,255,255,0.07)' : '#EDF2F0',
              borderColor: t.hair,
            },
          ]}
        >
          <Animated.View
            style={[
              styles.segmentThumb,
              {
                backgroundColor: t.surface,
                transform: [{ translateX: thumbX }],
              },
            ]}
          />
          <SpringPressable
            onPress={handleSelectWechat}
            scaleTo={0.97}
            style={styles.segBtn}
          >
            <View style={styles.segBtnInner}>
              <View style={[styles.segDot, { backgroundColor: WECHAT_COLOR }]} />
              <Text
                style={[
                  styles.segText,
                  { color: isWechat ? WECHAT_COLOR : t.text2 },
                ]}
              >
                微信
              </Text>
            </View>
          </SpringPressable>
          <SpringPressable
            onPress={handleSelectAlipay}
            scaleTo={0.97}
            style={styles.segBtn}
          >
            <View style={styles.segBtnInner}>
              <View style={[styles.segDot, { backgroundColor: ALIPAY_COLOR }]} />
              <Text
                style={[
                  styles.segText,
                  { color: !isWechat ? ALIPAY_COLOR : t.text2 },
                ]}
              >
                支付宝
              </Text>
            </View>
          </SpringPressable>
        </View>

        {/* 纯净二维码卡片（仅保留二维码本体，无任何下方文字） */}
        <View style={styles.qrStage}>
          <View
            style={[
              styles.qrCard,
              {
                shadowColor: activeColor,
              },
            ]}
          >
            <View style={[styles.corner, styles.cTl, { borderColor: cornerColor }]} />
            <View style={[styles.corner, styles.cTr, { borderColor: cornerColor }]} />
            <View style={[styles.corner, styles.cBl, { borderColor: cornerColor }]} />
            <View style={[styles.corner, styles.cBr, { borderColor: cornerColor }]} />

            <Animated.View
              style={[
                styles.qrInner,
                { opacity: qrOpacity, transform: [{ scale: qrScale }] },
              ]}
            >
              <Image
                source={isWechat ? QR_WECHAT : QR_ALIPAY}
                style={styles.qrImage}
                resizeMode="contain"
              />
            </Animated.View>
          </View>
        </View>

        {/* 轻操作按钮 */}
        <View style={styles.actions}>
          <SpringPressable onPress={handleSaveQr} disabled={saving} scaleTo={0.98}>
            <View
              style={[
                styles.primaryBtn,
                {
                  backgroundColor: activeColor,
                  shadowColor: activeColor,
                  opacity: saving ? 0.72 : 1,
                },
              ]}
            >
              <Ionicons name="download-outline" size={17} color="#fff" />
              <Text style={styles.primaryBtnText}>
                {saving
                  ? '正在保存...'
                  : isWechat
                    ? '保存微信赞赏码'
                    : '保存支付宝赞赏码'}
              </Text>
            </View>
          </SpringPressable>

          <SpringPressable onPress={handleOpenScanner} scaleTo={0.98}>
            <View
              style={[
                styles.secondaryBtn,
                {
                  backgroundColor: t.surface,
                  borderColor: t.hair,
                },
              ]}
            >
              <Text style={[styles.secondaryBtnText, { color: t.text }]}>
                {isWechat ? '打开微信扫一扫' : '打开支付宝扫一扫'}
              </Text>
            </View>
          </SpringPressable>
        </View>

        <Text style={[styles.footerThanks, { color: t.text3 }]}>
          感谢你的使用与支持
        </Text>
      </ScrollView>

      {toastMsg ? (
        <View style={[styles.toastWrap, { bottom: Math.max(insets.bottom + 18, 26) }]} pointerEvents="none">
          <View style={styles.toastPill}>
            <Ionicons name="checkmark-circle" size={15} color="#4ADE80" />
            <Text style={styles.toastText}>{toastMsg}</Text>
          </View>
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  topMist: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 260,
  },
  headerRow: {
    paddingTop: 14,
    paddingHorizontal: 18,
    paddingBottom: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    position: 'relative',
  },
  grabberWrap: {
    position: 'absolute',
    top: 8,
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 2,
  },
  grabber: {
    width: 38,
    height: 4.5,
    borderRadius: 99,
    backgroundColor: 'rgba(130,145,140,0.34)',
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingHorizontal: 24,
    paddingTop: 6,
    alignItems: 'center',
  },
  hero: {
    alignItems: 'center',
    width: '100%',
    marginBottom: 18,
  },
  heroEmblem: {
    width: 56,
    height: 56,
    borderRadius: 19,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
    shadowColor: '#0F2E22',
    shadowOpacity: 0.08,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
  },
  heroTitle: {
    fontSize: 21,
    fontWeight: '700',
    letterSpacing: -0.4,
  },
  heroTag: {
    marginTop: 7,
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: 99,
  },
  heroTagText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  letter: {
    marginTop: 13,
    fontSize: 13,
    lineHeight: 21,
    textAlign: 'center',
    paddingHorizontal: 6,
  },
  segmentWrap: {
    width: SEG_WIDTH,
    height: 42,
    padding: SEG_PAD,
    borderRadius: 99,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
    marginBottom: 18,
  },
  segmentThumb: {
    position: 'absolute',
    top: SEG_PAD,
    left: SEG_PAD,
    width: THUMB_WIDTH,
    height: 42 - SEG_PAD * 2,
    borderRadius: 99,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
  },
  segBtn: {
    flex: 1,
    height: '100%',
    justifyContent: 'center',
  },
  segBtnInner: {
    width: '100%',
    height: 42 - SEG_PAD * 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  segDot: {
    width: 7.5,
    height: 7.5,
    borderRadius: 4,
  },
  segText: {
    fontSize: 13.5,
    fontWeight: '600',
  },
  qrStage: {
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
  },
  qrCard: {
    width: 244,
    height: 244,
    padding: 14,
    borderRadius: 28,
    backgroundColor: '#FFFFFF',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(20,36,31,0.08)',
    shadowOpacity: 0.14,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    alignItems: 'center',
    justifyContent: 'center',
  },
  qrInner: {
    width: '100%',
    height: '100%',
  },
  qrImage: {
    width: '100%',
    height: '100%',
    borderRadius: 14,
  },
  corner: {
    position: 'absolute',
    width: 14,
    height: 14,
  },
  cTl: {
    top: 9,
    left: 9,
    borderTopWidth: 2,
    borderLeftWidth: 2,
    borderTopLeftRadius: 8,
  },
  cTr: {
    top: 9,
    right: 9,
    borderTopWidth: 2,
    borderRightWidth: 2,
    borderTopRightRadius: 8,
  },
  cBl: {
    bottom: 9,
    left: 9,
    borderBottomWidth: 2,
    borderLeftWidth: 2,
    borderBottomLeftRadius: 8,
  },
  cBr: {
    bottom: 9,
    right: 9,
    borderBottomWidth: 2,
    borderRightWidth: 2,
    borderBottomRightRadius: 8,
  },
  actions: {
    width: '100%',
    marginTop: 22,
    gap: 10,
  },
  primaryBtn: {
    height: 48,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    shadowOpacity: 0.24,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 7 },
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '600',
  },
  secondaryBtn: {
    height: 44,
    borderRadius: 15,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    fontSize: 13.5,
    fontWeight: '500',
  },
  footerThanks: {
    marginTop: 22,
    fontSize: 12,
    letterSpacing: 0.2,
  },
  toastWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  toastPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(20,30,27,0.92)',
    paddingHorizontal: 15,
    paddingVertical: 10,
    borderRadius: 99,
  },
  toastText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '500',
  },
});
