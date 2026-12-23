import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Alert, Animated, Dimensions, Easing, Image, Keyboard, LayoutAnimation, Linking, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, UIManager, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useStore } from '../store';
import {
  accent,
  expense as expenseColor,
  income as incomeColor,
  money,
  moneySymbol,
  moneySymbolSigned,
  monthKey,
  monthLabel,
  shortTime,
  useTheme,
} from '../theme';
import { SwipeRow, closeSwipeRows } from '../components/SwipeRow';
import { GlassCard, GlassSurface, Hairline, IconBadge, PrimaryButton, StatusBarFade, usingNativeGlass } from '../components/Glass';
import {
  AnimatedRotateChevron,
  RollingMoney,
  SlideFadeView,
  SpringPressable,
} from '../components/Motion';
import { BottomSheet, SheetOverlay } from '../components/Sheet';
import { GROUP_META } from '../accountGroups';
import { AddScreen } from './AddScreen';
import { EditTxnSheet } from '../components/EditTxnSheet';
import { BANK_LOGOS } from '../bankLogos';
import { BRAND_LOGOS } from '../brandLogos';
import { ACCOUNT_ICON_FIX, applyAccountIconFix } from '../accountIcons';
import { AccountAvatar } from '../components/AccountAvatar';
import { pageSlideX } from '../pageSlide';
import { accountDisplayName, accountLabel } from '../accountLabel';
import { GroupBadge } from '../components/GroupBadge';
import { Account, AccountGroup, Txn } from '../types';
import { persistPickedImage, resolveLocalImageUri } from '../localImages';
import { isTxnCountedInStats } from '../domain/ledger';
import {
  computeNextRepaymentDue,
  getLiabilityRepaymentReminder,
  getUpcomingLiabilityReminders,
  normalizeRepaymentDay,
} from '../domain/repayment';

export const BudgetSheet = React.memo(function BudgetSheet({
  visible,
  anchor,
  onClose,
}: {
  visible: boolean;
  anchor: number;
  onClose: () => void;
}) {
  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      {visible ? <BudgetSheetContent anchor={anchor} onClose={onClose} /> : null}
    </Modal>
  );
});

function BudgetSheetContent({
  anchor,
  onClose,
}: {
  anchor: number;
  onClose: () => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { state, setBudget, setCategoryBudget } = useStore();

  const key = monthKey(anchor);
  const current = state.budgets[key] ?? 0;
  const savedCatBudgets = state.categoryBudgets?.[key] ?? {};

  const expenseRoots = useMemo(
    () =>
      state.categories
        .filter((c) => !c.parentId && c.kind === 'expense' && c.enabled)
        .sort((a, b) => a.sortIndex - b.sortIndex),
    [state.categories]
  );

  const [text, setText] = useState(() => (current > 0 ? String(current) : ''));
  const [catDrafts, setCatDrafts] = useState<Record<string, string>>(() => {
    const next: Record<string, string> = {};
    for (const root of expenseRoots) {
      const val = savedCatBudgets[root.id];
      if (val && val > 0) next[root.id] = String(val);
    }
    return next;
  });

  const spentByRoot = useMemo(() => {
    const catById = new Map(state.categories.map((c) => [c.id, c]));
    const map = new Map<string, number>();
    for (const item of state.txns) {
      if (!isTxnCountedInStats(item) || item.direction !== 'expense') continue;
      if (monthKey(item.date) !== key) continue;
      const c = item.categoryId ? catById.get(item.categoryId) : undefined;
      const rootId = c?.parentId ?? c?.id;
      if (!rootId) continue;
      map.set(rootId, (map.get(rootId) ?? 0) + item.amount);
    }
    return map;
  }, [state.txns, state.categories, key]);

  const saveAllBudgets = () => {
    const v = Number(text.replace(',', '.')) || 0;
    setBudget(key, v);
    for (const root of expenseRoots) {
      const raw = (catDrafts[root.id] ?? '').trim();
      const cv = raw ? Number(raw.replace(',', '.')) || 0 : 0;
      const prev = savedCatBudgets[root.id] ?? 0;
      if (cv !== prev) {
        setCategoryBudget(key, root.id, cv);
      }
    }
    onClose();
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
        <ScrollView
          contentContainerStyle={{
            padding: 20,
            paddingTop: 24,
            paddingBottom: insets.bottom + 40,
          }}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
        >
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={{ fontSize: 20, fontWeight: '700', color: t.text }}>月预算</Text>
            <Text style={{ fontSize: 13, color: t.text3, marginLeft: 8 }}>
              {monthLabel(anchor)}
            </Text>
            <View style={{ flex: 1 }} />
            <Pressable onPress={onClose} hitSlop={10}>
              <Text style={{ fontSize: 15, color: accent }}>取消</Text>
            </Pressable>
          </View>

          <Text style={{ fontSize: 13, color: t.text2, marginTop: 22, marginBottom: 8 }}>
            本月总预算
          </Text>
          <GlassCard radius={20}>
            <View style={{ padding: 18, flexDirection: 'row', alignItems: 'baseline' }}>
              <Text style={{ fontSize: 22, color: t.text3, marginRight: 4 }}>¥</Text>
              <TextInput
                value={text}
                onChangeText={setText}
                placeholder="0"
                placeholderTextColor={t.text3}
                keyboardType="decimal-pad"
                style={{
                  flex: 1,
                  fontSize: 34,
                  fontWeight: '700',
                  color: t.text,
                  padding: 0,
                  fontVariant: ['tabular-nums'],
                }}
              />
            </View>
          </GlassCard>

          {/* 分大类预算 */}
          {(() => {
            const catBudgetTotal = expenseRoots.reduce(
              (sum, r) => sum + (Number((catDrafts[r.id] ?? '').replace(',', '.')) || 0),
              0
            );
            return (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginTop: 22,
                  marginBottom: 8,
                }}
              >
                <Text style={{ fontSize: 13, color: t.text2 }}>
                  分大类预算（留空表示不限制）
                </Text>
                {catBudgetTotal > 0 ? (
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '600',
                      color: t.text3,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    合计 {moneySymbol(catBudgetTotal)}
                  </Text>
                ) : null}
              </View>
            );
          })()}
          <GlassCard radius={20} padding={12}>
            {expenseRoots.map((root, idx) => {
              const draftVal = catDrafts[root.id] ?? '';
              const limitNum = Number(draftVal.replace(',', '.')) || 0;
              const used = spentByRoot.get(root.id) ?? 0;
              const pct = limitNum > 0 ? used / limitNum : 0;
              const barColor =
                pct >= 1 ? '#FF3B30' : pct >= 0.8 ? '#FF9500' : root.color || accent;
              return (
                <View key={root.id}>
                  {idx > 0 ? <Hairline style={{ marginVertical: 10 }} /> : null}
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <IconBadge name={root.icon} color={root.color} size={30} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={{ fontSize: 14, fontWeight: '600', color: t.text }}>
                        {root.name}
                      </Text>
                      <Text
                        style={{
                          fontSize: 11,
                          color: pct >= 1 ? '#FF3B30' : t.text3,
                          marginTop: 1,
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        本月已用 {moneySymbol(used)}
                        {limitNum > 0 ? ` · ${Math.round(pct * 100)}%` : ''}
                      </Text>
                    </View>
                    <View
                      style={{
                        width: 104,
                        flexDirection: 'row',
                        alignItems: 'center',
                        backgroundColor: t.fill,
                        borderRadius: 10,
                        paddingHorizontal: 8,
                        paddingVertical: 6,
                      }}
                    >
                      <Text style={{ fontSize: 12, color: t.text3, marginRight: 2 }}>¥</Text>
                      <TextInput
                        value={draftVal}
                        onChangeText={(val) =>
                          setCatDrafts((prev) => ({ ...prev, [root.id]: val }))
                        }
                        placeholder="不限"
                        placeholderTextColor={t.text3}
                        keyboardType="decimal-pad"
                        style={{
                          flex: 1,
                          fontSize: 13.5,
                          fontWeight: '600',
                          color: t.text,
                          padding: 0,
                          textAlign: 'right',
                          fontVariant: ['tabular-nums'],
                        }}
                      />
                    </View>
                  </View>
                  {limitNum > 0 ? (
                    <View
                      style={{
                        marginTop: 7,
                        height: 5,
                        borderRadius: 3,
                        backgroundColor: t.fill,
                        overflow: 'hidden',
                      }}
                    >
                      <View
                        style={{
                          width: `${Math.min(100, Math.max(3, Math.round(pct * 100)))}%`,
                          height: '100%',
                          borderRadius: 3,
                          backgroundColor: barColor,
                        }}
                      />
                    </View>
                  ) : null}
                </View>
              );
            })}
          </GlassCard>

          <View style={{ marginTop: 24 }}>
            <PrimaryButton label="保存预算" onPress={saveAllBudgets} />
          </View>

          {current > 0 ? (
            <Pressable
              onPress={() => {
                setBudget(key, 0);
                onClose();
              }}
              style={{ marginTop: 14, alignItems: 'center' }}
            >
              <Text style={{ fontSize: 13, color: expenseColor }}>清除本月总预算</Text>
            </Pressable>
          ) : null}
        </ScrollView>
      </View>
  );
}

// ============================================================
// 资产（按组分类）
// ============================================================


export const AssetsSheet = React.memo(function AssetsSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      presentationStyle="overFullScreen"
      onRequestClose={onClose}
    >
      {visible ? <AssetsSheetContent onClose={onClose} /> : null}
    </Modal>
  );
});

function AssetsSheetContent({ onClose }: { onClose: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const {
    state,
    zeroAllBalances,
    removeAllAccounts,
  } = useStore();
  const [adding, setAdding] = useState(false);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const scrollY = useRef(0);
  const [assetSticky, setAssetSticky] = useState(false);
  const assetStickyRef = useRef(false);
  const assetStickyAnim = useRef(new Animated.Value(0)).current;
  const [dragActive, setDragActive] = useState(false);

  useEffect(() => {
    Animated.spring(assetStickyAnim, {
      toValue: assetSticky ? 1 : 0,
      damping: 22,
      stiffness: 260,
      mass: 0.85,
      useNativeDriver: true,
    }).start();
  }, [assetSticky, assetStickyAnim]);

  const sortingRef = useRef(false);
  const hasOverlayRef = useRef(false);
  const handleDragActive = useCallback((v: boolean) => {
    sortingRef.current = v;
    setDragActive(v);
  }, []);

  // 分组顺序：存过的优先，新分组自动补在后面
  const groupOrder = useMemo(() => {
    const known = GROUP_META.map((g) => g.key);
    const saved = (state.accountGroupOrder ?? []).filter((k) => known.includes(k));
    return [...saved, ...known.filter((k) => !saved.includes(k))];
  }, [state.accountGroupOrder]);
  const [detailId, setDetailId] = useState<string | null>(null);
  const lastDetailIdRef = useRef<string | null>(null);
  if (detailId) lastDetailIdRef.current = detailId;
  const renderedDetailId = detailId ?? lastDetailIdRef.current;
  const [quickAddId, setQuickAddId] = useState<string | null>(null);
  const [editTxn, setEditTxn] = useState<Txn | null>(null);
  const handleCloseAdding = useCallback(() => setAdding(false), []);
  const handleCloseDetail = useCallback(() => setDetailId(null), []);
  const handleCloseQuickAdd = useCallback(() => setQuickAddId(null), []);
  const handleCloseEditTxn = useCallback(() => setEditTxn(null), []);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  hasOverlayRef.current = adding || detailId !== null || quickAddId !== null || editTxn !== null;

  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2600);
  };

  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  // 侧滑返回：整页往右滑出，露出下面的主页
  const { width: pageW } = useWindowDimensions();
  const pageX = pageSlideX;
  const backRefused = useRef(false);
  const touchStartX = useRef(999);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const pageWRef = useRef(pageW);
  pageWRef.current = pageW;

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

  const springPageBack = () => {
    Animated.spring(pageX, {
      toValue: 0,
      useNativeDriver: true,
      friction: 12,
      tension: 110,
    }).start();
  };

  const backPan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => {
          if (sortingRef.current || hasOverlayRef.current) return false; // 正在拖动排序或打开弹层
          const nearEdge = touchStartX.current <= 34;
          if (nearEdge) {
            // 左边缘：横向一动就接管（几乎零延迟）
            return g.dx > 0.5 && Math.abs(g.dy) <= Math.abs(g.dx) * 0.9;
          }
          // 其它位置：必须是接近水平的右滑，斜上/斜下都不算
          return (
            g.dx > 6 &&
            Math.abs(g.dy) <= Math.abs(g.dx) * 0.3
          );
        },
        onMoveShouldSetPanResponderCapture: (_, g) => {
          if (sortingRef.current || hasOverlayRef.current) return false; // 正在拖动排序或打开弹层
          const nearEdge = touchStartX.current <= 34;
          if (nearEdge) {
            return g.dx > 0.5 && Math.abs(g.dy) <= Math.abs(g.dx) * 0.9;
          }
          return g.dx > 6 && Math.abs(g.dy) <= Math.abs(g.dx) * 0.3;
        },
        onPanResponderGrant: (_, g) => {
          backRefused.current = false;
          // 开页动画 / 回弹动画还没结束时，直接接管
          pageX.stopAnimation();
          pageX.setValue(Math.max(0, Math.min(pageW, g.dx)));
        },
        onPanResponderMove: (_, g) => {
          // 一旦明显变成斜向/纵向，就取消这次返回
          if (
            Math.abs(g.dy) > 24 &&
            Math.abs(g.dy) > Math.abs(g.dx) * 0.6
          ) {
            backRefused.current = true;
            springPageBack();
            return;
          }
          pageX.setValue(Math.max(0, Math.min(pageW, g.dx)));
        },
        onPanResponderTerminationRequest: () => false,
        onPanResponderRelease: (_, g) => {
          if (backRefused.current) {
            backRefused.current = false;
            return;
          }
          if (g.dx > pageW * 0.33 || g.vx > 0.5) closePage(230);
          else springPageBack();
        },
        onPanResponderTerminate: () => {
          backRefused.current = false;
          springPageBack();
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pageW]
  );

  // 左边缘专用手势条：从屏幕边缘起手一定生效
  const edgePan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => !sortingRef.current && !hasOverlayRef.current,
        onStartShouldSetPanResponderCapture: () => !sortingRef.current && !hasOverlayRef.current,
        onPanResponderGrant: () => {
          backRefused.current = false;
          pageX.stopAnimation();
        },
        onPanResponderMove: (_, g) => {
          pageX.setValue(Math.max(0, Math.min(pageW, g.dx)));
        },
        onPanResponderRelease: (_, g) => {
          if (g.dx > pageW * 0.18 || g.vx > 0.4) closePage(220);
          else springPageBack();
        },
        onPanResponderTerminate: () => {
          springPageBack();
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pageW]
  );

  // 绘制前同步放到右侧屏幕外，避免首帧闪烁；挂载即平滑滑入，卸载先停动画再复位共享 pageSlideX
  useLayoutEffect(() => {
    pageX.stopAnimation();
    pageX.setValue(pageWRef.current);
    return () => {
      pageX.stopAnimation();
      pageX.setValue(pageWRef.current);
    };
  }, [pageX]);

  useEffect(() => {
    const anim = Animated.timing(pageX, {
      toValue: 0,
      duration: 300,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [pageX]);

  const { assetTotal, liabilityTotal } = useMemo(() => {
    let asset = 0;
    let liability = 0;
    for (const a of state.accounts) {
      if (a.kind === 'asset') asset += a.balance;
      else liability += a.balance;
    }
    return { assetTotal: asset, liabilityTotal: liability };
  }, [state.accounts]);

  const upcomingRepays = useMemo(
    () => getUpcomingLiabilityReminders(state.accounts),
    [state.accounts]
  );

  return (
    <View style={{ flex: 1, backgroundColor: 'transparent' }}>
        <Animated.View
          {...backPan.panHandlers}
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
        <ScrollView
          ref={scrollRef}
          scrollEnabled={!dragActive}
          onScroll={(e) => {
            const y = e.nativeEvent.contentOffset.y;
            scrollY.current = y;
            const show = y > 155;
            if (show !== assetStickyRef.current) {
              assetStickyRef.current = show;
              setAssetSticky(show);
            }
          }}
          scrollEventThrottle={32}
          contentContainerStyle={{
            padding: 20,
            paddingTop: insets.top + 16,
            paddingBottom: insets.bottom + 40,
          }}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          showsVerticalScrollIndicator={false}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ width: 72 }}>
              <Pressable onPress={() => closePage(190)} hitSlop={10} style={{ alignSelf: 'flex-start' }}>
                {({ pressed }) => (
                  <GlassSurface
                    radius={99}
                    interactive
                    variant="regular"
                    tint={usingNativeGlass() ? undefined : t.fill}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 1,
                      paddingLeft: 8,
                      paddingRight: 11,
                      paddingVertical: 6,
                      opacity: pressed ? 0.7 : 1,
                    }}
                  >
                    <Ionicons name="chevron-back" size={17} color={t.text} />
                    <Text style={{ fontSize: 13.5, fontWeight: '500', color: t.text }}>返回</Text>
                  </GlassSurface>
                )}
              </Pressable>
            </View>

            <Text
              style={{
                flex: 1,
                textAlign: 'center',
                fontSize: 18,
                fontWeight: '700',
                color: t.text,
              }}
            >
              我的资产
            </Text>

            <View style={{ width: 72, alignItems: 'flex-end' }}>
              <Pressable onPress={() => setAdding(true)} hitSlop={8}>
                {({ pressed }) => (
                  <GlassSurface
                    radius={99}
                    interactive
                    variant="regular"
                    tint={accent + '22'}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 3,
                      paddingHorizontal: 11,
                      paddingVertical: 6,
                      opacity: pressed ? 0.7 : 1,
                    }}
                  >
                    <Ionicons name="add" size={14} color={accent} />
                    <Text style={{ fontSize: 13, fontWeight: '600', color: accent }}>新增</Text>
                  </GlassSurface>
                )}
              </Pressable>
            </View>
          </View>

          <GlassCard radius={24} padding={18} style={{ marginTop: 18 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <Text style={{ fontSize: 11, color: t.text3 }}>净资产</Text>
              {upcomingRepays.length > 0 ? (() => {
                const first = upcomingRepays[0];
                const pillColor = first.urgent ? expenseColor : '#D97706';
                const pillBg = first.urgent ? expenseColor + '16' : '#FF950018';
                const pillText =
                  upcomingRepays.length === 1
                    ? `${first.accountName} · ${first.label}`
                    : `${upcomingRepays.length} 笔临近还款`;
                return (
                  <SpringPressable
                    onPress={() => setDetailId(first.accountId)}
                    hitSlop={6}
                    scaleTo={0.95}
                  >
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 4,
                        paddingHorizontal: 8,
                        paddingVertical: 3,
                        borderRadius: 99,
                        backgroundColor: pillBg,
                        maxWidth: 190,
                      }}
                    >
                      <Ionicons name="calendar-outline" size={10.5} color={pillColor} />
                      <Text
                        numberOfLines={1}
                        style={{
                          fontSize: 10.5,
                          fontWeight: '600',
                          color: pillColor,
                          flexShrink: 1,
                        }}
                      >
                        {pillText}
                      </Text>
                    </View>
                  </SpringPressable>
                );
              })() : null}
            </View>
            <RollingMoney
              value={assetTotal - liabilityTotal}
              format={moneySymbolSigned}
              style={{
                fontSize: 30,
                fontWeight: '700',
                color: t.text,
                marginTop: 4,
                fontVariant: ['tabular-nums'],
              }}
            />
            <View style={{ flexDirection: 'row', gap: 24, marginTop: 14 }}>
              <View>
                <Text style={{ fontSize: 10.5, color: t.text3 }}>总资产</Text>
                <RollingMoney
                  value={assetTotal}
                  format={moneySymbolSigned}
                  style={{
                    fontSize: 14,
                    fontWeight: '600',
                    color: t.text,
                    marginTop: 2,
                    fontVariant: ['tabular-nums'],
                  }}
                />
              </View>
              <View>
                <Text style={{ fontSize: 10.5, color: t.text3 }}>总负债</Text>
                <RollingMoney
                  value={liabilityTotal}
                  format={moneySymbol}
                  style={{
                    fontSize: 14,
                    fontWeight: '600',
                    color: expenseColor,
                    marginTop: 2,
                    fontVariant: ['tabular-nums'],
                  }}
                />
              </View>
            </View>
            {liabilityTotal > 0 ? (() => {
              const gross = Math.max(1, Math.max(0, assetTotal) + liabilityTotal);
              const assetPct = Math.max(4, Math.min(96, Math.round((Math.max(0, assetTotal) / gross) * 100)));
              const liabPct = 100 - assetPct;
              return (
                <View
                  style={{
                    flexDirection: 'row',
                    gap: 2,
                    height: 4,
                    borderRadius: 2,
                    marginTop: 14,
                    overflow: 'hidden',
                  }}
                >
                  <View
                    style={{
                      flex: assetPct,
                      borderRadius: 2,
                      backgroundColor: t.accent,
                    }}
                  />
                  <View
                    style={{
                      flex: liabPct,
                      borderRadius: 2,
                      backgroundColor: expenseColor,
                    }}
                  />
                </View>
              );
            })() : null}
          </GlassCard>

          <AssetGroups
            groupOrder={groupOrder}
            onOpenAccount={setDetailId}
            scrollRef={scrollRef}
            scrollY={scrollY}
            onDragActive={handleDragActive}
          />
          <Text style={{ fontSize: 11, color: t.text3, marginTop: 22, textAlign: 'center' }}>
            负债请填正数（表示欠多少）· 数据只存在这台设备上
          </Text>

          {/* 清空全部资产 */}
          <Pressable
            onPress={() =>
              Alert.alert(
                '清空全部资产？',
                '可以选择只把余额清零，或者把账户一起删掉。这一步不可撤销。',
                [
                  { text: '取消', style: 'cancel' },
                  { text: '余额清零', onPress: () => { zeroAllBalances(); showToast('所有账户余额已清零'); } },
                  { text: '删除全部账户', style: 'destructive', onPress: () => { removeAllAccounts(); showToast('已删除全部账户'); } },
                ]
              )
            }
            style={{ marginTop: 26, alignItems: 'center', paddingVertical: 10 }}
          >
            {({ pressed }) => (
              <Text style={{ fontSize: 13.5, fontWeight: '600', color: expenseColor, opacity: pressed ? 0.6 : 1 }}>
                清空全部资产
              </Text>
            )}
          </Pressable>
        </ScrollView>

        <StatusBarFade />

        {/* 滚动联动素雅实底吸顶净资产微胶囊（静止零打扰，滚过主卡优雅降下，点击一键回顶） */}
        <Animated.View
          pointerEvents={assetSticky ? 'auto' : 'none'}
          style={{
            position: 'absolute',
            top: insets.top + 6,
            alignSelf: 'center',
            zIndex: 55,
            opacity: assetStickyAnim,
            transform: [
              {
                translateY: assetStickyAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [-14, 0],
                }),
              },
              {
                scale: assetStickyAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.94, 1],
                }),
              },
            ],
          }}
        >
          <SpringPressable
            onPress={() => scrollRef.current?.scrollTo({ y: 0, animated: true })}
            scaleTo={0.95}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 7,
                paddingLeft: 13,
                paddingRight: 11,
                paddingVertical: 7,
                borderRadius: 99,
                backgroundColor: t.surface,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: t.cardBorder,
                shadowColor: '#000',
                shadowOpacity: t.isDark ? 0.34 : 0.1,
                shadowRadius: 12,
                shadowOffset: { width: 0, height: 4 },
              }}
            >
              <Text style={{ fontSize: 11.5, color: t.text3 }}>净资产</Text>
              <Text
                style={{
                  fontSize: 12.5,
                  fontWeight: '700',
                  color: t.text,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {moneySymbolSigned(assetTotal - liabilityTotal)}
              </Text>
              <Ionicons name="arrow-up" size={12} color={t.accent} />
            </View>
          </SpringPressable>
        </Animated.View>

        <SheetOverlay visible={adding} onClose={handleCloseAdding}>
          <NewAccountPanel
            onMessage={showToast}
            onDone={(created) => {
              setAdding(false);
              if (created) {
                showToast(`已添加「${created.name}」${moneySymbol(created.balance)}`);
              }
            }}
          />
        </SheetOverlay>

        <SheetOverlay visible={detailId !== null} onClose={handleCloseDetail}>
          {renderedDetailId ? (
            <AccountDetailPanel
              accountId={renderedDetailId}
              onClose={handleCloseDetail}
              onMessage={showToast}
              onQuickAdd={setQuickAddId}
              onEditTxn={setEditTxn}
            />
          ) : null}
        </SheetOverlay>

        {/* 从账户详情里记一笔：保存后仍停留在详情 */}
        <Modal
          visible={quickAddId !== null}
          animationType="slide"
          presentationStyle="pageSheet"
          onRequestClose={handleCloseQuickAdd}
        >
          {quickAddId ? (
            <AddScreen
              initialAccountId={quickAddId}
              onClose={handleCloseQuickAdd}
            />
          ) : null}
        </Modal>

        <EditTxnSheet txn={editTxn} onClose={handleCloseEditTxn} />

        {toast ? (
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              top: insets.top + 14,
              left: 20,
              right: 20,
              alignItems: 'center',
              zIndex: 80,
              elevation: 80,
            }}
          >
            <GlassSurface
              radius={99}
              variant="regular"
              tint={
                usingNativeGlass()
                  ? undefined
                  : t.isDark
                    ? 'rgba(58,58,60,0.88)'
                    : 'rgba(28,28,30,0.88)'
              }
              style={{
                paddingHorizontal: 18,
                paddingVertical: 10,
              }}
            >
              <Text
                style={{
                  color: usingNativeGlass() ? t.text : '#fff',
                  fontSize: 13,
                  fontWeight: '600',
                }}
              >
                {toast}
              </Text>
            </GlassSurface>
          </View>
        ) : null}

        {/* 左边缘拖动区：从这里起手一定能触发返回 */}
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
  );
}

// ============================================================
// 资产分组列表：长按标题拖整组，长按账户拖单行（原地排序）
// ============================================================

type AssetDrag =
  | {
      kind: 'group';
      id: AccountGroup;
      from: number;
      target: number;
      height: number;
      startY: number;
    }
  | {
      kind: 'account';
      group: AccountGroup;
      id: string;
      from: number;
      target: number;
    };

const GROUP_GAP = 20;
const ACCOUNT_ROW_H = 54;

const AssetGroups = React.memo(function AssetGroups({
  groupOrder,
  onOpenAccount,
  scrollRef,
  scrollY,
  onDragActive,
}: {
  groupOrder: AccountGroup[];
  onOpenAccount: (id: string) => void;
  scrollRef: React.RefObject<React.ComponentRef<typeof ScrollView> | null>;
  scrollY: React.MutableRefObject<number>;
  onDragActive: (active: boolean) => void;
}) {
  const t = useTheme();
  const { state, reorderAccounts, setAccountGroupOrder } = useStore();

  const [dragging, setDragging] = useState<AssetDrag | null>(null);
  const [settling, setSettling] = useState(false);

  const dragDy = useRef(new Animated.Value(0)).current;
  const lift = useRef(new Animated.Value(0)).current;
  const groupOff = useRef(new Map<string, Animated.Value>()).current;
  const rowOff = useRef(new Map<string, Animated.Value>()).current;
  const groupGap = useRef(new Map<string, number>()).current;
  const rowGap = useRef(new Map<string, number>()).current;
  const layouts = useRef(new Map<string, { y: number; h: number }>()).current;

  const armed = useRef<AssetDrag | null>(null);
  const pending = useRef<AssetDrag | null>(null);
  const downAt = useRef(0);
  const suppressTap = useRef(0);
  const dragRef = useRef<AssetDrag | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const downX = useRef(0);
  const downY = useRef(0);
  const moved = useRef(false);
  const startScroll = useRef(0);
  const lastGesture = useRef({ dy: 0, moveY: 0 });
  const lastVisual = useRef(0);
  const autoTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  const orderRef = useRef(groupOrder);
  orderRef.current = groupOrder;
  const accountsRef = useRef(state.accounts);
  accountsRef.current = state.accounts;

  const groupOffOf = (key: string) => {
    let v = groupOff.get(key);
    if (!v) {
      v = new Animated.Value(0);
      groupOff.set(key, v);
    }
    return v;
  };
  const rowOffOf = (id: string) => {
    let v = rowOff.get(id);
    if (!v) {
      v = new Animated.Value(0);
      rowOff.set(id, v);
    }
    return v;
  };

  const clearTimer = () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  };
  const stopAuto = () => {
    if (autoTimer.current) {
      clearInterval(autoTimer.current);
      autoTimer.current = null;
    }
  };

  const begin = (info: AssetDrag) => {
    if (dragRef.current) return;
    armed.current = null;
    pending.current = null;
    clearTimer();
    groupOff.forEach((v) => v.setValue(0));
    rowOff.forEach((v) => v.setValue(0));
    groupGap.clear();
    rowGap.clear();
    dragRef.current = { ...info, target: info.from };
    suppressTap.current = Date.now() + 600;
    setSettling(false);
    setDragging(dragRef.current);
    onDragActive(true);
    startScroll.current = scrollY.current;
    lastGesture.current = { dy: 0, moveY: 0 };
    lastVisual.current = 0;
    dragDy.setValue(0);
    Animated.spring(lift, {
      toValue: 1,
      useNativeDriver: false,
      friction: 8,
      tension: 120,
    }).start();
  };

  useEffect(() => {
    return () => {
      clearTimer();
      stopAuto();
    };
  }, []);

  const arm = (info: AssetDrag, pageY: number, pageX = 0) => {
    downX.current = pageX;
    downY.current = pageY;
    downAt.current = Date.now();
    moved.current = false;
    pending.current = info;
    clearTimer();
    timer.current = setTimeout(() => {
      if (!dragRef.current && pending.current) begin(pending.current);
    }, 260);
  };

  const cancelArm = () => {
    clearTimer();
    pending.current = null;
  };

  /** 手指在按下后移动：横/纵向位移超过阈值则让给滑动/侧滑返回 */
  const onEarlyMove = (pageY: number, pageX?: number) => {
    if (dragRef.current) return;
    const movedY = Math.abs(pageY - downY.current) > 14;
    const movedX = pageX !== undefined && Math.abs(pageX - downX.current) > 10;
    if (!movedY && !movedX) return;
    if (movedY && !movedX && Date.now() - downAt.current >= 240 && pending.current) {
      begin(pending.current);
    } else {
      cancelArm();
    }
  };

  const shiftOf = (from: number, target: number, index: number, step: number) => {
    if (from < target) return index > from && index <= target ? -step : 0;
    if (from > target) return index >= target && index < from ? step : 0;
    return 0;
  };

  const applyGroupGap = (d: Extract<AssetDrag, { kind: 'group' }>, target: number) => {
    const step = d.height + GROUP_GAP;
    orderRef.current.forEach((key, i) => {
      if (key === d.id) return;
      const val = shiftOf(d.from, target, i, step);
      groupGap.set(key, val);
      Animated.timing(groupOffOf(key), {
        toValue: val,
        duration: 150,
        useNativeDriver: false,
      }).start();
    });
  };

  const applyRowGap = (d: Extract<AssetDrag, { kind: 'account' }>, target: number) => {
    const rows = accountsRef.current
      .filter((a) => a.group === d.group)
      .sort((a, b) => a.sortIndex - b.sortIndex);
    rows.forEach((a, i) => {
      if (a.id === d.id) return;
      const val = shiftOf(d.from, target, i, ACCOUNT_ROW_H);
      rowGap.set(a.id, val);
      Animated.timing(rowOffOf(a.id), {
        toValue: val,
        duration: 150,
        useNativeDriver: false,
      }).start();
    });
  };

  /** 计算当前拖到第几位 */
  const recompute = () => {
    const d = dragRef.current;
    if (!d) return;
    const g = lastGesture.current;

    if (d.kind === 'group') {
      const visual = g.dy + (scrollY.current - startScroll.current);
      lastVisual.current = visual;
      dragDy.setValue(visual);

      const center = d.startY + d.height / 2 + visual;
      const others = orderRef.current.filter((k) => k !== d.id);
      let target = 0;
      for (let i = 0; i < others.length; i++) {
        const L = layouts.get(others[i]);
        if (L && center > L.y + L.h / 2) target = i + 1;
      }
      target = Math.max(0, Math.min(orderRef.current.length - 1, target));
      if (target !== d.target) {
        dragRef.current = { ...d, target };
      }
    } else {
      const visual = g.dy + (scrollY.current - startScroll.current);
      lastVisual.current = visual;
      dragDy.setValue(visual);
      const rows = accountsRef.current.filter((a) => a.group === d.group);
      const target = Math.max(
        0,
        Math.min(rows.length - 1, d.from + Math.round(visual / ACCOUNT_ROW_H))
      );
      if (target !== d.target) {
        dragRef.current = { ...d, target };
      }
    }
  };

  const autoScroll = (moveY: number) => {
    const h = Dimensions.get('window').height;
    const dir = moveY < 200 ? -1 : moveY > h - 200 ? 1 : 0;
    if (dir === 0) {
      stopAuto();
      return;
    }
    if (autoTimer.current) return;
    autoTimer.current = setInterval(() => {
      const next = Math.max(0, scrollY.current + dir * 18);
      scrollY.current = next;
      scrollRef.current?.scrollTo({ y: next, animated: false });
      recompute();
    }, 16);
  };

  const clearDrag = () => {
    dragRef.current = null;
    suppressTap.current = Date.now() + 350;
    // 所有临时位移归零，否则重排后会残留错位
    groupOff.forEach((v) => v.setValue(0));
    rowOff.forEach((v) => v.setValue(0));
    groupGap.clear();
    rowGap.clear();
    dragDy.setValue(0);
    setSettling(false);
    setDragging(null);
    onDragActive(false);
  };

  const finish = () => {
    const d = dragRef.current;
    stopAuto();
    clearTimer();
    if (!d) return;

    const changed = d.target !== d.from;

    // 先彻底结束拖动状态，位移归零，再换顺序（同一帧提交，不会残留）
    dragRef.current = null;
    setDragging(null);
    setSettling(false);
    dragDy.setValue(0);
    groupOff.forEach((v) => v.setValue(0));
    rowOff.forEach((v) => v.setValue(0));
    groupGap.clear();
    rowGap.clear();
    suppressTap.current = Date.now() + 600;
    onDragActive(false);
    Animated.timing(lift, { toValue: 0, duration: 120, useNativeDriver: false }).start();

    if (!changed) return;

    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);

    if (d.kind === 'group') {
      const next = orderRef.current.slice();
      const [item] = next.splice(d.from, 1);
      next.splice(d.target, 0, item);
      setAccountGroupOrder(next);
      return;
    }

    const rows = accountsRef.current
      .filter((a) => a.group === d.group)
      .sort((a, b) => a.sortIndex - b.sortIndex);
    const ids = rows.map((a) => a.id);
    const from = ids.indexOf(d.id);
    if (from < 0) return;
    const next = ids.slice();
    const [item] = next.splice(from, 1);
    next.splice(d.target, 0, item);
    reorderAccounts(next);
  };

  // 手势与回调放进 ref，避免 PanResponder 闭包过期
  const handlers = useRef({
    move: (_g: { dy: number; moveY: number }) => {},
    end: () => {},
  });
  handlers.current.move = (g) => {
    lastGesture.current = { dy: g.dy, moveY: g.moveY };
    autoScroll(g.moveY);
    recompute();
  };
  handlers.current.end = finish;

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: () => armed.current !== null || dragRef.current !== null,
        onMoveShouldSetPanResponderCapture: () => armed.current !== null || dragRef.current !== null,
        onPanResponderGrant: () => {
          if (armed.current) begin(armed.current);
        },
        onPanResponderMove: (_, g) => handlers.current.move(g),
        onPanResponderRelease: () => handlers.current.end(),
        onPanResponderTerminate: () => handlers.current.end(),
      }),
    // 只用 ref 里的状态，创建一次即可
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const scale = lift.interpolate({ inputRange: [0, 1], outputRange: [1, 1.012] });
  const shadowOpacity = lift.interpolate({ inputRange: [0, 1], outputRange: [0, 0.2] });

  // 分组金额/排序只随账户变化重算，拖拽高亮时不重复筛选整张账户表
  const groupData = useMemo(() => {
    const map = new Map<
      string,
      { list: Account[]; assets: Account[]; liabs: Account[]; subtotal: string }
    >();
    for (const groupKey of groupOrder) {
      const group = GROUP_META.find((g) => g.key === groupKey);
      if (!group) continue;
      const all = state.accounts.filter((a) => a.group === group.key);
      if (all.length === 0) continue;
      const list = [...all].sort((a, b) => a.sortIndex - b.sortIndex);
      const assets = all.filter((a) => a.kind === 'asset');
      const liabs = all.filter((a) => a.kind === 'liability');
      const aSum = assets.reduce((sum, a) => sum + a.balance, 0);
      const lSum = liabs.reduce((sum, a) => sum + a.balance, 0);
      const subtotal =
        assets.length > 0 && liabs.length > 0
          ? `${moneySymbol(aSum)} · 欠 ${moneySymbol(lSum)}`
          : liabs.length > 0
            ? `欠 ${moneySymbol(lSum)}`
            : moneySymbol(aSum);
      map.set(group.key, { list, assets, liabs, subtotal });
    }
    return map;
  }, [groupOrder, state.accounts]);

  return (
    <>
      {groupOrder.map((groupKey, groupIndex) => {
        const group = GROUP_META.find((g) => g.key === groupKey);
        if (!group) return null;
        const data = groupData.get(group.key);
        if (!data) return null;
        const { list, assets, liabs, subtotal } = data;

        const isDraggingGroup = dragging?.kind === 'group' && dragging.id === group.key;
        const highlightGroup = isDraggingGroup && !settling;

        return (
          <View
            key={group.key}
            onLayout={(e) => {
              layouts.set(group.key, {
                y: e.nativeEvent.layout.y,
                h: e.nativeEvent.layout.height,
              });
            }}
            style={{ marginTop: GROUP_GAP, zIndex: isDraggingGroup ? 30 : 0 }}
          >
            <Animated.View
              {...pan.panHandlers}
              style={{
                transform: [
                  { translateY: isDraggingGroup ? dragDy : 0 },
                  { scale: highlightGroup ? scale : 1 },
                ],
                shadowColor: '#000',
                shadowOpacity: highlightGroup ? shadowOpacity : 0,
                shadowRadius: highlightGroup ? 18 : 0,
                shadowOffset: { width: 0, height: highlightGroup ? 10 : 0 },
              }}
            >
              <View collapsable={false}>
                <Pressable
                  delayLongPress={240}
                  onLongPress={() =>
                    begin({
                      kind: 'group',
                      id: group.key,
                      from: groupIndex,
                      target: groupIndex,
                      height: layouts.get(group.key)?.h ?? 0,
                      startY: layouts.get(group.key)?.y ?? 0,
                    })
                  }
                  onTouchStart={(e) => {
                    downX.current = e.nativeEvent.pageX;
                    downY.current = e.nativeEvent.pageY;
                  }}
                  onTouchMove={(e) => onEarlyMove(e.nativeEvent.pageY, e.nativeEvent.pageX)}
                  onTouchCancel={cancelArm}
                  onTouchEnd={() => {
                    cancelArm();
                    if (dragRef.current) handlers.current.end();
                  }}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    paddingHorizontal: 6,
                    paddingVertical: 4,
                    marginBottom: 4,
                  }}
                >
                  <GroupBadge group={group} size={20} />
                  <Text style={{ fontSize: 12.5, fontWeight: '600', color: t.text2, marginLeft: 8 }}>
                    {group.name}
                  </Text>
                  <View style={{ flex: 1 }} />
                  <Text
                    style={{
                      fontSize: 11.5,
                      color: liabs.length > 0 && assets.length === 0 ? expenseColor : t.text3,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {subtotal}
                  </Text>
                </Pressable>
              </View>

              <GlassCard radius={20} padding={4}>
                {list.map((a, i) => {
                  const isDraggingRow = dragging?.kind === 'account' && dragging.id === a.id;
                  const highlightRow = isDraggingRow && !settling;
                  return (
                    <View key={a.id} style={{ zIndex: isDraggingRow ? 20 : 0 }}>
                      {i > 0 ? (
                        <Hairline style={{ marginLeft: 54, marginRight: 12 }} />
                      ) : null}
                      <Animated.View
                        onTouchStart={(e) =>
                          arm(
                            {
                              kind: 'account',
                              group: group.key,
                              id: a.id,
                              from: i,
                              target: i,
                            },
                            e.nativeEvent.pageY,
                            e.nativeEvent.pageX
                          )
                        }
                        onTouchMove={(e) => onEarlyMove(e.nativeEvent.pageY, e.nativeEvent.pageX)}
                        onTouchCancel={cancelArm}
                        onTouchEnd={() => {
                          cancelArm();
                          if (dragRef.current) handlers.current.end();
                        }}
                        style={{
                          transform: [{ translateY: isDraggingRow ? dragDy : 0 }],
                          zIndex: isDraggingRow ? 20 : 0,
                          backgroundColor: highlightRow ? t.surface : 'transparent',
                          borderRadius: highlightRow ? 14 : 0,
                          shadowColor: '#000',
                          shadowOpacity: highlightRow ? 0.18 : 0,
                          shadowRadius: highlightRow ? 12 : 0,
                          shadowOffset: { width: 0, height: highlightRow ? 6 : 0 },
                        }}
                      >
                        <AccountRow
                          account={a}
                          color={a.kind === 'liability' ? '#FF9500' : group.color}
                          onPress={() => {
                            if (dragRef.current) return;
                            if (Date.now() < suppressTap.current) return;
                            onOpenAccount(a.id);
                          }}
                        />
                      </Animated.View>
                    </View>
                  );
                })}
              </GlassCard>
            </Animated.View>
          </View>
        );
      })}
    </>
  );
});

/** 单个账户的余额输入 —— 用本地文本态，避免"小数点被吃掉" */
function BalanceRow({ account, accentColor }: { account: Account; accentColor: string }) {
  const t = useTheme();
  const { setAccountBalance } = useStore();
  const [text, setText] = useState(account.balance === 0 ? '' : String(account.balance));
  const lastPushed = useRef(account.balance);

  // 余额被外部改动时（比如刚新建的账户），同步回输入框
  useEffect(() => {
    if (account.balance !== lastPushed.current) {
      lastPushed.current = account.balance;
      setText(account.balance === 0 ? '' : String(account.balance));
    }
  }, [account.balance]);

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingVertical: 10,
        paddingHorizontal: 12,
      }}
    >
      <IconBadge name={account.icon} color={accentColor} size={30} />
      <Text style={{ fontSize: 13.5, color: t.text, flex: 1 }} numberOfLines={1}>
        {account.name}
      </Text>
      <TextInput
        value={text}
        onChangeText={(v) => {
          setText(v);
          const n = Number(v.replace(',', '.'));
          if (v.trim() === '') {
            lastPushed.current = 0;
            setAccountBalance(account.id, 0);
          } else if (Number.isFinite(n)) {
            lastPushed.current = n;
            setAccountBalance(account.id, n);
          }
        }}
        placeholder="0.00"
        placeholderTextColor={t.text3}
        keyboardType="decimal-pad"
        style={{
          minWidth: 92,
          textAlign: 'right',
          fontSize: 14,
          fontWeight: '600',
          color: account.kind === 'liability' ? expenseColor : t.text,
          fontVariant: ['tabular-nums'],
          padding: 0,
        }}
      />
    </View>
  );
}

// ============================================================
// 月份选择（收支日历）—— 底部弹出，不占满屏
// ============================================================

export const MonthPickerSheet = React.memo(function MonthPickerSheet({
  visible,
  anchor,
  onPick,
  onClose,
}: {
  visible: boolean;
  anchor: number;
  onPick: (ts: number) => void;
  onClose: () => void;
}) {
  return (
    <BottomSheet visible={visible} onClose={onClose} maxHeightRatio={0.86}>
      <MonthPickerContent anchor={anchor} onPick={onPick} onClose={onClose} />
    </BottomSheet>
  );
});

function MonthPickerContent({
  anchor,
  onPick,
  onClose,
}: {
  anchor: number;
  onPick: (ts: number) => void;
  onClose: () => void;
}) {
  const t = useTheme();
  const { state } = useStore();

  const selectedYear = new Date(anchor).getFullYear();
  const selectedMonth = new Date(anchor).getMonth() + 1;

  const [year, setYear] = useState(selectedYear);
  const [yearDir, setYearDir] = useState<'left' | 'right'>('right');

  useEffect(() => {
    setYear(selectedYear);
  }, [selectedYear]);

  const { months, yearExp, yearInc } = useMemo(() => {
    let totalExp = 0;
    let totalInc = 0;
    const yearStart = new Date(year, 0, 1).getTime();
    const yearEnd = new Date(year + 1, 0, 1).getTime();
    const expByMonth = new Float64Array(12);
    const incByMonth = new Float64Array(12);

    for (const x of state.txns) {
      if (!isTxnCountedInStats(x)) continue;
      if (x.date < yearStart || x.date >= yearEnd) continue;
      const mIdx = new Date(x.date).getMonth();
      if (x.direction === 'expense') {
        expByMonth[mIdx] += x.amount;
        totalExp += x.amount;
      } else if (x.direction === 'income') {
        incByMonth[mIdx] += x.amount;
        totalInc += x.amount;
      }
    }

    const list = Array.from({ length: 12 }, (_, i) => ({
      month: i + 1,
      start: new Date(year, i, 1).getTime(),
      exp: expByMonth[i],
      inc: incByMonth[i],
    }));
    return { months: list, yearExp: totalExp, yearInc: totalInc };
  }, [year, state.txns]);

  const shiftYear = (delta: -1 | 1) => {
    setYearDir(delta > 0 ? 'right' : 'left');
    setYear((y) => y + delta);
  };

  return (
    <View style={{ paddingHorizontal: 20, paddingTop: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text style={{ fontSize: 18, fontWeight: '700', color: t.text }}>收支日历</Text>
          <View style={{ flex: 1 }} />
          <Pressable onPress={onClose} hitSlop={10}>
            <Text style={{ fontSize: 14, color: accent }}>取消</Text>
          </Pressable>
        </View>

        {/* 年份切换 + 克制年度微摘要 */}
        <View
          style={{
            marginTop: 14,
            borderRadius: 14,
            backgroundColor: t.fill,
            paddingVertical: 9,
            paddingHorizontal: 12,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
            <SpringPressable onPress={() => shiftYear(-1)} hitSlop={12} scaleTo={0.88}>
              <Ionicons name="chevron-back" size={17} color={t.text2} />
            </SpringPressable>
            <Text
              style={{
                fontSize: 15.5,
                fontWeight: '700',
                color: t.text,
                marginHorizontal: 28,
                fontVariant: ['tabular-nums'],
              }}
            >
              {year}年
            </Text>
            <SpringPressable onPress={() => shiftYear(1)} hitSlop={12} scaleTo={0.88}>
              <Ionicons name="chevron-forward" size={17} color={t.text2} />
            </SpringPressable>
          </View>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
              marginTop: 5,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 3 }}>
              <Text style={{ fontSize: 11, color: t.text3 }}>年支出</Text>
              <RollingMoney
                value={yearExp}
                format={moneySymbol}
                style={{ fontSize: 11.5, fontWeight: '600', color: t.text, fontVariant: ['tabular-nums'] }}
              />
            </View>
            <Text style={{ fontSize: 11, color: t.text3 }}>·</Text>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 3 }}>
              <Text style={{ fontSize: 11, color: t.text3 }}>年收入</Text>
              <RollingMoney
                value={yearInc}
                format={moneySymbol}
                style={{ fontSize: 11.5, fontWeight: '600', color: incomeColor, fontVariant: ['tabular-nums'] }}
              />
            </View>
          </View>
        </View>

        {/* 12 个月（翻年同向滑移 + 0 元去噪 + 配色统一 + 弹簧按压） */}
        <SlideFadeView triggerKey={year} direction={yearDir} distance={18} durationMs={190}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 10, marginHorizontal: -5 }}>
            {months.map((m) => {
              const on = year === selectedYear && m.month === selectedMonth;
              return (
                <View key={m.month} style={{ width: '33.333%', padding: 5 }}>
                  <SpringPressable onPress={() => onPick(m.start)} scaleTo={0.94}>
                    <View
                      style={{
                        borderRadius: 14,
                        paddingVertical: 9,
                        paddingHorizontal: 11,
                        backgroundColor: on ? accent + '12' : t.fill,
                        borderWidth: on ? 1 : 0,
                        borderColor: accent,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 13.5,
                          fontWeight: '600',
                          color: on ? accent : t.text,
                        }}
                      >
                        {m.month}月
                      </Text>
                      <Text
                        style={{
                          fontSize: 10.5,
                          color: m.exp > 0 ? t.text2 : t.text3,
                          marginTop: 6,
                          fontVariant: ['tabular-nums'],
                        }}
                        numberOfLines={1}
                      >
                        {m.exp > 0 ? `支 ¥${money(m.exp)}` : '支 —'}
                      </Text>
                      <Text
                        style={{
                          fontSize: 10.5,
                          color: m.inc > 0 ? incomeColor : t.text3,
                          marginTop: 2,
                          fontVariant: ['tabular-nums'],
                        }}
                        numberOfLines={1}
                      >
                        {m.inc > 0 ? `收 ¥${money(m.inc)}` : '收 —'}
                      </Text>
                    </View>
                  </SpringPressable>
                </View>
              );
            })}
          </View>
        </SlideFadeView>
      </View>
  );
}

// ============================================================

// ============================================================

// ============================================================
// 账户模板 / 银行 / 图标
// ============================================================

type AccountTemplate = {
  key: string;
  name: string;
  icon: string;
  kind: 'asset' | 'liability';
  group: AccountGroup;
  brand?: string;
};

const ALL_TEMPLATES: AccountTemplate[] = [
  // 微信（按大众使用频率排序）
  { key: 'wx_wallet', name: '微信零钱', icon: 'chatbubble-ellipses', kind: 'asset', group: 'wechat' },
  { key: 'wx_lqt', name: '零钱通', icon: 'trending-up', kind: 'asset', group: 'wechat' },
  { key: 'wx_fenfu', name: '微信分付', icon: 'card-outline', kind: 'liability', group: 'wechat' },
  { key: 'wx_licai', name: '微信理财通', icon: 'stats-chart', kind: 'asset', group: 'wechat' },
  { key: 'wx_wld', name: '微粒贷', icon: 'arrow-up-circle', kind: 'liability', group: 'wechat' },
  { key: 'wx_family', name: '微信亲属卡', icon: 'heart', kind: 'asset', group: 'wechat' },
  { key: 'wx_xjg', name: '微信小金罐', icon: 'wallet', kind: 'asset', group: 'wechat' },
  { key: 'wx_lhq', name: '微信零花钱', icon: 'wallet-outline', kind: 'asset', group: 'wechat' },

  // 支付宝（按大众使用频率排序）
  { key: 'ali_balance', name: '支付宝余额', icon: 'wallet', kind: 'asset', group: 'alipay' },
  { key: 'ali_yeb', name: '余额宝', icon: 'cash', kind: 'asset', group: 'alipay' },
  { key: 'ali_huabei', name: '花呗', icon: 'flower', kind: 'liability', group: 'alipay' },
  { key: 'ali_jiebei', name: '借呗', icon: 'arrow-up-circle', kind: 'liability', group: 'alipay' },
  { key: 'ali_ylb', name: '余利宝', icon: 'cash-outline', kind: 'asset', group: 'alipay' },
  { key: 'ali_family', name: '支付宝亲情卡', icon: 'heart', kind: 'asset', group: 'alipay' },
  { key: 'ali_wsd', name: '网商贷', icon: 'business', kind: 'liability', group: 'alipay' },

  // 银行（储蓄卡 / 信用卡 / 云闪付 / 数字人民币）
  { key: 'bank_debit', name: '储蓄卡', icon: 'card', kind: 'asset', group: 'bank', brand: 'bank_debit' },
  { key: 'bank_credit', name: '信用卡', icon: 'card-outline', kind: 'liability', group: 'bank', brand: 'bank_credit' },
  { key: 'unionpay', name: '云闪付', icon: 'card-outline', kind: 'asset', group: 'bank', brand: 'unionpay' },
  { key: 'ecny', name: '数字人民币', icon: 'cash-outline', kind: 'asset', group: 'bank', brand: 'ecny' },

  // 美团（按大众使用频率排序）
  { key: 'mt_wallet', name: '美团钱包', icon: 'bicycle', kind: 'asset', group: 'meituan' },
  { key: 'mt_monthly', name: '美团月付', icon: 'card-outline', kind: 'liability', group: 'meituan' },
  { key: 'mt_borrow', name: '美团借钱', icon: 'arrow-up-circle', kind: 'liability', group: 'meituan' },

  // 京东（按大众使用频率排序）
  { key: 'jd_baitiao', name: '京东白条', icon: 'card-outline', kind: 'liability', group: 'jd' },
  { key: 'jd_wallet', name: '京东钱包', icon: 'bag-handle', kind: 'asset', group: 'jd' },
  { key: 'jd_xjk', name: '京东小金库', icon: 'stats-chart', kind: 'asset', group: 'jd' },
  { key: 'jd_jintiao', name: '京东金条', icon: 'arrow-up-circle', kind: 'liability', group: 'jd' },
  { key: 'jd_shanfu', name: '京东闪付', icon: 'card-outline', kind: 'asset', group: 'jd' },
  { key: 'jd_qinmika', name: '京东亲密卡', icon: 'heart', kind: 'asset', group: 'jd' },

  // 抖音（按大众使用频率排序）
  { key: 'dy_wallet', name: '抖音钱包', icon: 'musical-notes', kind: 'asset', group: 'douyin' },
  { key: 'dy_monthly', name: '抖音月付', icon: 'card-outline', kind: 'liability', group: 'douyin' },
  { key: 'dy_borrow', name: '放心借', icon: 'arrow-up-circle', kind: 'liability', group: 'douyin' },
  { key: 'dy_family', name: '抖音亲情卡', icon: 'heart', kind: 'asset', group: 'douyin' },
  { key: 'dy_licai', name: '抖音理财', icon: 'stats-chart', kind: 'asset', group: 'douyin' },

  // QQ（按大众使用频率排序）
  { key: 'qq_wallet', name: 'QQ钱包', icon: 'wallet', kind: 'asset', group: 'qq' },
  { key: 'qq_qbi', name: 'Q币', icon: 'cash-outline', kind: 'asset', group: 'qq' },
  { key: 'qq_xjk', name: 'QQ小金库', icon: 'stats-chart', kind: 'asset', group: 'qq' },

  // 快手（按大众使用频率排序）
  { key: 'ks_wallet', name: '快手钱包', icon: 'wallet', kind: 'asset', group: 'kuaishou' },
  { key: 'ks_monthly', name: '快手月付', icon: 'videocam-outline', kind: 'liability', group: 'kuaishou' },
  { key: 'ks_borrow', name: '快手借钱', icon: 'diamond-outline', kind: 'liability', group: 'kuaishou' },

  // —— 日常通用与资产负债 ——
  { key: 'cash', name: '现金', icon: 'cash-outline', kind: 'asset', group: 'cash' },

  // 充值账户（按大众使用频率排序）
  { key: 'apple_pay', name: 'Apple Pay', icon: 'logo-apple', kind: 'asset', group: 'prepaid' },
  { key: 'transit', name: '公交卡', icon: 'train', kind: 'asset', group: 'prepaid' },
  { key: 'campus', name: '校园卡', icon: 'school', kind: 'asset', group: 'prepaid' },
  { key: 'meal', name: '饭卡', icon: 'restaurant', kind: 'asset', group: 'prepaid' },
  { key: 'fuel', name: '加油卡', icon: 'car', kind: 'asset', group: 'prepaid' },
  { key: 'stored', name: '储值卡', icon: 'gift', kind: 'asset', group: 'prepaid' },
  { key: 'prepay', name: '预付卡', icon: 'cube', kind: 'asset', group: 'prepaid' },
  { key: 'game_card', name: '游戏点卡', icon: 'game-controller', kind: 'asset', group: 'prepaid' },

  // 投资理财（已移除朝朝宝，按大众使用频率排序）
  { key: 'fund', name: '基金', icon: 'stats-chart', kind: 'asset', group: 'invest' },
  { key: 'stock', name: '股票账户', icon: 'trending-up', kind: 'asset', group: 'invest' },
  { key: 'deposit', name: '定期存款', icon: 'lock-closed', kind: 'asset', group: 'invest' },
  { key: 'gold', name: '黄金', icon: 'diamond', kind: 'asset', group: 'invest' },
  { key: 'fund_house', name: '公积金', icon: 'business', kind: 'asset', group: 'invest' },
  { key: 'medicare', name: '医保账户', icon: 'medkit', kind: 'asset', group: 'invest' },
  { key: 'insurance', name: '保险', icon: 'shield-checkmark', kind: 'asset', group: 'invest' },
  { key: 'bond', name: '债券', icon: 'document-text', kind: 'asset', group: 'invest' },
  { key: 'crypto', name: '数字货币', icon: 'logo-bitcoin', kind: 'asset', group: 'invest' },

  // 贷款
  { key: 'mortgage', name: '房贷', icon: 'home', kind: 'liability', group: 'loan' },
  { key: 'carloan', name: '车贷', icon: 'car', kind: 'liability', group: 'loan' },
  { key: 'consumer_loan', name: '消费贷', icon: 'card-outline', kind: 'liability', group: 'loan' },
  { key: 'borrow', name: '借入款', icon: 'arrow-down-circle', kind: 'liability', group: 'loan' },
  { key: 'custom_liability', name: '自定义负债', icon: 'pricetag', kind: 'liability', group: 'loan' },

  // 其他资产
  { key: 'lend', name: '借出款', icon: 'arrow-up-circle', kind: 'asset', group: 'other' },
  { key: 'custom_asset', name: '自定义资产', icon: 'pricetag', kind: 'asset', group: 'other' },
];

type BankCategory = 'state' | 'joint' | 'digital' | 'regional';

type BankItem = {
  id: string;
  name: string;
  short: string;
  color: string;
  category: BankCategory;
  aliases?: string[];
};

const BANK_CATEGORIES: Array<{ key: BankCategory; label: string }> = [
  { key: 'state', label: '国有大行' },
  { key: 'joint', label: '股份制银行' },
  { key: 'digital', label: '互联网银行' },
  { key: 'regional', label: '城商行与农商行' },
];

/** 新建银行卡顶部横向栏优先展示的主流银行 */
const POPULAR_BANK_IDS = [
  'icbc',
  'abc',
  'boc',
  'ccb',
  'bocom',
  'cmb',
  'psbc',
  'webank',
  'citic',
  'pab',
];

/** 34 家常用银行：全部配有官方 PNG logo */
const BANKS: BankItem[] = [
  { id: 'icbc', name: '工商银行', short: '工', color: '#C7000B', category: 'state', aliases: ['工行'] },
  { id: 'abc', name: '农业银行', short: '农', color: '#009A44', category: 'state', aliases: ['农行'] },
  { id: 'boc', name: '中国银行', short: '中', color: '#B02A30', category: 'state', aliases: ['中行'] },
  { id: 'ccb', name: '建设银行', short: '建', color: '#0066B3', category: 'state', aliases: ['建行'] },
  { id: 'bocom', name: '交通银行', short: '交', color: '#0055A5', category: 'state', aliases: ['交行'] },
  { id: 'psbc', name: '邮储银行', short: '邮', color: '#007A33', category: 'state', aliases: ['邮政', '邮储'] },
  { id: 'cmb', name: '招商银行', short: '招', color: '#B0182C', category: 'joint', aliases: ['招行', '一卡通'] },
  { id: 'citic', name: '中信银行', short: '信', color: '#D2232A', category: 'joint', aliases: ['中信'] },
  { id: 'spdb', name: '浦发银行', short: '浦', color: '#006E5B', category: 'joint', aliases: ['浦发'] },
  { id: 'cmbc', name: '民生银行', short: '民', color: '#005E5E', category: 'joint', aliases: ['民生'] },
  { id: 'cib', name: '兴业银行', short: '兴', color: '#003C8F', category: 'joint', aliases: ['兴业'] },
  { id: 'ceb', name: '光大银行', short: '光', color: '#7A2E8E', category: 'joint', aliases: ['光大'] },
  { id: 'pab', name: '平安银行', short: '平', color: '#E60012', category: 'joint', aliases: ['平安'] },
  { id: 'hxb', name: '华夏银行', short: '华', color: '#C8102E', category: 'joint', aliases: ['华夏'] },
  { id: 'gdb', name: '广发银行', short: '广', color: '#E60012', category: 'joint', aliases: ['广发'] },
  { id: 'zheshang', name: '浙商银行', short: '浙', color: '#C8102E', category: 'joint', aliases: ['浙商'] },
  { id: 'bohai', name: '渤海银行', short: '渤', color: '#005BAC', category: 'joint', aliases: ['渤海'] },
  { id: 'hengfeng', name: '恒丰银行', short: '恒', color: '#00518F', category: 'joint', aliases: ['恒丰'] },
  { id: 'webank', name: '微众银行', short: '微', color: '#1E6FFF', category: 'digital', aliases: ['微众'] },
  { id: 'mybank', name: '网商银行', short: '网', color: '#1677FF', category: 'digital', aliases: ['网商'] },
  { id: 'bob', name: '北京银行', short: '京', color: '#C8102E', category: 'regional', aliases: ['北京'] },
  { id: 'bosh', name: '上海银行', short: '沪', color: '#00479D', category: 'regional', aliases: ['上海'] },
  { id: 'jsb', name: '江苏银行', short: '苏', color: '#D9232E', category: 'regional', aliases: ['江苏'] },
  { id: 'nbcb', name: '宁波银行', short: '宁', color: '#E86A17', category: 'regional', aliases: ['宁波'] },
  { id: 'njcb', name: '南京银行', short: '宁', color: '#C8102E', category: 'regional', aliases: ['南京'] },
  { id: 'hzb', name: '杭州银行', short: '杭', color: '#0072CE', category: 'regional', aliases: ['杭州'] },
  { id: 'bocd', name: '成都银行', short: '蓉', color: '#D62828', category: 'regional', aliases: ['成都'] },
  { id: 'tjcb', name: '天津银行', short: '津', color: '#0062B1', category: 'regional', aliases: ['天津'] },
  { id: 'cscb', name: '长沙银行', short: '长', color: '#D71920', category: 'regional', aliases: ['长沙'] },
  { id: 'zzb', name: '郑州银行', short: '郑', color: '#C8102E', category: 'regional', aliases: ['郑州'] },
  { id: 'hsb', name: '徽商银行', short: '徽', color: '#C8102E', category: 'regional', aliases: ['徽商'] },
  { id: 'cqcb', name: '重庆银行', short: '渝', color: '#005BAC', category: 'regional', aliases: ['重庆'] },
  { id: 'rcb', name: '农商银行', short: '农', color: '#1B7F4C', category: 'regional', aliases: ['农商', '上海农商', '北京农商'] },
  { id: 'rcc', name: '农村信用社', short: '农', color: '#008542', category: 'regional', aliases: ['农信', '农信社', '信用社', '丰收'] },
];

/** 可选图标（形象化的一批）*/
const ACCOUNT_ICONS = [
  'cash',
  'cash-outline',
  'wallet',
  'wallet-outline',
  'card',
  'card-outline',
  'business',
  'business-outline',
  'pricetag',
  'pricetags',
  'cube',
  'chatbubble-ellipses',
  'trending-up',
  'stats-chart',
  'pie-chart',
  'bar-chart',
  'diamond',
  'diamond-outline',
  'logo-bitcoin',
  'lock-closed',
  'home',
  'home-outline',
  'key',
  'hammer',
  'bag-handle',
  'bag',
  'cart',
  'storefront',
  'train',
  'bus',
  'bicycle',
  'car',
  'airplane',
  'boat',
  'gift',
  'sparkles',
  'heart',
  'star',
  'trophy',
  'flower',
  'paw',
  'leaf',
  'shield-checkmark',
  'receipt',
  'book',
  'library',
  'document-text',
  'calendar',
  'time',
  'flash',
  'water',
  'phone-portrait',
  'laptop',
  'restaurant',
  'cafe',
  'fast-food',
  'pizza',
  'ice-cream',
  'nutrition',
  'game-controller',
  'musical-notes',
  'film',
  'ticket',
  'barbell',
  'football',
  'medkit',
  'school',
  'shirt',
  'briefcase',
  'people',
  'person',
  'sunny',
  'moon',
  'cloud',
  'infinite',
  'rocket',
  'earth',
];

// ============================================================
// 账户头像（支持图标 / 相册图片）
// ============================================================


/** 统一的相册选图 */
async function pickAccountImage(onImage: (uri: string) => void) {
  try {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();

    // 权限被拒时必须明确反馈，否则表现为"点了没反应"
    if (!perm.granted) {
      Alert.alert(
        '需要相册权限',
        '请在「设置 → 隐私与安全性 → 照片」中允许本 App 访问相册，然后再试。',
        [
          { text: '取消', style: 'cancel' },
          { text: '去设置', onPress: () => Linking.openSettings() },
        ]
      );
      return;
    }

    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });

    if (!res.canceled && res.assets?.[0]?.uri) {
      const saved = await persistPickedImage(res.assets[0].uri, 'acc');
      onImage(saved);
    }
  } catch {
    Alert.alert('打不开相册', '请稍后重试，或检查系统权限设置。');
  }
}

/** 账户图标：只支持从相册选图（竖排紧凑版，用于账户详情） */
function IconPicker({
  imageUri,
  onImage,
  onClearImage,
}: {
  imageUri?: string;
  onImage: (uri: string) => void;
  onClearImage: () => void;
}) {
  const t = useTheme();

  const pickImage = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) return;
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });
      if (!res.canceled && res.assets?.[0]?.uri) {
      const saved = await persistPickedImage(res.assets[0].uri, 'acc');
      onImage(saved);
    }
    } catch {
      // 用户取消或权限被拒
    }
  };

  return (
    <View>
      <Pressable onPress={pickImage}>
        {({ pressed }) => (
          <View
            style={{
              width: 52,
              height: 52,
              borderRadius: 26,
              backgroundColor: t.fill,
              alignItems: 'center',
              justifyContent: 'center',
              opacity: pressed ? 0.6 : 1,
              overflow: 'hidden',
            }}
          >
            {imageUri ? (
              <Image source={{ uri: resolveLocalImageUri(imageUri) }} style={{ width: 52, height: 52 }} />
            ) : (
              <Ionicons name="images-outline" size={21} color={t.text2} />
            )}
          </View>
        )}
      </Pressable>

      <Text style={{ fontSize: 10, color: t.text3, marginTop: 5 }}>
        {imageUri ? '点击更换' : '点击选图'}
      </Text>
      {imageUri ? (
        <Pressable onPress={onClearImage} hitSlop={6}>
          <Text style={{ fontSize: 10, color: expenseColor, marginTop: 2 }}>清除</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
// 资产列表里的一行
// ============================================================

const AccountRow = React.memo(function AccountRow({
  account,
  color,
  onPress,
  onLongPress,
}: {
  account: Account;
  color: string;
  onPress: () => void;
  onLongPress?: () => void;
}) {
  const t = useTheme();

  const title = accountDisplayName(account);

  const cardLabel =
    account.cardType === 'credit' ? '信用卡' : account.cardType === 'debit' ? '储蓄卡' : '';
  const parts: string[] = [];
  if (cardLabel) parts.push(cardLabel);
  if (account.cardTail) parts.push('尾号 ' + account.cardTail);
  const subtitle = parts.join(' · ');
  const repayRem = getLiabilityRepaymentReminder(account);

  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} delayLongPress={300}>
      {({ pressed }) => (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            paddingVertical: 11,
            paddingHorizontal: 12,
            opacity: pressed ? 0.65 : 1,
            transform: [{ scale: pressed ? 0.982 : 1 }],
          }}
        >
          <AccountAvatar account={account} color={color} size={30} />

          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text numberOfLines={1} style={{ fontSize: 13.5, color: t.text, flexShrink: 1 }}>
                {title}
              </Text>
              {repayRem ? (
                <View
                  style={{
                    flexShrink: 0,
                    paddingHorizontal: 6,
                    paddingVertical: 1.5,
                    borderRadius: 99,
                    backgroundColor: repayRem.urgent ? expenseColor + '16' : '#FF950018',
                  }}
                >
                  <Text
                    style={{
                      fontSize: 9.5,
                      fontWeight: '700',
                      color: repayRem.urgent ? expenseColor : '#D97706',
                    }}
                  >
                    {repayRem.label}
                  </Text>
                </View>
              ) : null}
            </View>
            {subtitle ? (
              <Text numberOfLines={1} style={{ fontSize: 10, color: t.text3, marginTop: 1 }}>
                {subtitle}
              </Text>
            ) : null}
          </View>

          <Text
            style={{
              fontSize: 14,
              fontWeight: '600',
              color: account.kind === 'liability' ? expenseColor : t.text,
              fontVariant: ['tabular-nums'],
            }}
          >
            {moneySymbolSigned(account.balance)}
          </Text>
          <Ionicons name="chevron-forward" size={12} color={t.text3} />
        </View>
      )}
    </Pressable>
  );
});

// ============================================================
// 新增账户面板
// ============================================================

export function NewAccountPanel({
  onDone,
  onMessage,
}: {
  onDone: (created?: { name: string; balance: number }) => void;
  onMessage: (msg: string) => void;
}) {
  const t = useTheme();
  const { state, addAccount } = useStore();

  const [picked, setPicked] = useState<AccountTemplate | null>(null);
  const [tplQuery, setTplQuery] = useState('');
  const [bankId, setBankId] = useState<string | undefined>(undefined);
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('card');
  const [imageUri, setImageUri] = useState<string | undefined>(undefined);
  const [tail, setTail] = useState('');
  const [repayDay, setRepayDay] = useState('');
  const [balance, setBalance] = useState('');
  const [bankModalOpen, setBankModalOpen] = useState(false);
  const [bankQuery, setBankQuery] = useState('');
  const formScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const nameY = useRef(0);
  const tailY = useRef(0);
  const repayDayY = useRef(0);

  /** 键盘弹出时，把输入框顶到可见区域 */
  const revealField = (y: number) => {
    setTimeout(() => {
      formScrollRef.current?.scrollTo({ y: Math.max(0, y - 110), animated: true });
    }, 160);
  };

  const isBankCard = picked?.key === 'bank_debit' || picked?.key === 'bank_credit';
  const isCustomBank = bankId === '__custom__';
  const activeBank = BANKS.find((b) => b.id === bankId);

  const visiblePopularBanks = useMemo(() => {
    const base = POPULAR_BANK_IDS
      .map((id) => BANKS.find((b) => b.id === id))
      .filter((b): b is BankItem => Boolean(b));
    if (activeBank && !POPULAR_BANK_IDS.includes(activeBank.id)) {
      return [activeBank, ...base];
    }
    return base;
  }, [activeBank]);

  const filteredBanks = useMemo(() => {
    const q = bankQuery.trim().toLowerCase();
    if (!q) return BANKS;
    return BANKS.filter(
      (b) =>
        b.name.toLowerCase().includes(q) ||
        b.short.toLowerCase().includes(q) ||
        b.id.toLowerCase().includes(q) ||
        (b.aliases ?? []).some((a) => a.toLowerCase().includes(q))
    );
  }, [bankQuery]);

  const pickedMeta = picked ? GROUP_META.find((g) => g.key === picked.group) : undefined;
  const themeColor = pickedMeta?.color ?? accent;

  const pick = (tpl: AccountTemplate) => {
    setPicked(tpl);
    setBankId(undefined);
    setBankModalOpen(false);
    setBankQuery('');
    setName(tpl.key === 'bank_debit' || tpl.key === 'bank_credit' ? '' : tpl.name);
    setIcon(tpl.icon);
    setImageUri(undefined);
    setTail('');
    setRepayDay('');
    setBalance('');
  };

  const chooseBank = (id: string) => {
    const bank = BANKS.find((b) => b.id === id);
    if (!bank) return;
    setBankId(id);
    setName(bank.name);
  };

  const save = () => {
    if (!picked) return;
    // 银行卡：名字去掉「储蓄卡/信用卡」，卡类型单独存
    const rawName = name.trim();
    const finalName =
      (isBankCard ? rawName.replace(/(储蓄卡|借记卡|信用卡)$/, '').trim() : rawName) || rawName;
    const cardType: 'debit' | 'credit' | undefined = isBankCard
      ? picked.key === 'bank_credit'
        ? 'credit'
        : 'debit'
      : undefined;
    if (!finalName) return onMessage('给账户起个名字');
    if (isBankCard && !activeBank && !isCustomBank) {
      return onMessage('先选一家银行');
    }
    const cleanTail = isBankCard ? tail.replace(/[^0-9]/g, '') : '';
    if (isBankCard && cleanTail && cleanTail.length !== 4) {
      return onMessage('卡号尾号请填 4 位数字');
    }
    const cleanRepayRaw = picked.kind === 'liability' ? repayDay.replace(/[^0-9]/g, '') : '';
    const cleanRepayDay = cleanRepayRaw ? normalizeRepaymentDay(cleanRepayRaw) : undefined;
    if (picked.kind === 'liability' && cleanRepayRaw && !cleanRepayDay) {
      return onMessage('每月还款日请填 1～31 的数字');
    }

    const dup = state.accounts.some(
      (a) =>
        a.name === finalName &&
        a.group === picked.group &&
        (a.cardType ?? '') === (cardType ?? '') &&
        (a.cardTail ?? '') === cleanTail
    );
    if (dup) {
      return onMessage(
        cleanTail
          ? `已经有「${finalName}（尾号 ${cleanTail}）」了`
          : `已经有「${finalName}」了`
      );
    }

    const finalBalance = Number(balance.replace(',', '.')) || 0;

    const tplBrand =
      isBankCard && (activeBank || isCustomBank)
        ? undefined
        : (picked.brand ?? ACCOUNT_ICON_FIX[picked.name]?.brand);
    addAccount({
      name: finalName,
      icon,
      kind: picked.kind,
      group: picked.group,
      balance: finalBalance,
      cardTail: isBankCard ? cleanTail || undefined : undefined,
      cardType,
      repaymentDay: picked.kind === 'liability' ? cleanRepayDay : undefined,
      imageUri,
      bankId: isBankCard && !isCustomBank ? activeBank?.id : undefined,
      bankShort: isBankCard
        ? isCustomBank
          ? name.trim().charAt(0) || undefined
          : activeBank?.short
        : undefined,
      bankColor: isBankCard
        ? isCustomBank
          ? accent
          : activeBank?.color
        : undefined,
      brand: tplBrand,
    });

    onDone({ name: finalName, balance: finalBalance });
  };

  const tplSearch = tplQuery.trim().toLowerCase();

  // ---------- 选模板 / 填表（统一左右滑移过渡） ----------
  return (
    <SlideFadeView
      triggerKey={picked ? picked.key : '__list__'}
      direction={picked ? 'right' : 'left'}
      distance={22}
      durationMs={210}
      style={{ paddingHorizontal: 20, paddingTop: 6, maxHeight: '100%', flexShrink: 1 }}
    >
      {!picked ? (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
            <Text style={{ fontSize: 18, fontWeight: '700', color: t.text }}>添加账户</Text>
            <View style={{ flex: 1 }} />
            <Pressable onPress={() => onDone()} hitSlop={10}>
              <Text style={{ fontSize: 14, color: accent }}>取消</Text>
            </Pressable>
          </View>

          {/* 极简快速搜索条 */}
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 7,
              backgroundColor: t.fill,
              borderRadius: 12,
              paddingHorizontal: 11,
              paddingVertical: 8,
              marginBottom: 4,
            }}
          >
            <Ionicons name="search" size={15} color={t.text3} />
            <TextInput
              value={tplQuery}
              onChangeText={setTplQuery}
              placeholder="搜索账户或平台"
              placeholderTextColor={t.text3}
              returnKeyType="search"
              style={{ flex: 1, fontSize: 13.5, color: t.text, padding: 0 }}
            />
            {tplQuery.length > 0 ? (
              <Pressable onPress={() => setTplQuery('')} hitSlop={8}>
                <Ionicons name="close-circle" size={15} color={t.text3} />
              </Pressable>
            ) : null}
          </View>

          <ScrollView
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            showsVerticalScrollIndicator={false}
            style={{ flexGrow: 0 }}
            contentContainerStyle={{ paddingBottom: 6 }}
          >
            {(() => {
              let matchedTotal = 0;
              const nodes = GROUP_META.map((g) => {
                const groupItems = ALL_TEMPLATES.filter((x) => x.group === g.key);
                const items = tplSearch
                  ? groupItems.filter(
                      (x) =>
                        x.name.toLowerCase().includes(tplSearch) ||
                        g.name.toLowerCase().includes(tplSearch)
                    )
                  : groupItems;
                if (items.length === 0) return null;
                matchedTotal += items.length;
                return (
                  <React.Fragment key={g.key}>
                    {!tplSearch && g.key === 'cash' && (
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          marginTop: 18,
                          marginBottom: 2,
                          paddingHorizontal: 4,
                        }}
                      >
                        <View
                          style={{
                            flex: 1,
                            height: StyleSheet.hairlineWidth,
                            backgroundColor: t.hair,
                          }}
                        />
                        <Text
                          style={{
                            fontSize: 11.5,
                            fontWeight: '500',
                            color: t.text3,
                            marginHorizontal: 10,
                          }}
                        >
                          日常与资产负债
                        </Text>
                        <View
                          style={{
                            flex: 1,
                            height: StyleSheet.hairlineWidth,
                            backgroundColor: t.hair,
                          }}
                        />
                      </View>
                    )}
                    <View style={{ marginTop: 14 }}>
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          marginBottom: 10,
                          paddingHorizontal: 4,
                        }}
                      >
                        <GroupBadge group={g} size={18} />
                        <Text
                          style={{ fontSize: 12.5, fontWeight: '600', color: t.text2, marginLeft: 7 }}
                        >
                          {g.name}
                        </Text>
                      </View>

                      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                        {items.map((tpl) => (
                          <SpringPressable
                            key={tpl.key}
                            onPress={() => pick(tpl)}
                            scaleTo={0.92}
                            style={{ width: '20%', alignItems: 'center', marginBottom: 14 }}
                          >
                            <View style={{ alignItems: 'center' }}>
                              <AccountAvatar
                                account={applyAccountIconFix({
                                  name: tpl.name,
                                  icon: tpl.icon,
                                  brand: tpl.brand,
                                })}
                                color={tpl.kind === 'liability' ? '#FF9500' : g.color}
                                size={40}
                              />
                              <Text
                                numberOfLines={1}
                                style={{
                                  fontSize: 10,
                                  color: t.text2,
                                  marginTop: 6,
                                  paddingHorizontal: 2,
                                }}
                              >
                                {tpl.name}
                              </Text>
                            </View>
                          </SpringPressable>
                        ))}
                      </View>
                    </View>
                  </React.Fragment>
                );
              });
              if (tplSearch && matchedTotal === 0) {
                return (
                  <View style={{ alignItems: 'center', paddingVertical: 36 }}>
                    <Ionicons name="search-outline" size={24} color={t.text3} />
                    <Text style={{ fontSize: 13, color: t.text3, marginTop: 8 }}>
                      没有找到匹配的账户模板
                    </Text>
                  </View>
                );
              }
              return nodes;
            })()}
          </ScrollView>
        </>
      ) : (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
            <SpringPressable
              onPress={() => setPicked(null)}
              hitSlop={10}
              scaleTo={0.94}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 1 }}>
                <Ionicons name="chevron-back" size={17} color={t.text2} />
                <Text style={{ fontSize: 14, color: t.text2 }}>返回</Text>
              </View>
            </SpringPressable>

            <Text
              style={{
                flex: 1,
                textAlign: 'center',
                fontSize: 17,
                fontWeight: '700',
                color: t.text,
              }}
            >
              {isBankCard ? '新建银行卡' : '新建账户'}
            </Text>

            <SpringPressable onPress={save} hitSlop={10} scaleTo={0.94}>
              <Text style={{ fontSize: 14.5, fontWeight: '600', color: accent }}>创建账户</Text>
            </SpringPressable>
          </View>

          <ScrollView
            ref={formScrollRef}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            showsVerticalScrollIndicator={false}
            style={{ flexGrow: 0 }}
            contentContainerStyle={{ paddingBottom: 4 }}
          >
        {/* 银行选择：单行横向滑动热门银行 + 全部银行搜索弹层 */}
        {isBankCard ? (
          <View style={{ marginTop: 14 }}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 8,
              }}
            >
              <Text style={{ fontSize: 12.5, color: t.text2 }}>选择银行</Text>
              <Pressable
                onPress={() => {
                  setBankQuery('');
                  setBankModalOpen(true);
                }}
                hitSlop={8}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}
              >
                <Text style={{ fontSize: 12.5, color: accent, fontWeight: '500' }}>
                  全部银行 ({BANKS.length})
                </Text>
                <Ionicons name="chevron-forward" size={13} color={accent} />
              </Pressable>
            </View>

            {(() => {
              type BankTile =
                | { kind: 'bank'; bank: (typeof visiblePopularBanks)[number] }
                | { kind: 'all' }
                | { kind: 'custom' };
              const tiles: BankTile[] = [
                ...visiblePopularBanks.map((bank): BankTile => ({ kind: 'bank', bank })),
                { kind: 'all' },
                { kind: 'custom' },
              ];
              const colCount = Math.ceil(tiles.length / 2);
              const cols: Array<[BankTile, BankTile | undefined]> = [];
              for (let c = 0; c < colCount; c++) {
                cols.push([tiles[c], tiles[c + colCount]]);
              }
              const renderTile = (tile: BankTile) => {
                if (tile.kind === 'bank') {
                  const b = tile.bank;
                  const on = bankId === b.id;
                  return (
                    <SpringPressable
                      key={b.id}
                      onPress={() => chooseBank(b.id)}
                      scaleTo={0.92}
                      style={{ width: 60, alignItems: 'center' }}
                    >
                      <View style={{ alignItems: 'center' }}>
                        <View>
                          <AccountAvatar
                            account={{
                              name: b.name,
                              icon: 'card',
                              bankId: b.id,
                              bankShort: b.short,
                              bankColor: b.color,
                            }}
                            color={b.color}
                            size={44}
                          />
                          {on ? (
                            <View
                              style={{
                                position: 'absolute',
                                right: -3,
                                bottom: -3,
                                width: 17,
                                height: 17,
                                borderRadius: 9,
                                backgroundColor: b.color,
                                alignItems: 'center',
                                justifyContent: 'center',
                                borderWidth: 1.5,
                                borderColor: t.surface,
                              }}
                            >
                              <Ionicons name="checkmark" size={10} color="#fff" />
                            </View>
                          ) : null}
                        </View>
                        <Text
                          numberOfLines={1}
                          style={{
                            fontSize: 10.5,
                            marginTop: 5,
                            color: on ? b.color : t.text2,
                            fontWeight: on ? '600' : '400',
                          }}
                        >
                          {b.name}
                        </Text>
                      </View>
                    </SpringPressable>
                  );
                }
                if (tile.kind === 'all') {
                  return (
                    <Pressable
                      key="__all_banks__"
                      onPress={() => {
                        setBankQuery('');
                        setBankModalOpen(true);
                      }}
                      style={{ width: 60, alignItems: 'center' }}
                    >
                      {({ pressed }) => (
                        <View style={{ alignItems: 'center', opacity: pressed ? 0.65 : 1 }}>
                          <View
                            style={{
                              width: 44,
                              height: 44,
                              borderRadius: 11,
                              backgroundColor: t.fill,
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            <Ionicons name="grid-outline" size={20} color={t.text2} />
                          </View>
                          <Text
                            numberOfLines={1}
                            style={{ fontSize: 10.5, marginTop: 5, color: t.text2 }}
                          >
                            全部银行
                          </Text>
                        </View>
                      )}
                    </Pressable>
                  );
                }
                return (
                  <Pressable
                    key="__custom_bank__"
                    onPress={() => setBankId('__custom__')}
                    style={{ width: 60, alignItems: 'center' }}
                  >
                    {({ pressed }) => (
                      <View style={{ alignItems: 'center', opacity: pressed ? 0.65 : 1 }}>
                        <View
                          style={{
                            width: 44,
                            height: 44,
                            borderRadius: 11,
                            backgroundColor: accent + '1A',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <Ionicons name="add" size={21} color={accent} />
                        </View>
                        <Text
                          numberOfLines={1}
                          style={{
                            fontSize: 10.5,
                            marginTop: 5,
                            color: isCustomBank ? accent : t.text2,
                            fontWeight: isCustomBank ? '600' : '400',
                          }}
                        >
                          自定义
                        </Text>
                      </View>
                    )}
                  </Pressable>
                );
              };

              return (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={{ gap: 12, paddingVertical: 4, paddingRight: 6 }}
                >
                  {cols.map(([topTile, bottomTile], ci) => (
                    <View key={ci} style={{ gap: 12 }}>
                      {renderTile(topTile)}
                      {bottomTile ? renderTile(bottomTile) : <View style={{ width: 60, height: 64 }} />}
                    </View>
                  ))}
                </ScrollView>
              );
            })()}
          </View>
        ) : null}

        {/* 账户名称 */}
        <View
          onLayout={(e) => {
            nameY.current = e.nativeEvent.layout.y;
          }}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 18 }}
        >
          <Text style={{ width: 68, fontSize: 12.5, color: t.text2 }}>账户名称</Text>
          <View
            style={{
              flex: 1,
              borderRadius: 14,
              backgroundColor: t.fill,
              paddingHorizontal: 12,
              paddingVertical: 10,
            }}
          >
            <TextInput
              value={name}
              onChangeText={setName}
              onFocus={() => revealField(nameY.current)}
              returnKeyType="done"
              placeholder={picked.name}
              placeholderTextColor={t.text3}
              style={{ fontSize: 14.5, fontWeight: '600', color: t.text, padding: 0 }}
            />
          </View>
        </View>

        {/* 卡号后四位 */}
        {isBankCard ? (
          <View
            onLayout={(e) => {
              tailY.current = e.nativeEvent.layout.y;
            }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12 }}
          >
            <Text style={{ width: 68, fontSize: 12.5, color: t.text2 }}>卡号后四位</Text>
            <View
              style={{
                flex: 1,
                borderRadius: 14,
                backgroundColor: t.fill,
                paddingHorizontal: 12,
                paddingVertical: 10,
              }}
            >
              <TextInput
                value={tail}
                onChangeText={(v) => setTail(v.replace(/[^0-9]/g, '').slice(0, 4))}
                onFocus={() => revealField(tailY.current)}
                placeholder="1234"
                placeholderTextColor={t.text3}
                keyboardType="number-pad"
                maxLength={4}
                style={{
                  fontSize: 14.5,
                  fontWeight: '600',
                  color: t.text,
                  fontVariant: ['tabular-nums'],
                  padding: 0,
                }}
              />
            </View>
          </View>
        ) : null}

        {/* 每月还款日（仅负债账户选填） */}
        {picked.kind === 'liability' ? (
          <View
            onLayout={(e) => {
              repayDayY.current = e.nativeEvent.layout.y;
            }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12 }}
          >
            <Text style={{ width: 68, fontSize: 12.5, color: t.text2 }}>每月还款日</Text>
            <View
              style={{
                flex: 1,
                borderRadius: 14,
                backgroundColor: t.fill,
                paddingHorizontal: 12,
                paddingVertical: 10,
                flexDirection: 'row',
                alignItems: 'center',
              }}
            >
              <TextInput
                value={repayDay}
                onChangeText={(v) => setRepayDay(v.replace(/[^0-9]/g, '').slice(0, 2))}
                onFocus={() => revealField(repayDayY.current)}
                placeholder="选填 · 1～31 日"
                placeholderTextColor={t.text3}
                keyboardType="number-pad"
                maxLength={2}
                style={{
                  flex: 1,
                  fontSize: 14.5,
                  fontWeight: '600',
                  color: t.text,
                  fontVariant: ['tabular-nums'],
                  padding: 0,
                }}
              />
              {repayDay.length > 0 ? (
                <Text style={{ fontSize: 12.5, color: t.text3, marginLeft: 4 }}>日</Text>
              ) : null}
            </View>
          </View>
        ) : null}

        {/* 图标 | 余额（扁平浅灰圆角块，与白底抽屉融为一体、无灰色投影边） */}
        <View style={{ flexDirection: 'row', gap: 12, marginTop: 16 }}>
          <Pressable style={{ flex: 1 }} onPress={() => pickAccountImage(setImageUri)}>
            {({ pressed }) => (
              <View
                style={{
                  height: 104,
                  borderRadius: 18,
                  backgroundColor: t.fill,
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 7,
                  opacity: pressed ? 0.65 : 1,
                }}
              >
                {imageUri ? (
                  <Image
                    source={{ uri: resolveLocalImageUri(imageUri) }}
                    style={{ width: 48, height: 48, borderRadius: 24 }}
                  />
                ) : (
                  <View>
                    <AccountAvatar
                      account={applyAccountIconFix({
                        name,
                        icon,
                        imageUri: undefined,
                        brand:
                          isBankCard && (activeBank || (isCustomBank && name.trim().length > 0))
                            ? undefined
                            : (picked.brand ?? ACCOUNT_ICON_FIX[picked.name]?.brand),
                        bankId: isBankCard && !isCustomBank ? activeBank?.id : undefined,
                        bankShort: isBankCard
                          ? isCustomBank
                            ? name.trim().charAt(0) || undefined
                            : activeBank?.short
                          : undefined,
                        bankColor: isBankCard
                          ? isCustomBank
                            ? accent
                            : activeBank?.color
                          : undefined,
                      })}
                      color={themeColor}
                      size={48}
                    />
                    <View
                      style={{
                        position: 'absolute',
                        right: -2,
                        bottom: -2,
                        width: 17,
                        height: 17,
                        borderRadius: 9,
                        backgroundColor: themeColor,
                        alignItems: 'center',
                        justifyContent: 'center',
                        borderWidth: 1.5,
                        borderColor: t.fill,
                      }}
                    >
                      <Ionicons name="camera" size={8} color="#fff" />
                    </View>
                  </View>
                )}
                <Text style={{ fontSize: 10.5, color: t.text3 }}>
                  {imageUri ? '更换图标' : '点击更换'}
                </Text>
              </View>
            )}
          </Pressable>

          <View style={{ flex: 1 }}>
            <View
              style={{
                height: 104,
                borderRadius: 18,
                backgroundColor: t.fill,
                justifyContent: 'center',
                alignItems: 'center',
                paddingHorizontal: 14,
              }}
            >
              <Text style={{ fontSize: 10.5, color: t.text3 }}>
                {picked.kind === 'liability' ? '待还' : '余额'}
              </Text>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginTop: 6,
                  maxWidth: '100%',
                }}
              >
                <Text style={{ fontSize: 15, color: t.text3, marginRight: 2 }}>¥</Text>
                <TextInput
                  value={balance}
                  onChangeText={setBalance}
                  onFocus={() => {
                    setTimeout(() => {
                      formScrollRef.current?.scrollToEnd({ animated: true });
                    }, 160);
                  }}
                  placeholder="0.00"
                  placeholderTextColor={t.text3}
                  keyboardType="decimal-pad"
                  style={{
                    minWidth: 52,
                    flexShrink: 1,
                    textAlign: 'center',
                    fontSize: 20,
                    fontWeight: '700',
                    color: picked.kind === 'liability' ? expenseColor : t.text,
                    padding: 0,
                    fontVariant: ['tabular-nums'],
                  }}
                />
              </View>
              {picked.kind === 'liability' ? (
                <Text style={{ fontSize: 9.5, color: t.text3, marginTop: 4 }}>
                  填正数，表示还欠多少
                </Text>
              ) : null}
            </View>
          </View>
        </View>

        {imageUri ? (
          <Pressable
            onPress={() => setImageUri(undefined)}
            style={{ alignSelf: 'center', marginTop: 10, padding: 4 }}
          >
            <Text style={{ fontSize: 11.5, color: expenseColor }}>清除图标</Text>
          </Pressable>
        ) : null}

      </ScrollView>

      {/* 全部银行搜索弹层 */}
      <Modal
        visible={bankModalOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setBankModalOpen(false)}
      >
        <View style={{ flex: 1, backgroundColor: t.bg }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingHorizontal: 20,
              paddingTop: 18,
              paddingBottom: 12,
            }}
          >
            <View style={{ width: 48 }} />
            <Text style={{ fontSize: 17, fontWeight: '700', color: t.text }}>
              选择银行 ({BANKS.length})
            </Text>
            <Pressable
              onPress={() => setBankModalOpen(false)}
              hitSlop={10}
              style={{ width: 48, alignItems: 'flex-end' }}
            >
              <Text style={{ fontSize: 15, color: accent }}>完成</Text>
            </Pressable>
          </View>

          <View style={{ paddingHorizontal: 20, marginBottom: 8 }}>
            <GlassCard radius={14}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  paddingHorizontal: 12,
                  paddingVertical: 9,
                  gap: 8,
                }}
              >
                <Ionicons name="search" size={16} color={t.text3} />
                <TextInput
                  value={bankQuery}
                  onChangeText={setBankQuery}
                  placeholder="搜索银行名称或简称（如 招行、微众、农信）"
                  placeholderTextColor={t.text3}
                  clearButtonMode="while-editing"
                  returnKeyType="search"
                  style={{ flex: 1, fontSize: 14, color: t.text, padding: 0 }}
                />
                {bankQuery.length > 0 ? (
                  <Pressable onPress={() => setBankQuery('')} hitSlop={8}>
                    <Ionicons name="close-circle" size={16} color={t.text3} />
                  </Pressable>
                ) : null}
              </View>
            </GlassCard>
          </View>

          <ScrollView
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40 }}
          >
            {BANK_CATEGORIES.map((cat) => {
              const list = filteredBanks.filter((b) => b.category === cat.key);
              if (list.length === 0) return null;
              return (
                <View key={cat.key} style={{ marginTop: 16 }}>
                  <Text
                    style={{
                      fontSize: 12.5,
                      fontWeight: '600',
                      color: t.text2,
                      paddingHorizontal: 6,
                      marginBottom: 8,
                    }}
                  >
                    {cat.label}
                  </Text>
                  <GlassCard radius={18}>
                    <View
                      style={{
                        flexDirection: 'row',
                        flexWrap: 'wrap',
                        paddingVertical: 10,
                        paddingHorizontal: 4,
                      }}
                    >
                      {list.map((b) => {
                        const on = bankId === b.id;
                        return (
                          <Pressable
                            key={b.id}
                            onPress={() => {
                              chooseBank(b.id);
                              setBankModalOpen(false);
                            }}
                            style={{ width: '25%', alignItems: 'center', paddingVertical: 8 }}
                          >
                            {({ pressed }) => (
                              <View style={{ alignItems: 'center', opacity: pressed ? 0.65 : 1 }}>
                                <View>
                                  <AccountAvatar
                                    account={{
                                      name: b.name,
                                      icon: 'card',
                                      bankId: b.id,
                                      bankShort: b.short,
                                      bankColor: b.color,
                                    }}
                                    color={b.color}
                                    size={44}
                                  />
                                  {on ? (
                                    <View
                                      style={{
                                        position: 'absolute',
                                        right: -3,
                                        bottom: -3,
                                        width: 17,
                                        height: 17,
                                        borderRadius: 9,
                                        backgroundColor: b.color,
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        borderWidth: 1.5,
                                        borderColor: t.surface,
                                      }}
                                    >
                                      <Ionicons name="checkmark" size={10} color="#fff" />
                                    </View>
                                  ) : null}
                                </View>
                                <Text
                                  numberOfLines={1}
                                  style={{
                                    fontSize: 11,
                                    marginTop: 5,
                                    color: on ? b.color : t.text,
                                    fontWeight: on ? '600' : '400',
                                  }}
                                >
                                  {b.name}
                                </Text>
                              </View>
                            )}
                          </Pressable>
                        );
                      })}
                    </View>
                  </GlassCard>
                </View>
              );
            })}

            {filteredBanks.length === 0 ? (
              <Text
                style={{
                  textAlign: 'center',
                  color: t.text3,
                  fontSize: 13,
                  marginTop: 28,
                }}
              >
                没有找到匹配的银行，可直接点下方「自定义其他银行」
              </Text>
            ) : null}

            <Pressable
              onPress={() => {
                setBankId('__custom__');
                setBankModalOpen(false);
              }}
              style={{ marginTop: 18 }}
            >
              <GlassCard radius={16}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    paddingVertical: 13,
                    gap: 6,
                  }}
                >
                  <Ionicons name="add-circle-outline" size={18} color={accent} />
                  <Text style={{ fontSize: 14, fontWeight: '600', color: accent }}>
                    自定义其他银行
                  </Text>
                </View>
              </GlassCard>
            </Pressable>
          </ScrollView>
        </View>
      </Modal>
        </>
      )}
    </SlideFadeView>
  );
}


// ============================================================
export function AccountDetailPanel({
  accountId,
  onClose,
  onQuickAdd,
  onEditTxn,
  onMessage,
}: {
  accountId: string;
  onClose: () => void;
  onQuickAdd: (accountId: string) => void;
  onEditTxn: (txn: Txn) => void;
  onMessage: (msg: string) => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { state, updateAccount, removeAccount, removeTxn, transfer } = useStore();

  const account = state.accounts.find((a) => a.id === accountId);
  const [nameDraft, setNameDraft] = useState(account?.name ?? '');
  const [tailDraft, setTailDraft] = useState(account?.cardTail ?? '');
  const [repayDayDraft, setRepayDayDraft] = useState(
    account?.repaymentDay ? String(account.repaymentDay) : ''
  );
  const [balDraft, setBalDraft] = useState(
    account && account.balance !== 0
      ? String(Math.round((account.balance + Number.EPSILON) * 100) / 100)
      : ''
  );

  // 余额被外部改动时（详情里记一笔 / 转账 / 改金额）同步回输入框，
  // 自己手动输入时不覆盖，避免把正在打的字冲掉
  const balPushed = useRef(account?.balance ?? 0);

  useEffect(() => {
    setNameDraft(account?.name ?? '');
    setTailDraft(account?.cardTail ?? '');
    setRepayDayDraft(account?.repaymentDay ? String(account.repaymentDay) : '');
    const bal = account?.balance ?? 0;
    balPushed.current = bal;
    setBalDraft(
      bal === 0 ? '' : String(Math.round((bal + Number.EPSILON) * 100) / 100)
    );
  }, [account?.id]);

  useEffect(() => {
    if (!account) return;
    if (account.balance !== balPushed.current) {
      balPushed.current = account.balance;
      setBalDraft(
        account.balance === 0
          ? ''
          : String(Math.round((account.balance + Number.EPSILON) * 100) / 100)
      );
    }
  }, [account?.balance]);

  const commitBalanceDraft = () => {
    if (!account) return;
    const raw = balDraft.trim().replace(',', '.');
    if (!raw) {
      setBalDraft('');
      return;
    }
    const n = Number(raw);
    if (!Number.isFinite(n)) {
      setBalDraft(
        account.balance === 0
          ? ''
          : String(Math.round((account.balance + Number.EPSILON) * 100) / 100)
      );
      return;
    }
    const rounded = Math.round((n + Number.EPSILON) * 100) / 100;
    setBalDraft(String(rounded));
    balPushed.current = rounded;
    updateAccount(account.id, { balance: rounded });
  };

  const [showTransfer, setShowTransfer] = useState(false);
  const [toId, setToId] = useState<string | undefined>(undefined);
  const [transferAmount, setTransferAmount] = useState('');
  const [balFocused, setBalFocused] = useState(false);
  const balInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [openMonth, setOpenMonth] = useState<Record<string, boolean>>({});
  const { width: winW, height: winH } = useWindowDimensions();
  const detailScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  // 键盘高度：弹出时把面板压到可视区内，避免被顶出屏幕
  const [kb, setKb] = useState(0);
  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const s1 = Keyboard.addListener(showEvt, (e) => setKb(e.endCoordinates.height));
    const s2 = Keyboard.addListener(hideEvt, () => setKb(0));
    return () => {
      s1.remove();
      s2.remove();
    };
  }, []);

  // 顶部固定区（抓手 + 标题 + 账户抬头 + 银行卡尾号行 + 负债还款日行）精确扣除，避免底部流水被 SheetPanel 截断
  const sheetBottomPad = kb > 0 ? 8 : insets.bottom + 14;
  const fixedChrome =
    (account?.cardType ? 222 : 164) +
    (account?.kind === 'liability' ? 50 : 0) +
    sheetBottomPad +
    22;
  const panelMax =
    kb > 0
      ? Math.max(140, Math.round((winH - kb) * 0.9) - fixedChrome)
      : Math.max(280, Math.round(winH * 0.88) - fixedChrome);

  // 名称：失焦或点「保存」时提交，不会因为点了别处就丢掉
  const commitName = () => {
    if (!account) return;
    const v = nameDraft.trim();
    if (!v) {
      setNameDraft(account.name);
      return;
    }
    if (v !== account.name) {
      updateAccount(account.id, { name: v });
      onMessage('名称已更新');
    }
  };

  const commitRepayDay = () => {
    if (!account || account.kind !== 'liability') return;
    const raw = repayDayDraft.replace(/[^0-9]/g, '');
    if (!raw) {
      setRepayDayDraft('');
      if (account.repaymentDay !== undefined) {
        updateAccount(account.id, { repaymentDay: undefined });
      }
      return;
    }
    const normalized = normalizeRepaymentDay(raw);
    if (!normalized) {
      setRepayDayDraft(account.repaymentDay ? String(account.repaymentDay) : '');
      onMessage('每月还款日请填 1～31 的数字');
      return;
    }
    setRepayDayDraft(String(normalized));
    if (normalized !== account.repaymentDay) {
      updateAccount(account.id, { repaymentDay: normalized });
    }
  };

  const done = () => {
    commitName();
    commitBalanceDraft();
    commitRepayDay();
    onClose();
  };

  const accountIdSafe = account?.id;
  const [monthLimits, setMonthLimits] = useState<Record<string, number>>({});

  useEffect(() => {
    setMonthLimits({});
    setOpenMonth({});
  }, [accountIdSafe]);

  const catById = useMemo(
    () => new Map(state.categories.map((c) => [c.id, c])),
    [state.categories]
  );

  const accById = useMemo(
    () => new Map(state.accounts.map((a) => [a.id, a])),
    [state.accounts]
  );

  const allAccountRecords = useMemo(
    () =>
      accountIdSafe
        ? state.txns
            .filter((x) => x.accountId === accountIdSafe || x.toAccountId === accountIdSafe)
            .sort((a, b) => b.date - a.date)
        : [],
    [state.txns, accountIdSafe]
  );

  const allMonthGroups = useMemo(() => {
    const map = new Map<
      string,
      { key: string; label: string; sort: number; items: Txn[]; net: number }
    >();
    for (const r of allAccountRecords) {
      const d = new Date(r.date);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      let g = map.get(key);
      if (!g) {
        g = {
          key,
          label: `${d.getFullYear()}年${d.getMonth() + 1}月`,
          sort: d.getFullYear() * 100 + d.getMonth(),
          items: [],
          net: 0,
        };
        map.set(key, g);
      }
      g.items.push(r);
      const isIn = r.toAccountId === accountIdSafe;
      g.net += r.direction === 'income' || isIn ? r.amount : -r.amount;
    }
    return [...map.values()].sort((a, b) => b.sort - a.sort);
  }, [allAccountRecords, accountIdSafe]);

  if (!account) return null;

  const isMonthOpen = (key: string) => openMonth[key] ?? key === allMonthGroups[0]?.key;

  const groupMeta = GROUP_META.find((g) => g.key === account.group);
  const themeColor = groupMeta?.color ?? t.accent;
  const others = state.accounts.filter((a) => a.id !== account.id);

  return (
    <View style={{ maxHeight: '100%' }}>
      {/* 固定标题栏：输入金额时不会把「保存」挤走 */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: 20,
          paddingTop: 6,
          paddingBottom: 8,
        }}
      >
        <Text style={{ fontSize: 18, fontWeight: '700', color: t.text }}>账户详情</Text>
        <View style={{ flex: 1 }} />
        <SpringPressable onPress={done} hitSlop={10} scaleTo={0.93}>
          <Text style={{ fontSize: 14, fontWeight: '600', color: t.accent }}>保存</Text>
        </SpringPressable>
      </View>

      {/* 抬头固定在顶部：紧凑单行（左：头像+清爽单行身份｜右：宽裕自适应居中白框） */}
      <View style={{ paddingHorizontal: 20 }}>
      {(() => {
        const metaText = [
          groupMeta?.name,
          account.cardType ? (account.cardType === 'credit' ? '信用卡' : '储蓄卡') : null,
        ]
          .filter(Boolean)
          .join(' · ');
        const balDigits = balDraft.replace(/\D/g, '').length;
        const balFontSize =
          balDigits >= 11 ? 12.5 : balDigits >= 9 ? 14 : balDigits >= 7 ? 15.5 : 17.5;
        const maxBalW = Math.min(172, Math.max(146, Math.round(winW * 0.42)));
        const balBoxWidth = Math.min(maxBalW, Math.max(130, 34 + Math.max(6, balDraft.length) * 10.5));
        const isLiab = account.kind === 'liability';
        return (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              paddingVertical: 13,
              paddingHorizontal: 12,
              borderRadius: 18,
              backgroundColor: t.fill,
              marginTop: 12,
            }}
          >
            <SpringPressable
              scaleTo={0.93}
              onPress={() =>
                pickAccountImage((uri) => updateAccount(account.id, { imageUri: uri }))
              }
            >
              <View>
                <AccountAvatar account={account} color={themeColor} size={38} />
                <View
                  style={{
                    position: 'absolute',
                    right: -2,
                    bottom: -2,
                    width: 16,
                    height: 16,
                    borderRadius: 8,
                    backgroundColor: themeColor,
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderWidth: 1.5,
                    borderColor: t.fill,
                  }}
                >
                  <Ionicons name="camera" size={8} color="#fff" />
                </View>
              </View>
            </SpringPressable>

            <View style={{ flex: 1, minWidth: 0 }}>
              <TextInput
                value={nameDraft}
                onChangeText={setNameDraft}
                onBlur={commitName}
                onSubmitEditing={commitName}
                returnKeyType="done"
                numberOfLines={1}
                placeholder={account.name}
                placeholderTextColor={t.text3}
                style={{ fontSize: 15, fontWeight: '700', color: t.text, padding: 0 }}
              />
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 5,
                  marginTop: 3.5,
                  flexWrap: 'nowrap',
                }}
              >
                {metaText ? (
                  <Text
                    numberOfLines={1}
                    style={{ fontSize: 11, color: t.text3, flexShrink: 1 }}
                  >
                    {metaText}
                  </Text>
                ) : null}
                <View
                  style={{
                    paddingHorizontal: 6,
                    paddingVertical: 1.5,
                    borderRadius: 99,
                    flexShrink: 0,
                    backgroundColor: isLiab ? expenseColor + '16' : t.accent + '18',
                  }}
                >
                  <Text
                    style={{
                      fontSize: 9.5,
                      fontWeight: '700',
                      color: isLiab ? expenseColor : t.accent,
                    }}
                  >
                    {isLiab ? '负债' : '资产'}
                  </Text>
                </View>
              </View>
            </View>

            <Pressable
              onPress={() => balInputRef.current?.focus()}
              style={{
                width: balBoxWidth,
                flexShrink: 0,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: t.surface,
                borderWidth: balFocused ? 1 : StyleSheet.hairlineWidth,
                borderColor: balFocused
                  ? (isLiab ? expenseColor : t.accent) + '88'
                  : t.cardBorder,
                borderRadius: 13,
                paddingHorizontal: 10,
                paddingVertical: 9,
              }}
            >
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  maxWidth: '100%',
                }}
              >
                <Text
                  style={{
                    fontSize: 13.5,
                    fontWeight: '600',
                    color: t.text3,
                    marginRight: 2,
                    includeFontPadding: false,
                    padding: 0,
                  }}
                >
                  ¥
                </Text>
                <TextInput
                  ref={balInputRef}
                  value={balDraft}
                  onChangeText={(v) => {
                    setBalDraft(v);
                    const n = Number(v.replace(',', '.'));
                    if (v.trim() === '') {
                      balPushed.current = 0;
                      updateAccount(account.id, { balance: 0 });
                    } else if (Number.isFinite(n)) {
                      const rounded = Math.round((n + Number.EPSILON) * 100) / 100;
                      balPushed.current = rounded;
                      updateAccount(account.id, { balance: rounded });
                    }
                  }}
                  placeholder="0.00"
                  placeholderTextColor={t.text3}
                  keyboardType="decimal-pad"
                  maxLength={12}
                  numberOfLines={1}
                  onFocus={() => setBalFocused(true)}
                  onBlur={() => {
                    setBalFocused(false);
                    commitBalanceDraft();
                  }}
                  style={{
                    flexShrink: 1,
                    minWidth: 16,
                    textAlign: 'center',
                    includeFontPadding: false,
                    fontSize: balFontSize,
                    fontWeight: '700',
                    color: isLiab ? expenseColor : t.text,
                    padding: 0,
                    fontVariant: ['tabular-nums'],
                  }}
                />
              </View>
            </Pressable>
          </View>
        );
      })()}
      {/* 银行卡：卡号后四位（可改） */}
      {account.cardType ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            paddingHorizontal: 16,
            paddingVertical: 8,
            borderRadius: 14,
            backgroundColor: t.fill,
            marginTop: 10,
          }}
        >
          <Text style={{ fontSize: 12.5, color: t.text2 }}>卡号后四位</Text>
          <View style={{ flex: 1 }} />
          <TextInput
            value={tailDraft}
            onChangeText={(v) => {
              const digits = v.replace(/[^0-9]/g, '').slice(0, 4);
              setTailDraft(digits);
              updateAccount(account.id, { cardTail: digits || undefined });
            }}
            placeholder="0000"
            placeholderTextColor={t.text3}
            keyboardType="number-pad"
            maxLength={4}
            style={{
              fontSize: 15,
              fontWeight: '600',
              color: t.text,
              textAlign: 'right',
              padding: 0,
              minWidth: 70,
              fontVariant: ['tabular-nums'],
            }}
          />
        </View>
      ) : null}

      {/* 负债账户：每月还款日（选填，临近 5 天且待还 > 0 时轻提醒） */}
      {account.kind === 'liability' ? (() => {
        const parsedDay = normalizeRepaymentDay(repayDayDraft);
        const nextDue = parsedDay ? computeNextRepaymentDue(parsedDay) : undefined;
        const activeRem = getLiabilityRepaymentReminder({
          ...account,
          repaymentDay: parsedDay,
        });
        return (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              paddingHorizontal: 16,
              paddingVertical: 8,
              borderRadius: 14,
              backgroundColor: t.fill,
              marginTop: 10,
            }}
          >
            <Text style={{ fontSize: 12.5, color: t.text2 }}>每月还款日</Text>
            {activeRem ? (
              <View
                style={{
                  paddingHorizontal: 6,
                  paddingVertical: 1.5,
                  borderRadius: 99,
                  backgroundColor: activeRem.urgent ? expenseColor + '16' : '#FF950018',
                }}
              >
                <Text
                  style={{
                    fontSize: 10,
                    fontWeight: '700',
                    color: activeRem.urgent ? expenseColor : '#D97706',
                  }}
                >
                  {activeRem.label}
                </Text>
              </View>
            ) : nextDue ? (
              <Text style={{ fontSize: 11, color: t.text3 }}>
                下次 {nextDue.dueMonth}月{nextDue.dueDay}日
              </Text>
            ) : null}
            <View style={{ flex: 1 }} />
            <TextInput
              value={repayDayDraft}
              onChangeText={(v) => {
                const digits = v.replace(/[^0-9]/g, '').slice(0, 2);
                setRepayDayDraft(digits);
                if (!digits) {
                  updateAccount(account.id, { repaymentDay: undefined });
                  return;
                }
                const n = normalizeRepaymentDay(digits);
                if (n) updateAccount(account.id, { repaymentDay: n });
              }}
              onBlur={commitRepayDay}
              placeholder="未设置"
              placeholderTextColor={t.text3}
              keyboardType="number-pad"
              maxLength={2}
              style={{
                fontSize: 14.5,
                fontWeight: '600',
                color: t.text,
                textAlign: 'right',
                padding: 0,
                minWidth: 46,
                fontVariant: ['tabular-nums'],
              }}
            />
            {repayDayDraft.length > 0 ? (
              <Text style={{ fontSize: 12.5, color: t.text3 }}>日</Text>
            ) : null}
          </View>
        );
      })() : null}
      </View>

      <ScrollView
        ref={detailScrollRef}
        style={{ maxHeight: panelMax }}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 28 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        onScrollBeginDrag={closeSwipeRows}
        showsVerticalScrollIndicator={false}
      >



      {account.imageUri ? (
        <Pressable
          onPress={() => updateAccount(account.id, { imageUri: undefined })}
          style={{ alignSelf: 'flex-end', marginTop: 6, paddingHorizontal: 4, paddingVertical: 2 }}
        >
          <Text style={{ fontSize: 11, color: expenseColor }}>恢复默认图标</Text>
        </Pressable>
      ) : null}

      {/* 动作 */}
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 16 }}>
        <ActionButton icon="add-circle-outline" label="记一笔" onPress={() => onQuickAdd(account.id)} />
        <ActionButton
          icon="swap-horizontal"
          label="互转"
          active={showTransfer}
          onPress={() => {
            LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
            setShowTransfer((v) => !v);
          }}
        />
      </View>

      {showTransfer ? (
        <View style={{ marginTop: 14 }}>
          <Text style={{ fontSize: 12.5, color: t.text2, marginBottom: 8 }}>互转到哪个账户</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {others.map((a) => {
                const on = toId === a.id;
                return (
                  <Pressable key={a.id} onPress={() => setToId(a.id)}>
                    <View
                      style={{
                        paddingHorizontal: 12,
                        paddingVertical: 7,
                        borderRadius: 99,
                        backgroundColor: on ? accent : t.fill,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 12,
                          color: on ? '#fff' : t.text2,
                          fontWeight: on ? '600' : '400',
                        }}
                      >
                        {accountLabel(a)}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </ScrollView>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 }}>
            <GlassCard radius={14} style={{ flex: 1 }}>
              <View
                style={{
                  paddingHorizontal: 14,
                  paddingVertical: 10,
                  flexDirection: 'row',
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontSize: 16, color: t.text3, marginRight: 4 }}>¥</Text>
                <TextInput
                  value={transferAmount}
                  onChangeText={setTransferAmount}
                  placeholder="互转金额"
                  placeholderTextColor={t.text3}
                  keyboardType="decimal-pad"
                  style={{
                    flex: 1,
                    minWidth: 0,
                    fontSize: 16,
                    fontWeight: '600',
                    color: t.text,
                    padding: 0,
                    fontVariant: ['tabular-nums'],
                  }}
                />
              </View>
            </GlassCard>

            <Pressable
              onPress={() => {
                const amt = Number(transferAmount.replace(',', '.')) || 0;
                if (!toId) return onMessage('先选一个转入账户');
                if (!(amt > 0)) return onMessage('金额要大于 0');
                transfer(account.id, toId, amt);
                setTransferAmount('');
                setShowTransfer(false);
                onMessage(`已转出 ${moneySymbol(amt)}`);
              }}
              style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
            >
              <View
                style={{
                  paddingHorizontal: 16,
                  paddingVertical: 12,
                  borderRadius: 14,
                  backgroundColor: accent,
                }}
              >
                <Text style={{ fontSize: 13.5, fontWeight: '700', color: '#fff' }}>
                  确认转出
                </Text>
              </View>
            </Pressable>
          </View>
        </View>
      ) : null}

      {!showTransfer ? (
        <>
        {/* 流水：所有月份始终完整列出，单月可按需展开全部 */}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'baseline',
            justifyContent: 'space-between',
            marginTop: 20,
            marginBottom: 10,
          }}
        >
          <Text style={{ fontSize: 12.5, color: t.text2 }}>账户流水</Text>
          {allAccountRecords.length > 0 ? (
            <Text style={{ fontSize: 11, color: t.text3, fontVariant: ['tabular-nums'] }}>
              共 {allAccountRecords.length} 笔
            </Text>
          ) : null}
        </View>

        {allAccountRecords.length === 0 ? (
          <GlassCard radius={18} padding={20}>
            <View style={{ alignItems: 'center' }}>
              <View
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 19,
                  backgroundColor: t.fill,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Ionicons name="receipt-outline" size={18} color={t.text3} />
              </View>
              <Text style={{ fontSize: 13, fontWeight: '500', color: t.text2, marginTop: 9 }}>
                这个账户还没有流水
              </Text>
              <Text style={{ fontSize: 11, color: t.text3, marginTop: 3 }}>
                点上方「记一笔」或「互转」开始记录
              </Text>
            </View>
          </GlassCard>
        ) : (
          allMonthGroups.map((mg) => {
            const open = isMonthOpen(mg.key);
            const net = mg.net;
            const limit = monthLimits[mg.key] ?? 60;
            const visibleItems = mg.items.slice(0, limit);
            const remainCount = mg.items.length - visibleItems.length;

            return (
              <GlassCard key={mg.key} radius={20} style={{ marginBottom: 12 }}>
                <Pressable
                  onPress={() => {
                    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                    setOpenMonth((p) => ({ ...p, [mg.key]: !open }));
                  }}
                >
                  {({ pressed }) => (
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        paddingVertical: 13,
                        paddingHorizontal: 16,
                        gap: 8,
                        opacity: pressed ? 0.6 : 1,
                      }}
                    >
                      <Text style={{ fontSize: 15, fontWeight: '700', color: t.text }}>
                        {mg.label}
                      </Text>
                      <Text style={{ fontSize: 11.5, color: t.text3 }}>{mg.items.length} 笔</Text>
                      <View style={{ flex: 1 }} />
                      <Text
                        style={{
                          fontSize: 12.5,
                          color: net >= 0 ? incomeColor : t.text2,
                          fontVariant: ['tabular-nums'],
                          fontWeight: '600',
                        }}
                      >
                        {(net >= 0 ? '+' : '−') + money(Math.abs(net))}
                      </Text>
                      <AnimatedRotateChevron open={open} size={14} color={t.text3} />
                    </View>
                  )}
                </Pressable>

                {open ? (
                  <>
                    {visibleItems.map((r, i) => {
                      const d = new Date(r.date);
                      const prev = i > 0 ? new Date(visibleItems[i - 1].date) : undefined;
                      const showDay = !prev || prev.getDate() !== d.getDate();

                      const isIn = r.toAccountId === account.id;
                      const positive = r.direction === 'income' || isIn;
                      const cat = r.categoryId ? catById.get(r.categoryId) : undefined;
                      const parentCat = cat?.parentId ? catById.get(cat.parentId) : undefined;
                      const catPath = cat
                        ? parentCat
                          ? `${parentCat.name} · ${cat.name}`
                          : cat.name
                        : '待分类';
                      const otherAccId = isIn ? r.accountId : r.toAccountId;
                      const otherAccName = otherAccId ? accById.get(otherAccId)?.name : undefined;
                      const subtitleBase =
                        r.direction === 'transfer'
                          ? isIn
                            ? `转入${otherAccName ? ` · 来自 ${otherAccName}` : ''}`
                            : `转出${otherAccName ? ` · 至 ${otherAccName}` : ''}`
                          : catPath;
                      const cleanNote = (r.note ?? '').trim();
                      const noteSuffix =
                        cleanNote && cleanNote !== r.merchant ? ` · ${cleanNote}` : '';
                      const rowIcon =
                        r.direction === 'transfer'
                          ? 'swap-horizontal'
                          : (cat?.icon ?? 'ellipsis-horizontal');
                      const rowColor =
                        r.direction === 'transfer'
                          ? '#4D96FF'
                          : (cat?.color ?? parentCat?.color ?? '#8E8E93');

                      return (
                        <View key={r.id}>
                          {showDay ? (
                            <View
                              style={{
                                paddingHorizontal: 16,
                                paddingTop: i === 0 ? 0 : 12,
                                paddingBottom: 4,
                              }}
                            >
                              <Text
                                style={{ fontSize: 11.5, color: t.text3, fontWeight: '600' }}
                              >
                                {d.getMonth() + 1}月{d.getDate()}日
                              </Text>
                            </View>
                          ) : null}

                          <SwipeRow onDelete={() => removeTxn(r.id)}>
                            <Pressable onPress={() => onEditTxn(r)}>
                              {({ pressed }) => (
                                <View
                                  style={{
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    paddingVertical: 10,
                                    paddingHorizontal: 14,
                                    gap: 10,
                                    opacity: pressed ? 0.5 : 1,
                                  }}
                                >
                                  <IconBadge name={rowIcon} color={rowColor} size={30} />
                                  <View style={{ flex: 1, minWidth: 0 }}>
                                    <Text
                                      numberOfLines={1}
                                      style={{ fontSize: 14, fontWeight: '500', color: t.text }}
                                    >
                                      {r.merchant}
                                    </Text>
                                    <Text
                                      numberOfLines={1}
                                      style={{ fontSize: 11, color: t.text3, marginTop: 2 }}
                                    >
                                      {shortTime(r.date)} · {subtitleBase}
                                      {noteSuffix}
                                    </Text>
                                  </View>
                                  <Text
                                    style={{
                                      fontSize: 14.5,
                                      fontWeight: '600',
                                      color: positive
                                        ? incomeColor
                                        : r.direction === 'transfer'
                                          ? t.text2
                                          : t.text,
                                      fontVariant: ['tabular-nums'],
                                    }}
                                  >
                                    {(positive ? '+' : '−') + money(r.amount)}
                                  </Text>
                                  <Ionicons name="chevron-forward" size={12} color={t.text3} />
                                </View>
                              )}
                            </Pressable>
                          </SwipeRow>
                        </View>
                      );
                    })}
                    {remainCount > 0 ? (
                      <Pressable
                        onPress={() =>
                          setMonthLimits((prev) => ({
                            ...prev,
                            [mg.key]: (prev[mg.key] ?? 60) + 100,
                          }))
                        }
                        style={{
                          alignItems: 'center',
                          paddingVertical: 11,
                          borderTopWidth: StyleSheet.hairlineWidth,
                          borderTopColor: t.hair,
                        }}
                      >
                        {({ pressed }) => (
                          <Text
                            style={{
                              fontSize: 12.5,
                              fontWeight: '600',
                              color: accent,
                              opacity: pressed ? 0.6 : 1,
                            }}
                          >
                            展开本月剩余 {remainCount} 笔
                          </Text>
                        )}
                      </Pressable>
                    ) : null}
                  </>
                ) : null}
              </GlassCard>
            );
          })
        )}

        {/* 删除 */}
        <Pressable
          onPress={() => {
            if (!confirmDelete) {
              setConfirmDelete(true);
              onMessage('再点一次确认删除');
              return;
            }
            removeAccount(account.id);
            onClose();
          }}
          style={{ marginTop: 22, alignItems: 'center', paddingVertical: 10 }}
        >
          <Text style={{ fontSize: 13.5, color: expenseColor, fontWeight: '600' }}>
            {confirmDelete ? '确认删除账户' : '删除这个账户'}
          </Text>
        </Pressable>
        </>
      ) : null}
    </ScrollView>
    </View>
  );
}

function ActionButton({
  icon,
  label,
  onPress,
  active,
}: {
  icon: string;
  label: string;
  onPress: () => void;
  active?: boolean;
}) {
  const t = useTheme();
  return (
    <SpringPressable style={{ flex: 1 }} onPress={onPress} scaleTo={0.96}>
      <View
        style={{
          borderRadius: 14,
          paddingVertical: 10,
          alignItems: 'center',
          backgroundColor: active ? accent : t.fill,
        }}
      >
        <Ionicons name={icon as any} size={16} color={active ? '#fff' : t.text2} />
        <Text
          style={{
            fontSize: 11,
            marginTop: 4,
            color: active ? '#fff' : t.text2,
            fontWeight: '600',
          }}
        >
          {label}
        </Text>
      </View>
    </SpringPressable>
  );
}
