import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Modal,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useStore } from '../store';
import { income as incomeColor, moneySymbol, useTheme } from '../theme';
import { GlassCard, Hairline, IconBadge, PrimaryButton } from '../components/Glass';
import { SlideFadeView, SpringPressable, SpringSegmentBar } from '../components/Motion';
import { CategoryRowPicker } from '../components/CategoryPicker';
import { AccountAvatar } from '../components/AccountAvatar';
import { accountLabel } from '../accountLabel';
import {
  describeRecurringSchedule,
  formatRecurringNextDate,
  normalizeRecurringTime,
} from '../domain/recurring';
import { Category, RecurringBill, RecurringFrequency } from '../types';

const DIR_OPTIONS = [
  { key: 'expense' as const, label: '固定支出' },
  { key: 'income' as const, label: '固定收入' },
];

const FREQ_OPTIONS: Array<{ key: RecurringFrequency; label: string }> = [
  { key: 'monthly', label: '每月' },
  { key: 'weekly', label: '每周' },
  { key: 'daily', label: '每 N 天' },
  { key: 'yearly', label: '每年' },
];

const WEEKDAY_PICKER: Array<{ dow: number; label: string }> = [
  { dow: 1, label: '周一' },
  { dow: 2, label: '周二' },
  { dow: 3, label: '周三' },
  { dow: 4, label: '周四' },
  { dow: 5, label: '周五' },
  { dow: 6, label: '周六' },
  { dow: 0, label: '周日' },
];

function formatNextRunBadge(nextRunAt: number): { label: string; urgent: boolean } {
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const target = new Date(nextRunAt);
  const targetStart = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime();
  const diffDays = Math.round((targetStart - todayStart) / 86_400_000);
  if (diffDays <= 0) return { label: diffDays === 0 ? '今日入账' : '即将补记', urgent: true };
  if (diffDays === 1) return { label: '明日入账', urgent: true };
  if (diffDays <= 30) return { label: `${diffDays} 天后入账`, urgent: false };
  return { label: formatRecurringNextDate(nextRunAt), urgent: false };
}

export const RecurringSheet = React.memo(function RecurringSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      {visible ? <RecurringContent onClose={onClose} /> : null}
    </Modal>
  );
});

function RecurringContent({ onClose }: { onClose: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const {
    state,
    addRecurringBill,
    updateRecurringBill,
    removeRecurringBill,
    runRecurringBillNow,
  } = useStore();

  const bills = state.recurringBills ?? [];
  const [editing, setEditing] = useState<'new' | RecurringBill | null>(null);

  const catMap = useMemo(
    () => new Map(state.categories.map((c) => [c.id, c])),
    [state.categories]
  );
  const accMap = useMemo(
    () => new Map(state.accounts.map((a) => [a.id, a])),
    [state.accounts]
  );

  // 编辑表单状态
  const [name, setName] = useState('');
  const [amountText, setAmountText] = useState('');
  const [direction, setDirection] = useState<'expense' | 'income'>('expense');
  const [frequency, setFrequency] = useState<RecurringFrequency>('monthly');
  const [dayText, setDayText] = useState(String(new Date().getDate()));
  const [weekday, setWeekday] = useState<number>(new Date().getDay());
  const [yearlyMonthText, setYearlyMonthText] = useState(String(new Date().getMonth() + 1));
  const [yearlyDayText, setYearlyDayText] = useState(String(new Date().getDate()));
  const [intervalText, setIntervalText] = useState('1');
  const [categoryId, setCategoryId] = useState<string | undefined>(undefined);
  const handleSelectCategory = useCallback((c: Category) => {
    setCategoryId(c.id);
  }, []);
  const [accountId, setAccountId] = useState<string | undefined>(undefined);
  const [note, setNote] = useState('');

  const openEditor = (target: 'new' | RecurringBill) => {
    if (target === 'new') {
      const today = new Date();
      setName('');
      setAmountText('');
      setDirection('expense');
      setFrequency('monthly');
      setDayText(String(today.getDate()));
      setWeekday(today.getDay());
      setYearlyMonthText(String(today.getMonth() + 1));
      setYearlyDayText(String(today.getDate()));
      setIntervalText('1');
      setCategoryId(undefined);
      setAccountId(state.accounts[0]?.id);
      setNote('');
    } else {
      const d = new Date(target.nextRunAt);
      setName(target.name);
      setAmountText(String(target.amount));
      setDirection(target.direction);
      setFrequency(target.frequency);
      setDayText(String(target.dayOfMonth ?? d.getDate()));
      setWeekday(d.getDay());
      setYearlyMonthText(String(d.getMonth() + 1));
      setYearlyDayText(String(d.getDate()));
      setIntervalText(String(target.intervalDays ?? 1));
      setCategoryId(target.categoryId);
      setAccountId(target.accountId);
      setNote(target.note ?? '');
    }
    setEditing(target);
  };

  const saveEditor = () => {
    const cleanName = name.trim();
    const amt = Number(amountText.replace(',', '.'));
    if (!cleanName) {
      Alert.alert('请填写名称', '例如「房租」「iCloud 会员」「发工资」');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      Alert.alert('请输入有效金额', '金额需大于 0');
      return;
    }

    const now = new Date();
    const desiredDay = Math.max(1, Math.min(31, parseInt(dayText, 10) || now.getDate()));
    const intervalDays = Math.max(1, Math.min(365, parseInt(intervalText, 10) || 1));
    const yMonth = Math.max(1, Math.min(12, parseInt(yearlyMonthText, 10) || now.getMonth() + 1));
    const yDay = Math.max(1, Math.min(31, parseInt(yearlyDayText, 10) || now.getDate()));

    // 编辑已有模板时，若周期与触发日未改动，则严格保留原有的 nextRunAt，避免误重置计划日期
    const existingBill = editing && editing !== 'new' ? editing : null;
    const prevDate = existingBill ? new Date(existingBill.nextRunAt) : null;
    const scheduleUnchanged =
      existingBill !== null &&
      prevDate !== null &&
      existingBill.frequency === frequency &&
      (frequency !== 'monthly' || (existingBill.dayOfMonth ?? prevDate.getDate()) === desiredDay) &&
      (frequency !== 'daily' || (existingBill.intervalDays ?? 1) === intervalDays) &&
      (frequency !== 'weekly' || prevDate.getDay() === weekday) &&
      (frequency !== 'yearly' ||
        (prevDate.getMonth() + 1 === yMonth && prevDate.getDate() === yDay));

    let nextRunAt: number;
    if (scheduleUnchanged && existingBill) {
      nextRunAt = existingBill.nextRunAt;
    } else if (frequency === 'monthly') {
      const lastDayCurMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
      const thisMonthTs = new Date(
        now.getFullYear(),
        now.getMonth(),
        Math.min(desiredDay, lastDayCurMonth),
        9,
        0,
        0,
        0
      ).getTime();
      if (thisMonthTs > Date.now()) {
        nextRunAt = thisMonthTs;
      } else {
        const lastDayNextMonth = new Date(now.getFullYear(), now.getMonth() + 2, 0).getDate();
        nextRunAt = new Date(
          now.getFullYear(),
          now.getMonth() + 1,
          Math.min(desiredDay, lastDayNextMonth),
          9,
          0,
          0,
          0
        ).getTime();
      }
    } else if (frequency === 'weekly') {
      let deltaDays = (weekday - now.getDay() + 7) % 7;
      const candTs = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + deltaDays,
        9,
        0,
        0,
        0
      ).getTime();
      if (candTs <= Date.now()) deltaDays += 7;
      nextRunAt = normalizeRecurringTime(Date.now() + deltaDays * 86_400_000);
    } else if (frequency === 'daily') {
      nextRunAt = normalizeRecurringTime(Date.now() + intervalDays * 86_400_000);
    } else {
      const curLastDay = new Date(now.getFullYear(), yMonth, 0).getDate();
      const thisYearTs = new Date(
        now.getFullYear(),
        yMonth - 1,
        Math.min(yDay, curLastDay),
        9,
        0,
        0,
        0
      ).getTime();
      if (thisYearTs > Date.now()) {
        nextRunAt = thisYearTs;
      } else {
        const nextLastDay = new Date(now.getFullYear() + 1, yMonth, 0).getDate();
        nextRunAt = new Date(
          now.getFullYear() + 1,
          yMonth - 1,
          Math.min(yDay, nextLastDay),
          9,
          0,
          0,
          0
        ).getTime();
      }
    }

    if (editing === 'new') {
      addRecurringBill({
        name: cleanName,
        amount: amt,
        direction,
        categoryId,
        accountId,
        note: note.trim() || undefined,
        frequency,
        dayOfMonth: frequency === 'monthly' ? desiredDay : undefined,
        intervalDays: frequency === 'daily' ? intervalDays : undefined,
        nextRunAt,
        enabled: true,
      });
    } else if (editing) {
      updateRecurringBill(editing.id, {
        name: cleanName,
        amount: amt,
        direction,
        categoryId,
        accountId,
        note: note.trim() || undefined,
        frequency,
        dayOfMonth: frequency === 'monthly' ? desiredDay : undefined,
        intervalDays: frequency === 'daily' ? intervalDays : undefined,
        nextRunAt,
      });
    }
    setEditing(null);
  };

  // 同步记录切页方向：进入编辑器右滑入，返回列表左滑入
  const prevEditingRef = useRef<boolean>(false);
  const viewDirRef = useRef<'left' | 'right'>('right');
  const isEditing = Boolean(editing);
  if (prevEditingRef.current !== isEditing) {
    viewDirRef.current = isEditing ? 'right' : 'left';
    prevEditingRef.current = isEditing;
  }

  const handleDirectionChange = useCallback((d: 'expense' | 'income') => {
    setDirection(d);
    setCategoryId(undefined);
  }, []);

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <View
        style={{
          paddingHorizontal: 18,
          paddingTop: 18,
          paddingBottom: 12,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <Text style={{ fontSize: 19, fontWeight: '700', color: t.text }}>
          {editing ? (editing === 'new' ? '新建周期账单' : '编辑周期账单') : '周期 / 固定账单'}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          {!editing ? (
            <SpringPressable onPress={() => openEditor('new')} scaleTo={0.94}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 3,
                  paddingHorizontal: 11,
                  paddingVertical: 5,
                  borderRadius: 99,
                  backgroundColor: t.accent + '18',
                }}
              >
                <Ionicons name="add" size={14} color={t.accent} />
                <Text style={{ fontSize: 12.5, fontWeight: '600', color: t.accent }}>新建</Text>
              </View>
            </SpringPressable>
          ) : (
            <SpringPressable onPress={() => setEditing(null)} hitSlop={8} scaleTo={0.93}>
              <Text style={{ fontSize: 14.5, fontWeight: '500', color: t.text2 }}>返回</Text>
            </SpringPressable>
          )}
          <SpringPressable onPress={onClose} hitSlop={10} scaleTo={0.93}>
            <Text style={{ fontSize: 15, fontWeight: '600', color: t.accent }}>完成</Text>
          </SpringPressable>
        </View>
      </View>

      <SlideFadeView
        triggerKey={isEditing ? 'editor' : 'list'}
        direction={viewDirRef.current}
        distance={16}
        durationMs={220}
        style={{ flex: 1 }}
      >
      {editing ? (
        <ScrollView
          contentContainerStyle={{
            paddingHorizontal: 18,
            paddingBottom: insets.bottom + 40,
          }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* 方向切换：丝滑弹簧双段滑块 */}
          <SpringSegmentBar
            items={DIR_OPTIONS}
            value={direction}
            onChange={handleDirectionChange}
            trackColor={t.fill}
            thumbColor={direction === 'income' ? incomeColor : t.accent}
            activeTextColor="#fff"
            inactiveTextColor={t.text2}
            radius={99}
            paddingVertical={7.5}
            fontSize={13}
            style={{ marginBottom: 14 }}
          />

          <GlassCard radius={18} padding={14}>
            <Text style={{ fontSize: 12, color: t.text3 }}>账单名称</Text>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="如：房租、宽带费、Apple Music、月薪"
              placeholderTextColor={t.text3}
              style={{ fontSize: 15, color: t.text, paddingVertical: 8 }}
            />
            <Hairline style={{ marginVertical: 6 }} />
            <Text style={{ fontSize: 12, color: t.text3 }}>金额（元）</Text>
            <TextInput
              value={amountText}
              onChangeText={setAmountText}
              placeholder="0.00"
              placeholderTextColor={t.text3}
              keyboardType="decimal-pad"
              style={{
                fontSize: 22,
                fontWeight: '700',
                color: t.text,
                paddingVertical: 6,
                fontVariant: ['tabular-nums'],
              }}
            />
            <Hairline style={{ marginVertical: 6 }} />
            <Text style={{ fontSize: 12, color: t.text3, marginBottom: 8 }}>重复周期</Text>
            <SpringSegmentBar
              items={FREQ_OPTIONS}
              value={frequency}
              onChange={setFrequency}
              trackColor={t.fill}
              thumbColor={t.surface}
              activeTextColor={t.text}
              inactiveTextColor={t.text2}
              thumbShadow
              isDark={t.isDark}
              radius={11}
              paddingVertical={7}
              fontSize={12}
            />

            <SlideFadeView triggerKey={frequency} direction="up" distance={8} durationMs={180}>
            {frequency === 'monthly' ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 12, gap: 8 }}>
                <Text style={{ fontSize: 13, color: t.text2 }}>每月第</Text>
                <TextInput
                  value={dayText}
                  onChangeText={setDayText}
                  keyboardType="number-pad"
                  maxLength={2}
                  style={{
                    width: 52,
                    backgroundColor: t.fill,
                    borderRadius: 8,
                    paddingVertical: 5,
                    textAlign: 'center',
                    fontSize: 14,
                    fontWeight: '600',
                    color: t.text,
                    fontVariant: ['tabular-nums'],
                  }}
                />
                <Text style={{ fontSize: 13, color: t.text2, flex: 1 }}>日自动入账（遇小月顺延月末）</Text>
              </View>
            ) : frequency === 'daily' ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 12, gap: 8 }}>
                <Text style={{ fontSize: 13, color: t.text2 }}>每隔</Text>
                <TextInput
                  value={intervalText}
                  onChangeText={setIntervalText}
                  keyboardType="number-pad"
                  maxLength={3}
                  style={{
                    width: 56,
                    backgroundColor: t.fill,
                    borderRadius: 8,
                    paddingVertical: 5,
                    textAlign: 'center',
                    fontSize: 14,
                    fontWeight: '600',
                    color: t.text,
                    fontVariant: ['tabular-nums'],
                  }}
                />
                <Text style={{ fontSize: 13, color: t.text2 }}>天自动入账</Text>
              </View>
            ) : frequency === 'weekly' ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 }}>
                {WEEKDAY_PICKER.map((w) => {
                  const on = weekday === w.dow;
                  return (
                    <SpringPressable key={w.dow} onPress={() => setWeekday(w.dow)} scaleTo={0.93}>
                      <View
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 5.5,
                          borderRadius: 99,
                          backgroundColor: on ? t.accent : t.fill,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: on ? '600' : '400',
                            color: on ? '#fff' : t.text2,
                          }}
                        >
                          {w.label}
                        </Text>
                      </View>
                    </SpringPressable>
                  );
                })}
              </View>
            ) : frequency === 'yearly' ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 12, gap: 6 }}>
                <Text style={{ fontSize: 13, color: t.text2 }}>每年</Text>
                <TextInput
                  value={yearlyMonthText}
                  onChangeText={setYearlyMonthText}
                  keyboardType="number-pad"
                  maxLength={2}
                  style={{
                    width: 46,
                    backgroundColor: t.fill,
                    borderRadius: 8,
                    paddingVertical: 5,
                    textAlign: 'center',
                    fontSize: 14,
                    fontWeight: '600',
                    color: t.text,
                    fontVariant: ['tabular-nums'],
                  }}
                />
                <Text style={{ fontSize: 13, color: t.text2 }}>月</Text>
                <TextInput
                  value={yearlyDayText}
                  onChangeText={setYearlyDayText}
                  keyboardType="number-pad"
                  maxLength={2}
                  style={{
                    width: 46,
                    backgroundColor: t.fill,
                    borderRadius: 8,
                    paddingVertical: 5,
                    textAlign: 'center',
                    fontSize: 14,
                    fontWeight: '600',
                    color: t.text,
                    fontVariant: ['tabular-nums'],
                  }}
                />
                <Text style={{ fontSize: 13, color: t.text2 }}>日自动入账</Text>
              </View>
            ) : null}
            </SlideFadeView>

            <Hairline style={{ marginVertical: 10 }} />
            <Text style={{ fontSize: 12, color: t.text3 }}>备注（选填）</Text>
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder="周期账单备注"
              placeholderTextColor={t.text3}
              style={{ fontSize: 13.5, color: t.text, paddingVertical: 6 }}
            />
          </GlassCard>

          <Text style={{ fontSize: 12.5, fontWeight: '600', color: t.text2, marginTop: 14, marginBottom: 8 }}>
            关联账户
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {state.accounts.map((a) => {
              const on = accountId === a.id;
              return (
                <SpringPressable
                  key={a.id}
                  onPress={() => setAccountId(on ? undefined : a.id)}
                  scaleTo={0.95}
                >
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 5,
                      paddingHorizontal: 11,
                      paddingVertical: 7,
                      borderRadius: 99,
                      backgroundColor: on ? t.accent : t.fill,
                    }}
                  >
                    <AccountAvatar account={a} color={t.text2} size={18} />
                    <Text style={{ fontSize: 12, color: on ? '#fff' : t.text2, fontWeight: on ? '600' : '400' }}>
                      {accountLabel(a)}
                    </Text>
                  </View>
                </SpringPressable>
              );
            })}
          </ScrollView>

          <Text style={{ fontSize: 12.5, fontWeight: '600', color: t.text2, marginTop: 14, marginBottom: 8 }}>
            分类
          </Text>
          <GlassCard radius={18} padding={12}>
            <CategoryRowPicker
              categories={state.categories}
              kind={direction}
              selectedId={categoryId}
              onSelect={handleSelectCategory}
            />
          </GlassCard>

          <View style={{ marginTop: 20 }}>
            <PrimaryButton label="保存周期账单" onPress={saveEditor} />
          </View>
        </ScrollView>
      ) : (
        <ScrollView
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingBottom: insets.bottom + 40,
          }}
          showsVerticalScrollIndicator={false}
        >
          <Text style={{ fontSize: 12.5, lineHeight: 19, color: t.text3, marginBottom: 12, paddingHorizontal: 4 }}>
            {'适合房租、工资、话费、视频会员等固定收支。\n每次打开 App 自动检查到期项并精准入账。'}
          </Text>

          {bills.length === 0 ? (
            <GlassCard radius={22} padding={26}>
              <View style={{ alignItems: 'center' }}>
                <View
                  style={{
                    width: 52,
                    height: 52,
                    borderRadius: 16,
                    backgroundColor: t.accent + '14',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Ionicons name="repeat-outline" size={26} color={t.accent} />
                </View>
                <Text style={{ fontSize: 15, fontWeight: '600', color: t.text, marginTop: 12 }}>
                  还没有周期账单
                </Text>
                <Text style={{ fontSize: 12.5, color: t.text3, marginTop: 5, textAlign: 'center' }}>
                  点右上角「新建」添加每月房租、工资或订阅会员
                </Text>
              </View>
            </GlassCard>
          ) : (
            <View style={{ gap: 10 }}>
              {bills.map((b) => {
                const cat = b.categoryId ? catMap.get(b.categoryId) : undefined;
                const acc = b.accountId ? accMap.get(b.accountId) : undefined;
                const nextBadge = formatNextRunBadge(b.nextRunAt);
                return (
                  <GlassCard key={b.id} radius={20} padding={14}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 11 }}>
                      <IconBadge
                        name={cat?.icon ?? 'repeat'}
                        color={cat?.color ?? (b.direction === 'income' ? incomeColor : t.accent)}
                        size={36}
                      />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Text
                            numberOfLines={1}
                            style={{ fontSize: 15, fontWeight: '600', color: t.text, flexShrink: 1 }}
                          >
                            {b.name}
                          </Text>
                          {b.enabled ? (
                            <View
                              style={{
                                paddingHorizontal: 7,
                                paddingVertical: 2,
                                borderRadius: 99,
                                backgroundColor: nextBadge.urgent ? '#FF95001A' : t.accent + '14',
                              }}
                            >
                              <Text
                                style={{
                                  fontSize: 10.5,
                                  fontWeight: '600',
                                  color: nextBadge.urgent ? '#FF9500' : t.accent,
                                  fontVariant: ['tabular-nums'],
                                }}
                              >
                                {nextBadge.label}
                              </Text>
                            </View>
                          ) : (
                            <View
                              style={{
                                paddingHorizontal: 7,
                                paddingVertical: 2,
                                borderRadius: 99,
                                backgroundColor: t.fill,
                              }}
                            >
                              <Text style={{ fontSize: 10.5, color: t.text3 }}>已暂停</Text>
                            </View>
                          )}
                        </View>
                        <Text numberOfLines={1} style={{ fontSize: 11.5, color: t.text3, marginTop: 2 }}>
                          {describeRecurringSchedule(b)} · 下次 {formatRecurringNextDate(b.nextRunAt)}
                        </Text>
                        <Text numberOfLines={1} style={{ fontSize: 11, color: t.text3, marginTop: 1 }}>
                          {cat?.name ?? '未分类'}
                          {acc ? ` · ${accountLabel(acc)}` : ''}
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-end', gap: 4 }}>
                        <Text
                          style={{
                            fontSize: 15.5,
                            fontWeight: '700',
                            fontVariant: ['tabular-nums'],
                            color: b.direction === 'income' ? incomeColor : t.text,
                          }}
                        >
                          {b.direction === 'income' ? '+' : '−'}
                          {moneySymbol(b.amount)}
                        </Text>
                        <Switch
                          value={b.enabled}
                          onValueChange={(v) => updateRecurringBill(b.id, { enabled: v })}
                          trackColor={{ false: t.fill, true: t.accent }}
                        />
                      </View>
                    </View>

                    <Hairline style={{ marginVertical: 10 }} />

                    <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
                      <SpringPressable
                        onPress={() => {
                          Alert.alert(
                            '立即记一笔？',
                            `将按当前时间入账「${b.name}」${moneySymbol(b.amount)}，并把下次触发时间顺延到下一周期。`,
                            [
                              { text: '取消', style: 'cancel' },
                              { text: '确认入账', onPress: () => runRecurringBillNow(b.id) },
                            ]
                          );
                        }}
                        scaleTo={0.94}
                      >
                        <View
                          style={{
                            paddingHorizontal: 11,
                            paddingVertical: 5.5,
                            borderRadius: 99,
                            backgroundColor: t.accent + '16',
                          }}
                        >
                          <Text style={{ fontSize: 12, fontWeight: '600', color: t.accent }}>立即入账</Text>
                        </View>
                      </SpringPressable>
                      <SpringPressable onPress={() => openEditor(b)} scaleTo={0.94}>
                        <View
                          style={{
                            paddingHorizontal: 11,
                            paddingVertical: 5.5,
                            borderRadius: 99,
                            backgroundColor: t.fill,
                          }}
                        >
                          <Text style={{ fontSize: 12, fontWeight: '500', color: t.text2 }}>编辑</Text>
                        </View>
                      </SpringPressable>
                      <SpringPressable
                        onPress={() => {
                          Alert.alert('删除周期账单？', `删除后不会影响已生成的历史流水。`, [
                            { text: '取消', style: 'cancel' },
                            {
                              text: '删除',
                              style: 'destructive',
                              onPress: () => removeRecurringBill(b.id),
                            },
                          ]);
                        }}
                        scaleTo={0.94}
                      >
                        <View
                          style={{
                            paddingHorizontal: 11,
                            paddingVertical: 5.5,
                            borderRadius: 99,
                            backgroundColor: '#FF3B3016',
                          }}
                        >
                          <Text style={{ fontSize: 12, fontWeight: '500', color: '#FF3B30' }}>删除</Text>
                        </View>
                      </SpringPressable>
                    </View>
                  </GlassCard>
                );
              })}
            </View>
          )}
        </ScrollView>
      )}
      </SlideFadeView>
    </View>
  );
}
