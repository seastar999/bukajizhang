import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useStore } from '../store';
import { expense as expenseColor, income as incomeColor, useTheme } from '../theme';
import { GlassCard, Hairline, IconBadge, PrimaryButton } from '../components/Glass';
import {
  AnimatedRotateChevron,
  FadeSlideIn,
  SlideFadeView,
  SpringPressable,
} from '../components/Motion';
import { AppIcon } from '../components/AppIcon';
import { Category, CategoryKind } from '../types';

// 可选图标：原有 16 个保留，新增一批覆盖常见场景
// 图标库：按类别分组，方便找
const ICON_GROUPS: Array<{ label: string; icons: string[] }> = [
  {
    label: '餐饮',
    icons: [
      'restaurant',
      'restaurant-outline',
      'fast-food',
      'fast-food-outline',
      'pizza',
      'cafe',
      'cafe-outline',
      'mci:coffee',
      'ice-cream',
      'ice-cream-outline',
      'mci:pot-steam',
      'mci:grill',
      'mci:hamburger',
      'mci:bread-slice',
      'mci:cake-variant',
      'mci:food-apple',
      'mci:cheese',
      'mci:food-fork-drink',
      'egg',
      'nutrition',
      'beer',
      'wine',
      'mci:glass-wine',
      'mci:glass-mug-variant',
      'water',
      'water-outline',
      'mci:rice',
      'mci:cookie',
      'mci:cup',
      'mci:ice-cream',
      'mci:bottle-soda-classic',
      'mci:fish',
      'mci:carrot',
      'mci:cup-water',
    ],
  },
  {
    label: '购物',
    icons: [
      'cart',
      'bag',
      'bag-handle',
      'basket',
      'mci:clock-fast',
      'mci:recycle',
      'mci:undo-variant',
      'mci:hand-heart',
      'mci:shape',
      'mci:shopping',
      'mci:play-box-multiple',
      'mci:robot-excited',
      'mci:broadcast',
      'mci:shopping-outline',
      'storefront',
      'business',
      'pricetag',
      'pricetags',
      'shirt',
      'rose',
          'color-palette',
      'cut',
      'mci:tshirt-crew',
      'mci:lipstick',
      'mci:truck-delivery',
      'mci:hair-dryer',
    ],
  },
  {
    label: '出行',
    icons: [
      'car',
      'car-sport',
      'mci:car-outline',
      'bus',
      'mci:bus-side',
      'train',
      'mci:train-car',
      'bicycle',
      'mci:bike',
      'airplane',
      'mci:airplane-takeoff',
      'boat',
      'rocket',
      'walk',
      'navigate',
      'location',
      'trail-sign',
      'ticket',
      'map',
      'mci:taxi',
      'mci:car-wrench',
      'mci:gas-station',
      'mci:parking',
      'mci:car-wash',
    ],
  },
  {
    label: '居住',
    icons: [
      'home',
      'home-outline',
      'mci:home-percent',
      'mci:office-building',
      'mci:home-city-outline',
      'bed',
      'bed-outline',
      'mci:sofa',
      'mci:sofa-outline',
      'mci:lamp',
      'key',
      'mci:key-outline',
      'mci:key-variant',
      'hammer',
      'mci:hammer-wrench',
      'construct',
      'bulb',
      'flash',
      'mci:lightning-bolt',
      'mci:shower',
      'mci:washing-machine',
      'mci:fridge-outline',
      'mci:broom',
      'mci:vacuum',
      'mci:iron-outline',
      'tv',
      'desktop',
    ],
  },
  {
    label: '数码',
    icons: [
      'phone-portrait',
      'mci:cellphone',
      'mci:tablet',
      'mci:laptop',
      'laptop',
      'mci:headphones',
      'headset',
      'game-controller',
      'mci:music-note',
      'musical-notes',
      'mci:movie-open-outline',
      'film',
      'dice',
      'mci:play-box-multiple',
      'mci:robot-excited',
      'mci:broadcast',
      'mci:shopping-outline',
    ],
  },
  {
    label: '健康',
    icons: [
      'medkit',
      'medical',
      'mci:hospital-box-outline',
      'mci:medical-bag',
      'mci:stethoscope',
      'mci:pill',
      'mci:needle',
      'bandage',
      'mci:bandage',
      'fitness',
      'barbell',
      'heart',
      'mci:heart-pulse',
      'mci:hospital-box',
      'mci:bottle-tonic-plus',
      'mci:account-heart',
      'mci:tooth',
      'mci:tooth-outline',
    ],
  },
  {
    label: '学习',
    icons: [
      'school',
      'mci:school-outline',
      'book',
      'mci:book-open-variant',
      'mci:bookshelf',
      'library',
      'pencil',
      'mci:pencil-ruler',
      'document-text',
      'mci:file-document-outline',
      'clipboard',
      'clipboard-outline',
      'mci:human-male-board',
      'mci:book-open-page-variant',
      'mci:file-document-edit',
      'mci:passport',
      'mci:certificate',
      'mci:podium',
    ],
  },
  {
    label: '运动娱乐',
    icons: [
      'football',
      'basketball',
      'basketball-outline',
      'tennisball',
      'trophy',
      'mci:trophy-award',
      'mci:medal',
      'sparkles',
      'star',
      'gift',
      'mci:dumbbell',
      'mci:toy-brick',
      'mci:beach',
      'mci:clover',
      'mci:party-popper',
      'mci:sale',
      'mci:cards-playing',
      'mci:gift-outline',
    ],
  },
  {
    label: '宠物',
    icons: [
      'paw',
      'mci:paw',
      'mci:dog',
      'mci:dog-side',
      'mci:cat',
      'mci:fish',
      'mci:bird',
      'mci:duck',
      'mci:cow',
      'mci:food-drumstick',
      'mci:content-cut',
      'mci:bone',
    ],
  },
  {
    label: '母婴',
    icons: [
      'mci:baby-face',
      'mci:baby-bottle',
      'mci:baby-face-outline',
      'mci:baby-bottle-outline',
      'mci:baby-carriage',
      'mci:human-pregnant',
      'mci:account-child',
      'mci:human-male-child',
      'mci:teddy-bear',
    ],
  },
  {
    label: '自然',
    icons: [
      'leaf',
      'mci:sprout',
      'mci:tree',
      'mci:cactus',
      'flower',
      'mci:flower-tulip',
      'sunny',
      'cloud',
      'mci:fire',
      'water',
    ],
  },
  {
    label: '金融',
    icons: [
      'cash',
      'wallet',
      'mci:wallet-outline',
      'card',
      'mci:credit-card-outline',
      'mci:bank-transfer',
      'mci:cash-multiple',
      'mci:safe',
      'mci:gold',
      'mci:chart-pie',
      'mci:chart-bar',
      'mci:chart-line',
      'trending-up',
      'stats-chart',
      'pie-chart',
      'diamond',
      'logo-bitcoin',
      'mci:piggy-bank',
      'briefcase',
      'mci:finance',
      'mci:chart-donut',
      'mci:chart-areaspline',
      'mci:cash-register',
      'mci:briefcase-plus',
      'mci:hand-coin',
      'mci:cash-plus',
      'mci:cash-check',
      'mci:cash-refund',
      'mci:credit-card-sync',
      'mci:wallet-giftcard',
      'mci:key-chain',
      'mci:file-percent',
      'mci:shield-plus',
      'mci:briefcase-outline',
    ],
  },
  {
    label: '其他',
    icons: [
      'calendar',
      'mci:calendar-month',
      'time',
      'mci:clock-outline',
      'mci:alarm',
      'repeat',
      'mci:repeat',
      'mci:sync',
      'refresh-circle',
      'swap-horizontal',
      'mci:swap-horizontal',
      'arrow-up-circle',
      'arrow-down-circle',
      'shield-checkmark',
      'mci:shield-check-outline',
      'lock-closed',
      'mci:lock-outline',
      'receipt',
      'cube',
      'people',
      'person',
      'megaphone',
      'bookmark',
      'mci:clock-fast',
      'mci:recycle',
      'mci:undo-variant',
      'mci:hand-heart',
      'mci:shape',
      'mci:shopping',
    ],
  },
];

const ICON_CHOICES = Array.from(new Set(ICON_GROUPS.flatMap((g) => g.icons)));

const COLOR_CHOICES = [
  // 淡色系
  '#FFD6A5',
  '#C8E6C9',
  '#BBDEFB',
  '#E1D5F0',
  '#FF9500',
  '#FF2D55',
  '#0A84FF',
  '#A2845E',
  '#FF3B30',
  '#34C759',
  '#AF52DE',
  '#FF6B9D',
  '#30B0C7',
  '#8E8E93',
];

export const CategoryManager = React.memo(function CategoryManager({
  onClose,
  visible = true,
}: {
  onClose: () => void;
  visible?: boolean;
}) {
  if (!visible) return null;
  return <CategoryManagerContent onClose={onClose} />;
});

function CategoryManagerContent({ onClose }: { onClose: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { state, updateCategory, removeCategory } = useStore();

  const [activeKind, setActiveKind] = useState<CategoryKind>('expense');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [catQuery, setCatQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [form, setForm] = useState<{ parentId?: string; kind: CategoryKind } | null>(null);
  const [editing, setEditing] = useState<Category | null>(null);
  const [merging, setMerging] = useState<Category | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  const isSearching = catQuery.trim().length > 0;
  const prevViewRef = useRef<{ kind: CategoryKind; searching: boolean }>({
    kind: 'expense',
    searching: false,
  });
  const kindSlideRef = useRef<'left' | 'right' | 'up'>('up');
  if (
    prevViewRef.current.searching !== isSearching ||
    prevViewRef.current.kind !== activeKind
  ) {
    if (prevViewRef.current.searching !== isSearching) {
      kindSlideRef.current = 'up';
    } else {
      kindSlideRef.current = activeKind === 'income' ? 'right' : 'left';
    }
    prevViewRef.current = { kind: activeKind, searching: isSearching };
  }
  const kindSlide = kindSlideRef.current;

  const confirmDeleteCategory = useCallback(
    (cat: Category) => {
      const snap = stateRef.current;
      const ids = new Set<string>([cat.id]);
      let grew = true;
      while (grew) {
        grew = false;
        for (const c of snap.categories) {
          if (c.parentId && ids.has(c.parentId) && !ids.has(c.id)) {
            ids.add(c.id);
            grew = true;
          }
        }
      }
      const remainingCount = snap.categories.filter(
        (c) => c.kind === cat.kind && !ids.has(c.id)
      ).length;
      if (remainingCount === 0) {
        Alert.alert(
          '无法删除',
          `这是最后一个${cat.kind === 'expense' ? '支出' : '收入'}分类，至少需要保留一个。`
        );
        return;
      }

      const ruleCount = snap.rules.filter(
        (r) => r.kind === 'category' && r.targetId && ids.has(r.targetId)
      ).length;
      const txnCount = snap.txns.filter((x) => x.categoryId && ids.has(x.categoryId)).length;
      const parent = cat.parentId
        ? snap.categories.find((c) => c.id === cat.parentId)
        : undefined;

      const fallbackText = parent
        ? `这些账目会归到「${parent.name}」。`
        : '这些账目会回到「未分类 / 待确认」。';
      const detail = [
        `${ruleCount} 条关联规则会一起删除。`,
        txnCount > 0
          ? `${txnCount} 笔账目会受影响，${fallbackText}`
          : '没有关联账目。',
      ].join('\n\n');

      Alert.alert(
        cat.parentId ? '删除分类' : '删除大类',
        `确定删除「${cat.name}」${ids.size > 1 ? `及 ${ids.size - 1} 个小类` : ''}吗？\n\n${detail}`,
        [
          { text: '取消', style: 'cancel' },
          {
            text: '删除',
            style: 'destructive',
            onPress: () => {
              removeCategory(cat.id);
              setExpanded((prev) => {
                const next = new Set(prev);
                for (const id of ids) next.delete(id);
                return next;
              });
            },
          },
        ]
      );
    },
    [removeCategory]
  );

  const openCategoryMenu = useCallback(
    (cat: Category) => {
      Alert.alert(cat.name, '选择要执行的操作', [
        { text: '编辑分类', onPress: () => setEditing(cat) },
        { text: '合并到其他分类', onPress: () => setMerging(cat) },
        {
          text: '删除',
          style: 'destructive' as const,
          onPress: () => confirmDeleteCategory(cat),
        },
        { text: '取消', style: 'cancel' as const },
      ]);
    },
    [confirmDeleteCategory]
  );

  // 单遍 O(C) 预分桶并合并搜索过滤，消除渲染期内反复全表过滤
  const { catById, rootsByKind, kidsByRoot } = useMemo(() => {
    const byId = new Map<string, Category>();
    const rawRoots: Record<CategoryKind, Category[]> = { expense: [], income: [] };
    const rawKids = new Map<string, Category[]>();

    for (const c of state.categories) {
      byId.set(c.id, c);
      if (!c.parentId) {
        rawRoots[c.kind].push(c);
      } else {
        const list = rawKids.get(c.parentId);
        if (list) list.push(c);
        else rawKids.set(c.parentId, [c]);
      }
    }
    rawRoots.expense.sort((a, b) => a.sortIndex - b.sortIndex);
    rawRoots.income.sort((a, b) => a.sortIndex - b.sortIndex);
    rawKids.forEach((arr) => arr.sort((a, b) => a.sortIndex - b.sortIndex));

    const q = catQuery.trim().toLowerCase();
    if (!q) {
      return { catById: byId, rootsByKind: rawRoots, kidsByRoot: rawKids };
    }

    const matches = (c: Category) =>
      c.name.toLowerCase().includes(q) ||
      (c.keywords ?? []).some((k) => k.toLowerCase().includes(q));

    const filteredRoots: Record<CategoryKind, Category[]> = { expense: [], income: [] };
    const filteredKids = new Map<string, Category[]>();

    for (const k of ['expense', 'income'] as const) {
      for (const root of rawRoots[k]) {
        const kids = rawKids.get(root.id) ?? [];
        if (matches(root)) {
          filteredRoots[k].push(root);
          filteredKids.set(root.id, kids);
        } else {
          const hitKids = kids.filter(matches);
          if (hitKids.length > 0) {
            filteredRoots[k].push(root);
            filteredKids.set(root.id, hitKids);
          }
        }
      }
    }
    return { catById: byId, rootsByKind: filteredRoots, kidsByRoot: filteredKids };
  }, [state.categories, catQuery]);

  const toggle = useCallback((id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleToggleEnabled = useCallback(
    (id: string, enabled: boolean) => updateCategory(id, { enabled }),
    [updateCategory]
  );

  const handleAddChild = useCallback((parentId: string, kind: CategoryKind) => {
    setForm({ parentId, kind });
  }, []);

  const handleCloseForm = useCallback(() => {
    setForm(null);
    setEditing(null);
  }, []);

  const handleCloseMerge = useCallback(() => setMerging(null), []);

  const visibleKinds: CategoryKind[] = isSearching ? ['expense', 'income'] : [activeKind];
  const formParentId = editing?.parentId ?? form?.parentId;
  const formParent = formParentId ? catById.get(formParentId) : undefined;

  return (
    <View style={[cmStyles.root, { backgroundColor: t.bg }]}>
      <ScrollView
        contentContainerStyle={{
          padding: 20,
          paddingTop: 24,
          paddingBottom: insets.bottom + 40,
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* 顶部 */}
        <View style={cmStyles.rowCenter}>
          <Text style={[cmStyles.pageTitle, { color: t.text }]}>分类管理</Text>
          <View style={cmStyles.flex1} />
          <SpringPressable onPress={onClose} hitSlop={10} scaleTo={0.93}>
            <Text style={[cmStyles.doneBtn, { color: t.accent }]}>完成</Text>
          </SpringPressable>
        </View>
        <Text style={[cmStyles.subHint, { color: t.text3 }]}>
          长按任意大小类可编辑、合并或删除
        </Text>

        {/* 支出分类 / 收入分类两段弹簧滑块 */}
        <CategoryKindSegment
          value={activeKind}
          accentColor={t.accent}
          onChange={setActiveKind}
        />

        {/* 快速搜索过滤分类与关键词 */}
        <GlassCard
          radius={14}
          padding={0}
          style={[
            cmStyles.searchCard,
            searchFocused ? { borderWidth: 1, borderColor: t.accent + '78' } : null,
          ]}
        >
          <View style={cmStyles.searchRow}>
            <Ionicons name="search" size={15} color={searchFocused ? t.accent : t.text3} />
            <TextInput
              value={catQuery}
              onChangeText={setCatQuery}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setSearchFocused(false)}
              placeholder="搜索分类名称或关键词"
              placeholderTextColor={t.text3}
              style={[cmStyles.searchInput, { color: t.text }]}
              returnKeyType="search"
            />
            {catQuery ? (
              <SpringPressable onPress={() => setCatQuery('')} hitSlop={8} scaleTo={0.9}>
                <Ionicons name="close-circle" size={16} color={t.text3} />
              </SpringPressable>
            ) : null}
          </View>
        </GlassCard>

        <SlideFadeView
          triggerKey={isSearching ? 'search' : activeKind}
          direction={kindSlide}
          distance={14}
        >
          {visibleKinds.map((kind) => {
            const roots = rootsByKind[kind];
            const kindAccent = kind === 'income' ? incomeColor : t.accent;
            if (isSearching && roots.length === 0) return null;
            return (
              <View key={kind} style={cmStyles.kindSection}>
                {isSearching ? (
                  <Text style={[cmStyles.kindHeading, { color: t.text2 }]}>
                    {kind === 'expense' ? '支出分类' : '收入分类'}
                  </Text>
                ) : null}

                <GlassCard radius={22} padding={4}>
                  {roots.map((root, i) => (
                    <CategoryRootRow
                      key={root.id}
                      root={root}
                      kids={kidsByRoot.get(root.id) ?? EMPTY_CATS}
                      isFirst={i === 0}
                      isOpen={isSearching || expanded.has(root.id)}
                      kind={kind}
                      kindAccent={kindAccent}
                      onToggleOpen={toggle}
                      onToggleEnabled={handleToggleEnabled}
                      onOpenMenu={openCategoryMenu}
                      onAddChild={handleAddChild}
                    />
                  ))}
                </GlassCard>

                {!isSearching ? (
                  <SpringPressable
                    onPress={() => setForm({ kind })}
                    scaleTo={0.975}
                    style={cmStyles.mt12}
                  >
                    <View
                      style={[
                        cmStyles.addRootBtn,
                        { backgroundColor: t.surface, borderColor: t.cardBorder },
                      ]}
                    >
                      <Ionicons name="add-circle-outline" size={16} color={kindAccent} />
                      <Text style={[cmStyles.addRootText, { color: kindAccent }]}>
                        新增{kind === 'expense' ? '支出' : '收入'}大类
                      </Text>
                    </View>
                  </SpringPressable>
                ) : null}
              </View>
            );
          })}

          {isSearching &&
          rootsByKind.expense.length === 0 &&
          rootsByKind.income.length === 0 ? (
            <View style={cmStyles.emptySearch}>
              <Ionicons name="search-outline" size={32} color={t.text3} />
              <Text style={[cmStyles.emptySearchText, { color: t.text3 }]}>
                没有找到匹配的分类
              </Text>
            </View>
          ) : null}
        </SlideFadeView>
      </ScrollView>

      <CategoryForm
        visible={form !== null || editing !== null}
        category={editing ?? undefined}
        kind={editing?.kind ?? form?.kind ?? 'expense'}
        parentId={formParentId}
        parent={formParent}
        onClose={handleCloseForm}
      />

      <MergeCategoryModal
        visible={merging !== null}
        source={merging}
        onClose={handleCloseMerge}
      />
    </View>
  );
}

const EMPTY_CATS: Category[] = [];

/** 分类管理逐行大类组件：展开或切换开关时仅重绘受影响的 1 行 */
const CategoryRootRow = React.memo(function CategoryRootRow({
  root,
  kids,
  isFirst,
  isOpen,
  kind,
  kindAccent,
  onToggleOpen,
  onToggleEnabled,
  onOpenMenu,
  onAddChild,
}: {
  root: Category;
  kids: Category[];
  isFirst: boolean;
  isOpen: boolean;
  kind: CategoryKind;
  kindAccent: string;
  onToggleOpen: (id: string) => void;
  onToggleEnabled: (id: string, enabled: boolean) => void;
  onOpenMenu: (cat: Category) => void;
  onAddChild: (parentId: string, kind: CategoryKind) => void;
}) {
  const t = useTheme();
  const longPressed = useRef(false);
  const enabledKidsCount = useMemo(
    () => kids.reduce((n, k) => n + (k.enabled ? 1 : 0), 0),
    [kids]
  );

  return (
    <View>
      {!isFirst ? <Hairline style={cmStyles.rootHairline} /> : null}

      <View style={cmStyles.rootRow}>
        <Pressable
          onPress={() => {
            if (longPressed.current) {
              longPressed.current = false;
              return;
            }
            onToggleOpen(root.id);
          }}
          onLongPress={() => {
            longPressed.current = true;
            onOpenMenu(root);
            setTimeout(() => {
              longPressed.current = false;
            }, 700);
          }}
          delayLongPress={450}
          style={cmStyles.rootRowMain}
        >
          <IconBadge name={root.icon} color={root.color} size={34} />

          <Text
            numberOfLines={1}
            style={[cmStyles.rootRowName, { color: root.enabled ? t.text : t.text3 }]}
          >
            {root.name}
          </Text>

          <View style={cmStyles.flex1} />

          <Text numberOfLines={1} style={[cmStyles.rootRowMeta, { color: t.text3 }]}>
            {kids.length > 0 ? `${kids.length} 个小类 · ${enabledKidsCount} 启用` : '无小类'}
          </Text>

          <View style={cmStyles.chevronBox}>
            <AnimatedRotateChevron open={isOpen} size={13.5} color={t.text3} />
          </View>
        </Pressable>

        <Switch
          value={root.enabled}
          onValueChange={(v) => onToggleEnabled(root.id, v)}
          trackColor={{ true: kindAccent, false: t.fill }}
          style={cmStyles.miniSwitch}
        />
      </View>

      {isOpen ? (
        <FadeSlideIn enabled distance={4} durationMs={170}>
          <View style={cmStyles.kidsWrap}>
            <View style={cmStyles.kidsGrid}>
              {kids.map((child) => {
                const on = child.enabled;
                return (
                  <SpringPressable
                    key={child.id}
                    scaleTo={0.94}
                    onPress={() => {
                      if (longPressed.current) {
                        longPressed.current = false;
                        return;
                      }
                      onToggleEnabled(child.id, !on);
                    }}
                    onLongPress={() => {
                      longPressed.current = true;
                      onOpenMenu(child);
                      setTimeout(() => {
                        longPressed.current = false;
                      }, 700);
                    }}
                  >
                    <View
                      style={[
                        cmStyles.childChip,
                        {
                          backgroundColor: on ? child.color + '1A' : t.fill,
                          borderColor: on ? child.color + '44' : 'transparent',
                        },
                      ]}
                    >
                      <AppIcon name={child.icon} size={12.5} color={on ? child.color : t.text3} />
                      <Text
                        style={[
                          cmStyles.childChipText,
                          {
                            color: on ? t.text : t.text3,
                            fontWeight: on ? '500' : '400',
                          },
                        ]}
                      >
                        {child.name}
                      </Text>
                    </View>
                  </SpringPressable>
                );
              })}

              <SpringPressable scaleTo={0.94} onPress={() => onAddChild(root.id, kind)}>
                <View style={[cmStyles.addChildChip, { borderColor: kindAccent + '66' }]}>
                  <Ionicons name="add" size={13} color={kindAccent} />
                  <Text style={[cmStyles.addChildText, { color: kindAccent }]}>添加</Text>
                </View>
              </SpringPressable>
            </View>
          </View>
        </FadeSlideIn>
      ) : null}
    </View>
  );
});

/** 大类 / 小类的编辑表单（新增和编辑共用，关闭态彻底惰性卸载，250+ 图标面板独立隔离） */
const CategoryForm = React.memo(function CategoryForm({
  visible,
  kind,
  parentId,
  parent,
  category,
  onClose,
}: {
  visible: boolean;
  kind: CategoryKind;
  parentId?: string;
  parent?: Category;
  category?: Category;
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
        <CategoryFormContent
          key={category ? `edit-${category.id}` : `new-${parentId ?? '-'}-${kind}`}
          kind={kind}
          parentId={parentId}
          parent={parent}
          category={category}
          onClose={onClose}
        />
      ) : null}
    </Modal>
  );
});

const IconCell = React.memo(function IconCell({
  ic,
  selected,
  color,
  onSelect,
}: {
  ic: string;
  selected: boolean;
  color: string;
  onSelect: (ic: string) => void;
}) {
  return (
    <SpringPressable onPress={() => onSelect(ic)} scaleTo={0.9}>
      <View
        style={[
          cmStyles.iconCell,
          {
            backgroundColor: selected ? color : color + '1F',
            transform: [{ scale: selected ? 1.05 : 1 }],
          },
        ]}
      >
        <AppIcon name={ic} size={19} color={selected ? '#fff' : color} />
      </View>
    </SpringPressable>
  );
});

/** 独立图标选择面板：名称/关键词打字时 250+ 图标 0 重渲染；点选新图标仅刷新新旧 2 格 */
const IconPickerCard = React.memo(function IconPickerCard({
  selectedIcon,
  color,
  onSelect,
}: {
  selectedIcon: string;
  color: string;
  onSelect: (ic: string) => void;
}) {
  const t = useTheme();
  const [iconQuery, setIconQuery] = useState('');

  const shownGroups = useMemo(() => {
    const q = iconQuery.trim().toLowerCase();
    if (!q) return ICON_GROUPS;
    return ICON_GROUPS.map((g) => ({
      label: g.label,
      icons: g.icons.filter(
        (ic) => ic.toLowerCase().includes(q) || g.label.toLowerCase().includes(q)
      ),
    })).filter((g) => g.icons.length > 0);
  }, [iconQuery]);

  return (
    <GlassCard radius={20} padding={12}>
      <View style={[cmStyles.iconSearchRow, { backgroundColor: t.fill }]}>
        <Ionicons name="search" size={14} color={t.text3} />
        <TextInput
          value={iconQuery}
          onChangeText={setIconQuery}
          placeholder="搜索图标或类别"
          placeholderTextColor={t.text3}
          style={[cmStyles.iconSearchInput, { color: t.text }]}
        />
        {iconQuery ? (
          <SpringPressable onPress={() => setIconQuery('')} hitSlop={8} scaleTo={0.9}>
            <Ionicons name="close-circle" size={14} color={t.text3} />
          </SpringPressable>
        ) : null}
      </View>

      <ScrollView
        style={cmStyles.iconScroll}
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
      >
        {shownGroups.length === 0 ? (
          <Text style={[cmStyles.iconEmpty, { color: t.text3 }]}>没有匹配的图标</Text>
        ) : (
          shownGroups.map((group) => (
            <View key={group.label} style={cmStyles.iconGroupWrap}>
              <Text style={[cmStyles.iconGroupLabel, { color: t.text3 }]}>{group.label}</Text>
              <View style={cmStyles.iconGrid}>
                {group.icons.map((ic) => (
                  <IconCell
                    key={ic}
                    ic={ic}
                    selected={selectedIcon === ic}
                    color={color}
                    onSelect={onSelect}
                  />
                ))}
              </View>
            </View>
          ))
        )}
      </ScrollView>
    </GlassCard>
  );
});

function CategoryFormContent({
  kind,
  parentId,
  parent,
  category,
  onClose,
}: {
  kind: CategoryKind;
  parentId?: string;
  parent?: Category;
  category?: Category;
  onClose: () => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { state, addCategory, updateCategory } = useStore();

  const [name, setName] = useState(category?.name ?? '');
  const [nameFocused, setNameFocused] = useState(false);
  const [icon, setIcon] = useState(category?.icon ?? ICON_CHOICES[0]);
  const [color, setColor] = useState(category?.color ?? parent?.color ?? COLOR_CHOICES[0]);
  const [keywords, setKeywords] = useState<string[]>(category?.keywords ?? []);
  const [keywordDraft, setKeywordDraft] = useState('');

  const handleSelectIcon = useCallback((ic: string) => setIcon(ic), []);

  const trimmedName = name.trim();
  const duplicateSibling = useMemo(() => {
    if (!trimmedName) return undefined;
    const low = trimmedName.toLowerCase();
    const targetParent = category ? (category.parentId ?? '') : (parentId ?? '');
    return state.categories.find(
      (c) =>
        c.id !== category?.id &&
        c.kind === kind &&
        (c.parentId ?? '') === targetParent &&
        c.name.trim().toLowerCase() === low
    );
  }, [trimmedName, state.categories, category, parentId, kind]);

  const canSave = trimmedName.length > 0 && !duplicateSibling;

  const pendingDraftParts = useMemo(
    () =>
      keywordDraft
        .split(/[,，、\s]+/)
        .map((x) => x.trim())
        .filter(Boolean),
    [keywordDraft]
  );

  const draftKeywords = useMemo(() => {
    const out: string[] = [];
    const seen = new Set<string>();
    const rawList = category
      ? [...keywords, ...pendingDraftParts]
      : [trimmedName, ...keywords, ...pendingDraftParts];
    for (const raw of rawList) {
      const value = (raw ?? '').trim();
      if (!value) continue;
      const lower = value.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      out.push(value);
    }
    return out;
  }, [category, keywords, trimmedName, pendingDraftParts]);

  /** 关键词冲突：同一个词已经挂在别的分类上，保存后会互相抢命中 */
  const conflicts = useMemo(() => {
    const out: Array<{ keyword: string; category: string }> = [];
    const seen = new Set<string>();
    for (const keyword of draftKeywords) {
      const lower = keyword.toLowerCase();
      for (const c of state.categories) {
        if (c.id === category?.id || c.kind !== kind) continue;
        if (!(c.keywords ?? []).some((k) => k.toLowerCase() === lower)) continue;
        const key = `${lower}|${c.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ keyword, category: c.name });
      }
    }
    return out;
  }, [draftKeywords, state.categories, category?.id, kind]);

  const addKeyword = () => {
    const parts = keywordDraft
      .split(/[,，、\s]+/)
      .map((x) => x.trim())
      .filter(Boolean);
    if (parts.length === 0) return;
    setKeywords((prev) => {
      const next = [...prev];
      const seen = new Set(prev.map((k) => k.toLowerCase()));
      for (const part of parts) {
        const lower = part.toLowerCase();
        if (seen.has(lower)) continue;
        seen.add(lower);
        next.push(part);
      }
      return next;
    });
    setKeywordDraft('');
  };

  const save = () => {
    if (!canSave) return;
    const finalKeywords = draftKeywords;

    if (category) {
      updateCategory(category.id, {
        name: trimmedName,
        icon,
        color,
        keywords: finalKeywords,
      });
    } else {
      addCategory({
        name: trimmedName,
        parentId,
        kind,
        icon,
        color,
        keywords: finalKeywords,
      });
    }
    onClose();
  };

  return (
    <View style={[cmStyles.root, { backgroundColor: t.bg }]}>
        <ScrollView
          contentContainerStyle={{
            padding: 20,
            paddingTop: 24,
            paddingBottom: insets.bottom + 40,
          }}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
        >
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text
              numberOfLines={1}
              style={{ fontSize: 19, fontWeight: '700', color: t.text, flex: 1 }}
            >
              {category
                ? '编辑分类'
                : parentId
                  ? `在「${parent?.name ?? ''}」下新增小类`
                  : '新增大类'}
            </Text>
            <SpringPressable onPress={onClose} hitSlop={10} scaleTo={0.94}>
              <Text style={{ fontSize: 15, color: t.text2 }}>取消</Text>
            </SpringPressable>
            <SpringPressable
              onPress={save}
              disabled={!canSave}
              hitSlop={10}
              scaleTo={0.93}
              style={{ marginLeft: 14 }}
            >
              <View
                style={{
                  paddingHorizontal: 15,
                  paddingVertical: 6.5,
                  borderRadius: 99,
                  backgroundColor: t.accent,
                  opacity: canSave ? 1 : 0.35,
                }}
              >
                <Text style={{ fontSize: 14, fontWeight: '700', color: '#fff' }}>保存</Text>
              </View>
            </SpringPressable>
          </View>

          {/* 实时徽章预览卡：所见即所得 */}
          <GlassCard radius={20} padding={14} style={{ marginTop: 14 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <IconBadge name={icon} color={color} size={44} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={{ fontSize: 16, fontWeight: '700', color: t.text }}>
                  {trimmedName || '未命名分类'}
                </Text>
                <Text style={{ fontSize: 11.5, color: t.text3, marginTop: 2.5 }}>
                  实时预览 · {draftKeywords.length} 个自动识别关键词
                </Text>
              </View>
              <View
                style={{
                  paddingHorizontal: 8.5,
                  paddingVertical: 3,
                  borderRadius: 99,
                  backgroundColor: (kind === 'income' ? incomeColor : t.accent) + '1A',
                }}
              >
                <Text
                  style={{
                    fontSize: 10.5,
                    fontWeight: '700',
                    color: kind === 'income' ? incomeColor : t.accent,
                  }}
                >
                  {kind === 'income' ? '收入' : '支出'}
                  {parentId ? '小类' : '大类'}
                </Text>
              </View>
            </View>
          </GlassCard>

          <Text style={{ fontSize: 13, color: t.text2, marginTop: 18, marginBottom: 8 }}>
            名称
          </Text>
          <GlassCard
            radius={18}
            style={nameFocused ? { borderWidth: 1, borderColor: t.accent + '78' } : undefined}
          >
            <View style={{ padding: 15 }}>
              <TextInput
                value={name}
                onChangeText={setName}
                onFocus={() => setNameFocused(true)}
                onBlur={() => setNameFocused(false)}
                placeholder="输入分类名称"
                placeholderTextColor={t.text3}
                maxLength={16}
                style={{ fontSize: 18, fontWeight: '600', color: t.text, padding: 0 }}
                autoFocus
              />
            </View>
          </GlassCard>
          {duplicateSibling ? (
            <Text style={{ fontSize: 11.5, color: expenseColor, marginTop: 6, paddingHorizontal: 4 }}>
              同级分类下已存在「{duplicateSibling.name}」，请换一个名称
            </Text>
          ) : null}

          <Text style={{ fontSize: 13, color: t.text2, marginTop: 18, marginBottom: 8 }}>
            颜色
          </Text>
          <GlassCard radius={20} padding={12}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {COLOR_CHOICES.map((c) => {
                const on = color === c;
                return (
                  <SpringPressable key={c} onPress={() => setColor(c)} scaleTo={0.9}>
                    <View
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: 18,
                        alignItems: 'center',
                        justifyContent: 'center',
                        borderWidth: on ? 2 : 0,
                        borderColor: on ? c : 'transparent',
                        transform: [{ scale: on ? 1.08 : 1 }],
                      }}
                    >
                      <View
                        style={{
                          width: 26,
                          height: 26,
                          borderRadius: 13,
                          backgroundColor: c,
                        }}
                      />
                    </View>
                  </SpringPressable>
                );
              })}
            </View>
          </GlassCard>

          <Text style={{ fontSize: 13, color: t.text2, marginTop: 18, marginBottom: 8 }}>
            图标
          </Text>
          <IconPickerCard selectedIcon={icon} color={color} onSelect={handleSelectIcon} />

          <Text style={{ fontSize: 13, color: t.text2, marginTop: 18, marginBottom: 8 }}>
            识别关键词
          </Text>
          <GlassCard radius={20} padding={14}>
            <Text style={{ fontSize: 11, color: t.text3, lineHeight: 16 }}>
              这些词会参与商户名/商品说明匹配。{category ? '' : '名称会自动作为关键词；'}
              关闭规则时会同步移除，重新打开会补回来。
            </Text>

            {keywords.length > 0 ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                {keywords.map((keyword) => (
                  <SpringPressable
                    key={keyword}
                    scaleTo={0.93}
                    onPress={() =>
                      setKeywords((prev) => prev.filter((k) => k !== keyword))
                    }
                  >
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 4,
                        paddingHorizontal: 9,
                        paddingVertical: 5,
                        borderRadius: 99,
                        backgroundColor: t.accent + '16',
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '500', color: t.accent }}>{keyword}</Text>
                      <Ionicons name="close" size={12} color={t.accent} />
                    </View>
                  </SpringPressable>
                ))}
              </View>
            ) : (
              <Text style={{ fontSize: 11.5, color: t.text3, marginTop: 10 }}>
                还没有关键词
              </Text>
            )}

            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                paddingHorizontal: 10,
                paddingVertical: 7,
                borderRadius: 12,
                backgroundColor: t.fill,
                marginTop: 10,
              }}
            >
              <TextInput
                value={keywordDraft}
                onChangeText={setKeywordDraft}
                onSubmitEditing={addKeyword}
                placeholder="输入关键词，可用逗号分隔"
                placeholderTextColor={t.text3}
                returnKeyType="done"
                style={{ flex: 1, fontSize: 13, color: t.text, paddingVertical: 0 }}
              />
              <SpringPressable onPress={addKeyword} hitSlop={8} scaleTo={0.93}>
                <Text style={{ fontSize: 12.5, color: t.accent, fontWeight: '600' }}>添加</Text>
              </SpringPressable>
            </View>

            {conflicts.length > 0 ? (
              <View
                style={{
                  flexDirection: 'row',
                  gap: 6,
                  marginTop: 10,
                  padding: 9,
                  borderRadius: 10,
                  backgroundColor: expenseColor + '14',
                }}
              >
                <Ionicons name="alert-circle" size={14} color={expenseColor} />
                <Text style={{ flex: 1, fontSize: 11, lineHeight: 16, color: expenseColor }}>
                  {conflicts
                    .slice(0, 4)
                    .map((c) => `「${c.keyword}」也出现在「${c.category}」`)
                    .join('；')}
                  {conflicts.length > 4 ? `；另有 ${conflicts.length - 4} 处冲突` : ''}
                  。保存后可能互相抢命中，建议只保留一处。
                </Text>
              </View>
            ) : null}
          </GlassCard>
        </ScrollView>
    </View>
  );
}

/** 合并向导：把 source 分类并入同级另一个分类（关闭态彻底惰性卸载） */
const MergeCategoryModal = React.memo(function MergeCategoryModal({
  visible,
  source,
  onClose,
}: {
  visible: boolean;
  source: Category | null;
  onClose: () => void;
}) {
  return (
    <Modal
      visible={visible && !!source}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      {visible && source ? (
        <MergeCategoryContent key={source.id} source={source} onClose={onClose} />
      ) : null}
    </Modal>
  );
});

function MergeCategoryContent({
  source,
  onClose,
}: {
  source: Category;
  onClose: () => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { state, mergeCategory } = useStore();
  const [targetId, setTargetId] = useState<string | undefined>(undefined);

  const sourceHasChildren = useMemo(
    () => state.categories.some((c) => c.parentId === source.id),
    [state.categories, source.id]
  );
  const candidates = useMemo(
    () =>
      state.categories.filter(
        (c) =>
          c.id !== source.id &&
          c.kind === source.kind &&
          c.parentId === source.parentId &&
          // 两边都有小类会产生同名冲突；目标没有小类时可以直接挂过去
          (!sourceHasChildren || !state.categories.some((x) => x.parentId === c.id))
      ),
    [state.categories, source, sourceHasChildren]
  );

  const descendantIds = useMemo(() => {
    const ids = new Set<string>([source.id]);
    for (const c of state.categories) {
      if (c.parentId === source.id) ids.add(c.id);
    }
    return ids;
  }, [source.id, state.categories]);

  const ruleCount = useMemo(
    () =>
      state.rules.filter(
        (r) => r.kind === 'category' && !!r.targetId && descendantIds.has(r.targetId)
      ).length,
    [state.rules, descendantIds]
  );
  const txnCount = useMemo(
    () => state.txns.filter((x) => !!x.categoryId && descendantIds.has(x.categoryId)).length,
    [state.txns, descendantIds]
  );
  const childCount = Math.max(0, descendantIds.size - 1);

  const confirmMerge = () => {
    if (!targetId) return;
    const target = state.categories.find((c) => c.id === targetId);
    if (!target) return;
    Alert.alert(
      '合并分类',
      `把「${source.name}」并入「${target.name}」？\n\n${ruleCount} 条规则、${txnCount} 笔账目会迁移过去${
        childCount > 0 ? `，${childCount} 个小类会挂到目标分类下` : ''
      }，源分类会被删除。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '合并',
          style: 'destructive',
          onPress: () => {
            mergeCategory(source.id, targetId);
            onClose();
          },
        },
      ]
    );
  };

  return (
    <View style={[cmStyles.root, { backgroundColor: t.bg }]}>
        <ScrollView
          contentContainerStyle={{
            padding: 20,
            paddingTop: 24,
            paddingBottom: insets.bottom + 40,
          }}
          keyboardShouldPersistTaps="handled"
        >
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={{ fontSize: 20, fontWeight: '700', color: t.text }}>合并分类</Text>
            <View style={{ flex: 1 }} />
            <SpringPressable onPress={onClose} hitSlop={10} scaleTo={0.94}>
              <Text style={{ fontSize: 15, color: t.accent }}>取消</Text>
            </SpringPressable>
          </View>

          <Text style={{ fontSize: 13, color: t.text2, marginTop: 18, marginBottom: 8 }}>
            合并方向预览
          </Text>
          {(() => {
            const targetObj = targetId ? candidates.find((x) => x.id === targetId) : undefined;
            return (
              <GlassCard radius={18} padding={14}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <View
                    style={{
                      flex: 1,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 7,
                      paddingHorizontal: 10,
                      paddingVertical: 8,
                      borderRadius: 12,
                      backgroundColor: t.fill,
                    }}
                  >
                    <AppIcon name={source.icon} size={14} color={source.color} />
                    <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: '600', color: t.text, flex: 1 }}>
                      {source.name}
                    </Text>
                  </View>
                  <Ionicons name="arrow-forward" size={15} color={t.accent} />
                  <View
                    style={{
                      flex: 1,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 7,
                      paddingHorizontal: 10,
                      paddingVertical: 8,
                      borderRadius: 12,
                      backgroundColor: targetObj ? t.accent + '18' : t.fill,
                      borderWidth: targetObj ? 1 : 0,
                      borderColor: targetObj ? t.accent + '55' : 'transparent',
                    }}
                  >
                    {targetObj ? (
                      <AppIcon name={targetObj.icon} size={14} color={targetObj.color} />
                    ) : (
                      <Ionicons name="help-circle-outline" size={14} color={t.text3} />
                    )}
                    <Text
                      numberOfLines={1}
                      style={{
                        fontSize: 13,
                        fontWeight: targetObj ? '700' : '500',
                        color: targetObj ? t.accent : t.text3,
                        flex: 1,
                      }}
                    >
                      {targetObj ? targetObj.name : '请选择目标'}
                    </Text>
                  </View>
                </View>
                <Text style={{ fontSize: 11.5, color: t.text3, lineHeight: 17, marginTop: 10 }}>
                  会一起迁移：{ruleCount} 条关联规则、{txnCount} 笔账目。
                  {childCount > 0 ? `${childCount} 个小类会改挂到目标分类下。` : ''}
                  源分类的关键词会合并到目标分类，然后删除源分类。
                </Text>
              </GlassCard>
            );
          })()}

          {candidates.length === 0 ? (
            <Text style={{ fontSize: 13, color: t.text3, marginTop: 20 }}>
              {sourceHasChildren
                ? '没有可合并的同级分类：源分类带有小类时，只能合并到还没有小类的同级分类。'
                : '没有可合并的同级分类。请先新建一个同级分类。'}
            </Text>
          ) : (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 }}>
              {candidates.map((c) => {
                const on = targetId === c.id;
                return (
                  <SpringPressable key={c.id} onPress={() => setTargetId(c.id)} scaleTo={0.95}>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 6,
                        paddingHorizontal: 11,
                        paddingVertical: 8,
                        borderRadius: 12,
                        backgroundColor: on ? c.color : c.color + '18',
                      }}
                    >
                      <AppIcon name={c.icon} size={14} color={on ? '#fff' : c.color} />
                      <Text
                        style={{
                          fontSize: 13,
                          color: on ? '#fff' : t.text,
                          fontWeight: on ? '600' : '400',
                        }}
                      >
                        {c.name}
                      </Text>
                      <Ionicons
                        name={on ? 'radio-button-on' : 'radio-button-off'}
                        size={14}
                        color={on ? '#fff' : t.text3}
                      />
                    </View>
                  </SpringPressable>
                );
              })}
            </View>
          )}

          <View style={{ marginTop: 26 }}>
            <PrimaryButton
              label="合并并删除源分类"
              disabled={!targetId}
              onPress={confirmMerge}
            />
          </View>
        </ScrollView>
    </View>
  );
}

/** 分类管理顶部两段弹簧滑块（支出分类 / 收入分类） */
const CategoryKindSegment = React.memo(function CategoryKindSegment({
  value,
  accentColor,
  onChange,
}: {
  value: CategoryKind;
  accentColor: string;
  onChange: (k: CategoryKind) => void;
}) {
  const t = useTheme();
  const items = useMemo<Array<{ key: CategoryKind; label: string; color: string }>>(
    () => [
      { key: 'expense', label: '支出分类', color: accentColor },
      { key: 'income', label: '收入分类', color: incomeColor },
    ],
    [accentColor]
  );
  const [barW, setBarW] = useState(0);
  const activeIdx = value === 'income' ? 1 : 0;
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
  const segW = innerW / 2;
  const activeColor = items[activeIdx].color;

  const thumbX = useMemo(
    () =>
      slide.interpolate({
        inputRange: [0, 1],
        outputRange: [0, segW],
      }),
    [slide, segW]
  );

  return (
    <View
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        if (w > 0 && Math.abs(w - barW) > 0.5) setBarW(w);
      }}
      style={[cmStyles.segTrack, { backgroundColor: t.fill }]}
    >
      {segW > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            cmStyles.segThumb,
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
          <Pressable key={item.key} onPress={() => onChange(item.key)} style={cmStyles.segBtn}>
            <View
              style={[
                cmStyles.segBtnInner,
                { backgroundColor: segW === 0 && on ? item.color : 'transparent' },
              ]}
            >
              <Text
                style={[
                  cmStyles.segLabel,
                  {
                    color: on ? '#fff' : t.text2,
                    fontWeight: on ? '600' : '500',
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

const cmStyles = StyleSheet.create({
  root: { flex: 1 },
  flex1: { flex: 1 },
  rowCenter: { flexDirection: 'row', alignItems: 'center' },
  mt12: { marginTop: 12 },
  pageTitle: { fontSize: 20, fontWeight: '700' },
  doneBtn: { fontSize: 15, fontWeight: '600' },
  subHint: { fontSize: 10.5, marginTop: 4 },
  searchCard: { marginTop: 10 },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  searchInput: { flex: 1, fontSize: 13.5, paddingVertical: 2 },
  kindSection: { marginTop: 14 },
  kindHeading: {
    fontSize: 12.5,
    fontWeight: '600',
    marginBottom: 8,
    paddingHorizontal: 6,
  },
  addRootBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11.5,
    borderRadius: 16,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  addRootText: { fontSize: 13, fontWeight: '600' },
  emptySearch: { alignItems: 'center', paddingVertical: 44 },
  emptySearchText: { fontSize: 13.5, marginTop: 10 },
  rootHairline: { marginLeft: 56, marginRight: 10 },
  rootRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 7,
    paddingHorizontal: 10,
  },
  rootRowMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8 },
  rootRowName: { flexShrink: 1, fontSize: 15, fontWeight: '600' },
  rootRowMeta: { fontSize: 11, textAlign: 'right', fontVariant: ['tabular-nums'] },
  miniSwitch: { transform: [{ scaleX: 0.82 }, { scaleY: 0.82 }] },
  chevronBox: { width: 15, alignItems: 'center', marginLeft: -2 },
  kidsWrap: { paddingBottom: 10, paddingLeft: 26, paddingRight: 10 },
  kidsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  childChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
  },
  childChipText: { fontSize: 12.5 },
  addChildChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 11,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  addChildText: { fontSize: 12.5, fontWeight: '600' },
  iconSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 12,
    marginBottom: 10,
  },
  iconSearchInput: { flex: 1, fontSize: 13, paddingVertical: 0 },
  iconScroll: { maxHeight: 4 * 54 + 40 },
  iconEmpty: { fontSize: 12.5, paddingVertical: 20, textAlign: 'center' },
  iconGroupWrap: { marginBottom: 6 },
  iconGroupLabel: { fontSize: 11, fontWeight: '600', marginBottom: 7, marginTop: 4 },
  iconGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  iconCell: {
    width: 44,
    height: 44,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segTrack: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: 99,
    marginTop: 14,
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
  segBtnInner: { paddingVertical: 7, borderRadius: 99, alignItems: 'center' },
  segLabel: { fontSize: 12.5 },
});
