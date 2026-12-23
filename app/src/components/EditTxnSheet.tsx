import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Animated,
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
import { income as incomeColor, useTheme } from '../theme';
import { GlassCard } from './Glass';
import {
  AnimatedRotateChevron,
  FadeSlideIn,
  SlideFadeView,
  SpringPressable,
} from './Motion';
import { CategoryRowPicker } from './CategoryPicker';
import { DateTimePicker } from './DateTimePicker';
import { AccountAvatar } from './AccountAvatar';
import { accountLabel } from '../accountLabel';
import { accountUsage, categoryUsage } from '../usage';
import { Account, Category, Txn } from '../types';

const pad2 = (n: number) => String(n).padStart(2, '0');
const fmtDate = (ts: number) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};
const fmtTime = (ts: number) => {
  const d = new Date(ts);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};
const parseDateTime = (d: string, t: string): number | undefined => {
  const dm = d.trim().match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  const tm = t.trim().match(/^(\d{1,2}):(\d{1,2})$/);
  if (!dm || !tm) return undefined;
  const [, y, mo, da] = dm.map(Number);
  const [, hh, mm] = tm.map(Number);
  if (mo < 1 || mo > 12 || da < 1 || da > 31) return undefined;
  if (hh > 23 || mm > 59) return undefined;
  const ts = new Date(y, mo - 1, da, hh, mm, 0, 0).getTime();
  return Number.isFinite(ts) ? ts : undefined;
};

/** 编辑一笔账：金额 / 账户 / 分类 */
export const EditTxnSheet = React.memo(function EditTxnSheet({
  txn,
  onClose,
}: {
  txn: Txn | null;
  onClose: () => void;
}) {
  return (
    <Modal
      visible={txn !== null}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      {txn ? <EditTxnContent key={txn.id} txn={txn} onClose={onClose} /> : null}
    </Modal>
  );
});

function EditTxnContent({ txn, onClose }: { txn: Txn; onClose: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const {
    state,
    setTxnMerchant,
    setTxnDirection,
    setTxnCategory,
    setTxnAccount,
    setTxnAmount,
    setTxnDate,
    setTxnFlags,
    markTxnReimbursed,
    updateTransfer,
    removeTxn,
    startParseEvolution,
  } = useStore();

  const [catId, setCatId] = useState<string | undefined>(txn.categoryId);
  const [accId, setAccId] = useState<string | undefined>(txn.accountId);
  const [toAccId, setToAccId] = useState<string | undefined>(txn.toAccountId);
  const [amtDraft, setAmtDraft] = useState(String(txn.amount));
  const [nameDraft, setNameDraft] = useState(txn.merchant);
  const [noteDraft, setNoteDraft] = useState(txn.note ?? '');
  const [excludeFromStats, setExcludeFromStats] = useState(Boolean(txn.excludeFromStats));
  const [reimburseStatus, setReimburseStatus] = useState<'pending' | 'done' | undefined>(
    txn.reimburseStatus
  );
  const editAmountFontSize = (() => {
    const digits = amtDraft.replace(/\D/g, '').length;
    if (digits >= 8) return 18;
    if (digits >= 6) return 21;
    return 24;
  })();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [focusedField, setFocusedField] = useState<'name' | 'amt' | null>(null);
  const [dirSlide, setDirSlide] = useState<'left' | 'right' | 'up'>('up');

  const [dateDraft, setDateDraft] = useState(() => fmtDate(txn.date));
  const [timeDraft, setTimeDraft] = useState(() => fmtTime(txn.date));
  const [showPicker, setShowPicker] = useState<'date' | 'time' | null>(null);
  const showPickerRef = useRef(showPicker);
  showPickerRef.current = showPicker;
  const [dir, setDir] = useState<'expense' | 'income' | 'transfer'>(txn.direction);
  const dirRef = useRef(dir);
  dirRef.current = dir;
  const catIdRef = useRef(catId);
  catIdRef.current = catId;
  const categoriesRef = useRef(state.categories);
  categoriesRef.current = state.categories;

  const kind = dir === 'income' ? 'income' : 'expense';
  const isPairedTransfer = txn.direction === 'transfer' && !!txn.toAccountId;
  const isTransfer = dir === 'transfer';

  const catUsage = useMemo(() => categoryUsage(state.txns), [state.txns]);
  const accUsage = useMemo(() => accountUsage(state.txns), [state.txns]);

  const sortedAccounts = useMemo(
    () =>
      [...state.accounts].sort((a, b) => {
        const d = (accUsage.get(b.id) ?? 0) - (accUsage.get(a.id) ?? 0);
        return d !== 0 ? d : a.sortIndex - b.sortIndex;
      }),
    [state.accounts, accUsage]
  );
  const fromAccounts = useMemo(
    () => (isTransfer ? sortedAccounts.filter((a) => a.id !== toAccId) : sortedAccounts),
    [sortedAccounts, isTransfer, toAccId]
  );
  const toAccounts = useMemo(
    () => sortedAccounts.filter((a) => a.id !== accId),
    [sortedAccounts, accId]
  );

  const handleSelectCategory = useCallback((c: Category) => {
    setCatId(c.id);
  }, []);

  const handleToggleFromAcc = useCallback((id: string) => {
    setAccId((prev) => (prev === id ? undefined : id));
  }, []);

  const handleToggleToAcc = useCallback((id: string) => {
    setToAccId((prev) => (prev === id ? undefined : id));
  }, []);

  const switchDir = useCallback((next: 'expense' | 'income' | 'transfer') => {
    if (next === dirRef.current) return;
    const order = { expense: 0, income: 1, transfer: 2 };
    setDirSlide(order[next] > order[dirRef.current] ? 'right' : 'left');
    setDir(next);
    if (next !== 'transfer') {
      // 原分类属于另一个收支体系，切方向后必须重选
      const cur = categoriesRef.current.find((c) => c.id === catIdRef.current);
      if (cur && cur.kind !== next) setCatId(undefined);
      setToAccId(undefined);
    }
  }, []);

  const pickerValue = useMemo(
    () => (showPicker ? (parseDateTime(dateDraft, timeDraft) ?? txn.date) : txn.date),
    [showPicker, dateDraft, timeDraft, txn.date]
  );

  const handleClosePicker = useCallback(() => setShowPicker(null), []);
  const handleConfirmPicker = useCallback((ts: number) => {
    if (showPickerRef.current === 'date') setDateDraft(fmtDate(ts));
    else setTimeDraft(fmtTime(ts));
  }, []);

  const dirAccent =
    dir === 'income' ? incomeColor : dir === 'transfer' ? '#5856D6' : t.accent;

  const onDelete = () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    removeTxn(txn.id);
    onClose();
  };

  const apply = () => {
    const nextName = nameDraft.trim();
    const nextAmount = Number(amtDraft.replace(',', '.'));
    const nextDate = parseDateTime(dateDraft, timeDraft);

    // 互转：金额 / 转出账户一变，两边余额都要重算，不能走普通单边 setter。
    if (dir === 'transfer') {
      const nextFrom =
        accId && accId !== toAccId ? accId : txn.accountId;
      if (!nextFrom || !toAccId) {
        Alert.alert('互转信息不完整', '请先选择转出账户和转入账户，再保存。');
        return;
      }
      if (nextFrom === toAccId) {
        Alert.alert('账户重复', '转出账户和转入账户不能是同一个。');
        return;
      }
      updateTransfer(txn.id, {
        amount:
          Number.isFinite(nextAmount) && nextAmount > 0 ? nextAmount : txn.amount,
        accountId: nextFrom,
        toAccountId: toAccId,
        merchant: nextName || txn.merchant,
        date: nextDate ?? txn.date,
      });
      onClose();
      return;
    }

    const validAmt =
      Number.isFinite(nextAmount) && nextAmount > 0 ? nextAmount : txn.amount;
    const merchantChanged = !!nextName && nextName !== txn.merchant;
    const amountChanged = validAmt !== txn.amount;
    const dirChanged = dir !== txn.direction;
    const accChanged = accId !== txn.accountId;
    const dateChanged = !!nextDate && Math.abs(nextDate - txn.date) >= 60000;

    if (dirChanged) setTxnDirection(txn.id, dir);
    if (merchantChanged) setTxnMerchant(txn.id, nextName);
    if (amountChanged) setTxnAmount(txn.id, validAmt);
    if (catId && catId !== txn.categoryId) setTxnCategory(txn.id, catId);
    if (accChanged) setTxnAccount(txn.id, accId);
    if (dateChanged && nextDate) setTxnDate(txn.id, nextDate);

    const nextNote = noteDraft.trim();
    const flagsChanged =
      excludeFromStats !== Boolean(txn.excludeFromStats) ||
      reimburseStatus !== txn.reimburseStatus ||
      nextNote !== (txn.note ?? '');
    if (flagsChanged) {
      setTxnFlags(txn.id, {
        excludeFromStats,
        reimburseStatus: reimburseStatus ?? null,
        note: nextNote,
      });
    }

    // 修改了商户名 / 金额 / 收支方向 / 账户 / 时间，且有原文记录：自动在后台触发本地 AI 解析进化
    if (
      txn.rawText &&
      (merchantChanged || amountChanged || dirChanged || accChanged || dateChanged)
    ) {
      const expectedAcc = accId
        ? state.accounts.find((a) => a.id === accId)?.name
        : undefined;
      startParseEvolution({
        txnId: txn.id,
        rawText: txn.rawText,
        expected: {
          ...(merchantChanged || dirChanged ? { merchant: nextName || txn.merchant } : {}),
          ...(amountChanged || dirChanged ? { amount: validAmt } : {}),
          ...(dirChanged ? { direction: dir } : {}),
          ...(accChanged && expectedAcc ? { accountName: expectedAcc } : {}),
          ...(dateChanged && nextDate ? { date: nextDate } : {}),
        },
      });
    }

    onClose();
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView
        contentContainerStyle={{ padding: 20, paddingTop: 24, paddingBottom: insets.bottom + 30 }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        showsVerticalScrollIndicator={false}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ width: 78 }}>
            <Text style={{ fontSize: 20, fontWeight: '700', color: t.text }}>编辑这笔</Text>
          </View>

          <View style={{ flex: 1, alignItems: 'center' }}>
            {isPairedTransfer ? (
              <View
                style={{
                  paddingHorizontal: 14,
                  paddingVertical: 6,
                  borderRadius: 99,
                  backgroundColor: '#5856D61A',
                }}
              >
                <Text style={{ fontSize: 12, color: '#5856D6', fontWeight: '700' }}>互转</Text>
              </View>
            ) : (
              <EditDirectionSegment
                value={dir}
                allowTransfer={txn.direction === 'transfer'}
                accentColor={t.accent}
                onChange={switchDir}
              />
            )}
          </View>

          <View style={{ width: 78, alignItems: 'flex-end' }}>
            <SpringPressable onPress={apply} hitSlop={10} scaleTo={0.93}>
              <View
                style={{
                  paddingHorizontal: 16,
                  paddingVertical: 7,
                  borderRadius: 99,
                  backgroundColor: dirAccent,
                }}
              >
                <Text style={{ fontSize: 14, fontWeight: '700', color: '#fff' }}>保存</Text>
              </View>
            </SpringPressable>
          </View>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'stretch', gap: 10, marginTop: 16 }}>
          <GlassCard
            radius={15}
            style={{
              flex: 1,
              minWidth: 0,
              ...(focusedField === 'name'
                ? { borderWidth: 1, borderColor: t.accent + '78' }
                : null),
            }}
          >
            <View
              style={{
                width: '100%',
                minHeight: 48,
                justifyContent: 'center',
                paddingHorizontal: 14,
                paddingVertical: 9,
              }}
            >
              <TextInput
                value={nameDraft}
                onChangeText={setNameDraft}
                onFocus={() => setFocusedField('name')}
                onBlur={() => setFocusedField((f) => (f === 'name' ? null : f))}
                placeholder={txn.merchant}
                placeholderTextColor={t.text3}
                returnKeyType="done"
                numberOfLines={1}
                style={{
                  fontSize: 15,
                  fontWeight: '600',
                  color: t.text,
                  padding: 0,
                }}
              />
            </View>
          </GlassCard>

          <GlassCard
            radius={15}
            style={{
              width: 168,
              ...(focusedField === 'amt'
                ? { borderWidth: 1, borderColor: dirAccent + '78' }
                : null),
            }}
          >
            <View
              style={{
                width: '100%',
                minHeight: 48,
                flexDirection: 'row',
                alignItems: 'center',
                paddingHorizontal: 13,
                paddingVertical: 6,
              }}
            >
              <Text style={{ fontSize: 15, color: t.text3, marginRight: 4 }}>¥</Text>
              <TextInput
                value={amtDraft}
                onChangeText={setAmtDraft}
                onFocus={() => setFocusedField('amt')}
                onBlur={() => setFocusedField((f) => (f === 'amt' ? null : f))}
                keyboardType="decimal-pad"
                placeholder="0.00"
                placeholderTextColor={t.text3}
                maxLength={12}
                numberOfLines={1}
                style={{
                  flex: 1,
                  minWidth: 0,
                  textAlign: 'right',
                  fontSize: editAmountFontSize,
                  fontWeight: '700',
                  color:
                    dir === 'income'
                      ? incomeColor
                      : dir === 'transfer'
                        ? '#5856D6'
                        : t.text,
                  padding: 0,
                  fontVariant: ['tabular-nums'],
                }}
              />
            </View>
          </GlassCard>
        </View>

        {/* 记账时间：日期、时间胶囊（图标 + 弹性按压 + 平滑旋转箭头） */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 16 }}>
          <Text style={{ width: 62, fontSize: 12.5, color: t.text2 }}>记账时间</Text>

          <SpringPressable onPress={() => setShowPicker('date')} scaleTo={0.95}>
            <GlassCard radius={13}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  paddingHorizontal: 11,
                  paddingVertical: 8,
                }}
              >
                <Ionicons name="calendar-outline" size={13.5} color={dirAccent} />
                <Text style={{ fontSize: 13.5, fontWeight: '600', color: t.text, fontVariant: ['tabular-nums'] }}>
                  {dateDraft}
                </Text>
                <AnimatedRotateChevron open={showPicker === 'date'} size={12.5} color={t.text3} />
              </View>
            </GlassCard>
          </SpringPressable>

          <SpringPressable onPress={() => setShowPicker('time')} scaleTo={0.95}>
            <GlassCard radius={13}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  paddingHorizontal: 11,
                  paddingVertical: 8,
                }}
              >
                <Ionicons name="time-outline" size={13.5} color={dirAccent} />
                <Text style={{ fontSize: 13.5, fontWeight: '600', color: t.text, fontVariant: ['tabular-nums'] }}>
                  {timeDraft}
                </Text>
                <AnimatedRotateChevron open={showPicker === 'time'} size={12.5} color={t.text3} />
              </View>
            </GlassCard>
          </SpringPressable>
        </View>

        <View style={editStyles.h16} />
        {isTransfer ? (
          <>
            <EditAccountRow
              label="转出账户"
              accounts={fromAccounts}
              selectedId={accId}
              activeBg={dirAccent}
              autoScroll
              onToggle={handleToggleFromAcc}
            />
            <View style={editStyles.mt12}>
              <EditAccountRow
                label="转入账户"
                accounts={toAccounts}
                selectedId={toAccId}
                activeBg={dirAccent}
                onToggle={handleToggleToAcc}
              />
            </View>
          </>
        ) : (
          <EditAccountRow
            accounts={sortedAccounts}
            selectedId={accId}
            activeBg={dirAccent}
            autoScroll
            onToggle={handleToggleFromAcc}
          />
        )}

        {isTransfer ? (
          <Text style={{ fontSize: 12.5, color: t.text3, marginTop: 14, marginBottom: 4 }}>
            互转不计入收支，不需要选分类
          </Text>
        ) : (
          <>
            <GlassCard radius={16} padding={12} style={{ marginTop: 14 }}>
              <TextInput
                value={noteDraft}
                onChangeText={setNoteDraft}
                placeholder="添加备注"
                placeholderTextColor={t.text3}
                style={{ fontSize: 13.5, color: t.text, paddingVertical: 2 }}
              />
              {/* 不计入收支 / 待报销 / 一键核销 单行排布 */}
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  marginTop: 10,
                }}
              >
                <SpringPressable
                  onPress={() => setExcludeFromStats((v) => !v)}
                  scaleTo={0.95}
                  style={{ flexShrink: 1 }}
                >
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 4,
                      paddingHorizontal: 9,
                      paddingVertical: 5.5,
                      borderRadius: 99,
                      backgroundColor: excludeFromStats ? t.accent + '1E' : t.fill,
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: excludeFromStats ? t.accent + '55' : 'transparent',
                    }}
                  >
                    <Ionicons
                      name={excludeFromStats ? 'eye-off' : 'eye-off-outline'}
                      size={12}
                      color={excludeFromStats ? t.accent : t.text3}
                    />
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.85}
                      style={{
                        fontSize: 11.5,
                        fontWeight: excludeFromStats ? '600' : '500',
                        color: excludeFromStats ? t.accent : t.text2,
                      }}
                    >
                      不计入收支
                    </Text>
                  </View>
                </SpringPressable>

                {dir === 'expense' ? (
                  <SpringPressable
                    onPress={() =>
                      setReimburseStatus((cur) =>
                        cur === 'done' ? undefined : cur === 'pending' ? undefined : 'pending'
                      )
                    }
                    scaleTo={0.95}
                    style={{ flexShrink: 1 }}
                  >
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 4,
                        paddingHorizontal: 9,
                        paddingVertical: 5.5,
                        borderRadius: 99,
                        backgroundColor:
                          reimburseStatus === 'pending'
                            ? '#FF950020'
                            : reimburseStatus === 'done'
                              ? '#2FBF7120'
                              : t.fill,
                        borderWidth: StyleSheet.hairlineWidth,
                        borderColor:
                          reimburseStatus === 'pending'
                            ? '#FF950055'
                            : reimburseStatus === 'done'
                              ? '#2FBF7155'
                              : 'transparent',
                      }}
                    >
                      <Ionicons
                        name={reimburseStatus === 'done' ? 'checkmark-circle' : 'receipt-outline'}
                        size={12}
                        color={
                          reimburseStatus === 'pending'
                            ? '#FF9500'
                            : reimburseStatus === 'done'
                              ? '#2FBF71'
                              : t.text3
                        }
                      />
                      <Text
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.85}
                        style={{
                          fontSize: 11.5,
                          fontWeight: reimburseStatus ? '600' : '500',
                          color:
                            reimburseStatus === 'pending'
                              ? '#FF9500'
                              : reimburseStatus === 'done'
                                ? '#2FBF71'
                                : t.text2,
                        }}
                      >
                        {reimburseStatus === 'done' ? '已报销' : '待报销'}
                      </Text>
                    </View>
                  </SpringPressable>
                ) : null}

                {dir === 'expense' &&
                txn.reimburseStatus === 'pending' &&
                reimburseStatus === 'pending' ? (
                  <SpringPressable
                    scaleTo={0.95}
                    style={{ flexShrink: 1 }}
                    onPress={() => {
                      Alert.alert(
                        '确认已报销核销？',
                        '将把这笔支出标记为「已报销」且不计入本月收支，同时自动向原账户退回同等金额余额。',
                        [
                          { text: '取消', style: 'cancel' },
                          {
                            text: '确认核销',
                            onPress: () => {
                              markTxnReimbursed(txn.id, {
                                creditAccountId: accId ?? txn.accountId,
                                excludeFromStats: true,
                              });
                              onClose();
                            },
                          },
                        ]
                      );
                    }}
                  >
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 3.5,
                        paddingHorizontal: 9,
                        paddingVertical: 5.5,
                        borderRadius: 99,
                        backgroundColor: 'rgba(47,191,113,0.14)',
                        borderWidth: StyleSheet.hairlineWidth,
                        borderColor: 'rgba(47,191,113,0.36)',
                      }}
                    >
                      <Ionicons name="checkmark-done" size={12.5} color="#2FBF71" />
                      <Text
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.85}
                        style={{ fontSize: 11.5, fontWeight: '600', color: '#2FBF71' }}
                      >
                        一键核销
                      </Text>
                    </View>
                  </SpringPressable>
                ) : null}
              </View>
            </GlassCard>

            <SlideFadeView triggerKey={dir} direction={dirSlide} distance={14} style={editStyles.mt12}>
              <GlassCard radius={20} padding={14}>
                <CategoryRowPicker
                  categories={state.categories}
                  kind={kind}
                  usage={catUsage}
                  selectedId={catId}
                  onSelect={handleSelectCategory}
                />
              </GlassCard>
            </SlideFadeView>
          </>
        )}

        {/* 删除：放到最下面，两步确认 + 快捷取消；删掉后进「我的 · 回收站」保留 7 天 */}
        <View
          style={{
            marginTop: 12,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            paddingVertical: 6,
          }}
        >
          <SpringPressable onPress={onDelete} scaleTo={0.95}>
            <View
              style={{
                paddingHorizontal: 18,
                paddingVertical: 9,
                borderRadius: 99,
                backgroundColor: confirmDelete ? '#FF3B30' : '#FF3B3014',
              }}
            >
              <Text
                style={{
                  fontSize: 13.5,
                  fontWeight: '700',
                  color: confirmDelete ? '#fff' : '#FF3B30',
                }}
              >
                {confirmDelete ? '再点一次确认删除' : '删除这笔'}
              </Text>
            </View>
          </SpringPressable>

          {confirmDelete ? (
            <FadeSlideIn enabled distance={5} durationMs={180}>
              <SpringPressable onPress={() => setConfirmDelete(false)} scaleTo={0.95}>
                <View
                  style={{
                    paddingHorizontal: 14,
                    paddingVertical: 9,
                    borderRadius: 99,
                    backgroundColor: t.fill,
                  }}
                >
                  <Text style={{ fontSize: 13, fontWeight: '600', color: t.text2 }}>取消</Text>
                </View>
              </SpringPressable>
            </FadeSlideIn>
          ) : null}
        </View>
        <Text
          style={{
            fontSize: 11,
            color: t.text3,
            textAlign: 'center',
            marginTop: 4,
          }}
        >
          删除后可在「我的 · 回收站」找回，保留 7 天
        </Text>

      </ScrollView>

      <DateTimePicker
        visible={showPicker !== null}
        value={pickerValue}
        mode={showPicker ?? 'date'}
        onClose={handleClosePicker}
        onConfirm={handleConfirmPicker}
      />
    </View>
  );
}

/** 编辑页记忆化账户横向选择条：商户名/金额/备注打字期间 0 重渲染 */
const EditAccountRow = React.memo(function EditAccountRow({
  label,
  accounts,
  selectedId,
  activeBg,
  autoScroll = false,
  onToggle,
}: {
  label?: string;
  accounts: Account[];
  selectedId?: string;
  activeBg: string;
  autoScroll?: boolean;
  onToggle: (id: string) => void;
}) {
  const t = useTheme();
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const accXRef = useRef<Record<string, number>>({});

  const scrollToAcc = useCallback((id: string) => {
    const x = accXRef.current[id];
    const ref = scrollRef.current;
    if (x == null || !ref) return;
    ref.scrollTo({ x: Math.max(0, x - 24), animated: true });
  }, []);

  useEffect(() => {
    if (!autoScroll || !selectedId) return;
    const t1 = setTimeout(() => scrollToAcc(selectedId), 0);
    const t2 = setTimeout(() => scrollToAcc(selectedId), 120);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [autoScroll, selectedId, scrollToAcc]);

  return (
    <View>
      {label ? <Text style={[editStyles.accRowLabel, { color: t.text2 }]}>{label}</Text> : null}
      <ScrollView
        ref={autoScroll ? scrollRef : undefined}
        horizontal
        showsHorizontalScrollIndicator={false}
      >
        <View style={editStyles.accRow}>
          {accounts.map((a) => {
            const on = selectedId === a.id;
            return (
              <View
                key={a.id}
                onLayout={
                  autoScroll
                    ? (e) => {
                        accXRef.current[a.id] = e.nativeEvent.layout.x;
                        if (a.id === selectedId) scrollToAcc(a.id);
                      }
                    : undefined
                }
              >
                <SpringPressable scaleTo={0.95} onPress={() => onToggle(a.id)}>
                  <View style={[editStyles.accChip, { backgroundColor: on ? activeBg : t.fill }]}>
                    <AccountAvatar account={a} color={t.text2} size={18} />
                    <Text
                      style={[
                        editStyles.accChipText,
                        {
                          color: on ? '#fff' : t.text2,
                          fontWeight: on ? '600' : '400',
                        },
                      ]}
                    >
                      {accountLabel(a)}
                    </Text>
                  </View>
                </SpringPressable>
              </View>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
});

/** 编辑页顶部方向弹簧滑块（与「记一笔」完全同源） */
const EditDirectionSegment = React.memo(function EditDirectionSegment({
  value,
  allowTransfer,
  accentColor,
  onChange,
}: {
  value: 'expense' | 'income' | 'transfer';
  allowTransfer: boolean;
  accentColor: string;
  onChange: (d: 'expense' | 'income' | 'transfer') => void;
}) {
  const t = useTheme();
  const items = useMemo<
    Array<{ key: 'expense' | 'income' | 'transfer'; label: string; color: string }>
  >(
    () => [
      { key: 'expense', label: '支出', color: accentColor },
      { key: 'income', label: '收入', color: incomeColor },
      ...(allowTransfer ? [{ key: 'transfer' as const, label: '互转', color: '#5856D6' }] : []),
    ],
    [accentColor, allowTransfer]
  );
  const [barW, setBarW] = useState(0);
  const activeIdx = Math.max(0, items.findIndex((x) => x.key === value));
  const slide = useRef(new Animated.Value(activeIdx)).current;

  useEffect(() => {
    Animated.spring(slide, {
      toValue: activeIdx,
      damping: 22,
      stiffness: 280,
      mass: 0.78,
      useNativeDriver: true,
    }).start();
  }, [activeIdx, slide]);

  const innerW = Math.max(0, barW - 6);
  const segW = innerW / items.length;
  const activeColor = items[activeIdx]?.color ?? accentColor;

  const thumbX = useMemo(
    () =>
      slide.interpolate({
        inputRange: items.map((_, i) => i),
        outputRange: items.map((_, i) => i * segW),
      }),
    [slide, items, segW]
  );

  return (
    <View
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        if (w > 0 && Math.abs(w - barW) > 0.5) setBarW(w);
      }}
      style={[
        editStyles.segTrack,
        { backgroundColor: t.fill, width: allowTransfer ? 168 : 128 },
      ]}
    >
      {segW > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            editStyles.segThumb,
            {
              width: segW,
              backgroundColor: activeColor,
              transform: [{ translateX: thumbX }],
            },
          ]}
        />
      ) : null}
      {items.map((item) => {
        const on = value === item.key;
        return (
          <Pressable key={item.key} onPress={() => onChange(item.key)} style={editStyles.segBtn}>
            <View
              style={[
                editStyles.segBtnInner,
                { backgroundColor: segW === 0 && on ? item.color : 'transparent' },
              ]}
            >
              <Text
                style={[
                  editStyles.segLabel,
                  {
                    color: on ? '#fff' : t.text2,
                    fontWeight: on ? '600' : '400',
                  },
                ]}
              >
                {item.label}
              </Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
});

const editStyles = StyleSheet.create({
  h16: { height: 16 },
  mt12: { marginTop: 12 },
  accRowLabel: { fontSize: 12.5, marginBottom: 8 },
  accRow: { flexDirection: 'row', gap: 8 },
  accChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 99,
  },
  accChipText: { fontSize: 12 },
  segTrack: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: 99,
    position: 'relative',
  },
  segThumb: {
    position: 'absolute',
    top: 3,
    bottom: 3,
    left: 3,
    borderRadius: 99,
  },
  segBtn: { flex: 1, zIndex: 1 },
  segBtnInner: { paddingVertical: 5, borderRadius: 99, alignItems: 'center' },
  segLabel: { fontSize: 12 },
});
