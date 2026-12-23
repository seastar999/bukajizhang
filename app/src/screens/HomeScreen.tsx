import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  FlatList,
  LayoutAnimation,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useStore } from '../store';
import { accountLabel } from '../accountLabel';
import {
  accent,
  dayTitle,
  expense as expenseColor,
  income as incomeColor,
  isSameMonth,
  money,
  moneySymbol,
  moneySymbolSigned,
  monthKey,
  monthLabel,
  shortTime,
  splitMoney,
  startOfDay,
  useTheme,
} from '../theme';
import { GlassCard, Hairline, IconBadge, PrimaryButton } from '../components/Glass';
import {
  AnimatedRotateChevron,
  FadeSlideIn,
  ShimmerLine,
  SlideFadeView,
  SpringPressable,
  StaggerFadeCard,
  ThinkingDots,
  TodayPulseDot,
  useAnimatedNumber,
} from '../components/Motion';
import { AssetsSheet, BudgetSheet, MonthPickerSheet } from './HomeSheets';
import { StatsScreen } from './StatsScreen';
import { HomeSearchSheet } from './HomeSearchSheet';
import { CalendarSheet } from './CalendarSheet';
import { useAddSheet } from '../components/AddSheetHost';
import { isTxnCountedInStats } from '../domain/ledger';
import { Account, Category, CategoryKind, ParseProposal, Proposal, Txn } from '../types';
import { EditTxnSheet } from '../components/EditTxnSheet';
import { BatchClassifySheet } from '../components/BatchClassifySheet';
import { PendingReview } from '../components/PendingReview';
import { SwipeRow, closeSwipeRows } from '../components/SwipeRow';
import { replay, replayAccount } from '../engine';
import { LEARNING_STOP_WORDS } from '../learn';
import { describeParseRule } from '../parseRules';
import { mergeProposalAiOptions, suggestKeywordsWithAi } from '../ai/keywordAdvisor';
import {
  batchClassifyTxnsWithAi,
  inferCategoryLocally,
  SmartClassifySuggestion,
} from '../ai/smartClassify';

type Mode = 'flow' | 'budget';

/**
 * 单条账目：React.memo + 静态 StyleSheet 让删除/新增与长列表滚动时只有变化的行重渲染，
 * 避免一次 setState 把整月几百条账目全部重新绘制。
 */
const TxnRow = React.memo(function TxnRow({
  item,
  category,
  account,
  first,
  theme,
  onEdit,
  onDelete,
}: {
  item: Txn;
  category?: Category;
  account?: Account;
  first: boolean;
  theme: ReturnType<typeof useTheme>;
  onEdit: (txn: Txn) => void;
  onDelete: (id: string) => void;
}) {
  const isIncome = item.direction === 'income';
  const isTransfer = item.direction === 'transfer';
  const d = new Date(item.date);
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

  const handleDelete = useCallback(() => onDelete(item.id), [onDelete, item.id]);
  const handleEdit = useCallback(() => onEdit(item), [onEdit, item]);

  return (
    <View>
      {first ? null : <Hairline style={homeStyles.rowHairline} />}
      <SwipeRow onDelete={handleDelete}>
        <SpringPressable onPress={handleEdit} scaleTo={0.98}>
          <View style={homeStyles.txnRow}>
            <IconBadge
              name={category?.icon ?? (isTransfer ? 'swap-horizontal' : 'help-circle')}
              color={
                category?.color ??
                (isIncome ? incomeColor : isTransfer ? accent : theme.text3)
              }
              size={34}
            />

            <View style={homeStyles.txnCenter}>
              <View style={homeStyles.txnTitleRow}>
                <Text
                  numberOfLines={1}
                  style={[
                    homeStyles.txnMerchant,
                    { color: item.excludeFromStats ? theme.text2 : theme.text },
                  ]}
                >
                  {item.merchant}
                </Text>
                {item.reimburseStatus === 'pending' ? (
                  <View style={homeStyles.badgePending}>
                    <Text style={homeStyles.badgePendingText}>待报销</Text>
                  </View>
                ) : item.reimburseStatus === 'done' ? (
                  <View style={homeStyles.badgeDone}>
                    <Text style={homeStyles.badgeDoneText}>已报销</Text>
                  </View>
                ) : null}
                {item.excludeFromStats ? (
                  <View style={[homeStyles.badgeExcluded, { backgroundColor: theme.fill }]}>
                    <Text style={[homeStyles.badgeExcludedText, { color: theme.text3 }]}>
                      不计入
                    </Text>
                  </View>
                ) : null}
              </View>
              <View style={homeStyles.txnMetaRow}>
                <Text style={[homeStyles.txnMetaText, { color: theme.text3 }]}>{time}</Text>
                {account ? (
                  <Text numberOfLines={1} style={[homeStyles.txnMetaText, { color: theme.text3 }]}>
                    · {accountLabel(account)}
                  </Text>
                ) : null}
                <Text
                  numberOfLines={1}
                  style={[
                    homeStyles.txnMetaText,
                    { color: item.status === 'pending' ? accent : theme.text3 },
                  ]}
                >
                  ·{' '}
                  {item.status === 'pending'
                    ? '待分类'
                    : isTransfer
                      ? '互转'
                      : (category?.name ?? '未分类')}
                </Text>
              </View>
            </View>

            <Text
              style={[
                homeStyles.txnAmount,
                { color: isIncome ? incomeColor : theme.text },
              ]}
            >
              {(isIncome ? '+' : isTransfer ? '' : '−') + money(item.amount)}
            </Text>
          </View>
        </SpringPressable>
      </SwipeRow>
    </View>
  );
});

type HomeDayGroup = { day: number; items: Txn[]; total: number; income: number };

/** 单日分组卡片：配合 FlatList 虚拟化渲染 */
const DayGroupCard = React.memo(function DayGroupCard({
  g,
  isToday,
  catMap,
  accMap,
  theme,
  onEdit,
  onDelete,
}: {
  g: HomeDayGroup;
  isToday: boolean;
  catMap: Map<string, Category>;
  accMap: Map<string, Account>;
  theme: ReturnType<typeof useTheme>;
  onEdit: (txn: Txn) => void;
  onDelete: (id: string) => void;
}) {
  const summaryParts: string[] = [];
  if (g.income > 0) summaryParts.push(`收入 ${moneySymbol(g.income)}`);
  if (g.total > 0) summaryParts.push(`支出 ${moneySymbol(g.total)}`);
  const summaryText = summaryParts.join('  ·  ');

  return (
    <View style={homeStyles.dayGroupWrap}>
      <View style={homeStyles.dayGroupHeader}>
        <View style={homeStyles.dayGroupLeft}>
          {isToday ? <TodayPulseDot color={theme.accent} /> : null}
          <Text style={[homeStyles.dayGroupTitle, { color: theme.text2 }]}>
            {dayTitle(g.day)}
          </Text>
          <Text style={[homeStyles.dayGroupCount, { color: theme.text3 }]}>
            共 {g.items.length} 笔
          </Text>
        </View>
        {summaryText ? (
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.82}
            style={[homeStyles.dayGroupSummary, { color: theme.text3 }]}
          >
            {summaryText}
          </Text>
        ) : null}
      </View>

      <GlassCard radius={22} padding={4}>
        {g.items.map((item, i) => (
          <TxnRow
            key={item.id}
            item={item}
            category={item.categoryId ? catMap.get(item.categoryId) : undefined}
            account={item.accountId ? accMap.get(item.accountId) : undefined}
            first={i === 0}
            theme={theme}
            onEdit={onEdit}
            onDelete={onDelete}
          />
        ))}
      </GlassCard>
    </View>
  );
});

/** 独立 1 秒计时胶囊：AI 后台思考时仅局部更新这 1 行文本，绝不触发首页整页重渲染 */
const JobElapsedBadge = React.memo(function JobElapsedBadge({
  startedAt,
}: {
  startedAt: number;
}) {
  const [sec, setSec] = useState(() =>
    Math.max(0, Math.floor((Date.now() - startedAt) / 1000))
  );
  useEffect(() => {
    const update = () => {
      setSec(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [startedAt]);

  return (
    <View style={homeStyles.jobElapsedPill}>
      <Text style={homeStyles.jobElapsedText}>已思考 {sec}s</Text>
    </View>
  );
});

type StickyPillHandle = {
  setVisible: (v: boolean) => void;
};

/** 独立吸顶摘要微胶囊：滚动越过阈值时仅局部驱动自身显隐，零触发 HomeScreen 与列表重渲染 */
const HomeStickyPill = React.memo(
  React.forwardRef<
    StickyPillHandle,
    {
      topInset: number;
      monthShort: string;
      amountText: string;
      theme: ReturnType<typeof useTheme>;
      onPressTop: () => void;
    }
  >(function HomeStickyPill({ topInset, monthShort, amountText, theme, onPressTop }, ref) {
    const [visible, setVisible] = useState(false);
    const anim = useRef(new Animated.Value(0)).current;

    React.useImperativeHandle(
      ref,
      () => ({
        setVisible: (next: boolean) => setVisible(next),
      }),
      []
    );

    useEffect(() => {
      Animated.spring(anim, {
        toValue: visible ? 1 : 0,
        damping: 22,
        stiffness: 260,
        mass: 0.85,
        useNativeDriver: true,
      }).start();
    }, [visible, anim]);

    const wrapStyle = useMemo(
      () => ({
        position: 'absolute' as const,
        top: topInset + 6,
        alignSelf: 'center' as const,
        zIndex: 55,
        opacity: anim,
        transform: [
          {
            translateY: anim.interpolate({
              inputRange: [0, 1],
              outputRange: [-14, 0],
            }),
          },
          {
            scale: anim.interpolate({
              inputRange: [0, 1],
              outputRange: [0.94, 1],
            }),
          },
        ],
      }),
      [topInset, anim]
    );

    return (
      <Animated.View pointerEvents={visible ? 'auto' : 'none'} style={wrapStyle}>
        <SpringPressable onPress={onPressTop} scaleTo={0.95}>
          <View
            style={[
              homeStyles.stickyPill,
              {
                backgroundColor: theme.surface,
                borderColor: theme.cardBorder,
                shadowOpacity: theme.isDark ? 0.36 : 0.1,
              },
            ]}
          >
            <Text style={[homeStyles.stickyMonth, { color: theme.text }]}>{monthShort}</Text>
            <View style={[homeStyles.stickyDot, { backgroundColor: theme.text3 }]} />
            <Text style={[homeStyles.stickyAmount, { color: theme.text2 }]}>{amountText}</Text>
            <Ionicons name="arrow-up" size={12} color={theme.accent} />
          </View>
        </SpringPressable>
      </Animated.View>
    );
  })
);

export function HomeScreen({
  onCustomRule,
}: {
  onCustomRule: (keyword: string, targetId: string) => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { openAdd } = useAddSheet();
  const {
    state,
    parseEvolutionJob,
    lastParseAppliedMsg,
    acceptProposal,
    rejectProposal,
    enrichProposalOptions,
    acceptParseProposal,
    rejectParseProposal,
    cancelParseEvolution,
    dismissParseEvolutionJob,
    clearParseAppliedMsg,
    setPrivacyHideAmounts,
    setTxnCategory,
    removeTxn,
  } = useStore();

  const [anchor, setAnchor] = useState<number>(() => Date.now());
  const [monthAnimKey, setMonthAnimKey] = useState(0);
  const monthSwitchAtRef = useRef(0);
  const [mode, setMode] = useState<Mode>('flow');
  const flatListRef = useRef<FlatList<HomeDayGroup>>(null);
  const stickyPillRef = useRef<StickyPillHandle>(null);
  const stickyVisibleRef = useRef(false);
  const subFadeAnim = useRef(new Animated.Value(1)).current;
  const subSlideAnim = useRef(new Animated.Value(0)).current;
  const budgetFillAnim = useRef(new Animated.Value(0)).current;
  const [budgetTrackW, setBudgetTrackW] = useState(0);
  const [editing, setEditing] = useState<Txn | null>(null);
  const [showStats, setShowStats] = useState(false);
  const [showBudget, setShowBudget] = useState(false);
  const [showAssets, setShowAssets] = useState(false);
  const [showMonth, setShowMonth] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [searchFlagFilter, setSearchFlagFilter] = useState<'all' | 'reimburse_pending'>('all');
  const [showCalendar, setShowCalendar] = useState(false);
  const hideAmounts = Boolean(state.privacyHideAmounts);
  const [showReview, setShowReview] = useState(false);
  const [showBatchClassify, setShowBatchClassify] = useState(false);
  const [picked, setPicked] = useState<string>('');
  const [propIdx, setPropIdx] = useState(0);
  const [thinkingOpen, setThinkingOpen] = useState(false);
  const [parseThinkingOpen, setParseThinkingOpen] = useState(false);
  const [jobTraceOpen, setJobTraceOpen] = useState(false);
  const [editingKw, setEditingKw] = useState(false);
  const [customKw, setCustomKw] = useState('');
  const [aiBusyId, setAiBusyId] = useState<string | null>(null);
  const [aiHint, setAiHint] = useState('');
  const autoAttemptedRef = useRef<Set<string>>(new Set());
  const prevPendingParseCountRef = useRef(0);
  const thinkingScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const catMap = useMemo(
    () => new Map(state.categories.map((c) => [c.id, c])),
    [state.categories]
  );
  const accMap = useMemo(
    () => new Map(state.accounts.map((a) => [a.id, a])),
    [state.accounts]
  );

  // 单次遍历全量流水，同步汇总当月收支、按天分组、待报销与待分类列表（避免多遍全表扫描）
  const { monthExpense, monthIncome, pendingReimburse, pendingCount, pendingTxns, groups } =
    useMemo(() => {
      const anchorDate = new Date(anchor);
      const aYear = anchorDate.getFullYear();
      const aMonth = anchorDate.getMonth();
      const monthStart = new Date(aYear, aMonth, 1, 0, 0, 0, 0).getTime();
      const monthEnd = new Date(aYear, aMonth + 1, 1, 0, 0, 0, 0).getTime();

      let exp = 0;
      let inc = 0;
      let rCount = 0;
      let rTotal = 0;
      let pCount = 0;
      const pList: Txn[] = [];
      const dayMap = new Map<number, { items: Txn[]; total: number; income: number }>();

      for (const x of state.txns) {
        if (x.status === 'pending') {
          pCount += 1;
          if (x.direction !== 'transfer') pList.push(x);
        }
        if (x.direction === 'expense' && x.reimburseStatus === 'pending') {
          rCount += 1;
          rTotal += x.amount;
        }
        if (x.date >= monthStart && x.date < monthEnd) {
          const counted = isTxnCountedInStats(x);
          const dayKey = startOfDay(x.date);
          let bucket = dayMap.get(dayKey);
          if (!bucket) {
            bucket = { items: [], total: 0, income: 0 };
            dayMap.set(dayKey, bucket);
          }
          bucket.items.push(x);
          if (counted) {
            if (x.direction === 'expense') {
              exp += x.amount;
              bucket.total += x.amount;
            } else if (x.direction === 'income') {
              inc += x.amount;
              bucket.income += x.amount;
            }
          }
        }
      }

      pList.sort((a, b) => b.date - a.date);
      const sortedGroups: HomeDayGroup[] = [...dayMap.entries()]
        .sort((a, b) => b[0] - a[0])
        .map(([day, bucket]) => {
          bucket.items.sort((a, b) => b.date - a.date);
          return { day, items: bucket.items, total: bucket.total, income: bucket.income };
        });

      return {
        monthExpense: exp,
        monthIncome: inc,
        pendingReimburse: { count: rCount, total: rTotal },
        pendingCount: pCount,
        pendingTxns: pList,
        groups: sortedGroups,
      };
    }, [state.txns, anchor]);

  // 主动待分类建议：0ms 本地历史/关键词即时推断 + 空闲时后台调用端侧 AI 补全冷门商户
  const [pendingAiMap, setPendingAiMap] = useState<Record<string, SmartClassifySuggestion>>({});
  const [pendingAiBusy, setPendingAiBusy] = useState(false);
  const pendingAiTriedRef = useRef<Set<string>>(new Set());
  const pendingAiGenRef = useRef(0);
  const homeStateRef = useRef(state);
  homeStateRef.current = state;

  const localPendingSuggestions = useMemo(() => {
    const map: Record<string, SmartClassifySuggestion> = {};
    if (pendingTxns.length === 0) return map;
    for (const txn of pendingTxns.slice(0, 6)) {
      const dir: CategoryKind = txn.direction === 'income' ? 'income' : 'expense';
      const hint = inferCategoryLocally({
        merchant: txn.merchant,
        rawText: txn.rawText,
        direction: dir,
        categories: state.categories,
        historyTxns: state.txns,
      });
      if (hint) {
        map[txn.id] = {
          txnId: txn.id,
          merchant: txn.merchant,
          amount: txn.amount,
          direction: dir,
          date: txn.date,
          categoryId: hint.categoryId,
          categoryName: hint.categoryName,
          categoryPath: hint.categoryPath,
          reason: hint.reason,
          source: hint.source,
          canCreateRule: txn.merchant.trim().length >= 2,
        };
      }
    }
    return map;
  }, [pendingTxns, state.categories, state.txns]);

  const pendingPreviewIdsKey = useMemo(
    () =>
      pendingTxns
        .slice(0, 4)
        .map((x) => x.id)
        .join(','),
    [pendingTxns]
  );

  // 全部待分类清空后释放缓存，防止长驻内存增长
  useEffect(() => {
    if (pendingTxns.length === 0) {
      pendingAiTriedRef.current.clear();
      setPendingAiMap((prev) => (Object.keys(prev).length === 0 ? prev : {}));
      setPendingAiBusy(false);
    }
  }, [pendingTxns.length]);

  useEffect(() => {
    if (!pendingPreviewIdsKey) {
      setPendingAiBusy(false);
      return;
    }
    const targets = pendingTxns
      .slice(0, 4)
      .filter((t) => !localPendingSuggestions[t.id] && !pendingAiTriedRef.current.has(t.id));
    if (targets.length === 0) {
      setPendingAiBusy(false);
      return;
    }

    const gen = ++pendingAiGenRef.current;
    const signal = { cancelled: false };
    const timer = setTimeout(() => {
      if (signal.cancelled || pendingAiGenRef.current !== gen) return;
      setPendingAiBusy(true);
      void batchClassifyTxnsWithAi({
        targets,
        historyTxns: homeStateRef.current.txns,
        categories: homeStateRef.current.categories,
        rules: homeStateRef.current.rules,
        allowLlm: true,
        signal,
      })
        .then((res) => {
          if (signal.cancelled || pendingAiGenRef.current !== gen) return;
          // 仅在完整跑完且未被中断时记入已尝试集合，避免中途取消后永不再试
          for (const t of targets) pendingAiTriedRef.current.add(t.id);
          if (res.suggestions.length > 0) {
            setPendingAiMap((prev) => {
              const next = { ...prev };
              for (const s of res.suggestions) next[s.txnId] = s;
              return next;
            });
          }
        })
        .catch(() => {})
        .finally(() => {
          if (pendingAiGenRef.current === gen) {
            setPendingAiBusy(false);
          }
        });
    }, 280);

    return () => {
      signal.cancelled = true;
      clearTimeout(timer);
      if (pendingAiGenRef.current === gen) {
        setPendingAiBusy(false);
      }
    };
  }, [pendingPreviewIdsKey, localPendingSuggestions]);

  const mergedPendingSuggestions = useMemo(() => {
    const out: Record<string, SmartClassifySuggestion> = {};
    for (const t of pendingTxns) {
      const s = localPendingSuggestions[t.id] ?? pendingAiMap[t.id];
      if (s && catMap.has(s.categoryId)) out[t.id] = s;
    }
    return out;
  }, [pendingTxns, localPendingSuggestions, pendingAiMap, catMap]);

  const readyPendingSuggestions = useMemo(
    () =>
      pendingTxns
        .map((t) => mergedPendingSuggestions[t.id])
        .filter((s): s is SmartClassifySuggestion => Boolean(s)),
    [pendingTxns, mergedPendingSuggestions]
  );

  const handleAcceptOnePending = useCallback(
    (txnId: string, categoryId: string) => {
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      setTxnCategory(txnId, categoryId);
    },
    [setTxnCategory]
  );

  const handleAcceptAllPending = useCallback(() => {
    if (readyPendingSuggestions.length === 0) return;
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    for (const s of readyPendingSuggestions) {
      setTxnCategory(s.txnId, s.categoryId);
    }
  }, [readyPendingSuggestions, setTxnCategory]);

  // 统一合并规则提案 + AI 解析规则提案，支持队列切换
  const pendingQueue = useMemo(() => {
    const parseItems = (state.parseProposals ?? [])
      .filter((p) => p.status === 'pending')
      .map((item) => ({ type: 'parse' as const, item }));
    const ruleItems = state.proposals
      .filter((p) => p.status === 'pending')
      .map((item) => ({ type: 'rule' as const, item }));
    return [...parseItems, ...ruleItems].sort(
      (a, b) => (b.item.createdAt ?? 0) - (a.item.createdAt ?? 0)
    );
  }, [state.proposals, state.parseProposals]);

  const safePropIdx = pendingQueue.length > 0 ? propIdx % pendingQueue.length : 0;
  const activeQueue = pendingQueue[safePropIdx] ?? null;
  const pendingProp: Proposal | null =
    activeQueue?.type === 'rule' ? activeQueue.item : null;
  const pendingParseProp: ParseProposal | null =
    activeQueue?.type === 'parse' ? activeQueue.item : null;

  // 提案切换时，重置编辑态与候选词
  useEffect(() => {
    setThinkingOpen(false);
    setParseThinkingOpen(false);
    setEditingKw(false);
    setCustomKw('');
    setAiHint('');
    if (pendingProp) {
      setPicked(pendingProp.options?.[0]?.keyword ?? pendingProp.keyword);
    }
  }, [activeQueue?.item.id]);

  useEffect(() => {
    const count = (state.parseProposals ?? []).filter((p) => p.status === 'pending').length;
    if (count > prevPendingParseCountRef.current) {
      setPropIdx(0);
    }
    prevPendingParseCountRef.current = count;
  }, [state.parseProposals]);

  useEffect(() => {
    setJobTraceOpen(Boolean(parseEvolutionJob));
  }, [parseEvolutionJob?.id]);

  const enrichCurrentProposalWithAi = async () => {
    if (!pendingProp) return;
    if (aiBusyId) return;
    setAiBusyId(pendingProp.id);
    setAiHint('');
    try {
      const catKind =
        pendingProp.kind === 'category'
          ? catMap.get(pendingProp.targetId)?.kind
          : undefined;
      const sampleTxn =
        state.txns.find((x) => pendingProp.evidenceTxnIds.includes(x.id)) ??
        state.txns.find(
          (x) =>
            x.merchant.includes(pendingProp.keyword) ||
            pendingProp.keyword.includes(x.merchant)
        );
      const res = await suggestKeywordsWithAi({
        merchant: sampleTxn?.merchant || pendingProp.keyword,
        rawText: sampleTxn?.rawText,
        kind: pendingProp.kind,
        targetId: pendingProp.targetId,
        targetName: pendingProp.targetName,
        categoryKind: catKind,
        existingKeywords: (pendingProp.options ?? []).map((o) => o.keyword),
        txns: state.txns,
        rules: state.rules,
        categories: state.categories,
      });
      if (!res.ok) {
        setAiHint(res.error);
        return;
      }
      if (res.candidates.length === 0) {
        setAiHint('本地模型未发现比当前更好的额外候选词');
        return;
      }
      const merged = mergeProposalAiOptions(pendingProp, res.candidates);
      enrichProposalOptions(pendingProp.id, merged);
      setAiHint(`已补充 ${res.candidates.length} 个本地 AI 候选词`);
    } catch (e: any) {
      setAiHint(`AI 拓词失败：${e?.message ?? String(e)}`);
    } finally {
      setAiBusyId(null);
    }
  };

  // 启用自动拓词时，在提案首次展示后静默补全 AI 候选词（失败静默降级，每条提案只自动触发 1 次）
  const autoEnrich = state.aiSettings?.autoEnrichKeywords ?? false;
  useEffect(() => {
    if (
      !autoEnrich ||
      !pendingProp ||
      pendingProp.aiEnriched ||
      aiBusyId ||
      autoAttemptedRef.current.has(pendingProp.id)
    ) {
      return;
    }
    autoAttemptedRef.current.add(pendingProp.id);
    let cancelled = false;
    (async () => {
      try {
        const catKind =
          pendingProp.kind === 'category'
            ? catMap.get(pendingProp.targetId)?.kind
            : undefined;
        const sampleTxn =
          state.txns.find((x) => pendingProp.evidenceTxnIds.includes(x.id)) ??
          state.txns.find(
            (x) =>
              x.merchant.includes(pendingProp.keyword) ||
              pendingProp.keyword.includes(x.merchant)
          );
        const res = await suggestKeywordsWithAi({
          merchant: sampleTxn?.merchant || pendingProp.keyword,
          rawText: sampleTxn?.rawText,
          kind: pendingProp.kind,
          targetId: pendingProp.targetId,
          targetName: pendingProp.targetName,
          categoryKind: catKind,
          existingKeywords: (pendingProp.options ?? []).map((o) => o.keyword),
          txns: state.txns,
          rules: state.rules,
          categories: state.categories,
        });
        if (cancelled || !res.ok || res.candidates.length === 0) return;
        const merged = mergeProposalAiOptions(pendingProp, res.candidates);
        enrichProposalOptions(pendingProp.id, merged);
      } catch {
        // 非真机或模型未加载时静默跳过
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pendingProp?.id, pendingProp?.aiEnriched, autoEnrich]);

  // 净资产（一行就够）
  const netAsset = useMemo(
    () => state.accounts.reduce(
      (s, a) => s + (a.kind === 'asset' ? a.balance : -a.balance),
      0
    ),
    [state.accounts]
  );

  // 预算
  const budget = state.budgets[monthKey(anchor)] ?? 0;
  const remaining = budget - monthExpense;
  const usedPct = budget > 0 ? Math.min(monthExpense / budget, 1) : 0;

  const now = new Date();
  const todayStart = startOfDay(now.getTime());
  const isCurrentMonth = isSameMonth(anchor, now.getTime());
  const daysInMonth = new Date(
    new Date(anchor).getFullYear(),
    new Date(anchor).getMonth() + 1,
    0
  ).getDate();
  const daysLeft = isCurrentMonth ? Math.max(daysInMonth - now.getDate() + 1, 1) : 0;
  const dailyAvailable = daysLeft > 0 ? Math.max(remaining / daysLeft, 0) : 0;
  const dayProgressPct = isCurrentMonth
    ? Math.min(100, Math.max(3, Math.round((now.getDate() / daysInMonth) * 100)))
    : 100;

  // 收支 ↔ 预算副指标区淡入微移
  const prevModeRef = useRef<Mode>(mode);
  useEffect(() => {
    if (prevModeRef.current === mode) return;
    prevModeRef.current = mode;
    subFadeAnim.setValue(0);
    subSlideAnim.setValue(7);
    Animated.parallel([
      Animated.timing(subFadeAnim, {
        toValue: 1,
        duration: 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(subSlideAnim, {
        toValue: 0,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [mode, subFadeAnim, subSlideAnim]);

  // 预算进度条平滑弹性充能（全原生 GPU translateX 驱动，圆角零拉伸、零每帧布局重算）
  useEffect(() => {
    if (mode !== 'budget' || budget <= 0) {
      budgetFillAnim.setValue(0);
      return;
    }
    if (budgetTrackW <= 0) return;
    const targetRatio = Math.max(usedPct, 0.02);
    Animated.timing(budgetFillAnim, {
      toValue: targetRatio,
      duration: 460,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [mode, budget, usedPct, anchor, budgetTrackW, budgetFillAnim]);

  const handleRemoveTxn = useCallback(
    (id: string) => {
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      removeTxn(id);
    },
    [removeTxn]
  );

  const handleListScroll = useCallback((e: { nativeEvent: { contentOffset: { y: number } } }) => {
    // 滚过顶部主卡 + 净资产栏后再浮出吸顶胶囊，避免半滚时遮挡净资产数字
    const show = e.nativeEvent.contentOffset.y > 255;
    if (show !== stickyVisibleRef.current) {
      stickyVisibleRef.current = show;
      stickyPillRef.current?.setVisible(show);
    }
  }, []);

  const handleScrollToTop = useCallback(() => {
    flatListRef.current?.scrollToOffset({ offset: 0, animated: true });
  }, []);

  // 当月账单被删空或列表变短时自动收起吸顶胶囊，避免停留在空态顶部
  useEffect(() => {
    if (groups.length === 0 && stickyVisibleRef.current) {
      stickyVisibleRef.current = false;
      stickyPillRef.current?.setVisible(false);
    }
  }, [groups.length]);

  const heroTargetAmount = mode === 'flow' ? monthExpense : Math.max(remaining, 0);

  const renderGroupItem = useCallback(
    ({ item: g, index }: { item: HomeDayGroup; index: number }) => (
      <StaggerFadeCard index={index} animKey={monthAnimKey} switchAt={monthSwitchAtRef.current}>
        <DayGroupCard
          g={g}
          isToday={g.day === todayStart}
          catMap={catMap}
          accMap={accMap}
          theme={t}
          onEdit={setEditing}
          onDelete={handleRemoveTxn}
        />
      </StaggerFadeCard>
    ),
    [monthAnimKey, todayStart, catMap, accMap, t, handleRemoveTxn]
  );

  const keyExtractor = useCallback((g: HomeDayGroup) => String(g.day), []);

  const listHeader = (
    <>
        {/* 概览卡：收支 / 预算 两种形态 */}
        <GlassCard radius={28} padding={20}>
          {/* 顶行：左标签 · 中月份 · 右按钮 */}
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}>
              <Pressable
                style={{ flexDirection: 'row', alignItems: 'center' }}
                disabled={mode !== 'budget'}
                onPress={() => setShowBudget(true)}
                hitSlop={6}
              >
                <View
                  style={{
                    width: 3,
                    height: 12,
                    borderRadius: 2,
                    backgroundColor: mode === 'flow' ? accent : '#FF9500',
                    marginRight: 6,
                  }}
                />
                <Text style={{ fontSize: 12.5, color: t.text2, fontWeight: '500' }}>
                  {mode === 'flow' ? '月支出' : '月预算剩余'}
                </Text>
                {mode === 'budget' ? (
                  <Ionicons name="pencil" size={11} color={t.text3} style={{ marginLeft: 4 }} />
                ) : null}
              </Pressable>
              <Pressable
                onPress={() => setPrivacyHideAmounts(!hideAmounts)}
                hitSlop={8}
                style={{ marginLeft: 6, padding: 2 }}
              >
                <Ionicons
                  name={hideAmounts ? 'eye-off-outline' : 'eye-outline'}
                  size={14}
                  color={t.text3}
                />
              </Pressable>
            </View>

            <Pressable
              onPress={() => setShowMonth(true)}
              hitSlop={8}
              style={{ flexDirection: 'row', alignItems: 'center' }}
            >
              <Text
                style={{
                  fontSize: 13.5,
                  fontWeight: '600',
                  color: t.text,
                  letterSpacing: -0.2,
                }}
              >
                {monthLabel(anchor)}
              </Text>
              <Ionicons
                name="chevron-down"
                size={13}
                color={t.text3}
                style={{ marginLeft: 2 }}
              />
            </Pressable>

            <View
              style={{
                flex: 1,
                flexDirection: 'row',
                justifyContent: 'flex-end',
                alignItems: 'center',
                gap: 5,
              }}
            >
              <SpringPressable onPress={() => setShowStats(true)} hitSlop={6} scaleTo={0.93}>
                <View
                  style={{
                    paddingHorizontal: 8,
                    paddingVertical: 5,
                    borderRadius: 99,
                    backgroundColor: accent + '18',
                  }}
                >
                  <Text style={{ fontSize: 11, fontWeight: '600', color: accent }}>统计</Text>
                </View>
              </SpringPressable>

              <SpringPressable
                onPress={() => setMode(mode === 'flow' ? 'budget' : 'flow')}
                hitSlop={6}
                scaleTo={0.93}
              >
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 2,
                    paddingHorizontal: 8,
                    paddingVertical: 5,
                    borderRadius: 99,
                    backgroundColor: t.fill,
                  }}
                >
                  <Ionicons name="swap-horizontal" size={10} color={t.text2} />
                  <Text style={{ fontSize: 11, fontWeight: '600', color: t.text2 }}>
                    {mode === 'flow' ? '预算' : '收支'}
                  </Text>
                </View>
              </SpringPressable>
            </View>
          </View>

          {/* 大数字（独立叶子组件承担 60/120fps 滚动计数，零整页重渲染） */}
          <Pressable
            onPress={() => {
              if (mode === 'budget') setShowBudget(true);
            }}
          >
            <AnimatedHeroAmount
              target={heroTargetAmount}
              hideAmounts={hideAmounts}
              intColor={mode === 'flow' ? t.text : remaining < 0 ? expenseColor : t.text}
              subColor={t.text3}
            />
          </Pressable>

          <Animated.View
            style={{
              opacity: subFadeAnim,
              transform: [{ translateY: subSlideAnim }],
            }}
          >
          {mode === 'flow' ? (
            <View style={{ flexDirection: 'row', gap: 34, marginTop: 18 }}>
              <MiniStat
                label="月收入"
                value={hideAmounts ? '****' : moneySymbol(monthIncome)}
                color={incomeColor}
              />
              <MiniStat
                label="月结余"
                value={
                  hideAmounts
                    ? '****'
                    : (monthIncome - monthExpense < 0 ? '− ' : '') +
                      moneySymbol(Math.abs(monthIncome - monthExpense))
                }
                color={t.text}
              />
            </View>
          ) : budget > 0 ? (
            <View style={{ marginTop: 14 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View
                  style={{
                    paddingHorizontal: 7,
                    paddingVertical: 2,
                    borderRadius: 6,
                    backgroundColor: t.fill,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 10.5,
                      fontWeight: '600',
                      color:
                        remaining < 0
                          ? expenseColor
                          : isCurrentMonth && Math.round(usedPct * 100) > dayProgressPct + 8
                            ? '#FF9500'
                            : t.text2,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {Math.round(usedPct * 100)}%
                  </Text>
                </View>
                <View style={{ flex: 1, height: 12, justifyContent: 'center' }}>
                  <View
                    onLayout={(e) => {
                      const w = e.nativeEvent.layout.width;
                      if (w > 0 && Math.abs(w - budgetTrackW) > 1) setBudgetTrackW(w);
                    }}
                    style={{
                      height: 6,
                      borderRadius: 3,
                      backgroundColor: t.fill,
                      overflow: 'hidden',
                    }}
                  >
                    <Animated.View
                      style={{
                        width: budgetTrackW > 0 ? budgetTrackW : 0,
                        height: 6,
                        borderRadius: 3,
                        backgroundColor: remaining < 0 ? expenseColor : accent,
                        opacity: budgetTrackW > 0 ? 1 : 0,
                        transform: [
                          {
                            translateX: budgetFillAnim.interpolate({
                              inputRange: [0, 1],
                              outputRange: [-(budgetTrackW > 0 ? budgetTrackW : 1), 0],
                              extrapolate: 'clamp',
                            }),
                          },
                        ],
                      }}
                    />
                  </View>
                  {/* 当月时间进度基准刻线：一眼判断花钱节奏是否快于当月天数 */}
                  {isCurrentMonth && dayProgressPct < 99 ? (
                    <View
                      pointerEvents="none"
                      style={{
                        position: 'absolute',
                        left: `${dayProgressPct}%`,
                        marginLeft: -1,
                        width: 2,
                        height: 12,
                        borderRadius: 1,
                        backgroundColor: t.isDark ? 'rgba(255,255,255,0.52)' : 'rgba(20,24,38,0.38)',
                      }}
                    />
                  ) : null}
                </View>
              </View>

              <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 9 }}>
                <Text
                  style={{
                    fontSize: 11.5,
                    color: t.text3,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  已用 {hideAmounts ? '****' : moneySymbol(monthExpense)}
                </Text>
                <View style={{ flex: 1, alignItems: 'center' }}>
                  {isCurrentMonth ? (
                    <Text
                      style={{
                        fontSize: 10.5,
                        fontWeight: '600',
                        color:
                          remaining < 0
                            ? expenseColor
                            : Math.round(usedPct * 100) > dayProgressPct + 8
                              ? '#FF9500'
                              : incomeColor,
                      }}
                    >
                      {remaining < 0
                        ? '已超预算'
                        : Math.round(usedPct * 100) > dayProgressPct + 8
                          ? '略快于时间进度'
                          : '节奏健康'}
                    </Text>
                  ) : null}
                </View>
                <Text
                  style={{
                    fontSize: 11.5,
                    color: t.text3,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  预算 {hideAmounts ? '****' : moneySymbol(budget)}
                </Text>
              </View>

              <Hairline style={{ marginVertical: 12 }} />

              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={{ fontSize: 12, color: t.text2 }}>今日可用</Text>
                <View style={{ flex: 1 }} />
                <Text
                  style={{
                    fontSize: 15,
                    fontWeight: '600',
                    color: t.text,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {hideAmounts ? '****' : daysLeft > 0 ? moneySymbol(dailyAvailable) : '—'}
                </Text>
                {daysLeft > 0 ? (
                  <Text style={{ fontSize: 11, color: t.text3, marginLeft: 6 }}>
                    / 剩 {daysLeft} 天
                  </Text>
                ) : null}
              </View>
            </View>
          ) : (
            <Pressable onPress={() => setShowBudget(true)} style={{ marginTop: 14 }}>
              <Text style={{ fontSize: 12.5, color: accent }}>
                还没设置这个月的预算，点这里设置
              </Text>
            </Pressable>
          )}
          </Animated.View>
        </GlassCard>

        {/* 净资产：一行 + 柔和钱包微徽章 + 弹簧按压 */}
        <SpringPressable onPress={() => setShowAssets(true)} style={{ marginTop: 12 }} scaleTo={0.975}>
          <GlassCard radius={18} padding={13}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <View
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: 9,
                  backgroundColor: accent + '16',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginRight: 9,
                }}
              >
                <Ionicons name="wallet-outline" size={14} color={accent} />
              </View>
              <Text style={{ fontSize: 12.5, color: t.text2 }}>净资产</Text>
              <Text
                style={{
                  fontSize: 14.5,
                  fontWeight: '600',
                  color: t.text,
                  marginLeft: 10,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {hideAmounts ? '****' : moneySymbolSigned(netAsset)}
              </Text>
              <View style={{ flex: 1 }} />
              <Text style={{ fontSize: 12, color: t.text3 }}>管理</Text>
              <Ionicons name="chevron-forward" size={12} color={t.text3} />
            </View>
          </GlassCard>
        </SpringPressable>

        {/* 快捷工具条：保持清爽实底卡片质感 + 弹簧按压微动效 */}
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
          <SpringPressable
            onPress={() => {
              setSearchFlagFilter('all');
              setShowSearch(true);
            }}
            style={{ flex: 1 }}
            scaleTo={0.955}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 5,
                paddingVertical: 9.5,
                borderRadius: 14,
                backgroundColor: t.surface,
                borderWidth: 0.5,
                borderColor: t.cardBorder,
              }}
            >
              <Ionicons name="search-outline" size={14} color={accent} />
              <Text style={{ fontSize: 12, fontWeight: '600', color: t.text2 }}>搜索筛选</Text>
            </View>
          </SpringPressable>

          <SpringPressable onPress={() => setShowCalendar(true)} style={{ flex: 1 }} scaleTo={0.955}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 5,
                paddingVertical: 9.5,
                borderRadius: 14,
                backgroundColor: t.surface,
                borderWidth: 0.5,
                borderColor: t.cardBorder,
              }}
            >
              <Ionicons name="calendar-outline" size={14} color="#FF9500" />
              <Text style={{ fontSize: 12, fontWeight: '600', color: t.text2 }}>账单日历</Text>
            </View>
          </SpringPressable>

          <SpringPressable
            onPress={() => {
              setSearchFlagFilter('reimburse_pending');
              setShowSearch(true);
            }}
            style={{ flex: 1 }}
            scaleTo={0.955}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 5,
                paddingVertical: 9.5,
                borderRadius: 14,
                backgroundColor: pendingReimburse.count > 0 ? '#FF950016' : t.surface,
                borderWidth: 0.5,
                borderColor: pendingReimburse.count > 0 ? '#FF950040' : t.cardBorder,
              }}
            >
              {pendingReimburse.count > 0 ? (
                <View
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: 3,
                    backgroundColor: '#FF9500',
                  }}
                />
              ) : (
                <Ionicons name="receipt-outline" size={14} color={t.text3} />
              )}
              <Text
                numberOfLines={1}
                style={{
                  fontSize: 12,
                  fontWeight: '600',
                  color: pendingReimburse.count > 0 ? '#FF9500' : t.text2,
                }}
              >
                {pendingReimburse.count > 0 ? `待报销 ${pendingReimburse.count}` : '待报销'}
              </Text>
            </View>
          </SpringPressable>
        </View>

        {/* 待分类：主动展示 AI / 历史归类建议，支持单笔一键采纳或全部采纳 */}
        {pendingCount > 0 ? (
          <GlassCard radius={18} padding={12} style={{ marginTop: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <SpringPressable
                onPress={() => setShowReview(true)}
                scaleTo={0.975}
                style={{ flex: 1, minWidth: 0 }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <View
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 11,
                      backgroundColor: t.accent + '1A',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Ionicons name="sparkles" size={15} color={t.accent} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={{ fontSize: 13.5, fontWeight: '700', color: t.text }}>
                        待分类账单
                      </Text>
                      <View
                        style={{
                          paddingHorizontal: 7,
                          paddingVertical: 1.5,
                          borderRadius: 99,
                          backgroundColor: t.accent + '18',
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 10.5,
                            fontWeight: '700',
                            color: t.accent,
                            fontVariant: ['tabular-nums'],
                          }}
                        >
                          {pendingCount} 笔
                        </Text>
                      </View>
                    </View>
                    <Text numberOfLines={1} style={{ fontSize: 11, color: t.text3, marginTop: 1.5 }}>
                      {readyPendingSuggestions.length > 0
                        ? `已为 ${readyPendingSuggestions.length} 笔推荐分类，可直接一键采纳`
                        : pendingAiBusy
                          ? '正在用端侧 AI 自动分析分类建议...'
                          : '点下方账单快速分类，或批量处理'}
                    </Text>
                  </View>
                </View>
              </SpringPressable>

              {readyPendingSuggestions.length > 0 ? (
                <SpringPressable
                  onPress={handleAcceptAllPending}
                  hitSlop={6}
                  scaleTo={0.94}
                >
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 4,
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      borderRadius: 99,
                      backgroundColor: '#AF52DE',
                    }}
                  >
                    <Ionicons name="checkmark" size={12} color="#fff" />
                    <Text style={{ fontSize: 11.5, fontWeight: '600', color: '#fff' }}>
                      全部采纳
                    </Text>
                  </View>
                </SpringPressable>
              ) : (
                <SpringPressable
                  onPress={() => setShowBatchClassify(true)}
                  hitSlop={6}
                  scaleTo={0.94}
                >
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 4,
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      borderRadius: 99,
                      backgroundColor: '#AF52DE18',
                    }}
                  >
                    <Ionicons name="sparkles" size={11} color="#AF52DE" />
                    <Text style={{ fontSize: 11.5, fontWeight: '600', color: '#AF52DE' }}>
                      AI 归类
                    </Text>
                  </View>
                </SpringPressable>
              )}
            </View>

            {/* 主动展示前 2 笔待分类账单及建议分类，无需二次点击 */}
            {pendingTxns.length > 0 ? (
              <View style={{ marginTop: 10 }}>
                <Hairline />
                {pendingTxns.slice(0, 2).map((pt, idx) => {
                  const sug = mergedPendingSuggestions[pt.id];
                  const isInc = pt.direction === 'income';
                  return (
                    <View
                      key={pt.id}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 8,
                        paddingTop: idx === 0 ? 9 : 7,
                        paddingBottom: idx === Math.min(pendingTxns.length, 2) - 1 ? 2 : 7,
                        borderTopWidth: idx > 0 ? StyleSheet.hairlineWidth : 0,
                        borderTopColor: t.hair,
                      }}
                    >
                      <Pressable
                        onPress={() => setEditing(pt)}
                        style={{ flex: 1, minWidth: 0 }}
                      >
                        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 5 }}>
                          <Text
                            numberOfLines={1}
                            style={{ fontSize: 12.5, fontWeight: '600', color: t.text, flexShrink: 1 }}
                          >
                            {pt.merchant}
                          </Text>
                          <Text
                            style={{
                              fontSize: 11.5,
                              fontWeight: '600',
                              color: isInc ? incomeColor : t.text2,
                              fontVariant: ['tabular-nums'],
                            }}
                          >
                            {isInc ? '+' : '−'}
                            {money(pt.amount)}
                          </Text>
                        </View>
                        {sug ? (
                          <View
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 4,
                              marginTop: 2.5,
                            }}
                          >
                            <Ionicons
                              name="sparkles"
                              size={10}
                              color={sug.source === 'ai' ? '#AF52DE' : t.accent}
                            />
                            <Text
                              numberOfLines={1}
                              style={{
                                fontSize: 11,
                                fontWeight: '500',
                                color: sug.source === 'ai' ? '#AF52DE' : t.accent,
                              }}
                            >
                              建议：{sug.categoryName}
                            </Text>
                          </View>
                        ) : pendingAiBusy ? (
                          <View
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 5,
                              marginTop: 3,
                            }}
                          >
                            <ThinkingDots color="#AF52DE" size={3.5} gap={2.5} />
                            <Text style={{ fontSize: 10.5, color: t.text3 }}>AI 推理中</Text>
                          </View>
                        ) : (
                          <Text style={{ fontSize: 10.5, color: t.text3, marginTop: 2 }}>
                            点此手动选择分类
                          </Text>
                        )}
                      </Pressable>

                      {sug ? (
                        <SpringPressable
                          onPress={() => handleAcceptOnePending(pt.id, sug.categoryId)}
                          hitSlop={6}
                          scaleTo={0.93}
                        >
                          <View
                            style={{
                              paddingHorizontal: 10,
                              paddingVertical: 5,
                              borderRadius: 99,
                              backgroundColor:
                                (sug.source === 'ai' ? '#AF52DE' : t.accent) + '18',
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 11.5,
                                fontWeight: '600',
                                color: sug.source === 'ai' ? '#AF52DE' : t.accent,
                              }}
                            >
                              采纳
                            </Text>
                          </View>
                        </SpringPressable>
                      ) : (
                        <SpringPressable
                          onPress={() => setEditing(pt)}
                          hitSlop={6}
                          scaleTo={0.94}
                        >
                          <View
                            style={{
                              paddingHorizontal: 9,
                              paddingVertical: 5,
                              borderRadius: 99,
                              backgroundColor: t.fill,
                            }}
                          >
                            <Text style={{ fontSize: 11, fontWeight: '500', color: t.text2 }}>
                              选分类
                            </Text>
                          </View>
                        </SpringPressable>
                      )}
                    </View>
                  );
                })}
                {pendingTxns.length > 2 ? (
                  <Pressable
                    onPress={() => setShowBatchClassify(true)}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 3,
                      paddingTop: 8,
                      marginTop: 4,
                      borderTopWidth: StyleSheet.hairlineWidth,
                      borderTopColor: t.hair,
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '500', color: t.text3 }}>
                      还有 {pendingTxns.length - 2} 笔待分类 · 点此批量处理
                    </Text>
                    <Ionicons name="chevron-forward" size={11} color={t.text3} />
                  </Pressable>
                ) : null}
              </View>
            ) : null}
          </GlassCard>
        ) : null}

        {/* 规则提案：只有真的学到东西才出现（头部语义、对比块与按钮随所选词实时联动） */}
        {pendingProp ? (() => {
          const rawOpts =
            pendingProp.options && pendingProp.options.length > 0
              ? pendingProp.options
              : [
                  {
                    keyword: pendingProp.keyword,
                    hits: pendingProp.affected,
                    affected: pendingProp.affected,
                    newlyCorrect: pendingProp.newlyCorrect,
                    newlyWrong: pendingProp.newlyWrong,
                  },
                ];
          // 兼容旧版已持久化的待确认提案：展示时也自动滤除界面/广告/通道停用词
          const cleanedOpts = rawOpts.filter(
            (o) => !LEARNING_STOP_WORDS.has(o.keyword.trim().toLowerCase())
          );
          const opts = cleanedOpts.length > 0 ? cleanedOpts : rawOpts;
          const activePicked = opts.some((o) => o.keyword === picked)
            ? picked
            : opts[0]?.keyword ?? pendingProp.keyword;
          const customTrim = customKw.trim();
          const effectiveKw =
            editingKw && customTrim ? customTrim : activePicked;
          const fromKwLow = (pendingProp.fromKeyword ?? '').trim().toLowerCase();
          const effKwLow = effectiveKw.trim().toLowerCase();
          const isRealModify =
            pendingProp.op === 'modify' && (!fromKwLow || effKwLow === fromKwLow);
          const effectiveReasonText = isRealModify
            ? pendingProp.reasonText
            : pendingProp.kind === 'account'
              ? `文字里含「${effectiveKw}」时默认用 ${pendingProp.targetName} 付款`
              : `名字里含「${effectiveKw}」的都归到 ${pendingProp.targetName}`;
          const customPreview =
            editingKw && customTrim
              ? pendingProp.kind === 'account'
                ? replayAccount(customTrim, pendingProp.targetId, state.txns)
                : replay(
                    customTrim,
                    pendingProp.targetId,
                    state.txns,
                    catMap.get(pendingProp.targetId)?.kind
                  )
              : null;
          const invalidCustomKw = editingKw && customTrim.length < 2;

          return (
          <FadeSlideIn enabled distance={8} durationMs={240} style={{ marginTop: 12 }}>
            <GlassCard radius={20} padding={14}>
              {/* 头部：左侧圆角方徽章 + 两行标题；右侧语义胶囊与换一条按钮水平居中对齐 */}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 11,
                    backgroundColor: isRealModify ? '#AF52DE1F' : t.accent + '1C',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Ionicons
                    name={isRealModify ? 'git-branch-outline' : 'bulb-outline'}
                    size={16}
                    color={isRealModify ? '#AF52DE' : t.accent}
                  />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontSize: 13.5, fontWeight: '700', color: t.text }}>
                    发现一条规律
                  </Text>
                  <Text style={{ fontSize: 10.5, color: t.text3, marginTop: 1.5 }}>
                    自动学习
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View
                    style={{
                      paddingHorizontal: 8,
                      paddingVertical: 3.5,
                      borderRadius: 99,
                      backgroundColor: isRealModify ? '#AF52DE1A' : t.accent + '1A',
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 10.5,
                        fontWeight: '700',
                        color: isRealModify ? '#AF52DE' : t.accent,
                      }}
                    >
                      {isRealModify ? '迁移优化' : '新增规则'}
                    </Text>
                  </View>
                  {pendingQueue.length > 1 ? (
                    <SpringPressable
                      onPress={() => setPropIdx((i) => (i + 1) % pendingQueue.length)}
                      hitSlop={6}
                      scaleTo={0.94}
                    >
                      <View
                        style={{
                          paddingHorizontal: 8,
                          paddingVertical: 3.5,
                          borderRadius: 99,
                          backgroundColor: t.fill,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 10.5,
                            color: t.text2,
                            fontWeight: '600',
                            fontVariant: ['tabular-nums'],
                          }}
                        >
                          {safePropIdx + 1}/{pendingQueue.length} 换一条
                        </Text>
                      </View>
                    </SpringPressable>
                  ) : null}
                </View>
              </View>

              <SlideFadeView triggerKey={pendingProp.id} direction="right" distance={14}>
                <Text style={{ fontSize: 12, color: t.text2, lineHeight: 17.5, marginTop: 9 }}>
                  {effectiveReasonText}
                </Text>

                {/* 迁移对比块：仅当所选词与旧规则确实为同一关键词时才展示迁移对比 */}
                {isRealModify && (pendingProp.fromKeyword || pendingProp.fromTargetName) ? (
                  <View
                    style={{
                      marginTop: 9,
                      paddingHorizontal: 10,
                      paddingVertical: 8,
                      borderRadius: 12,
                      backgroundColor: '#AF52DE12',
                    }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <View
                        style={{
                          paddingHorizontal: 6,
                          paddingVertical: 1.5,
                          borderRadius: 6,
                          backgroundColor: t.surface,
                        }}
                      >
                        <Text style={{ fontSize: 10, fontWeight: '600', color: t.text3 }}>
                          原规则
                        </Text>
                      </View>
                      <Text numberOfLines={1} style={{ fontSize: 11.5, color: t.text2, flex: 1 }}>
                        「{pendingProp.fromKeyword ?? pendingProp.keyword}」→{' '}
                        {pendingProp.fromTargetName ?? '原去向'}
                      </Text>
                    </View>
                    <View
                      style={{
                        width: 1,
                        height: 8,
                        backgroundColor: '#AF52DE45',
                        marginLeft: 20,
                        marginVertical: 2,
                      }}
                    />
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <View
                        style={{
                          paddingHorizontal: 6,
                          paddingVertical: 1.5,
                          borderRadius: 6,
                          backgroundColor: '#AF52DE',
                        }}
                      >
                        <Text style={{ fontSize: 10, fontWeight: '700', color: '#fff' }}>
                          迁移至
                        </Text>
                      </View>
                      <Text
                        numberOfLines={1}
                        style={{ fontSize: 11.5, fontWeight: '700', color: '#AF52DE', flex: 1 }}
                      >
                        {pendingProp.targetName}
                      </Text>
                    </View>
                  </View>
                ) : null}

                {/* 展开推理依据（平滑旋转箭头） */}
                {pendingProp.thinking && pendingProp.thinking.length > 0 ? (
                  <View style={{ marginTop: 8 }}>
                    <Pressable
                      onPress={() => setThinkingOpen((v) => !v)}
                      hitSlop={6}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' }}
                    >
                      <Text style={{ fontSize: 11.5, fontWeight: '600', color: t.accent }}>
                        {thinkingOpen ? '收起推理依据' : '查看推理依据'}
                      </Text>
                      <AnimatedRotateChevron open={thinkingOpen} size={12.5} color={t.accent} />
                    </Pressable>
                    {thinkingOpen ? (
                      <FadeSlideIn enabled distance={5} durationMs={180}>
                        <Text
                          style={{
                            fontSize: 11,
                            color: t.text2,
                            lineHeight: 17,
                            marginTop: 6,
                            padding: 9,
                            borderRadius: 11,
                            backgroundColor: t.fill,
                          }}
                        >
                          {pendingProp.thinking.join('\n')}
                        </Text>
                      </FadeSlideIn>
                    ) : null}
                  </View>
                ) : null}

                {/* 可选切词方案 + 自定义关键词 + VIP AI 拓词 */}
                <>
                      <View style={{ marginTop: 10, gap: 6 }}>
                        <View
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                          }}
                        >
                          <Text style={{ fontSize: 11, color: t.text3 }}>
                            选择匹配关键词
                          </Text>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                            <SpringPressable
                              onPress={() => {
                                setEditingKw((v) => {
                                  const next = !v;
                                  if (next && !customKw) setCustomKw(picked || pendingProp.keyword);
                                  return next;
                                });
                              }}
                              hitSlop={6}
                              scaleTo={0.94}
                            >
                              <Text style={{ fontSize: 11, fontWeight: '600', color: t.text2 }}>
                                {editingKw ? '用候选词' : '手动改词'}
                              </Text>
                            </SpringPressable>

                            <SpringPressable
                              onPress={enrichCurrentProposalWithAi}
                              disabled={aiBusyId === pendingProp.id}
                              hitSlop={6}
                              scaleTo={0.94}
                            >
                              <View
                                style={{
                                  flexDirection: 'row',
                                  alignItems: 'center',
                                  gap: 4,
                                  paddingHorizontal: 8,
                                  paddingVertical: 2.5,
                                  borderRadius: 99,
                                  backgroundColor: t.accent + '16',
                                }}
                              >
                                {aiBusyId === pendingProp.id ? (
                                  <ThinkingDots color={t.accent} size={3.5} gap={2.5} />
                                ) : (
                                  <Ionicons
                                    name="sparkles-outline"
                                    size={11}
                                    color={t.accent}
                                  />
                                )}
                                <Text
                                  style={{
                                    fontSize: 10.5,
                                    fontWeight: '600',
                                    color: t.accent,
                                  }}
                                >
                                  {aiBusyId === pendingProp.id ? '生成中' : 'AI 拓词'}
                                </Text>
                              </View>
                            </SpringPressable>
                          </View>
                        </View>

                        {opts.map((o) => {
                          const on = !editingKw && activePicked === o.keyword;
                          return (
                            <SpringPressable
                              key={o.keyword}
                              scaleTo={0.982}
                              onPress={() => {
                                setEditingKw(false);
                                setPicked(o.keyword);
                              }}
                            >
                              <View
                                style={{
                                  flexDirection: 'row',
                                  alignItems: 'center',
                                  gap: 8,
                                  paddingHorizontal: 11,
                                  paddingVertical: 8.5,
                                  borderRadius: 13,
                                  backgroundColor: on ? t.accent + '16' : t.fill,
                                  borderWidth: 1,
                                  borderColor: on ? t.accent + '66' : 'transparent',
                                }}
                              >
                                <Ionicons
                                  name={on ? 'radio-button-on' : 'radio-button-off'}
                                  size={15}
                                  color={on ? t.accent : t.text3}
                                />
                                <View style={{ flex: 1 }}>
                                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                                    <Text
                                      numberOfLines={1}
                                      style={{
                                        fontSize: 13,
                                        fontWeight: on ? '700' : '500',
                                        color: on ? t.accent : t.text,
                                      }}
                                    >
                                      含「{o.keyword}」
                                    </Text>
                                    {o.source === 'ai' ? (
                                      <View
                                        style={{
                                          paddingHorizontal: 5.5,
                                          paddingVertical: 1,
                                          borderRadius: 99,
                                          backgroundColor: '#5B6CFF1C',
                                        }}
                                      >
                                        <Text
                                          style={{
                                            fontSize: 9.5,
                                            fontWeight: '700',
                                            color: '#5B6CFF',
                                          }}
                                        >
                                          AI 推荐
                                        </Text>
                                      </View>
                                    ) : null}
                                  </View>
                                  {o.note ? (
                                    <Text style={{ fontSize: 10, color: t.text3, marginTop: 1.5 }}>
                                      {o.note}
                                    </Text>
                                  ) : null}
                                </View>
                                <Text
                                  style={{
                                    fontSize: 10.5,
                                    color: o.newlyWrong > 0 ? '#FF9500' : t.text3,
                                    fontWeight: o.newlyWrong > 0 ? '600' : '500',
                                    fontVariant: ['tabular-nums'],
                                  }}
                                >
                                  {o.affected} 笔
                                  {o.newlyWrong > 0 ? ` · ${o.newlyWrong} 笔冲突` : ''}
                                </Text>
                              </View>
                            </SpringPressable>
                          );
                        })}

                        {editingKw ? (
                          <FadeSlideIn enabled distance={5} durationMs={180}>
                            <View
                              style={{
                                padding: 10,
                                borderRadius: 12,
                                backgroundColor: t.fill,
                                borderWidth: 1,
                                borderColor: t.accent + '80',
                                gap: 6,
                              }}
                            >
                              <TextInput
                                value={customKw}
                                onChangeText={setCustomKw}
                                placeholder="输入你想匹配的关键词"
                                placeholderTextColor={t.text3}
                                style={{ fontSize: 13.5, color: t.text, padding: 0 }}
                              />
                              {customTrim.length === 1 ? (
                                <Text style={{ fontSize: 10.5, color: '#FF9500' }}>
                                  关键词至少需要 2 个字
                                </Text>
                              ) : customPreview ? (
                                <Text style={{ fontSize: 10.5, color: t.text2 }}>
                                  实时测算：命中 {customPreview.affected} 笔
                                  {customPreview.newlyWrong > 0
                                    ? ` · ${customPreview.newlyWrong} 笔冲突`
                                    : ' · 无冲突'}
                                </Text>
                              ) : (
                                <Text style={{ fontSize: 10.5, color: t.text3 }}>
                                  关键词至少需要 2 个字
                                </Text>
                              )}
                            </View>
                          </FadeSlideIn>
                        ) : null}

                        {aiHint ? (
                          <Text style={{ fontSize: 10.5, color: t.accent }}>{aiHint}</Text>
                        ) : null}
                      </View>

                      {/* 操作按钮区：与当前所选关键词严格一致，不再出现跨词覆盖旧规则 */}
                      <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                        <SpringPressable
                          style={{ flex: 1.35 }}
                          scaleTo={0.96}
                          disabled={invalidCustomKw}
                          onPress={() =>
                            acceptProposal(pendingProp.id, effectiveKw, {
                              forceNew: !isRealModify,
                            })
                          }
                        >
                          <View
                            style={{
                              paddingVertical: 9.5,
                              borderRadius: 12,
                              alignItems: 'center',
                              backgroundColor: t.accent,
                              opacity: invalidCustomKw ? 0.4 : 1,
                            }}
                          >
                            <Text style={{ fontSize: 13, fontWeight: '600', color: '#fff' }}>
                              {isRealModify ? '确认迁移' : '启用规则'}
                            </Text>
                          </View>
                        </SpringPressable>

                        <SpringPressable
                          style={{ flex: 0.85 }}
                          scaleTo={0.96}
                          onPress={() => onCustomRule(effectiveKw, pendingProp.targetId)}
                        >
                          <View
                            style={{
                              paddingVertical: 9.5,
                              borderRadius: 12,
                              alignItems: 'center',
                              backgroundColor: t.fill,
                            }}
                          >
                            <Text style={{ fontSize: 12.5, fontWeight: '600', color: t.text2 }}>
                              改目标
                            </Text>
                          </View>
                        </SpringPressable>

                        <SpringPressable
                          style={{ flex: 0.7 }}
                          scaleTo={0.96}
                          onPress={() => rejectProposal(pendingProp.id)}
                        >
                          <View
                            style={{
                              paddingVertical: 9.5,
                              borderRadius: 12,
                              alignItems: 'center',
                              backgroundColor: t.fill,
                            }}
                          >
                            <Text style={{ fontSize: 12.5, color: t.text3 }}>忽略</Text>
                          </View>
                        </SpringPressable>
                      </View>
                </>
              </SlideFadeView>
            </GlassCard>
          </FadeSlideIn>
          );
        })() : null}

        {lastParseAppliedMsg ? (
          <FadeSlideIn enabled distance={6} durationMs={220} style={{ marginTop: 12 }}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                paddingHorizontal: 13,
                paddingVertical: 11,
                borderRadius: 16,
                backgroundColor: '#34C75916',
                borderWidth: 0.5,
                borderColor: '#34C75938',
              }}
            >
              <Ionicons name="checkmark-circle" size={17} color="#34C759" />
              <Text style={{ flex: 1, fontSize: 12, fontWeight: '600', color: t.text, lineHeight: 17 }}>
                {lastParseAppliedMsg}
              </Text>
              <SpringPressable onPress={clearParseAppliedMsg} hitSlop={8} scaleTo={0.9}>
                <Ionicons name="close" size={15.5} color={t.text3} />
              </SpringPressable>
            </View>
          </FadeSlideIn>
        ) : null}

        {parseEvolutionJob ? (
          <FadeSlideIn enabled distance={8} durationMs={240} style={{ marginTop: 12 }}>
            <GlassCard radius={20} padding={14}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 11,
                    backgroundColor:
                      parseEvolutionJob.status === 'failed' ? '#FF95001E' : '#5B6CFF1C',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {parseEvolutionJob.status === 'running' ? (
                    <ThinkingDots color="#5B6CFF" size={4.5} gap={3} />
                  ) : (
                    <Ionicons name="shield-checkmark-outline" size={16.5} color="#FF9500" />
                  )}
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <Text style={{ fontSize: 13.5, fontWeight: '700', color: t.text }}>
                      {parseEvolutionJob.status === 'running'
                        ? 'AI 正在诊断解析规则'
                        : '本次未修改原解析规则'}
                    </Text>
                    {parseEvolutionJob.status === 'running' ? (
                      <JobElapsedBadge startedAt={parseEvolutionJob.startedAt} />
                    ) : null}
                  </View>
                  <Text style={{ fontSize: 11.5, color: t.text2, marginTop: 2 }} numberOfLines={2}>
                    {parseEvolutionJob.status === 'running'
                      ? parseEvolutionJob.stage
                      : parseEvolutionJob.error || parseEvolutionJob.stage}
                  </Text>
                </View>
                <SpringPressable
                  onPress={
                    parseEvolutionJob.status === 'running'
                      ? cancelParseEvolution
                      : dismissParseEvolutionJob
                  }
                  hitSlop={8}
                  scaleTo={0.94}
                >
                  <View
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 5,
                      borderRadius: 99,
                      backgroundColor: t.fill,
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '600', color: t.text2 }}>
                      {parseEvolutionJob.status === 'running' ? '取消' : '知道了'}
                    </Text>
                  </View>
                </SpringPressable>
              </View>

              {parseEvolutionJob.status === 'running' ? (
                <ShimmerLine
                  color="#5B6CFF"
                  trackColor={t.fill}
                  height={2.5}
                  style={{ marginTop: 10 }}
                />
              ) : null}

              <View style={{ marginTop: 8 }}>
                <Pressable
                  onPress={() => setJobTraceOpen((v) => !v)}
                  hitSlop={6}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' }}
                >
                  <Text style={{ fontSize: 11.5, fontWeight: '600', color: '#5B6CFF' }}>
                    {jobTraceOpen ? '收起思考与校验过程' : '查看思考与校验过程'}
                  </Text>
                  <AnimatedRotateChevron open={jobTraceOpen} size={12.5} color="#5B6CFF" />
                </Pressable>

                {jobTraceOpen ? (
                  <FadeSlideIn enabled distance={5} durationMs={180}>
                    <View
                      style={{
                        marginTop: 7,
                        padding: 10,
                        borderRadius: 12,
                        backgroundColor: t.fill,
                        gap: 6,
                      }}
                    >
                      <Text style={{ fontSize: 10.5, color: t.text3 }}>
                        已参考本地解析规则：{parseEvolutionJob.consultedRulesCount} 条
                      </Text>
                      {parseEvolutionJob.diagnosticTrace.length > 0 ? (
                        <Text style={{ fontSize: 11, color: t.text2, lineHeight: 16 }}>
                          原解析轨迹：{parseEvolutionJob.diagnosticTrace.join('；')}
                        </Text>
                      ) : null}
                      {parseEvolutionJob.attemptLogs.length > 0 ? (
                        <View
                          style={{
                            paddingVertical: 7,
                            paddingHorizontal: 9,
                            borderRadius: 9,
                            backgroundColor: t.surface,
                            gap: 3,
                          }}
                        >
                          <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#5B6CFF' }}>
                            沙盒校验结果
                          </Text>
                          <Text style={{ fontSize: 11, color: t.text, lineHeight: 16 }}>
                            {parseEvolutionJob.attemptLogs.join('\n')}
                          </Text>
                        </View>
                      ) : null}
                      {parseEvolutionJob.thinkingStream ? (
                        <View style={{ gap: 3 }}>
                          <Text style={{ fontSize: 10.5, fontWeight: '600', color: t.text3 }}>
                            AI 思考过程（可上下滑动）
                          </Text>
                          <ScrollView
                            ref={thinkingScrollRef}
                            style={{ maxHeight: 132 }}
                            nestedScrollEnabled
                            showsVerticalScrollIndicator
                            onContentSizeChange={() =>
                              thinkingScrollRef.current?.scrollToEnd({ animated: false })
                            }
                          >
                            <Text style={{ fontSize: 11, color: t.text, lineHeight: 16 }}>
                              {parseEvolutionJob.thinkingStream.slice(-2000)}
                            </Text>
                          </ScrollView>
                        </View>
                      ) : null}
                    </View>
                  </FadeSlideIn>
                ) : null}
              </View>
            </GlassCard>
          </FadeSlideIn>
        ) : null}

        {pendingParseProp ? (
          <FadeSlideIn enabled distance={8} durationMs={240} style={{ marginTop: 12 }}>
            <GlassCard radius={20} padding={14}>
              {/* 头部：与自动学习提案卡完全对称的两行头 + 右侧平齐胶囊 */}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 11,
                    backgroundColor: '#5B6CFF1C',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Ionicons name="sparkles" size={15.5} color="#5B6CFF" />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text numberOfLines={1} style={{ fontSize: 13.5, fontWeight: '700', color: t.text }}>
                    解析规则进化提案
                    {pendingParseProp.extraRules?.length
                      ? `（${1 + pendingParseProp.extraRules.length} 条）`
                      : ''}
                  </Text>
                  <Text style={{ fontSize: 10.5, color: t.text3, marginTop: 1.5 }}>
                    智能解析引擎
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View
                    style={{
                      paddingHorizontal: 8,
                      paddingVertical: 3.5,
                      borderRadius: 99,
                      backgroundColor: '#5B6CFF1A',
                    }}
                  >
                    <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#5B6CFF' }}>
                      {pendingParseProp.origin === 'ai_evolved' ? 'AI 优化解析' : 'AI 新增解析'}
                    </Text>
                  </View>
                  {pendingQueue.length > 1 ? (
                    <SpringPressable
                      onPress={() => setPropIdx((i) => (i + 1) % pendingQueue.length)}
                      hitSlop={6}
                      scaleTo={0.94}
                    >
                      <View
                        style={{
                          paddingHorizontal: 8,
                          paddingVertical: 3.5,
                          borderRadius: 99,
                          backgroundColor: t.fill,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 10.5,
                            color: t.text2,
                            fontWeight: '600',
                            fontVariant: ['tabular-nums'],
                          }}
                        >
                          {safePropIdx + 1}/{pendingQueue.length} 换一条
                        </Text>
                      </View>
                    </SpringPressable>
                  ) : null}
                </View>
              </View>

              <SlideFadeView triggerKey={pendingParseProp.id} direction="right" distance={14}>
                <Text style={{ fontSize: 12, color: t.text2, lineHeight: 17.5, marginTop: 9 }}>
                  {pendingParseProp.rule.reason ?? pendingParseProp.rule.summary}
                </Text>

                {(() => {
                  const showDate = Boolean(
                    pendingParseProp.beforePreview.date &&
                      pendingParseProp.afterPreview.date &&
                      Math.abs(
                        pendingParseProp.beforePreview.date - pendingParseProp.afterPreview.date
                      ) >= 60_000
                  );
                  const checkedCount = pendingParseProp.historicalCheckedCount ?? 0;
                  const zeroHarm = pendingParseProp.regressionChangedCount === 0;
                  return (
                    <View
                      style={{
                        marginTop: 10,
                        padding: 11,
                        borderRadius: 14,
                        backgroundColor: t.fill,
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '700', color: t.text }}>
                        {describeParseRule(pendingParseProp.rule)}
                      </Text>
                      {(pendingParseProp.extraRules ?? []).map((er, idx) => (
                        <Text
                          key={idx}
                          style={{ fontSize: 11.5, fontWeight: '600', color: t.text2, marginTop: 3 }}
                        >
                          + {describeParseRule(er)}
                        </Text>
                      ))}

                      {/* 结构化 原识别 → 进化后 对比块 */}
                      <View
                        style={{
                          marginTop: 8,
                          padding: 9,
                          borderRadius: 11,
                          backgroundColor: t.surface,
                        }}
                      >
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <View
                            style={{
                              paddingHorizontal: 6,
                              paddingVertical: 1.5,
                              borderRadius: 6,
                              backgroundColor: t.fill,
                            }}
                          >
                            <Text style={{ fontSize: 10, fontWeight: '600', color: t.text3 }}>
                              原识别
                            </Text>
                          </View>
                          <Text
                            numberOfLines={1}
                            style={{
                              fontSize: 11.5,
                              color: t.text3,
                              textDecorationLine: 'line-through',
                              flex: 1,
                            }}
                          >
                            {formatParsePreview(pendingParseProp.beforePreview, showDate)}
                          </Text>
                        </View>
                        <View
                          style={{
                            width: 1,
                            height: 8,
                            backgroundColor: t.hair,
                            marginLeft: 20,
                            marginVertical: 2,
                          }}
                        />
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <View
                            style={{
                              paddingHorizontal: 6,
                              paddingVertical: 1.5,
                              borderRadius: 6,
                              backgroundColor: '#34C7591A',
                            }}
                          >
                            <Text style={{ fontSize: 10, fontWeight: '700', color: '#34C759' }}>
                              进化后
                            </Text>
                          </View>
                          <Text
                            numberOfLines={1}
                            style={{ fontSize: 12, fontWeight: '700', color: '#34C759', flex: 1 }}
                          >
                            {formatParsePreview(pendingParseProp.afterPreview, showDate)}
                          </Text>
                        </View>
                      </View>

                      {/* 绿盾沙盒验真条 */}
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          gap: 5,
                          marginTop: 8,
                        }}
                      >
                        <Ionicons
                          name={zeroHarm ? 'shield-checkmark' : 'alert-circle'}
                          size={12.5}
                          color={zeroHarm ? '#34C759' : '#FF9500'}
                        />
                        <Text
                          style={{
                            fontSize: 10.5,
                            fontWeight: '700',
                            color: zeroHarm ? '#34C759' : '#FF9500',
                          }}
                        >
                          {zeroHarm
                            ? '沙盒零误伤'
                            : `影响历史 ${pendingParseProp.regressionChangedCount} 笔`}
                        </Text>
                        <Text style={{ fontSize: 10.5, color: t.text3 }}>·</Text>
                        <Text
                          style={{
                            fontSize: 10.5,
                            color: t.text2,
                            fontVariant: ['tabular-nums'],
                          }}
                        >
                          已回放 {checkedCount} 笔历史账单
                        </Text>
                        {(pendingParseProp.bonusFixedCount ?? 0) > 0 ? (
                          <>
                            <Text style={{ fontSize: 10.5, color: t.text3 }}>·</Text>
                            <Text style={{ fontSize: 10.5, fontWeight: '600', color: t.accent }}>
                              顺带修好 {pendingParseProp.bonusFixedCount} 笔
                            </Text>
                          </>
                        ) : null}
                      </View>
                    </View>
                  );
                })()}

                {pendingParseProp.thinkingText || pendingParseProp.diagnosticTrace?.length ? (
                  <View style={{ marginTop: 8 }}>
                    <Pressable
                      onPress={() => setParseThinkingOpen((v) => !v)}
                      hitSlop={6}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' }}
                    >
                      <Text style={{ fontSize: 11.5, fontWeight: '600', color: '#5B6CFF' }}>
                        {parseThinkingOpen ? '收起 AI 思考与诊断依据' : '查看 AI 思考与诊断依据'}
                      </Text>
                      <AnimatedRotateChevron open={parseThinkingOpen} size={12.5} color="#5B6CFF" />
                    </Pressable>
                    {parseThinkingOpen ? (
                      <FadeSlideIn enabled distance={5} durationMs={180}>
                        <View
                          style={{
                            marginTop: 6,
                            padding: 9,
                            borderRadius: 11,
                            backgroundColor: t.fill,
                            gap: 5,
                          }}
                        >
                          {pendingParseProp.diagnosticTrace?.length ? (
                            <Text style={{ fontSize: 10.5, color: t.text3, lineHeight: 15 }}>
                              原判定轨迹：{pendingParseProp.diagnosticTrace.join('；')}
                            </Text>
                          ) : null}
                          {pendingParseProp.thinkingText ? (
                            <Text style={{ fontSize: 11, color: t.text2, lineHeight: 16 }}>
                              {pendingParseProp.thinkingText}
                            </Text>
                          ) : null}
                        </View>
                      </FadeSlideIn>
                    ) : null}
                  </View>
                ) : null}

                <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                  <SpringPressable
                    style={{ flex: 1.25 }}
                    scaleTo={0.96}
                    onPress={() => acceptParseProposal(pendingParseProp.id)}
                  >
                    <View
                      style={{
                        paddingVertical: 9.5,
                        borderRadius: 12,
                        alignItems: 'center',
                        backgroundColor: '#5B6CFF',
                      }}
                    >
                      <Text style={{ fontSize: 13, fontWeight: '600', color: '#fff' }}>
                        确认并应用
                      </Text>
                    </View>
                  </SpringPressable>
                  <SpringPressable
                    style={{ flex: 0.75 }}
                    scaleTo={0.96}
                    onPress={() => rejectParseProposal(pendingParseProp.id)}
                  >
                    <View
                      style={{
                        paddingVertical: 9.5,
                        borderRadius: 12,
                        alignItems: 'center',
                        backgroundColor: t.fill,
                      }}
                    >
                      <Text style={{ fontSize: 12.5, color: t.text3 }}>暂不启用</Text>
                    </View>
                  </SpringPressable>
                </View>
              </SlideFadeView>
            </GlassCard>
          </FadeSlideIn>
        ) : null}
    </>
  );

  const stickyMonthShort = `${new Date(anchor).getMonth() + 1}月`;
  const stickyAmountText =
    mode === 'flow'
      ? hideAmounts
        ? '支出 ****'
        : `支出 ${moneySymbol(monthExpense)}`
      : budget <= 0
        ? '未设预算'
        : hideAmounts
          ? '余预算 ****'
          : remaining < 0
            ? `已超支 ${moneySymbol(Math.abs(remaining))}`
            : `余预算 ${moneySymbol(remaining)}`;

  const listContentStyle = useMemo(
    () => ({
      paddingHorizontal: 20,
      paddingTop: insets.top + 8,
      paddingBottom: 112,
    }),
    [insets.top]
  );

  const listEmpty = useMemo(
    () => (
      <View style={{ alignItems: 'center', paddingVertical: 52 }}>
        <View
          style={{
            width: 56,
            height: 56,
            borderRadius: 28,
            backgroundColor: t.fill,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Ionicons name="receipt-outline" size={26} color={t.text3} />
        </View>
        <Text style={{ color: t.text2, fontSize: 14, fontWeight: '500', marginTop: 12 }}>
          这个月还没有记录
        </Text>
        <SpringPressable
          onPress={() => openAdd({ initialDate: isCurrentMonth ? Date.now() : anchor })}
          style={{ marginTop: 14 }}
          scaleTo={0.95}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
              paddingHorizontal: 14,
              paddingVertical: 8,
              borderRadius: 99,
              backgroundColor: accent + '16',
            }}
          >
            <Ionicons name="add" size={15} color={accent} />
            <Text style={{ fontSize: 12.5, fontWeight: '600', color: accent }}>记一笔</Text>
          </View>
        </SpringPressable>
      </View>
    ),
    [t.fill, t.text2, t.text3, openAdd, isCurrentMonth, anchor]
  );

  const closeEditing = useCallback(() => setEditing(null), []);
  const closeReview = useCallback(() => setShowReview(false), []);
  const closeBatchClassify = useCallback(() => setShowBatchClassify(false), []);
  const closeStats = useCallback(() => setShowStats(false), []);
  const closeBudget = useCallback(() => setShowBudget(false), []);
  const closeAssets = useCallback(() => setShowAssets(false), []);
  const closeSearch = useCallback(() => setShowSearch(false), []);
  const closeCalendar = useCallback(() => setShowCalendar(false), []);
  const closeMonth = useCallback(() => setShowMonth(false), []);
  const handleQuickAddDate = useCallback(
    (dateTs: number) => openAdd({ initialDate: dateTs }),
    [openAdd]
  );
  const handlePickMonth = useCallback(
    (ts: number) => {
      if (!isSameMonth(ts, anchor)) {
        monthSwitchAtRef.current = Date.now();
        setMonthAnimKey((k) => k + 1);
        stickyVisibleRef.current = false;
        stickyPillRef.current?.setVisible(false);
        flatListRef.current?.scrollToOffset({ offset: 0, animated: false });
      }
      setAnchor(ts);
      setShowMonth(false);
    },
    [anchor]
  );

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        ref={flatListRef}
        data={groups}
        keyExtractor={keyExtractor}
        renderItem={renderGroupItem}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={listEmpty}
        onScroll={handleListScroll}
        scrollEventThrottle={32}
        onScrollBeginDrag={closeSwipeRows}
        initialNumToRender={6}
        maxToRenderPerBatch={8}
        updateCellsBatchingPeriod={40}
        windowSize={7}
        directionalLockEnabled
        contentContainerStyle={listContentStyle}
        showsVerticalScrollIndicator={false}
      />

      {/* 滚动联动素雅实底吸顶摘要微胶囊（静止零打扰，滚过主卡优雅降下，点击一键回顶） */}
      <HomeStickyPill
        ref={stickyPillRef}
        topInset={insets.top}
        monthShort={stickyMonthShort}
        amountText={stickyAmountText}
        theme={t}
        onPressTop={handleScrollToTop}
      />

      <EditTxnSheet txn={editing} onClose={closeEditing} />
      <PendingReview visible={showReview} onClose={closeReview} />
      <BatchClassifySheet visible={showBatchClassify} onClose={closeBatchClassify} />

      <StatsScreen visible={showStats} onClose={closeStats} />
      <BudgetSheet visible={showBudget} anchor={anchor} onClose={closeBudget} />
      <AssetsSheet visible={showAssets} onClose={closeAssets} />
      <HomeSearchSheet
        visible={showSearch}
        initialFlagFilter={searchFlagFilter}
        onClose={closeSearch}
      />
      <CalendarSheet
        visible={showCalendar}
        initialAnchor={anchor}
        onClose={closeCalendar}
        onQuickAddDate={handleQuickAddDate}
      />
      <MonthPickerSheet
        visible={showMonth}
        anchor={anchor}
        onPick={handlePickMonth}
        onClose={closeMonth}
      />
    </View>
  );
}

function formatParsePreview(
  p: ParseProposal['beforePreview'],
  showDate = false
) {
  const dirLabel =
    p.direction === 'income' ? '收入' : p.direction === 'transfer' ? '互转' : '支出';
  const amt = typeof p.amount === 'number' ? `¥${p.amount.toFixed(2)}` : '未识别金额';
  const acc = p.accountName ? ` · ${p.accountName}` : '';
  let dateStr = '';
  if (showDate && p.date) {
    const d = new Date(p.date);
    const pad = (n: number) => String(n).padStart(2, '0');
    dateStr = ` · ${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(
      d.getMinutes()
    )}`;
  }
  return `${p.merchant || '空'} · ${amt} (${dirLabel})${acc}${dateStr}`;
}

function AnimatedHeroAmount({
  target,
  hideAmounts,
  intColor,
  subColor,
}: {
  target: number;
  hideAmounts: boolean;
  intColor: string;
  subColor: string;
}) {
  const animated = useAnimatedNumber(target, 320, !hideAmounts);
  const parts = splitMoney(animated);

  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', marginTop: 10 }}>
      {hideAmounts ? (
        <Text
          style={{
            fontSize: 42,
            fontWeight: '700',
            color: intColor,
            letterSpacing: 2,
          }}
        >
          ****
        </Text>
      ) : (
        <>
          <Text style={{ fontSize: 24, color: subColor, fontWeight: '500', marginRight: 2 }}>
            ¥
          </Text>
          <Text
            style={{
              fontSize: 46,
              fontWeight: '700',
              color: intColor,
              letterSpacing: -1.5,
              fontVariant: ['tabular-nums'],
            }}
          >
            {parts.int}
          </Text>
          <Text
            style={{
              fontSize: 22,
              fontWeight: '600',
              color: subColor,
              fontVariant: ['tabular-nums'],
            }}
          >
            .{parts.dec}
          </Text>
        </>
      )}
    </View>
  );
}

function MiniStat({
  label,
  value,
  color,
}: {
  label: string;
  value: string;
  color: string;
}) {
  const t = useTheme();
  return (
    <View>
      <Text style={{ fontSize: 10.5, color: t.text3 }}>{label}</Text>
      <Text
        style={{
          fontSize: 15,
          fontWeight: '700',
          color,
          marginTop: 2,
          fontVariant: ['tabular-nums'],
        }}
      >
        {value}
      </Text>
    </View>
  );
}

const homeStyles = StyleSheet.create({
  rowHairline: {
    marginLeft: 56,
    marginRight: 12,
  },
  txnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  txnCenter: {
    flex: 1,
    minWidth: 0,
  },
  txnTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  txnMerchant: {
    fontSize: 14.5,
    flexShrink: 1,
  },
  badgePending: {
    backgroundColor: '#FF950022',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  badgePendingText: {
    fontSize: 9.5,
    fontWeight: '600',
    color: '#FF9500',
  },
  badgeDone: {
    backgroundColor: '#2FBF7122',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  badgeDoneText: {
    fontSize: 9.5,
    fontWeight: '600',
    color: '#2FBF71',
  },
  badgeExcluded: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  badgeExcludedText: {
    fontSize: 9.5,
  },
  txnMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 2,
  },
  txnMetaText: {
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  txnAmount: {
    fontSize: 15,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  dayGroupWrap: {
    marginTop: 22,
  },
  dayGroupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 6,
    paddingBottom: 9,
  },
  dayGroupLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  dayGroupTitle: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  dayGroupCount: {
    fontSize: 12.5,
    fontVariant: ['tabular-nums'],
  },
  dayGroupSummary: {
    flexShrink: 1,
    textAlign: 'right',
    fontSize: 11.5,
    fontVariant: ['tabular-nums'],
  },
  jobElapsedPill: {
    paddingHorizontal: 7,
    paddingVertical: 1.5,
    borderRadius: 99,
    backgroundColor: '#5B6CFF18',
  },
  jobElapsedText: {
    fontSize: 10,
    color: '#5B6CFF',
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  stickyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingLeft: 13,
    paddingRight: 11,
    paddingVertical: 7,
    borderRadius: 99,
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: '#000',
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  stickyMonth: {
    fontSize: 12,
    fontWeight: '700',
  },
  stickyDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
  },
  stickyAmount: {
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
});
