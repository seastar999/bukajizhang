import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useStore } from '../store';
import {
  accent,
  expense as expenseColor,
  income as incomeColor,
  money,
  moneySymbol,
  monthKey,
  useTheme,
} from '../theme';
import { GlassCard, GlassSurface, IconBadge, usingNativeGlass } from '../components/Glass';
import { RollingMoney, SpringPressable } from '../components/Motion';
import Svg, { Circle, Path } from 'react-native-svg';
import { SwipeBackPage } from '../components/SwipeBackPage';
import { isTxnCountedInStats } from '../domain/ledger';
import { Category, Txn } from '../types';

type Period = 'week' | 'month' | 'year';
type Metric = 'expense' | 'income';
type Level = 'major' | 'minor';

const DAY = 86400000;
const EMPTY_TXNS: Txn[] = [];
const EMPTY_NUMBERS: number[] = [];
const EMPTY_LABELS: string[] = [];
const EMPTY_TOTALS = { expense: 0, income: 0 };

const startOfDay = (t: number) => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

function periodRange(type: Period, anchor: number) {
  const d = new Date(anchor);
  if (type === 'week') {
    const dow = (d.getDay() + 6) % 7; // 周一 = 0
    const start = startOfDay(d.getTime() - dow * DAY);
    return { start, end: start + 7 * DAY - 1, days: 7 };
  }
  if (type === 'month') {
    const start = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
    const end = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime() - 1;
    return { start, end, days: new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() };
  }
  const start = new Date(d.getFullYear(), 0, 1).getTime();
  const end = new Date(d.getFullYear() + 1, 0, 1).getTime() - 1;
  return { start, end, days: 365 };
}

function shiftAnchor(type: Period, anchor: number, dir: 1 | -1) {
  const d = new Date(anchor);
  if (type === 'week') return anchor + dir * 7 * DAY;
  if (type === 'month') return new Date(d.getFullYear(), d.getMonth() + dir, 1).getTime();
  return new Date(d.getFullYear() + dir, 0, 1).getTime();
}

function periodLabel(type: Period, anchor: number) {
  const d = new Date(anchor);
  if (type === 'year') return `${d.getFullYear()}年`;
  if (type === 'month') return `${d.getFullYear()}年${d.getMonth() + 1}月`;
  const { start, end } = periodRange('week', anchor);
  const s = new Date(start);
  const e = new Date(end);
  return `${s.getMonth() + 1}月${s.getDate()}日 - ${e.getMonth() + 1}月${e.getDate()}日`;
}

/** 预算/进度平滑矢量圆环（全原生驱动，彻底消除 rAF 逐帧重绘圆点卡顿） */
const Ring = React.memo(function Ring({
  segments,
  size = 156,
  thickness = 14,
  children,
  animateKey,
  trackColor = 'rgba(128,128,128,0.16)',
  totalValue,
}: {
  segments: Array<{ value: number; color: string }>;
  size?: number;
  thickness?: number;
  children?: React.ReactNode;
  animateKey?: string | number;
  trackColor?: string;
  /** 总量基数：预算环传 1，避免单个分段被归一化成满环 */
  totalValue?: number;
}) {
  const fade = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(0.93)).current;

  useEffect(() => {
    fade.setValue(0);
    scale.setValue(0.93);
    const anim = Animated.parallel([
      Animated.timing(fade, {
        toValue: 1,
        duration: 280,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.spring(scale, {
        toValue: 1,
        damping: 20,
        stiffness: 260,
        mass: 0.85,
        useNativeDriver: true,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [animateKey, fade, scale]);

  const c = size / 2;
  const radius = (size - thickness) / 2;

  const arcData = useMemo(() => {
    const fullTotal =
      totalValue ?? segments.reduce((sum, x) => sum + Math.max(0, x.value), 0);
    if (fullTotal <= 0) return [];
    const out: Array<{ key: number; d?: string; fullCircle?: boolean; color: string }> = [];
    let accAngle = -Math.PI / 2;
    const maxAngle = Math.PI * 2 - 0.001;
    segments.forEach((seg, idx) => {
      const val = Math.max(0, seg.value);
      if (val <= 0) return;
      const ratio = Math.min(1, val / fullTotal);
      const sweep = ratio * Math.PI * 2;
      if (sweep >= maxAngle) {
        out.push({ key: idx, fullCircle: true, color: seg.color });
        accAngle += sweep;
        return;
      }
      const a0 = accAngle;
      const a1 = accAngle + sweep;
      accAngle = a1;
      const x0 = c + Math.cos(a0) * radius;
      const y0 = c + Math.sin(a0) * radius;
      const x1 = c + Math.cos(a1) * radius;
      const y1 = c + Math.sin(a1) * radius;
      const large = sweep > Math.PI ? 1 : 0;
      out.push({
        key: idx,
        d: `M ${x0} ${y0} A ${radius} ${radius} 0 ${large} 1 ${x1} ${y1}`,
        color: seg.color,
      });
    });
    return out;
  }, [segments, totalValue, c, radius]);

  const animStyle = useMemo(
    () => ({ position: 'absolute' as const, left: 0, top: 0, opacity: fade, transform: [{ scale }] }),
    [fade, scale]
  );

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size}>
        <Circle
          cx={c}
          cy={c}
          r={radius}
          stroke={trackColor}
          strokeWidth={thickness}
          fill="none"
        />
      </Svg>
      <Animated.View style={animStyle}>
        <Svg width={size} height={size}>
          {arcData.map((arc) =>
            arc.fullCircle ? (
              <Circle
                key={arc.key}
                cx={c}
                cy={c}
                r={radius}
                stroke={arc.color}
                strokeWidth={thickness}
                fill="none"
              />
            ) : arc.d ? (
              <Path
                key={arc.key}
                d={arc.d}
                stroke={arc.color}
                strokeWidth={thickness}
                strokeLinecap="round"
                fill="none"
              />
            ) : null
          )}
        </Svg>
      </Animated.View>
      <View
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 0,
          bottom: 0,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {children}
      </View>
    </View>
  );
});

/** 构成用的平滑环形图：按最小可读弧长公平分配空间，保证 1% 小类永不重叠 */
const SmoothRing = React.memo(function SmoothRing({
  segments,
  size = 140,
  thickness = 12,
  children,
  animateKey,
  trackColor = 'rgba(128,128,128,0.14)',
}: {
  segments: Array<{ value: number; color: string }>;
  size?: number;
  thickness?: number;
  children?: React.ReactNode;
  animateKey?: string | number;
  trackColor?: string;
}) {
  const fade = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(0.93)).current;

  useEffect(() => {
    fade.setValue(0);
    scale.setValue(0.93);
    const anim = Animated.parallel([
      Animated.timing(fade, {
        toValue: 1,
        duration: 280,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.spring(scale, {
        toValue: 1,
        damping: 20,
        stiffness: 260,
        mass: 0.85,
        useNativeDriver: true,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [animateKey, fade, scale]);

  const c = size / 2;
  const radius = (size - thickness) / 2;

  const { singleColor, arcPaths } = useMemo(() => {
    const C = 2 * Math.PI * radius;
    const total = segments.reduce((sum, x) => sum + Math.max(0, x.value), 0);
    const active = segments.filter((x) => x.value > 0);
    if (total <= 0 || active.length === 0) {
      return { singleColor: null as string | null, arcPaths: [] as Array<{ d: string; color: string }> };
    }
    if (active.length === 1) {
      return { singleColor: active[0].color, arcPaths: [] };
    }

    const maxPerSeg = C / active.length;
    const desiredGap = thickness + 4;
    const gap = Math.min(desiredGap, Math.max(2, maxPerSeg * 0.55));
    const minSpan = Math.min(maxPerSeg, gap + 1.5);

    const raw = active.map((s) => (s.value / total) * C);
    let deficit = 0;
    let surplus = 0;
    for (const r of raw) {
      if (r < minSpan) deficit += minSpan - r;
      else surplus += r - minSpan;
    }
    const adjusted =
      deficit > 0 && surplus > 0
        ? (() => {
            const sc = Math.min(1, deficit / surplus);
            return raw.map((r) => (r < minSpan ? minSpan : r - (r - minSpan) * sc));
          })()
        : raw;
    const sum = adjusted.reduce((a, b) => a + b, 0);
    const spans = sum > C + 0.01 ? adjusted.map((s) => (s * C) / sum) : adjusted;

    let cursor = 0;
    const pts = (ang: number) => `${c + Math.cos(ang) * radius} ${c + Math.sin(ang) * radius}`;
    const paths = active.map((seg, i) => {
      const span = spans[i] ?? 0;
      const startX = cursor + gap / 2;
      cursor += span;
      const drawn = Math.max(0.8, span - gap);
      const a0 = -Math.PI / 2 + (startX / C) * Math.PI * 2;
      const a1 = a0 + (drawn / C) * Math.PI * 2;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      return { d: `M ${pts(a0)} A ${radius} ${radius} 0 ${large} 1 ${pts(a1)}`, color: seg.color };
    });
    return { singleColor: null, arcPaths: paths };
  }, [segments, radius, thickness, c]);

  const animStyle = useMemo(
    () => ({ position: 'absolute' as const, left: 0, top: 0, opacity: fade, transform: [{ scale }] }),
    [fade, scale]
  );

  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size}>
        <Circle
          cx={c}
          cy={c}
          r={radius}
          stroke={trackColor}
          strokeWidth={thickness}
          fill="none"
        />
      </Svg>
      <Animated.View style={animStyle}>
        <Svg width={size} height={size}>
          {singleColor ? (
            <Circle
              cx={c}
              cy={c}
              r={radius}
              stroke={singleColor}
              strokeWidth={thickness}
              fill="none"
            />
          ) : (
            arcPaths.map((arc, i) => (
              <Path
                key={i}
                d={arc.d}
                stroke={arc.color}
                strokeWidth={thickness}
                strokeLinecap="round"
                fill="none"
              />
            ))
          )}
        </Svg>
      </Animated.View>

      <View
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 0,
          bottom: 0,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {children}
      </View>
    </View>
  );
});

function Bars({
  values,
  labels,
  color,
  selectedIndex,
  animateKey,
  onSelect,
}: {
  values: number[];
  labels: string[];
  color: string;
  selectedIndex?: number | null;
  animateKey?: string | number;
  onSelect?: (index: number) => void;
}) {
  const t = useTheme();
  const max = Math.max(1, ...values);
  const H = 96;
  const grow = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    grow.setValue(0);
    Animated.timing(grow, {
      toValue: 1,
      duration: 360,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [animateKey, grow]);

  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: H, gap: 2 }}>
        {values.map((v, i) => {
          const h = Math.max(v > 0 ? 4 : 1.5, (v / max) * H);
          const on = selectedIndex === i;
          return (
            <Pressable
              key={i}
              onPress={() => onSelect?.(i)}
              style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: H }}
            >
              <Animated.View
                style={{
                  width: '72%',
                  height: h,
                  borderRadius: 3.5,
                  backgroundColor: v > 0 ? color : t.fill,
                  opacity: selectedIndex != null && !on ? 0.42 : 1,
                  transform: [
                    {
                      translateY: grow.interpolate({
                        inputRange: [0, 1],
                        outputRange: [h / 2, 0],
                      }),
                    },
                    { scaleY: grow },
                  ],
                }}
              />
            </Pressable>
          );
        })}
      </View>
      {labels.length > 14 ? (
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            marginTop: 7,
            paddingHorizontal: 2,
          }}
        >
          {labels
            .filter((l) => l !== '')
            .map((l, i) => (
              <Text key={i} style={{ fontSize: 9, color: t.text3 }}>
                {l}
              </Text>
            ))}
        </View>
      ) : (
        <View style={{ flexDirection: 'row', gap: 2, marginTop: 7 }}>
          {labels.map((l, i) => (
            <Text
              key={i}
              numberOfLines={1}
              style={{
                flex: 1,
                textAlign: 'center',
                fontSize: 9,
                color: selectedIndex === i ? t.text : t.text3,
                fontWeight: selectedIndex === i ? '600' : '400',
              }}
            >
              {l}
            </Text>
          ))}
        </View>
      )}
    </View>
  );
}

export const StatsScreen = React.memo(function StatsScreen({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  return (
    <SwipeBackPage visible={visible} onClose={onClose}>
      {(close) => (visible ? <StatsScreenContent close={close} /> : null)}
    </SwipeBackPage>
  );
});

function StatsScreenContent({ close }: { close: () => void }) {
  const visible = true;
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width: pageW } = useWindowDimensions();
  const { state } = useStore();

  const [period, setPeriod] = useState<Period>('month');
  const [metric, setMetric] = useState<Metric>('expense');
  const [compKind, setCompKind] = useState<Metric>('expense');
  const [compLevel, setCompLevel] = useState<Level>('major');
  const [barKind, setBarKind] = useState<Metric>('expense');
  const [rankKind, setRankKind] = useState<Metric>('expense');
  const [barPick, setBarPick] = useState<number | null>(null);
  const [anchor, setAnchor] = useState<number>(() => Date.now());

  // ---------- 数据 ----------
  const catMap = useMemo(() => new Map(state.categories.map((c) => [c.id, c])), [state.categories]);

  const range = useMemo(() => periodRange(period, anchor), [period, anchor]);

  // 页面关闭时不做重活：统计页一直挂载在首页，不能让隐藏页面
  // 跟着每次记账重新筛选/分组全量账目。
  const active = visible;
  const inRange = useMemo(
    () =>
      active
        ? state.txns.filter(
            (x) => isTxnCountedInStats(x) && x.date >= range.start && x.date <= range.end
          )
        : EMPTY_TXNS,
    [state.txns, range, active]
  );

  const metricTxns = useMemo(
    () => inRange.filter((x) => x.direction === metric),
    [inRange, metric]
  );

  const total = useMemo(
    () => metricTxns.reduce((s, x) => s + x.amount, 0),
    [metricTxns]
  );
  const dailyAvg = total / range.days;

  // 与上一周期对比
  const prevRange = useMemo(
    () => periodRange(period, shiftAnchor(period, anchor, -1)),
    [period, anchor]
  );
  const prevTotals = useMemo(() => {
    if (!active) return EMPTY_TOTALS;
    let expense = 0;
    let income = 0;
    for (const x of state.txns) {
      if (!isTxnCountedInStats(x)) continue;
      if (x.date >= prevRange.start && x.date <= prevRange.end) {
        if (x.direction === 'expense') expense += x.amount;
        else if (x.direction === 'income') income += x.amount;
      }
    }
    return { expense, income };
  }, [state.txns, prevRange, active]);

  const { expenseTotal, incomeTotal } = useMemo(() => {
    let expense = 0;
    let income = 0;
    for (const x of inRange) {
      if (x.direction === 'expense') expense += x.amount;
      else if (x.direction === 'income') income += x.amount;
    }
    return { expenseTotal: expense, incomeTotal: income };
  }, [inRange]);
  const expenseDelta = expenseTotal - prevTotals.expense;
  const incomeDelta = incomeTotal - prevTotals.income;

  // 预算（按当前日期所在月份）
  const budgetAnchorMonth = monthKey(anchor);
  const rawBudget = state.budgets[budgetAnchorMonth];
  const budget = Number.isFinite(rawBudget) ? Math.max(0, rawBudget) : 0;
  const monthExpense = useMemo(
    () =>
      active
        ? state.txns
            .filter(
              (x) =>
                isTxnCountedInStats(x) &&
                x.direction === 'expense' &&
                monthKey(x.date) === budgetAnchorMonth
            )
            .reduce((sum, x) => sum + x.amount, 0)
        : 0,
    [state.txns, budgetAnchorMonth, active]
  );
  const budgetPct = budget > 0 ? Math.min(1, monthExpense / budget) : 0;

  // 构成
  const compTxns = useMemo(
    () => inRange.filter((x) => x.direction === compKind),
    [inRange, compKind]
  );

  const leafCats = useMemo(
    () =>
      active && compLevel === 'minor'
        ? state.categories.filter((c) => !!c.parentId && c.enabled)
        : [],
    [state.categories, active, compLevel]
  );

  const leafRules = useMemo(() => {
    if (!active || compLevel !== 'minor') return [];
    const leafIds = new Set(leafCats.map((c) => c.id));
    return state.rules.filter(
      (r) => r.enabled && r.kind === 'category' && !!r.targetId && leafIds.has(r.targetId)
    );
  }, [state.rules, leafCats, active, compLevel]);

  // 预编译降序关键词索引表（按词长降序，命中即止，小类视图提速显著）
  const leafMatchers = useMemo(() => {
    if (!active || compLevel !== 'minor') return [] as Array<{ kw: string; cat: Category }>;
    const list: Array<{ kw: string; cat: Category }> = [];
    for (const r of leafRules) {
      if (r.keyword.length < 2) continue;
      const c = r.targetId ? catMap.get(r.targetId) : undefined;
      if (c) list.push({ kw: r.keyword, cat: c });
    }
    for (const c of leafCats) {
      if (c.name.length >= 2) list.push({ kw: c.name, cat: c });
      for (const kw of c.keywords ?? []) {
        if (kw.length >= 2) list.push({ kw, cat: c });
      }
    }
    list.sort((a, b) => b.kw.length - a.kw.length);
    return list;
  }, [active, compLevel, leafCats, leafRules, catMap]);

  // 商户名 → 叶子分类（只在小类视图兜底用）
  const inferLeaf = (text: string): Category | undefined => {
    for (const m of leafMatchers) {
      if (text.includes(m.kw)) return m.cat;
    }
    return undefined;
  };

  const composition = useMemo(() => {
    if (!active) return [];
    const inferCache = new Map<string, Category | undefined>();
    const inferLeafCached = (text: string) => {
      if (inferCache.has(text)) return inferCache.get(text);
      const found = inferLeaf(text);
      inferCache.set(text, found);
      return found;
    };
    const map = new Map<string, { name: string; color: string; value: number; icon: string }>();
    compTxns.forEach((x) => {
      const cat = x.categoryId ? catMap.get(x.categoryId) : undefined;

      let key = '未分类';
      let name = '未分类';
      let color = '#8E8E93';
      let icon = 'help-circle';

      if (compLevel === 'minor') {
        // 小类视角：优先用小类；只记了大类的，用商户关键词推断小类
        const leaf = cat && cat.parentId ? cat : inferLeafCached(x.merchant);
        if (leaf && leaf.parentId) {
          key = leaf.id;
          name = leaf.name;
          color = leaf.color;
          icon = leaf.icon ?? 'help-circle';
        } else if (cat) {
          key = '__unsplit__';
          name = '未细分';
          color = '#C7C7CC';
          icon = 'ellipsis-horizontal';
        }
      } else if (cat) {
        if (cat.parentId) {
          const parent = catMap.get(cat.parentId);
          if (parent) {
            key = parent.id;
            name = parent.name;
            color = parent.color;
            icon = parent.icon;
          } else {
            key = cat.id;
            name = cat.name;
            color = cat.color;
            icon = cat.icon ?? 'help-circle';
          }
        } else {
          key = cat.id;
          name = cat.name;
          color = cat.color;
          icon = cat.icon ?? 'help-circle';
        }
      }

      const cur = map.get(key) ?? { name, color, value: 0, icon };
      cur.value += x.amount;
      map.set(key, cur);
    });

    const list = Array.from(map.values()).sort((a, b) => b.value - a.value);
    if (list.length > 5) {
      const rest = list.slice(5).reduce((s2, x) => s2 + x.value, 0);
      return [
        ...list.slice(0, 5),
        { name: '其他', color: '#C7C7CC', value: rest, icon: 'ellipsis-horizontal' },
      ];
    }
    return list;
  }, [compTxns, catMap, compLevel, leafCats, leafRules, active]);

  const compTotal = useMemo(
    () => composition.reduce((s, x) => s + x.value, 0),
    [composition]
  );

  // 柱状图
  const barTxns = useMemo(
    () => inRange.filter((x) => x.direction === barKind),
    [inRange, barKind]
  );

  const bars = useMemo(() => {
    if (!active) return { values: EMPTY_NUMBERS, labels: EMPTY_LABELS };
    if (period === 'year') {
      const values = Array.from({ length: 12 }, () => 0);
      barTxns.forEach((x) => {
        const d = new Date(x.date);
        if (!Number.isFinite(d.getTime())) return;
        values[d.getMonth()] += x.amount;
      });
      return { values, labels: Array.from({ length: 12 }, (_, i) => `${i + 1}`) };
    }
    if (period === 'week') {
      const values = Array.from({ length: 7 }, () => 0);
      barTxns.forEach((x) => {
        const d = new Date(x.date);
        if (!Number.isFinite(d.getTime())) return;
        const idx = (d.getDay() + 6) % 7;
        values[idx] += x.amount;
      });
      return { values, labels: ['一', '二', '三', '四', '五', '六', '日'] };
    }
    const days = range.days;
    const values = Array.from({ length: days }, () => 0);
    barTxns.forEach((x) => {
      const d = new Date(x.date);
      if (!Number.isFinite(d.getTime())) return;
      const idx = d.getDate() - 1;
      if (idx >= 0 && idx < days) values[idx] += x.amount;
    });
    // 天数多时只显示部分标签
    const labels = Array.from({ length: days }, (_, i) => {
      const n = i + 1;
      if (days <= 12) return `${n}`;
      return n === 1 || n === days || n % 5 === 0 ? `${n}` : '';
    });
    return { values, labels };
  }, [period, barTxns, range.days, active]);

  // 排行榜
  const rankTxns = useMemo(
    () => inRange.filter((x) => x.direction === rankKind),
    [inRange, rankKind]
  );

  const ranking = useMemo(() => {
    if (!active) return [];
    const list = [...rankTxns].sort((a, b) => b.amount - a.amount).slice(0, 5);
    return list.map((x) => {
      const cat = x.categoryId ? catMap.get(x.categoryId) : undefined;
      return {
        txn: x,
        catName: cat?.name ?? '未分类',
        icon: cat?.icon ?? 'help-circle',
        color: cat?.color ?? '#8E8E93',
      };
    });
  }, [rankTxns, catMap, active]);

  const barPickLabel =
    barPick == null
      ? ''
      : period === 'week'
        ? `周${bars.labels[barPick] ?? ''}`
        : period === 'year'
          ? `${barPick + 1}月`
          : `${barPick + 1}日`;
  const barPickValue = barPick == null ? 0 : bars.values[barPick] ?? 0;

  // 切换周期 / 口径 / 日期时，默认选中金额最大的一根
  useEffect(() => {
    if (!visible) return;
    const vals = bars.values;
    let idx = 0;
    for (let i = 1; i < vals.length; i++) {
      if (vals[i] > vals[idx]) idx = i;
    }
    setBarPick(idx);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bars, visible]);

  const budgetRingSegments = useMemo(
    () => [{ value: budgetPct, color: budgetPct > 0.9 ? expenseColor : accent }],
    [budgetPct]
  );
  const compRingSegments = useMemo(
    () =>
      composition.length > 0
        ? composition.map((x) => ({ value: x.value, color: x.color }))
        : [{ value: 1, color: 'rgba(128,128,128,0.15)' }],
    [composition]
  );

  const maxRank = Math.max(1, ranking[0]?.txn.amount ?? 1);
  const periodUnit = period === 'week' ? '周' : period === 'month' ? '月' : '年';
  const periodIdx = period === 'week' ? 0 : period === 'month' ? 1 : 2;
  const periodPillAnim = useRef(new Animated.Value(periodIdx)).current;

  useEffect(() => {
    Animated.spring(periodPillAnim, {
      toValue: periodIdx,
      damping: 22,
      stiffness: 290,
      mass: 0.8,
      useNativeDriver: true,
    }).start();
  }, [periodIdx, periodPillAnim]);

  return (
    <>
          <ScrollView
            contentContainerStyle={{
              padding: 20,
              paddingTop: insets.top + 12,
              paddingBottom: insets.bottom + 40,
            }}
            showsVerticalScrollIndicator={false}
          >
            {/* 顶部：返回 + 软件名 + 占位 */}
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <View style={{ width: 56 }}>
                <Pressable onPress={close} hitSlop={10} style={{ alignSelf: 'flex-start' }}>
                  {({ pressed }) => (
                    <GlassSurface
                      radius={18}
                      interactive
                      variant="regular"
                      tint={usingNativeGlass() ? undefined : t.fill}
                      style={{
                        width: 36,
                        height: 36,
                        alignItems: 'center',
                        justifyContent: 'center',
                        opacity: pressed ? 0.7 : 1,
                      }}
                    >
                      <Ionicons name="chevron-back" size={20} color={t.text} />
                    </GlassSurface>
                  )}
                </Pressable>
              </View>
              <Text style={{ flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '700', color: t.text }}>
                咘咔记账
              </Text>
              <View style={{ width: 56 }} />
            </View>

            {/* 周 / 月 / 年（平滑滑动高亮药丸） */}
            <View style={{ marginTop: 10, alignSelf: 'center' }}>
              <GlassCard radius={99} padding={4}>
                <View style={{ flexDirection: 'row', width: 204, position: 'relative' }}>
                  <Animated.View
                    pointerEvents="none"
                    style={{
                      position: 'absolute',
                      top: 0,
                      bottom: 0,
                      left: 0,
                      width: 68,
                      borderRadius: 99,
                      backgroundColor: t.accent,
                      transform: [
                        {
                          translateX: periodPillAnim.interpolate({
                            inputRange: [0, 1, 2],
                            outputRange: [0, 68, 136],
                          }),
                        },
                      ],
                    }}
                  />
                  {(['week', 'month', 'year'] as Period[]).map((p) => {
                    const on = period === p;
                    return (
                      <Pressable
                        key={p}
                        onPress={() => setPeriod(p)}
                        style={{
                          width: 68,
                          paddingVertical: 9,
                          borderRadius: 99,
                          alignItems: 'center',
                        }}
                      >
                        <Text style={{ fontSize: 14.5, fontWeight: on ? '600' : '400', color: on ? '#fff' : t.text2 }}>
                          {p === 'week' ? '周' : p === 'month' ? '月' : '年'}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </GlassCard>
            </View>

            {/* 日期切换 */}
            <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4 }}>
              <SpringPressable
                onPress={() => setAnchor((a) => shiftAnchor(period, a, -1))}
                hitSlop={10}
                scaleTo={0.88}
                style={{ width: 36, height: 32, alignItems: 'center', justifyContent: 'center' }}
              >
                <Ionicons name="chevron-back" size={17} color={t.text2} />
              </SpringPressable>
              <Text
                style={{
                  flex: 1,
                  textAlign: 'center',
                  fontSize: 15.5,
                  fontWeight: '600',
                  color: t.text,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {periodLabel(period, anchor)}
              </Text>
              <SpringPressable
                onPress={() => setAnchor((a) => shiftAnchor(period, a, 1))}
                hitSlop={10}
                scaleTo={0.88}
                style={{ width: 36, height: 32, alignItems: 'center', justifyContent: 'center' }}
              >
                <Ionicons name="chevron-forward" size={17} color={t.text2} />
              </SpringPressable>
            </View>

            {/* 支出 / 收入（平滑滚动汇总） */}
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
              {(['expense', 'income'] as Metric[]).map((m) => {
                const c = m === 'income' ? incomeColor : expenseColor;
                const amount = m === 'expense' ? expenseTotal : incomeTotal;
                const d = m === 'expense' ? expenseDelta : incomeDelta;
                return (
                  <GlassCard key={m} radius={18} padding={12} style={{ flex: 1 }}>
                    <View style={{ alignItems: 'center' }}>
                      <Text style={{ fontSize: 11, color: t.text3 }}>
                        {m === 'expense' ? '支出' : '收入'}
                      </Text>
                      <RollingMoney
                        value={amount}
                        format={moneySymbol}
                        style={{
                          fontSize: 17,
                          fontWeight: '700',
                          color: c,
                          marginTop: 3,
                          fontVariant: ['tabular-nums'],
                        }}
                      />
                      <Text style={{ fontSize: 10, color: t.text3, marginTop: 4 }}>
                        较上一{periodUnit}
                        {d === 0 ? '持平' : d > 0 ? '多 ' : '少 '}
                        {d === 0 ? '' : moneySymbol(Math.abs(d))}
                      </Text>
                    </View>
                  </GlassCard>
                );
              })}
            </View>

            {/* 日均 + 预算环形 */}
            <GlassCard radius={22} padding={16} style={{ marginTop: 14 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <SpringPressable
                  style={{ flex: 1 }}
                  hitSlop={6}
                  scaleTo={0.97}
                  onPress={() => setMetric((m) => (m === 'expense' ? 'income' : 'expense'))}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <Text style={{ fontSize: 11, color: t.text3 }}>
                      日均{metric === 'income' ? '收入' : '支出'}
                    </Text>
                    <Ionicons name="swap-horizontal" size={11} color={t.text3} />
                  </View>
                  <RollingMoney
                    value={dailyAvg}
                    format={moneySymbol}
                    style={{
                      fontSize: 24,
                      fontWeight: '700',
                      color: t.text,
                      marginTop: 6,
                      fontVariant: ['tabular-nums'],
                    }}
                  />
                  <Text style={{ fontSize: 11, color: t.text3, marginTop: 6 }}>
                    合计 {moneySymbol(total)} · {range.days} 天
                  </Text>
                </SpringPressable>
                <View style={{ alignItems: 'center', width: 118 }}>
                  <Ring
                    size={92}
                    thickness={9}
                    animateKey={`${visible}-${period}-${anchor}-${monthExpense}-${budget}`}
                    segments={budgetRingSegments}
                    totalValue={1}
                    trackColor="rgba(128,128,128,0.16)"
                  >
                    <Text style={{ fontSize: 16, fontWeight: '700', color: t.text }}>
                      {budget > 0 ? `${Math.round(budgetPct * 100)}%` : '--'}
                    </Text>
                    <Text style={{ fontSize: 8.5, color: t.text3, marginTop: 1 }}>
                      {budget > 0 ? '已用预算' : '未设置'}
                    </Text>
                  </Ring>

                </View>
              </View>
            </GlassCard>

            {/* 构成 */}
            <GlassCard radius={22} padding={16} style={{ marginTop: 14 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ width: 92 }}>
                  <Text style={{ fontSize: 14, fontWeight: '600', color: t.text }}>
                    {compKind === 'income' ? '收入' : '支出'}构成
                  </Text>
                </View>

                {/* 正中：大类 | 小类（普通布局，保证能点） */}
                <View style={{ flex: 1, flexDirection: 'row', justifyContent: 'center', alignItems: 'center' }}>
                  {(['major', 'minor'] as Level[]).map((lv, idx) => {
                    const on = compLevel === lv;
                    return (
                      <React.Fragment key={lv}>
                        {idx > 0 ? (
                          <Text
                            style={{
                              fontSize: 14,
                              color: 'rgba(128,128,128,0.45)',
                              marginHorizontal: 6,
                            }}
                          >
                            |
                          </Text>
                        ) : null}
                        <Pressable onPress={() => setCompLevel(lv)} hitSlop={12}>
                          <Text
                            style={{
                              fontSize: 14,
                              color: on ? t.text : t.text3,
                              fontWeight: on ? '600' : '400',
                            }}
                          >
                            {lv === 'major' ? '大类' : '小类'}
                          </Text>
                        </Pressable>
                      </React.Fragment>
                    );
                  })}
                </View>

                {/* 右侧：支出 / 收入 */}
                <View style={{ width: 100, alignItems: 'flex-end' }}>
                  <View
                    style={{
                      flexDirection: 'row',
                      backgroundColor: t.fill,
                      borderRadius: 99,
                      padding: 2,
                    }}
                  >
                    {(['expense', 'income'] as Metric[]).map((m) => {
                      const on = compKind === m;
                      const c = m === 'income' ? incomeColor : expenseColor;
                      return (
                        <Pressable
                          key={m}
                          onPress={() => setCompKind(m)}
                          style={{
                            paddingHorizontal: 9,
                            paddingVertical: 3,
                            borderRadius: 99,
                            backgroundColor: on ? t.surface : 'transparent',
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 13,
                              fontWeight: on ? '600' : '400',
                              color: on ? c : t.text3,
                            }}
                          >
                            {m === 'expense' ? '支出' : '收入'}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              </View>

              <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 10 }}>
                <SmoothRing
                  size={140}
                  thickness={10}
                  animateKey={`${visible}-${period}-${anchor}-${compKind}-${compLevel}`}
                  segments={compRingSegments}
                >
                  <RollingMoney
                    value={compTotal}
                    format={moneySymbol}
                    style={{ fontSize: 13, fontWeight: '700', color: t.text, fontVariant: ['tabular-nums'] }}
                  />
                </SmoothRing>
                <View style={{ flex: 1, marginLeft: 18, gap: 8 }}>
                  {composition.slice(0, 6).map((x) => (
                    <View key={x.name} style={{ flexDirection: 'row', alignItems: 'center' }}>
                      <IconBadge name={x.icon} color={x.color} size={20} />
                      <Text numberOfLines={1} style={{ flex: 1, marginLeft: 8, fontSize: 11.5, color: t.text2 }}>
                        {x.name}
                      </Text>
                      <Text style={{ fontSize: 11.5, color: t.text3, fontVariant: ['tabular-nums'] }}>
                        {moneySymbol(x.value)} ·{' '}
                        {compTotal > 0 ? `${Math.round((x.value / compTotal) * 100)}%` : '0%'}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            </GlassCard>

            {/* 柱状图 */}
            <GlassCard radius={22} padding={16} style={{ marginTop: 14 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={{ fontSize: 14, fontWeight: '600', color: t.text }}>
                  每{periodUnit}
                  {barKind === 'income' ? '收入' : '支出'}
                </Text>

                <View style={{ flex: 1, alignItems: 'center' }}>
                  {barPick != null ? (
                    <View
                      style={{
                        paddingHorizontal: 8,
                        paddingVertical: 2.5,
                        borderRadius: 99,
                        backgroundColor: (barKind === 'income' ? incomeColor : expenseColor) + '16',
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: '600',
                          color: barKind === 'income' ? incomeColor : expenseColor,
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        {barPickLabel} · {moneySymbol(barPickValue)}
                      </Text>
                    </View>
                  ) : null}
                </View>
                <View
                  style={{
                    flexDirection: 'row',
                    backgroundColor: t.fill,
                    borderRadius: 99,
                    padding: 2,
                  }}
                >
                  {(['expense', 'income'] as Metric[]).map((m) => {
                    const on = barKind === m;
                    const c = m === 'income' ? incomeColor : expenseColor;
                    return (
                      <Pressable
                        key={m}
                        onPress={() => setBarKind(m)}
                        style={{
                          paddingHorizontal: 9,
                          paddingVertical: 3,
                          borderRadius: 99,
                          backgroundColor: on ? t.surface : 'transparent',
                        }}
                      >
                        <Text style={{ fontSize: 13, fontWeight: on ? '600' : '400', color: on ? c : t.text3 }}>
                          {m === 'expense' ? '支出' : '收入'}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
              <View style={{ marginTop: 10, paddingBottom: 4 }}>
                <Bars
                  values={bars.values}
                  labels={bars.labels}
                  color={barKind === 'income' ? incomeColor : expenseColor}
                  selectedIndex={barPick}
                  animateKey={`${visible}-${period}-${anchor}-${barKind}`}
                  onSelect={(i) => setBarPick((prev) => (prev === i ? null : i))}
                />
              </View>
            </GlassCard>

            {/* 排行 */}
            <GlassCard radius={22} padding={16} style={{ marginTop: 14 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={{ fontSize: 14, fontWeight: '600', color: t.text }}>
                  单笔{rankKind === 'income' ? '收入' : '支出'}排行
                </Text>
                <View style={{ flex: 1 }} />
                <View
                  style={{
                    flexDirection: 'row',
                    backgroundColor: t.fill,
                    borderRadius: 99,
                    padding: 2,
                  }}
                >
                  {(['expense', 'income'] as Metric[]).map((m) => {
                    const on = rankKind === m;
                    const c = m === 'income' ? incomeColor : expenseColor;
                    return (
                      <Pressable
                        key={m}
                        onPress={() => setRankKind(m)}
                        style={{
                          paddingHorizontal: 9,
                          paddingVertical: 3,
                          borderRadius: 99,
                          backgroundColor: on ? t.surface : 'transparent',
                        }}
                      >
                        <Text style={{ fontSize: 13, fontWeight: on ? '600' : '400', color: on ? c : t.text3 }}>
                          {m === 'expense' ? '支出' : '收入'}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={{ marginTop: 10, gap: 10 }}>
                {ranking.length === 0 ? (
                  <Text style={{ fontSize: 12, color: t.text3, textAlign: 'center', paddingVertical: 14 }}>
                    这一{periodUnit}还没有{rankKind === 'income' ? '收入' : '支出'}
                  </Text>
                ) : (
                  ranking.map(({ txn, catName, icon, color: catColor }, idx) => (
                    <View key={txn.id} style={{ flexDirection: 'row', alignItems: 'center' }}>
                      <View style={{ width: 18 }}>
                        <Text style={{ fontSize: 11, color: idx === 0 ? expenseColor : t.text3, fontWeight: '600' }}>
                          {idx + 1}
                        </Text>
                      </View>
                      <IconBadge name={icon} color={catColor} size={26} />
                      <View style={{ flex: 1, minWidth: 0, marginLeft: 10 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                          <Text numberOfLines={1} style={{ flex: 1, fontSize: 12.5, color: t.text }}>
                            {txn.merchant}
                          </Text>
                          <Text
                            style={{
                              fontSize: 12.5,
                              fontWeight: '600',
                              color: rankKind === 'income' ? incomeColor : t.text,
                              fontVariant: ['tabular-nums'],
                            }}
                          >
                            {money(txn.amount)}
                          </Text>
                        </View>
                        <AnimatedRankBar
                          ratio={Math.max(0.04, txn.amount / maxRank)}
                          color={rankKind === 'income' ? incomeColor : expenseColor}
                          trackColor={t.fill}
                          delayMs={idx * 45}
                          animateKey={`${visible}-${period}-${anchor}-${rankKind}`}
                        />
                        <Text style={{ fontSize: 9.5, color: t.text3, marginTop: 3 }}>
                          {catName} · {new Date(txn.date).toLocaleDateString('zh-CN')}
                        </Text>
                      </View>
                    </View>
                  ))
                )}
              </View>
            </GlassCard>
          </ScrollView>
        </>
  );
}

/** 排行榜比例条平滑填充（全原生 GPU translateX 驱动，圆角零拉伸、零每帧布局重算） */
const AnimatedRankBar = React.memo(function AnimatedRankBar({
  ratio,
  color,
  trackColor,
  delayMs,
  animateKey,
}: {
  ratio: number;
  color: string;
  trackColor: string;
  delayMs: number;
  animateKey: string;
}) {
  const anim = useRef(new Animated.Value(0)).current;
  const [trackW, setTrackW] = useState(0);
  const clamped = Math.max(0.04, Math.min(1, ratio));

  useEffect(() => {
    if (trackW <= 0) return;
    anim.setValue(0);
    const a = Animated.timing(anim, {
      toValue: clamped,
      duration: 360,
      delay: delayMs,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    a.start();
    return () => a.stop();
  }, [animateKey, clamped, delayMs, trackW, anim]);

  return (
    <View
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        if (w > 0 && Math.abs(w - trackW) > 1) setTrackW(w);
      }}
      style={{ height: 4, borderRadius: 2, backgroundColor: trackColor, marginTop: 5, overflow: 'hidden' }}
    >
      <Animated.View
        style={{
          width: trackW > 0 ? trackW : 0,
          height: 4,
          borderRadius: 2,
          backgroundColor: color,
          opacity: trackW > 0 ? 1 : 0,
          transform: [
            {
              translateX: anim.interpolate({
                inputRange: [0, 1],
                outputRange: [-(trackW > 0 ? trackW : 1), 0],
                extrapolate: 'clamp',
              }),
            },
          ],
        }}
      />
    </View>
  );
});
