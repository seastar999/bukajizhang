import React, { useCallback, useDeferredValue, useMemo, useState } from 'react';
import {
  FlatList,
  LayoutAnimation,
  Modal,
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
import {
  accent,
  income as incomeColor,
  money,
  moneySymbol,
  useTheme,
} from '../theme';
import { GlassCard, Hairline, IconBadge } from '../components/Glass';
import { RollingMoney, SpringPressable } from '../components/Motion';
import { accountLabel } from '../accountLabel';
import { EditTxnSheet } from '../components/EditTxnSheet';
import { isTxnCountedInStats } from '../domain/ledger';
import { Account, Category, Direction, Txn } from '../types';

type TimePreset =
  | 'all'
  | 'today'
  | 'yesterday'
  | 'this_week'
  | 'last_week'
  | 'recent_7d'
  | 'recent_30d'
  | 'this_month'
  | 'last_month'
  | 'this_quarter'
  | 'recent_3m'
  | 'recent_6m'
  | 'this_year'
  | 'last_year'
  | 'custom';
type FlagFilter = 'all' | 'reimburse_pending' | 'reimburse_done' | 'excluded';

const TIME_PRESET_OPTIONS: Array<[TimePreset, string]> = [
  ['all', '全部时间'],
  ['today', '今天'],
  ['yesterday', '昨天'],
  ['this_week', '本周'],
  ['last_week', '上周'],
  ['recent_7d', '近7天'],
  ['recent_30d', '近30天'],
  ['this_month', '本月'],
  ['last_month', '上月'],
  ['this_quarter', '本季度'],
  ['recent_3m', '近3月'],
  ['recent_6m', '近半年'],
  ['this_year', '今年'],
  ['last_year', '去年'],
  ['custom', '自定义…'],
];

function fmtYmd(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function parseYmd(raw: string, endOfDay = false): number | null {
  const m = raw.trim().match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (!m) return null;
  const y = parseInt(m[1], 10);
  const mo = parseInt(m[2], 10);
  const da = parseInt(m[3], 10);
  if (mo < 1 || mo > 12 || da < 1 || da > 31) return null;
  const d = endOfDay
    ? new Date(y, mo - 1, da, 23, 59, 59, 999)
    : new Date(y, mo - 1, da, 0, 0, 0, 0);
  if (d.getFullYear() !== y || d.getMonth() !== mo - 1 || d.getDate() !== da) return null;
  return d.getTime();
}

function timeRangeOfPreset(
  preset: TimePreset,
  customStartStr: string,
  customEndStr: string
): { start: number; end: number } | null {
  if (preset === 'all') return null;
  const now = new Date();
  const DAY = 86_400_000;
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0).getTime();
  const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).getTime();

  if (preset === 'today') return { start: todayStart, end: todayEnd };
  if (preset === 'yesterday') {
    const s = todayStart - DAY;
    return { start: s, end: todayStart - 1 };
  }
  const dowMon0 = (now.getDay() + 6) % 7;
  const thisWeekStart = todayStart - dowMon0 * DAY;
  if (preset === 'this_week') return { start: thisWeekStart, end: todayEnd };
  if (preset === 'last_week') {
    return { start: thisWeekStart - 7 * DAY, end: thisWeekStart - 1 };
  }
  if (preset === 'recent_7d') return { start: todayStart - 6 * DAY, end: todayEnd };
  if (preset === 'recent_30d') return { start: todayStart - 29 * DAY, end: todayEnd };
  if (preset === 'this_month') {
    return { start: new Date(now.getFullYear(), now.getMonth(), 1).getTime(), end: todayEnd };
  }
  if (preset === 'last_month') {
    return {
      start: new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime(),
      end: new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999).getTime(),
    };
  }
  if (preset === 'this_quarter') {
    const qStartMonth = Math.floor(now.getMonth() / 3) * 3;
    return { start: new Date(now.getFullYear(), qStartMonth, 1).getTime(), end: todayEnd };
  }
  if (preset === 'recent_3m') {
    return { start: new Date(now.getFullYear(), now.getMonth() - 2, 1).getTime(), end: todayEnd };
  }
  if (preset === 'recent_6m') {
    return { start: new Date(now.getFullYear(), now.getMonth() - 5, 1).getTime(), end: todayEnd };
  }
  if (preset === 'this_year') {
    return { start: new Date(now.getFullYear(), 0, 1).getTime(), end: todayEnd };
  }
  if (preset === 'last_year') {
    return {
      start: new Date(now.getFullYear() - 1, 0, 1, 0, 0, 0, 0).getTime(),
      end: new Date(now.getFullYear() - 1, 11, 31, 23, 59, 59, 999).getTime(),
    };
  }
  // custom（若用户起止日期写反，按整天 00:00:00 ~ 23:59:59 重新对齐，避免丢失首尾当天账单）
  const s = parseYmd(customStartStr, false);
  const e = parseYmd(customEndStr, true);
  if (s === null && e === null) return null;
  if (s !== null && e !== null && s > e) {
    const fixedStart = parseYmd(customEndStr, false) ?? e;
    const fixedEnd = parseYmd(customStartStr, true) ?? s;
    return { start: fixedStart, end: fixedEnd };
  }
  return { start: s ?? 0, end: e ?? Number.MAX_SAFE_INTEGER };
}

function fmtDateShort(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const HomeSearchSheet = React.memo(function HomeSearchSheet({
  visible,
  initialFlagFilter = 'all',
  onClose,
}: {
  visible: boolean;
  initialFlagFilter?: FlagFilter;
  onClose: () => void;
}) {
  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      {visible ? (
        <HomeSearchContent initialFlagFilter={initialFlagFilter} onClose={onClose} />
      ) : null}
    </Modal>
  );
});

const SearchResultRow = React.memo(function SearchResultRow({
  item,
  cat,
  acc,
  isFirst,
  isLast,
  theme,
  onPress,
}: {
  item: Txn;
  cat?: Category;
  acc?: Account;
  isFirst: boolean;
  isLast: boolean;
  theme: ReturnType<typeof useTheme>;
  onPress: (txn: Txn) => void;
}) {
  const isIncome = item.direction === 'income';
  const isTransfer = item.direction === 'transfer';
  const excluded = !isTxnCountedInStats(item);
  const handlePress = useCallback(() => onPress(item), [onPress, item]);

  return (
    <View
      style={[
        searchStyles.rowContainer,
        {
          backgroundColor: theme.surface,
          borderTopLeftRadius: isFirst ? 18 : 0,
          borderTopRightRadius: isFirst ? 18 : 0,
          borderBottomLeftRadius: isLast ? 18 : 0,
          borderBottomRightRadius: isLast ? 18 : 0,
        },
      ]}
    >
      {isFirst ? null : <Hairline style={searchStyles.hairline} />}
      <SpringPressable onPress={handlePress} scaleTo={0.98}>
        <View style={[searchStyles.rowInner, excluded ? searchStyles.rowExcluded : null]}>
          <IconBadge
            name={cat?.icon ?? (isTransfer ? 'swap-horizontal' : 'help-circle')}
            color={cat?.color ?? (isIncome ? incomeColor : isTransfer ? accent : theme.text3)}
            size={34}
          />
          <View style={searchStyles.rowCenter}>
            <View style={searchStyles.titleRow}>
              <Text numberOfLines={1} style={[searchStyles.merchant, { color: theme.text }]}>
                {item.merchant}
              </Text>
              {item.reimburseStatus === 'pending' ? (
                <View style={searchStyles.badgePending}>
                  <Text style={searchStyles.badgePendingText}>待报销</Text>
                </View>
              ) : item.reimburseStatus === 'done' ? (
                <View style={searchStyles.badgeDone}>
                  <Text style={searchStyles.badgeDoneText}>已报销</Text>
                </View>
              ) : null}
              {excluded ? (
                <View style={[searchStyles.badgeExcluded, { backgroundColor: theme.fill }]}>
                  <Text style={[searchStyles.badgeExcludedText, { color: theme.text3 }]}>不计入</Text>
                </View>
              ) : null}
            </View>
            <Text numberOfLines={1} style={[searchStyles.meta, { color: theme.text3 }]}>
              {fmtDateShort(item.date)}
              {acc ? ` · ${accountLabel(acc)}` : ''}
              {cat ? ` · ${cat.name}` : isTransfer ? ' · 互转' : ''}
              {item.note ? ` · ${item.note}` : ''}
            </Text>
          </View>
          <Text
            style={[
              searchStyles.amount,
              { color: isIncome ? incomeColor : excluded ? theme.text3 : theme.text },
            ]}
          >
            {(isIncome ? '+' : isTransfer ? '' : '−') + money(item.amount)}
          </Text>
        </View>
      </SpringPressable>
    </View>
  );
});

function HomeSearchContent({
  initialFlagFilter,
  onClose,
}: {
  initialFlagFilter: FlagFilter;
  onClose: () => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { state } = useStore();

  const [query, setQuery] = useState('');
  const [dirFilter, setDirFilter] = useState<'all' | Direction>('all');
  const [flagFilter, setFlagFilter] = useState<FlagFilter>(initialFlagFilter);
  const [timePreset, setTimePreset] = useState<TimePreset>('all');
  const [customStart, setCustomStart] = useState(() => {
    const n = new Date();
    return fmtYmd(new Date(n.getFullYear(), n.getMonth(), 1));
  });
  const [customEnd, setCustomEnd] = useState(() => fmtYmd(new Date()));
  const [rootCatId, setRootCatId] = useState<string | null>(null);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [minAmt, setMinAmt] = useState('');
  const [maxAmt, setMaxAmt] = useState('');
  const deferredQuery = useDeferredValue(query);
  const deferredMinAmt = useDeferredValue(minAmt);
  const deferredMaxAmt = useDeferredValue(maxAmt);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [editing, setEditing] = useState<Txn | null>(null);

  const catMap = useMemo(
    () => new Map(state.categories.map((c) => [c.id, c])),
    [state.categories]
  );
  const accMap = useMemo(
    () => new Map(state.accounts.map((a) => [a.id, a])),
    [state.accounts]
  );
  const rootCats = useMemo(
    () =>
      state.categories
        .filter((c) => !c.parentId && c.enabled)
        .filter((c) =>
          dirFilter === 'expense'
            ? c.kind === 'expense'
            : dirFilter === 'income'
              ? c.kind === 'income'
              : true
        ),
    [state.categories, dirFilter]
  );

  const selectedCatIds = useMemo(() => {
    if (!rootCatId) return null;
    const ids = new Set<string>([rootCatId]);
    for (const c of state.categories) {
      if (c.parentId === rootCatId) ids.add(c.id);
    }
    return ids;
  }, [rootCatId, state.categories]);

  const hasAdvancedActive =
    rootCatId !== null ||
    accountId !== null ||
    minAmt.trim().length > 0 ||
    maxAmt.trim().length > 0;

  const hasActiveFilters =
    query.trim().length > 0 ||
    dirFilter !== 'all' ||
    flagFilter !== 'all' ||
    timePreset !== 'all' ||
    hasAdvancedActive;

  const resetFilters = () => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setQuery('');
    setDirFilter('all');
    setFlagFilter('all');
    setTimePreset('all');
    setRootCatId(null);
    setAccountId(null);
    setMinAmt('');
    setMaxAmt('');
  };

  const results = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    const tr = timeRangeOfPreset(timePreset, customStart, customEnd);
    const minVal = deferredMinAmt.trim() ? Number(deferredMinAmt.replace(',', '.')) : NaN;
    const maxVal = deferredMaxAmt.trim() ? Number(deferredMaxAmt.replace(',', '.')) : NaN;

    return state.txns
      .filter((item) => {
        if (dirFilter !== 'all' && item.direction !== dirFilter) return false;
        if (flagFilter === 'reimburse_pending' && item.reimburseStatus !== 'pending') return false;
        if (flagFilter === 'reimburse_done' && item.reimburseStatus !== 'done') return false;
        if (flagFilter === 'excluded' && !item.excludeFromStats) return false;
        if (tr && (item.date < tr.start || item.date > tr.end)) return false;
        if (selectedCatIds && (!item.categoryId || !selectedCatIds.has(item.categoryId))) {
          return false;
        }
        if (accountId && item.accountId !== accountId && item.toAccountId !== accountId) {
          return false;
        }
        if (Number.isFinite(minVal) && item.amount < minVal) return false;
        if (Number.isFinite(maxVal) && item.amount > maxVal) return false;
        if (q) {
          const cat = item.categoryId ? catMap.get(item.categoryId) : undefined;
          const parentCat = cat?.parentId ? catMap.get(cat.parentId) : undefined;
          const accName = item.accountId ? accMap.get(item.accountId)?.name ?? '' : '';
          const toAccName = item.toAccountId ? accMap.get(item.toAccountId)?.name ?? '' : '';
          const hay = `${item.merchant} ${item.note ?? ''} ${cat?.name ?? ''} ${parentCat?.name ?? ''} ${accName} ${toAccName}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.date - a.date);
  }, [
    state.txns,
    deferredQuery,
    dirFilter,
    flagFilter,
    timePreset,
    customStart,
    customEnd,
    selectedCatIds,
    accountId,
    deferredMinAmt,
    deferredMaxAmt,
    catMap,
    accMap,
  ]);

  const listContentStyle = useMemo(
    () => ({
      paddingHorizontal: 16,
      paddingBottom: insets.bottom + 36,
      flexGrow: 1,
    }),
    [insets.bottom]
  );

  const keyExtractor = useCallback((item: Txn) => item.id, []);
  const handleCloseEdit = useCallback(() => setEditing(null), []);
  const renderResultItem = useCallback(
    ({ item, index }: { item: Txn; index: number }) => (
      <SearchResultRow
        item={item}
        cat={item.categoryId ? catMap.get(item.categoryId) : undefined}
        acc={item.accountId ? accMap.get(item.accountId) : undefined}
        isFirst={index === 0}
        isLast={index === results.length - 1}
        theme={t}
        onPress={setEditing}
      />
    ),
    [catMap, accMap, results.length, t]
  );

  const summary = useMemo(() => {
    let exp = 0;
    let inc = 0;
    let hasExcluded = false;
    for (const r of results) {
      if (!isTxnCountedInStats(r)) hasExcluded = true;
      if (r.direction === 'expense') exp += r.amount;
      else if (r.direction === 'income') inc += r.amount;
    }
    return { exp, inc, hasExcluded };
  }, [results]);

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      {/* 顶部标题 + 搜索栏 */}
      <View
        style={{
          paddingHorizontal: 18,
          paddingTop: 18,
          paddingBottom: 10,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ width: 56, alignItems: 'flex-start' }}>
            {hasActiveFilters ? (
              <Pressable onPress={resetFilters} hitSlop={8}>
                <Text style={{ fontSize: 14, color: t.text2 }}>重置</Text>
              </Pressable>
            ) : null}
          </View>
          <Text
            style={{
              flex: 1,
              textAlign: 'center',
              fontSize: 17.5,
              fontWeight: '700',
              color: t.text,
            }}
          >
            搜索与筛选账单
          </Text>
          <View style={{ width: 56, alignItems: 'flex-end' }}>
            <Pressable onPress={onClose} hitSlop={10}>
              <Text style={{ fontSize: 15, fontWeight: '600', color: t.accent }}>完成</Text>
            </Pressable>
          </View>
        </View>

        <View
          style={{
            marginTop: 12,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            backgroundColor: t.surface,
            borderRadius: 14,
            borderWidth: 0.5,
            borderColor: t.cardBorder,
            paddingHorizontal: 12,
            paddingVertical: 9,
          }}
        >
          <Ionicons name="search" size={16} color={t.text3} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="搜商户、备注、分类或账户..."
            placeholderTextColor={t.text3}
            returnKeyType="search"
            style={{ flex: 1, fontSize: 14.5, color: t.text, padding: 0 }}
          />
          {query.length > 0 ? (
            <Pressable onPress={() => setQuery('')} hitSlop={8}>
              <Ionicons name="close-circle" size={16} color={t.text3} />
            </Pressable>
          ) : null}
          <SpringPressable
            onPress={() => {
              LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
              setShowAdvanced((v) => !v);
            }}
            hitSlop={6}
            scaleTo={0.93}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 3,
                paddingHorizontal: 8,
                paddingVertical: 4,
                borderRadius: 99,
                backgroundColor: showAdvanced || hasAdvancedActive ? accent + '1E' : t.fill,
              }}
            >
              <Ionicons
                name="options-outline"
                size={13}
                color={showAdvanced || hasAdvancedActive ? accent : t.text2}
              />
              <Text
                style={{
                  fontSize: 11.5,
                  fontWeight: '600',
                  color: showAdvanced || hasAdvancedActive ? accent : t.text2,
                }}
              >
                筛选
              </Text>
              {hasAdvancedActive ? (
                <View
                  style={{
                    width: 5,
                    height: 5,
                    borderRadius: 2.5,
                    backgroundColor: accent,
                    marginLeft: 1,
                  }}
                />
              ) : null}
            </View>
          </SpringPressable>
        </View>

        {/* 第一行：方向 + 特殊标记 */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 6, paddingTop: 10 }}
        >
          {(
            [
              ['all', '全部方向'],
              ['expense', '支出'],
              ['income', '收入'],
              ['transfer', '互转'],
            ] as Array<['all' | Direction, string]>
          ).map(([k, label]) => {
            const on = dirFilter === k;
            return (
              <SpringPressable
                key={k}
                onPress={() => {
                  setDirFilter(k);
                  setRootCatId(null);
                }}
                scaleTo={0.93}
              >
                <View
                  style={{
                    paddingHorizontal: 11,
                    paddingVertical: 5,
                    borderRadius: 99,
                    backgroundColor: on ? t.accent : t.fill,
                  }}
                >
                  <Text style={{ fontSize: 12, fontWeight: on ? '600' : '400', color: on ? '#fff' : t.text2 }}>
                    {label}
                  </Text>
                </View>
              </SpringPressable>
            );
          })}

          {(
            [
              ['reimburse_pending', '待报销'],
              ['excluded', '不计入收支'],
            ] as Array<[FlagFilter, string]>
          ).map(([k, label]) => {
            const on = flagFilter === k;
            return (
              <SpringPressable
                key={k}
                onPress={() => setFlagFilter(on ? 'all' : k)}
                scaleTo={0.93}
              >
                <View
                  style={{
                    paddingHorizontal: 11,
                    paddingVertical: 5,
                    borderRadius: 99,
                    backgroundColor: on ? '#FF9500' : t.fill,
                  }}
                >
                  <Text style={{ fontSize: 12, fontWeight: on ? '600' : '400', color: on ? '#fff' : t.text2 }}>
                    {label}
                  </Text>
                </View>
              </SpringPressable>
            );
          })}
        </ScrollView>

        {/* 第二行：15 档丰富时间范围（含自定义起止日期） */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 6, paddingTop: 7 }}
        >
          {TIME_PRESET_OPTIONS.map(([k, label]) => {
            const on = timePreset === k;
            return (
              <SpringPressable
                key={k}
                onPress={() => {
                  if (k === 'custom' || timePreset === 'custom') {
                    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                  }
                  setTimePreset(k);
                }}
                scaleTo={0.93}
              >
                <View
                  style={{
                    paddingHorizontal: 11,
                    paddingVertical: 5,
                    borderRadius: 99,
                    backgroundColor: on ? t.text : t.fill,
                  }}
                >
                  <Text style={{ fontSize: 12, fontWeight: on ? '600' : '400', color: on ? t.bg : t.text2 }}>
                    {label}
                  </Text>
                </View>
              </SpringPressable>
            );
          })}
        </ScrollView>

        {/* 自定义起止日期输入行 */}
        {timePreset === 'custom' ? (
          <GlassCard radius={16} padding={12} style={{ marginTop: 9 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
              <Text style={{ fontSize: 11.5, color: t.text3 }}>自定义日期范围（YYYY-MM-DD）</Text>
              {(customStart.trim() && parseYmd(customStart, false) === null) ||
              (customEnd.trim() && parseYmd(customEnd, true) === null) ? (
                <Text style={{ fontSize: 10.5, color: '#FF9500' }}>格式如 2026-12-01</Text>
              ) : null}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <TextInput
                value={customStart}
                onChangeText={setCustomStart}
                placeholder="开始日期 2026-01-01"
                placeholderTextColor={t.text3}
                keyboardType="numbers-and-punctuation"
                style={{
                  flex: 1,
                  backgroundColor: t.fill,
                  borderRadius: 10,
                  paddingHorizontal: 10,
                  paddingVertical: 6.5,
                  fontSize: 13,
                  color: t.text,
                  fontVariant: ['tabular-nums'],
                }}
              />
              <Text style={{ color: t.text3 }}>—</Text>
              <TextInput
                value={customEnd}
                onChangeText={setCustomEnd}
                placeholder="结束日期 2026-12-31"
                placeholderTextColor={t.text3}
                keyboardType="numbers-and-punctuation"
                style={{
                  flex: 1,
                  backgroundColor: t.fill,
                  borderRadius: 10,
                  paddingHorizontal: 10,
                  paddingVertical: 6.5,
                  fontSize: 13,
                  color: t.text,
                  fontVariant: ['tabular-nums'],
                }}
              />
            </View>
          </GlassCard>
        ) : null}

        {/* 展开高级筛选：金额区间 + 分类 + 账户 */}
        {showAdvanced ? (
          <GlassCard radius={16} padding={12} style={{ marginTop: 10 }}>
            <Text style={{ fontSize: 11.5, color: t.text3, marginBottom: 6 }}>金额范围（元）</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <TextInput
                value={minAmt}
                onChangeText={setMinAmt}
                placeholder="最低金额"
                placeholderTextColor={t.text3}
                keyboardType="decimal-pad"
                style={{
                  flex: 1,
                  backgroundColor: t.fill,
                  borderRadius: 10,
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                  fontSize: 13,
                  color: t.text,
                }}
              />
              <Text style={{ color: t.text3 }}>—</Text>
              <TextInput
                value={maxAmt}
                onChangeText={setMaxAmt}
                placeholder="最高金额"
                placeholderTextColor={t.text3}
                keyboardType="decimal-pad"
                style={{
                  flex: 1,
                  backgroundColor: t.fill,
                  borderRadius: 10,
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                  fontSize: 13,
                  color: t.text,
                }}
              />
            </View>

            <Text style={{ fontSize: 11.5, color: t.text3, marginTop: 10, marginBottom: 6 }}>按大类</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {rootCats.map((c) => {
                const on = rootCatId === c.id;
                return (
                  <Pressable
                    key={c.id}
                    onPress={() => setRootCatId(on ? null : c.id)}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 4.5,
                      borderRadius: 99,
                      backgroundColor: on ? c.color : t.fill,
                    }}
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: on ? '600' : '400', color: on ? '#fff' : t.text2 }}>
                      {c.name}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <Text style={{ fontSize: 11.5, color: t.text3, marginTop: 10, marginBottom: 6 }}>按账户</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {state.accounts.map((a) => {
                const on = accountId === a.id;
                return (
                  <Pressable
                    key={a.id}
                    onPress={() => setAccountId(on ? null : a.id)}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 4.5,
                      borderRadius: 99,
                      backgroundColor: on ? accent : t.fill,
                    }}
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: on ? '600' : '400', color: on ? '#fff' : t.text2 }}>
                      {accountLabel(a)}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </GlassCard>
        ) : null}

        {/* 实时汇总栏（平滑滚动金额 + 0 元隐藏统一设计语言） */}
        <View
          style={{
            marginTop: 10,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: 4,
          }}
        >
          <Text style={{ fontSize: 12, fontWeight: '600', color: t.text2 }}>
            共命中 {results.length} 笔
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {summary.inc > 0 ? (
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 3 }}>
                <Text style={{ fontSize: 11.5, color: t.text3 }}>收入</Text>
                <RollingMoney
                  value={summary.inc}
                  format={moneySymbol}
                  style={{ fontSize: 12, fontWeight: '600', color: incomeColor, fontVariant: ['tabular-nums'] }}
                />
              </View>
            ) : null}
            {summary.inc > 0 && summary.exp > 0 ? (
              <Text style={{ fontSize: 11.5, color: t.text3 }}>·</Text>
            ) : null}
            {summary.exp > 0 ? (
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 3 }}>
                <Text style={{ fontSize: 11.5, color: t.text3 }}>支出</Text>
                <RollingMoney
                  value={summary.exp}
                  format={moneySymbol}
                  style={{ fontSize: 12, fontWeight: '600', color: t.text2, fontVariant: ['tabular-nums'] }}
                />
              </View>
            ) : null}
            {summary.hasExcluded ? (
              <Text style={{ fontSize: 11, color: t.text3 }}>（含不计入）</Text>
            ) : null}
          </View>
        </View>
      </View>

      {/* 结果列表 */}
      <FlatList
        data={results}
        keyExtractor={keyExtractor}
        contentContainerStyle={listContentStyle}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={14}
        maxToRenderPerBatch={16}
        updateCellsBatchingPeriod={40}
        windowSize={9}
        ListEmptyComponent={
          <View style={{ alignItems: 'center', paddingTop: 64 }}>
            <Ionicons name="search-outline" size={34} color={t.text3} />
            <Text style={{ fontSize: 14, color: t.text3, marginTop: 10 }}>
              没有找到符合条件的账单
            </Text>
          </View>
        }
        renderItem={renderResultItem}
      />

      <EditTxnSheet txn={editing} onClose={handleCloseEdit} />
    </View>
  );
}

const searchStyles = StyleSheet.create({
  rowContainer: {
    overflow: 'hidden',
  },
  hairline: {
    marginLeft: 56,
    marginRight: 12,
  },
  rowInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  rowExcluded: {
    opacity: 0.68,
  },
  rowCenter: {
    flex: 1,
    minWidth: 0,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  merchant: {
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
  meta: {
    fontSize: 11,
    marginTop: 2,
  },
  amount: {
    fontSize: 14.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
});
