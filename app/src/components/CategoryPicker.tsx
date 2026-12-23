import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppIcon } from './AppIcon';
import { Category, CategoryKind } from '../types';
import { accent, useTheme } from '../theme';
import { Hairline, IconBadge } from './Glass';

type Props = {
  categories: Category[];
  kind: CategoryKind;
  selectedId?: string;
  onSelect: (c: Category) => void;
  /** 分类被使用过的次数，用来把常用的排在前面 */
  usage?: Map<string, number>;
};

type GridProps = Props & { visible?: boolean };

/**
 * 折叠式分类选择器。
 * 大类默认收起，只有"当前选中的分类所在的大类"自动展开。
 */
export function CategoryPicker({ categories, kind, selectedId, onSelect }: Props) {
  const t = useTheme();

  const roots = useMemo(
    () =>
      categories
        .filter((c) => !c.parentId && c.kind === kind && c.enabled)
        .sort((a, b) => a.sortIndex - b.sortIndex),
    [categories, kind]
  );

  const childrenOf = useMemo(
    () => (rootId: string) =>
      categories
        .filter((c) => c.parentId === rootId && c.enabled)
        .sort((a, b) => a.sortIndex - b.sortIndex),
    [categories]
  );

  const selected = categories.find((c) => c.id === selectedId);

  const [expanded, setExpanded] = useState<Set<string>>(() => {
    const init = new Set<string>();
    if (selected?.parentId) init.add(selected.parentId);
    return init;
  });

  const toggle = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };


  return (
    <View>
      {roots.map((root, i) => {
        const kids = childrenOf(root.id);
        const isOpen = expanded.has(root.id);
        const pickedChild = kids.find((k) => k.id === selectedId);
        const isRootPicked = selectedId === root.id;

        return (
          <View key={root.id}>
            {i > 0 ? <Hairline style={{ marginLeft: 56, marginRight: 10 }} /> : null}

            {/* 大类行 */}
            <Pressable
              onPress={() => {
                if (kids.length === 0) onSelect(root);
                else toggle(root.id);
              }}
            >
              {({ pressed }) => (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 12,
                    paddingVertical: 11,
                    paddingHorizontal: 10,
                    opacity: pressed ? 0.6 : 1,
                  }}
                >
                  <IconBadge name={root.icon} color={root.color} size={36} />
                  <Text style={{ fontSize: 15, fontWeight: '500', color: t.text }}>
                    {root.name}
                  </Text>

                  <View style={{ flex: 1 }} />

                  {pickedChild ? (
                    <Text style={{ fontSize: 12, color: accent, fontWeight: '500' }}>
                      {pickedChild.name}
                    </Text>
                  ) : null}
                  {isRootPicked ? (
                    <Ionicons name="checkmark" size={15} color={accent} />
                  ) : null}

                  {kids.length > 0 ? (
                    <Ionicons
                      name={isOpen ? 'chevron-up' : 'chevron-down'}
                      size={14}
                      color={t.text3}
                    />
                  ) : null}
                </View>
              )}
            </Pressable>

            {/* 小类行 */}
            {isOpen
              ? kids.map((child) => {
                  const on = child.id === selectedId;
                  return (
                    <Pressable key={child.id} onPress={() => onSelect(child)}>
                      {({ pressed }) => (
                        <View
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 10,
                            paddingVertical: 9,
                            paddingLeft: 26,
                            paddingRight: 10,
                            backgroundColor: pressed ? t.fill : 'transparent',
                          }}
                        >
                          <View
                            style={{
                              width: 3,
                              height: 18,
                              borderRadius: 2,
                              backgroundColor: child.color + '55',
                            }}
                          />
                          <IconBadge name={child.icon} color={child.color} size={28} />
                          <Text
                            style={{
                              fontSize: 14,
                              color: on ? accent : t.text2,
                              fontWeight: on ? '600' : '400',
                            }}
                          >
                            {child.name}
                          </Text>
                          <View style={{ flex: 1 }} />
                          {on ? <Ionicons name="checkmark" size={14} color={accent} /> : null}
                        </View>
                      )}
                    </Pressable>
                  );
                })
              : null}
          </View>
        );
      })}
    </View>
  );
}

/**
 * 横向分类选择：大类固定在左侧，小类在右侧横向滑动。
 * 用于「记一笔」和「改分类」这种空间紧张的界面。
 * 单遍 O(C) 分桶 + 每行独立 React.memo，点击小类仅重绘 1~2 行，其余大类行 0 重渲染。
 */
const CategoryRow = React.memo(function CategoryRow({
  root,
  nodes,
  labelW,
  isFirst,
  selectedInRowId,
  onSelect,
}: {
  root: Category;
  nodes: Category[];
  labelW: number;
  isFirst: boolean;
  selectedInRowId?: string;
  onSelect: (c: Category) => void;
}) {
  const t = useTheme();
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const chipXRef = useRef<Record<string, number>>({});
  const scrollXRef = useRef(0);

  const scrollToChip = useCallback((id: string) => {
    const x = chipXRef.current[id];
    const ref = scrollRef.current;
    if (x == null || !ref) return;
    // 维持原来的滚动位置：选中项左边留 40pt 余量
    const target = Math.max(0, x - 40);
    if (Math.abs(scrollXRef.current - target) < 2) return;
    ref.scrollTo({ x: target, animated: true });
  }, []);

  useEffect(() => {
    if (!selectedInRowId) return;
    const r = requestAnimationFrame(() => scrollToChip(selectedInRowId));
    const timer = setTimeout(() => scrollToChip(selectedInRowId), 240);
    return () => {
      cancelAnimationFrame(r);
      clearTimeout(timer);
    };
  }, [selectedInRowId, scrollToChip]);

  const isRootSelected = selectedInRowId === root.id;

  return (
    <View style={[rowStyles.rowWrap, !isFirst ? rowStyles.rowGap : null]}>
      <Pressable
        onPress={() => onSelect(root)}
        style={[
          rowStyles.rootBtn,
          {
            width: labelW,
            backgroundColor: isRootSelected ? root.color + '1F' : 'transparent',
          },
        ]}
      >
        <View style={[rowStyles.rootIconBox, { backgroundColor: root.color + '1F' }]}>
          <AppIcon name={root.icon} size={10} color={root.color} />
        </View>
        <Text numberOfLines={1} style={[rowStyles.rootName, { color: t.text3 }]}>
          {root.name}
        </Text>
      </Pressable>

      <View style={[rowStyles.divider, { backgroundColor: t.text3 + '33' }]} />

      <ScrollView
        ref={scrollRef}
        horizontal
        keyboardShouldPersistTaps="always"
        showsHorizontalScrollIndicator={false}
        onScroll={(e) => {
          scrollXRef.current = e.nativeEvent.contentOffset.x;
        }}
        scrollEventThrottle={32}
        style={rowStyles.scroll}
        contentContainerStyle={rowStyles.scrollContent}
      >
        {nodes.map((n) => {
          const on = n.id === selectedInRowId;
          return (
            <Pressable
              key={n.id}
              onPress={() => onSelect(n)}
              onLayout={(e) => {
                chipXRef.current[n.id] = e.nativeEvent.layout.x;
                if (n.id === selectedInRowId) scrollToChip(n.id);
              }}
            >
              <View style={[rowStyles.chip, { backgroundColor: on ? n.color : t.fill }]}>
                <AppIcon name={n.icon} size={12} color={on ? '#fff' : t.text3} />
                <Text
                  style={[
                    rowStyles.chipText,
                    {
                      color: on ? '#fff' : t.text2,
                      fontWeight: on ? '600' : '400',
                    },
                  ]}
                >
                  {n.name}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
});

const rowStyles = StyleSheet.create({
  rowWrap: { flexDirection: 'row', alignItems: 'center' },
  rowGap: { marginTop: 10 },
  rootBtn: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginRight: 10,
    paddingLeft: 8,
    paddingRight: 8,
    paddingVertical: 6,
    borderRadius: 10,
  },
  rootIconBox: {
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rootName: { fontSize: 11, fontWeight: '600' },
  divider: { width: 1, height: 18, borderRadius: 1, marginRight: 10 },
  scroll: { flex: 1 },
  scrollContent: { gap: 6, paddingRight: 4 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  chipText: { fontSize: 12 },
});

function CategoryRowPickerBase({
  categories,
  kind,
  selectedId,
  onSelect,
  usage,
}: Props) {
  // 单遍 O(C) 分桶 + 建索引，彻底消除大类排序内的重复全表过滤
  const { roots, nodesByRoot, catById, labelW } = useMemo(() => {
    const byId = new Map<string, Category>();
    const rawRoots: Category[] = [];
    const rawKids = new Map<string, Category[]>();

    for (const c of categories) {
      byId.set(c.id, c);
      if (!c.enabled) continue;
      if (!c.parentId) {
        if (c.kind === kind) rawRoots.push(c);
      } else {
        const list = rawKids.get(c.parentId);
        if (list) list.push(c);
        else rawKids.set(c.parentId, [c]);
      }
    }

    const times = (id: string) => usage?.get(id) ?? 0;
    const rootScore = new Map<string, number>();
    const sortedNodes = new Map<string, Category[]>();

    for (const r of rawRoots) {
      const kids = rawKids.get(r.id);
      if (kids && kids.length > 0) {
        let sum = 0;
        for (const k of kids) sum += times(k.id);
        rootScore.set(r.id, sum);
        if (usage) {
          kids.sort((a, b) => {
            const d = times(b.id) - times(a.id);
            return d !== 0 ? d : a.sortIndex - b.sortIndex;
          });
        } else {
          kids.sort((a, b) => a.sortIndex - b.sortIndex);
        }
        sortedNodes.set(r.id, kids);
      } else {
        rootScore.set(r.id, times(r.id));
        sortedNodes.set(r.id, [r]);
      }
    }

    rawRoots.sort((a, b) => {
      if (usage) {
        const d = (rootScore.get(b.id) ?? 0) - (rootScore.get(a.id) ?? 0);
        if (d !== 0) return d;
      }
      return a.sortIndex - b.sortIndex;
    });

    let maxW = 70;
    for (const r of rawRoots) {
      const w = r.name.length * 11 + 40;
      if (w > maxW) maxW = w;
    }

    return {
      roots: rawRoots,
      nodesByRoot: sortedNodes,
      catById: byId,
      labelW: maxW,
    };
  }, [categories, kind, usage]);

  const selectedRootId = selectedId
    ? (catById.get(selectedId)?.parentId ?? selectedId)
    : undefined;

  return (
    <View>
      {roots.map((root, i) => (
        <CategoryRow
          key={root.id}
          root={root}
          nodes={nodesByRoot.get(root.id) ?? [root]}
          labelW={labelW}
          isFirst={i === 0}
          selectedInRowId={selectedRootId === root.id ? selectedId : undefined}
          onSelect={onSelect}
        />
      ))}
    </View>
  );
}

const CategoryRowPicker = React.memo(CategoryRowPickerBase);
export { CategoryRowPicker };

/**
 * 分类网格选择器：和「分类管理」一致的样式
 * —— 大类标题（图标 + 名称）+ 小类彩色 chips 横向条
 * 单遍 O(C) 分桶 + 逐块 React.memo，点击小类仅重绘 1~2 块大类（覆盖待分类、规则页、我的已学习规则）
 */
const CategoryGridSection = React.memo(function CategoryGridSection({
  root,
  nodes,
  selectedInSectionId,
  onSelect,
}: {
  root: Category;
  nodes: Category[];
  selectedInSectionId?: string;
  onSelect: (c: Category) => void;
}) {
  const t = useTheme();
  const isRootOn = selectedInSectionId === root.id;

  return (
    <View style={gridStyles.sectionWrap}>
      <Pressable
        onPress={() => onSelect(root)}
        style={[
          gridStyles.rootHeader,
          { backgroundColor: isRootOn ? root.color + '1F' : 'transparent' },
        ]}
      >
        <IconBadge name={root.icon} color={root.color} size={24} />
        <Text style={[gridStyles.rootTitle, { color: t.text }]}>{root.name}</Text>
        {isRootOn ? <Ionicons name="checkmark" size={13} color={root.color} /> : null}
      </Pressable>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={gridStyles.scrollContent}
        keyboardShouldPersistTaps="always"
      >
        {nodes.map((n) => {
          const on = n.id === selectedInSectionId;
          return (
            <Pressable key={n.id} onPress={() => onSelect(n)}>
              {({ pressed }) => (
                <View
                  style={[
                    gridStyles.chip,
                    {
                      backgroundColor: on ? n.color : n.color + '1A',
                      opacity: pressed ? 0.6 : 1,
                    },
                  ]}
                >
                  <AppIcon name={n.icon} size={15} color={on ? '#fff' : n.color} />
                  <Text
                    style={[
                      gridStyles.chipText,
                      {
                        color: on ? '#fff' : t.text,
                        fontWeight: on ? '600' : '400',
                      },
                    ]}
                  >
                    {n.name}
                  </Text>
                </View>
              )}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
});

const gridStyles = StyleSheet.create({
  sectionWrap: { marginBottom: 14 },
  rootHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginBottom: 8,
    alignSelf: 'flex-start',
    paddingRight: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  rootTitle: { fontSize: 13.5, fontWeight: '600' },
  scrollContent: { gap: 8, paddingRight: 6 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 11,
  },
  chipText: { fontSize: 14 },
});

function CategoryGridPickerBase({
  categories,
  kind,
  selectedId,
  onSelect,
  visible = true,
}: GridProps) {
  const { roots, nodesByRoot, catById } = useMemo(() => {
    const byId = new Map<string, Category>();
    const rawRoots: Category[] = [];
    const rawKids = new Map<string, Category[]>();

    for (const c of categories) {
      byId.set(c.id, c);
      if (!c.enabled) continue;
      if (!c.parentId) {
        if (c.kind === kind) rawRoots.push(c);
      } else {
        const list = rawKids.get(c.parentId);
        if (list) list.push(c);
        else rawKids.set(c.parentId, [c]);
      }
    }

    rawRoots.sort((a, b) => a.sortIndex - b.sortIndex);
    const sortedNodes = new Map<string, Category[]>();
    for (const r of rawRoots) {
      const kids = rawKids.get(r.id);
      if (kids && kids.length > 0) {
        kids.sort((a, b) => a.sortIndex - b.sortIndex);
        sortedNodes.set(r.id, kids);
      } else {
        sortedNodes.set(r.id, [r]);
      }
    }

    return { roots: rawRoots, nodesByRoot: sortedNodes, catById: byId };
  }, [categories, kind]);

  if (!visible) return null;

  const selectedRootId = selectedId
    ? (catById.get(selectedId)?.parentId ?? selectedId)
    : undefined;

  return (
    <View>
      {roots.map((root) => (
        <CategoryGridSection
          key={root.id}
          root={root}
          nodes={nodesByRoot.get(root.id) ?? [root]}
          selectedInSectionId={selectedRootId === root.id ? selectedId : undefined}
          onSelect={onSelect}
        />
      ))}
    </View>
  );
}

export const CategoryGridPicker = React.memo(CategoryGridPickerBase);
