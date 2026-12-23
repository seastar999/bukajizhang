import React, {
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Animated,
  Easing,
  Keyboard,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AddScreen } from '../screens/AddScreen';
import { useTheme } from '../theme';

type OpenAddOptions = {
  initialDate?: number;
  initialAccountId?: string;
  initialDirection?: 'expense' | 'income' | 'transfer';
};

type AddSheetContextValue = {
  openAdd: (opts?: OpenAddOptions) => void;
};

type AddSheetModalHandle = {
  open: (opts?: OpenAddOptions) => void;
};

const AddSheetContext = createContext<AddSheetContextValue | null>(null);

export function useAddSheet() {
  const value = useContext(AddSheetContext);
  if (!value) throw new Error('useAddSheet must be used inside AddSheetProvider');
  return value;
}

/**
 * 官方 NativeTabs 下的“记一笔”入口：底栏居中 Tab 负责打开这个抽屉面板。
 * 将状态与键盘监听彻底隔离到同级 AddSheetModal，开合与键盘升降 0 次波及根应用子树。
 */
export function AddSheetProvider({ children }: { children: React.ReactNode }) {
  const modalRef = useRef<AddSheetModalHandle>(null);

  const openAdd = useCallback((opts?: OpenAddOptions) => {
    modalRef.current?.open(opts);
  }, []);

  const value = useMemo(() => ({ openAdd }), [openAdd]);

  return (
    <AddSheetContext.Provider value={value}>
      {children}
      <AddSheetModal ref={modalRef} />
    </AddSheetContext.Provider>
  );
}

const AddSheetModal = React.memo(
  forwardRef<AddSheetModalHandle>(function AddSheetModal(_props, ref) {
    const t = useTheme();
    const { width, height: winH } = useWindowDimensions();
    const insets = useSafeAreaInsets();
    const [adding, setAdding] = useState(false);
    const [addOpts, setAddOpts] = useState<OpenAddOptions>({});
    const [openSeq, setOpenSeq] = useState(0);
    const panelY = useRef(new Animated.Value(0)).current;
    const [kbHeight, setKbHeight] = useState(0);
    const overlap = kbHeight > 0 ? 24 : 0;
    const panelTopGap = kbHeight > 0 ? insets.top : insets.top + 200;
    const panelH = Math.max(320, winH - kbHeight + overlap - panelTopGap);
    const topGapRef = useRef(panelTopGap);
    topGapRef.current = panelTopGap;
    const panelTouchY = useRef(0);
    const kbRef = useRef(0);
    kbRef.current = kbHeight;
    const closingRef = useRef(false);
    const closeAnimRef = useRef<Animated.CompositeAnimation | null>(null);
    const prevAddingRef = useRef(false);

    const panelHAnim = useRef(new Animated.Value(panelH)).current;
    const padAnim = useRef(new Animated.Value(0)).current;
    const addScrollY = useRef(0);
    const addOpacity = useRef(new Animated.Value(0)).current;
    const winHRef = useRef(winH);
    winHRef.current = winH;
    const panelHRef = useRef(panelH);
    panelHRef.current = panelH;

    useImperativeHandle(
      ref,
      () => ({
        open(opts?: OpenAddOptions) {
          if (closeAnimRef.current) {
            closeAnimRef.current.stop();
            closeAnimRef.current = null;
          }
          closingRef.current = false;
          setAddOpts(opts ?? {});
          setOpenSeq((n) => n + 1);
          setAdding(true);
        },
      }),
      []
    );

    // 仅在抽屉打开期间监听键盘事件，关闭后彻底注销，避免在首页/AI/规则页打字时后台空跑重渲染
    useEffect(() => {
      if (!adding) {
        setKbHeight((prev) => (prev === 0 ? prev : 0));
        return;
      }
      const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
      const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
      const subShow = Keyboard.addListener(showEvt, (e) => {
        const h = e.endCoordinates.height;
        setKbHeight((prev) => (Math.abs(prev - h) < 1 ? prev : h));
      });
      const subHide = Keyboard.addListener(hideEvt, () => {
        setKbHeight((prev) => (prev === 0 ? prev : 0));
      });
      return () => {
        subShow.remove();
        subHide.remove();
      };
    }, [adding]);

    // 仅在抽屉已打开后的键盘/尺寸变化时执行平滑高度过渡，跳过开窗首帧避免与进场动画抢帧
    useEffect(() => {
      const wasAdding = prevAddingRef.current;
      prevAddingRef.current = adding;
      if (!adding || !wasAdding) return;
      const anim = Animated.parallel([
        Animated.timing(panelHAnim, {
          toValue: panelH,
          duration: 260,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: false,
        }),
        Animated.timing(padAnim, {
          toValue: Math.max(0, kbHeight - overlap),
          duration: 260,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: false,
        }),
      ]);
      anim.start();
      return () => anim.stop();
    }, [adding, panelH, kbHeight, overlap, panelHAnim, padAnim]);

    const closePanel = useCallback(
      (duration = 200) => {
        if (closingRef.current) return;
        closingRef.current = true;
        Keyboard.dismiss();
        const anim = Animated.parallel([
          Animated.timing(panelY, {
            toValue: Math.max(winHRef.current, panelHRef.current + 60),
            duration,
            easing: Easing.in(Easing.cubic),
            useNativeDriver: true,
          }),
          Animated.timing(addOpacity, {
            toValue: 0,
            duration,
            useNativeDriver: true,
          }),
        ]);
        closeAnimRef.current = anim;
        anim.start(({ finished }) => {
          if (closeAnimRef.current === anim) closeAnimRef.current = null;
          closingRef.current = false;
          if (finished) setAdding(false);
        });
      },
      [panelY, addOpacity]
    );

    const handleClose = useCallback(() => {
      closePanel();
    }, [closePanel]);

    const panelPan = useMemo(
      () =>
        PanResponder.create({
          onStartShouldSetPanResponder: () => true,
          onStartShouldSetPanResponderCapture: () => true,
          onMoveShouldSetPanResponder: () => true,
          onMoveShouldSetPanResponderCapture: () => true,
          onPanResponderGrant: () => panelY.stopAnimation(),
          onPanResponderMove: (_, g) => {
            panelY.setValue(Math.max(0, g.dy));
          },
          onPanResponderRelease: (_, g) => {
            if (g.dy > 110 || g.vy > 0.7) {
              closePanel(180);
              return;
            }
            Animated.spring(panelY, {
              toValue: 0,
              useNativeDriver: true,
              friction: 12,
              tension: 110,
            }).start();
          },
          onPanResponderTerminate: () =>
            Animated.spring(panelY, { toValue: 0, useNativeDriver: true }).start(),
        }),
      [panelY, closePanel]
    );

    const panelGrabPan = useMemo(
      () =>
        PanResponder.create({
          onMoveShouldSetPanResponderCapture: (_, g) =>
            addScrollY.current <= 2 &&
            g.dy > 12 &&
            Math.abs(g.dy) > Math.abs(g.dx) * 1.2 &&
            panelTouchY.current - topGapRef.current < 120,
          onPanResponderGrant: () => panelY.stopAnimation(),
          onPanResponderMove: (_, g) => {
            panelY.setValue(Math.max(0, g.dy));
          },
          onPanResponderRelease: (_, g) => {
            if (g.dy > 110 || g.vy > 0.7) closePanel(180);
            else
              Animated.spring(panelY, {
                toValue: 0,
                useNativeDriver: true,
                friction: 12,
                tension: 110,
              }).start();
          },
          onPanResponderTerminate: () =>
            Animated.spring(panelY, { toValue: 0, useNativeDriver: true }).start(),
        }),
      [panelY, closePanel]
    );

    useEffect(() => {
      if (!adding) return;
      addScrollY.current = 0;
      panelHAnim.setValue(panelHRef.current);
      padAnim.setValue(Math.max(0, kbRef.current - 24));
      panelY.setValue(panelHRef.current);
      addOpacity.setValue(0);
      const enterAnim = Animated.parallel([
        Animated.timing(panelY, {
          toValue: 0,
          duration: 280,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(addOpacity, {
          toValue: 1,
          duration: 200,
          useNativeDriver: true,
        }),
      ]);
      enterAnim.start();
      return () => enterAnim.stop();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [adding]);

    return (
      <Modal
        visible={adding}
        transparent
        animationType="none"
        presentationStyle="overFullScreen"
        onRequestClose={handleClose}
      >
        <Animated.View style={[styles.overlayRoot, { paddingBottom: padAnim }]}>
          <Animated.View style={[styles.backdrop, { opacity: addOpacity }]}>
            <Pressable style={styles.flex1} onPress={handleClose} />
          </Animated.View>

          <Animated.View style={{ width, transform: [{ translateY: panelY }] }}>
            <Animated.View
              {...panelGrabPan.panHandlers}
              onTouchStart={(e) => {
                panelTouchY.current = e.nativeEvent.pageY;
              }}
              style={[
                styles.sheetBox,
                {
                  width,
                  height: panelHAnim,
                  backgroundColor: t.bg,
                },
              ]}
            >
              <View {...panelPan.panHandlers} style={styles.grabZone}>
                <View style={styles.grabBar} />
              </View>

              <View style={styles.topSpacer} />
              <View style={styles.flex1}>
                {adding ? (
                  <AddScreen
                    key={openSeq}
                    onClose={handleClose}
                    initialDate={addOpts.initialDate}
                    initialAccountId={addOpts.initialAccountId}
                    initialDirection={addOpts.initialDirection}
                    scrollOffsetRef={addScrollY}
                  />
                ) : null}
              </View>
            </Animated.View>
          </Animated.View>
        </Animated.View>
      </Modal>
    );
  })
);

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  overlayRoot: { flex: 1, justifyContent: 'flex-end' },
  backdrop: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.25)',
  },
  sheetBox: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    overflow: 'hidden',
  },
  grabZone: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 30,
    zIndex: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grabBar: {
    width: 38,
    height: 5,
    borderRadius: 3,
    backgroundColor: 'rgba(128,128,128,0.35)',
  },
  topSpacer: { height: 22 },
});
