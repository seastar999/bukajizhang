import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  AppState,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';
import { useStore } from '../store';
import { useTheme } from '../theme';
import {
  authenticatePrivacyLock,
  BiometryKind,
  biometryDisplayName,
  getBiometryType,
} from '../nativeSystem';

const BRAND_ICON = require('../../assets/icon.png');

/**
 * 全局 Face ID / 触控 ID 隐私锁遮罩：
 * 1) 冷启动或超期切回前台时自动触发面容解锁；
 * 2) 仅在面容未识别成功/用户取消时展示手动确认界面，避免多余点击；
 * 3) 切入后台瞬间铺上全屏毛玻璃，保护多任务卡片里的净资产与流水隐私。
 */
export const AppLockGate = React.memo(function AppLockGate({
  onLockStateChange,
}: {
  onLockStateChange?: (locked: boolean) => void;
}) {
  const t = useTheme();
  const { ready, state } = useStore();
  const enabled = Platform.OS === 'ios' && Boolean(state.privacyLock?.enabled);
  const timeoutSec = state.privacyLock?.timeoutSec ?? 60;

  const [biometry, setBiometry] = useState<BiometryKind>('faceid');
  const biometryRef = useRef<BiometryKind>('faceid');
  biometryRef.current = biometry;
  const [locked, setLocked] = useState(false);
  const [shieldVisible, setShieldVisible] = useState(false);
  const [awaitingManual, setAwaitingManual] = useState(false);
  const [statusHint, setStatusHint] = useState<string | undefined>(undefined);
  const [rendered, setRendered] = useState(false);

  const initCheckedRef = useRef(false);
  const authenticatingRef = useRef(false);
  const ignoreAppStateUntilRef = useRef(0);
  const leftAtRef = useRef<number | null>(null);
  const prevAppStateRef = useRef(AppState.currentState);
  const lockedRef = useRef(false);
  lockedRef.current = locked;

  const opacityAnim = useRef(new Animated.Value(0)).current;

  const needsInitialLock = ready && enabled && !initCheckedRef.current;
  const effectiveLocked = locked || needsInitialLock;

  useEffect(() => {
    if (!ready) return;
    onLockStateChange?.(effectiveLocked);
  }, [ready, effectiveLocked, onLockStateChange]);

  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    void getBiometryType().then((kind) => {
      biometryRef.current = kind;
      setBiometry(kind);
    });
  }, []);

  const triggerUnlock = useCallback(async () => {
    if (authenticatingRef.current) return;
    authenticatingRef.current = true;
    setAwaitingManual(false);
    setStatusHint(undefined);
    try {
      const label = biometryDisplayName(biometryRef.current);
      const res = await authenticatePrivacyLock(`使用${label}解锁咘咔记账`);
      ignoreAppStateUntilRef.current = Date.now() + 650;
      if (res.ok) {
        leftAtRef.current = null;
        setLocked(false);
        setShieldVisible(false);
        setAwaitingManual(false);
        setStatusHint(undefined);
      } else {
        setLocked(true);
        setShieldVisible(true);
        setAwaitingManual(true);
        setStatusHint(res.cancelled ? '点击下方按钮重新验证' : res.error || '未能识别，请点击重试');
      }
    } finally {
      authenticatingRef.current = false;
    }
  }, []);

  // 冷启动：store 就绪且已开启隐私锁 → 立即加锁并自动发起面容解锁
  useEffect(() => {
    if (!ready) return;
    if (!enabled) {
      initCheckedRef.current = true;
      setLocked(false);
      setShieldVisible(false);
      setAwaitingManual(false);
      return;
    }
    if (!initCheckedRef.current) {
      initCheckedRef.current = true;
      setLocked(true);
      setShieldVisible(true);
      setAwaitingManual(false);
      const timer = setTimeout(() => {
        void triggerUnlock();
      }, 120);
      return () => clearTimeout(timer);
    }
  }, [ready, enabled, triggerUnlock]);

  // 监听前后台切换：切后台瞬间模糊遮罩，切回超期则自动触发面容解锁
  useEffect(() => {
    if (!ready || !enabled) return;
    prevAppStateRef.current = AppState.currentState;
    leftAtRef.current = null;
    const sub = AppState.addEventListener('change', (next) => {
      const prev = prevAppStateRef.current;
      prevAppStateRef.current = next;

      // 系统 Face ID 弹窗本身会触发 active -> inactive -> active，必须忽略防递归死循环
      if (authenticatingRef.current || Date.now() < ignoreAppStateUntilRef.current) {
        return;
      }

      if (next === 'background' || next === 'inactive') {
        if (next === 'background' && leftAtRef.current === null) {
          leftAtRef.current = Date.now();
        }
        setShieldVisible(true);
        return;
      }

      if (next === 'active' && (prev === 'background' || prev === 'inactive')) {
        if (lockedRef.current) {
          setShieldVisible(true);
          void triggerUnlock();
          return;
        }
        const leftAt = leftAtRef.current;
        leftAtRef.current = null;
        const elapsedMs = leftAt ? Date.now() - leftAt : 0;
        const shouldLock = leftAt !== null && (timeoutSec === 0 || elapsedMs >= timeoutSec * 1000);
        if (shouldLock) {
          setLocked(true);
          setShieldVisible(true);
          setAwaitingManual(false);
          void triggerUnlock();
        } else {
          setShieldVisible(false);
        }
      }
    });
    return () => sub.remove();
  }, [ready, enabled, timeoutSec, triggerUnlock]);

  const showOverlay = enabled && (effectiveLocked || shieldVisible);
  const renderedRef = useRef(rendered);
  renderedRef.current = rendered;

  useEffect(() => {
    if (!showOverlay && !renderedRef.current) return;
    if (showOverlay) {
      setRendered(true);
    }
    const anim = Animated.timing(opacityAnim, {
      toValue: showOverlay ? 1 : 0,
      duration: showOverlay ? 140 : 200,
      useNativeDriver: true,
    });
    anim.start(({ finished }) => {
      if (finished && !showOverlay) {
        setRendered(false);
      }
    });
    return () => anim.stop();
  }, [showOverlay, opacityAnim]);

  if (!showOverlay && !rendered) return null;

  const bioLabel = biometryDisplayName(biometry);

  return (
    <Animated.View
      pointerEvents={showOverlay ? 'auto' : 'none'}
      style={[
        StyleSheet.absoluteFill,
        styles.overlay,
        { opacity: opacityAnim, zIndex: 9999 },
      ]}
    >
      <BlurView
        intensity={t.isDark ? 72 : 82}
        tint={t.isDark ? 'dark' : 'light'}
        style={StyleSheet.absoluteFill}
      />
      <View
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: t.isDark ? 'rgba(12,15,22,0.58)' : 'rgba(246,247,250,0.62)' },
        ]}
      />

      {locked && awaitingManual ? (
        <View
          style={[
            styles.card,
            {
              backgroundColor: t.surface,
              borderColor: t.cardBorder,
            },
          ]}
        >
          <Image source={BRAND_ICON} style={styles.logo} />
          <Text style={[styles.title, { color: t.text }]}>咘咔记账已锁定</Text>
          <Text style={[styles.sub, { color: t.text2 }]}>
            {statusHint ?? `请使用${bioLabel}解锁以查看账目与资产`}
          </Text>
          <Pressable
            onPress={() => void triggerUnlock()}
            style={({ pressed }) => [
              styles.unlockBtn,
              { backgroundColor: t.accent, opacity: pressed ? 0.85 : 1 },
            ]}
          >
            <Ionicons
              name={biometry === 'touchid' ? 'finger-print' : 'scan-outline'}
              size={18}
              color="#FFFFFF"
            />
            <Text style={styles.unlockBtnText}>使用{bioLabel}解锁</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.minimalCenter}>
          <Image source={BRAND_ICON} style={styles.logoMinimal} />
          {locked ? (
            <Text style={[styles.verifyingText, { color: t.text2 }]}>
              正在验证{bioLabel}…
            </Text>
          ) : null}
        </View>
      )}
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  overlay: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  minimalCenter: {
    alignItems: 'center',
    gap: 12,
  },
  logoMinimal: {
    width: 68,
    height: 68,
    borderRadius: 18,
  },
  verifyingText: {
    fontSize: 13.5,
    fontWeight: '500',
  },
  card: {
    width: '100%',
    maxWidth: 292,
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 26,
    paddingHorizontal: 22,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.14,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 10 },
  },
  logo: {
    width: 58,
    height: 58,
    borderRadius: 16,
    marginBottom: 14,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  sub: {
    fontSize: 13,
    textAlign: 'center',
    marginTop: 6,
    marginBottom: 20,
    lineHeight: 19,
  },
  unlockBtn: {
    width: '100%',
    height: 46,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  unlockBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
  },
});
