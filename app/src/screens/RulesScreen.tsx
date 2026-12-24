import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  FlatList,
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
import { findRuleConflict, useStore } from '../store';
import { fuzzyIncludes, norm, replay, replayAccount } from '../engine';
import { useTheme } from '../theme';
import { GlassCard, GlassSurface, Hairline, IconBadge, LiquidGlassContainer, usingNativeGlass } from '../components/Glass';
import {
  AnimatedRotateChevron,
  FadeSlideIn,
  RollingMoney,
  SlideFadeView,
  SpringPressable,
  ThinkingDots,
  TodayPulseDot,
} from '../components/Motion';
import { CategoryGridPicker } from '../components/CategoryPicker';
import { AppIcon } from '../components/AppIcon';
import { AccountAvatar } from '../components/AccountAvatar';
import { GroupBadge } from '../components/GroupBadge';
import { accountLabel } from '../accountLabel';
import { CategoryManager } from './CategoryManager';
import { GROUP_META } from '../accountGroups';
import { Account, AutoSweepRule, Category, CategoryKind, ParseRule, ParseRuleKind, Rule, Txn } from '../types';
import { describeParseRule } from '../parseRules';
import { analyzeAutoText } from '../autoCore';
import { BottomSheet } from '../components/Sheet';
import { AiKeywordCandidate, suggestKeywordsWithAi } from '../ai/keywordAdvisor';

// 四个 Tab：支出规则 / 收入规则 / 账户规则 / 解析规则（只读展示）
type TabKind = 'expense' | 'income' | 'account' | 'parse';

type LeafGroup = {
  id: string;
  name: string;
  color: string;
  icon: string;
  enabled: boolean;
  rules: Rule[];
  hitSum: number;
  /** 账户规则用：带上账户（或按名称推导出的未建账户头像），保证与资产页/添加账户图标完全一致 */
  account?: Partial<Account> & { icon: string };
};

type RuleSection = {
  id: string;
  name: string;
  icon: string;
  color: string;
  brand?: string;
  leaves: LeafGroup[];
  ruleCount: number;
  hitSum: number;
  sortKey: number;
  topLeafId?: string;
};

const ASSET_COLOR = '#0A84FF';
const LIABILITY_COLOR = '#FF9500';
const UNCAT_COLOR = '#8E8E93';
const RULE_TABS: Array<[TabKind, string]> = [
  ['expense', '支出规则'],
  ['income', '收入规则'],
  ['account', '账户规则'],
  ['parse', '解析规则'],
];
const PARSE_SHOWCASE_DATA = [{ id: '__parse_showcase__' }];
const EMPTY_SECTIONS: RuleSection[] = [];
const EMPTY_LEAF_OPEN: Record<string, boolean> = {};
const EMPTY_HIT_MAP = new Map<string, number>();
const EMPTY_PARSE_RULES: ParseRule[] = [];
const keyExtractorId = (item: any) => item.id;
const formatIntRoll = (v: number) => String(Math.round(v));
const fmtMonthDay = (ts: number) => {
  const d = new Date(ts);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
};

export function RulesScreen({
  draft,
  onDraftUsed,
}: {
  /** 从「自定义」跳过来时要预填的关键词与目标 */
  draft?: { keyword: string; targetId: string } | null;
  onDraftUsed?: () => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const {
    state,
    updateRule,
    addRule,
    removeRule,
    toggleParseRule,
    deleteParseRule,
    toggleAutoSweepRule,
    deleteAutoSweepRule,
    startParseEvolution,
  } = useStore();
  const customRuleCount = useMemo(
    () => state.rules.reduce((n, r) => n + (r.provenance !== 'seed' ? 1 : 0), 0),
    [state.rules]
  );

  const [kind, setKind] = useState<TabKind>('expense');
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);

  useEffect(() => {
    if (!query.trim()) {
      setDebouncedQuery('');
      return;
    }
    const timer = setTimeout(() => setDebouncedQuery(query), 80);
    return () => clearTimeout(timer);
  }, [query]);
  const [editing, setEditing] = useState<Rule | null>(null);
  const [creating, setCreating] = useState(false);
  const [seed, setSeed] = useState<{ keyword: string; targetId: string } | null>(null);

  // 外部带了预填内容：打开新建面板并预填
  React.useEffect(() => {
    if (!draft) return;
    // 自动切到目标对应的规则 Tab（账户 / 收入 / 支出）
    if (state.accounts.some((a) => a.id === draft.targetId)) {
      setKind('account');
    } else {
      const targetCat = state.categories.find((c) => c.id === draft.targetId);
      setKind(targetCat?.kind === 'income' ? 'income' : 'expense');
    }
    setSeed(draft);
    setCreating(true);
    onDraftUsed?.();
  }, [draft]);
  const [showManager, setShowManager] = useState(false);
  const [showParseLab, setShowParseLab] = useState(false);
  // 默认全部收起；按 sectionId 分桶保存手动折叠态，避免展开单个叶子影响其它大类卡片
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [leafOpenBySection, setLeafOpenBySection] = useState<
    Record<string, Record<string, boolean>>
  >({});

  const expandedRef = useRef(expanded);
  expandedRef.current = expanded;
  const stateRef = useRef(state);
  stateRef.current = state;
  const editingRef = useRef(editing);
  editingRef.current = editing;
  const kindRef = useRef(kind);
  kindRef.current = kind;

  const listRef = useRef<FlatList<any>>(null);
  const sectionYRef = useRef<Record<string, number>>({});
  const headerHRef = useRef(0);

  const catMap = useMemo(
    () => new Map(state.categories.map((c) => [c.id, c])),
    [state.categories]
  );
  const accMap = useMemo(
    () => new Map(state.accounts.map((a) => [a.id, a])),
    [state.accounts]
  );

  // hitMap 只需要在账目/规则关键词变化时重算；停留在「解析规则」Tab 时跳过计算（保留缓存）
  const ruleHitKey = useMemo(
    () => state.rules.map((r) => `${r.id}\u0001${norm(r.keyword)}`).join('\u0002'),
    [state.rules]
  );
  const hitCache = useRef<{ txns: typeof state.txns | null; counts: Map<string, number> }>({
    txns: null,
    counts: new Map(),
  });
  const isParseTab = kind === 'parse';
  const hitMap = useMemo(() => {
    if (isParseTab) return EMPTY_HIT_MAP;
    const map = new Map<string, number>();
    const matched = new Map<string, number>();
    const legacyTexts: string[] = [];

    for (const tx of state.txns) {
      if (tx.matchedRuleId) {
        matched.set(tx.matchedRuleId, (matched.get(tx.matchedRuleId) ?? 0) + 1);
      } else {
        legacyTexts.push(norm(tx.merchant));
      }
    }

    const cache = hitCache.current;
    const counts = cache.txns === state.txns ? cache.counts : new Map<string, number>();

    for (const r of state.rules) {
      const k = norm(r.keyword);
      if (!k) continue;
      if (!counts.has(k)) {
        let n = 0;
        for (const text of legacyTexts) {
          if (text.includes(k) || (k.length >= 3 && fuzzyIncludes(text, k))) n += 1;
        }
        counts.set(k, n);
      }
      const total = (matched.get(r.id) ?? 0) + (counts.get(k) ?? 0);
      if (total > 0) map.set(r.id, total);
    }

    hitCache.current = { txns: state.txns, counts };
    return map;
  }, [ruleHitKey, state.txns, isParseTab]);

  const catKind: CategoryKind = kind === 'income' ? 'income' : 'expense';

  // 当前 Tab 下的规则（账户规则仅统计当前账本中真实存在的账户，屏蔽未添加账户的预设规则）
  const rulesOfKind = useMemo(() => {
    if (kind === 'parse') return [];
    if (kind === 'account') {
      const existingNames = new Set(state.accounts.map((a) => a.name));
      return state.rules.filter((r) => {
        if (r.kind !== 'account') return false;
        if (r.targetId && accMap.has(r.targetId)) return true;
        if (r.targetName && existingNames.has(r.targetName)) return true;
        return !r.targetName && (!r.targetId || !accMap.has(r.targetId));
      });
    }
    return state.rules.filter((r) => {
      if (r.kind !== 'category' || !r.targetId) return false;
      return catMap.get(r.targetId)?.kind === catKind;
    });
  }, [state.rules, state.accounts, kind, catKind, catMap, accMap]);

  const { parseRulesSorted, parseAiNewCount, parseAiEvolvedCount, parseHitsCount } = useMemo(() => {
    const sorted = [...(state.parseRules ?? [])].sort(
      (a, b) => (b.updatedAt ?? b.createdAt) - (a.updatedAt ?? a.createdAt)
    );
    let aiNew = 0;
    let aiEvolved = 0;
    let hitSum = 0;
    for (const r of sorted) {
      if (r.origin === 'ai_new') aiNew += 1;
      else if (r.origin === 'ai_evolved') aiEvolved += 1;
      hitSum += r.hitCount ?? 0;
    }
    for (const sr of state.autoSweepRules ?? []) {
      hitSum += sr.hitCount ?? 0;
    }
    return {
      parseRulesSorted: sorted,
      parseAiNewCount: aiNew,
      parseAiEvolvedCount: aiEvolved,
      parseHitsCount: hitSum,
    };
  }, [state.parseRules, state.autoSweepRules]);

  const includeOrphans = false;

  // ---------- 分类规则分组（按 Tab 惰性计算，仅支出/收入 Tab 计算）----------
  const categorySections = useMemo<RuleSection[]>(() => {
    if (kind === 'account' || kind === 'parse') return EMPTY_SECTIONS;
    const hitOf = (r: Rule) => hitMap.get(r.id) ?? 0;
    const byTarget = new Map<string, Rule[]>();
    for (const r of state.rules) {
      if (r.kind !== 'category' || !r.targetId) continue;
      const arr = byTarget.get(r.targetId);
      if (arr) arr.push(r);
      else byTarget.set(r.targetId, [r]);
    }

    const roots: Category[] = [];
    const kidsByRoot = new Map<string, Category[]>();
    for (const c of state.categories) {
      if (!c.enabled) continue;
      if (!c.parentId) {
        if (c.kind === catKind) roots.push(c);
      } else {
        const arr = kidsByRoot.get(c.parentId);
        if (arr) arr.push(c);
        else kidsByRoot.set(c.parentId, [c]);
      }
    }
    roots.sort((a, b) => a.sortIndex - b.sortIndex);

    const sections: RuleSection[] = roots.map((root) => {
      const kids = (kidsByRoot.get(root.id) ?? []).slice().sort((a, b) => a.sortIndex - b.sortIndex);
      // 大类本身永远排第一行：可以给它挂规则（只记到大类）
      const leafCats = kids.length > 0 ? [root, ...kids] : [root];

      const leavesAll: LeafGroup[] = leafCats.map((c) => {
        const sortedRules = (byTarget.get(c.id) ?? []).slice().sort((a, b) => hitOf(b) - hitOf(a));
        let lHits = 0;
        for (const r of sortedRules) lHits += hitOf(r);
        return {
          id: c.id,
          name: c.name,
          color: c.color,
          icon: c.icon,
          enabled: c.enabled,
          rules: sortedRules,
          hitSum: lHits,
        };
      });

      const rootLeaf = leavesAll.find((l) => l.id === root.id);
      const rest = leavesAll
        .filter((l) => l.id !== root.id)
        .sort((a, b) => {
          const d = b.hitSum - a.hitSum;
          if (d !== 0) return d;
          return (catMap.get(a.id)?.sortIndex ?? 0) - (catMap.get(b.id)?.sortIndex ?? 0);
        });
      const leaves = rootLeaf ? [rootLeaf, ...rest] : rest;

      let ruleCount = 0;
      let hitSum = 0;
      for (const l of leaves) {
        ruleCount += l.rules.length;
        hitSum += l.hitSum;
      }

      return {
        id: root.id,
        name: root.name,
        icon: root.icon,
        color: root.color,
        leaves,
        ruleCount,
        hitSum,
        sortKey: root.sortIndex,
        // 展开大类时，默认展开「命中最多的那个小类」；大类本身永远留在第一行
        topLeafId: kids.length > 0 ? rest[0]?.id : root.id,
      };
    });

    if (includeOrphans) {
      const orphans = state.rules.filter(
        (r) => r.kind === 'category' && (!r.targetId || !catMap.has(r.targetId))
      );
      if (orphans.length > 0) {
        const sortedOrphans = orphans.slice().sort((a, b) => hitOf(b) - hitOf(a));
        let oHits = 0;
        for (const r of sortedOrphans) oHits += hitOf(r);
        sections.push({
          id: '__uncat_cat__',
          name: '未指定分类',
          icon: 'help-circle',
          color: UNCAT_COLOR,
          leaves: [
            {
              id: '__uncat_leaf__',
              name: '未指定分类',
              color: UNCAT_COLOR,
              icon: 'help-circle',
              enabled: true,
              rules: sortedOrphans,
              hitSum: oHits,
            },
          ],
          ruleCount: sortedOrphans.length,
          hitSum: oHits,
          sortKey: 9999,
          topLeafId: '__uncat_leaf__',
        });
      }
    }

    // 按命中次数排序，命中相同才看原来的分类顺序
    return sections.sort((a, b) => {
      const d = b.hitSum - a.hitSum;
      return d !== 0 ? d : a.sortKey - b.sortKey;
    });
  }, [kind, state.rules, state.categories, catMap, hitMap, catKind, includeOrphans]);

  // ---------- 账户规则分组（仅账户规则 Tab 惰性计算，严格对齐资产页已有账户，不展示未添加账户）----------
  const accountSections = useMemo<RuleSection[]>(() => {
    if (kind !== 'account') return EMPTY_SECTIONS;
    const hitOf = (r: Rule) => hitMap.get(r.id) ?? 0;
    const byTarget = new Map<string, Rule[]>();
    const accByName = new Map<string, Account>();
    for (const a of state.accounts) {
      if (!accByName.has(a.name)) accByName.set(a.name, a);
    }

    for (const r of state.rules) {
      if (r.kind !== 'account') continue;
      const targetAcc =
        (r.targetId ? accMap.get(r.targetId) : undefined) ??
        (r.targetName ? accByName.get(r.targetName) : undefined);
      if (targetAcc) {
        const arr = byTarget.get(targetAcc.id);
        if (arr) arr.push(r);
        else byTarget.set(targetAcc.id, [r]);
      }
    }

    const sections: RuleSection[] = [];

    // 跟资产页保持一致的分组顺序
    const knownKeys = GROUP_META.map((g) => g.key);
    const savedOrder = (state.accountGroupOrder ?? []).filter((k) => knownKeys.includes(k));
    const orderedGroups = [
      ...savedOrder,
      ...knownKeys.filter((k) => !savedOrder.includes(k)),
    ];

    orderedGroups.forEach((groupKey, gi) => {
      const g = GROUP_META.find((x) => x.key === groupKey);
      if (!g) return;
      const accs = state.accounts.filter((a) => a.group === g.key);

      const leaves: LeafGroup[] = accs
        .slice()
        .sort((a, b) => a.sortIndex - b.sortIndex)
        .map((a) => {
          const sortedRules = (byTarget.get(a.id) ?? []).slice().sort((x, y) => hitOf(y) - hitOf(x));
          let lHits = 0;
          for (const r of sortedRules) lHits += hitOf(r);
          return {
            id: a.id,
            name: a.name,
            color: g.color,
            icon: a.icon,
            enabled: true,
            account: a,
            rules: sortedRules,
            hitSum: lHits,
          };
        });

      if (leaves.length === 0) return;

      leaves.sort((a, b) => b.hitSum - a.hitSum);

      let ruleCount = 0;
      let hitSum = 0;
      for (const l of leaves) {
        ruleCount += l.rules.length;
        hitSum += l.hitSum;
      }

      sections.push({
        id: g.key,
        name: g.name,
        icon: g.icon,
        color: g.color,
        brand: g.brand,
        leaves,
        ruleCount,
        hitSum,
        sortKey: gi,
        topLeafId: leaves[0]?.id,
      });
    });

    // 目标账户已经被删掉 / 没指定目标的账户规则，单独兜底
    const unassigned: Rule[] = state.rules.filter(
      (r) => r.kind === 'account' && !r.targetName && (!r.targetId || !accMap.has(r.targetId))
    );
    if (unassigned.length > 0) {
      const sortedUnassigned = unassigned.slice().sort((a, b) => hitOf(b) - hitOf(a));
      let uHits = 0;
      for (const r of sortedUnassigned) uHits += hitOf(r);
      sections.push({
        id: 'uncat',
        name: '未指定账户',
        icon: 'help-circle',
        color: UNCAT_COLOR,
        leaves: [
          {
            id: '__uncat_acc_leaf__',
            name: '未指定账户',
            color: UNCAT_COLOR,
            icon: 'help-circle',
            enabled: true,
            rules: sortedUnassigned,
            hitSum: uHits,
          },
        ],
        ruleCount: sortedUnassigned.length,
        hitSum: uHits,
        sortKey: 999,
        topLeafId: '__uncat_acc_leaf__',
      });
    }

    return sections.sort((a, b) => {
      const d = b.hitSum - a.hitSum;
      return d !== 0 ? d : a.sortKey - b.sortKey;
    });
  }, [kind, state.rules, state.accounts, state.accountGroupOrder, accMap, hitMap]);

  const sections = kind === 'account' ? accountSections : categorySections;

  const confirmDeleteRule = useCallback(
    (r: Rule) => {
      Alert.alert(
        '删除规则',
        `确定删除「含${r.keyword}」这条规则吗？\n\n只删除规则，不会删除已有账目。`,
        [
          { text: '取消', style: 'cancel' },
          { text: '删除', style: 'destructive', onPress: () => removeRule(r.id) },
        ]
      );
    },
    [removeRule]
  );

  // ---------- 搜索（80ms 防抖避免 3000+ 规则同步过滤拖慢输入，清空 0ms 立即恢复）----------
  const searching = debouncedQuery.trim().length > 0;
  const searchResults = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    if (!q) return [];
    return rulesOfKind
      .filter((r) => r.keyword.toLowerCase().includes(q))
      .sort((a, b) => (hitMap.get(b.id) ?? 0) - (hitMap.get(a.id) ?? 0));
  }, [rulesOfKind, debouncedQuery, hitMap]);

  const targetName = useCallback(
    (r: Rule) => {
      if (!r.targetId) return '未指定';
      if (r.kind === 'account') return accMap.get(r.targetId)?.name ?? '已删除';
      return catMap.get(r.targetId)?.name ?? '已删除';
    },
    [accMap, catMap]
  );

  const toggleSection = useCallback((id: string) => {
    const isCurrentlyOpen = expandedRef.current.has(id);
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    if (!isCurrentlyOpen) {
      // 展开时清掉这个分组里手动折叠过的叶子，回到默认：展开命中最多的那一个小类
      setLeafOpenBySection((prev) => {
        if (!(id in prev)) return prev;
        const { [id]: _drop, ...rest } = prev;
        return rest;
      });
    }
  }, []);

  const toggleLeaf = useCallback((sectionId: string, leafId: string, topLeafId?: string) => {
    setLeafOpenBySection((prev) => {
      const secMap = prev[sectionId] ?? {};
      const cur = leafId in secMap ? secMap[leafId] : leafId === topLeafId;
      return {
        ...prev,
        [sectionId]: {
          ...secMap,
          [leafId]: !cur,
        },
      };
    });
  }, []);

  const jumpTo = useCallback(
    (section: RuleSection) => {
      setExpanded((prev) => {
        if (prev.has(section.id)) return prev;
        const next = new Set(prev);
        next.add(section.id);
        return next;
      });
      if (searching) return;
      const idx = sections.findIndex((s) => s.id === section.id);
      if (idx >= 0 && idx < sections.length) {
        listRef.current?.scrollToIndex({ index: idx, animated: true, viewOffset: insets.top + 12 });
      } else {
        const y = sectionYRef.current[section.id];
        if (y != null) {
          const target = Math.max(headerHRef.current + y - (insets.top + 12), 0);
          listRef.current?.scrollToOffset({ offset: target, animated: true });
        }
      }
    },
    [searching, sections, insets.top]
  );

  const { enabledCount, totalHitsCount } = useMemo(() => {
    let en = 0;
    let total = 0;
    for (const r of rulesOfKind) {
      if (r.enabled) en += 1;
      total += hitMap.get(r.id) ?? 0;
    }
    return { enabledCount: en, totalHitsCount: total };
  }, [rulesOfKind, hitMap]);

  const handleToggleRule = useCallback(
    (r: Rule, v: boolean) => updateRule(r.id, { enabled: v }),
    [updateRule]
  );

  const handleMeasureSectionY = useCallback((sectionId: string, y: number) => {
    sectionYRef.current[sectionId] = y;
  }, []);

  const handleOpenManager = useCallback(() => setShowManager(true), []);
  const handleCloseManager = useCallback(() => setShowManager(false), []);
  const handleOpenCreate = useCallback(() => setCreating(true), []);
  const handleOpenParseLab = useCallback(() => setShowParseLab(true), []);
  const handleCloseParseLab = useCallback(() => setShowParseLab(false), []);
  const handleCloseEditor = useCallback(() => {
    setCreating(false);
    setEditing(null);
    setSeed(null);
  }, []);
  const handleDeleteEditing = useCallback(
    (ruleId: string) => {
      removeRule(ruleId);
      setCreating(false);
      setEditing(null);
      setSeed(null);
    },
    [removeRule]
  );
  const handleSaveRule = useCallback(
    (keywordsInput: string | string[], targetId?: string) => {
      const kwList = Array.isArray(keywordsInput) ? keywordsInput : [keywordsInput];
      const cleanList = Array.from(new Set(kwList.map((k) => k.trim()).filter(Boolean)));
      if (cleanList.length === 0) return;

      const curEditing = editingRef.current;
      const curKind = kindRef.current;
      const snap = stateRef.current;

      if (curEditing) {
        updateRule(curEditing.id, { keyword: cleanList[0], targetId });
      } else {
        for (const kw of cleanList) {
          addRule({
            keyword: kw,
            targetId,
            kind: curKind === 'account' ? 'account' : 'category',
            priority: 60,
            enabled: true,
            provenance: 'user',
          });
        }
      }
      setCreating(false);
      setEditing(null);
      setSeed(null);
    },
    [addRule, updateRule]
  );

  const handleStartLabEvolution = useCallback(
    (rawText: string, expected: { merchant?: string; amount?: number }) => {
      startParseEvolution({
        txnId: `parse-lab-${Date.now()}`,
        rawText,
        expected,
      });
      setShowParseLab(false);
      Alert.alert(
        '已提交解析进化',
        '离线 AI 正在后台分析并做沙盒验证，完成后会在首页弹出确认卡片。'
      );
    },
    [startParseEvolution]
  );

  const renderSectionItem = useCallback(
    ({ item: section }: { item: RuleSection }) => {
      const open = expanded.has(section.id);
      return (
        <SectionCard
          section={section}
          open={open}
          leafOpenMap={open ? (leafOpenBySection[section.id] ?? EMPTY_LEAF_OPEN) : EMPTY_LEAF_OPEN}
          hitMap={hitMap}
          onMeasureY={handleMeasureSectionY}
          onToggleSection={toggleSection}
          onToggleLeaf={toggleLeaf}
          onEditRule={setEditing}
          onToggleRule={handleToggleRule}
          onDeleteRule={confirmDeleteRule}
        />
      );
    },
    [
      expanded,
      leafOpenBySection,
      hitMap,
      handleMeasureSectionY,
      toggleSection,
      toggleLeaf,
      handleToggleRule,
      confirmDeleteRule,
    ]
  );

  const renderSearchItem = useCallback(
    ({ item: r, index: i }: { item: Rule; index: number }) => (
      <View
        style={{
          backgroundColor: t.surface,
          borderTopLeftRadius: i === 0 ? 22 : 0,
          borderTopRightRadius: i === 0 ? 22 : 0,
          borderBottomLeftRadius: i === searchResults.length - 1 ? 22 : 0,
          borderBottomRightRadius: i === searchResults.length - 1 ? 22 : 0,
          borderLeftWidth: 0.5,
          borderRightWidth: 0.5,
          borderTopWidth: i === 0 ? 0.5 : 0,
          borderBottomWidth: i === searchResults.length - 1 ? 0.5 : 0,
          borderColor: t.cardBorder,
          marginTop: i === 0 ? 14 : 0,
          paddingHorizontal: 4,
          overflow: 'hidden',
        }}
      >
        {i > 0 ? <Hairline style={{ marginHorizontal: 12 }} /> : null}
        <MemoRuleLine
          rule={r}
          hits={hitMap.get(r.id) ?? 0}
          subtitle={targetName(r)}
          accentColor={t.accent}
          isDark={t.isDark}
          onPress={() => setEditing(r)}
          onLongPress={() => confirmDeleteRule(r)}
          onToggle={(v) => updateRule(r.id, { enabled: v })}
        />
      </View>
    ),
    [t, searchResults.length, hitMap, targetName, confirmDeleteRule, updateRule]
  );

  const renderParseItem = useCallback(
    () => (
      <ParseRulesShowcase
        parseRules={parseRulesSorted}
        autoSweepRules={state.autoSweepRules ?? []}
        accounts={state.accounts}
        aiNewCount={parseAiNewCount}
        aiEvolvedCount={parseAiEvolvedCount}
        totalHits={parseHitsCount}
        onOpenParseLab={handleOpenParseLab}
        onToggleRule={toggleParseRule}
        onDeleteRule={deleteParseRule}
        onToggleSweep={toggleAutoSweepRule}
        onDeleteSweep={deleteAutoSweepRule}
      />
    ),
    [
      parseRulesSorted,
      state.autoSweepRules,
      state.accounts,
      parseAiNewCount,
      parseAiEvolvedCount,
      parseHitsCount,
      handleOpenParseLab,
      toggleParseRule,
      deleteParseRule,
      toggleAutoSweepRule,
      deleteAutoSweepRule,
    ]
  );

  useEffect(() => {
    if (isParseTab) setSearchFocused(false);
  }, [isParseTab]);

  const listHeader = useMemo(
    () => (
      <View
        onLayout={(e) => {
          headerHRef.current = e.nativeEvent.layout.height;
        }}
      >
        {/* 头部 */}
        <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10 }}>
              <Text style={{ fontSize: 31, fontWeight: '700', color: t.text, letterSpacing: -0.8 }}>
                规则
              </Text>
              {isParseTab ? (
                <>
                  <InlineStat value={parseRulesSorted.length} unit="条进化" />
                  {(state.autoSweepRules?.length ?? 0) > 0 ? (
                    <InlineStat value={state.autoSweepRules?.length ?? 0} unit="条联动" />
                  ) : null}
                  <InlineStat value={parseHitsCount} unit="命中" />
                </>
              ) : (
                <>
                  <InlineStat value={rulesOfKind.length} unit="条" />
                  <InlineStat value={enabledCount} unit="启用" />
                  <InlineStat value={totalHitsCount} unit="命中" />
                </>
              )}
            </View>
            <Text style={{ fontSize: 10.5, color: t.text3, marginTop: 4 }}>
              {isParseTab ? '内置解析步骤与模型进化记录' : '长按规则可删除'}
            </Text>
          </View>
          <LiquidGlassContainer spacing={8} style={{ flexDirection: 'row', gap: 8 }}>
            <IconButton icon="grid-outline" onPress={handleOpenManager} />
            {!isParseTab ? <IconButton icon="add" onPress={handleOpenCreate} /> : null}
          </LiquidGlassContainer>
        </View>

        {/* 四个 Tab：平滑弹簧滑块，与统计页分段控件保持统一 */}
        <SegmentedRuleTabs tabs={RULE_TABS} value={kind} onChange={setKind} />

        {/* 搜索（解析规则只读展示页隐藏） */}
        {!isParseTab ? (
          <GlassCard
            radius={16}
            style={{
              marginTop: 14,
              ...(searchFocused ? { borderWidth: 1, borderColor: t.accent + '78' } : null),
            }}
          >
            <View
              style={{
                height: 44,
                flexDirection: 'row',
                alignItems: 'center',
                paddingHorizontal: 14,
                gap: 8,
              }}
            >
              <Ionicons name="search" size={15} color={searchFocused ? t.accent : t.text3} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setSearchFocused(false)}
                placeholder="搜索关键词"
                placeholderTextColor={t.text3}
                style={{ flex: 1, fontSize: 14.5, color: t.text, paddingVertical: 0 }}
                returnKeyType="search"
              />
              {query ? (
                <SpringPressable onPress={() => setQuery('')} hitSlop={8} scaleTo={0.9}>
                  <Ionicons name="close-circle" size={16} color={t.text3} />
                </SpringPressable>
              ) : null}
            </View>
          </GlassCard>
        ) : null}

        {/* 快速跳转（仅非搜索模式展示，避免索引错位） */}
        {!isParseTab && !searching && sections.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ marginTop: 10 }}
            contentContainerStyle={{ gap: 6, paddingRight: 8 }}
          >
            {sections.map((s) => (
              <SpringPressable key={s.id} onPress={() => jumpTo(s)} scaleTo={0.94}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 5,
                    paddingHorizontal: 10,
                    paddingVertical: 5.5,
                    borderRadius: 99,
                    backgroundColor: t.surface,
                    borderWidth: StyleSheet.hairlineWidth,
                    borderColor: t.cardBorder,
                  }}
                >
                  <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: s.color }} />
                  <Text style={{ fontSize: 11.5, fontWeight: '500', color: t.text2 }}>{s.name}</Text>
                </View>
              </SpringPressable>
            ))}
          </ScrollView>
        ) : null}
      </View>
    ),
    [
      t,
      isParseTab,
      parseRulesSorted.length,
      state.autoSweepRules?.length,
      parseHitsCount,
      rulesOfKind.length,
      enabledCount,
      totalHitsCount,
      handleOpenManager,
      handleOpenCreate,
      kind,
      searchFocused,
      query,
      searching,
      sections,
      jumpTo,
    ]
  );

  const listContentStyle = useMemo(
    () => ({
      paddingHorizontal: 20,
      paddingTop: insets.top + 8,
      paddingBottom: 112,
    }),
    [insets.top]
  );

  return (
    <>
      <FlatList
        ref={listRef}
        data={
          isParseTab
            ? PARSE_SHOWCASE_DATA
            : searching
              ? (searchResults as any[])
              : (sections as any[])
        }
        keyExtractor={keyExtractorId}
        renderItem={
          isParseTab
            ? (renderParseItem as any)
            : searching
              ? (renderSearchItem as any)
              : (renderSectionItem as any)
        }
        ListHeaderComponent={listHeader}
        ListEmptyComponent={
          <EmptyHint text={searching ? '没有匹配的规则' : '这个分类下还没有规则'} />
        }
        onScrollToIndexFailed={({ index, averageItemLength }) => {
          listRef.current?.scrollToOffset({
            offset: Math.max(0, headerHRef.current + index * averageItemLength - insets.top),
            animated: true,
          });
        }}
        initialNumToRender={12}
        maxToRenderPerBatch={16}
        updateCellsBatchingPeriod={40}
        windowSize={7}
        contentContainerStyle={listContentStyle}
        showsVerticalScrollIndicator={false}
      />

      <RuleEditor
        visible={creating || editing !== null}
        rule={creating ? null : editing}
        tabKind={kind === 'parse' ? 'expense' : kind}
        catKind={catKind}
        categories={state.categories}
        accounts={state.accounts}
        txns={state.txns}
        rules={state.rules}
        seedKeyword={seed?.keyword}
        seedTargetId={seed?.targetId}
        onClose={handleCloseEditor}
        onDelete={editing ? handleDeleteEditing : undefined}
        onSave={handleSaveRule}
      />

      <Modal
        visible={showManager}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={handleCloseManager}
      >
        {showManager ? (
          <CategoryManager visible={showManager} onClose={handleCloseManager} />
        ) : null}
      </Modal>

      <ParseTestLabSheet
        visible={showParseLab}
        onClose={handleCloseParseLab}
        rules={state.rules}
        categories={state.categories}
        accounts={state.accounts}
        parseRules={state.parseRules ?? EMPTY_PARSE_RULES}
        onStartEvolution={handleStartLabEvolution}
      />
    </>
  );
}

// ------------------------------------------------------------
// 分组卡片（React.memo 逐卡隔离：展开/折叠单个分组或叶子 0 次影响其余卡片）
// ------------------------------------------------------------

const SectionCard = React.memo(function SectionCard({
  section,
  open,
  leafOpenMap,
  hitMap,
  onMeasureY,
  onToggleSection,
  onToggleLeaf,
  onEditRule,
  onToggleRule,
  onDeleteRule,
}: {
  section: RuleSection;
  open: boolean;
  leafOpenMap: Record<string, boolean>;
  hitMap: Map<string, number>;
  onMeasureY: (sectionId: string, y: number) => void;
  onToggleSection: (sectionId: string) => void;
  onToggleLeaf: (sectionId: string, leafId: string, topLeafId?: string) => void;
  onEditRule: (r: Rule) => void;
  onToggleRule: (r: Rule, v: boolean) => void;
  onDeleteRule: (r: Rule) => void;
}) {
  const t = useTheme();
  const handleToggle = useCallback(() => onToggleSection(section.id), [onToggleSection, section.id]);

  return (
    <View
      onLayout={(e) => onMeasureY(section.id, e.nativeEvent.layout.y)}
      style={{ marginTop: 14 }}
    >
      <GlassCard radius={22} padding={0}>
        <SpringPressable onPress={handleToggle} scaleTo={0.985}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
              paddingVertical: 12,
              paddingHorizontal: 12,
            }}
          >
            {section.brand ? (
              <GroupBadge group={section} size={34} />
            ) : (
              <IconBadge name={section.icon} color={section.color} size={34} />
            )}
            <Text style={{ fontSize: 15.5, fontWeight: '600', color: t.text }}>
              {section.name}
            </Text>
            <View style={{ flex: 1 }} />
            <Text style={{ fontSize: 11.5, color: t.text3, fontVariant: ['tabular-nums'] }}>
              {section.ruleCount} 条 · {section.hitSum} 命中
            </Text>
            <AnimatedRotateChevron open={open} size={14} color={t.text3} />
          </View>
        </SpringPressable>

        {open ? (
          <FadeSlideIn enabled distance={5} durationMs={180} style={{ paddingBottom: 6 }}>
            {section.leaves.map((leaf, li) => {
              const leafExpanded =
                leaf.id in leafOpenMap ? leafOpenMap[leaf.id] : leaf.id === section.topLeafId;
              const empty = leaf.rules.length === 0;

              return (
                <View key={leaf.id}>
                  <SpringPressable
                    onPress={() => onToggleLeaf(section.id, leaf.id, section.topLeafId)}
                    scaleTo={0.985}
                  >
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 8,
                        paddingTop: li === 0 ? 4 : 10,
                        paddingBottom: 6,
                        paddingHorizontal: 14,
                        opacity: leaf.enabled ? 1 : 0.45,
                      }}
                    >
                      <View
                        style={{
                          width: 3,
                          height: 13,
                          borderRadius: 2,
                          backgroundColor: leaf.color,
                        }}
                      />
                      {leaf.account ? (
                        <AccountAvatar account={leaf.account} color={leaf.color} size={22} />
                      ) : (
                        <IconBadge name={leaf.icon} color={leaf.color} size={22} />
                      )}
                      <Text style={{ fontSize: 12.5, fontWeight: '600', color: t.text2 }}>
                        {leaf.name}
                      </Text>
                      <Text style={{ fontSize: 10.5, color: t.text3, fontVariant: ['tabular-nums'] }}>
                        {empty ? '暂无规则' : `${leaf.rules.length} 条 · ${leaf.hitSum} 命中`}
                      </Text>
                      <View style={{ flex: 1 }} />
                      {empty ? null : (
                        <AnimatedRotateChevron open={leafExpanded} size={12.5} color={t.text3} />
                      )}
                    </View>
                  </SpringPressable>

                  {leafExpanded && !empty ? (
                    <FadeSlideIn enabled distance={4} durationMs={160}>
                      <ScrollView
                        style={{ maxHeight: 5 * 47 }}
                        nestedScrollEnabled
                        showsVerticalScrollIndicator={false}
                      >
                        {leaf.rules.map((r, ri) => (
                          <View key={r.id}>
                            {ri > 0 ? <Hairline style={{ marginLeft: 44, marginRight: 12 }} /> : null}
                            <MemoRuleLine
                              rule={r}
                              hits={hitMap.get(r.id) ?? 0}
                              subtitle={null}
                              compact
                              accentColor={t.accent}
                              isDark={t.isDark}
                              onPress={() => onEditRule(r)}
                              onLongPress={() => onDeleteRule(r)}
                              onToggle={(v) => onToggleRule(r, v)}
                            />
                          </View>
                        ))}
                      </ScrollView>
                    </FadeSlideIn>
                  ) : null}
                </View>
              );
            })}
          </FadeSlideIn>
        ) : null}
      </GlassCard>
    </View>
  );
});

function RuleLine({
  rule,
  hits,
  subtitle,
  compact,
  accentColor,
  isDark,
  onPress,
  onLongPress,
  onToggle,
}: {
  rule: Rule;
  hits: number;
  subtitle?: string | null;
  compact?: boolean;
  accentColor?: string;
  isDark?: boolean;
  onPress: () => void;
  onLongPress?: () => void;
  onToggle: (v: boolean) => void;
}) {
  const t = useTheme();
  const activeAccent = accentColor ?? t.accent;
  const longPressed = useRef(false);
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingVertical: compact ? 8 : 11,
        paddingLeft: compact ? 44 : 12,
        paddingRight: 10,
        opacity: rule.enabled ? 1 : 0.45,
      }}
    >
      <Pressable
        style={{ flex: 1 }}
        hitSlop={4}
        delayLongPress={450}
        onLongPress={
          onLongPress
            ? () => {
                longPressed.current = true;
                onLongPress();
                // 有些平台长按后不会再触发 onPress，超时自动解除
                setTimeout(() => {
                  longPressed.current = false;
                }, 700);
              }
            : undefined
        }
        onPress={() => {
          if (longPressed.current) {
            longPressed.current = false;
            return;
          }
          onPress();
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text
            numberOfLines={1}
            style={{ fontSize: compact ? 13.5 : 14, fontWeight: '500', color: t.text }}
          >
            含「{rule.keyword}」
          </Text>
          {rule.provenance === 'synthesized' ? (
            <Tag text="自动" accent />
          ) : rule.provenance === 'user' ? (
            <Tag text="自定义" />
          ) : rule.edited ? (
            <Tag text="已修改" />
          ) : null}
        </View>
        {subtitle ? (
          <Text style={{ fontSize: 11.5, color: t.text3, marginTop: 3 }}>→ {subtitle}</Text>
        ) : null}
      </Pressable>

      <Text style={{ fontSize: 11, color: t.text3, fontVariant: ['tabular-nums'] }}>
        {hits} 次
      </Text>

      <Switch
        value={rule.enabled}
        onValueChange={onToggle}
        trackColor={{ true: activeAccent, false: t.fill }}
      />
    </View>
  );
}

const MemoRuleLine = React.memo(RuleLine, (prev, next) => {
  return (
    prev.rule === next.rule &&
    prev.hits === next.hits &&
    prev.subtitle === next.subtitle &&
    prev.compact === next.compact &&
    prev.accentColor === next.accentColor &&
    prev.isDark === next.isDark
  );
});

const EmptyHint = React.memo(function EmptyHint({ text }: { text: string }) {
  const t = useTheme();
  return (
    <View style={{ alignItems: 'center', paddingVertical: 48 }}>
      <Ionicons name="sparkles-outline" size={36} color={t.text3} />
      <Text style={{ color: t.text2, fontSize: 14, marginTop: 12 }}>{text}</Text>
      <Text style={{ color: t.text3, fontSize: 12, marginTop: 4 }}>
        改一次分类，它就会自己学会一条
      </Text>
    </View>
  );
});

const InlineStat = React.memo(function InlineStat({ value, unit }: { value: number; unit: string }) {
  const t = useTheme();
  return (
    <Text style={{ fontSize: 11.5, color: t.text3, fontVariant: ['tabular-nums'] }}>
      <Text style={{ fontSize: 13.5, fontWeight: '600', color: t.text, fontVariant: ['tabular-nums'] }}>
        {value}
      </Text>{' '}
      {unit}
    </Text>
  );
});

const IconButton = React.memo(function IconButton({
  icon,
  onPress,
}: {
  icon: string;
  onPress: () => void;
}) {
  const t = useTheme();
  const native = usingNativeGlass();
  return (
    <SpringPressable onPress={onPress} hitSlop={8} scaleTo={0.92}>
      <GlassSurface
        radius={19}
        interactive
        variant="regular"
        tint={native ? undefined : t.surface}
        style={{
          width: 38,
          height: 38,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: native ? 0 : 0.5,
          borderColor: t.cardBorder,
        }}
      >
        <Ionicons name={icon as any} size={19} color={t.text} />
      </GlassSurface>
    </SpringPressable>
  );
});

const Tag = React.memo(function Tag({ text, accent: isAccent }: { text: string; accent?: boolean }) {
  const t = useTheme();
  return (
    <View
      style={{
        backgroundColor: isAccent ? t.accent + '20' : t.fill,
        paddingHorizontal: 5,
        paddingVertical: 1.5,
        borderRadius: 99,
      }}
    >
      <Text style={{ fontSize: 9.5, fontWeight: '600', color: isAccent ? t.accent : t.text2 }}>
        {text}
      </Text>
    </View>
  );
});

/** 规则页顶部四分段滑动条（弹簧滑块，全 App 分段控件视觉统一） */
const SegmentedRuleTabs = React.memo(function SegmentedRuleTabs({
  tabs,
  value,
  onChange,
}: {
  tabs: Array<[TabKind, string]>;
  value: TabKind;
  onChange: (k: TabKind) => void;
}) {
  const t = useTheme();
  const [barW, setBarW] = useState(0);
  const activeIdx = Math.max(0, tabs.findIndex(([k]) => k === value));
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

  const innerW = Math.max(0, barW - 8);
  const segW = innerW / Math.max(1, tabs.length);

  const thumbX = useMemo(
    () =>
      slide.interpolate({
        inputRange: tabs.map((_, i) => i),
        outputRange: tabs.map((_, i) => i * segW),
      }),
    [slide, tabs, segW]
  );

  return (
    <View
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        if (w > 0 && Math.abs(w - barW) > 0.5) setBarW(w);
      }}
      style={{
        flexDirection: 'row',
        marginTop: 18,
        backgroundColor: t.fill,
        padding: 4,
        borderRadius: 14,
        position: 'relative',
      }}
    >
      {segW > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 4,
            bottom: 4,
            left: 4,
            width: segW,
            borderRadius: 11,
            backgroundColor: t.accent,
            transform: [{ translateX: thumbX }],
          }}
        />
      ) : null}
      {tabs.map(([k, label]) => {
        const on = value === k;
        return (
          <Pressable key={k} style={{ flex: 1, zIndex: 1 }} onPress={() => onChange(k)}>
            <View
              style={{
                paddingVertical: 8,
                borderRadius: 11,
                alignItems: 'center',
                backgroundColor: segW === 0 && on ? t.accent : 'transparent',
              }}
            >
              <Text
                style={{
                  fontSize: 12,
                  color: on ? '#fff' : t.text2,
                  fontWeight: on ? '600' : '400',
                }}
              >
                {label}
              </Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
});

/** 规则编辑器（关闭态彻底惰性卸载，实时冲突与回放防抖避免输入卡顿） */
type RuleEditorProps = {
  visible: boolean;
  rule: Rule | null;
  tabKind: 'expense' | 'income' | 'account';
  catKind: CategoryKind;
  categories: Category[];
  accounts: Account[];
  txns: Txn[];
  rules: Rule[];
  seedKeyword?: string;
  seedTargetId?: string;
  onClose: () => void;
  onDelete?: (id: string) => void;
  onSave: (keywords: string | string[], targetId?: string) => void;
};

const RuleEditor = React.memo(function RuleEditor(props: RuleEditorProps) {
  return (
    <Modal
      visible={props.visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={props.onClose}
    >
      {props.visible ? (
        <RuleEditorContent
          key={props.rule ? `edit-${props.rule.id}` : `new-${props.tabKind}-${props.seedKeyword ?? ''}-${props.seedTargetId ?? ''}`}
          {...props}
        />
      ) : null}
    </Modal>
  );
});

function RuleEditorContent({
  visible,
  rule,
  tabKind,
  catKind,
  categories,
  accounts,
  txns,
  rules,
  seedKeyword,
  seedTargetId,
  onClose,
  onDelete,
  onSave,
}: RuleEditorProps) {
  const t = useTheme();
  const insets = useSafeAreaInsets();

  const initialKw = rule?.keyword ?? seedKeyword ?? '';
  const [keyword, setKeyword] = useState(initialKw);
  const [debouncedKeyword, setDebouncedKeyword] = useState(initialKw);
  const [kwFocused, setKwFocused] = useState(false);
  const [targetId, setTargetId] = useState<string | undefined>(rule?.targetId ?? seedTargetId);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiCands, setAiCands] = useState<AiKeywordCandidate[]>([]);
  const [aiErr, setAiErr] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedKeyword(keyword), 110);
    return () => clearTimeout(timer);
  }, [keyword]);

  const isAccount = rule ? rule.kind === 'account' : tabKind === 'account';
  const selectCategory = useCallback((c: Category) => setTargetId(c.id), []);

  const parseKeywordList = useCallback(
    (rawStr: string) => {
      const raw = rawStr.trim();
      if (!raw) return [];
      if (rule) return [raw];
      return Array.from(
        new Set(
          raw
            .split(/[,，、]+/)
            .map((x) => x.trim())
            .filter(Boolean)
        )
      );
    },
    [rule]
  );

  const parsedKeywords = useMemo(() => parseKeywordList(keyword), [keyword, parseKeywordList]);
  const debouncedKeywords = useMemo(
    () => parseKeywordList(debouncedKeyword),
    [debouncedKeyword, parseKeywordList]
  );

  const invalidKeyword =
    parsedKeywords.length === 0 ||
    parsedKeywords.some((k) => !/[\u4e00-\u9fa5A-Za-z0-9]/.test(k));

  const targetValid = useMemo(() => {
    if (!targetId) return false;
    return isAccount
      ? accounts.some((a) => a.id === targetId)
      : categories.some((c) => c.id === targetId && c.kind === catKind);
  }, [targetId, isAccount, accounts, categories, catKind]);

  const computeConflicts = useCallback(
    (kwList: string[]) => {
      const conflicts: Array<{
        kw: string;
        type: 'same' | 'conflict';
        targetName: string;
      }> = [];
      for (const kw of kwList) {
        const hit = findRuleConflict(rules, categories, {
          kind: isAccount ? 'account' : 'category',
          catKind: isAccount ? undefined : catKind,
          keyword: kw,
          targetId,
          editingId: rule?.id,
        });
        if (hit) conflicts.push({ kw, type: hit.type, targetName: hit.targetName });
      }
      return conflicts;
    },
    [rules, categories, isAccount, catKind, targetId, rule?.id]
  );

  const conflictInfo = useMemo(
    () => computeConflicts(debouncedKeywords),
    [debouncedKeywords, computeConflicts]
  );

  const hasExactSameAll =
    debouncedKeywords.length > 0 &&
    debouncedKeyword === keyword &&
    debouncedKeywords.every((kw) =>
      conflictInfo.some((c) => c.kw === kw && c.type === 'same')
    );

  const broadWarning = useMemo(() => {
    const GENERIC_BROAD = new Set([
      '支付', '消费', '银行', '转账', '收款', '付款', '商城', '订单', '微信', '支付宝',
    ]);
    return parsedKeywords.find(
      (k) => [...k].length < 2 || (!isAccount && GENERIC_BROAD.has(k.toLowerCase()))
    );
  }, [parsedKeywords, isAccount]);

  const canSubmit = !invalidKeyword && targetValid && !hasExactSameAll;

  const liveReplay = useMemo(() => {
    const kw = debouncedKeywords[0] ?? '';
    if (!kw || !targetId) return null;
    return isAccount
      ? replayAccount(kw, targetId, txns)
      : replay(kw, targetId, txns, catKind);
  }, [debouncedKeywords, targetId, txns, isAccount, catKind]);

  const handleSave = () => {
    if (!canSubmit || !targetId) return;
    // 保存瞬间用当前实时 parsedKeywords 做一次精确冲突核验，消除防抖窗口期竞态
    const freshConflicts = computeConflicts(parsedKeywords);
    if (
      parsedKeywords.length > 0 &&
      parsedKeywords.every((kw) => freshConflicts.some((c) => c.kw === kw && c.type === 'same'))
    ) {
      setDebouncedKeyword(keyword);
      return;
    }
    const conflictsOnly = freshConflicts.filter((c) => c.type === 'conflict');
    const payload = rule ? parsedKeywords[0] : parsedKeywords;
    if (conflictsOnly.length > 0) {
      const sample = conflictsOnly
        .slice(0, 3)
        .map((c) => `「${c.kw}」→「${c.targetName}」`)
        .join('、');
      Alert.alert(
        '迁移已有规则？',
        `${sample}${conflictsOnly.length > 3 ? '等' : ''}当前已指向其它${
          isAccount ? '账户' : '分类'
        }，保存后会直接迁移到新目标。`,
        [
          { text: '取消', style: 'cancel' },
          { text: '迁移并保存', onPress: () => onSave(payload, targetId) },
        ]
      );
      return;
    }
    onSave(payload, targetId);
  };

  const runAiSuggest = async () => {
    if (!targetId) {
      setAiErr(isAccount ? '请先选择一个账户' : '请先选择一个目标分类');
      return;
    }
    if (aiBusy) return;
    setAiBusy(true);
    setAiErr('');
    try {
      const targetName = isAccount
        ? accounts.find((a) => a.id === targetId)?.name ?? '账户'
        : categories.find((c) => c.id === targetId)?.name ?? '分类';
      const sampleRaw = txns.find(
        (x) =>
          x.rawText &&
          ((isAccount && x.accountId === targetId) ||
            (!isAccount && x.categoryId === targetId))
      )?.rawText;
      const res = await suggestKeywordsWithAi({
        merchant: keyword.trim() || targetName,
        rawText: sampleRaw,
        kind: isAccount ? 'account' : 'category',
        targetId,
        targetName,
        categoryKind: isAccount ? undefined : catKind,
        existingKeywords: keyword.trim() ? [keyword.trim()] : [],
        txns,
        rules,
        categories,
      });
      if (res.ok) {
        setAiCands(res.candidates);
        if (res.candidates.length === 0) {
          setAiErr('本地模型未发现额外高频关键词');
        }
      } else {
        setAiErr(res.error);
      }
    } catch (e: any) {
      setAiErr(e?.message ?? String(e));
    } finally {
      setAiBusy(false);
    }
  };

  return (
      <View style={{ flex: 1, backgroundColor: t.bg }}>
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
            <Text style={{ fontSize: 20, fontWeight: '700', color: t.text }}>
              {rule ? '编辑规则' : isAccount ? '新建账户规则' : '新建分类规则'}
            </Text>
            <View style={{ flex: 1 }} />
            <SpringPressable onPress={onClose} hitSlop={10} scaleTo={0.94}>
              <Text style={{ fontSize: 15, color: t.text2 }}>取消</Text>
            </SpringPressable>
            <SpringPressable
              onPress={handleSave}
              disabled={!canSubmit}
              hitSlop={10}
              scaleTo={0.93}
              style={{ marginLeft: 14 }}
            >
              <View
                style={{
                  paddingHorizontal: 16,
                  paddingVertical: 7,
                  borderRadius: 99,
                  backgroundColor: t.accent,
                  opacity: canSubmit ? 1 : 0.35,
                }}
              >
                <Text style={{ fontSize: 14, fontWeight: '700', color: '#fff' }}>保存</Text>
              </View>
            </SpringPressable>
          </View>

          <Text style={{ fontSize: 13, color: t.text2, marginTop: 20, marginBottom: 8 }}>
            当文字里包含
          </Text>
          <GlassCard
            radius={18}
            style={kwFocused ? { borderWidth: 1, borderColor: t.accent + '78' } : undefined}
          >
            <View style={{ padding: 16 }}>
              <TextInput
                value={keyword}
                onChangeText={setKeyword}
                onFocus={() => setKwFocused(true)}
                onBlur={() => setKwFocused(false)}
                placeholder={isAccount ? '例如：余额宝' : '例如：便利店（新增可用逗号添多个）'}
                placeholderTextColor={t.text3}
                maxLength={rule ? 24 : 60}
                style={{ fontSize: 19, fontWeight: '600', color: t.text, padding: 0 }}
                autoFocus
              />
              {!rule && parsedKeywords.length > 1 ? (
                <FadeSlideIn enabled distance={4} durationMs={180}>
                  <Hairline style={{ marginTop: 12, marginBottom: 10 }} />
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                    <Text style={{ fontSize: 11, color: t.text3 }}>
                      将建 {parsedKeywords.length} 条：
                    </Text>
                    {parsedKeywords.map((kw) => (
                      <View
                        key={kw}
                        style={{
                          paddingHorizontal: 8,
                          paddingVertical: 2.5,
                          borderRadius: 99,
                          backgroundColor: t.accent + '18',
                        }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: '600', color: t.accent }}>
                          含「{kw}」
                        </Text>
                      </View>
                    ))}
                  </View>
                </FadeSlideIn>
              ) : null}
            </View>
          </GlassCard>

          {hasExactSameAll ? (
            <Text style={{ fontSize: 11.5, color: '#FF9500', marginTop: 6, paddingHorizontal: 2 }}>
              相同关键词与目标的启用规则已存在，无需重复添加
            </Text>
          ) : conflictInfo.some((c) => c.type === 'conflict') ? (
            <Text style={{ fontSize: 11.5, color: '#FF9500', marginTop: 6, paddingHorizontal: 2 }}>
              {conflictInfo
                .filter((c) => c.type === 'conflict')
                .slice(0, 2)
                .map((c) => `「${c.kw}」当前归到「${c.targetName}」`)
                .join('；')}
              ，保存后将迁移到新目标
            </Text>
          ) : broadWarning ? (
            <Text style={{ fontSize: 11.5, color: '#FF9500', marginTop: 6, paddingHorizontal: 2 }}>
              关键词「{broadWarning}」过短或偏泛，建议用更具体的词以防误伤其它账单
            </Text>
          ) : keyword.trim().length > 0 && invalidKeyword ? (
            <Text style={{ fontSize: 11.5, color: '#FF3B30', marginTop: 6, paddingHorizontal: 2 }}>
              关键词需包含有效的文字、字母或数字
            </Text>
          ) : null}

          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              marginTop: 10,
            }}
          >
            {liveReplay ? (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4.5,
                  paddingHorizontal: 9,
                  paddingVertical: 4.5,
                  borderRadius: 99,
                  backgroundColor:
                    liveReplay.newlyWrong > 0
                      ? '#FF95001A'
                      : liveReplay.affected > 0
                        ? '#34C7591A'
                        : t.fill,
                }}
              >
                <Ionicons
                  name={
                    liveReplay.newlyWrong > 0
                      ? 'alert-circle'
                      : liveReplay.affected > 0
                        ? 'shield-checkmark'
                        : 'ellipse-outline'
                  }
                  size={12}
                  color={
                    liveReplay.newlyWrong > 0
                      ? '#FF9500'
                      : liveReplay.affected > 0
                        ? '#34C759'
                        : t.text3
                  }
                />
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: '600',
                    fontVariant: ['tabular-nums'],
                    color:
                      liveReplay.newlyWrong > 0
                        ? '#FF9500'
                        : liveReplay.affected > 0
                          ? '#34C759'
                          : t.text3,
                  }}
                >
                  {!rule && parsedKeywords.length > 1 ? '首词命中' : '命中'} {liveReplay.affected} 笔
                  {liveReplay.newlyWrong > 0
                    ? ` · ${liveReplay.newlyWrong} 笔冲突`
                    : liveReplay.affected > 0
                      ? ' · 零冲突'
                      : ''}
                </Text>
              </View>
            ) : (
              <Text style={{ fontSize: 11.5, color: t.text3, flex: 1 }}>
                输入关键词与目标即可实时测算历史命中
              </Text>
            )}

            <SpringPressable onPress={runAiSuggest} hitSlop={8} scaleTo={0.94}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 99,
                  backgroundColor: t.accent + '16',
                }}
              >
                {aiBusy ? (
                  <ThinkingDots color={t.accent} size={3.5} gap={2.5} />
                ) : (
                  <Ionicons
                    name="sparkles-outline"
                    size={12}
                    color={t.accent}
                  />
                )}
                <Text
                  style={{
                    fontSize: 11.5,
                    fontWeight: '600',
                    color: t.accent,
                  }}
                >
                  {aiBusy ? '生成中' : 'AI 推荐词'}
                </Text>
              </View>
            </SpringPressable>
          </View>

          {aiCands.length > 0 ? (
            <FadeSlideIn enabled distance={5} durationMs={180}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                {aiCands.map((c) => {
                  const active = keyword.trim() === c.keyword;
                  return (
                    <SpringPressable
                      key={c.keyword}
                      scaleTo={0.94}
                      onPress={() => setKeyword(c.keyword)}
                    >
                      <View
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 6,
                          borderRadius: 99,
                          backgroundColor: active ? t.accent : t.surface,
                          borderWidth: StyleSheet.hairlineWidth,
                          borderColor: active ? 'transparent' : t.cardBorder,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: '500',
                            color: active ? '#fff' : t.text,
                          }}
                        >
                          {c.keyword}
                          {c.hits > 0 ? ` · ${c.hits}笔` : ''}
                        </Text>
                      </View>
                    </SpringPressable>
                  );
                })}
              </View>
            </FadeSlideIn>
          ) : null}

          {aiErr ? (
            <Text style={{ fontSize: 11.5, color: '#FF3B30', marginTop: 6 }}>{aiErr}</Text>
          ) : null}

          {isAccount ? (
            <>
              <Text style={{ fontSize: 13, color: t.text2, marginTop: 20, marginBottom: 8 }}>
                就记到这个账户
              </Text>
              <GlassCard radius={20} padding={14}>
                {GROUP_META.map((g) => {
                  const accs = accounts.filter((a) => a.group === g.key);
                  if (accs.length === 0) return null;
                  return (
                    <View key={g.key} style={{ marginBottom: 14 }}>
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 7,
                          marginBottom: 8,
                        }}
                      >
                        <GroupBadge group={g} size={22} />
                        <Text style={{ fontSize: 13.5, fontWeight: '600', color: t.text }}>
                          {g.name}
                        </Text>
                      </View>

                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                        {accs.map((a) => {
                          const on = targetId === a.id;
                          return (
                            <SpringPressable
                              key={a.id}
                              scaleTo={0.95}
                              onPress={() => setTargetId(a.id)}
                            >
                              <View
                                style={{
                                  flexDirection: 'row',
                                  alignItems: 'center',
                                  gap: 6,
                                  paddingHorizontal: 12,
                                  paddingVertical: 9,
                                  borderRadius: 12,
                                  backgroundColor: on ? g.color : g.color + '1A',
                                }}
                              >
                                <AccountAvatar account={a} color={g.color} size={20} />
                                <Text
                                  style={{
                                    fontSize: 14,
                                    color: on ? '#fff' : t.text,
                                    fontWeight: on ? '600' : '400',
                                  }}
                                >
                                  {accountLabel(a)}
                                </Text>
                              </View>
                            </SpringPressable>
                          );
                        })}
                      </View>
                    </View>
                  );
                })}
              </GlassCard>
            </>
          ) : (
            <>
              <Text style={{ fontSize: 13, color: t.text2, marginTop: 20, marginBottom: 8 }}>
                就归到这个分类
              </Text>
              <GlassCard radius={20} padding={14}>
                <CategoryGridPicker
                  visible={visible}
                  categories={categories}
                  kind={catKind}
                  selectedId={targetId}
                  onSelect={selectCategory}
                />
              </GlassCard>
            </>
          )}

          {rule && onDelete ? (
            <View style={{ alignItems: 'center', marginTop: 22 }}>
              <SpringPressable
                scaleTo={0.95}
                onPress={() => {
                  Alert.alert('删除这条规则？', `删除后「${rule.keyword}」不再自动归类。`, [
                    { text: '取消', style: 'cancel' },
                    {
                      text: '删除',
                      style: 'destructive',
                      onPress: () => onDelete(rule.id),
                    },
                  ]);
                }}
              >
                <View
                  style={{
                    paddingHorizontal: 22,
                    paddingVertical: 10,
                    borderRadius: 99,
                    backgroundColor: '#FF3B3016',
                  }}
                >
                  <Text style={{ fontSize: 13.5, fontWeight: '700', color: '#FF3B30' }}>
                    删除这条规则
                  </Text>
                </View>
              </SpringPressable>
            </View>
          ) : null}

        </ScrollView>
    </View>
  );
}

// ------------------------------------------------------------
// 第 4 个 Tab：解析规则（苹果极简风格 · 动态步骤轨道 + 进化记录）
// ------------------------------------------------------------

const PARSE_KIND_META: Record<
  ParseRuleKind,
  { label: string; shortLabel: string; color: string; icon: string; stepIndex: number }
> = {
  noise_line: { label: '噪声行屏蔽', shortLabel: '噪声屏蔽', color: '#6E7191', icon: 'eye-off-outline', stepIndex: 0 },
  direction_hint: { label: '收支方向', shortLabel: '方向锁定', color: '#5B6CFF', icon: 'compass-outline', stepIndex: 0 },
  amount_extract: { label: '金额定位', shortLabel: '金额提取', color: '#5B6CFF', icon: 'cash-outline', stepIndex: 1 },
  merchant_extract: { label: '商户提取', shortLabel: '商户提取', color: '#5B6CFF', icon: 'cut-outline', stepIndex: 2 },
  merchant_normalize: { label: '商户归名', shortLabel: '商户归名', color: '#5B6CFF', icon: 'swap-horizontal-outline', stepIndex: 2 },
  account_alias: { label: '账户映射', shortLabel: '账户映射', color: '#5B6CFF', icon: 'card-outline', stepIndex: 3 },
  time_extract: { label: '时间定位', shortLabel: '时间提取', color: '#5B6CFF', icon: 'time-outline', stepIndex: 3 },
};

const PIPELINE_NODES = [
  {
    step: '01',
    short: '清洗',
    title: '文本清洗与方向识别',
    desc: '按截屏视觉行还原原文结构，剔除广告干扰并优先锁定收入、支出或互转方向。',
    icon: 'funnel-outline',
  },
  {
    step: '02',
    short: '金额',
    title: '实付金额定位',
    desc: '精准捕捉交易主金额，自动屏蔽余额、红包立减、卡号尾号等干扰数字。',
    icon: 'cash-outline',
  },
  {
    step: '03',
    short: '商户',
    title: '商户名称提取与整理',
    desc: '优先从主标题或收款方字段提取名称，自动去除门店编号与支付方式前缀。',
    icon: 'storefront-outline',
  },
  {
    step: '04',
    short: '账户',
    title: '账户与交易时间识别',
    desc: '根据银行卡尾号与支付渠道匹配你的账户，并还原精确的账单交易时间。',
    icon: 'card-outline',
  },
  {
    step: '05',
    short: '归类',
    title: '智能分类入账',
    desc: '结合你的自定义规则与历史偏好自动归入对应分类，完成无感入账。',
    icon: 'pricetag-outline',
  },
] as const;

const ENGINE_SUCCESS = '#34C759';

const ParseRulesShowcase = React.memo(function ParseRulesShowcase({
  parseRules,
  autoSweepRules,
  accounts,
  aiNewCount,
  aiEvolvedCount,
  totalHits,
  onOpenParseLab,
  onToggleRule,
  onDeleteRule,
  onToggleSweep,
  onDeleteSweep,
}: {
  parseRules: ParseRule[];
  autoSweepRules: AutoSweepRule[];
  accounts: Account[];
  aiNewCount: number;
  aiEvolvedCount: number;
  totalHits: number;
  onOpenParseLab: () => void;
  onToggleRule: (id: string, enabled: boolean) => void;
  onDeleteRule: (id: string) => void;
  onToggleSweep: (id: string, enabled: boolean) => void;
  onDeleteSweep: (id: string) => void;
}) {
  const t = useTheme();
  const engineAccent = t.accent;
  const pickBusiestNode = useCallback((rules: ParseRule[]): number => {
    let bestIdx = 0;
    let bestEnabled = -1;
    let bestTotal = -1;
    for (let idx = 0; idx < PIPELINE_NODES.length; idx++) {
      let enabledCnt = 0;
      let totalCnt = 0;
      for (const r of rules) {
        if ((PARSE_KIND_META[r.kind]?.stepIndex ?? 0) === idx) {
          totalCnt += 1;
          if (r.enabled) enabledCnt += 1;
        }
      }
      if (enabledCnt > bestEnabled || (enabledCnt === bestEnabled && totalCnt > bestTotal)) {
        bestEnabled = enabledCnt;
        bestTotal = totalCnt;
        bestIdx = idx;
      }
    }
    return bestTotal > 0 ? bestIdx : 0;
  }, []);
  const userPickedNodeRef = useRef(false);
  const [selectedNode, setSelectedNode] = useState<number>(() => pickBusiestNode(parseRules));
  const [stepDir, setStepDir] = useState<'left' | 'right' | 'up'>('up');
  const [railW, setRailW] = useState(0);
  const railProgress = useRef(new Animated.Value(selectedNode)).current;

  useEffect(() => {
    if (!userPickedNodeRef.current) {
      setSelectedNode(pickBusiestNode(parseRules));
    }
  }, [parseRules, pickBusiestNode]);

  useEffect(() => {
    const anim = Animated.spring(railProgress, {
      toValue: selectedNode,
      damping: 22,
      stiffness: 240,
      mass: 0.85,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [selectedNode, railProgress]);

  const railTrackW = railW * 0.8;
  const railTranslateX = useMemo(
    () =>
      railProgress.interpolate({
        inputRange: [0, 4],
        outputRange: [-(railTrackW > 0 ? railTrackW : 1), 0],
        extrapolate: 'clamp',
      }),
    [railProgress, railTrackW]
  );

  const [expandedRuleId, setExpandedRuleId] = useState<string | null>(null);
  const [showAllNodes, setShowAllNodes] = useState(false);

  const { rulesByNode, allRulesByNode, enabledCount } = useMemo(() => {
    const enabledBuckets: ParseRule[][] = PIPELINE_NODES.map(() => []);
    const allBuckets: ParseRule[][] = PIPELINE_NODES.map(() => []);
    let en = 0;
    for (const r of parseRules) {
      const idx = PARSE_KIND_META[r.kind]?.stepIndex ?? 0;
      if (allBuckets[idx]) allBuckets[idx].push(r);
      if (r.enabled) {
        en += 1;
        if (enabledBuckets[idx]) enabledBuckets[idx].push(r);
      }
    }
    return { rulesByNode: enabledBuckets, allRulesByNode: allBuckets, enabledCount: en };
  }, [parseRules]);

  const filteredRules = useMemo(() => {
    if (showAllNodes) return parseRules;
    return allRulesByNode[selectedNode] ?? [];
  }, [parseRules, allRulesByNode, selectedNode, showAllNodes]);

  const activeNode = PIPELINE_NODES[selectedNode] ?? PIPELINE_NODES[0];
  const activeNodeRules = rulesByNode[selectedNode] ?? [];

  return (
    <View style={{ marginTop: 14, gap: 16 }}>
      {/* 顶部 Hero 概览卡 + 纤细 5 步进度轨道 */}
      <GlassCard radius={24} padding={18}>
        {/* 标题行 */}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
            <View
              style={{
                width: 36,
                height: 36,
                borderRadius: 12,
                backgroundColor: engineAccent + '16',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name="sparkles-outline" size={18} color={engineAccent} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontSize: 16, fontWeight: '700', color: t.text, letterSpacing: -0.2 }} numberOfLines={1}>
                智能解析引擎
              </Text>
              <Text
                style={{ fontSize: 11.5, color: t.text3, marginTop: 2 }}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.9}
              >
                规则与模型协同进化
              </Text>
            </View>
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <SpringPressable onPress={onOpenParseLab} hitSlop={6} scaleTo={0.94}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                  paddingHorizontal: 9,
                  paddingVertical: 4.5,
                  borderRadius: 99,
                  backgroundColor: engineAccent + '16',
                }}
              >
                <Ionicons name="flask-outline" size={12} color={engineAccent} />
                <Text style={{ fontSize: 11, fontWeight: '600', color: engineAccent }}>
                  实测台
                </Text>
              </View>
            </SpringPressable>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
                paddingHorizontal: 9,
                paddingVertical: 4.5,
                borderRadius: 99,
                backgroundColor: ENGINE_SUCCESS + '16',
              }}
            >
              <TodayPulseDot color={ENGINE_SUCCESS} />
              <Text style={{ fontSize: 11, fontWeight: '600', color: ENGINE_SUCCESS }}>
                运行中
              </Text>
            </View>
          </View>
        </View>

        {/* 3 列极简统计指标（支持平滑数值滚动） */}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            marginTop: 16,
            paddingVertical: 11,
            paddingHorizontal: 4,
            borderRadius: 16,
            backgroundColor: t.fill,
          }}
        >
          <View style={{ flex: 1, alignItems: 'center' }}>
            <RollingMoney
              value={enabledCount}
              format={formatIntRoll}
              style={{ fontSize: 18, fontWeight: '700', color: t.text, fontVariant: ['tabular-nums'] }}
            />
            <Text style={{ fontSize: 10.5, color: t.text3, marginTop: 2 }}>
              生效进化规则
            </Text>
          </View>
          <View style={{ width: 1, height: 24, backgroundColor: t.hair }} />
          <View style={{ flex: 1, alignItems: 'center' }}>
            <RollingMoney
              value={totalHits}
              format={formatIntRoll}
              style={{ fontSize: 18, fontWeight: '700', color: engineAccent, fontVariant: ['tabular-nums'] }}
            />
            <Text style={{ fontSize: 10.5, color: t.text3, marginTop: 2 }}>
              累计精准命中
            </Text>
          </View>
          <View style={{ width: 1, height: 24, backgroundColor: t.hair }} />
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Text style={{ fontSize: 18, fontWeight: '700', color: t.text, fontVariant: ['tabular-nums'] }}>
              {aiNewCount}/{aiEvolvedCount}
            </Text>
            <Text style={{ fontSize: 10.5, color: t.text3, marginTop: 2 }}>
              新增 / 优化
            </Text>
          </View>
        </View>

        {/* 纤细步骤进度轨道（Step Rail + 平滑进度高亮线） */}
        <View
          onLayout={(e) => {
            const w = e.nativeEvent.layout.width;
            if (w > 0 && Math.abs(w - railW) > 0.5) setRailW(w);
          }}
          style={{ marginTop: 18, position: 'relative' }}
        >
          {/* 贯穿 5 个圆形节点中心的底轨道线 */}
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: '10%',
              right: '10%',
              top: 16,
              height: 2,
              borderRadius: 1,
              backgroundColor: t.isDark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.09)',
            }}
          />
          {/* 随选中节点平滑伸展的主色高亮轨道（100% 原生 GPU translateX 驱动，零每帧布局重算） */}
          {railTrackW > 0 ? (
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                left: railW * 0.1,
                top: 16,
                width: railTrackW,
                height: 2,
                borderRadius: 1,
                overflow: 'hidden',
              }}
            >
              <Animated.View
                style={{
                  width: railTrackW,
                  height: 2,
                  borderRadius: 1,
                  backgroundColor: engineAccent,
                  transform: [{ translateX: railTranslateX }],
                }}
              />
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
            {PIPELINE_NODES.map((node, idx) => {
              const attached = rulesByNode[idx] ?? [];
              const selected = selectedNode === idx;
              const hasAi = attached.length > 0;
              return (
                <SpringPressable
                  key={node.step}
                  scaleTo={0.92}
                  onPress={() => {
                    userPickedNodeRef.current = true;
                    if (idx !== selectedNode) {
                      setStepDir(idx > selectedNode ? 'right' : 'left');
                    }
                    setSelectedNode(idx);
                    setShowAllNodes(false);
                    setExpandedRuleId(null);
                  }}
                  style={{ flex: 1, alignItems: 'center' }}
                >
                  <View style={{ alignItems: 'center' }}>
                    <View style={{ position: 'relative', alignItems: 'center', justifyContent: 'center' }}>
                      {/* 实底遮罩防止细轨道线穿透半透明节点圆 */}
                      <View
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 17,
                          backgroundColor: t.surface,
                          transform: [{ scale: selected ? 1.07 : 1 }],
                          shadowColor: engineAccent,
                          shadowOpacity: selected ? 0.28 : 0,
                          shadowRadius: 8,
                          shadowOffset: { width: 0, height: 3 },
                        }}
                      >
                        <View
                          style={{
                            flex: 1,
                            borderRadius: 17,
                            alignItems: 'center',
                            justifyContent: 'center',
                            backgroundColor: selected
                              ? engineAccent
                              : hasAi
                                ? engineAccent + '1A'
                                : t.surface,
                            borderWidth: selected ? 0 : 1,
                            borderColor: hasAi ? engineAccent + '55' : t.hair,
                          }}
                        >
                          <Ionicons
                            name={node.icon as any}
                            size={15}
                            color={selected ? '#FFF' : hasAi ? engineAccent : t.text3}
                          />
                        </View>
                      </View>
                      {hasAi ? (
                        <View
                          style={{
                            position: 'absolute',
                            top: -3,
                            right: -4,
                            minWidth: 16,
                            height: 16,
                            paddingHorizontal: 4,
                            borderRadius: 8,
                            backgroundColor: selected ? ENGINE_SUCCESS : engineAccent,
                            alignItems: 'center',
                            justifyContent: 'center',
                            borderWidth: 1.5,
                            borderColor: t.surface,
                          }}
                        >
                          <Text style={{ fontSize: 9, fontWeight: '700', color: '#FFF' }}>
                            {attached.length}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    <Text
                      style={{
                        fontSize: 11.5,
                        fontWeight: selected ? '700' : hasAi ? '600' : '500',
                        color: selected ? engineAccent : hasAi ? t.text : t.text3,
                        marginTop: 7,
                      }}
                    >
                      {node.short}
                    </Text>
                  </View>
                </SpringPressable>
              );
            })}
          </View>
        </View>

        {/* 当前选中环节说明卡片（随节点点击方向滑移） */}
        <SlideFadeView
          triggerKey={selectedNode}
          direction={stepDir}
          distance={14}
          style={{ marginTop: 14 }}
        >
          <View
            style={{
              padding: 13,
              borderRadius: 16,
              backgroundColor: t.fill,
              gap: 6,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: t.text }}>
                {activeNode.step} · {activeNode.title}
              </Text>
              <View
                style={{
                  paddingHorizontal: 8,
                  paddingVertical: 2.5,
                  borderRadius: 99,
                  backgroundColor: activeNodeRules.length > 0 ? engineAccent + '18' : t.surface,
                }}
              >
                <Text
                  style={{
                    fontSize: 10.5,
                    fontWeight: '600',
                    color: activeNodeRules.length > 0 ? engineAccent : t.text3,
                  }}
                >
                  {activeNodeRules.length > 0 ? `已进化 ${activeNodeRules.length} 条` : '内置默认'}
                </Text>
              </View>
            </View>
            <Text style={{ fontSize: 12, color: t.text2, lineHeight: 18 }}>
              {activeNode.desc}
            </Text>
          </View>
        </SlideFadeView>
      </GlassCard>

      {/* 账户入账自动联动互转规则（若用户通过 AI 启用则展示，可随时开关/删除） */}
      {autoSweepRules.length > 0 ? (
        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 4 }}>
            <Text style={{ fontSize: 13, fontWeight: '700', color: t.text }}>
              账户自动联动互转
            </Text>
            <View
              style={{
                paddingHorizontal: 7,
                paddingVertical: 1.5,
                borderRadius: 99,
                backgroundColor: t.fill,
              }}
            >
              <Text style={{ fontSize: 11, fontWeight: '600', color: t.text2 }}>
                {autoSweepRules.length}
              </Text>
            </View>
          </View>
          <GlassCard radius={22} padding={6}>
            {autoSweepRules.map((sr, i) => {
              const fromAcc = accounts.find((a) => a.id === sr.fromAccountId);
              const toAcc = accounts.find((a) => a.id === sr.toAccountId);
              return (
                <View key={sr.id}>
                  {i > 0 ? <Hairline style={{ marginLeft: 50, marginRight: 10 }} /> : null}
                  <Pressable
                    onLongPress={() => {
                      Alert.alert('删除联动互转规则？', sr.summary, [
                        { text: '取消', style: 'cancel' },
                        {
                          text: '删除',
                          style: 'destructive',
                          onPress: () => onDeleteSweep(sr.id),
                        },
                      ]);
                    }}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 10,
                      paddingHorizontal: 10,
                      paddingVertical: 11,
                      opacity: sr.enabled ? 1 : 0.48,
                    }}
                  >
                    <View
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 10,
                        backgroundColor: engineAccent + '16',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Ionicons name="swap-horizontal-outline" size={16} color={engineAccent} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text numberOfLines={1} style={{ fontSize: 13.5, fontWeight: '600', color: t.text }}>
                        {fromAcc?.name ?? '原账户'} → {toAcc?.name ?? '目标账户'}
                      </Text>
                      <Text numberOfLines={1} style={{ fontSize: 11, color: t.text3, marginTop: 2 }}>
                        收入入账后自动补记互转 · 已触发 {sr.hitCount ?? 0} 次
                      </Text>
                    </View>
                    <Switch
                      value={sr.enabled}
                      onValueChange={(v) => onToggleSweep(sr.id, v)}
                      trackColor={{ false: t.fill, true: engineAccent }}
                    />
                  </Pressable>
                </View>
              );
            })}
          </GlassCard>
        </View>
      ) : null}

      {/* AI 进化记录区（随上方选中环节实时联动） */}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text style={{ fontSize: 13, fontWeight: '700', color: t.text }}>
            {showAllNodes ? 'AI 自主进化记录' : `AI 自主进化记录 · ${activeNode.short}`}
          </Text>
          <View
            style={{
              paddingHorizontal: 7,
              paddingVertical: 1.5,
              borderRadius: 99,
              backgroundColor: t.fill,
            }}
          >
            <Text style={{ fontSize: 11, fontWeight: '600', color: t.text2 }}>
              {filteredRules.length}
            </Text>
          </View>
        </View>
        {parseRules.length > 0 ? (
          parseRules.length !== (allRulesByNode[selectedNode]?.length ?? 0) ? (
            <Pressable onPress={() => setShowAllNodes((v) => !v)} hitSlop={8}>
              <Text style={{ fontSize: 11.5, fontWeight: '600', color: engineAccent }}>
                {showAllNodes ? `只看${activeNode.short}` : `查看全部 (${parseRules.length})`}
              </Text>
            </Pressable>
          ) : (
            <Text style={{ fontSize: 11, color: t.text3 }}>点单条展开对比</Text>
          )
        ) : null}
      </View>

      <SlideFadeView
        triggerKey={showAllNodes ? 'all' : `node-${selectedNode}`}
        direction={stepDir}
        distance={14}
      >
      {parseRules.length === 0 ? (
        <GlassCard radius={22} padding={18}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View
              style={{
                width: 34,
                height: 34,
                borderRadius: 11,
                backgroundColor: engineAccent + '14',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name="bulb-outline" size={17} color={engineAccent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 14, fontWeight: '700', color: t.text }}>
                暂无模型进化记录
              </Text>
              <Text style={{ fontSize: 11.5, color: t.text3, marginTop: 2 }}>
                修正一次识别偏差后，系统会自动为你沉淀专属规则
              </Text>
            </View>
          </View>

          <View
            style={{
              marginTop: 14,
              padding: 12,
              borderRadius: 15,
              backgroundColor: t.fill,
              gap: 10,
            }}
          >
            {[
              { n: '1', title: '修正错账', desc: '在账单详情改好名称、金额、方向、账户或时间' },
              { n: '2', title: '自动诊断', desc: '离线模型在首页分析原文结构并提出泛化规则' },
              { n: '3', title: '沙盒验真', desc: '回放历史账单确认零误伤后，点确认即可长期生效' },
            ].map((step) => (
              <View key={step.n} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 9 }}>
                <View
                  style={{
                    width: 20,
                    height: 20,
                    marginTop: 1,
                    borderRadius: 10,
                    backgroundColor: engineAccent + '1A',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text style={{ fontSize: 10.5, fontWeight: '700', color: engineAccent }}>
                    {step.n}
                  </Text>
                </View>
                <View style={{ flex: 1, gap: 1 }}>
                  <Text style={{ fontSize: 12.5, fontWeight: '600', color: t.text }}>
                    {step.title}
                  </Text>
                  <Text style={{ fontSize: 11.5, color: t.text3, lineHeight: 16.5 }}>
                    {step.desc}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        </GlassCard>
      ) : filteredRules.length === 0 ? (
        <GlassCard radius={22} padding={18}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View
              style={{
                width: 32,
                height: 32,
                borderRadius: 11,
                backgroundColor: t.fill,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name={activeNode.icon as any} size={15} color={t.text3} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 13.5, fontWeight: '600', color: t.text }}>
                「{activeNode.short}」环节暂无额外进化规则
              </Text>
              <Text style={{ fontSize: 11.5, color: t.text3, marginTop: 2 }}>
                内置默认策略正在稳定生效中
              </Text>
            </View>
          </View>
        </GlassCard>
      ) : (
        <GlassCard radius={22} padding={6}>
          {filteredRules.map((r, i) => {
            const meta = PARSE_KIND_META[r.kind];
            const isEvolved = r.origin === 'ai_evolved';
            const expanded = expandedRuleId === r.id;
            return (
              <View key={r.id}>
                {i > 0 ? <Hairline style={{ marginLeft: 50, marginRight: 10 }} /> : null}
                <View
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 11,
                    opacity: r.enabled || expanded ? 1 : 0.48,
                  }}
                >
                  {/* 清爽两行头（弹性按压 + 平滑旋转箭头） */}
                  <SpringPressable
                    scaleTo={0.985}
                    onPress={() => setExpandedRuleId(expanded ? null : r.id)}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 11 }}>
                      <View
                        style={{
                          width: 30,
                          height: 30,
                          borderRadius: 10,
                          backgroundColor: (r.enabled ? engineAccent : t.text3) + '16',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Ionicons
                          name={meta.icon as any}
                          size={14.5}
                          color={r.enabled ? engineAccent : t.text3}
                        />
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text
                          numberOfLines={1}
                          style={{ fontSize: 14, fontWeight: '600', color: t.text }}
                        >
                          {r.summary || describeParseRule(r)}
                        </Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 3 }}>
                          <View
                            style={{
                              paddingHorizontal: 5.5,
                              paddingVertical: 1,
                              borderRadius: 99,
                              backgroundColor: (isEvolved ? ENGINE_SUCCESS : engineAccent) + '18',
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 9.5,
                                fontWeight: '700',
                                color: isEvolved ? ENGINE_SUCCESS : engineAccent,
                              }}
                            >
                              {isEvolved ? '优化' : '新增'}
                            </Text>
                          </View>
                          {!r.enabled ? (
                            <Text style={{ fontSize: 10.5, fontWeight: '600', color: t.text3 }}>
                              已停用 ·
                            </Text>
                          ) : null}
                          <Text style={{ fontSize: 11, color: t.text2, fontWeight: '500' }}>
                            {meta.shortLabel}
                          </Text>
                          <Text style={{ fontSize: 10.5, color: t.text3 }}>·</Text>
                          <Text numberOfLines={1} style={{ fontSize: 11, color: t.text3, flex: 1 }}>
                            {r.trigger ? `含「${r.trigger}」` : `匹配「${r.pattern}」`}
                          </Text>
                        </View>
                      </View>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                        <Text
                          style={{
                            fontSize: 11.5,
                            fontWeight: '600',
                            color: r.enabled ? t.text2 : t.text3,
                            fontVariant: ['tabular-nums'],
                          }}
                        >
                          {r.hitCount ?? 0} 次
                        </Text>
                        <AnimatedRotateChevron open={expanded} size={13} color={t.text3} />
                      </View>
                    </View>
                  </SpringPressable>

                  {/* 展开态：结构化对比连线卡 + 元数据胶囊 + 开关/删除 */}
                  {expanded ? (
                    <FadeSlideIn enabled distance={5} durationMs={180}>
                      <View
                        style={{
                          marginTop: 10,
                          marginLeft: 41,
                          padding: 12,
                          borderRadius: 15,
                          backgroundColor: t.fill,
                          gap: 9,
                        }}
                      >
                        {r.reason ? (
                          <Text style={{ fontSize: 12, color: t.text2, lineHeight: 17.5 }}>
                            {r.reason}
                          </Text>
                        ) : null}

                        {r.beforeSample || r.afterSample ? (
                          <View
                            style={{
                              padding: 10,
                              borderRadius: 12,
                              backgroundColor: t.surface,
                            }}
                          >
                            {r.beforeSample ? (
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
                                  {r.beforeSample}
                                </Text>
                              </View>
                            ) : null}
                            {r.beforeSample && r.afterSample ? (
                              <View
                                style={{
                                  width: 1,
                                  height: 8,
                                  backgroundColor: t.hair,
                                  marginLeft: 20,
                                  marginVertical: 2,
                                }}
                              />
                            ) : null}
                            {r.afterSample ? (
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                <View
                                  style={{
                                    paddingHorizontal: 6,
                                    paddingVertical: 1.5,
                                    borderRadius: 6,
                                    backgroundColor: ENGINE_SUCCESS + '1A',
                                  }}
                                >
                                  <Text style={{ fontSize: 10, fontWeight: '700', color: ENGINE_SUCCESS }}>
                                    进化后
                                  </Text>
                                </View>
                                <Text
                                  numberOfLines={1}
                                  style={{
                                    fontSize: 12,
                                    fontWeight: '700',
                                    color: ENGINE_SUCCESS,
                                    flex: 1,
                                  }}
                                >
                                  {r.afterSample}
                                </Text>
                              </View>
                            ) : null}
                          </View>
                        ) : null}

                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                          <View
                            style={{
                              paddingHorizontal: 8,
                              paddingVertical: 3,
                              borderRadius: 8,
                              backgroundColor: t.surface,
                            }}
                          >
                            <Text style={{ fontSize: 10.5, color: t.text3 }}>
                              触发：{r.trigger || '全局'}
                            </Text>
                          </View>
                          <View
                            style={{
                              paddingHorizontal: 8,
                              paddingVertical: 3,
                              borderRadius: 8,
                              backgroundColor: t.surface,
                            }}
                          >
                            <Text style={{ fontSize: 10.5, color: t.text3 }}>
                              模式：{r.pattern}
                              {r.replacement ? ` → ${r.replacement}` : ''}
                            </Text>
                          </View>
                          <View
                            style={{
                              paddingHorizontal: 8,
                              paddingVertical: 3,
                              borderRadius: 8,
                              backgroundColor: t.surface,
                            }}
                          >
                            <Text style={{ fontSize: 10.5, color: t.text3 }}>
                              {fmtMonthDay(r.updatedAt || r.createdAt)}
                            </Text>
                          </View>
                        </View>

                        <Hairline style={{ marginVertical: 2 }} />

                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                            <Text style={{ fontSize: 12, fontWeight: '600', color: t.text2 }}>
                              启用此规则
                            </Text>
                            <Switch
                              value={r.enabled}
                              onValueChange={(v) => onToggleRule(r.id, v)}
                              trackColor={{ true: engineAccent, false: t.surface }}
                            />
                          </View>
                          <SpringPressable
                            hitSlop={6}
                            scaleTo={0.94}
                            onPress={() => {
                              Alert.alert(
                                '删除这条解析规则？',
                                '删除后将同步从本地和快捷指令引擎移除，之后如再识别不准仍可重新学习。',
                                [
                                  { text: '取消', style: 'cancel' },
                                  {
                                    text: '删除',
                                    style: 'destructive',
                                    onPress: () => {
                                      setExpandedRuleId(null);
                                      onDeleteRule(r.id);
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
                                gap: 4,
                                paddingHorizontal: 11,
                                paddingVertical: 6,
                                borderRadius: 99,
                                backgroundColor: '#FF3B3014',
                              }}
                            >
                              <Ionicons name="trash-outline" size={12.5} color="#FF3B30" />
                              <Text style={{ fontSize: 11.5, fontWeight: '600', color: '#FF3B30' }}>
                                删除
                              </Text>
                            </View>
                          </SpringPressable>
                        </View>
                      </View>
                    </FadeSlideIn>
                  ) : null}
                </View>
              </View>
            );
          })}
        </GlassCard>
      )}
      </SlideFadeView>
    </View>
  );
});

/**
 * 账单离线实测台（React.memo + BottomSheet 关闭态自动卸载 + 110ms 防抖分析）：
 * 粘贴任意账单原文或一句话，透明透视「5步解析提取 → 命中的进化解析规则 → 命中的分类/账户规则」，
 * 若提取不满意可直接就地发起本地 AI 解析进化，无需假记一笔再删除。
 */
type ParseTestLabProps = {
  visible: boolean;
  onClose: () => void;
  rules: Rule[];
  categories: Category[];
  accounts: Account[];
  parseRules: ParseRule[];
  onStartEvolution: (
    rawText: string,
    expected: { merchant?: string; amount?: number }
  ) => void;
};

const ParseTestLabSheet = React.memo(function ParseTestLabSheet(props: ParseTestLabProps) {
  return (
    <BottomSheet visible={props.visible} onClose={props.onClose} maxHeightRatio={0.86}>
      <ParseTestLabContent {...props} />
    </BottomSheet>
  );
});

function ParseTestLabContent({
  visible,
  onClose,
  rules,
  categories,
  accounts,
  parseRules,
  onStartEvolution,
}: ParseTestLabProps) {
  const t = useTheme();
  const [sample, setSample] = useState('');
  const [debouncedSample, setDebouncedSample] = useState('');
  const [sampleFocused, setSampleFocused] = useState(false);
  const [showCorrect, setShowCorrect] = useState(false);
  const [expMerchant, setExpMerchant] = useState('');
  const [expAmount, setExpAmount] = useState('');

  useEffect(() => {
    if (!visible) {
      setSampleFocused(false);
      setShowCorrect(false);
      setExpMerchant('');
      setExpAmount('');
    }
  }, [visible]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSample(sample), 110);
    return () => clearTimeout(timer);
  }, [sample]);

  const analysis = useMemo(() => {
    const clean = debouncedSample.trim();
    if (clean.length < 2) return null;
    try {
      return analyzeAutoText(clean, rules, categories, accounts, Date.now(), parseRules);
    } catch {
      return null;
    }
  }, [debouncedSample, rules, categories, accounts, parseRules]);

  const matchedParseList = useMemo(() => {
    if (!analysis || !analysis.ok || !analysis.matchedParseRuleIds?.length) return [];
    const byId = new Map(parseRules.map((r) => [r.id, r]));
    return analysis.matchedParseRuleIds
      .map((id) => byId.get(id))
      .filter((x): x is ParseRule => Boolean(x));
  }, [analysis, parseRules]);

  const matchedRuleObj = useMemo(() => {
    if (!analysis || !analysis.ok || !analysis.matchedRuleId) return undefined;
    return rules.find((r) => r.id === analysis.matchedRuleId);
  }, [analysis, rules]);

  const handleSubmitEvolve = () => {
    const cleanRaw = sample.trim();
    if (cleanRaw.length < 4) return;
    const m = expMerchant.trim();
    const amtNum = Number(expAmount.replace(',', '.'));
    const validAmt = Number.isFinite(amtNum) && amtNum > 0 ? amtNum : undefined;
    if (!m && !validAmt) {
      Alert.alert('请填写期望结果', '至少输入正确的商户名或金额，AI 才能针对性进化解析规则。');
      return;
    }
    onStartEvolution(cleanRaw, {
      ...(m ? { merchant: m } : {}),
      ...(validAmt ? { amount: validAmt } : {}),
    });
  };

  return (
      <ScrollView
        style={{ flexShrink: 1 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 6, paddingBottom: 10 }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View
            style={{
              width: 34,
              height: 34,
              borderRadius: 11,
              backgroundColor: t.accent + '18',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="flask-outline" size={17} color={t.accent} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 17, fontWeight: '700', color: t.text }}>
              账单离线实测台
            </Text>
            <Text style={{ fontSize: 11.5, color: t.text3, marginTop: 1 }}>
              粘贴账单原文或一句话，实时透视全链路识别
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

        <View style={{ position: 'relative', marginTop: 12 }}>
          <TextInput
            value={sample}
            onChangeText={(txt) => {
              setSample(txt);
              setShowCorrect(false);
            }}
            onFocus={() => setSampleFocused(true)}
            onBlur={() => setSampleFocused(false)}
            multiline
            placeholder={'粘贴支付截图文字或一句话\n例如：支付宝 支付成功 ¥28.50 瑞幸咖啡 招商银行储蓄卡'}
            placeholderTextColor={t.text3}
            style={{
              minHeight: 96,
              maxHeight: 160,
              borderRadius: 14,
              backgroundColor: sampleFocused ? t.surface : t.fill,
              borderWidth: 1.5,
              borderColor: sampleFocused ? t.accent : t.cardBorder,
              padding: 12,
              paddingRight: sample.length > 0 ? 34 : 12,
              fontSize: 13,
              lineHeight: 19,
              color: t.text,
              textAlignVertical: 'top',
            }}
          />
          {sample.length > 0 ? (
            <Pressable
              onPress={() => {
                setSample('');
                setShowCorrect(false);
              }}
              hitSlop={8}
              style={{ position: 'absolute', top: 10, right: 10 }}
            >
              <Ionicons name="close-circle" size={18} color={t.text3} />
            </Pressable>
          ) : null}
        </View>

        {analysis ? (
          analysis.ok ? (
            <View style={{ marginTop: 12, gap: 8 }}>
              {/* ① 解析提取结果 */}
              <View style={{ padding: 12, borderRadius: 15, backgroundColor: t.fill, gap: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Text style={{ fontSize: 11.5, fontWeight: '700', color: t.accent }}>
                    ① 5 步解析提取
                  </Text>
                  <Text style={{ fontSize: 11, color: t.text3 }}>
                    {analysis.direction === 'income'
                      ? '收入'
                      : analysis.direction === 'transfer'
                        ? '互转'
                        : '支出'}
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
                  <Text numberOfLines={1} style={{ fontSize: 15, fontWeight: '700', color: t.text, flex: 1 }}>
                    {analysis.merchant || '未提取商户'}
                  </Text>
                  <Text
                    style={{
                      fontSize: 16,
                      fontWeight: '700',
                      color: analysis.direction === 'income' ? '#2FBF71' : t.text,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    ¥{analysis.amount.toFixed(2)}
                  </Text>
                </View>
                <Text
                  style={{
                    fontSize: 11.5,
                    color: t.text3,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  时间：
                  {(() => {
                    const d = new Date(analysis.date);
                    const pad = (n: number) => String(n).padStart(2, '0');
                    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
                  })()}
                </Text>
              </View>

              {/* ② 命中的 AI 解析进化规则 */}
              <View style={{ padding: 12, borderRadius: 15, backgroundColor: t.fill, gap: 4 }}>
                <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#AF52DE' }}>
                  ② 解析进化规则命中
                </Text>
                {matchedParseList.length > 0 ? (
                  matchedParseList.map((pr) => (
                    <Text key={pr.id} style={{ fontSize: 12, color: t.text2, lineHeight: 17 }}>
                      • {describeParseRule(pr)}
                    </Text>
                  ))
                ) : (
                  <Text style={{ fontSize: 12, color: t.text3 }}>
                    走内置 5 步通用解析管线（未触发额外进化规则）
                  </Text>
                )}
              </View>

              {/* ③ 分类与账户归类 */}
              <View style={{ padding: 12, borderRadius: 15, backgroundColor: t.fill, gap: 4 }}>
                <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#2FBF71' }}>
                  ③ 规则归类与账户识别
                </Text>
                <Text style={{ fontSize: 12.5, color: t.text }}>
                  分类：{analysis.direction === 'transfer' ? '互转' : analysis.categoryPath ?? '待分类'}
                  {matchedRuleObj ? `（命中规则「${matchedRuleObj.keyword}」）` : ''}
                </Text>
                <Text style={{ fontSize: 12.5, color: t.text2 }}>
                  账户：
                  {analysis.transfer
                    ? `${analysis.transfer.fromName} → ${analysis.transfer.toName}`
                    : analysis.accountName ?? '未识别账户'}
                </Text>
              </View>

              {/* 就地发起 AI 解析进化 */}
              {!showCorrect ? (
                <SpringPressable
                  onPress={() => {
                    setExpMerchant(analysis.merchant);
                    setExpAmount(String(analysis.amount));
                    setShowCorrect(true);
                  }}
                  scaleTo={0.97}
                  style={{ marginTop: 2 }}
                >
                  <View
                    style={{
                      paddingVertical: 10,
                      borderRadius: 13,
                      backgroundColor: '#AF52DE18',
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 5,
                    }}
                  >
                    <Ionicons name="sparkles" size={13} color="#AF52DE" />
                    <Text style={{ fontSize: 12.5, fontWeight: '600', color: '#AF52DE' }}>
                      提取不准？就地发起 AI 解析进化
                    </Text>
                  </View>
                </SpringPressable>
              ) : (
                <FadeSlideIn enabled distance={6} durationMs={200}>
                  <View style={{ padding: 12, borderRadius: 15, backgroundColor: t.fill, gap: 8 }}>
                    <Text style={{ fontSize: 12, fontWeight: '600', color: t.text }}>
                      填入你期望提取的正确结果
                    </Text>
                    <TextInput
                      value={expMerchant}
                      onChangeText={setExpMerchant}
                      placeholder="期望商户名"
                      placeholderTextColor={t.text3}
                      style={{
                        backgroundColor: t.surface,
                        borderRadius: 10,
                        paddingHorizontal: 11,
                        paddingVertical: 8,
                        fontSize: 13.5,
                        color: t.text,
                      }}
                    />
                    <TextInput
                      value={expAmount}
                      onChangeText={setExpAmount}
                      placeholder="期望金额"
                      placeholderTextColor={t.text3}
                      keyboardType="decimal-pad"
                      style={{
                        backgroundColor: t.surface,
                        borderRadius: 10,
                        paddingHorizontal: 11,
                        paddingVertical: 8,
                        fontSize: 13.5,
                        color: t.text,
                        fontVariant: ['tabular-nums'],
                      }}
                    />
                    <SpringPressable onPress={handleSubmitEvolve} scaleTo={0.97}>
                      <View
                        style={{
                          paddingVertical: 10,
                          borderRadius: 12,
                          backgroundColor: '#AF52DE',
                          alignItems: 'center',
                        }}
                      >
                        <Text style={{ fontSize: 13, fontWeight: '700', color: '#fff' }}>
                          提交离线 AI 解析进化
                        </Text>
                      </View>
                    </SpringPressable>
                  </View>
                </FadeSlideIn>
              )}
            </View>
          ) : (
            <View
              style={{
                marginTop: 12,
                padding: 12,
                borderRadius: 14,
                backgroundColor: '#FF950016',
              }}
            >
              <Text style={{ fontSize: 12.5, color: '#FF9500', fontWeight: '600' }}>
                未能从文本中提取到有效金额，请补充包含金额的完整账单片段。
              </Text>
            </View>
          )
        ) : null}
      </ScrollView>
  );
}
