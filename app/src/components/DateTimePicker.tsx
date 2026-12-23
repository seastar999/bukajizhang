import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { accent, useTheme } from '../theme';

const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const HOURS = Array.from({ length: 24 }, (_, h) => h);
const MINUTES = Array.from({ length: 60 }, (_, m) => m);
const ITEM_H = 38;

const pad = (n: number) => String(n).padStart(2, '0');

function sameDay(a: Date, b: Date) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export const DateTimePicker = React.memo(function DateTimePicker({
  visible,
  value,
  mode,
  onClose,
  onConfirm,
}: {
  visible: boolean;
  value: number;
  mode: 'date' | 'time';
  onClose: () => void;
  onConfirm: (ts: number) => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      {visible ? (
        <DateTimePickerContent
          value={value}
          mode={mode}
          onClose={onClose}
          onConfirm={onConfirm}
        />
      ) : null}
    </Modal>
  );
});

function DateTimePickerContent({
  value,
  mode,
  onClose,
  onConfirm,
}: {
  value: number;
  mode: 'date' | 'time';
  onClose: () => void;
  onConfirm: (ts: number) => void;
}) {
  const t = useTheme();

  const hoursRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const minsRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);

  const initDate = useMemo(() => new Date(value), [value]);
  const [month, setMonth] = useState(
    () => new Date(initDate.getFullYear(), initDate.getMonth(), 1)
  );
  const [date, setDate] = useState(initDate);
  const [hour, setHour] = useState(initDate.getHours());
  const [minute, setMinute] = useState(initDate.getMinutes());
  const prevValueRef = useRef(value);

  useEffect(() => {
    if (prevValueRef.current === value) return;
    prevValueRef.current = value;
    const d = new Date(value);
    setDate(d);
    setHour(d.getHours());
    setMinute(d.getMinutes());
    setMonth(new Date(d.getFullYear(), d.getMonth(), 1));
  }, [value]);

  useEffect(() => {
    if (mode !== 'time') return;
    const d = new Date(value);
    const h = d.getHours();
    const m = d.getMinutes();
    const t1 = setTimeout(() => {
      hoursRef.current?.scrollTo({ y: h * ITEM_H, animated: false });
      minsRef.current?.scrollTo({ y: m * ITEM_H, animated: false });
    }, 30);
    return () => clearTimeout(t1);
  }, [mode, value]);

  const settle = (y: number, max: number, setter: (v: number) => void) => {
    const idx = Math.max(0, Math.min(max, Math.round(y / ITEM_H)));
    setter(idx);
  };

  const cells = useMemo(() => {
    const first = new Date(month.getFullYear(), month.getMonth(), 1);
    const offset = first.getDay();
    const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    const list: (number | null)[] = [];
    for (let i = 0; i < offset; i++) list.push(null);
    for (let d = 1; d <= days; d++) list.push(d);
    while (list.length % 7 !== 0) list.push(null);
    return list;
  }, [month]);

  const todayRef = useMemo(() => new Date(), []);

  const pickDay = (d: number) => {
    setDate(new Date(month.getFullYear(), month.getMonth(), d));
  };

  const shiftMonth = (delta: number) => {
    setMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() + delta, 1));
  };

  const confirm = () => {
    const ts =
      mode === 'date'
        ? new Date(
            date.getFullYear(),
            date.getMonth(),
            date.getDate(),
            initDate.getHours(),
            initDate.getMinutes(),
            0,
            0
          ).getTime()
        : new Date(
            initDate.getFullYear(),
            initDate.getMonth(),
            initDate.getDate(),
            hour,
            minute,
            0,
            0
          ).getTime();
    onConfirm(ts);
    onClose();
  };

  const monthYear = month.getFullYear();
  const monthIdx = month.getMonth();

  return (
    <View style={styles.backdrop}>
      <Pressable style={styles.backdropDismiss} onPress={onClose} />

      <View style={[styles.card, { backgroundColor: t.bg }]}>
        <View style={styles.headerRow}>
          <Pressable onPress={onClose} hitSlop={10}>
            <Text style={[styles.cancelText, { color: t.text2 }]}>取消</Text>
          </Pressable>
          <Text style={[styles.titleText, { color: t.text }]}>
            {mode === 'date' ? '选择日期' : '选择时间'}
          </Text>
          <Pressable onPress={confirm} hitSlop={10}>
            <Text style={styles.confirmText}>完成</Text>
          </Pressable>
        </View>

        {mode === 'date' ? (
          <>
            {/* 月份切换 */}
            <View style={styles.monthNav}>
              <Pressable onPress={() => shiftMonth(-1)} hitSlop={10}>
                <Ionicons name="chevron-back" size={18} color={t.text2} />
              </Pressable>
              <Text style={[styles.monthLabel, { color: t.text }]}>
                {monthYear} 年 {monthIdx + 1} 月
              </Text>
              <Pressable onPress={() => shiftMonth(1)} hitSlop={10}>
                <Ionicons name="chevron-forward" size={18} color={t.text2} />
              </Pressable>
            </View>

            {/* 星期 */}
            <View style={styles.weekRow}>
              {WEEK.map((w) => (
                <Text key={w} style={[styles.weekCell, { color: t.text3 }]}>
                  {w}
                </Text>
              ))}
            </View>

            {/* 日期网格 */}
            <View style={styles.dayGrid}>
              {cells.map((d, i) => {
                if (d == null) {
                  return <View key={`e${i}`} style={styles.dayCell} />;
                }
                const cur = new Date(monthYear, monthIdx, d);
                const on = sameDay(cur, date);
                const isToday = sameDay(cur, todayRef);
                return (
                  <Pressable
                    key={`${monthYear}-${monthIdx}-${d}`}
                    onPress={() => pickDay(d)}
                    style={styles.dayCell}
                  >
                    <View
                      style={[
                        styles.dayBubble,
                        on ? styles.dayBubbleOn : null,
                      ]}
                    >
                      <Text
                        style={[
                          styles.dayText,
                          {
                            color: on ? '#fff' : isToday ? accent : t.text,
                            fontWeight: on || isToday ? '700' : '400',
                          },
                        ]}
                      >
                        {d}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </>
        ) : null}

        {/* 时间：滚轮 */}
        {mode === 'time' ? (
          <View style={styles.timeSection}>
            <View style={styles.wheelBox}>
              {/* 中间选中条 */}
              <View
                pointerEvents="none"
                style={[styles.wheelHighlight, { backgroundColor: t.fill }]}
              />

              <ScrollView
                ref={(r) => {
                  hoursRef.current = r as React.ComponentRef<typeof ScrollView> | null;
                }}
                showsVerticalScrollIndicator={false}
                snapToInterval={ITEM_H}
                decelerationRate="fast"
                contentContainerStyle={styles.wheelContent}
                style={styles.flex1}
                onMomentumScrollEnd={(e) =>
                  settle(e.nativeEvent.contentOffset.y, 23, setHour)
                }
                onScrollEndDrag={(e) =>
                  settle(e.nativeEvent.contentOffset.y, 23, setHour)
                }
              >
                {HOURS.map((h) => (
                  <View key={h} style={styles.wheelItem}>
                    <Text
                      style={[
                        styles.wheelText,
                        {
                          fontWeight: h === hour ? '700' : '400',
                          color: h === hour ? t.text : t.text3,
                        },
                      ]}
                    >
                      {pad(h)}
                    </Text>
                  </View>
                ))}
              </ScrollView>

              <Text style={[styles.wheelColon, { color: t.text3 }]}>:</Text>

              <ScrollView
                ref={(r) => {
                  minsRef.current = r as React.ComponentRef<typeof ScrollView> | null;
                }}
                showsVerticalScrollIndicator={false}
                snapToInterval={ITEM_H}
                decelerationRate="fast"
                contentContainerStyle={styles.wheelContent}
                style={styles.flex1}
                onMomentumScrollEnd={(e) =>
                  settle(e.nativeEvent.contentOffset.y, 59, setMinute)
                }
                onScrollEndDrag={(e) =>
                  settle(e.nativeEvent.contentOffset.y, 59, setMinute)
                }
              >
                {MINUTES.map((m) => (
                  <View key={m} style={styles.wheelItem}>
                    <Text
                      style={[
                        styles.wheelText,
                        {
                          fontWeight: m === minute ? '700' : '400',
                          color: m === minute ? t.text : t.text3,
                        },
                      ]}
                    >
                      {pad(m)}
                    </Text>
                  </View>
                ))}
              </ScrollView>
            </View>

            <View style={styles.timeFooter}>
              <Text style={[styles.timeHint, { color: t.text3 }]}>上下滑动选择</Text>
              <Pressable
                onPress={() => {
                  const n = new Date();
                  setHour(n.getHours());
                  setMinute(n.getMinutes());
                  hoursRef.current?.scrollTo({ y: n.getHours() * ITEM_H, animated: true });
                  minsRef.current?.scrollTo({ y: n.getMinutes() * ITEM_H, animated: true });
                }}
                hitSlop={8}
              >
                <Text style={styles.nowBtn}>现在</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.28)',
  },
  backdropDismiss: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
  card: {
    width: '88%',
    maxWidth: 380,
    borderRadius: 24,
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 18,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center' },
  cancelText: { fontSize: 15 },
  titleText: { flex: 1, textAlign: 'center', fontSize: 16, fontWeight: '700' },
  confirmText: { fontSize: 15, fontWeight: '700', color: accent },
  monthNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
    gap: 18,
  },
  monthLabel: { fontSize: 15, fontWeight: '600', width: 110, textAlign: 'center' },
  weekRow: { flexDirection: 'row', marginTop: 12 },
  weekCell: { flex: 1, textAlign: 'center', fontSize: 11 },
  dayGrid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 4 },
  dayCell: {
    width: `${100 / 7}%`,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayBubble: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayBubbleOn: { backgroundColor: accent },
  dayText: { fontSize: 14 },
  timeSection: { marginTop: 20 },
  wheelBox: {
    alignSelf: 'center',
    width: 190,
    height: 114,
    flexDirection: 'row',
    alignItems: 'center',
  },
  wheelHighlight: {
    position: 'absolute',
    left: 8,
    right: 8,
    top: 38,
    height: 38,
    borderRadius: 12,
  },
  wheelContent: { paddingVertical: 38 },
  wheelItem: { height: ITEM_H, alignItems: 'center', justifyContent: 'center' },
  wheelText: { fontSize: 22, fontVariant: ['tabular-nums'] },
  wheelColon: { fontSize: 20, marginHorizontal: 2 },
  timeFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
    paddingHorizontal: 8,
  },
  timeHint: { fontSize: 11 },
  nowBtn: { fontSize: 12.5, color: accent },
});
