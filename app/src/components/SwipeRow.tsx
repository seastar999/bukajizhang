import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  LayoutChangeEvent,
  PanResponder,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

/**
 * 左滑露出删除钮；滑过一半才直接删除。
 *
 * 手感设计：
 * · 拖拽带阻尼，越往左越"重"
 * · 露出删除钮只需要滑 72pt
 * · 自动删除必须滑过整行宽度的 52%（避免误删）
 * · 全程 useNativeDriver: true 跑在原生 UI 线程
 */

const ACTION_WIDTH = 72;
const BTN = 44;
const DRAG_RATIO = 1;
const RUBBER = 0.62;
const RUBBER_FROM = 0.6;

let activeClose: (() => void) | null = null;

/** 列表开始滚动时，把打开的行收回去 */
export function closeSwipeRows() {
  activeClose?.();
}

const SwipeRowBody = React.memo(function SwipeRowBody({
  translate,
  panHandlers,
  children,
}: {
  translate: Animated.Value;
  panHandlers: ReturnType<typeof PanResponder.create>['panHandlers'];
  children: React.ReactNode;
}) {
  const animStyle = useMemo(() => ({ transform: [{ translateX: translate }] }), [translate]);
  return (
    <Animated.View style={animStyle} {...panHandlers}>
      {children}
    </Animated.View>
  );
});

export const SwipeRow = React.memo(function SwipeRow({
  children,
  onDelete,
  disabled = false,
  actionWidth = ACTION_WIDTH,
}: {
  children: React.ReactNode;
  onDelete: () => void;
  disabled?: boolean;
  actionWidth?: number;
}) {
  const translate = useRef(new Animated.Value(0)).current;
  const openRef = useRef(false);
  const deletingRef = useRef(false);
  const startX = useRef(0);
  const grantDx = useRef(0);
  const widthRef = useRef(360);
  const lastX = useRef(0);
  const [open, setOpen] = useState(false);

  const onDeleteRef = useRef(onDelete);
  onDeleteRef.current = onDelete;

  const snap = useCallback(
    (to: number, velocity = 0) => {
      Animated.spring(translate, {
        toValue: to,
        velocity,
        useNativeDriver: true,
        damping: 26,
        stiffness: 320,
        mass: 0.72,
      }).start();
    },
    [translate]
  );

  const doClose = useCallback(
    (velocity = 0) => {
      lastX.current = 0;
      openRef.current = false;
      setOpen(false);
      if (activeClose === doClose) activeClose = null;
      snap(0, velocity);
    },
    [snap]
  );

  useEffect(() => {
    return () => {
      if (activeClose === doClose) activeClose = null;
    };
  }, [doClose]);

  const doOpen = useCallback(
    (velocity = 0) => {
      if (disabled) return;
      if (activeClose && activeClose !== doClose) activeClose();
      activeClose = doClose;
      lastX.current = -actionWidth;
      openRef.current = true;
      setOpen(true);
      snap(-actionWidth, velocity);
    },
    [disabled, actionWidth, doClose, snap]
  );

  const doDelete = useCallback(() => {
    if (disabled || deletingRef.current) return;
    deletingRef.current = true;
    openRef.current = false;
    setOpen(false);
    if (activeClose === doClose) activeClose = null;
    Animated.timing(translate, {
      toValue: -widthRef.current,
      duration: 150,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) onDeleteRef.current();
      else deletingRef.current = false;
    });
  }, [disabled, doClose, translate]);

  const shouldCaptureHorizontal = (_: unknown, g: { dx: number; dy: number }) =>
    !disabled &&
    Math.abs(g.dx) > 5 &&
    Math.abs(g.dx) > Math.abs(g.dy) * 1.15 &&
    (openRef.current || g.dx < 0);

  const responder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: shouldCaptureHorizontal,
        onMoveShouldSetPanResponderCapture: shouldCaptureHorizontal,
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
        onPanResponderGrant: (_, g) => {
          translate.stopAnimation();
          grantDx.current = g.dx;
          startX.current = openRef.current ? -actionWidth : 0;
          lastX.current = startX.current;
          if (!openRef.current && activeClose && activeClose !== doClose) {
            activeClose();
          }
        },
        onPanResponderMove: (_, g) => {
          const delta = g.dx - grantDx.current;
          if (delta > 0 && !openRef.current) {
            translate.setValue(0);
            lastX.current = 0;
            return;
          }

          const rowWidth = widthRef.current;
          const softFrom = rowWidth * RUBBER_FROM;
          let x = startX.current + delta * DRAG_RATIO;

          if (-x > softFrom) {
            const extra = -x - softFrom;
            x = -(softFrom + extra * RUBBER);
          }
          const maxDrag = rowWidth * 0.82;
          x = Math.max(-maxDrag, Math.min(0, x));
          lastX.current = x;
          translate.setValue(x);
        },
        onPanResponderRelease: (_, g) => {
          const rowWidth = widthRef.current;
          const total = lastX.current;
          const deleteAt = rowWidth * 0.52;
          const flingDeleteAt = rowWidth * 0.44;
          const fling = g.vx <= -1.15;

          if (total <= -deleteAt || (fling && total <= -flingDeleteAt)) {
            doDelete();
            return;
          }
          if (openRef.current) {
            if (g.vx >= 0.35 || total > -actionWidth * 0.65) {
              doClose(g.vx);
            } else {
              doOpen(g.vx);
            }
            return;
          }
          if (total <= -actionWidth * 0.42 || (g.vx <= -0.35 && total <= -12)) {
            doOpen(g.vx);
          } else {
            doClose(g.vx);
          }
        },
        onPanResponderTerminate: () => {
          lastX.current = openRef.current ? -actionWidth : 0;
          if (openRef.current) snap(-actionWidth);
          else snap(0);
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [disabled, actionWidth, translate, doClose, doOpen, doDelete, snap]
  );

  // 原生驱动的右侧滑入揭示（不动画 width）
  const btnTranslateX = useMemo(
    () =>
      translate.interpolate({
        inputRange: [-actionWidth, 0],
        outputRange: [0, actionWidth],
        extrapolate: 'clamp',
      }),
    [translate, actionWidth]
  );
  const btnOpacity = useMemo(
    () =>
      translate.interpolate({
        inputRange: [-actionWidth * 0.8, -12, 0],
        outputRange: [1, 0.35, 0],
        extrapolate: 'clamp',
      }),
    [translate, actionWidth]
  );

  const handleLayout = useCallback((e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    if (w > 0) widthRef.current = w;
  }, []);

  const handleCloseTap = useCallback(() => doClose(), [doClose]);

  const actionWrapStyle = useMemo(
    () => [styles.actionWrap, { width: actionWidth }],
    [actionWidth]
  );
  const actionAnimStyle = useMemo(
    () => [
      styles.actionInner,
      {
        width: actionWidth,
        opacity: btnOpacity,
        transform: [{ translateX: btnTranslateX }],
      },
    ],
    [actionWidth, btnOpacity, btnTranslateX]
  );
  const dismissMaskStyle = useMemo(
    () => [styles.dismissMask, { right: actionWidth }],
    [actionWidth]
  );

  return (
    <View style={styles.clip} onLayout={handleLayout}>
      <View pointerEvents={open ? 'auto' : 'box-none'} style={actionWrapStyle}>
        <Animated.View style={actionAnimStyle}>
          <Pressable
            onPress={doDelete}
            hitSlop={10}
            style={({ pressed }) => (pressed ? [styles.delBtn, styles.delBtnPressed] : styles.delBtn)}
          >
            <Ionicons name="trash-outline" size={20} color="#FF453A" />
          </Pressable>
        </Animated.View>
      </View>

      <SwipeRowBody translate={translate} panHandlers={responder.panHandlers}>
        {children}
      </SwipeRowBody>

      {open ? <Pressable onPress={handleCloseTap} style={dismissMaskStyle} /> : null}
    </View>
  );
});

const styles = StyleSheet.create({
  clip: {
    overflow: 'hidden',
  },
  actionWrap: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionInner: {
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  delBtn: {
    width: BTN,
    height: BTN,
    borderRadius: BTN / 2,
    backgroundColor: 'rgba(255,69,58,0.10)',
    borderWidth: 0.5,
    borderColor: 'rgba(255,69,58,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  delBtnPressed: {
    opacity: 0.72,
    transform: [{ scale: 0.94 }],
  },
  dismissMask: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
  },
});
