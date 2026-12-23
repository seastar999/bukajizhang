import React, { useCallback, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useStore } from '../store';
import { accent, income as incomeColor, money, moneySymbol, useTheme } from '../theme';
import { GlassCard, Hairline, IconBadge } from '../components/Glass';
import { RollingMoney, SlideFadeView, SpringPressable } from '../components/Motion';
import { accountLabel } from '../accountLabel';
import { EditTxnSheet } from '../components/EditTxnSheet';
import { isTxnCountedInStats } from '../domain/ledger';
import { Txn } from '../types';

const WEEK_LABELS = ['一', '二', '三', '四', '五', '六', '日'];

function compactNum(v: number): string {
  if (v >= 10000) return `${(v / 10000).toFixed(1)}w`;
  if (v >= 1000) return `${(v / 1000).toFixed(1)}k`;
  return v % 1 === 0 ? String(v) : v.toFixed(0);
}

export const CalendarSheet = React.memo(function CalendarSheet({
  visible,
  initialAnchor,
  onClose,
  onQuickAddDate,
}: {
  visible: boolean;
  initialAnchor: number;
  onClose: () => void;
  onQuickAddDate: (dateTs: number) => void;
}) {
  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      {visible ? (
        <CalendarContent
          initialAnchor={initialAnchor}
          onClose={onClose}
          onQuickAddDate={onQuickAddDate}
        />
      ) : null}
    </Modal>
  );
});

const CalendarDayCell = React.memo(function CalendarDayCell({
  day,
  expense,
  income,
  maxDayExpense,
  isSelected,
  isToday,
  isZeroSpend,
  accentColor,
  textColor,
  text2Color,
  onSelect,
}: {
  day: number;
  expense: number;
  income: number;
  maxDayExpense: number;
  isSelected: boolean;
  isToday: boolean;
  isZeroSpend: boolean;
  accentColor: string;
  textColor: string;
  text2Color: string;
  onSelect: (d: number) => void;
}) {
  const handlePress = useCallback(() => onSelect(day), [onSelect, day]);
  const heatHex =
    !isSelected && expense > 0
      ? Math.round(Math.min(0.18, 0.04 + (expense / maxDayExpense) * 0.14) * 255)
          .toString(16)
          .padStart(2, '0')
      : '';
  const cellBg = isSelected
    ? accentColor
    : heatHex
      ? `${accentColor}${heatHex}`
      : isToday
        ? `${accentColor}16`
        : 'transparent';

  return (
    <SpringPressable onPress={handlePress} scaleTo={0.91} style={calStyles.cellOuter}>
      <View style={[calStyles.cellInner, { backgroundColor: cellBg }]}>
        <Text
          style={[
            calStyles.dayNum,
            {
              fontWeight: isSelected || isToday ? '700' : '500',
              color: isSelected ? '#fff' : isToday ? accentColor : textColor,
            },
          ]}
        >
          {day}
        </Text>
        {expense > 0 ? (
          <Text
            numberOfLines={1}
            style={[
              calStyles.cellSub,
              { color: isSelected ? 'rgba(255,255,255,0.92)' : text2Color },
            ]}
          >
            -{compactNum(expense)}
          </Text>
        ) : income > 0 ? (
          <Text
            numberOfLines={1}
            style={[
              calStyles.cellSub,
              { color: isSelected ? 'rgba(255,255,255,0.92)' : incomeColor },
            ]}
          >
            +{compactNum(income)}
          </Text>
        ) : isZeroSpend ? (
          <View
            style={[
              calStyles.zeroDot,
              { backgroundColor: isSelected ? '#fff' : '#2FBF71' },
            ]}
          />
        ) : (
          <View style={calStyles.emptySub} />
        )}
      </View>
    </SpringPressable>
  );
});

const calStyles = StyleSheet.create({
  cellOuter: {
    width: '14.285%',
    padding: 1.5,
  },
  cellInner: {
    height: 51,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
  },
  dayNum: {
    fontSize: 13.5,
    fontVariant: ['tabular-nums'],
  },
  cellSub: {
    fontSize: 9.5,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  zeroDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    marginTop: 5,
  },
  emptySub: {
    height: 11,
  },
});

function CalendarContent({
  initialAnchor,
  onClose,
  onQuickAddDate,
}: {
  initialAnchor: number;
  onClose: () => void;
  onQuickAddDate: (dateTs: number) => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { state } = useStore();

  const initDate = new Date(initialAnchor);
  const [year, setYear] = useState(initDate.getFullYear());
  const [month, setMonth] = useState(initDate.getMonth()); // 0..11
  const [monthDir, setMonthDir] = useState<'left' | 'right'>('right');
  const [selectedDay, setSelectedDay] = useState(initDate.getDate());
  const [editing, setEditing] = useState<Txn | null>(null);
  const handleCloseEditing = useCallback(() => setEditing(null), []);

  const today = new Date();
  const todayY = today.getFullYear();
  const todayM = today.getMonth();
  const todayD = today.getDate();
  const hideAmounts = Boolean(state.privacyHideAmounts);
  const isCurrentMonth = todayY === year && todayM === month;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const clampedSelectedDay = Math.min(selectedDay, daysInMonth);

  const catMap = useMemo(
    () => new Map(state.categories.map((c) => [c.id, c])),
    [state.categories]
  );
  const accMap = useMemo(
    () => new Map(state.accounts.map((a) => [a.id, a])),
    [state.accounts]
  );

  // 按天聚合本月全部流水
  const { byDay, monthExpense, monthIncome, zeroSpendDays, maxDayExpense } = useMemo(() => {
    const start = new Date(year, month, 1, 0, 0, 0, 0).getTime();
    const end = new Date(year, month + 1, 0, 23, 59, 59, 999).getTime();
    const map = new Map<number, { txns: Txn[]; expense: number; income: number }>();
    let exp = 0;
    let inc = 0;

    for (const item of state.txns) {
      if (item.date < start || item.date > end) continue;
      const day = new Date(item.date).getDate();
      const bucket = map.get(day) ?? { txns: [], expense: 0, income: 0 };
      bucket.txns.push(item);
      if (isTxnCountedInStats(item)) {
        if (item.direction === 'expense') {
          bucket.expense += item.amount;
          exp += item.amount;
        } else if (item.direction === 'income') {
          bucket.income += item.amount;
          inc += item.amount;
        }
      }
      map.set(day, bucket);
    }

    let peak = 0;
    for (const b of map.values()) {
      b.txns.sort((a, b2) => b2.date - a.date);
      if (b.expense > peak) peak = b.expense;
    }

    // 统计截止今天的零消费天数
    const maxCheckDay =
      year < todayY || (year === todayY && month < todayM)
        ? daysInMonth
        : isCurrentMonth
          ? todayD
          : 0;
    let zeroDays = 0;
    for (let d = 1; d <= maxCheckDay; d++) {
      const b = map.get(d);
      if (!b || b.expense <= 0) zeroDays += 1;
    }

    return {
      byDay: map,
      monthExpense: exp,
      monthIncome: inc,
      zeroSpendDays: zeroDays,
      maxDayExpense: Math.max(1, peak),
    };
  }, [state.txns, year, month, daysInMonth, isCurrentMonth, todayY, todayM, todayD]);

  // 构造 7 列日历网格（周一为首列）
  const cells = useMemo(() => {
    const firstDowMon0 = (new Date(year, month, 1).getDay() + 6) % 7;
    const arr: Array<number | null> = [
      ...Array.from({ length: firstDowMon0 }, () => null),
      ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
    ];
    while (arr.length % 7 !== 0) arr.push(null);
    return arr;
  }, [year, month, daysInMonth]);

  const handleSelectDay = useCallback((d: number) => setSelectedDay(d), []);

  const shiftMonth = (delta: -1 | 1) => {
    setMonthDir(delta > 0 ? 'right' : 'left');
    const next = new Date(year, month + delta, 1);
    setYear(next.getFullYear());
    setMonth(next.getMonth());
    setSelectedDay(1);
  };

  const selectedBucket = byDay.get(clampedSelectedDay) ?? {
    txns: [],
    expense: 0,
    income: 0,
  };

  const selectedDayNoonTs = new Date(year, month, clampedSelectedDay, 12, 0, 0, 0).getTime();

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      {/* 顶部栏：日期居中，右侧仅在非今天时保留回跳胶囊 */}
      <View
        style={{
          paddingHorizontal: 18,
          paddingTop: 18,
          paddingBottom: 10,
          flexDirection: 'row',
          alignItems: 'center',
        }}
      >
        <View style={{ width: 56 }} />

        <View
          style={{
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
          }}
        >
          <SpringPressable onPress={() => shiftMonth(-1)} hitSlop={10} scaleTo={0.86}>
            <Ionicons name="chevron-back" size={20} color={t.text2} />
          </SpringPressable>
          <Text style={{ fontSize: 18, fontWeight: '700', color: t.text }}>
            {year}年{month + 1}月
          </Text>
          <SpringPressable onPress={() => shiftMonth(1)} hitSlop={10} scaleTo={0.86}>
            <Ionicons name="chevron-forward" size={20} color={t.text2} />
          </SpringPressable>
        </View>

        <View style={{ width: 56, alignItems: 'flex-end' }}>
          {!isCurrentMonth || clampedSelectedDay !== today.getDate() ? (
            <Pressable
              onPress={() => {
                const curYm = year * 12 + month;
                const targetYm = today.getFullYear() * 12 + today.getMonth();
                if (targetYm !== curYm) {
                  setMonthDir(targetYm > curYm ? 'right' : 'left');
                }
                setYear(today.getFullYear());
                setMonth(today.getMonth());
                setSelectedDay(today.getDate());
              }}
              style={{
                paddingHorizontal: 9,
                paddingVertical: 4,
                borderRadius: 99,
                backgroundColor: t.fill,
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: '500', color: t.text2 }}>今天</Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: 16,
          paddingBottom: insets.bottom + 36,
        }}
        showsVerticalScrollIndicator={false}
      >
        {/* 月汇总条 */}
        <GlassCard radius={18} padding={12}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 11, color: t.text3 }}>月支出</Text>
              <RollingMoney
                value={monthExpense}
                format={(v) => (hideAmounts ? '****' : moneySymbol(v))}
                enabled={!hideAmounts}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
                style={{ fontSize: 15, fontWeight: '700', color: t.text, marginTop: 2, fontVariant: ['tabular-nums'] }}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 11, color: t.text3 }}>月收入</Text>
              <RollingMoney
                value={monthIncome}
                format={(v) => (hideAmounts ? '****' : moneySymbol(v))}
                enabled={!hideAmounts}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
                style={{ fontSize: 15, fontWeight: '700', color: incomeColor, marginTop: 2, fontVariant: ['tabular-nums'] }}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 11, color: t.text3 }}>零消费日</Text>
              <Text
                style={{ fontSize: 15, fontWeight: '700', color: accent, marginTop: 2, fontVariant: ['tabular-nums'] }}
              >
                {zeroSpendDays} 天
              </Text>
            </View>
          </View>
        </GlassCard>

        {/* 日历网格 */}
        <GlassCard radius={20} padding={12} style={{ marginTop: 12 }}>
          <View style={{ flexDirection: 'row', marginBottom: 8 }}>
            {WEEK_LABELS.map((w) => (
              <Text
                key={w}
                style={{
                  flex: 1,
                  textAlign: 'center',
                  fontSize: 11.5,
                  fontWeight: '600',
                  color: t.text3,
                }}
              >
                {w}
              </Text>
            ))}
          </View>

          <SlideFadeView triggerKey={`${year}-${month}`} direction={monthDir} distance={16} durationMs={190}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {cells.map((day, idx) => {
              if (day === null) {
                return <View key={`e-${idx}`} style={{ width: '14.285%', height: 54 }} />;
              }
              const b = byDay.get(day);
              const isSelected = day === clampedSelectedDay;
              const isToday = isCurrentMonth && day === todayD;
              const isPastOrToday =
                year < todayY ||
                (year === todayY && month < todayM) ||
                (isCurrentMonth && day <= todayD);
              const isZeroSpend = isPastOrToday && (!b || b.expense <= 0);
              return (
                <CalendarDayCell
                  key={day}
                  day={day}
                  expense={b?.expense ?? 0}
                  income={b?.income ?? 0}
                  maxDayExpense={maxDayExpense}
                  isSelected={isSelected}
                  isToday={isToday}
                  isZeroSpend={isZeroSpend}
                  accentColor={t.accent}
                  textColor={t.text}
                  text2Color={t.text2}
                  onSelect={handleSelectDay}
                />
              );
            })}
          </View>
          </SlideFadeView>
        </GlassCard>

        {/* 选中日期的明细区（选日柔和淡入微移 + 0 元隐藏统一语言） */}
        <SlideFadeView
          triggerKey={`${year}-${month}-${clampedSelectedDay}`}
          direction="up"
          distance={7}
          durationMs={190}
        >
        <View
          style={{
            marginTop: 18,
            marginBottom: 8,
            paddingHorizontal: 4,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <View>
            <Text style={{ fontSize: 14, fontWeight: '700', color: t.text }}>
              {month + 1}月{clampedSelectedDay}日 · 共 {selectedBucket.txns.length} 笔
            </Text>
            {(() => {
              const parts: string[] = [];
              if (selectedBucket.income > 0) parts.push(`收入 ${moneySymbol(selectedBucket.income)}`);
              if (selectedBucket.expense > 0) parts.push(`支出 ${moneySymbol(selectedBucket.expense)}`);
              return parts.length > 0 ? (
                <Text style={{ fontSize: 11.5, color: t.text3, marginTop: 2, fontVariant: ['tabular-nums'] }}>
                  {parts.join('  ·  ')}
                </Text>
              ) : null;
            })()}
          </View>

          <SpringPressable
            onPress={() => {
              onClose();
              setTimeout(() => onQuickAddDate(selectedDayNoonTs), 380);
            }}
            scaleTo={0.94}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
                paddingHorizontal: 11,
                paddingVertical: 6,
                borderRadius: 99,
                backgroundColor: accent + '1A',
              }}
            >
              <Ionicons name="add" size={14} color={accent} />
              <Text style={{ fontSize: 12, fontWeight: '600', color: accent }}>补记这天</Text>
            </View>
          </SpringPressable>
        </View>

        {selectedBucket.txns.length === 0 ? (
          <GlassCard radius={18} padding={20}>
            <Text style={{ fontSize: 13, color: t.text3, textAlign: 'center' }}>
              这一天暂无账目记录，是个清爽的零消费日 ✨
            </Text>
          </GlassCard>
        ) : (
          <GlassCard radius={20} padding={4}>
            {selectedBucket.txns.map((item, i) => {
              const cat = item.categoryId ? catMap.get(item.categoryId) : undefined;
              const acc = item.accountId ? accMap.get(item.accountId) : undefined;
              const isIncome = item.direction === 'income';
              const isTransfer = item.direction === 'transfer';
              const d = new Date(item.date);
              const timeStr = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

              return (
                <View key={item.id}>
                  {i > 0 ? <Hairline style={{ marginLeft: 54, marginRight: 12 }} /> : null}
                  <SpringPressable onPress={() => setEditing(item)} scaleTo={0.98}>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 11,
                        paddingHorizontal: 12,
                        paddingVertical: 10,
                      }}
                    >
                      <IconBadge
                        name={cat?.icon ?? (isTransfer ? 'swap-horizontal' : 'help-circle')}
                        color={cat?.color ?? (isIncome ? incomeColor : isTransfer ? accent : t.text3)}
                        size={32}
                      />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                          <Text numberOfLines={1} style={{ fontSize: 14, color: t.text, flexShrink: 1 }}>
                            {item.merchant}
                          </Text>
                          {item.reimburseStatus === 'pending' ? (
                            <View style={{ backgroundColor: '#FF950022', paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4 }}>
                              <Text style={{ fontSize: 9.5, fontWeight: '600', color: '#FF9500' }}>待报销</Text>
                            </View>
                          ) : item.reimburseStatus === 'done' ? (
                            <View style={{ backgroundColor: '#2FBF7122', paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4 }}>
                              <Text style={{ fontSize: 9.5, fontWeight: '600', color: '#2FBF71' }}>已报销</Text>
                            </View>
                          ) : null}
                          {item.excludeFromStats ? (
                            <View style={{ backgroundColor: t.fill, paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4 }}>
                              <Text style={{ fontSize: 9.5, color: t.text3 }}>不计入</Text>
                            </View>
                          ) : null}
                        </View>
                        <Text numberOfLines={1} style={{ fontSize: 11, color: t.text3, marginTop: 2 }}>
                          {timeStr}
                          {acc ? ` · ${accountLabel(acc)}` : ''}
                          {cat ? ` · ${cat.name}` : isTransfer ? ' · 互转' : ''}
                        </Text>
                      </View>
                      <Text
                        style={{
                          fontSize: 14.5,
                          fontWeight: '600',
                          fontVariant: ['tabular-nums'],
                          color: isIncome ? incomeColor : t.text,
                        }}
                      >
                        {(isIncome ? '+' : isTransfer ? '' : '−') + money(item.amount)}
                      </Text>
                    </View>
                  </SpringPressable>
                </View>
              );
            })}
          </GlassCard>
        )}
        </SlideFadeView>
      </ScrollView>

      <EditTxnSheet txn={editing} onClose={handleCloseEditing} />
    </View>
  );
}
