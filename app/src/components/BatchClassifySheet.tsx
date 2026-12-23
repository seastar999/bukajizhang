import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, Switch, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useStore } from '../store';
import { income as incomeColor, moneySymbol, useTheme } from '../theme';
import { BottomSheet } from './Sheet';
import { ShimmerLine, SpringPressable, ThinkingDots } from './Motion';
import {
  batchClassifyTxnsWithAi,
  SmartClassifySuggestion,
} from '../ai/smartClassify';

function fmtShortDate(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
}

export const BatchClassifySheet = React.memo(function BatchClassifySheet({
  visible,
  onClose,
  onCompleted,
}: {
  visible: boolean;
  onClose: () => void;
  onCompleted?: (count: number, learnedCount: number) => void;
}) {
  return (
    <BottomSheet visible={visible} onClose={onClose} maxHeightRatio={0.86}>
      <BatchClassifyContent visible={visible} onClose={onClose} onCompleted={onCompleted} />
    </BottomSheet>
  );
});

function BatchClassifyContent({
  visible,
  onClose,
  onCompleted,
}: {
  visible: boolean;
  onClose: () => void;
  onCompleted?: (count: number, learnedCount: number) => void;
}) {
  const t = useTheme();
  const { state, setTxnCategory, addRule } = useStore();
  const [loading, setLoading] = useState(false);
  const [suggestions, setSuggestions] = useState<SmartClassifySuggestion[]>([]);
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [alsoLearn, setAlsoLearn] = useState(true);
  const [hintMsg, setHintMsg] = useState('');
  const [usedLlm, setUsedLlm] = useState(false);

  const signalRef = useRef<{ cancelled: boolean } | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  const uncategorizedCount = useMemo(
    () => state.txns.filter((x) => x.direction !== 'transfer' && !x.categoryId).length,
    [state.txns]
  );

  const runAnalysis = useCallback(async () => {
    if (signalRef.current) signalRef.current.cancelled = true;
    const signal = { cancelled: false };
    signalRef.current = signal;

    const snap = stateRef.current;
    const targets = snap.txns
      .filter((x) => x.direction !== 'transfer' && !x.categoryId)
      .sort((a, b) => b.date - a.date)
      .slice(0, 8);

    if (targets.length === 0) {
      setSuggestions([]);
      setSelectedIds({});
      setHintMsg('');
      setLoading(false);
      return;
    }

    setLoading(true);
    setHintMsg('');
    try {
      const res = await batchClassifyTxnsWithAi({
        targets,
        historyTxns: snap.txns,
        categories: snap.categories,
        rules: snap.rules,
        allowLlm: true,
        signal,
      });
      if (signal.cancelled) return;
      setSuggestions(res.suggestions);
      setUsedLlm(res.usedLlm);
      const initSel: Record<string, boolean> = {};
      for (const s of res.suggestions) initSel[s.txnId] = true;
      setSelectedIds(initSel);
      if (res.suggestions.length === 0) {
        setHintMsg(
          res.llmError ??
            '暂未匹配到高把握分类，建议前往「我的 → 离线大模型」下载模型后重试。'
        );
      } else if (res.llmError) {
        setHintMsg(res.llmError);
      }
    } catch {
      if (!signal.cancelled) {
        setHintMsg('本地分析中断，请稍后重试');
      }
    } finally {
      if (!signal.cancelled) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (visible) {
      void runAnalysis();
    } else {
      if (signalRef.current) {
        signalRef.current.cancelled = true;
        signalRef.current = null;
      }
      setLoading(false);
    }
    return () => {
      if (signalRef.current) {
        signalRef.current.cancelled = true;
        signalRef.current = null;
      }
    };
  }, [visible, runAnalysis]);

  const checkedItems = useMemo(
    () => suggestions.filter((s) => selectedIds[s.txnId]),
    [suggestions, selectedIds]
  );

  const handleApply = () => {
    if (checkedItems.length === 0) return;
    const snap = stateRef.current;
    const existingKws = new Set(
      snap.rules
        .filter((r) => r.enabled && r.kind === 'category')
        .map((r) => `${r.keyword.trim().toLowerCase()}|${r.targetId ?? ''}`)
    );

    let learnedCount = 0;
    const addedThisBatch = new Set<string>();

    for (const s of checkedItems) {
      setTxnCategory(s.txnId, s.categoryId);
      if (alsoLearn && s.canCreateRule) {
        const kw = s.merchant.trim();
        const dedupKey = `${kw.toLowerCase()}|${s.categoryId}`;
        if (kw.length >= 2 && !existingKws.has(dedupKey) && !addedThisBatch.has(dedupKey)) {
          addedThisBatch.add(dedupKey);
          addRule({
            kind: 'category',
            keyword: kw,
            targetId: s.categoryId,
            priority: 95,
            enabled: true,
            provenance: 'synthesized',
          });
          learnedCount += 1;
        }
      }
    }

    onCompleted?.(checkedItems.length, learnedCount);
    onClose();
  };

  return (
    <View style={{ paddingHorizontal: 18, paddingTop: 6, flexShrink: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View
            style={{
              width: 34,
              height: 34,
              borderRadius: 11,
              backgroundColor: '#AF52DE18',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="sparkles" size={17} color="#AF52DE" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 17, fontWeight: '700', color: t.text }}>
              智能批量归类
            </Text>
            <Text
              style={{
                fontSize: 11.5,
                color: t.text3,
                marginTop: 1,
                fontVariant: ['tabular-nums'],
              }}
            >
              {loading
                ? `正在分析待分类账单（共 ${uncategorizedCount} 笔）`
                : suggestions.length > 0
                  ? uncategorizedCount > 8
                    ? `本批匹配 ${suggestions.length} 笔（共 ${uncategorizedCount} 笔待分类）${usedLlm ? ' · 离线 AI' : ''}`
                    : `已为 ${suggestions.length} 笔匹配建议分类${usedLlm ? ' · 离线 AI' : ' · 本地习惯'}`
                  : `当前待分类 ${uncategorizedCount} 笔`}
            </Text>
          </View>
          <SpringPressable onPress={onClose} hitSlop={10} scaleTo={0.92}>
            <View
              style={{
                width: 30,
                height: 30,
                borderRadius: 15,
                backgroundColor: t.fill,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name="close" size={16} color={t.text2} />
            </View>
          </SpringPressable>
        </View>

        {loading ? (
          <View
            style={{
              marginTop: 16,
              padding: 24,
              borderRadius: 18,
              backgroundColor: t.fill,
              alignItems: 'center',
            }}
          >
            <ThinkingDots color="#AF52DE" size={6} gap={5} />
            <Text style={{ fontSize: 13.5, fontWeight: '600', color: t.text, marginTop: 12 }}>
              正在结合历史习惯与离线 AI 推断分类
            </Text>
            <Text style={{ fontSize: 11.5, color: t.text3, marginTop: 4 }}>
              全过程留在手机本地，所有修改需你确认才生效
            </Text>
            <ShimmerLine
              color="#AF52DE"
              trackColor={t.surface}
              height={3}
              style={{ width: '72%', marginTop: 14 }}
            />
          </View>
        ) : suggestions.length === 0 ? (
          <View
            style={{
              marginTop: 16,
              padding: 22,
              borderRadius: 18,
              backgroundColor: t.fill,
              alignItems: 'center',
            }}
          >
            <View
              style={{
                width: 46,
                height: 46,
                borderRadius: 14,
                backgroundColor:
                  uncategorizedCount === 0 ? 'rgba(47,191,113,0.14)' : t.accent + '18',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons
                name={uncategorizedCount === 0 ? 'checkmark-circle-outline' : 'sparkles-outline'}
                size={24}
                color={uncategorizedCount === 0 ? incomeColor : t.accent}
              />
            </View>
            <Text style={{ fontSize: 15, fontWeight: '600', color: t.text, marginTop: 10 }}>
              {uncategorizedCount === 0 ? '所有账单均已分类整齐' : '暂未找到可直接套用的分类建议'}
            </Text>
            {hintMsg ? (
              <Text
                style={{
                  fontSize: 12,
                  color: t.text3,
                  textAlign: 'center',
                  lineHeight: 18,
                  marginTop: 6,
                }}
              >
                {hintMsg}
              </Text>
            ) : null}
          </View>
        ) : (
          <>
            {hintMsg ? (
              <View
                style={{
                  marginTop: 10,
                  paddingHorizontal: 11,
                  paddingVertical: 7,
                  borderRadius: 10,
                  backgroundColor: t.fill,
                }}
              >
                <Text style={{ fontSize: 11.5, color: t.text2 }}>{hintMsg}</Text>
              </View>
            ) : null}

            <ScrollView
              style={{ marginTop: 12, flexShrink: 1 }}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ gap: 8, paddingBottom: 8 }}
            >
              {suggestions.map((s) => {
                const checked = Boolean(selectedIds[s.txnId]);
                const badgeBg =
                  s.source === 'ai'
                    ? '#AF52DE1A'
                    : s.source === 'history'
                      ? t.accent + '18'
                      : 'rgba(47,191,113,0.14)';
                const badgeColor =
                  s.source === 'ai'
                    ? '#AF52DE'
                    : s.source === 'history'
                      ? t.accent
                      : incomeColor;
                const badgeLabel =
                  s.source === 'ai' ? 'AI 语义' : s.source === 'history' ? '历史习惯' : '词典';

                return (
                  <SpringPressable
                    key={s.txnId}
                    onPress={() =>
                      setSelectedIds((prev) => ({ ...prev, [s.txnId]: !prev[s.txnId] }))
                    }
                    scaleTo={0.985}
                  >
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 10,
                        padding: 12,
                        borderRadius: 15,
                        backgroundColor: t.fill,
                        borderWidth: 1.5,
                        borderColor: checked ? t.accent + '55' : 'transparent',
                        opacity: checked ? 1 : 0.58,
                      }}
                    >
                      <Ionicons
                        name={checked ? 'checkbox' : 'square-outline'}
                        size={20}
                        color={checked ? t.accent : t.text3}
                      />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Text
                            numberOfLines={1}
                            style={{ fontSize: 14, fontWeight: '600', color: t.text, flexShrink: 1 }}
                          >
                            {s.merchant}
                          </Text>
                          <View
                            style={{
                              paddingHorizontal: 6,
                              paddingVertical: 1.5,
                              borderRadius: 6,
                              backgroundColor: badgeBg,
                            }}
                          >
                            <Text style={{ fontSize: 10, fontWeight: '600', color: badgeColor }}>
                              {badgeLabel}
                            </Text>
                          </View>
                        </View>
                        <Text
                          numberOfLines={1}
                          style={{
                            fontSize: 12,
                            fontWeight: '600',
                            color: t.accent,
                            marginTop: 3,
                          }}
                        >
                          → {s.categoryPath}
                        </Text>
                        <Text numberOfLines={1} style={{ fontSize: 11, color: t.text3, marginTop: 2 }}>
                          {fmtShortDate(s.date)} · {s.reason}
                        </Text>
                      </View>
                      <Text
                        style={{
                          fontSize: 14.5,
                          fontWeight: '700',
                          fontVariant: ['tabular-nums'],
                          color: s.direction === 'income' ? incomeColor : t.text,
                        }}
                      >
                        {s.direction === 'income' ? '+' : '−'}
                        {moneySymbol(s.amount)}
                      </Text>
                    </View>
                  </SpringPressable>
                );
              })}
            </ScrollView>

            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingVertical: 8,
                paddingHorizontal: 2,
                flexShrink: 0,
              }}
            >
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: t.text }}>
                  顺便沉淀为已学习规则
                </Text>
                <Text style={{ fontSize: 11, color: t.text3, marginTop: 1 }}>
                  下次遇到同类商户自动归类，无需再手动整理
                </Text>
              </View>
              <Switch
                value={alsoLearn}
                onValueChange={setAlsoLearn}
                trackColor={{ false: t.fill, true: t.accent }}
              />
            </View>

            <SpringPressable
              onPress={handleApply}
              disabled={checkedItems.length === 0}
              scaleTo={0.975}
              style={{ marginTop: 6, flexShrink: 0 }}
            >
              <View
                style={{
                  height: 45,
                  borderRadius: 14,
                  backgroundColor: checkedItems.length > 0 ? t.accent : t.fill,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text
                  style={{
                    fontSize: 14.5,
                    fontWeight: '700',
                    color: checkedItems.length > 0 ? '#fff' : t.text3,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  应用已选（{checkedItems.length} 笔）
                </Text>
              </View>
            </SpringPressable>
          </>
        )}
      </View>
  );
}
