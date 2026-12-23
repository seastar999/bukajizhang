import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useStore } from '../store';
import { accent, moneySymbol, useTheme } from '../theme';
import { CategoryGridPicker } from './CategoryPicker';
import { GlassCard } from './Glass';
import { Category } from '../types';

/**
 * 待分类逐条过：选完自动跳下一条，不用关了再点。
 */
export const PendingReview = React.memo(function PendingReview({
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
      {visible ? <PendingReviewContent onClose={onClose} /> : null}
    </Modal>
  );
});

function PendingReviewContent({ onClose }: { onClose: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { state, setTxnCategory } = useStore();

  const pending = useMemo(
    () =>
      state.txns
        .filter((x) => x.status === 'pending')
        .sort((a, b) => b.date - a.date),
    [state.txns]
  );

  const [cursor, setCursor] = useState(0);
  const current = pending[Math.min(cursor, Math.max(pending.length - 1, 0))];
  const position = pending.length ? Math.min(cursor + 1, pending.length) : 0;
  const currentIdRef = useRef<string | undefined>(current?.id);
  currentIdRef.current = current?.id;
  const pendingLenRef = useRef(pending.length);
  pendingLenRef.current = pending.length;

  const handlePickCategory = useCallback(
    (c: Category) => {
      const id = currentIdRef.current;
      if (!id) return;
      setTxnCategory(id, c.id);
      // 当前这笔从 pending 里消失后，后面的账目会补到同一个位置，
      // 所以这里不增加 cursor；只有最后一笔才直接关闭。
      if (pendingLenRef.current <= 1) {
        onClose();
        setCursor(0);
      }
    },
    [setTxnCategory, onClose]
  );

  const next = () => {
    if (cursor + 1 >= pending.length) {
      onClose();
      setCursor(0);
    } else {
      setCursor(cursor + 1);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
        {/* 顶部：第几笔 */}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: 20,
            paddingTop: 16,
            paddingBottom: 8,
          }}
        >
          <Text style={{ fontSize: 18, fontWeight: '700', color: t.text }}>
            待分类
          </Text>
          <Text style={{ fontSize: 12.5, color: t.text3, marginLeft: 8 }}>
            {pending.length ? `第 ${position} / ${pending.length} 笔` : '全部完成'}
          </Text>
          <View style={{ flex: 1 }} />
          <Pressable onPress={onClose} hitSlop={10}>
            <Text style={{ fontSize: 15, color: accent }}>完成</Text>
          </Pressable>
        </View>

        {/* 进度条 */}
        <View
          style={{
            height: 3,
            marginHorizontal: 20,
            borderRadius: 2,
            backgroundColor: t.fill,
            overflow: 'hidden',
          }}
        >
          <View
            style={{
              width: `${pending.length ? (position / pending.length) * 100 : 0}%`,
              height: 3,
              backgroundColor: accent,
            }}
          />
        </View>

        {!current ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="checkmark-circle" size={44} color={accent} />
            <Text style={{ fontSize: 15, color: t.text, marginTop: 12 }}>
              全部认完了
            </Text>
          </View>
        ) : (
          <ScrollView
            contentContainerStyle={{
              padding: 20,
              paddingBottom: insets.bottom + 24,
            }}
            showsVerticalScrollIndicator={false}
          >
            {/* 这一笔 */}
            <GlassCard radius={20} padding={16}>
              <Text style={{ fontSize: 17, fontWeight: '600', color: t.text }}>
                {current.merchant}
              </Text>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'baseline',
                  marginTop: 6,
                }}
              >
                <Text style={{ fontSize: 24, fontWeight: '700', color: t.text }}>
                  {moneySymbol(current.amount)}
                </Text>
                <Text style={{ fontSize: 11.5, color: t.text3, marginLeft: 8 }}>
                  {new Date(current.date).toLocaleDateString('zh-CN')}
                </Text>
              </View>
            </GlassCard>

            <Text style={{ fontSize: 12.5, color: t.text2, marginTop: 18, marginBottom: 8 }}>
              归到哪个分类
            </Text>

            <GlassCard radius={20} padding={14}>
              <CategoryGridPicker
                categories={state.categories}
                kind={current.direction === 'income' ? 'income' : 'expense'}
                selectedId={current.categoryId}
                onSelect={handlePickCategory}
              />
            </GlassCard>

            {/* 跳过 */}
            <Pressable onPress={next} style={{ marginTop: 16, alignItems: 'center' }}>
              <Text style={{ fontSize: 13.5, color: t.text2 }}>跳过这一笔</Text>
            </Pressable>
          </ScrollView>
        )}
      </View>
  );
}
