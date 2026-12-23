import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Dimensions,
  Easing,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme';

/**
 * 键盘高度。
 * 不用 KeyboardAvoidingView —— 它用的是屏幕坐标，放进 Modal 里常常算多，
 * 导致面板被顶得比键盘还高。这里直接读键盘高度，手动让位。
 */
function useKeyboardHeight(active: boolean) {
  const [height, setHeight] = useState(0);

  useEffect(() => {
    if (!active) {
      setHeight((prev) => (prev === 0 ? prev : 0));
      return;
    }
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const subShow = Keyboard.addListener(showEvent, (e) => {
      const h = e.endCoordinates.height;
      setHeight((prev) => (Math.abs(prev - h) < 1 ? prev : h));
    });
    const subHide = Keyboard.addListener(hideEvent, () => {
      setHeight((prev) => (prev === 0 ? prev : 0));
    });

    return () => {
      subShow.remove();
      subHide.remove();
    };
  }, [active]);

  return height;
}

/**
 * 优雅双轨底部弹窗动画：
 * 底层暗色遮罩独立淡入/淡出（绝不跟着卡片上下拖拽阴影），
 * 上层面板按实际最大高度全幅弹性上滑/顺滑退场，并在关闭动画结束后再卸载节点。
 */
function useSheetTransition(visible: boolean, maxHeightRatio: number) {
  const slideDistance =
    Math.round(Dimensions.get('window').height * Math.min(1, Math.max(0.45, maxHeightRatio))) + 40;
  const [mounted, setMounted] = useState(visible);
  const backdropOpacity = useRef(new Animated.Value(0)).current;
  const panelTranslateY = useRef(new Animated.Value(slideDistance)).current;
  const animRef = useRef<Animated.CompositeAnimation | null>(null);
  const rafRef = useRef<number | null>(null);
  const slideDistRef = useRef(slideDistance);
  slideDistRef.current = slideDistance;

  useEffect(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    animRef.current?.stop();

    if (visible) {
      if (!mounted) {
        backdropOpacity.setValue(0);
        panelTranslateY.setValue(slideDistRef.current);
        setMounted(true);
        return;
      }
      // 等 Modal / View 完成原生挂载后的下一帧再启动动画，遮罩与面板同步平滑入场
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        const anim = Animated.parallel([
          Animated.timing(backdropOpacity, {
            toValue: 1,
            duration: 240,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
          Animated.spring(panelTranslateY, {
            toValue: 0,
            damping: 27,
            stiffness: 280,
            mass: 0.9,
            overshootClamping: true,
            useNativeDriver: true,
          }),
        ]);
        animRef.current = anim;
        anim.start();
      });
    } else if (mounted) {
      // 遮罩退场略慢于面板滑出（220ms vs 195ms），避免面板未离屏时遮罩先消失导致阴影悬浮突兀
      const anim = Animated.parallel([
        Animated.timing(backdropOpacity, {
          toValue: 0,
          duration: 220,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(panelTranslateY, {
          toValue: slideDistRef.current,
          duration: 195,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
      ]);
      animRef.current = anim;
      anim.start(({ finished }) => {
        if (finished) setMounted(false);
      });
    }
  }, [visible, mounted, backdropOpacity, panelTranslateY]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      animRef.current?.stop();
    };
  }, []);

  return { mounted, backdropOpacity, panelTranslateY };
}

/** 底部弹出层（独立 Modal 版：遮罩独立淡入淡出 + 面板独立上滑；关闭态完全跳过重渲染） */
export const BottomSheet = React.memo(
  function BottomSheet({
    visible,
    onClose,
    children,
    maxHeightRatio = 0.85,
  }: {
    visible: boolean;
    onClose: () => void;
    children: React.ReactNode;
    maxHeightRatio?: number;
  }) {
    const t = useTheme();
    const { mounted, backdropOpacity, panelTranslateY } = useSheetTransition(visible, maxHeightRatio);
    const keyboard = useKeyboardHeight(mounted);

    if (!mounted) return null;

    return (
      <Modal
        transparent
        visible={mounted}
        animationType="none"
        onRequestClose={onClose}
        statusBarTranslucent
      >
        <View
          pointerEvents={visible ? 'auto' : 'none'}
          style={[StyleSheet.absoluteFill, { justifyContent: 'flex-end', paddingBottom: keyboard }]}
        >
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose}>
            <Animated.View
              style={[
                StyleSheet.absoluteFill,
                {
                  opacity: backdropOpacity,
                  // 键盘弹起时调淡，避免输入法圆角两侧露出深色一条
                  backgroundColor:
                    keyboard > 0
                      ? 'rgba(0,0,0,0.06)'
                      : t.isDark
                        ? 'rgba(0,0,0,0.46)'
                        : 'rgba(0,0,0,0.22)',
                },
              ]}
            />
          </Pressable>

          <Animated.View
            style={{
              maxHeight: `${Math.round(maxHeightRatio * 100)}%`,
              borderTopLeftRadius: 28,
              borderTopRightRadius: 28,
              backgroundColor: t.surface,
              transform: [{ translateY: panelTranslateY }],
              shadowColor: '#000',
              shadowOpacity: t.isDark ? 0.22 : 0.05,
              shadowRadius: 10,
              shadowOffset: { width: 0, height: -2 },
            }}
          >
            <SheetPanel keyboard={keyboard}>{children}</SheetPanel>
          </Animated.View>
        </View>
      </Modal>
    );
  },
  (prev, next) => !prev.visible && !next.visible
);

/** 覆盖在已有 Modal 上的一层底部面板（zIndex: 70 确保完整覆盖顶部状态栏渐隐层；关闭态完全跳过重渲染） */
export const SheetOverlay = React.memo(
  function SheetOverlay({
    visible,
    onClose,
    children,
    maxHeightRatio = 0.9,
  }: {
    visible: boolean;
    onClose: () => void;
    children: React.ReactNode;
    maxHeightRatio?: number;
  }) {
    const t = useTheme();
    const { mounted, backdropOpacity, panelTranslateY } = useSheetTransition(visible, maxHeightRatio);
    const keyboard = useKeyboardHeight(mounted);
    if (!mounted) return null;

    return (
      <View
        pointerEvents={visible ? 'auto' : 'none'}
        style={[
          StyleSheet.absoluteFill,
          { justifyContent: 'flex-end', paddingBottom: keyboard, zIndex: 70, elevation: 70 },
        ]}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose}>
          <Animated.View
            style={[
              StyleSheet.absoluteFill,
              {
                opacity: backdropOpacity,
                backgroundColor:
                  keyboard > 0
                    ? 'rgba(0,0,0,0.06)'
                    : t.isDark
                      ? 'rgba(0,0,0,0.46)'
                      : 'rgba(0,0,0,0.22)',
              },
            ]}
          />
        </Pressable>

        <Animated.View
          style={{
            maxHeight: `${Math.round(maxHeightRatio * 100)}%`,
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            backgroundColor: t.surface,
            transform: [{ translateY: panelTranslateY }],
            shadowColor: '#000',
            shadowOpacity: t.isDark ? 0.22 : 0.05,
            shadowRadius: 10,
            shadowOffset: { width: 0, height: -2 },
          }}
        >
          <SheetPanel keyboard={keyboard}>{children}</SheetPanel>
        </Animated.View>
      </View>
    );
  },
  (prev, next) => !prev.visible && !next.visible
);

function SheetPanel({
  children,
  keyboard,
}: {
  children: React.ReactNode;
  keyboard: number;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();

  // 键盘起来时底部安全区失效；iOS 26 NativeTabs 下 insets.bottom 含底栏高度，弹窗内合理夹紧避免留白过大
  const bottom = keyboard > 0 ? 8 : Math.max(16, Math.min(insets.bottom, 28));

  return (
    <View
      style={{
        borderTopLeftRadius: 28,
        borderTopRightRadius: 28,
        paddingBottom: bottom,
        maxHeight: '100%',
        overflow: 'hidden',
        backgroundColor: t.surface,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderColor: t.isDark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.06)',
      }}
    >
      <View style={{ alignItems: 'center', paddingTop: 10, paddingBottom: 4 }}>
        <View
          style={{
            width: 36,
            height: 5,
            borderRadius: 3,
            backgroundColor: t.isDark ? 'rgba(255,255,255,0.28)' : 'rgba(0,0,0,0.14)',
          }}
        />
      </View>
      {children}
    </View>
  );
}
