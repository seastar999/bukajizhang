import React, { useEffect, useMemo, useRef } from 'react';
import {
  Animated,
  Easing,
  Modal,
  PanResponder,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme';
import { pageSlideX } from '../pageSlide';
import { StatusBarFade } from './Glass';

/**
 * 侧滑返回页面容器。
 *
 * 包一层「手势优先层」：
 * · 页面上任意位置的横向右滑都能接管，子视图抢不走
 * · 左边缘有一条专用手势区，从第一像素就能跟手
 * · 页面圆角、跟手位移、主页视差复用全局 pageSlideX
 */
export function SwipeBackPage({
  visible,
  onClose,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  /** 渲染函数：拿 close() 给返回按钮用 */
  children: React.ReactNode | ((close: () => void) => React.ReactNode);
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width: pageW } = useWindowDimensions();
  const pageX = pageSlideX;

  const touchStartX = useRef(999);
  const refused = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const pageWRef = useRef(pageW);
  pageWRef.current = pageW;
  const wasVisibleRef = useRef(false);

  const closePage = (duration: number) => {
    Animated.timing(pageX, {
      toValue: pageWRef.current,
      duration,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) onCloseRef.current();
    });
  };

  const springBack = () => {
    Animated.spring(pageX, {
      toValue: 0,
      useNativeDriver: true,
      friction: 12,
      tension: 110,
    }).start();
  };



  /**
   * 整页手势：横向右滑就能接管。
   * 这里刻意不动 ScrollView 的 scrollEnabled，
   * 避免手势进行中触发重渲染把手势打断。
   */
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => {
          const nearEdge = touchStartX.current <= 34;
          if (nearEdge) return g.dx > 0.5 && Math.abs(g.dy) <= Math.abs(g.dx) * 0.9;
          return (
            g.dx > 4 &&
            (Math.abs(g.dy) <= Math.abs(g.dx) * 0.7 || Math.abs(g.dy) <= 18)
          );
        },
        onMoveShouldSetPanResponderCapture: (_, g) => {
          const nearEdge = touchStartX.current <= 34;
          if (nearEdge) return g.dx > 0.5 && Math.abs(g.dy) <= Math.abs(g.dx) * 0.9;
          return (
            g.dx > 4 &&
            (Math.abs(g.dy) <= Math.abs(g.dx) * 0.7 || Math.abs(g.dy) <= 18)
          );
        },
        onPanResponderGrant: (_, g) => {
          refused.current = false;
          pageX.stopAnimation();
          pageX.setValue(Math.max(0, Math.min(pageW, g.dx)));
        },
        onPanResponderMove: (_, g) => {
          if (Math.abs(g.dy) > 60 && Math.abs(g.dy) > Math.abs(g.dx) * 1.2) {
            refused.current = true;
            springBack();
            return;
          }
          pageX.setValue(Math.max(0, Math.min(pageW, g.dx)));
        },
        onPanResponderTerminationRequest: () => false,
        onPanResponderRelease: (_, g) => {
          if (refused.current) {
            refused.current = false;
            return;
          }
          if (g.dx > pageW * 0.22 || g.vx > 0.4) closePage(220);
          else springBack();
        },
        onPanResponderTerminate: springBack,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pageW]
  );

  /** 左边缘专用手势条 */
  const edgePan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onStartShouldSetPanResponderCapture: () => true,
        onPanResponderGrant: () => {
          refused.current = false;
          pageX.stopAnimation();
        },
        onPanResponderMove: (_, g) => {
          pageX.setValue(Math.max(0, Math.min(pageW, g.dx)));
        },
        onPanResponderRelease: (_, g) => {
          if (g.dx > pageW * 0.18 || g.vx > 0.4) closePage(220);
          else springBack();
        },
        onPanResponderTerminate: springBack,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pageW]
  );

  // 仅在 visible 从 false → true 打开时滑入，从 true → false 关闭时中止动画并复位（防止干扰共享 pageSlideX）
  useEffect(() => {
    let enterAnim: Animated.CompositeAnimation | null = null;
    if (visible && !wasVisibleRef.current) {
      touchStartX.current = 999;
      refused.current = false;
      pageX.stopAnimation();
      pageX.setValue(pageWRef.current);
      enterAnim = Animated.timing(pageX, {
        toValue: 0,
        duration: 300,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      });
      enterAnim.start();
    } else if (!visible && wasVisibleRef.current) {
      pageX.stopAnimation();
      pageX.setValue(pageWRef.current);
    }
    wasVisibleRef.current = visible;
    return () => {
      enterAnim?.stop();
    };
  }, [visible, pageX]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      presentationStyle="overFullScreen"
      onRequestClose={() => closePage(190)}
    >
      <View style={{ flex: 1, backgroundColor: 'transparent' }}>
        <Animated.View
          {...pan.panHandlers}
          onTouchStart={(e) => {
            touchStartX.current = e.nativeEvent.pageX;
          }}
          style={{
            flex: 1,
            backgroundColor: t.bg,
            borderRadius: Math.min(56, Math.round(pageW * 0.135)),
            overflow: 'hidden',
            transform: [{ translateX: pageX }],
          }}
        >
          {typeof children === 'function' ? children(() => closePage(190)) : children}
          <StatusBarFade />

          {/* 左边缘手势区（避开顶部按钮） */}
          <View
            {...edgePan.panHandlers}
            style={{
              position: 'absolute',
              left: 0,
              top: insets.top + 64,
              bottom: 0,
              width: 22,
              zIndex: 60,
            }}
          />
        </Animated.View>
      </View>
    </Modal>
  );
}
