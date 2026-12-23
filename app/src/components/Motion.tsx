import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  AppState,
  Easing,
  GestureResponderEvent,
  Insets,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

/**
 * 轻量物理弹簧按压容器（100% 原生驱动，不依赖第三方动画库）：
 * 按下轻缩至 scaleTo，松手自然回弹，替代生硬的纯透明度闪变。
 */
export const SpringPressable = React.memo(function SpringPressable({
  children,
  onPress,
  onLongPress,
  disabled,
  hitSlop,
  scaleTo = 0.965,
  style,
}: {
  children: React.ReactNode;
  onPress?: (e: GestureResponderEvent) => void;
  onLongPress?: (e: GestureResponderEvent) => void;
  disabled?: boolean;
  hitSlop?: number | Insets;
  scaleTo?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const scaleToRef = useRef(scaleTo);
  scaleToRef.current = scaleTo;

  const animateIn = useCallback(() => {
    Animated.spring(scale, {
      toValue: scaleToRef.current,
      speed: 45,
      bounciness: 0,
      useNativeDriver: true,
    }).start();
  }, [scale]);

  const animateOut = useCallback(() => {
    Animated.spring(scale, {
      toValue: 1,
      damping: 16,
      stiffness: 280,
      mass: 0.78,
      useNativeDriver: true,
    }).start();
  }, [scale]);

  const animStyle = useMemo(() => ({ transform: [{ scale }] }), [scale]);

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      disabled={disabled}
      hitSlop={hitSlop}
      onPressIn={disabled ? undefined : animateIn}
      onPressOut={disabled ? undefined : animateOut}
      style={style}
    >
      <Animated.View style={animStyle}>{children}</Animated.View>
    </Pressable>
  );
});

/**
 * 平滑数字滚动 Hook（easeOutCubic）：
 * 首次挂载或刚解除隐私掩码时直接展示目标值；切月份、切收支/预算、增删记账后 320ms 平滑滚向新值。
 */
export function useAnimatedNumber(target: number, durationMs = 320, enabled = true): number {
  const [display, setDisplay] = useState(target);
  const currentRef = useRef(target);
  const firstMountRef = useRef(true);
  const prevEnabledRef = useRef(enabled);

  useEffect(() => {
    const justReEnabled = !prevEnabledRef.current && enabled;
    prevEnabledRef.current = enabled;

    if (firstMountRef.current || !enabled || justReEnabled) {
      firstMountRef.current = false;
      currentRef.current = target;
      setDisplay(target);
      return;
    }

    const from = currentRef.current;
    if (Math.abs(target - from) < 0.005) {
      currentRef.current = target;
      setDisplay(target);
      return;
    }

    let rafId = 0;
    const startTs = Date.now();
    let lastCents = Math.round(from * 100);

    const tick = () => {
      const elapsed = Date.now() - startTs;
      const p = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - p, 3);
      const nextVal = from + (target - from) * eased;
      currentRef.current = nextVal;
      const nextCents = Math.round(nextVal * 100);
      if (p >= 1) {
        currentRef.current = target;
        setDisplay(target);
      } else {
        if (nextCents !== lastCents) {
          lastCents = nextCents;
          setDisplay(nextVal);
        }
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [target, durationMs, enabled]);

  return display;
}

/** 今日标识：克制柔和的呼吸小圆点（切后台自动暂停循环，省电零空转） */
export const TodayPulseDot = React.memo(function TodayPulseDot({ color }: { color: string }) {
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const createLoop = () =>
      Animated.loop(
        Animated.sequence([
          Animated.timing(pulse, {
            toValue: 1,
            duration: 1250,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
          Animated.timing(pulse, {
            toValue: 0,
            duration: 1250,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
        ])
      );

    let loop: Animated.CompositeAnimation | null = null;
    const startIfActive = (nextState?: string) => {
      const cur = typeof nextState === 'string' ? nextState : AppState.currentState;
      if (cur === 'active') {
        loop?.stop();
        loop = createLoop();
        loop.start();
      } else {
        loop?.stop();
        loop = null;
      }
    };
    startIfActive();
    const sub = AppState.addEventListener('change', startIfActive);
    return () => {
      sub.remove();
      loop?.stop();
    };
  }, [pulse]);

  const animStyle = useMemo(
    () => ({
      width: 6,
      height: 6,
      borderRadius: 3,
      backgroundColor: color,
      opacity: pulse.interpolate({
        inputRange: [0, 1],
        outputRange: [0.95, 0.38],
      }),
      transform: [
        {
          scale: pulse.interpolate({
            inputRange: [0, 1],
            outputRange: [1, 1.28],
          }),
        },
      ],
    }),
    [color, pulse]
  );

  return <Animated.View style={animStyle} />;
});

/**
 * 切月错落进场包裹器：
 * 仅在刚切换月份的 450ms 窗口内对前 4 组执行一次极短错落上浮，
 * 删除账单补位或长列表上下滚动复用时绝不二次闪烁。
 */
export const StaggerFadeCard = React.memo(function StaggerFadeCard({
  index,
  animKey,
  switchAt,
  children,
}: {
  index: number;
  animKey: number;
  switchAt: number;
  children: React.ReactNode;
}) {
  const initialFresh = animKey > 0 && index < 4 && Date.now() - switchAt < 450;
  const opacity = useRef(new Animated.Value(initialFresh ? 0 : 1)).current;
  const translateY = useRef(new Animated.Value(initialFresh ? 10 : 0)).current;
  const playedKeyRef = useRef<number>(initialFresh ? -1 : animKey);

  useEffect(() => {
    if (animKey <= 0 || index >= 4 || playedKeyRef.current === animKey) {
      return;
    }
    if (Date.now() - switchAt >= 450) {
      playedKeyRef.current = animKey;
      opacity.setValue(1);
      translateY.setValue(0);
      return;
    }
    playedKeyRef.current = animKey;
    opacity.setValue(0);
    translateY.setValue(10);
    const anim = Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: 230,
        delay: index * 35,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: 0,
        duration: 250,
        delay: index * 35,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [animKey, index, switchAt, opacity, translateY]);

  const animStyle = useMemo(
    () => ({ opacity, transform: [{ translateY }] }),
    [opacity, translateY]
  );

  return <Animated.View style={animStyle}>{children}</Animated.View>;
});

/**
 * 独立叶子滚动金额文本：60/120fps 平滑滚动且绝不触发父页面重渲染。
 */
export const RollingMoney = React.memo(function RollingMoney({
  value,
  format,
  enabled = true,
  durationMs = 300,
  style,
  numberOfLines,
  adjustsFontSizeToFit,
  minimumFontScale,
}: {
  value: number;
  format: (v: number) => string;
  enabled?: boolean;
  durationMs?: number;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
  adjustsFontSizeToFit?: boolean;
  minimumFontScale?: number;
}) {
  const animated = useAnimatedNumber(value, durationMs, enabled);
  return (
    <Text
      numberOfLines={numberOfLines}
      adjustsFontSizeToFit={adjustsFontSizeToFit}
      minimumFontScale={minimumFontScale}
      style={style}
    >
      {format(animated)}
    </Text>
  );
});

/** 平滑 180° 旋转折叠箭头 */
export const AnimatedRotateChevron = React.memo(function AnimatedRotateChevron({
  open,
  size = 14,
  color,
}: {
  open: boolean;
  size?: number;
  color: string;
}) {
  const anim = useRef(new Animated.Value(open ? 1 : 0)).current;
  const firstMountRef = useRef(true);
  useEffect(() => {
    if (firstMountRef.current) {
      firstMountRef.current = false;
      return;
    }
    const a = Animated.timing(anim, {
      toValue: open ? 1 : 0,
      duration: 210,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    a.start();
    return () => a.stop();
  }, [open, anim]);

  const animStyle = useMemo(
    () => ({
      transform: [
        {
          rotate: anim.interpolate({
            inputRange: [0, 1],
            outputRange: ['0deg', '180deg'],
          }),
        },
      ],
    }),
    [anim]
  );

  return (
    <Animated.View style={animStyle}>
      <Ionicons name="chevron-down" size={size} color={color} />
    </Animated.View>
  );
});

/**
 * 轻量方向滑移淡入容器：
 * 用于翻年/翻月、添加账户→新建账户推入、日历选日切换等克制过渡。
 */
export function SlideFadeView({
  triggerKey,
  direction = 'up',
  distance = 16,
  durationMs = 220,
  style,
  children,
}: {
  triggerKey: string | number;
  direction?: 'left' | 'right' | 'up';
  distance?: number;
  durationMs?: number;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const opacity = useRef(new Animated.Value(1)).current;
  const shift = useRef(new Animated.Value(0)).current;
  const prevKeyRef = useRef<string | number>(triggerKey);
  const optsRef = useRef({ direction, distance, durationMs });
  optsRef.current = { direction, distance, durationMs };

  useEffect(() => {
    if (prevKeyRef.current === triggerKey) return;
    prevKeyRef.current = triggerKey;
    const { direction: dir, distance: dist, durationMs: dur } = optsRef.current;
    const startVal = dir === 'left' ? -dist : dist;
    opacity.setValue(0);
    shift.setValue(startVal);
    const anim = Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: dur,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(shift, {
        toValue: 0,
        duration: dur + 20,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [triggerKey, opacity, shift]);

  const transform =
    direction === 'up' ? [{ translateY: shift }] : [{ translateX: shift }];

  return (
    <Animated.View style={[style, { opacity, transform }]}>
      {children}
    </Animated.View>
  );
}

/**
 * 优雅三点波浪思考动效（100% 原生驱动）：
 * 替代生硬的系统菊花转圈，用于 AI 对话生成与解析规则诊断思考态。
 */
export const ThinkingDots = React.memo(function ThinkingDots({
  color,
  size = 5,
  gap = 4,
}: {
  color: string;
  size?: number;
  gap?: number;
}) {
  const dots = useRef([
    new Animated.Value(0),
    new Animated.Value(0),
    new Animated.Value(0),
  ]).current;

  useEffect(() => {
    const loops = dots.map((val, idx) => {
      const seq = Animated.sequence([
        Animated.delay(idx * 150),
        Animated.loop(
          Animated.sequence([
            Animated.timing(val, {
              toValue: 1,
              duration: 360,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: true,
            }),
            Animated.timing(val, {
              toValue: 0,
              duration: 420,
              easing: Easing.inOut(Easing.sin),
              useNativeDriver: true,
            }),
            Animated.delay(240),
          ])
        ),
      ]);
      seq.start();
      return seq;
    });
    return () => {
      loops.forEach((l) => l.stop());
      dots.forEach((v) => v.setValue(0));
    };
  }, [dots]);

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap, height: size + 8 }}>
      {dots.map((val, idx) => (
        <Animated.View
          key={idx}
          style={{
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: color,
            opacity: val.interpolate({
              inputRange: [0, 1],
              outputRange: [0.35, 1],
            }),
            transform: [
              {
                translateY: val.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0, -3.2],
                }),
              },
              {
                scale: val.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.88, 1.1],
                }),
              },
            ],
          }}
        />
      ))}
    </View>
  );
});

/**
 * 极细柔和流光进度线（100% 原生驱动）：
 * 用于本地 AI 诊断思考卡片底部的克制进度呼吸感。
 */
export const ShimmerLine = React.memo(function ShimmerLine({
  color,
  trackColor,
  height = 2.5,
  style,
}: {
  color: string;
  trackColor: string;
  height?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const [width, setWidth] = useState(0);
  const pos = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (width <= 0) return;
    pos.setValue(0);
    const loop = Animated.loop(
      Animated.timing(pos, {
        toValue: 1,
        duration: 1650,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: true,
      })
    );
    loop.start();
    return () => loop.stop();
  }, [width, pos]);

  const barW = Math.max(48, Math.round(width * 0.42));
  const translateX = pos.interpolate({
    inputRange: [0, 1],
    outputRange: [-barW, width + 12],
  });

  return (
    <View
      onLayout={(e) => {
        const w = Math.round(e.nativeEvent.layout.width);
        if (w > 0 && w !== width) setWidth(w);
      }}
      style={[
        {
          height,
          borderRadius: height,
          backgroundColor: trackColor,
          overflow: 'hidden',
        },
        style,
      ]}
    >
      {width > 0 ? (
        <Animated.View
          style={{
            width: barW,
            height,
            borderRadius: height,
            backgroundColor: color,
            opacity: 0.78,
            transform: [{ translateX }],
          }}
        />
      ) : null}
    </View>
  );
});

/**
 * 挂载轻上浮淡入容器：
 * 仅在 enabled=true 时执行一次极短上浮淡入，适合新消息气泡、新弹出提示卡，绝不干扰历史列表回看。
 */
export const FadeSlideIn = React.memo(function FadeSlideIn({
  enabled = true,
  delayMs = 0,
  distance = 8,
  durationMs = 240,
  style,
  children,
}: {
  enabled?: boolean;
  delayMs?: number;
  distance?: number;
  durationMs?: number;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const opacity = useRef(new Animated.Value(enabled ? 0 : 1)).current;
  const translateY = useRef(new Animated.Value(enabled ? distance : 0)).current;
  const ranRef = useRef(!enabled);
  const optsRef = useRef({ delayMs, durationMs });
  optsRef.current = { delayMs, durationMs };

  useEffect(() => {
    if (!enabled) {
      ranRef.current = true;
      opacity.setValue(1);
      translateY.setValue(0);
      return;
    }
    if (ranRef.current) return;
    const { delayMs: delay, durationMs: dur } = optsRef.current;
    const anim = Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: dur,
        delay,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: 0,
        duration: dur + 20,
        delay,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);
    anim.start(({ finished }) => {
      if (finished) ranRef.current = true;
    });
    return () => anim.stop();
  }, [enabled, opacity, translateY]);

  const animStyle = useMemo(
    () => [style, { opacity, transform: [{ translateY }] }],
    [style, opacity, translateY]
  );

  return <Animated.View style={animStyle}>{children}</Animated.View>;
});

/**
 * 横向比例条平滑填充（全原生 GPU translateX 驱动，圆角零拉伸、零每帧布局重算）：
 * 适用于 AI 统计结果卡、跨月对比卡与 VIP 配额条。
 */
export const AnimatedFillBar = React.memo(function AnimatedFillBar({
  ratio,
  color,
  trackColor,
  height = 5,
  delayMs = 0,
  animateKey = 'default',
  animated = true,
  minRatio = 0.06,
}: {
  ratio: number;
  color: string;
  trackColor: string;
  height?: number;
  delayMs?: number;
  animateKey?: string;
  animated?: boolean;
  minRatio?: number;
}) {
  const safeRatio = Number.isFinite(ratio) ? ratio : 0;
  const clamped = Math.max(minRatio, Math.min(1, safeRatio));
  const [trackW, setTrackW] = useState(0);
  const anim = useRef(new Animated.Value(animated ? 0 : clamped)).current;
  const animatedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!animated) {
      animatedKeyRef.current = animateKey;
      anim.setValue(clamped);
      return;
    }
    if (trackW <= 0) return;
    const isFreshKey = animatedKeyRef.current !== animateKey;
    animatedKeyRef.current = animateKey;
    if (isFreshKey) {
      anim.setValue(0);
    }
    const a = Animated.timing(anim, {
      toValue: clamped,
      duration: isFreshKey ? 380 : 220,
      delay: isFreshKey ? delayMs : 0,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    a.start();
    return () => a.stop();
  }, [animateKey, clamped, delayMs, animated, trackW, anim]);

  const translateX = useMemo(
    () =>
      anim.interpolate({
        inputRange: [0, 1],
        outputRange: [-(trackW > 0 ? trackW : 1), 0],
        extrapolate: 'clamp',
      }),
    [anim, trackW]
  );

  return (
    <View
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        if (w > 0 && Math.abs(w - trackW) > 1) setTrackW(w);
      }}
      style={{
        height,
        borderRadius: height / 2,
        backgroundColor: trackColor,
        overflow: 'hidden',
      }}
    >
      <Animated.View
        style={{
          width: trackW > 0 ? trackW : 0,
          height,
          borderRadius: height / 2,
          backgroundColor: color,
          opacity: trackW > 0 ? 1 : 0,
          transform: [{ translateX }],
        }}
      />
    </View>
  );
});

/**
 * 通用丝滑弹簧分段控制器（100% 原生位移驱动，首帧无白字闪烁）：
 * 支持浅底卡片滑块（surface）或主题实色滑块（accent），可选每项前置图标。
 */
export type SpringSegmentBarProps<T extends string> = {
  items: ReadonlyArray<{ key: T; label: string; icon?: string }>;
  value: T;
  onChange: (next: T) => void;
  trackColor: string;
  thumbColor: string;
  activeTextColor: string;
  inactiveTextColor: string;
  activeIconColor?: string;
  inactiveIconColor?: string;
  thumbShadow?: boolean;
  isDark?: boolean;
  radius?: number;
  paddingVertical?: number;
  fontSize?: number;
  style?: StyleProp<ViewStyle>;
};

const segStyles = StyleSheet.create({
  track: {
    padding: 3,
  },
  row: {
    flexDirection: 'row',
    position: 'relative',
  },
  thumb: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
  },
  thumbShadowLight: {
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 2 },
  },
  thumbShadowDark: {
    shadowColor: '#000',
    shadowOpacity: 0.28,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 2 },
  },
  item: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 4,
  },
});

function SpringSegmentBarInner<T extends string>({
  items,
  value,
  onChange,
  trackColor,
  thumbColor,
  activeTextColor,
  inactiveTextColor,
  activeIconColor,
  inactiveIconColor,
  thumbShadow = false,
  isDark = false,
  radius = 13,
  paddingVertical = 8,
  fontSize = 12.5,
  style,
}: SpringSegmentBarProps<T>) {
  const [innerW, setInnerW] = useState(0);
  const activeIdx = Math.max(
    0,
    items.findIndex((item) => item.key === value)
  );
  const segW = items.length > 0 && innerW > 0 ? innerW / items.length : 0;
  const slideX = useRef(new Animated.Value(0)).current;
  const measuredRef = useRef(false);
  const prevSegWRef = useRef(0);
  const activeIdxRef = useRef(activeIdx);
  activeIdxRef.current = activeIdx;
  const itemCountRef = useRef(items.length);
  itemCountRef.current = items.length;
  const innerWRef = useRef(innerW);
  innerWRef.current = innerW;

  useEffect(() => {
    if (segW <= 0) return;
    const targetX = activeIdx * segW;
    if (!measuredRef.current || Math.abs(prevSegWRef.current - segW) > 0.5) {
      measuredRef.current = true;
      prevSegWRef.current = segW;
      slideX.setValue(targetX);
      return;
    }
    const anim = Animated.spring(slideX, {
      toValue: targetX,
      damping: 20,
      stiffness: 290,
      mass: 0.72,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [activeIdx, segW, slideX]);

  const handleLayout = useCallback(
    (e: { nativeEvent: { layout: { width: number } } }) => {
      const w = e.nativeEvent.layout.width;
      if (w > 0 && Math.abs(w - innerWRef.current) > 0.5) {
        const count = itemCountRef.current;
        const nextSegW = count > 0 ? w / count : 0;
        if (!measuredRef.current || Math.abs(prevSegWRef.current - nextSegW) > 0.5) {
          measuredRef.current = true;
          prevSegWRef.current = nextSegW;
          slideX.setValue(activeIdxRef.current * nextSegW);
        }
        setInnerW(w);
      }
    },
    [slideX]
  );

  const innerRadius = Math.max(8, radius - 3);

  return (
    <View
      style={[
        segStyles.track,
        {
          backgroundColor: trackColor,
          borderRadius: radius,
        },
        style,
      ]}
    >
      <View onLayout={handleLayout} style={segStyles.row}>
        {segW > 0 ? (
          <Animated.View
            pointerEvents="none"
            style={[
              segStyles.thumb,
              {
                width: segW,
                borderRadius: innerRadius,
                backgroundColor: thumbColor,
                transform: [{ translateX: slideX }],
              },
              thumbShadow
                ? isDark
                  ? segStyles.thumbShadowDark
                  : segStyles.thumbShadowLight
                : null,
            ]}
          />
        ) : null}

        {items.map((opt) => {
          const active = opt.key === value;
          return (
            <Pressable
              key={opt.key}
              onPress={() => onChange(opt.key)}
              style={({ pressed }) => [
                segStyles.item,
                {
                  paddingVertical,
                  borderRadius: innerRadius,
                  backgroundColor: segW === 0 && active ? thumbColor : 'transparent',
                  opacity: pressed ? 0.76 : 1,
                },
              ]}
            >
              {opt.icon ? (
                <Ionicons
                  name={opt.icon as any}
                  size={14}
                  color={
                    active
                      ? (activeIconColor ?? activeTextColor)
                      : (inactiveIconColor ?? inactiveTextColor)
                  }
                />
              ) : null}
              <Text
                numberOfLines={1}
                style={{
                  fontSize,
                  fontWeight: active ? '600' : '500',
                  color: active ? activeTextColor : inactiveTextColor,
                }}
              >
                {opt.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export const SpringSegmentBar = React.memo(SpringSegmentBarInner) as <T extends string>(
  props: SpringSegmentBarProps<T>
) => React.ReactElement;
