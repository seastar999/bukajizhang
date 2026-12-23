import React from 'react';
import { Platform, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  GlassContainer,
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
} from 'expo-glass-effect';
import { useTheme, accent } from '../theme';
import { AppIcon } from './AppIcon';

/**
 * 液态玻璃（iOS 26 Liquid Glass）。
 *
 * 有原生 API 就用系统的 GlassView / GlassContainer；
 * 没有（Expo Go 以外的旧系统、低版本 iOS）就降级成毛玻璃 + 半透明底色。
 */
const NATIVE_GLASS: boolean = (() => {
  try {
    return isGlassEffectAPIAvailable() && isLiquidGlassAvailable();
  } catch {
    return false;
  }
})();

export function usingNativeGlass() {
  return NATIVE_GLASS;
}

/** 液态玻璃容器：让内部相邻的 GlassView 产生原生融合 / 液滴变形（UIGlassContainerEffect） */
export function LiquidGlassContainer({
  spacing = 12,
  style,
  children,
}: {
  spacing?: number;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
}) {
  if (NATIVE_GLASS) {
    return (
      <GlassContainer spacing={spacing} style={style}>
        {children}
      </GlassContainer>
    );
  }
  return <View style={style}>{children}</View>;
}

/** 页面背景：纯色，不做渐变 */
export function PageBackground() {
  const t = useTheme();
  return <View style={[StyleSheet.absoluteFill, { backgroundColor: t.bg }]} />;
}

function hexToRgba(hex: string, alpha: number, fallbackDark: boolean): string {
  const clean = (hex || '').trim().replace(/^#/, '');
  let r = fallbackDark ? 0 : 245;
  let g = fallbackDark ? 0 : 246;
  let b = fallbackDark ? 0 : 246;
  if (/^[0-9A-Fa-f]{6}$/.test(clean)) {
    r = parseInt(clean.slice(0, 2), 16);
    g = parseInt(clean.slice(2, 4), 16);
    b = parseInt(clean.slice(4, 6), 16);
  } else if (/^[0-9A-Fa-f]{3}$/.test(clean)) {
    r = parseInt(clean[0] + clean[0], 16);
    g = parseInt(clean[1] + clean[1], 16);
    b = parseInt(clean[2] + clean[2], 16);
  }
  return `rgba(${r},${g},${b},${alpha})`;
}

/**
 * 顶部状态栏渐隐保护带：
 * 7 档余弦缓动渐变，状态栏/灵动岛区域完全不透字，下方平滑消融无生硬分界线，
 * 静止时对首张卡片顶部零雾感，向上滚动时内容柔和淡出。
 */
export function StatusBarFade() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  if (insets.top <= 0) return null;

  const height = insets.top + 12;
  const colors = [
    hexToRgba(t.bg, 1, t.isDark),
    hexToRgba(t.bg, 0.99, t.isDark),
    hexToRgba(t.bg, 0.92, t.isDark),
    hexToRgba(t.bg, 0.72, t.isDark),
    hexToRgba(t.bg, 0.42, t.isDark),
    hexToRgba(t.bg, 0.14, t.isDark),
    hexToRgba(t.bg, 0, t.isDark),
  ] as const;

  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        height,
        zIndex: 50,
      }}
    >
      <LinearGradient
        colors={colors}
        locations={[0, 0.62, 0.71, 0.8, 0.88, 0.95, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={{ flex: 1 }}
      />
    </View>
  );
}

type GlassLayerProps = {
  radius: number;
  tint?: string;
  interactive?: boolean;
  /** regular：常规玻璃；clear：更透明 */
  variant?: 'regular' | 'clear';
  /** 是否显示顶部高光（仅非原生降级态使用，原生态由 UIGlassEffect 自身光学计算） */
  highlight?: boolean;
};

/** 玻璃材质本体（绝对定位填满父容器） */
export function GlassLayer({
  radius,
  tint,
  interactive,
  variant = 'regular',
  highlight,
}: GlassLayerProps) {
  const t = useTheme();

  if (NATIVE_GLASS) {
    return (
      <GlassView
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { borderRadius: radius }]}
        glassEffectStyle={variant}
        isInteractive={interactive}
        tintColor={tint}
        colorScheme={t.isDark ? 'dark' : 'light'}
      />
    );
  }

  return (
    <>
      <BlurView
        intensity={variant === 'clear' ? 40 : 60}
        tint={t.blurTint}
        style={StyleSheet.absoluteFill}
      />
      <View
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: tint ?? t.glassStrong },
        ]}
      />
      {highlight ? (
        <LinearGradient
          pointerEvents="none"
          colors={
            t.isDark
              ? ['rgba(255,255,255,0.16)', 'rgba(255,255,255,0)']
              : ['rgba(255,255,255,0.9)', 'rgba(255,255,255,0)']
          }
          start={{ x: 0, y: 0 }}
          end={{ x: 0.35, y: 1 }}
          style={[StyleSheet.absoluteFill, { borderRadius: radius }]}
        />
      ) : null}
    </>
  );
}

type GlassProps = {
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  radius?: number;
  padding?: number;
  /** 默认就是玻璃；传 false 变回实底卡片 */
  glass?: boolean;
  /** 玻璃染色 */
  tint?: string;
  /** 玻璃交互反馈（点击会有一点点形变） */
  interactive?: boolean;
  /** 玻璃风格 */
  variant?: 'regular' | 'clear';
  /** 是否显示顶部高光，默认开（仅降级模式生效） */
  highlight?: boolean;
};

/** 卡片：默认液态玻璃 */
export function GlassCard({
  children,
  style,
  radius = 26,
  padding = 0,
  glass = false,
  tint,
  interactive = false,
  variant = 'regular',
  highlight = true,
}: GlassProps) {
  const t = useTheme();
  const useNative = glass && NATIVE_GLASS;
  const resolvedTint =
    tint ??
    (useNative
      ? t.isDark
        ? 'rgba(36,36,42,0.42)'
        : 'rgba(255,255,255,0.48)'
      : undefined);

  return (
    <View
      style={[
        {
          borderRadius: radius,
          shadowColor: '#000',
          shadowOpacity: useNative ? 0 : t.isDark ? 0.35 : 0.06,
          shadowRadius: 16,
          shadowOffset: { width: 0, height: 8 },
        },
        style,
      ]}
    >
      <View
        style={{
          borderRadius: radius,
          borderWidth: useNative ? 0 : Math.max(StyleSheet.hairlineWidth, 0.5),
          borderColor: glass ? t.glassBorder : t.cardBorder,
          overflow: 'hidden',
          backgroundColor: glass
            ? Platform.OS === 'ios'
              ? 'transparent'
              : t.surface
            : t.surface,
        }}
      >
        {glass ? (
          <GlassLayer
            radius={radius}
            tint={resolvedTint}
            interactive={interactive}
            variant={variant}
            highlight={highlight}
          />
        ) : null}
        <View style={{ padding }}>{children}</View>
      </View>
    </View>
  );
}

/** 纯玻璃面：底栏、面板、圆钮之类，不带白底和阴影 */
export function GlassSurface({
  radius,
  style,
  children,
  interactive = false,
  tint,
  variant = 'regular',
  highlight = false,
}: {
  radius: number;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
  interactive?: boolean;
  tint?: string;
  variant?: 'regular' | 'clear';
  highlight?: boolean;
}) {
  return (
    <View
      style={[
        { borderRadius: radius, overflow: NATIVE_GLASS ? 'visible' : 'hidden' },
        style,
      ]}
    >
      <GlassLayer
        radius={radius}
        tint={tint}
        interactive={interactive}
        variant={variant}
        highlight={highlight}
      />
      {children}
    </View>
  );
}

/** 圆形图标（1px 极淡同色外环描边提升精致感） */
export function IconBadge({
  name,
  color,
  size = 40,
}: {
  name: string;
  color: string;
  size?: number;
}) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: color + '20',
        borderWidth: 1,
        borderColor: color + '28',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <AppIcon name={name} size={size * 0.45} color={color} />
    </View>
  );
}

/** 细分割线 */
export function Hairline({ style }: { style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return <View style={[{ height: StyleSheet.hairlineWidth, backgroundColor: t.hair }, style]} />;
}

/** 主按钮：主题色渐变 */
export function PrimaryButton({
  label,
  onPress,
  disabled,
  color,
  flat,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  color?: string;
  /** 去掉主题色投影，适合放在卡片/面板底部 */
  flat?: boolean;
}) {
  const base = color ?? accent;
  return (
    <Pressable onPress={onPress} disabled={disabled}>
      {({ pressed }) => (
        <View
          style={{
            borderRadius: 18,
            shadowColor: base,
            shadowOpacity: flat || disabled ? 0 : 0.28,
            shadowRadius: 16,
            shadowOffset: { width: 0, height: 8 },
            opacity: disabled ? 0.45 : pressed ? 0.88 : 1,
            transform: [{ scale: pressed ? 0.975 : 1 }],
          }}
        >
          <LinearGradient
            colors={[base, base + 'DD']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={{
              height: 54,
              borderRadius: 18,
              alignItems: 'center',
              justifyContent: 'center',
              borderWidth: 1,
              borderColor: 'rgba(255,255,255,0.22)',
            }}
          >
            <Text style={{ color: '#fff', fontSize: 17, fontWeight: '600' }}>{label}</Text>
          </LinearGradient>
        </View>
      )}
    </Pressable>
  );
}
