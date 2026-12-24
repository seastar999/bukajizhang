import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Alert,
  Animated,
  Dimensions,
  Easing,
  FlatList,
  Keyboard,
  Linking,
  Modal,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { BlurView } from 'expo-blur';
import * as Clipboard from 'expo-clipboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useRouter } from 'expo-router';
import { useStore } from '../store';
import { expense as expenseColor, income as incomeColor, moneySymbol, useTheme } from '../theme';
import { GlassCard, GlassSurface, Hairline, usingNativeGlass } from '../components/Glass';
import {
  AnimatedFillBar,
  AnimatedRotateChevron,
  FadeSlideIn,
  ShimmerLine,
  SpringPressable,
  ThinkingDots,
  TodayPulseDot,
} from '../components/Motion';
import { RecurringSheet } from './RecurringSheet';
import { BatchClassifySheet } from '../components/BatchClassifySheet';
import {
  cancelVoiceRecognition,
  isSpeechSupported,
  startVoiceRecognition,
  stopVoiceRecognition,
} from '../nativeSpeech';
import { uid } from '../types';
import {
  completeChatStream,
  completeStructuredJson,
  getLocalLlmStatus,
  LlmChatMessage,
  stopLocalLlmCompletion,
} from '../ai/localLlm';
import {
  describeRecurringSchedule,
  formatRecurringNextDate,
  normalizeRecurringTime,
} from '../domain/recurring';
import {
  AssistantCardData,
  AuditCardData,
  AutoSweepActionCardData,
  BudgetActionCardData,
  CompareEntryCardData,
  CompareTrackEntry,
  executeRoutedToolCall,
  MonthCompareCardData,
  planAssistantTurn,
  RecurringActionCardData,
  RecurringBillDraft,
  RecurringManageCardData,
  ReimburseActionCardData,
  resolveAiCompareEntry,
  RuleActionCardData,
  StatsCardData,
  TxnModifyActionCardData,
} from '../ai/ledgerAssistant';

type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  thinkingText?: string;
  thinkingMs?: number;
  card?: AssistantCardData;
  streaming?: boolean;
  usedOfflineLlm?: boolean;
  createdAt: number;
};

type BubbleAnchor = {
  x: number;
  y: number;
  width: number;
  height: number;
  touchY?: number;
};

type MessageMenuState = {
  role: 'user' | 'assistant';
  text: string;
  anchor: BubbleAnchor;
};

type ChatSession = {
  id: string;
  title: string;
  updatedAt: number;
  messages: ChatMessage[];
};

const AI_SESSIONS_KEY = 'buka.ai.sessions.v1';
const LEGACY_AI_SESSIONS_KEY = 'bukai.ai.sessions.v1';
const MAX_SAVED_SESSIONS = 30;
const EMPTY_ID_SET = new Set<string>();
const EMPTY_RULE_KEYS: Record<string, boolean> = {};
const EMPTY_RECURRING_BILLS: RecurringActionCardData['existingBills'] = [];
const keyExtractorMsg = (item: ChatMessage) => item.id;

function formatSessionTime(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  ) {
    return `今天 ${hh}:${mm}`;
  }
  return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
}

function deriveSessionTitle(msgs: ChatMessage[]): string {
  const firstUser = msgs.find((m) => m.role === 'user')?.text.trim();
  if (!firstUser) return '新对话';
  return firstUser.length > 22 ? `${firstUser.slice(0, 22)}…` : firstUser;
}

const QUICK_PROMPTS: Array<{
  label: string;
  desc: string;
  prompt: string;
  icon: string;
  color: string;
  prefill?: boolean;
}> = [
  {
    label: '上周收入多少？',
    desc: '统计上周收入笔数与明细',
    prompt: '帮我算下我上周收入多少？',
    icon: 'trending-up',
    color: '#2FBF71',
  },
  {
    label: '本月吃饭花了多少？',
    desc: '汇总餐饮大类与子分类',
    prompt: '这个月吃饭花了多少？',
    icon: 'restaurant-outline',
    color: '#FF9500',
  },
  {
    label: '本月消费复盘',
    desc: '拆解支出结构与省钱建议',
    prompt: '帮我复盘本月消费情况并给些省钱建议',
    icon: 'pie-chart-outline',
    color: '#4D96FF',
  },
  {
    label: '账本与规则体检',
    desc: '排查待分类、重复与规则',
    prompt: '帮我体检一下账本和规则，有没有待分类或重复账单',
    icon: 'shield-checkmark-outline',
    color: '#AF52DE',
  },
  {
    label: '净资产与预算',
    desc: '净资产总览与预算剩余',
    prompt: '看看我现在的净资产和本月预算情况',
    icon: 'wallet-outline',
    color: '#00B3A4',
  },
  {
    label: 'AI 对比规则记账',
    desc: '双轨校对一句话或账单',
    prompt: '对比记账：',
    icon: 'git-compare-outline',
    color: '#5856D6',
    prefill: true,
  },
];

export function AIScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const {
    state,
    addTxn,
    transfer,
    addRule,
    addRecurringBill,
    updateRecurringBill,
    removeRecurringBill,
    setBudget,
    setCategoryBudget,
    setTxnCategory,
    setTxnAccount,
    setTxnAmount,
    setTxnMerchant,
    removeTxn,
    markTxnReimbursed,
    startParseEvolution,
    recordParseRuleHits,
    addParseRuleDirect,
    addAutoSweepRule,
  } = useStore();

  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string>(() => uid());
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [expandAllHistory, setExpandAllHistory] = useState(false);
  const [showRecurringSheet, setShowRecurringSheet] = useState(false);
  const [showBatchClassify, setShowBatchClassify] = useState(false);
  const [messageMenu, setMessageMenu] = useState<MessageMenuState | null>(null);
  const [selectTextContent, setSelectTextContent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [addedRuleKeys, setAddedRuleKeys] = useState<Record<string, boolean>>({});
  const [copyToast, setCopyToast] = useState<string | null>(null);
  const copyToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const freshMsgIdsRef = useRef<Set<string>>(new Set());
  const [llmInfo, setLlmInfo] = useState<{
    ready: boolean;
    modelName: string;
  }>({ ready: false, modelName: '' });

  // 惰性派生：仅在当前会话包含体检卡 / 周期列表卡时才扫描账单或周期列表，平时零开销
  const hasAuditCard = useMemo(
    () => messages.some((m) => m.card?.kind === 'audit'),
    [messages]
  );
  const liveUncatIdSet = useMemo(() => {
    if (!hasAuditCard) return EMPTY_ID_SET;
    return new Set(
      state.txns.filter((x) => x.direction !== 'transfer' && !x.categoryId).map((x) => x.id)
    );
  }, [hasAuditCard, state.txns]);

  const hasRecurringListCard = useMemo(
    () => messages.some((m) => m.card?.kind === 'recurring_action' && m.card.mode === 'list'),
    [messages]
  );
  const liveRecurringBills = useMemo(() => {
    if (!hasRecurringListCard) return EMPTY_RECURRING_BILLS;
    return (state.recurringBills ?? []).map((b) => ({
      id: b.id,
      name: b.name,
      amountText: moneySymbol(b.amount),
      direction: b.direction,
      scheduleLabel: describeRecurringSchedule(b),
      nextDateText: formatRecurringNextDate(b.nextRunAt),
      enabled: b.enabled,
    }));
  }, [hasRecurringListCard, state.recurringBills]);

  const composerRef = useRef<AIComposerHandle>(null);
  const sessionsLoadedRef = useRef(false);
  const persistModeRef = useRef<'none' | 'bump' | 'keep'>('none');
  const persistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const persistRafRef = useRef<number | null>(null);
  const pendingPersistSessionsRef = useRef<ChatSession[] | null>(null);
  const sendingRef = useRef(false);
  const reqTokenRef = useRef(0);
  const listRef = useRef<FlatList<ChatMessage>>(null);
  const nearBottomRef = useRef(true);
  const userScrollingRef = useRef(false);
  const freshCleanupTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const signalRef = useRef<{ cancelled: boolean } | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const activeSessionIdRef = useRef(activeSessionId);
  activeSessionIdRef.current = activeSessionId;
  const addedRuleKeysRef = useRef(addedRuleKeys);
  addedRuleKeysRef.current = addedRuleKeys;

  const applyLlmInfo = useCallback((ready: boolean, modelName: string) => {
    setLlmInfo((prev) =>
      prev.ready === ready && prev.modelName === modelName ? prev : { ready, modelName }
    );
  }, []);

  const cancelPendingPersist = useCallback(() => {
    if (persistTimerRef.current) {
      clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    }
    if (persistRafRef.current !== null) {
      cancelAnimationFrame(persistRafRef.current);
      persistRafRef.current = null;
    }
    pendingPersistSessionsRef.current = null;
  }, []);

  const schedulePersistSessions = useCallback((nextSessions: ChatSession[]) => {
    if (persistTimerRef.current) {
      clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    }
    if (persistRafRef.current !== null) {
      cancelAnimationFrame(persistRafRef.current);
      persistRafRef.current = null;
    }
    pendingPersistSessionsRef.current = nextSessions;
    persistTimerRef.current = setTimeout(() => {
      persistTimerRef.current = null;
      persistRafRef.current = requestAnimationFrame(() => {
        persistRafRef.current = null;
        const payload = pendingPersistSessionsRef.current;
        if (!payload) return;
        pendingPersistSessionsRef.current = null;
        void AsyncStorage.setItem(AI_SESSIONS_KEY, JSON.stringify(payload)).catch(() => {});
      });
    }, 320);
  }, []);

  const abortActiveLlm = useCallback(() => {
    reqTokenRef.current += 1;
    if (signalRef.current) {
      signalRef.current.cancelled = true;
      signalRef.current = null;
    }
    sendingRef.current = false;
    setBusy(false);
    setTimeout(() => {
      void stopLocalLlmCompletion();
    }, 0);
  }, []);

  // 启动时加载本地持久化的历史对话（重开 App 保持全新空态界面，历史记录展示在助手卡片下方）
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const raw =
          (await AsyncStorage.getItem(AI_SESSIONS_KEY)) ??
          (await AsyncStorage.getItem(LEGACY_AI_SESSIONS_KEY));
        if (!alive) return;
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            const cleaned: ChatSession[] = parsed
              .filter((s: any) => s && typeof s.id === 'string' && Array.isArray(s.messages))
              .map((s: any) => ({
                id: s.id,
                title: typeof s.title === 'string' ? s.title : deriveSessionTitle(s.messages),
                updatedAt: typeof s.updatedAt === 'number' ? s.updatedAt : Date.now(),
                messages: s.messages.map((m: ChatMessage) => ({
                  ...m,
                  streaming: false,
                  card:
                    m.card?.kind === 'compare_entry' && m.card.aiPending
                      ? { ...m.card, aiPending: false }
                      : m.card,
                })),
              }))
              .slice(0, MAX_SAVED_SESSIONS);
            setSessions(cleaned);
          }
        }
      } catch {
        // ignore corrupt cache
      } finally {
        if (alive) sessionsLoadedRef.current = true;
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // 聊天记录变化时自动持久化到当前会话列表（仅在实质写入/交互后落盘，被动查看历史绝不篡改排序与时间）
  useEffect(() => {
    if (!sessionsLoadedRef.current) return;
    const mode = persistModeRef.current;
    if (mode === 'none') return;
    if (messages.length === 0) return;
    if (messages.some((m) => m.streaming)) return;

    persistModeRef.current = 'none';
    const snapshotMsgs = messages.slice(-60);
    setSessions((prev) => {
      const existing = prev.find((s) => s.id === activeSessionId);
      const updatedSession: ChatSession = {
        id: activeSessionId,
        title: deriveSessionTitle(snapshotMsgs),
        updatedAt: mode === 'bump' || !existing ? Date.now() : existing.updatedAt,
        messages: snapshotMsgs,
      };
      const next =
        mode === 'bump' || !existing
          ? [updatedSession, ...prev.filter((s) => s.id !== activeSessionId)].slice(
              0,
              MAX_SAVED_SESSIONS
            )
          : prev.map((s) => (s.id === activeSessionId ? updatedSession : s));
      schedulePersistSessions(next);
      return next;
    });
  }, [messages, activeSessionId, schedulePersistSessions]);

  const clearFreshCleanupTimers = useCallback(() => {
    freshCleanupTimersRef.current.forEach((timer) => clearTimeout(timer));
    freshCleanupTimersRef.current.clear();
  }, []);

  const scheduleExpireFreshId = useCallback((id: string, delayMs = 950) => {
    const timer = setTimeout(() => {
      freshCleanupTimersRef.current.delete(timer);
      freshMsgIdsRef.current.delete(id);
    }, delayMs);
    freshCleanupTimersRef.current.add(timer);
  }, []);

  const startNewChat = useCallback(() => {
    if (busyRef.current || sendingRef.current) {
      abortActiveLlm();
    }
    clearFreshCleanupTimers();
    freshMsgIdsRef.current.clear();
    persistModeRef.current = 'none';
    nearBottomRef.current = true;
    userScrollingRef.current = false;
    setActiveSessionId(uid());
    setMessages([]);
    composerRef.current?.clearDraft();
  }, [abortActiveLlm, clearFreshCleanupTimers]);

  const switchSession = useCallback(
    (session: ChatSession) => {
      if (busyRef.current || sendingRef.current) {
        abortActiveLlm();
      }
      clearFreshCleanupTimers();
      freshMsgIdsRef.current.clear();
      persistModeRef.current = 'none';
      nearBottomRef.current = true;
      userScrollingRef.current = false;
      setActiveSessionId(session.id);
      setMessages(session.messages);
    },
    [abortActiveLlm, clearFreshCleanupTimers]
  );

  const deleteSession = useCallback(
    (sessionId: string) => {
      if (activeSessionIdRef.current === sessionId && (busyRef.current || sendingRef.current)) {
        abortActiveLlm();
      }
      cancelPendingPersist();
      setSessions((prev) => {
        const next = prev.filter((s) => s.id !== sessionId);
        void AsyncStorage.setItem(AI_SESSIONS_KEY, JSON.stringify(next)).catch(() => {});
        return next;
      });
      if (activeSessionIdRef.current === sessionId) {
        persistModeRef.current = 'none';
        setActiveSessionId(uid());
        setMessages([]);
      }
    },
    [abortActiveLlm, cancelPendingPersist]
  );

  const clearAllSessions = useCallback(() => {
    Alert.alert('清空全部历史对话？', '清空后不可恢复，但不影响你的账本记录。', [
      { text: '取消', style: 'cancel' },
      {
        text: '全部清空',
        style: 'destructive',
        onPress: () => {
          if (busyRef.current || sendingRef.current) {
            abortActiveLlm();
          }
          cancelPendingPersist();
          persistModeRef.current = 'none';
          setSessions([]);
          setActiveSessionId(uid());
          setMessages([]);
          setExpandAllHistory(false);
          void AsyncStorage.removeItem(AI_SESSIONS_KEY).catch(() => {});
          void AsyncStorage.removeItem(LEGACY_AI_SESSIONS_KEY).catch(() => {});
        },
      },
    ]);
  }, [abortActiveLlm, cancelPendingPersist]);

  const refreshModelInfo = useCallback(async () => {
    try {
      const st = await getLocalLlmStatus();
      applyLlmInfo(st.engineAvailable && st.modelBundled, st.modelName);
    } catch {
      applyLlmInfo(false, '');
    }
  }, [applyLlmInfo]);

  useEffect(() => {
    void refreshModelInfo();
  }, [refreshModelInfo, state.aiSettings?.selectedModelId, state.aiSettings?.customModelFilename]);

  // 每次从「我的」下载完离线模型切回 AI 页时立即刷新头部就绪状态
  useFocusEffect(
    useCallback(() => {
      void refreshModelInfo();
    }, [refreshModelInfo])
  );

  // 离开页面卸载时安全中止流式推理、清理滚动/进场定时器，并刷盘挂起的会话持久化（确保零丢数）
  useEffect(() => {
    return () => {
      clearFreshCleanupTimers();
      if (scrollTimerRef.current) {
        clearTimeout(scrollTimerRef.current);
        scrollTimerRef.current = null;
      }
      if (persistTimerRef.current) {
        clearTimeout(persistTimerRef.current);
        persistTimerRef.current = null;
      }
      if (persistRafRef.current !== null) {
        cancelAnimationFrame(persistRafRef.current);
        persistRafRef.current = null;
      }
      if (copyToastTimerRef.current) {
        clearTimeout(copyToastTimerRef.current);
        copyToastTimerRef.current = null;
      }
      const pending = pendingPersistSessionsRef.current;
      if (pending) {
        pendingPersistSessionsRef.current = null;
        void AsyncStorage.setItem(AI_SESSIONS_KEY, JSON.stringify(pending)).catch(() => {});
      }
      if (signalRef.current) {
        signalRef.current.cancelled = true;
        signalRef.current = null;
        void stopLocalLlmCompletion();
      }
    };
  }, [clearFreshCleanupTimers]);

  const handleScrollBeginDrag = useCallback(() => {
    userScrollingRef.current = true;
  }, []);

  const handleScrollEndDrag = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, layoutMeasurement, contentSize, velocity } = e.nativeEvent;
    nearBottomRef.current = contentOffset.y + layoutMeasurement.height >= contentSize.height - 90;
    if (!velocity || Math.abs(velocity.y) < 0.05) {
      userScrollingRef.current = false;
    }
  }, []);

  const handleMomentumScrollEnd = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
    nearBottomRef.current = contentOffset.y + layoutMeasurement.height >= contentSize.height - 90;
    userScrollingRef.current = false;
  }, []);

  const handleListScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
    const atBottom = contentOffset.y + layoutMeasurement.height >= contentSize.height - 90;
    // 仅当用户主动滚动时才允许关闭自动追底，避免流式/卡片增高引起的被动 onScroll 误断追底
    if (userScrollingRef.current) {
      nearBottomRef.current = atBottom;
    } else if (atBottom) {
      nearBottomRef.current = true;
    }
  }, []);

  const scrollToBottom = useCallback((animated = true, force = false) => {
    if (!force && !nearBottomRef.current) return;
    if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = setTimeout(() => {
      scrollTimerRef.current = null;
      if (!force && !nearBottomRef.current) return;
      listRef.current?.scrollToEnd({ animated });
    }, 60);
  }, []);

  const cancelRunning = useCallback(() => {
    abortActiveLlm();
    persistModeRef.current = 'bump';
    setMessages((prev) =>
      prev.map((m) =>
        m.streaming
          ? {
              ...m,
              streaming: false,
              text:
                m.text.trim().length > 0
                  ? m.text
                  : m.card
                    ? '已停止 AI 点评，上方本地精确结果仍可直接参考。'
                    : '已停止生成。',
              card:
                m.card?.kind === 'compare_entry' && m.card.aiPending
                  ? { ...m.card, aiPending: false, aiError: '已停止 AI 校验' }
                  : m.card,
            }
          : m
      )
    );
  }, [abortActiveLlm]);

  const updateAssistantMsg = useCallback(
    (
      msgId: string,
      updater: (prev: ChatMessage) => ChatMessage,
      persistMode: 'bump' | 'keep' = 'keep'
    ) => {
      if (persistModeRef.current !== 'bump') {
        persistModeRef.current = persistMode;
      }
      setMessages((prev) => prev.map((m) => (m.id === msgId ? updater(m) : m)));
    },
    []
  );

  const handleSaveCompareEntry = useCallback(
    (
      msgId: string,
      choice: 'rule' | 'ai',
      entry: CompareTrackEntry,
      rawInput: string,
      ruleParseRuleIds?: string[]
    ) => {
      if (choice === 'rule' && ruleParseRuleIds && ruleParseRuleIds.length > 0) {
        recordParseRuleHits(ruleParseRuleIds);
      }
      if (entry.direction === 'transfer' && entry.transfer) {
        transfer(entry.transfer.fromId, entry.transfer.toId, entry.amount, {
          date: entry.date,
          rawText: rawInput,
          createdAt: Date.now(),
        });
      } else {
        addTxn({
          amount: entry.amount,
          direction: entry.direction,
          merchant: entry.merchant,
          note: '',
          categoryId: entry.categoryId,
          accountId: entry.accountId,
          date: entry.date,
          status: 'confirmed',
          rawText: rawInput,
          createdAt: Date.now(),
        });
      }
      updateAssistantMsg(msgId, (m) => {
        if (m.card?.kind !== 'compare_entry') return m;
        return {
          ...m,
          card: { ...m.card, savedChoice: choice },
        };
      });
    },
    [addTxn, transfer, recordParseRuleHits, updateAssistantMsg]
  );

  const handleLearnRuleFromCompare = useCallback(
    (msgId: string, keyword: string, categoryId: string) => {
      const kw = keyword.trim();
      if (kw.length < 2) return;
      const dup = stateRef.current.rules.some(
        (r) =>
          r.enabled &&
          r.kind === 'category' &&
          r.targetId === categoryId &&
          r.keyword.trim().toLowerCase() === kw.toLowerCase()
      );
      if (!dup) {
        addRule({
          kind: 'category',
          keyword: kw,
          targetId: categoryId,
          priority: 100,
          enabled: true,
          provenance: 'synthesized',
        });
      }
      updateAssistantMsg(msgId, (m) => {
        if (m.card?.kind !== 'compare_entry') return m;
        return {
          ...m,
          card: { ...m.card, learnedRuleKeyword: kw },
        };
      });
    },
    [addRule, updateAssistantMsg]
  );

  const handleLearnAccountFromCompare = useCallback(
    (msgId: string, keyword: string, accountId: string) => {
      const kw = keyword.trim();
      if (kw.length < 2) return;
      const dup = stateRef.current.rules.some(
        (r) =>
          r.enabled &&
          r.kind === 'account' &&
          r.targetId === accountId &&
          r.keyword.trim().toLowerCase() === kw.toLowerCase()
      );
      if (!dup) {
        addRule({
          kind: 'account',
          keyword: kw,
          targetId: accountId,
          priority: 100,
          enabled: true,
          provenance: 'synthesized',
        });
      }
      updateAssistantMsg(msgId, (m) => {
        if (m.card?.kind !== 'compare_entry') return m;
        return {
          ...m,
          card: { ...m.card, learnedAccountKeyword: kw },
        };
      });
    },
    [addRule, updateAssistantMsg]
  );

  const handleEvolveParseFromCompare = useCallback(
    (msgId: string, rawInput: string, aiEntry: CompareTrackEntry) => {
      startParseEvolution({
        txnId: `ai-compare-${Date.now()}`,
        rawText: rawInput,
        expected: {
          merchant: aiEntry.merchant,
          amount: aiEntry.amount,
          direction: aiEntry.direction,
          ...(aiEntry.accountId && aiEntry.accountName && aiEntry.accountName !== '未指定账户'
            ? { accountName: aiEntry.accountName }
            : {}),
        },
      });
      updateAssistantMsg(msgId, (m) => {
        if (m.card?.kind !== 'compare_entry') return m;
        return {
          ...m,
          card: { ...m.card, parseEvolved: true },
        };
      });
    },
    [startParseEvolution, updateAssistantMsg]
  );

  const handleCleanDuplicateGroup = useCallback(
    (msgId: string, groupKey: string, txnIds: string[], merchant: string) => {
      if (txnIds.length < 2) return;
      const toRemove = txnIds.slice(1);
      Alert.alert(
        '清理疑似重复账单？',
        `将保留最新 1 笔「${merchant}」，其余 ${toRemove.length} 笔移入回收站（7 天内随时可恢复）。`,
        [
          { text: '取消', style: 'cancel' },
          {
            text: '移入回收站',
            style: 'destructive',
            onPress: () => {
              for (const id of toRemove) {
                removeTxn(id);
              }
              updateAssistantMsg(msgId, (m) => {
                if (m.card?.kind !== 'audit') return m;
                return {
                  ...m,
                  card: {
                    ...m.card,
                    duplicateSamples: m.card.duplicateSamples.map((d) =>
                      d.key === groupKey ? { ...d, cleaned: true } : d
                    ),
                  },
                };
              });
            },
          },
        ]
      );
    },
    [removeTxn, updateAssistantMsg]
  );

  const handleAddAuditRule = useCallback(
    (merchant: string, categoryId: string) => {
      const kw = merchant.trim();
      if (kw.length < 2) return;
      const key = `${kw}|${categoryId}`;
      if (addedRuleKeysRef.current[key]) return;
      addRule({
        kind: 'category',
        keyword: kw,
        targetId: categoryId,
        priority: 100,
        enabled: true,
        provenance: 'synthesized',
      });
      setAddedRuleKeys((prev) => ({ ...prev, [key]: true }));
    },
    [addRule]
  );

  const handleConfirmTxnModify = useCallback(
    (msgId: string, card: TxnModifyActionCardData) => {
      const exists = stateRef.current.txns.some((x) => x.id === card.txnId);
      if (!exists) {
        Alert.alert('该账单已不存在', '可能已在首页被手动修改或删除。');
        return;
      }
      if (card.op === 'delete') {
        removeTxn(card.txnId);
      } else if (card.patch) {
        if (card.patch.merchant) setTxnMerchant(card.txnId, card.patch.merchant);
        if (typeof card.patch.amount === 'number' && card.patch.amount > 0) {
          setTxnAmount(card.txnId, card.patch.amount);
        }
        if (card.patch.categoryId) setTxnCategory(card.txnId, card.patch.categoryId);
        if (card.patch.accountId) setTxnAccount(card.txnId, card.patch.accountId);
      }
      updateAssistantMsg(msgId, (m) => {
        if (m.card?.kind !== 'txn_modify_action') return m;
        return { ...m, card: { ...m.card, applied: true } };
      });
    },
    [removeTxn, setTxnMerchant, setTxnAmount, setTxnCategory, setTxnAccount, updateAssistantMsg]
  );

  const handleConfirmReimburse = useCallback(
    (msgId: string, items: ReimburseActionCardData['items']) => {
      const livePendingIds = new Set(
        stateRef.current.txns
          .filter((x) => x.direction === 'expense' && x.reimburseStatus === 'pending')
          .map((x) => x.id)
      );
      const validItems = items.filter((item) => livePendingIds.has(item.txnId));
      if (validItems.length === 0) {
        Alert.alert('无需重复核销', '这些待报销账单已核销或已被删除。');
      }
      const settled: string[] = [];
      for (const item of validItems) {
        markTxnReimbursed(item.txnId, {
          creditAccountId: item.accountId,
          excludeFromStats: true,
        });
        settled.push(item.txnId);
      }
      const markDoneIds = items.map((i) => i.txnId);
      updateAssistantMsg(msgId, (m) => {
        if (m.card?.kind !== 'reimburse_action') return m;
        const prev = m.card.appliedIds ?? [];
        return {
          ...m,
          card: {
            ...m.card,
            appliedIds: [...new Set([...prev, ...settled, ...markDoneIds])],
          },
        };
      });
    },
    [markTxnReimbursed, updateAssistantMsg]
  );

  const handleConfirmRecurringManage = useCallback(
    (msgId: string, card: RecurringManageCardData) => {
      const exists = (stateRef.current.recurringBills ?? []).some((b) => b.id === card.billId);
      if (!exists) {
        Alert.alert('该周期账单已不存在', '可能已在周期账单管理页被删除。');
        return;
      }
      if (card.op === 'delete') {
        removeRecurringBill(card.billId);
      } else {
        updateRecurringBill(card.billId, { enabled: card.op === 'enable' });
      }
      updateAssistantMsg(msgId, (m) => {
        if (m.card?.kind !== 'recurring_manage_action') return m;
        return { ...m, card: { ...m.card, applied: true } };
      });
    },
    [removeRecurringBill, updateRecurringBill, updateAssistantMsg]
  );

  const handleConvertSuspectedRecurring = useCallback(
    (msgId: string, item: MonthCompareCardData['suspectedRecurring'][number]) => {
      const alreadyExists = (stateRef.current.recurringBills ?? []).some(
        (b) => b.name.trim().toLowerCase() === item.merchant.trim().toLowerCase()
      );
      if (!alreadyExists) {
        const now = new Date();
        const lastCur = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
        const curCandidate = new Date(
          now.getFullYear(),
          now.getMonth(),
          Math.min(item.dayOfMonth, lastCur),
          9,
          0,
          0
        ).getTime();
        const lastNext = new Date(now.getFullYear(), now.getMonth() + 2, 0).getDate();
        const nextCandidate = new Date(
          now.getFullYear(),
          now.getMonth() + 1,
          Math.min(item.dayOfMonth, lastNext),
          9,
          0,
          0
        ).getTime();
        const nextRunAt = normalizeRecurringTime(
          curCandidate > now.getTime() ? curCandidate : nextCandidate
        );
        addRecurringBill({
          name: item.merchant,
          amount: item.amount,
          direction: 'expense',
          categoryId: item.categoryId,
          accountId: item.accountId,
          frequency: 'monthly',
          dayOfMonth: item.dayOfMonth,
          nextRunAt,
          enabled: true,
        });
      }
      updateAssistantMsg(msgId, (m) => {
        if (m.card?.kind !== 'month_compare') return m;
        return {
          ...m,
          card: {
            ...m.card,
            suspectedRecurring: m.card.suspectedRecurring.map((s) =>
              s.merchant === item.merchant ? { ...s, converted: true } : s
            ),
          },
        };
      });
    },
    [addRecurringBill, updateAssistantMsg]
  );

  const handleConfirmRecurring = useCallback(
    (msgId: string, draftBill: RecurringBillDraft) => {
      addRecurringBill({
        name: draftBill.name,
        amount: draftBill.amount,
        direction: draftBill.direction,
        categoryId: draftBill.categoryId,
        accountId: draftBill.accountId,
        frequency: draftBill.frequency,
        dayOfMonth: draftBill.dayOfMonth,
        intervalDays: draftBill.intervalDays,
        nextRunAt: draftBill.nextRunAt,
        enabled: true,
      });
      updateAssistantMsg(msgId, (m) => {
        if (m.card?.kind !== 'recurring_action') return m;
        return {
          ...m,
          card: { ...m.card, created: true },
        };
      });
    },
    [addRecurringBill, updateAssistantMsg]
  );

  const handleConfirmBudget = useCallback(
    (msgId: string, card: BudgetActionCardData) => {
      if (card.rootCategoryId) {
        setCategoryBudget(card.monthKey, card.rootCategoryId, card.amount);
      } else {
        setBudget(card.monthKey, card.amount);
      }
      updateAssistantMsg(msgId, (m) => {
        if (m.card?.kind !== 'budget_action') return m;
        return {
          ...m,
          card: { ...m.card, applied: true },
        };
      });
    },
    [setBudget, setCategoryBudget, updateAssistantMsg]
  );

  const showCopyToast = useCallback((msg: string) => {
    setCopyToast(msg);
    if (copyToastTimerRef.current) clearTimeout(copyToastTimerRef.current);
    copyToastTimerRef.current = setTimeout(() => {
      copyToastTimerRef.current = null;
      setCopyToast(null);
    }, 1800);
  }, []);

  const handleCopyMessageText = useCallback(
    async (text: string) => {
      const clean = (text ?? '').trim();
      if (!clean) return;
      try {
        await Clipboard.setStringAsync(clean);
        showCopyToast('已复制到剪贴板');
      } catch {
        showCopyToast('复制失败，请长按选字复制');
      }
    },
    [showCopyToast]
  );

  const handleOpenMessageMenu = useCallback(
    (role: 'user' | 'assistant', text: string, anchor: BubbleAnchor) => {
      const clean = (text ?? '').trim();
      if (!clean) return;
      Keyboard.dismiss();
      setMessageMenu({ role, text: clean, anchor });
    },
    []
  );

  const handleCloseMessageMenu = useCallback(() => {
    setMessageMenu(null);
  }, []);

  const handleMenuEdit = useCallback((text: string) => {
    setMessageMenu(null);
    // 等待 Modal 退场后再拉起键盘聚焦，避免 iOS 窗口焦点切换闪跳
    setTimeout(() => {
      composerRef.current?.setDraftAndFocus(text);
    }, 100);
  }, []);

  const handleMenuCopy = useCallback(
    (text: string) => {
      setMessageMenu(null);
      void handleCopyMessageText(text);
    },
    [handleCopyMessageText]
  );

  const handleMenuSelectText = useCallback((text: string) => {
    setMessageMenu(null);
    setTimeout(() => {
      setSelectTextContent(text);
    }, 60);
  }, []);

  const handleMenuShare = useCallback((text: string) => {
    setMessageMenu(null);
    // iOS 上须等 Modal 控制器完成 dismiss 后再拉起系统 Share Sheet，避免静默失败
    setTimeout(() => {
      void Share.share({ message: text }).catch(() => {
        /* 忽略取消 */
      });
    }, 240);
  }, []);

  const handleConfirmAutoSweep = useCallback(
    (msgId: string, card: AutoSweepActionCardData, mode: 'sweep' | 'alias') => {
      if (mode === 'sweep') {
        addAutoSweepRule({
          fromAccountId: card.fromAccountId,
          toAccountId: card.toAccountId,
          summary: card.sweepSummary,
        });
      } else {
        addParseRuleDirect({
          kind: 'account_alias',
          origin: 'ai_new',
          pattern: card.aliasPattern,
          replacement: card.toAccountName,
          summary: card.aliasSummary,
          enabled: true,
        });
      }
      updateAssistantMsg(msgId, (m) => {
        if (m.card?.kind !== 'auto_sweep_action') return m;
        return {
          ...m,
          card: { ...m.card, appliedMode: mode },
          text:
            mode === 'sweep'
              ? `已启用联动互转规则：后续每笔收入记进「${card.fromAccountName}」时，会自动补记同金额互转到「${card.toAccountName}」（可在「规则 → 解析规则」随时开关或删除）。`
              : `已启用账户映射规则：后续账单识别到「${card.aliasPattern}」时会自动归入「${card.toAccountName}」（可在「规则 → 解析规则」随时管理）。`,
        };
      });
    },
    [addAutoSweepRule, addParseRuleDirect, updateAssistantMsg]
  );

  const handleConfirmRuleAction = useCallback(
    (msgId: string, card: RuleActionCardData) => {
      if (card.keywordRule) {
        addRule({
          keyword: card.keywordRule.keyword,
          targetId: card.keywordRule.targetId,
          kind: card.keywordRule.kind,
          priority: 85,
          enabled: true,
          provenance: 'user',
        });
      } else if (card.parseRule) {
        addParseRuleDirect({
          kind: card.parseRule.kind,
          origin: 'ai_new',
          trigger: card.parseRule.trigger,
          pattern: card.parseRule.pattern,
          replacement: card.parseRule.replacement,
          summary: card.parseRule.summary,
          enabled: true,
        });
      }
      updateAssistantMsg(msgId, (m) => {
        if (m.card?.kind !== 'rule_action') return m;
        return {
          ...m,
          card: { ...m.card, applied: true },
          text: `已生效：${card.summary}（可在「规则」页随时查看、开关或删除）。`,
        };
      });
    },
    [addRule, addParseRuleDirect, updateAssistantMsg]
  );

  const sendMessage = useCallback(
    async (inputText: string) => {
      const text = inputText.trim();
      if (!text || busyRef.current || sendingRef.current) return;
      sendingRef.current = true;
      const myReqToken = ++reqTokenRef.current;

      Keyboard.dismiss();

      const userMsg: ChatMessage = {
        id: uid(),
        role: 'user',
        text,
        createdAt: Date.now(),
      };

      const snap = stateRef.current;
      const recentHistory = messagesRef.current
        .filter((m) => !m.streaming && Boolean(m.text.trim()))
        .slice(-4)
        .map((m) => ({ role: m.role, text: m.text }));
      const plan = planAssistantTurn(text, snap, Date.now(), false, recentHistory);
      const assistantId = uid();

      let shouldRunLlm = false;
      if (!plan.skipLlmText) {
        const st = await getLocalLlmStatus().catch(() => ({
          engineAvailable: false,
          modelBundled: false,
          modelName: '',
        }));
        if (reqTokenRef.current !== myReqToken) return;
        const canUseLlm = st.engineAvailable && st.modelBundled;
        applyLlmInfo(canUseLlm, st.modelName);
        shouldRunLlm = canUseLlm;
      }

      const initialCard: AssistantCardData | undefined =
        plan.card?.kind === 'compare_entry'
          ? {
              ...plan.card,
              aiPending: shouldRunLlm,
              aiError: shouldRunLlm ? undefined : '未下载离线模型，当前仅展示本地规则引擎结果',
            }
          : plan.card;

      const assistantMsg: ChatMessage = {
        id: assistantId,
        role: 'assistant',
        text: shouldRunLlm
          ? plan.intent === 'compare_entry'
            ? '正在由本地离线 AI 独立复核这笔账单，并与规则引擎做双轨对比...'
            : ''
          : plan.fallbackReply,
        card: initialCard,
        streaming: shouldRunLlm,
        usedOfflineLlm: shouldRunLlm,
        createdAt: Date.now() + 1,
      };

      freshMsgIdsRef.current.add(userMsg.id);
      freshMsgIdsRef.current.add(assistantId);
      scheduleExpireFreshId(userMsg.id, 950);
      if (!shouldRunLlm) {
        scheduleExpireFreshId(assistantId, 950);
      }
      persistModeRef.current = 'bump';
      nearBottomRef.current = true;
      userScrollingRef.current = false;
      setMessages((prev) => [...prev, userMsg, assistantMsg]);
      scrollToBottom(true, true);

      if (!shouldRunLlm) {
        sendingRef.current = false;
        return;
      }

      const signal = { cancelled: false };
      signalRef.current = signal;
      setBusy(true);

      let activePlan = plan;
      try {

        // 0) 双层语义路由：正则未命中且模型就绪时，先用极短结构化 JSON 识别口语工具意图，再交由 100% 确定性引擎执行
        if (activePlan.intent === 'general_chat' && activePlan.routerPrompt) {
          const routeRes = await completeStructuredJson<{
            tool: string;
            normalizedQuery: string;
          }>({
            system: activePlan.routerPrompt.system,
            user: activePlan.routerPrompt.user,
            schema: activePlan.routerPrompt.schema,
            thinking: false,
            maxTokens: 110,
            temperature: 0.1,
            signal,
          });
          if (signal.cancelled) return;
          if (routeRes.ok) {
            const routedPlan = executeRoutedToolCall(
              routeRes.data,
              text,
              snap,
              Date.now()
            );
            if (routedPlan) {
              activePlan = routedPlan;
              const routedCard: AssistantCardData | undefined =
                routedPlan.card?.kind === 'compare_entry'
                  ? { ...routedPlan.card, aiPending: true }
                  : routedPlan.card;
              if (routedPlan.skipLlmText) {
                updateAssistantMsg(
                  assistantId,
                  (m) => ({
                    ...m,
                    streaming: false,
                    card: routedCard,
                    text: routedPlan.fallbackReply,
                  }),
                  'bump'
                );
                scrollToBottom(true);
                return;
              }
              updateAssistantMsg(assistantId, (m) => ({
                ...m,
                card: routedCard,
                text:
                  routedPlan.intent === 'compare_entry'
                    ? '正在由本地离线 AI 独立复核这笔账单，并与规则引擎做双轨对比...'
                    : m.text,
              }));
              scrollToBottom(true);
            }
          }
        }

        // 1) 双轨对比记账：调用离线结构化 JSON 输出，与本地规则引擎逐项比对
        if (
          activePlan.intent === 'compare_entry' &&
          activePlan.card?.kind === 'compare_entry' &&
          activePlan.comparePrompt
        ) {
          const ruleEntry = activePlan.card.ruleEntry;
          const aiRes = await completeStructuredJson<{
            direction: string;
            amount: number;
            merchant: string;
            categoryName: string;
            accountName: string;
            reason: string;
          }>({
            system: activePlan.comparePrompt.system,
            user: activePlan.comparePrompt.user,
            schema: activePlan.comparePrompt.schema,
            thinking: false,
            maxTokens: 260,
            temperature: 0.15,
            signal,
          });
          if (signal.cancelled) return;

          if (aiRes.ok) {
            const { aiEntry, diffs, agreed } = resolveAiCompareEntry(
              aiRes.data,
              ruleEntry,
              snap.categories,
              snap.accounts
            );
            const bp = activePlan.card.balancePreview;
            const bpNote = bp
              ? ` ${bp.accountName}当前${bp.accountKind === 'liability' ? '待还' : '余额'} ${moneySymbol(bp.currentBalance)}，入账后预计 ${moneySymbol(bp.afterBalance)}。`
              : '';
            updateAssistantMsg(assistantId, (m) => ({
              ...m,
              streaming: false,
              text: agreed
                ? `双轨校验完全一致：${ruleEntry.merchant} ${moneySymbol(ruleEntry.amount)}（${ruleEntry.categoryName} · ${ruleEntry.accountName}），可直接一键入账。${bpNote}`
                : `发现 ${diffs.length} 处理解差异，已在卡片中高亮标出；你可以自由选择按「AI 结果」或「原规则」入账。${bpNote}`,
              card:
                m.card?.kind === 'compare_entry'
                  ? {
                      ...m.card,
                      aiEntry,
                      aiPending: false,
                      diffs,
                      agreed,
                    }
                  : m.card,
            }));
          } else {
            updateAssistantMsg(assistantId, (m) => ({
              ...m,
              streaming: false,
              text: activePlan.fallbackReply,
              card:
                m.card?.kind === 'compare_entry'
                  ? {
                      ...m.card,
                      aiPending: false,
                      aiError: aiRes.error || '本次 AI 复核未返回有效结构',
                    }
                  : m.card,
            }));
          }
          scrollToBottom(true);
          return;
        }

        // 2) 查账点评 / 消费复盘 / 体检建议 / 跨月对比 / 自由问答：流式生成回复
        const historyMsgs: LlmChatMessage[] = messagesRef.current
          .filter(
            (m) =>
              m.id !== userMsg.id &&
              m.id !== assistantId &&
              !m.streaming &&
              m.text.trim().length > 0
          )
          .slice(-4)
          .map((m) => ({
            role: m.role,
            content: m.text.slice(0, 260),
          }));

        const chatRes = await completeChatStream({
          messages: [
            { role: 'system', content: activePlan.llmSystemPrompt },
            ...historyMsgs,
            { role: 'user', content: activePlan.llmUserPrompt },
          ],
          maxTokens: 360,
          temperature: 0.4,
          thinking: false,
          signal,
          onThinking: (thinkingText, elapsedMs) => {
            if (signal.cancelled) return;
            updateAssistantMsg(
              assistantId,
              (m) => ({
                ...m,
                thinkingText: thinkingText.slice(0, 2400),
                thinkingMs: elapsedMs,
              }),
              'bump'
            );
          },
          onToken: (visible) => {
            if (signal.cancelled) return;
            updateAssistantMsg(assistantId, (m) => ({ ...m, text: visible }), 'bump');
            scrollToBottom(false);
          },
        });

        if (signal.cancelled) return;
        updateAssistantMsg(
          assistantId,
          (m) => ({
            ...m,
            streaming: false,
            text: chatRes.ok ? chatRes.text : activePlan.fallbackReply,
            thinkingText: chatRes.ok ? chatRes.thinkingText?.slice(0, 2400) : undefined,
            thinkingMs: chatRes.ok ? chatRes.thinkingMs : undefined,
          }),
          'bump'
        );
        scrollToBottom(true);
      } catch {
        if (!signal.cancelled) {
          updateAssistantMsg(
            assistantId,
            (m) => ({
              ...m,
              streaming: false,
              text: activePlan.fallbackReply,
            }),
            'bump'
          );
        }
      } finally {
        if (signalRef.current === signal) {
          signalRef.current = null;
        }
        scheduleExpireFreshId(assistantId, 950);
        sendingRef.current = false;
        setBusy(false);
      }
    },
    [applyLlmInfo, scheduleExpireFreshId, scrollToBottom, updateAssistantMsg]
  );

  const handleQuickPrompt = useCallback(
    (item: (typeof QUICK_PROMPTS)[number]) => {
      if (item.prefill) {
        composerRef.current?.setDraftAndFocus(item.prompt);
        return;
      }
      void sendMessage(item.prompt);
    },
    [sendMessage]
  );

  const openRecurringSheet = useCallback(() => setShowRecurringSheet(true), []);
  const closeRecurringSheet = useCallback(() => setShowRecurringSheet(false), []);
  const openBatchClassify = useCallback(() => setShowBatchClassify(true), []);
  const closeBatchClassify = useCallback(() => setShowBatchClassify(false), []);
  const handleBatchCompleted = useCallback((count: number, learnedCount: number) => {
    Alert.alert(
      '批量归类完成',
      learnedCount > 0
        ? `已完成 ${count} 笔账单归类，并沉淀了 ${learnedCount} 条已学习规则。`
        : `已完成 ${count} 笔账单归类。`
    );
  }, []);

  const handleLlmStatusPress = useCallback(() => {
    if (!llmInfo.ready) {
      Alert.alert(
        '离线大模型未就绪',
        '目前使用本地精确引擎直接为你算账与对比规则（零延迟、零误差）。前往「我的 → 离线大模型」下载千问 / DeepSeek / 混元后，还可解锁自然语言复盘与 AI 语义双轨校验。',
        [
          { text: '知道了', style: 'cancel' },
          { text: '去我的页面', onPress: () => router.push('/(tabs)/mine') },
        ]
      );
    }
  }, [llmInfo.ready, router]);

  const renderMessageItem = useCallback(
    ({ item: msg }: { item: ChatMessage }) => {
      const isFresh = freshMsgIdsRef.current.has(msg.id);
      const isAudit = msg.card?.kind === 'audit';
      const isRecurringList =
        msg.card?.kind === 'recurring_action' && msg.card.mode === 'list';
      return (
        <ChatMessageItem
          msg={msg}
          isFresh={isFresh}
          liveUncatIds={isAudit ? liveUncatIdSet : EMPTY_ID_SET}
          addedRuleKeys={isAudit ? addedRuleKeys : EMPTY_RULE_KEYS}
          liveRecurringBills={isRecurringList ? liveRecurringBills : undefined}
          onAddAuditRule={handleAddAuditRule}
          onOpenBatchClassify={openBatchClassify}
          onCleanDuplicate={handleCleanDuplicateGroup}
          onSaveCompare={handleSaveCompareEntry}
          onLearnRule={handleLearnRuleFromCompare}
          onLearnAccount={handleLearnAccountFromCompare}
          onEvolveParse={handleEvolveParseFromCompare}
          onConfirmRecurring={handleConfirmRecurring}
          onOpenRecurringManager={openRecurringSheet}
          onConfirmRecurringManage={handleConfirmRecurringManage}
          onConfirmBudget={handleConfirmBudget}
          onConfirmTxnModify={handleConfirmTxnModify}
          onConfirmReimburse={handleConfirmReimburse}
          onConvertRecurring={handleConvertSuspectedRecurring}
          onConfirmAutoSweep={handleConfirmAutoSweep}
          onConfirmRuleAction={handleConfirmRuleAction}
          onCopyText={handleCopyMessageText}
          onOpenMenu={handleOpenMessageMenu}
        />
      );
    },
    [
      liveUncatIdSet,
      addedRuleKeys,
      liveRecurringBills,
      handleAddAuditRule,
      openBatchClassify,
      handleCleanDuplicateGroup,
      handleSaveCompareEntry,
      handleLearnRuleFromCompare,
      handleLearnAccountFromCompare,
      handleEvolveParseFromCompare,
      handleConfirmRecurring,
      openRecurringSheet,
      handleConfirmRecurringManage,
      handleConfirmBudget,
      handleConfirmTxnModify,
      handleConfirmReimburse,
      handleConvertSuspectedRecurring,
      handleConfirmAutoSweep,
      handleConfirmRuleAction,
      handleCopyMessageText,
      handleOpenMessageMenu,
    ]
  );

  const nativeGlass = usingNativeGlass();
  const visibleHistorySessions = useMemo(
    () => (expandAllHistory ? sessions : sessions.slice(0, 5)),
    [expandAllHistory, sessions]
  );

  return (
    <View style={[styles.root, { backgroundColor: t.bg }]}>
      {/* 顶部栏 */}
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <LinearGradient
          colors={[t.accent, '#8A96FF']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.headerAvatar}
        >
          <Ionicons name="sparkles" size={17} color="#fff" />
        </LinearGradient>

        <View style={styles.flex1Min0}>
          <Text style={[styles.headerTitle, { color: t.text }]}>咘咔 AI</Text>
          <Pressable
            onPress={handleLlmStatusPress}
            hitSlop={6}
            style={styles.headerStatusRow}
          >
            {llmInfo.ready ? (
              <TodayPulseDot color={incomeColor} />
            ) : (
              <View style={[styles.offlineDot, { backgroundColor: t.text3 }]} />
            )}
            <Text numberOfLines={1} style={[styles.headerStatusText, { color: t.text3 }]}>
              {llmInfo.ready
                ? `离线就绪 · ${llmInfo.modelName}`
                : '轻量精确算账模式 · 可在「我的」下载离线 AI'}
            </Text>
          </Pressable>
        </View>

        <SpringPressable onPress={startNewChat} hitSlop={8} scaleTo={0.92}>
          <GlassSurface
            radius={19}
            interactive
            variant="regular"
            tint={nativeGlass ? undefined : t.surface}
            style={[
              styles.newChatBtn,
              {
                borderWidth: nativeGlass ? 0 : 0.5,
                borderColor: t.cardBorder,
              },
            ]}
          >
            <MaterialCommunityIcons name="chat-plus-outline" size={19} color={t.text} />
          </GlassSurface>
        </SpringPressable>
      </View>

      {/* 空态欢迎页 / 虚拟化对话流 */}
      {messages.length === 0 ? (
        <ScrollView
          style={styles.flex1}
          contentContainerStyle={styles.listContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          showsVerticalScrollIndicator={false}
        >
          <FadeSlideIn enabled distance={8} durationMs={240} style={styles.welcomeWrap}>
            <GlassCard radius={22} padding={16}>
              <View style={styles.welcomeHeader}>
                <View style={[styles.welcomeIconBox, { backgroundColor: t.accent + '18' }]}>
                  <Ionicons name="chatbubble-ellipses-outline" size={17} color={t.accent} />
                </View>
                <Text style={[styles.welcomeTitle, { color: t.text }]}>
                  你的本地离线账本助手
                </Text>
              </View>

              <View style={styles.quickGrid}>
                {QUICK_PROMPTS.map((item, idx) => (
                  <FadeSlideIn
                    key={item.label}
                    enabled
                    delayMs={idx * 30}
                    distance={6}
                    durationMs={220}
                    style={styles.quickGridCell}
                  >
                    <SpringPressable onPress={() => handleQuickPrompt(item)} scaleTo={0.96}>
                      <View
                        style={[
                          styles.quickCard,
                          { backgroundColor: t.fill, borderColor: t.cardBorder },
                        ]}
                      >
                        <View style={styles.quickCardTop}>
                          <View
                            style={[styles.quickCardIcon, { backgroundColor: item.color + '1E' }]}
                          >
                            <Ionicons name={item.icon as any} size={13} color={item.color} />
                          </View>
                          <Text
                            numberOfLines={1}
                            style={[styles.quickCardLabel, { color: t.text }]}
                          >
                            {item.label}
                          </Text>
                        </View>
                        <Text
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.82}
                          style={[styles.quickCardDesc, { color: t.text3 }]}
                        >
                          {item.desc}
                        </Text>
                      </View>
                    </SpringPressable>
                  </FadeSlideIn>
                ))}
              </View>
            </GlassCard>

            {/* 历史对话列表：直接展示在助手卡片下方 */}
            {sessions.length > 0 ? (
              <GlassCard radius={22} padding={14}>
                <View style={styles.historyHeader}>
                  <Ionicons name="time-outline" size={14.5} color={t.text3} />
                  <Text style={[styles.historyTitle, { color: t.text2 }]}>
                    历史对话（{sessions.length}）
                  </Text>
                  <SpringPressable onPress={clearAllSessions} hitSlop={8} scaleTo={0.94}>
                    <Text style={[styles.historyClearText, { color: t.text3 }]}>清空</Text>
                  </SpringPressable>
                </View>

                {visibleHistorySessions.map((s, idx) => (
                  <View key={s.id}>
                    {idx > 0 ? <Hairline /> : null}
                    <View style={styles.historyRow}>
                      <SpringPressable
                        onPress={() => switchSession(s)}
                        scaleTo={0.985}
                        style={styles.flex1Min0}
                      >
                        <View>
                          <Text
                            numberOfLines={1}
                            style={[styles.historyRowTitle, { color: t.text }]}
                          >
                            {s.title}
                          </Text>
                          <Text style={[styles.historyRowMeta, { color: t.text3 }]}>
                            {formatSessionTime(s.updatedAt)} · {s.messages.length} 条消息
                          </Text>
                        </View>
                      </SpringPressable>
                      <SpringPressable
                        onPress={() => deleteSession(s.id)}
                        hitSlop={10}
                        scaleTo={0.9}
                        style={styles.historyDeleteBtn}
                      >
                        <Ionicons name="trash-outline" size={15.5} color={t.text3} />
                      </SpringPressable>
                    </View>
                  </View>
                ))}

                {sessions.length > 5 ? (
                  <SpringPressable
                    onPress={() => setExpandAllHistory((v) => !v)}
                    hitSlop={8}
                    scaleTo={0.96}
                    style={styles.historyExpandBtn}
                  >
                    <View style={styles.historyExpandRow}>
                      <Text style={[styles.historyExpandText, { color: t.accent }]}>
                        {expandAllHistory ? '收起历史对话' : `展开全部 ${sessions.length} 条对话`}
                      </Text>
                      <AnimatedRotateChevron open={expandAllHistory} size={13} color={t.accent} />
                    </View>
                  </SpringPressable>
                ) : null}
              </GlassCard>
            ) : null}
          </FadeSlideIn>
        </ScrollView>
      ) : (
        <FlatList
          ref={listRef}
          data={messages}
          keyExtractor={keyExtractorMsg}
          renderItem={renderMessageItem}
          style={styles.flex1}
          contentContainerStyle={styles.listContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          showsVerticalScrollIndicator={false}
          onScroll={handleListScroll}
          onScrollBeginDrag={handleScrollBeginDrag}
          onScrollEndDrag={handleScrollEndDrag}
          onMomentumScrollBegin={handleScrollBeginDrag}
          onMomentumScrollEnd={handleMomentumScrollEnd}
          scrollEventThrottle={32}
          initialNumToRender={10}
          maxToRenderPerBatch={8}
          updateCellsBatchingPeriod={40}
          windowSize={7}
          removeClippedSubviews={Platform.OS === 'android'}
        />
      )}

      {/* 底部输入条（独立隔离子组件，输入打字/键盘升降零消息流重渲染） */}
      <AIComposer
        ref={composerRef}
        hasMessages={messages.length > 0}
        busy={busy}
        modalOpen={
          showRecurringSheet ||
          showBatchClassify ||
          Boolean(messageMenu) ||
          Boolean(selectTextContent)
        }
        insetsBottom={insets.bottom}
        onSend={sendMessage}
        onCancel={cancelRunning}
        onQuickPrompt={handleQuickPrompt}
      />

      <RecurringSheet visible={showRecurringSheet} onClose={closeRecurringSheet} />
      <BatchClassifySheet
        visible={showBatchClassify}
        onClose={closeBatchClassify}
        onCompleted={handleBatchCompleted}
      />
      <MessageContextMenu
        menu={messageMenu}
        insetsTop={insets.top}
        insetsBottom={insets.bottom}
        onClose={handleCloseMessageMenu}
        onEdit={handleMenuEdit}
        onCopy={handleMenuCopy}
        onSelectText={handleMenuSelectText}
        onShare={handleMenuShare}
      />
      <SelectTextModal
        text={selectTextContent}
        onClose={() => setSelectTextContent(null)}
        onCopyAll={(txt) => {
          setSelectTextContent(null);
          void handleCopyMessageText(txt);
        }}
      />

      {copyToast ? (
        <View
          style={[styles.copyToastWrap, { bottom: Math.max(insets.bottom + 126, 136) }]}
          pointerEvents="none"
        >
          <View style={styles.copyToastPill}>
            <Ionicons name="checkmark-circle" size={14} color="#4ADE80" />
            <Text style={styles.copyToastText}>{copyToast}</Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

// ============================================================
// 独立输入栏组件（彻底隔离打字/聚焦/键盘升降重渲染）
// ============================================================

type QuickPromptItem = (typeof QUICK_PROMPTS)[number];

type AIComposerHandle = {
  setDraftAndFocus: (text: string) => void;
  clearDraft: () => void;
};

const AIComposer = React.memo(
  forwardRef<
    AIComposerHandle,
    {
      hasMessages: boolean;
      busy: boolean;
      modalOpen: boolean;
      insetsBottom: number;
      onSend: (text: string) => void;
      onCancel: () => void;
      onQuickPrompt: (item: QuickPromptItem) => void;
    }
  >(function AIComposer(
    { hasMessages, busy, modalOpen, insetsBottom, onSend, onCancel, onQuickPrompt },
    ref
  ) {
    const t = useTheme();
    const [draft, setDraft] = useState('');
    const [inputFocused, setInputFocused] = useState(false);
    const [kbHeight, setKbHeight] = useState(0);
    const [voiceState, setVoiceState] = useState<'idle' | 'listening' | 'processing'>('idle');
    const voiceStateRef = useRef<'idle' | 'listening' | 'processing'>('idle');
    voiceStateRef.current = voiceState;
    const voiceGenRef = useRef(0);
    const voiceBaseDraftRef = useRef('');
    const voiceDeadlineRef = useRef(0);
    const voiceHadSpeechRef = useRef(false);
    const voicePulse = useRef(new Animated.Value(0)).current;
    const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
    const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const screenFocusedRef = useRef(true);
    const modalOpenRef = useRef(modalOpen);
    modalOpenRef.current = modalOpen;
    const draftRef = useRef(draft);
    draftRef.current = draft;
    const speechReady = useMemo(() => isSpeechSupported(), []);

    const stopVoiceQuietly = useCallback(() => {
      if (voiceStateRef.current !== 'idle') {
        voiceGenRef.current += 1;
        cancelVoiceRecognition();
        setVoiceState('idle');
        voicePulse.setValue(0);
      }
    }, [voicePulse]);

    useFocusEffect(
      useCallback(() => {
        screenFocusedRef.current = true;
        return () => {
          screenFocusedRef.current = false;
          stopVoiceQuietly();
          setKbHeight((prev) => (prev === 0 ? prev : 0));
        };
      }, [stopVoiceQuietly])
    );

    // 录音静默倒计时：无人说话 5 秒或说完停顿 3.2 秒自动收起
    useEffect(() => {
      if (voiceState !== 'listening') return;
      const timer = setInterval(() => {
        if (voiceStateRef.current !== 'listening') return;
        if (voiceDeadlineRef.current > 0 && Date.now() >= voiceDeadlineRef.current) {
          if (voiceHadSpeechRef.current) {
            setVoiceState('processing');
            void stopVoiceRecognition();
          } else {
            stopVoiceQuietly();
          }
        }
      }, 350);
      return () => clearInterval(timer);
    }, [voiceState, stopVoiceQuietly]);

    useEffect(() => {
      if (voiceState !== 'listening') {
        voicePulse.setValue(0);
        return;
      }
      const loop = Animated.loop(
        Animated.sequence([
          Animated.timing(voicePulse, { toValue: 1, duration: 650, useNativeDriver: true }),
          Animated.timing(voicePulse, { toValue: 0, duration: 650, useNativeDriver: true }),
        ])
      );
      loop.start();
      return () => loop.stop();
    }, [voiceState, voicePulse]);

    useEffect(() => () => stopVoiceQuietly(), [stopVoiceQuietly]);

    const toggleVoiceInput = useCallback(async () => {
      const cur = voiceStateRef.current;
      if (cur === 'listening') {
        if (!voiceHadSpeechRef.current) {
          stopVoiceQuietly();
          return;
        }
        setVoiceState('processing');
        await stopVoiceRecognition();
        return;
      }
      if (cur === 'processing') {
        stopVoiceQuietly();
        return;
      }
      Keyboard.dismiss();
      const gen = ++voiceGenRef.current;
      const base = draftRef.current.trim();
      voiceBaseDraftRef.current = base;
      voiceHadSpeechRef.current = false;
      voiceDeadlineRef.current = Date.now() + 5000;
      setVoiceState('listening');

      const mergeSpoken = (spoken: string) => {
        const clean = spoken.trim();
        if (!clean) return;
        const prefix = voiceBaseDraftRef.current;
        setDraft(prefix ? `${prefix} ${clean}` : clean);
      };

      const res = await startVoiceRecognition({
        locale: 'zh-CN',
        onPartial: (txt) => {
          if (voiceGenRef.current !== gen) return;
          if (txt.trim()) {
            voiceHadSpeechRef.current = true;
            voiceDeadlineRef.current = Date.now() + 3200;
            mergeSpoken(txt);
          }
        },
        onFinal: (txt) => {
          if (voiceGenRef.current !== gen) return;
          if (txt.trim()) mergeSpoken(txt);
          setVoiceState('idle');
        },
        onError: (code, msg) => {
          if (voiceGenRef.current !== gen) return;
          setVoiceState('idle');
          if (code === 'PERMISSION_DENIED') {
            Alert.alert('需要麦克风与语音识别权限', msg, [
              { text: '取消', style: 'cancel' },
              { text: '去设置', onPress: () => Linking.openSettings() },
            ]);
          } else if (code !== 'NO_SPEECH') {
            Alert.alert('语音输入提示', msg);
          }
        },
        onEnd: () => {
          if (voiceGenRef.current !== gen) return;
          setVoiceState('idle');
        },
      });

      if (!res.ok) {
        if (voiceGenRef.current !== gen) return;
        setVoiceState('idle');
        if (res.code === 'PERMISSION_DENIED') {
          Alert.alert('需要麦克风与语音识别权限', res.message, [
            { text: '取消', style: 'cancel' },
            { text: '去设置', onPress: () => Linking.openSettings() },
          ]);
        } else {
          Alert.alert('语音输入提示', res.message);
        }
        return;
      }
      if (voiceGenRef.current === gen && !voiceHadSpeechRef.current) {
        voiceDeadlineRef.current = Date.now() + 5000;
      }
    }, [stopVoiceQuietly]);

    useImperativeHandle(
      ref,
      () => ({
        setDraftAndFocus(text: string) {
          stopVoiceQuietly();
          setDraft(text);
          if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
          focusTimerRef.current = setTimeout(() => {
            focusTimerRef.current = null;
            inputRef.current?.focus();
          }, 40);
        },
        clearDraft() {
          stopVoiceQuietly();
          setDraft('');
        },
      }),
      [stopVoiceQuietly]
    );

    useEffect(() => {
      const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
      const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
      const s1 = Keyboard.addListener(showEvt, (e) => {
        // 仅当前 AI Tab 处于前台且无上层 Modal 遮挡时才响应键盘高度，避免跨 Tab / 弹窗串扰
        if (!screenFocusedRef.current || modalOpenRef.current) return;
        const nextH = e.endCoordinates.height;
        setKbHeight((prev) => (Math.abs(prev - nextH) < 1 ? prev : nextH));
      });
      const s2 = Keyboard.addListener(hideEvt, () => {
        setKbHeight((prev) => (prev === 0 ? prev : 0));
      });
      return () => {
        s1.remove();
        s2.remove();
        if (focusTimerRef.current) {
          clearTimeout(focusTimerRef.current);
          focusTimerRef.current = null;
        }
      };
    }, []);

    const handleSendPress = useCallback(() => {
      stopVoiceQuietly();
      const trimmed = draftRef.current.trim();
      if (!trimmed || busy) return;
      setDraft('');
      onSend(trimmed);
    }, [busy, onSend, stopVoiceQuietly]);

    const handleFocus = useCallback(() => {
      stopVoiceQuietly();
      setInputFocused(true);
    }, [stopVoiceQuietly]);
    const handleBlur = useCallback(() => setInputFocused(false), []);

    // iOS 26 原生 NativeTabs 下 insets.bottom 已包含完整底栏高度（iPhone SE ~52px，刘海/灵动岛机型 ~88px），避免重复 +76 造成超大空白
    const composerBottomPad =
      kbHeight > 0 ? kbHeight + 8 : insetsBottom >= 48 ? insetsBottom + 6 : insetsBottom + 76;
    const canSend = draft.trim().length > 0;

    return (
      <View
        style={[
          styles.composerWrap,
          {
            paddingBottom: composerBottomPad,
            backgroundColor: t.bg,
            borderTopColor: t.hair,
          },
        ]}
      >
        {hasMessages && kbHeight === 0 && !busy ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.quickBarContent}
          >
            {QUICK_PROMPTS.map((item) => (
              <SpringPressable
                key={item.label}
                onPress={() => onQuickPrompt(item)}
                scaleTo={0.95}
              >
                <View style={[styles.quickPill, { backgroundColor: t.fill }]}>
                  <Ionicons name={item.icon as any} size={12} color={item.color} />
                  <Text style={[styles.quickPillText, { color: t.text2 }]}>{item.label}</Text>
                </View>
              </SpringPressable>
            ))}
          </ScrollView>
        ) : null}

        <View
          style={[
            styles.composerBox,
            {
              backgroundColor: t.surface,
              borderWidth: inputFocused || voiceState !== 'idle' ? 1 : StyleSheet.hairlineWidth,
              borderColor:
                voiceState === 'listening'
                  ? t.accent
                  : inputFocused
                    ? t.accent + '70'
                    : t.cardBorder,
            },
          ]}
        >
          <TextInput
            ref={inputRef}
            value={draft}
            onChangeText={setDraft}
            onFocus={handleFocus}
            onBlur={handleBlur}
            placeholder={
              voiceState === 'listening'
                ? '正在聆听，请直接说话...'
                : voiceState === 'processing'
                  ? '正在识别语音...'
                  : '问我查账、复盘，或直接记一笔'
            }
            placeholderTextColor={voiceState !== 'idle' ? t.accent : t.text3}
            multiline
            maxLength={1500}
            returnKeyType="send"
            blurOnSubmit
            onSubmitEditing={handleSendPress}
            style={[styles.composerInput, { color: t.text }]}
          />

          <View style={styles.composerActionsRow}>
            {!busy && speechReady ? (
              <SpringPressable onPress={toggleVoiceInput} hitSlop={6} scaleTo={0.9}>
                <Animated.View
                  style={[
                    styles.composerVoiceBtn,
                    {
                      backgroundColor:
                        voiceState === 'listening'
                          ? t.accent
                          : voiceState === 'processing'
                            ? t.accent + '22'
                            : t.fill,
                      transform: [
                        {
                          scale:
                            voiceState === 'listening'
                              ? voicePulse.interpolate({
                                  inputRange: [0, 1],
                                  outputRange: [1, 1.08],
                                })
                              : 1,
                        },
                      ],
                    },
                  ]}
                >
                  <Ionicons
                    name={voiceState === 'listening' ? 'stop' : 'mic-outline'}
                    size={voiceState === 'listening' ? 14 : 18}
                    color={
                      voiceState === 'listening'
                        ? '#fff'
                        : voiceState === 'processing'
                          ? t.accent
                          : t.text2
                    }
                  />
                </Animated.View>
              </SpringPressable>
            ) : null}

            {busy ? (
              <SpringPressable onPress={onCancel} hitSlop={6} scaleTo={0.9}>
                <View style={[styles.composerActionBtn, { backgroundColor: expenseColor }]}>
                  <Ionicons name="stop" size={14} color="#fff" />
                </View>
              </SpringPressable>
            ) : (
              <SpringPressable
                onPress={handleSendPress}
                disabled={!canSend}
                hitSlop={6}
                scaleTo={0.9}
              >
                <View
                  style={[
                    styles.composerActionBtn,
                    { backgroundColor: canSend ? t.accent : t.fill },
                  ]}
                >
                  <Ionicons name="arrow-up" size={18} color={canSend ? '#fff' : t.text3} />
                </View>
              </SpringPressable>
            )}
          </View>
        </View>
      </View>
    );
  })
);

// ============================================================
// 单条对话消息项（React.memo 精确隔离，流式生成时零历史消息重渲染）
// ============================================================

const ChatMessageItem = React.memo(function ChatMessageItem({
  msg,
  isFresh,
  liveUncatIds,
  addedRuleKeys,
  liveRecurringBills,
  onAddAuditRule,
  onOpenBatchClassify,
  onCleanDuplicate,
  onSaveCompare,
  onLearnRule,
  onLearnAccount,
  onEvolveParse,
  onConfirmRecurring,
  onOpenRecurringManager,
  onConfirmRecurringManage,
  onConfirmBudget,
  onConfirmTxnModify,
  onConfirmReimburse,
  onConvertRecurring,
  onConfirmAutoSweep,
  onConfirmRuleAction,
  onCopyText,
  onOpenMenu,
}: {
  msg: ChatMessage;
  isFresh: boolean;
  liveUncatIds: Set<string>;
  addedRuleKeys: Record<string, boolean>;
  liveRecurringBills?: RecurringActionCardData['existingBills'];
  onAddAuditRule: (merchant: string, categoryId: string) => void;
  onOpenBatchClassify: () => void;
  onCleanDuplicate: (
    msgId: string,
    groupKey: string,
    txnIds: string[],
    merchant: string
  ) => void;
  onSaveCompare: (
    msgId: string,
    choice: 'rule' | 'ai',
    entry: CompareTrackEntry,
    rawInput: string,
    ruleParseRuleIds?: string[]
  ) => void;
  onLearnRule: (msgId: string, keyword: string, categoryId: string) => void;
  onLearnAccount: (msgId: string, keyword: string, accountId: string) => void;
  onEvolveParse: (msgId: string, rawInput: string, aiEntry: CompareTrackEntry) => void;
  onConfirmRecurring: (msgId: string, draftBill: RecurringBillDraft) => void;
  onOpenRecurringManager: () => void;
  onConfirmRecurringManage: (msgId: string, card: RecurringManageCardData) => void;
  onConfirmBudget: (msgId: string, card: BudgetActionCardData) => void;
  onConfirmTxnModify: (msgId: string, card: TxnModifyActionCardData) => void;
  onConfirmReimburse: (msgId: string, items: ReimburseActionCardData['items']) => void;
  onConvertRecurring: (
    msgId: string,
    item: MonthCompareCardData['suspectedRecurring'][number]
  ) => void;
  onConfirmAutoSweep: (
    msgId: string,
    card: AutoSweepActionCardData,
    mode: 'sweep' | 'alias'
  ) => void;
  onConfirmRuleAction: (msgId: string, card: RuleActionCardData) => void;
  onCopyText: (text: string) => void;
  onOpenMenu: (role: 'user' | 'assistant', text: string, anchor: BubbleAnchor) => void;
}) {
  const t = useTheme();
  const card = msg.card;
  const userBubbleRef = useRef<React.ComponentRef<typeof View>>(null);
  const assistantTextRef = useRef<React.ComponentRef<typeof View>>(null);
  const [thinkingExpanded, setThinkingExpanded] = useState(false);

  const handleCleanDup = useCallback(
    (groupKey: string, txnIds: string[], merchant: string) =>
      onCleanDuplicate(msg.id, groupKey, txnIds, merchant),
    [msg.id, onCleanDuplicate]
  );

  const handleSaveCmp = useCallback(
    (choice: 'rule' | 'ai', entry: CompareTrackEntry) => {
      if (card?.kind !== 'compare_entry') return;
      onSaveCompare(msg.id, choice, entry, card.rawInput, card.ruleParseRuleIds);
    },
    [msg.id, card, onSaveCompare]
  );

  const handleLearnRuleCb = useCallback(
    (keyword: string, categoryId: string) => onLearnRule(msg.id, keyword, categoryId),
    [msg.id, onLearnRule]
  );

  const handleLearnAccCb = useCallback(
    (keyword: string, accountId: string) => onLearnAccount(msg.id, keyword, accountId),
    [msg.id, onLearnAccount]
  );

  const handleEvolveCb = useCallback(
    (rawInput: string, aiEntry: CompareTrackEntry) => onEvolveParse(msg.id, rawInput, aiEntry),
    [msg.id, onEvolveParse]
  );

  const handleConfirmRec = useCallback(
    (d: RecurringBillDraft) => onConfirmRecurring(msg.id, d),
    [msg.id, onConfirmRecurring]
  );

  const handleConfirmRecManage = useCallback(() => {
    if (card?.kind === 'recurring_manage_action') {
      onConfirmRecurringManage(msg.id, card);
    }
  }, [msg.id, card, onConfirmRecurringManage]);

  const handleConfirmBudgetCb = useCallback(() => {
    if (card?.kind === 'budget_action') {
      onConfirmBudget(msg.id, card);
    }
  }, [msg.id, card, onConfirmBudget]);

  const handleConfirmTxnMod = useCallback(() => {
    if (card?.kind === 'txn_modify_action') {
      onConfirmTxnModify(msg.id, card);
    }
  }, [msg.id, card, onConfirmTxnModify]);

  const handleConfirmReimb = useCallback(
    (items: ReimburseActionCardData['items']) => onConfirmReimburse(msg.id, items),
    [msg.id, onConfirmReimburse]
  );

  const handleConvertRec = useCallback(
    (item: MonthCompareCardData['suspectedRecurring'][number]) =>
      onConvertRecurring(msg.id, item),
    [msg.id, onConvertRecurring]
  );

  const handleSweepConfirm = useCallback(
    (mode: 'sweep' | 'alias') => {
      if (card?.kind === 'auto_sweep_action') {
        onConfirmAutoSweep(msg.id, card, mode);
      }
    },
    [msg.id, card, onConfirmAutoSweep]
  );

  const handleRuleConfirm = useCallback(() => {
    if (card?.kind === 'rule_action') {
      onConfirmRuleAction(msg.id, card);
    }
  }, [msg.id, card, onConfirmRuleAction]);

  const handleUserLongPress = useCallback(
    (e: { nativeEvent?: { pageY?: number } }) => {
      const clean = (msg.text ?? '').trim();
      if (!clean) return;
      const touchY = e?.nativeEvent?.pageY;
      if (userBubbleRef.current?.measureInWindow) {
        userBubbleRef.current.measureInWindow((x, y, width, height) => {
          onOpenMenu('user', clean, { x, y, width, height, touchY });
        });
      } else {
        const win = Dimensions.get('window');
        onOpenMenu('user', clean, {
          x: win.width - 140,
          y: touchY ?? win.height * 0.4,
          width: 120,
          height: 40,
          touchY,
        });
      }
    },
    [msg.text, onOpenMenu]
  );

  const handleAssistantLongPress = useCallback(
    (e: { nativeEvent?: { pageY?: number } }) => {
      const clean = (msg.text ?? '').trim();
      if (!clean || msg.streaming) return;
      const touchY = e?.nativeEvent?.pageY;
      if (assistantTextRef.current?.measureInWindow) {
        assistantTextRef.current.measureInWindow((x, y, width, height) => {
          onOpenMenu('assistant', clean, { x, y, width, height, touchY });
        });
      } else {
        const win = Dimensions.get('window');
        onOpenMenu('assistant', clean, {
          x: 20,
          y: touchY ?? win.height * 0.4,
          width: 240,
          height: 80,
          touchY,
        });
      }
    },
    [msg.text, msg.streaming, onOpenMenu]
  );

  const handleQuickCopy = useCallback(
    () => onCopyText(msg.text),
    [msg.text, onCopyText]
  );

  if (msg.role === 'user') {
    return (
      <FadeSlideIn
        enabled={isFresh}
        distance={8}
        durationMs={210}
        style={styles.userMsgWrap}
      >
        <Pressable onLongPress={handleUserLongPress} delayLongPress={280}>
          <View
            ref={userBubbleRef}
            collapsable={false}
            style={[styles.userBubble, { backgroundColor: t.accent }]}
          >
            <Text style={styles.userBubbleText}>
              {msg.text}
            </Text>
          </View>
        </Pressable>
      </FadeSlideIn>
    );
  }

  return (
    <FadeSlideIn
      enabled={isFresh}
      delayMs={45}
      distance={8}
      durationMs={230}
      style={styles.assistantMsgWrap}
    >
      <GlassCard radius={18} padding={12}>
        {card?.kind === 'stats' ? <StatsCardView card={card} animated={isFresh} /> : null}
        {card?.kind === 'audit' ? (
          <AuditCardView
            card={card}
            liveUncatIds={liveUncatIds}
            addedRuleKeys={addedRuleKeys}
            onAddRule={onAddAuditRule}
            onOpenBatchClassify={onOpenBatchClassify}
            onCleanDuplicate={handleCleanDup}
          />
        ) : null}
        {card?.kind === 'compare_entry' ? (
          <CompareEntryCardView
            card={card}
            onSave={handleSaveCmp}
            onLearnRule={handleLearnRuleCb}
            onLearnAccount={handleLearnAccCb}
            onEvolveParse={handleEvolveCb}
          />
        ) : null}
        {card?.kind === 'recurring_action' ? (
          <RecurringActionCardView
            card={card}
            liveBills={liveRecurringBills}
            onConfirm={handleConfirmRec}
            onOpenManager={onOpenRecurringManager}
          />
        ) : null}
        {card?.kind === 'recurring_manage_action' ? (
          <RecurringManageCardView card={card} onConfirm={handleConfirmRecManage} />
        ) : null}
        {card?.kind === 'budget_action' ? (
          <BudgetActionCardView card={card} onConfirm={handleConfirmBudgetCb} />
        ) : null}
        {card?.kind === 'txn_modify_action' ? (
          <TxnModifyActionCardView card={card} onConfirm={handleConfirmTxnMod} />
        ) : null}
        {card?.kind === 'reimburse_action' ? (
          <ReimburseActionCardView card={card} onConfirm={handleConfirmReimb} />
        ) : null}
        {card?.kind === 'month_compare' ? (
          <MonthCompareCardView
            card={card}
            animated={isFresh}
            onConvertRecurring={handleConvertRec}
          />
        ) : null}
        {card?.kind === 'auto_sweep_action' ? (
          <AutoSweepActionCardView card={card} onConfirm={handleSweepConfirm} />
        ) : null}
        {card?.kind === 'rule_action' ? (
          <RuleActionCardView card={card} onConfirm={handleRuleConfirm} />
        ) : null}

        {card && (msg.text || msg.streaming) ? <Hairline style={styles.cardDivider} /> : null}

        {msg.streaming && !msg.text ? (
          <View style={styles.thinkingRow}>
            <ThinkingDots color={t.accent} size={5} gap={4} />
            <Text style={[styles.thinkingText, { color: t.text3 }]}>
              {msg.thinkingText
                ? `离线 AI 正在思考…（${Math.max(1, Math.round((msg.thinkingMs ?? 1000) / 1000))} 秒）`
                : '离线 AI 正在分析…'}
            </Text>
          </View>
        ) : msg.text ? (
          <View ref={assistantTextRef} collapsable={false}>
            {msg.thinkingText ? (
              <View style={styles.thoughtWrap}>
                <Pressable
                  onPress={() => setThinkingExpanded((v) => !v)}
                  hitSlop={6}
                  style={styles.thoughtToggleRow}
                >
                  <Text style={[styles.thoughtToggleText, { color: t.text3 }]}>
                    已思考
                    {msg.thinkingMs
                      ? `（用时 ${Math.max(1, Math.round(msg.thinkingMs / 1000))} 秒）`
                      : ''}
                  </Text>
                  <AnimatedRotateChevron open={thinkingExpanded} size={13} color={t.text3} />
                </Pressable>
                {thinkingExpanded ? (
                  <View
                    style={[
                      styles.thoughtBox,
                      { borderLeftColor: t.cardBorder, backgroundColor: t.fill },
                    ]}
                  >
                    <Text style={[styles.thoughtBodyText, { color: t.text3 }]}>
                      {msg.thinkingText}
                    </Text>
                  </View>
                ) : null}
              </View>
            ) : null}

            <Pressable onLongPress={handleAssistantLongPress} delayLongPress={280}>
              <Text style={[styles.assistantText, { color: t.text }]}>
                {msg.text}
              </Text>
            </Pressable>

            {!msg.streaming ? (
              <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: 6 }}>
                <Pressable
                  onPress={handleQuickCopy}
                  hitSlop={8}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    paddingHorizontal: 7,
                    paddingVertical: 3,
                    borderRadius: 99,
                    backgroundColor: t.fill,
                  }}
                >
                  <Ionicons name="copy-outline" size={11.5} color={t.text3} />
                  <Text style={{ fontSize: 10.5, fontWeight: '500', color: t.text3 }}>复制</Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        ) : null}
      </GlassCard>
    </FadeSlideIn>
  );
});

// ============================================================
// 结构化结果卡片子组件（React.memo 保护 + 紧凑排版，代表明细默认折叠）
// ============================================================

const StatsCardView = React.memo(function StatsCardView({
  card,
  animated = true,
}: {
  card: StatsCardData;
  animated?: boolean;
}) {
  const t = useTheme();
  const [showItems, setShowItems] = useState(false);
  const headlineColor =
    card.headlineTone === 'income'
      ? incomeColor
      : card.headlineTone === 'expense'
        ? t.text
        : card.headlineTone === 'accent'
          ? t.accent
          : t.text;

  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={{ fontSize: 12.5, fontWeight: '700', color: t.text2 }}>{card.title}</Text>
        <View
          style={{
            paddingHorizontal: 7,
            paddingVertical: 2,
            borderRadius: 99,
            backgroundColor: t.fill,
          }}
        >
          <Text style={{ fontSize: 10, fontWeight: '600', color: t.text3 }}>
            {card.periodLabel}
          </Text>
        </View>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 7, marginTop: 5 }}>
        <Text
          style={{
            fontSize: 21,
            fontWeight: '700',
            color: headlineColor,
            fontVariant: ['tabular-nums'],
            letterSpacing: -0.4,
          }}
        >
          {card.headlineValue}
        </Text>
        <Text style={{ fontSize: 11, color: t.text3 }}>{card.countText}</Text>
        {card.deltaText ? (
          <Text style={{ fontSize: 10.5, color: t.text3 }}>{card.deltaText}</Text>
        ) : null}
      </View>

      {card.metrics && card.metrics.length > 0 ? (
        <View style={{ flexDirection: 'row', gap: 6, marginTop: 8 }}>
          {card.metrics.map((m) => (
            <View
              key={m.label}
              style={{
                flex: 1,
                backgroundColor: t.fill,
                borderRadius: 10,
                paddingVertical: 6,
                paddingHorizontal: 8,
              }}
            >
              <Text style={{ fontSize: 10, color: t.text3 }}>{m.label}</Text>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
                style={{
                  fontSize: 12.5,
                  fontWeight: '700',
                  marginTop: 2,
                  fontVariant: ['tabular-nums'],
                  color:
                    m.tone === 'income'
                      ? incomeColor
                      : m.tone === 'expense'
                        ? expenseColor
                        : t.text,
                }}
              >
                {m.value}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      {card.bars && card.bars.length > 0 ? (
        <View style={{ marginTop: 9, gap: 7 }}>
          {card.bars.slice(0, 4).map((b, idx) => (
            <View key={b.label}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                <Text numberOfLines={1} style={{ fontSize: 11.5, color: t.text2, flex: 1 }}>
                  {b.label}
                </Text>
                <Text
                  style={{
                    fontSize: 11.5,
                    fontWeight: '600',
                    color: t.text,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {b.amountText}
                </Text>
              </View>
              <AnimatedFillBar
                ratio={b.ratio}
                color={b.color ?? t.accent}
                trackColor={t.fill}
                height={5}
                delayMs={idx * 55}
                animateKey={`${card.title}|${card.headlineValue}`}
                animated={animated}
              />
            </View>
          ))}
        </View>
      ) : null}

      {card.topItems && card.topItems.length > 0 ? (
        <View style={{ marginTop: 9 }}>
          <Pressable
            onPress={() => setShowItems((v) => !v)}
            hitSlop={6}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingVertical: 4,
            }}
          >
            <Text style={{ fontSize: 11.5, fontWeight: '600', color: t.accent }}>
              {showItems ? '收起明细' : `查看明细（${card.topItems.length} 笔）`}
            </Text>
            <AnimatedRotateChevron open={showItems} size={13} color={t.accent} />
          </Pressable>
          {showItems ? (
            <FadeSlideIn enabled distance={4} durationMs={180}>
              {card.topItems.map((it) => (
                <View
                  key={it.id}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    paddingVertical: 4,
                    gap: 8,
                  }}
                >
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text numberOfLines={1} style={{ fontSize: 12, fontWeight: '500', color: t.text }}>
                      {it.merchant}
                    </Text>
                    <Text numberOfLines={1} style={{ fontSize: 10, color: t.text3 }}>
                      {it.meta}
                    </Text>
                  </View>
                  <Text
                    style={{
                      fontSize: 12.5,
                      fontWeight: '600',
                      fontVariant: ['tabular-nums'],
                      color: it.positive ? incomeColor : t.text,
                    }}
                  >
                    {it.amountText}
                  </Text>
                </View>
              ))}
            </FadeSlideIn>
          ) : null}
        </View>
      ) : null}
    </View>
  );
});

const RecurringActionCardView = React.memo(function RecurringActionCardView({
  card,
  liveBills,
  onConfirm,
  onOpenManager,
}: {
  card: RecurringActionCardData;
  liveBills?: RecurringActionCardData['existingBills'];
  onConfirm: (draft: RecurringBillDraft) => void;
  onOpenManager: () => void;
}) {
  const t = useTheme();
  const displayBills = card.mode === 'list' && liveBills ? liveBills : card.existingBills;
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={{ fontSize: 13, fontWeight: '700', color: t.text }}>
          {card.mode === 'create' ? '新建周期固定账单' : '我的周期固定账单'}
        </Text>
        <Pressable onPress={onOpenManager} hitSlop={8}>
          <Text style={{ fontSize: 11.5, fontWeight: '600', color: t.accent }}>管理全部</Text>
        </Pressable>
      </View>

      {card.mode === 'create' && card.draft ? (
        <View style={{ marginTop: 8 }}>
          <View style={{ backgroundColor: t.fill, borderRadius: 12, padding: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
              <Text style={{ fontSize: 14.5, fontWeight: '700', color: t.text }}>
                {card.draft.name}
              </Text>
              <Text
                style={{
                  fontSize: 16,
                  fontWeight: '700',
                  fontVariant: ['tabular-nums'],
                  color: card.draft.direction === 'income' ? incomeColor : t.text,
                }}
              >
                {card.draft.direction === 'income' ? '+' : '−'}
                {moneySymbol(card.draft.amount)}
              </Text>
            </View>
            <Text style={{ fontSize: 11.5, color: t.text2, marginTop: 4 }}>
              周期：{card.draft.scheduleLabel} · 下次 {card.draft.nextDateText}
            </Text>
            <Text style={{ fontSize: 11, color: t.text3, marginTop: 2 }}>
              分类：{card.draft.categoryName} · 账户：{card.draft.accountName}
            </Text>
          </View>

          {card.created ? (
            <FadeSlideIn enabled distance={4} durationMs={200} style={{ marginTop: 8 }}>
              <View
                style={{
                  paddingVertical: 8,
                  borderRadius: 10,
                  backgroundColor: 'rgba(47,191,113,0.14)',
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: '600', color: incomeColor }}>
                  已启用周期账单 ✓（到期自动入账）
                </Text>
              </View>
            </FadeSlideIn>
          ) : (
            <SpringPressable
              onPress={() => onConfirm(card.draft!)}
              scaleTo={0.96}
              style={{ marginTop: 8 }}
            >
              <View
                style={{
                  paddingVertical: 9,
                  borderRadius: 11,
                  backgroundColor: t.accent,
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#fff' }}>
                  确认启用周期账单
                </Text>
              </View>
            </SpringPressable>
          )}
        </View>
      ) : displayBills.length > 0 ? (
        <View style={{ marginTop: 8, gap: 6 }}>
          {displayBills.slice(0, 5).map((b) => (
            <View
              key={b.id}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                backgroundColor: t.fill,
                borderRadius: 10,
                paddingHorizontal: 10,
                paddingVertical: 7,
              }}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={{ fontSize: 12.5, fontWeight: '600', color: t.text }}>
                  {b.name}
                  {!b.enabled ? '（已停用）' : ''}
                </Text>
                <Text style={{ fontSize: 10.5, color: t.text3 }}>
                  {b.scheduleLabel} · 下次 {b.nextDateText}
                </Text>
              </View>
              <Text
                style={{
                  fontSize: 13,
                  fontWeight: '700',
                  fontVariant: ['tabular-nums'],
                  color: b.direction === 'income' ? incomeColor : t.text,
                }}
              >
                {b.direction === 'income' ? '+' : '−'}
                {b.amountText}
              </Text>
            </View>
          ))}
        </View>
      ) : (
        <Pressable
          onPress={onOpenManager}
          style={({ pressed }) => ({
            marginTop: 8,
            paddingVertical: 8,
            borderRadius: 10,
            backgroundColor: t.accent + '16',
            alignItems: 'center',
            opacity: pressed ? 0.75 : 1,
          })}
        >
          <Text style={{ fontSize: 12, fontWeight: '600', color: t.accent }}>
            打开「周期 / 固定账单」管理页
          </Text>
        </Pressable>
      )}
    </View>
  );
});

const BudgetActionCardView = React.memo(function BudgetActionCardView({
  card,
  onConfirm,
}: {
  card: BudgetActionCardData;
  onConfirm: () => void;
}) {
  const t = useTheme();
  const targetLabel = card.rootCategoryName
    ? `${card.monthLabel}「${card.rootCategoryName}」分类预算`
    : `${card.monthLabel}总预算`;
  return (
    <View>
      <Text style={{ fontSize: 12.5, fontWeight: '700', color: t.text2 }}>{targetLabel}</Text>
      <Text
        style={{
          fontSize: 22,
          fontWeight: '700',
          color: t.accent,
          marginTop: 4,
          fontVariant: ['tabular-nums'],
        }}
      >
        {moneySymbol(card.amount)}
      </Text>
      {card.applied ? (
        <FadeSlideIn enabled distance={4} durationMs={200} style={{ marginTop: 8 }}>
          <View
            style={{
              paddingVertical: 8,
              borderRadius: 10,
              backgroundColor: 'rgba(47,191,113,0.14)',
              alignItems: 'center',
            }}
          >
            <Text style={{ fontSize: 12, fontWeight: '600', color: incomeColor }}>
              预算已生效 ✓
            </Text>
          </View>
        </FadeSlideIn>
      ) : (
        <SpringPressable onPress={onConfirm} scaleTo={0.96} style={{ marginTop: 8 }}>
          <View
            style={{
              paddingVertical: 9,
              borderRadius: 11,
              backgroundColor: t.accent,
              alignItems: 'center',
            }}
          >
            <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#fff' }}>确认应用预算</Text>
          </View>
        </SpringPressable>
      )}
    </View>
  );
});

const AuditCardView = React.memo(function AuditCardView({
  card,
  liveUncatIds,
  addedRuleKeys,
  onAddRule,
  onOpenBatchClassify,
  onCleanDuplicate,
}: {
  card: AuditCardData;
  liveUncatIds: Set<string>;
  addedRuleKeys: Record<string, boolean>;
  onAddRule: (merchant: string, categoryId: string) => void;
  onOpenBatchClassify: () => void;
  onCleanDuplicate: (groupKey: string, txnIds: string[], merchant: string) => void;
}) {
  const t = useTheme();
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={{ fontSize: 13.5, fontWeight: '700', color: t.text }}>{card.title}</Text>
        {card.uncategorizedCount === 0 && card.duplicateCount === 0 ? (
          <View
            style={{
              paddingHorizontal: 8,
              paddingVertical: 2,
              borderRadius: 99,
              backgroundColor: 'rgba(47,191,113,0.14)',
            }}
          >
            <Text style={{ fontSize: 10, fontWeight: '700', color: incomeColor }}>整体健康</Text>
          </View>
        ) : null}
      </View>

      <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
        {[
          {
            label: '待分类',
            value: `${card.uncategorizedCount} 笔`,
            tone: card.uncategorizedCount > 0 ? 'warn' : 'ok',
          },
          {
            label: '疑似重复',
            value: `${card.duplicateCount} 组`,
            tone: card.duplicateCount > 0 ? 'warn' : 'ok',
          },
          {
            label: '可建规则',
            value: `${card.unruledMerchants.length} 个`,
            tone: 'neutral',
          },
        ].map((box) => (
          <View
            key={box.label}
            style={{
              flex: 1,
              backgroundColor:
                box.tone === 'warn'
                  ? 'rgba(255,149,0,0.12)'
                  : box.tone === 'ok'
                    ? 'rgba(47,191,113,0.12)'
                    : t.fill,
              borderRadius: 12,
              paddingVertical: 8,
              paddingHorizontal: 10,
            }}
          >
            <Text style={{ fontSize: 10.5, color: t.text2 }}>{box.label}</Text>
            <Text
              style={{
                fontSize: 14,
                fontWeight: '700',
                marginTop: 3,
                fontVariant: ['tabular-nums'],
                color:
                  box.tone === 'warn'
                    ? '#FF9500'
                    : box.tone === 'ok'
                      ? incomeColor
                      : t.text,
              }}
            >
              {box.value}
            </Text>
          </View>
        ))}
      </View>

      {card.duplicateSamples.length > 0 ? (
        <View style={{ marginTop: 12 }}>
          <Text style={{ fontSize: 11, color: t.text3, marginBottom: 4 }}>5 分钟内疑似重复</Text>
          {card.duplicateSamples.map((d) => (
            <View
              key={d.key}
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                paddingVertical: 4,
                gap: 8,
              }}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={{ fontSize: 12, color: t.text2 }}>
                  {d.merchant} · {d.dateText}（{d.count} 笔）
                </Text>
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: '600',
                    color: '#FF9500',
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {d.amountText}
                </Text>
              </View>
              {d.cleaned ? (
                <View
                  style={{
                    paddingHorizontal: 8,
                    paddingVertical: 4,
                    borderRadius: 99,
                    backgroundColor: 'rgba(47,191,113,0.14)',
                  }}
                >
                  <Text style={{ fontSize: 10.5, fontWeight: '600', color: incomeColor }}>
                    已清理 ✓
                  </Text>
                </View>
              ) : d.txnIds && d.txnIds.length >= 2 ? (
                <SpringPressable
                  onPress={() => onCleanDuplicate(d.key, d.txnIds, d.merchant)}
                  hitSlop={6}
                  scaleTo={0.94}
                >
                  <View
                    style={{
                      paddingHorizontal: 9,
                      paddingVertical: 4.5,
                      borderRadius: 99,
                      backgroundColor: '#FF3B3014',
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '600', color: '#FF3B30' }}>
                      保留 1 笔
                    </Text>
                  </View>
                </SpringPressable>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}

      {card.uncategorizedSamples.length > 0 ? (() => {
        const remainingInCard = card.uncategorizedSamples.filter((u) => liveUncatIds.has(u.id)).length;
        return (
          <View style={{ marginTop: 12 }}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 4,
              }}
            >
              <Text style={{ fontSize: 11, color: t.text3 }}>近期未分类</Text>
              {remainingInCard > 0 ? (
                <SpringPressable onPress={onOpenBatchClassify} hitSlop={6} scaleTo={0.94}>
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 3,
                      paddingHorizontal: 9,
                      paddingVertical: 3.5,
                      borderRadius: 99,
                      backgroundColor: '#AF52DE18',
                    }}
                  >
                    <Ionicons name="sparkles" size={10.5} color="#AF52DE" />
                    <Text style={{ fontSize: 11, fontWeight: '600', color: '#AF52DE' }}>
                      AI 批量归类
                    </Text>
                  </View>
                </SpringPressable>
              ) : (
                <View
                  style={{
                    paddingHorizontal: 8,
                    paddingVertical: 3,
                    borderRadius: 99,
                    backgroundColor: 'rgba(47,191,113,0.14)',
                  }}
                >
                  <Text style={{ fontSize: 10.5, fontWeight: '600', color: incomeColor }}>
                    已全部归类 ✓
                  </Text>
                </View>
              )}
            </View>
            {card.uncategorizedSamples.map((u) => {
              const stillUncat = liveUncatIds.has(u.id);
              return (
                <View
                  key={u.id}
                  style={{
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    paddingVertical: 3,
                    gap: 8,
                  }}
                >
                  <Text
                    numberOfLines={1}
                    style={{
                      fontSize: 12,
                      color: stillUncat ? t.text2 : t.text3,
                      flex: 1,
                    }}
                  >
                    {u.merchant} · {u.dateText}
                  </Text>
                  {stillUncat ? (
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '600',
                        color: t.text,
                        fontVariant: ['tabular-nums'],
                      }}
                    >
                      {u.amountText}
                    </Text>
                  ) : (
                    <Text style={{ fontSize: 11, fontWeight: '600', color: incomeColor }}>
                      已分类 ✓
                    </Text>
                  )}
                </View>
              );
            })}
          </View>
        );
      })() : null}

      {card.unruledMerchants.length > 0 ? (
        <View style={{ marginTop: 10 }}>
          <Text style={{ fontSize: 11, color: t.text3, marginBottom: 4 }}>建议补充规则的高频商户</Text>
          {card.unruledMerchants.map((m) => {
            const rKey = m.suggestedCategoryId ? `${m.merchant}|${m.suggestedCategoryId}` : '';
            const done = rKey ? Boolean(addedRuleKeys[rKey]) : false;
            return (
              <View
                key={m.merchant}
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  paddingVertical: 4,
                  gap: 8,
                }}
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text numberOfLines={1} style={{ fontSize: 12, color: t.text2 }}>
                    {m.merchant}（{m.count} 笔 · {m.totalText}）
                  </Text>
                  {m.suggestedCategory ? (
                    <Text numberOfLines={1} style={{ fontSize: 10.5, color: t.text3 }}>
                      常用分类：{m.suggestedCategory}
                    </Text>
                  ) : null}
                </View>
                {m.suggestedCategoryId ? (
                  <SpringPressable
                    disabled={done}
                    onPress={() => onAddRule(m.merchant, m.suggestedCategoryId!)}
                    hitSlop={6}
                    scaleTo={0.94}
                  >
                    <View
                      style={{
                        paddingHorizontal: 9,
                        paddingVertical: 4.5,
                        borderRadius: 99,
                        backgroundColor: done ? 'rgba(47,191,113,0.14)' : t.accent + '18',
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: '600',
                          color: done ? incomeColor : t.accent,
                        }}
                      >
                        {done ? '已建规则 ✓' : '+ 建规则'}
                      </Text>
                    </View>
                  </SpringPressable>
                ) : (
                  <Text style={{ fontSize: 11, color: t.text3 }}>需先分类</Text>
                )}
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
});

const CompareEntryCardView = React.memo(function CompareEntryCardView({
  card,
  onSave,
  onLearnRule,
  onLearnAccount,
  onEvolveParse,
}: {
  card: CompareEntryCardData;
  onSave: (choice: 'rule' | 'ai', entry: CompareTrackEntry) => void;
  onLearnRule: (keyword: string, categoryId: string) => void;
  onLearnAccount: (keyword: string, accountId: string) => void;
  onEvolveParse: (rawInput: string, aiEntry: CompareTrackEntry) => void;
}) {
  const t = useTheme();
  const dirLabel = (d: CompareTrackEntry['direction']) =>
    d === 'income' ? '收入' : d === 'transfer' ? '互转' : '支出';

  const renderTrack = (title: string, entry: CompareTrackEntry, accentBadge: string) => (
    <View
      style={{
        backgroundColor: t.fill,
        borderRadius: 14,
        overflow: 'hidden',
        paddingVertical: 11,
        paddingRight: 11,
        paddingLeft: 14,
        marginTop: 8,
        position: 'relative',
      }}
    >
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          bottom: 0,
          width: 3,
          backgroundColor: accentBadge,
        }}
      />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={{ fontSize: 11.5, fontWeight: '700', color: accentBadge }}>{title}</Text>
        <Text style={{ fontSize: 11, color: t.text3 }}>{dirLabel(entry.direction)}</Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 6 }}>
        <Text numberOfLines={1} style={{ fontSize: 14.5, fontWeight: '600', color: t.text, flex: 1 }}>
          {entry.merchant}
        </Text>
        <Text
          style={{
            fontSize: 16,
            fontWeight: '700',
            fontVariant: ['tabular-nums'],
            color: entry.direction === 'income' ? incomeColor : t.text,
          }}
        >
          {moneySymbol(entry.amount)}
        </Text>
      </View>
      <Text style={{ fontSize: 11.5, color: t.text2, marginTop: 4 }}>
        {entry.categoryName} · {entry.accountName}
      </Text>
      {entry.reason ? (
        <Text style={{ fontSize: 10.5, color: t.text3, marginTop: 3 }}>依据：{entry.reason}</Text>
      ) : null}
    </View>
  );

  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={{ fontSize: 13.5, fontWeight: '700', color: t.text }}>
          规则引擎 vs 内置 AI 对比
        </Text>
        {card.aiPending ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <ThinkingDots color="#AF52DE" size={4} gap={3} />
            <Text style={{ fontSize: 11, color: t.text3 }}>AI 复核中</Text>
          </View>
        ) : card.aiEntry ? (
          <View
            style={{
              paddingHorizontal: 8,
              paddingVertical: 2.5,
              borderRadius: 99,
              backgroundColor: card.agreed ? 'rgba(47,191,113,0.16)' : 'rgba(255,149,0,0.16)',
            }}
          >
            <Text
              style={{
                fontSize: 10.5,
                fontWeight: '700',
                color: card.agreed ? incomeColor : '#FF9500',
              }}
            >
              {card.agreed ? '双轨一致 ✓' : `有 ${card.diffs.length} 处差异`}
            </Text>
          </View>
        ) : null}
      </View>

      {renderTrack('① 本地规则引擎', card.ruleEntry, t.accent)}
      {card.aiPending ? (
        <ShimmerLine color="#AF52DE" trackColor={t.fill} height={2.5} style={{ marginTop: 9 }} />
      ) : null}
      {card.aiEntry ? (
        <FadeSlideIn enabled distance={6} durationMs={220}>
          {renderTrack('② 内置离线 AI', card.aiEntry, '#AF52DE')}
        </FadeSlideIn>
      ) : null}

      {card.aiError ? (
        <Text style={{ fontSize: 11, color: t.text3, marginTop: 6 }}>{card.aiError}</Text>
      ) : null}

      {card.diffs.length > 0 ? (
        <View
          style={{
            marginTop: 8,
            padding: 10,
            borderRadius: 12,
            backgroundColor: 'rgba(255,149,0,0.12)',
            gap: 3,
          }}
        >
          {card.diffs.map((d) => (
            <Text key={d} style={{ fontSize: 11.5, color: '#FF9500', fontWeight: '500' }}>
              • {d}
            </Text>
          ))}
        </View>
      ) : null}

      {card.balancePreview ? (
        <View
          style={{
            marginTop: 8,
            paddingHorizontal: 11,
            paddingVertical: 8,
            borderRadius: 12,
            backgroundColor: card.savedChoice ? 'rgba(47,191,113,0.12)' : t.accent + '12',
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1 }}>
            <Ionicons
              name={card.savedChoice ? 'checkmark-circle-outline' : 'wallet-outline'}
              size={13}
              color={card.savedChoice ? incomeColor : t.accent}
            />
            <Text numberOfLines={1} style={{ fontSize: 11.5, fontWeight: '600', color: t.text }}>
              {card.balancePreview.accountName}
              {card.balancePreview.accountKind === 'liability' ? '待还' : '余额'}
              {card.savedChoice ? '已更新' : ''}
            </Text>
          </View>
          <Text
            style={{
              fontSize: 11.5,
              fontWeight: '700',
              color: card.savedChoice ? incomeColor : t.accent,
              fontVariant: ['tabular-nums'],
            }}
          >
            {moneySymbol(card.balancePreview.currentBalance)} →{' '}
            {moneySymbol(card.balancePreview.afterBalance)}
          </Text>
        </View>
      ) : null}

      {card.savedChoice ? (
        <FadeSlideIn enabled distance={4} durationMs={200} style={{ marginTop: 10, gap: 8 }}>
          <View
            style={{
              paddingVertical: 9,
              borderRadius: 12,
              backgroundColor: 'rgba(47,191,113,0.14)',
              alignItems: 'center',
            }}
          >
            <Text style={{ fontSize: 12.5, fontWeight: '600', color: incomeColor }}>
              已按「{card.savedChoice === 'ai' ? 'AI 结果' : '规则结果'}」入账 ✓
            </Text>
          </View>
          {card.savedChoice === 'ai' &&
          card.aiEntry &&
          card.aiEntry.direction !== 'transfer' &&
          card.aiEntry.categoryId &&
          card.aiEntry.categoryId !== card.ruleEntry.categoryId &&
          card.aiEntry.merchant.trim().length >= 2 ? (
            card.learnedRuleKeyword ? (
              <FadeSlideIn enabled distance={3} durationMs={180}>
                <View
                  style={{
                    paddingVertical: 7,
                    borderRadius: 10,
                    backgroundColor: t.fill,
                    alignItems: 'center',
                  }}
                >
                  <Text style={{ fontSize: 11.5, color: t.text2 }}>
                    已为「{card.learnedRuleKeyword}」建立分类规则（{card.aiEntry.categoryName}）✓
                  </Text>
                </View>
              </FadeSlideIn>
            ) : (
              <SpringPressable
                onPress={() =>
                  onLearnRule(card.aiEntry!.merchant.trim(), card.aiEntry!.categoryId!)
                }
                scaleTo={0.97}
              >
                <View
                  style={{
                    paddingVertical: 8,
                    paddingHorizontal: 12,
                    borderRadius: 10,
                    backgroundColor: t.accent + '16',
                    alignItems: 'center',
                  }}
                >
                  <Text style={{ fontSize: 12, fontWeight: '600', color: t.accent }}>
                    顺便为「{card.aiEntry.merchant.trim()}」建分类规则 → {card.aiEntry.categoryName}
                  </Text>
                </View>
              </SpringPressable>
            )
          ) : null}

          {/* 若 AI 识别出规则未匹配的账户：提供一键学习账户规则 */}
          {card.savedChoice === 'ai' &&
          card.aiEntry &&
          card.aiEntry.direction !== 'transfer' &&
          card.aiEntry.accountId &&
          card.aiEntry.accountId !== card.ruleEntry.accountId &&
          card.aiEntry.merchant.trim().length >= 2 ? (
            card.learnedAccountKeyword ? (
              <FadeSlideIn enabled distance={3} durationMs={180}>
                <View
                  style={{
                    paddingVertical: 7,
                    borderRadius: 10,
                    backgroundColor: t.fill,
                    alignItems: 'center',
                  }}
                >
                  <Text style={{ fontSize: 11.5, color: t.text2 }}>
                    已为「{card.learnedAccountKeyword}」学习账户规则（{card.aiEntry.accountName}）✓
                  </Text>
                </View>
              </FadeSlideIn>
            ) : (
              <SpringPressable
                onPress={() =>
                  onLearnAccount(card.aiEntry!.merchant.trim(), card.aiEntry!.accountId!)
                }
                scaleTo={0.97}
              >
                <View
                  style={{
                    paddingVertical: 8,
                    paddingHorizontal: 12,
                    borderRadius: 10,
                    backgroundColor: '#00B8A916',
                    alignItems: 'center',
                  }}
                >
                  <Text style={{ fontSize: 12, fontWeight: '600', color: '#00B8A9' }}>
                    顺便学习账户规则 → {card.aiEntry.accountName}
                  </Text>
                </View>
              </SpringPressable>
            )
          ) : null}

          {/* 若规则抽错了商户名/金额/方向且文本较长（像账单）：反哺 AI 解析规则自进化 */}
          {card.savedChoice === 'ai' &&
          card.aiEntry &&
          card.rawInput.trim().length >= 8 &&
          (card.aiEntry.merchant.trim() !== card.ruleEntry.merchant.trim() ||
            Math.abs(card.aiEntry.amount - card.ruleEntry.amount) >= 0.01 ||
            card.aiEntry.direction !== card.ruleEntry.direction) ? (
            card.parseEvolved ? (
              <FadeSlideIn enabled distance={3} durationMs={180}>
                <View
                  style={{
                    paddingVertical: 7,
                    borderRadius: 10,
                    backgroundColor: '#AF52DE16',
                    alignItems: 'center',
                  }}
                >
                  <Text style={{ fontSize: 11.5, fontWeight: '600', color: '#AF52DE' }}>
                    已提交解析规则自进化（完成后在首页弹出确认）✓
                  </Text>
                </View>
              </FadeSlideIn>
            ) : (
              <SpringPressable
                onPress={() => onEvolveParse(card.rawInput, card.aiEntry!)}
                scaleTo={0.97}
              >
                <View
                  style={{
                    paddingVertical: 8,
                    paddingHorizontal: 12,
                    borderRadius: 10,
                    backgroundColor: '#AF52DE18',
                    alignItems: 'center',
                    flexDirection: 'row',
                    justifyContent: 'center',
                    gap: 5,
                  }}
                >
                  <Ionicons name="sparkles" size={12} color="#AF52DE" />
                  <Text style={{ fontSize: 12, fontWeight: '600', color: '#AF52DE' }}>
                    顺便让解析引擎自进化（下次不再抽错）
                  </Text>
                </View>
              </SpringPressable>
            )
          ) : null}
        </FadeSlideIn>
      ) : !card.aiPending ? (
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
          {card.aiEntry && !card.agreed ? (
            <>
              <SpringPressable
                onPress={() => onSave('ai', card.aiEntry!)}
                scaleTo={0.96}
                style={{ flex: 1 }}
              >
                <View
                  style={{
                    paddingVertical: 10,
                    borderRadius: 12,
                    backgroundColor: t.accent,
                    alignItems: 'center',
                  }}
                >
                  <Text style={{ fontSize: 12.5, fontWeight: '600', color: '#fff' }}>
                    按 AI 结果入账
                  </Text>
                </View>
              </SpringPressable>
              <SpringPressable
                onPress={() => onSave('rule', card.ruleEntry)}
                scaleTo={0.96}
                style={{ flex: 1 }}
              >
                <View
                  style={{
                    paddingVertical: 10,
                    borderRadius: 12,
                    backgroundColor: t.fill,
                    alignItems: 'center',
                  }}
                >
                  <Text style={{ fontSize: 12.5, fontWeight: '600', color: t.text }}>
                    按原规则入账
                  </Text>
                </View>
              </SpringPressable>
            </>
          ) : (
            <SpringPressable
              onPress={() => onSave('rule', card.ruleEntry)}
              scaleTo={0.96}
              style={{ flex: 1 }}
            >
              <View
                style={{
                  paddingVertical: 10,
                  borderRadius: 12,
                  backgroundColor: t.accent,
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontSize: 13, fontWeight: '600', color: '#fff' }}>确认入账</Text>
              </View>
            </SpringPressable>
          )}
        </View>
      ) : null}
    </View>
  );
});

const TxnModifyActionCardView = React.memo(function TxnModifyActionCardView({
  card,
  onConfirm,
}: {
  card: TxnModifyActionCardData;
  onConfirm: () => void;
}) {
  const t = useTheme();
  const isDel = card.op === 'delete';
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={{ fontSize: 13, fontWeight: '700', color: t.text }}>
          {isDel ? '删除最近账单确认' : '修改最近账单确认'}
        </Text>
        <Text style={{ fontSize: 11, color: t.text3 }}>{card.dateText}</Text>
      </View>

      <View style={{ backgroundColor: t.fill, borderRadius: 12, padding: 10, marginTop: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
          <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: '700', color: t.text, flex: 1 }}>
            {card.merchant}
          </Text>
          <Text
            style={{
              fontSize: 15,
              fontWeight: '700',
              fontVariant: ['tabular-nums'],
              color: card.direction === 'income' ? incomeColor : t.text,
            }}
          >
            {card.amountText}
          </Text>
        </View>
        <Text style={{ fontSize: 11.5, color: t.text3, marginTop: 4 }}>原记录：{card.beforeSummary}</Text>
        <Text
          style={{
            fontSize: 12,
            fontWeight: '600',
            color: isDel ? '#FF3B30' : t.accent,
            marginTop: 3,
          }}
        >
          变更后：{card.afterSummary}
        </Text>
      </View>

      {card.applied ? (
        <FadeSlideIn enabled distance={4} durationMs={200} style={{ marginTop: 8 }}>
          <View
            style={{
              paddingVertical: 8,
              borderRadius: 10,
              backgroundColor: 'rgba(47,191,113,0.14)',
              alignItems: 'center',
            }}
          >
            <Text style={{ fontSize: 12, fontWeight: '600', color: incomeColor }}>
              {isDel ? '已移入回收站 ✓' : '已更新账单并同步学习 ✓'}
            </Text>
          </View>
        </FadeSlideIn>
      ) : (
        <SpringPressable onPress={onConfirm} scaleTo={0.96} style={{ marginTop: 8 }}>
          <View
            style={{
              paddingVertical: 9,
              borderRadius: 11,
              backgroundColor: isDel ? '#FF3B30' : t.accent,
              alignItems: 'center',
            }}
          >
            <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#fff' }}>
              {isDel ? '确认移入回收站' : '确认修改'}
            </Text>
          </View>
        </SpringPressable>
      )}
    </View>
  );
});

const ReimburseActionCardView = React.memo(function ReimburseActionCardView({
  card,
  onConfirm,
}: {
  card: ReimburseActionCardData;
  onConfirm: (items: ReimburseActionCardData['items']) => void;
}) {
  const t = useTheme();
  const appliedSet = useMemo(() => new Set(card.appliedIds ?? []), [card.appliedIds]);
  const pendingItems = useMemo(
    () => card.items.filter((i) => !appliedSet.has(i.txnId)),
    [card.items, appliedSet]
  );
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={{ fontSize: 13, fontWeight: '700', color: t.text }}>一键核销待报销</Text>
        <Text
          style={{
            fontSize: 12,
            fontWeight: '700',
            color: t.accent,
            fontVariant: ['tabular-nums'],
          }}
        >
          合计 {card.totalText}
        </Text>
      </View>

      <View style={{ gap: 6, marginTop: 8 }}>
        {card.items.map((item) => {
          const done = appliedSet.has(item.txnId);
          return (
            <View
              key={item.txnId}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                backgroundColor: t.fill,
                borderRadius: 11,
                paddingHorizontal: 10,
                paddingVertical: 8,
                gap: 8,
              }}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: '600', color: t.text }}>
                  {item.merchant}
                </Text>
                <Text style={{ fontSize: 11, color: t.text3, marginTop: 1 }}>
                  {item.dateText} · 退回 {item.accountName}
                </Text>
              </View>
              <Text
                style={{
                  fontSize: 13,
                  fontWeight: '700',
                  color: t.text,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {item.amountText}
              </Text>
              {done ? (
                <Text style={{ fontSize: 11, fontWeight: '600', color: incomeColor }}>已核销 ✓</Text>
              ) : (
                <SpringPressable onPress={() => onConfirm([item])} scaleTo={0.93}>
                  <View
                    style={{
                      paddingHorizontal: 9,
                      paddingVertical: 4.5,
                      borderRadius: 99,
                      backgroundColor: 'rgba(47,191,113,0.16)',
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '600', color: incomeColor }}>核销</Text>
                  </View>
                </SpringPressable>
              )}
            </View>
          );
        })}
      </View>

      {pendingItems.length > 1 ? (
        <SpringPressable
          onPress={() => onConfirm(pendingItems)}
          scaleTo={0.96}
          style={{ marginTop: 9 }}
        >
          <View
            style={{
              paddingVertical: 9,
              borderRadius: 11,
              backgroundColor: t.accent,
              alignItems: 'center',
            }}
          >
            <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#fff' }}>
              一键全部核销（{pendingItems.length} 笔）
            </Text>
          </View>
        </SpringPressable>
      ) : null}
    </View>
  );
});

const RecurringManageCardView = React.memo(function RecurringManageCardView({
  card,
  onConfirm,
}: {
  card: RecurringManageCardData;
  onConfirm: () => void;
}) {
  const t = useTheme();
  const isDel = card.op === 'delete';
  const opText = isDel ? '删除周期账单' : card.op === 'pause' ? '暂停周期账单' : '恢复周期账单';
  return (
    <View>
      <Text style={{ fontSize: 13, fontWeight: '700', color: t.text }}>{opText}</Text>
      <View
        style={{
          backgroundColor: t.fill,
          borderRadius: 12,
          padding: 10,
          marginTop: 8,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 14, fontWeight: '700', color: t.text }}>{card.name}</Text>
          <Text style={{ fontSize: 11.5, color: t.text3, marginTop: 2 }}>{card.scheduleLabel}</Text>
        </View>
        <Text
          style={{
            fontSize: 15,
            fontWeight: '700',
            color: t.text,
            fontVariant: ['tabular-nums'],
          }}
        >
          {card.amountText}
        </Text>
      </View>
      {card.applied ? (
        <FadeSlideIn enabled distance={4} durationMs={200} style={{ marginTop: 8 }}>
          <View
            style={{
              paddingVertical: 8,
              borderRadius: 10,
              backgroundColor: 'rgba(47,191,113,0.14)',
              alignItems: 'center',
            }}
          >
            <Text style={{ fontSize: 12, fontWeight: '600', color: incomeColor }}>已生效 ✓</Text>
          </View>
        </FadeSlideIn>
      ) : (
        <SpringPressable onPress={onConfirm} scaleTo={0.96} style={{ marginTop: 8 }}>
          <View
            style={{
              paddingVertical: 9,
              borderRadius: 11,
              backgroundColor: isDel ? '#FF3B30' : t.accent,
              alignItems: 'center',
            }}
          >
            <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#fff' }}>确认{opText}</Text>
          </View>
        </SpringPressable>
      )}
    </View>
  );
});

const AutoSweepActionCardView = React.memo(function AutoSweepActionCardView({
  card,
  onConfirm,
}: {
  card: AutoSweepActionCardData;
  onConfirm: (mode: 'sweep' | 'alias') => void;
}) {
  const t = useTheme();
  const doneMode = card.appliedMode ?? (card.alreadyExists ? 'sweep' : undefined);

  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="swap-horizontal-outline" size={16} color={t.accent} />
          <Text style={{ fontSize: 13.5, fontWeight: '700', color: t.text }}>
            账户入账自动联动互转
          </Text>
        </View>
        <View
          style={{
            paddingHorizontal: 8,
            paddingVertical: 2.5,
            borderRadius: 99,
            backgroundColor: t.accent + '18',
          }}
        >
          <Text style={{ fontSize: 10.5, fontWeight: '600', color: t.accent }}>自动化规则</Text>
        </View>
      </View>

      <View
        style={{
          marginTop: 9,
          padding: 10,
          borderRadius: 12,
          backgroundColor: t.fill,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
        }}
      >
        <Text style={{ fontSize: 13, fontWeight: '700', color: t.text }}>
          {card.fromAccountName}
        </Text>
        <Ionicons name="arrow-forward" size={14} color={t.accent} />
        <Text style={{ fontSize: 13, fontWeight: '700', color: t.accent }}>
          {card.toAccountName}
        </Text>
      </View>

      {doneMode ? (
        <FadeSlideIn enabled distance={4} durationMs={200} style={{ marginTop: 9 }}>
          <View
            style={{
              paddingVertical: 8,
              borderRadius: 10,
              backgroundColor: 'rgba(47,191,113,0.14)',
              alignItems: 'center',
            }}
          >
            <Text style={{ fontSize: 12, fontWeight: '600', color: incomeColor }}>
              {doneMode === 'sweep' ? '已启用自动联动互转 ✓' : '已启用账户直接映射 ✓'}
            </Text>
          </View>
        </FadeSlideIn>
      ) : (
        <View style={{ marginTop: 9, gap: 7 }}>
          <SpringPressable onPress={() => onConfirm('sweep')} scaleTo={0.97}>
            <View
              style={{
                paddingVertical: 10,
                paddingHorizontal: 12,
                borderRadius: 11,
                backgroundColor: t.accent,
                alignItems: 'center',
              }}
            >
              <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#fff' }}>
                方案一 · 开启自动联动互转（推荐）
              </Text>
            </View>
          </SpringPressable>
          <SpringPressable onPress={() => onConfirm('alias')} scaleTo={0.97}>
            <View
              style={{
                paddingVertical: 9,
                paddingHorizontal: 12,
                borderRadius: 11,
                backgroundColor: t.fill,
                alignItems: 'center',
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: '600', color: t.text }}>
                方案二 · 改为直接归入「{card.toAccountName}」
              </Text>
            </View>
          </SpringPressable>
        </View>
      )}
    </View>
  );
});

const RuleActionCardView = React.memo(function RuleActionCardView({
  card,
  onConfirm,
}: {
  card: RuleActionCardData;
  onConfirm: () => void;
}) {
  const t = useTheme();
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="options-outline" size={16} color={t.accent} />
          <Text style={{ fontSize: 13.5, fontWeight: '700', color: t.text }}>{card.title}</Text>
        </View>
        <View
          style={{
            paddingHorizontal: 8,
            paddingVertical: 2.5,
            borderRadius: 99,
            backgroundColor: t.accent + '18',
          }}
        >
          <Text style={{ fontSize: 10.5, fontWeight: '600', color: t.accent }}>
            {card.ruleScope === 'parse' ? '解析规则' : '分类规则'}
          </Text>
        </View>
      </View>

      <View
        style={{
          marginTop: 8,
          padding: 10,
          borderRadius: 12,
          backgroundColor: t.fill,
        }}
      >
        <Text style={{ fontSize: 12.5, fontWeight: '600', color: t.text, lineHeight: 18 }}>
          {card.summary}
        </Text>
      </View>

      {card.applied ? (
        <FadeSlideIn enabled distance={4} durationMs={200} style={{ marginTop: 8 }}>
          <View
            style={{
              paddingVertical: 8,
              borderRadius: 10,
              backgroundColor: 'rgba(47,191,113,0.14)',
              alignItems: 'center',
            }}
          >
            <Text style={{ fontSize: 12, fontWeight: '600', color: incomeColor }}>已生效 ✓</Text>
          </View>
        </FadeSlideIn>
      ) : (
        <SpringPressable onPress={onConfirm} scaleTo={0.96} style={{ marginTop: 8 }}>
          <View
            style={{
              paddingVertical: 9,
              borderRadius: 11,
              backgroundColor: t.accent,
              alignItems: 'center',
            }}
          >
            <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#fff' }}>确认启用规则</Text>
          </View>
        </SpringPressable>
      )}
    </View>
  );
});

const MonthCompareCardView = React.memo(function MonthCompareCardView({
  card,
  animated = true,
  onConvertRecurring,
}: {
  card: MonthCompareCardData;
  animated?: boolean;
  onConvertRecurring: (item: MonthCompareCardData['suspectedRecurring'][number]) => void;
}) {
  const t = useTheme();
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={{ fontSize: 13.5, fontWeight: '700', color: t.text }}>
          {card.currentMonthLabel} vs {card.prevMonthLabel} 支出对比
        </Text>
        <View
          style={{
            paddingHorizontal: 8,
            paddingVertical: 2.5,
            borderRadius: 99,
            backgroundColor:
              card.deltaTone === 'expense'
                ? 'rgba(255,90,95,0.14)'
                : card.deltaTone === 'income'
                  ? 'rgba(47,191,113,0.14)'
                  : t.fill,
          }}
        >
          <Text
            style={{
              fontSize: 10.5,
              fontWeight: '700',
              color:
                card.deltaTone === 'expense'
                  ? expenseColor
                  : card.deltaTone === 'income'
                    ? incomeColor
                    : t.text2,
              fontVariant: ['tabular-nums'],
            }}
          >
            {card.deltaText}
          </Text>
        </View>
      </View>

      <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
        <View style={{ flex: 1, backgroundColor: t.fill, borderRadius: 12, padding: 9 }}>
          <Text style={{ fontSize: 10.5, color: t.text3 }}>{card.currentMonthLabel}支出</Text>
          <Text
            style={{
              fontSize: 15,
              fontWeight: '700',
              color: t.text,
              marginTop: 2,
              fontVariant: ['tabular-nums'],
            }}
          >
            {card.currentExpenseText}
          </Text>
        </View>
        <View style={{ flex: 1, backgroundColor: t.fill, borderRadius: 12, padding: 9 }}>
          <Text style={{ fontSize: 10.5, color: t.text3 }}>{card.prevMonthLabel}支出</Text>
          <Text
            style={{
              fontSize: 15,
              fontWeight: '700',
              color: t.text2,
              marginTop: 2,
              fontVariant: ['tabular-nums'],
            }}
          >
            {card.prevExpenseText}
          </Text>
        </View>
      </View>

      {card.categoryDiffs.length > 0 ? (
        <View style={{ marginTop: 11, gap: 7 }}>
          <Text style={{ fontSize: 11, color: t.text3 }}>变动最明显大类</Text>
          {card.categoryDiffs.map((d) => (
            <View key={d.label} style={{ gap: 3 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 12, fontWeight: '600', color: t.text }}>{d.label}</Text>
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: '700',
                    color: d.increase ? expenseColor : incomeColor,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {d.deltaText}
                </Text>
              </View>
              <AnimatedFillBar
                ratio={d.ratio}
                color={d.increase ? expenseColor : incomeColor}
                trackColor={t.fill}
                height={4.5}
                animateKey={`mc-${d.label}-${d.deltaText}`}
                animated={animated}
              />
            </View>
          ))}
        </View>
      ) : null}

      {card.suspectedRecurring.length > 0 ? (
        <View style={{ marginTop: 12 }}>
          <Text style={{ fontSize: 11, color: t.text3, marginBottom: 5 }}>
            发现疑似固定扣费（连续多月同日近同额）
          </Text>
          {card.suspectedRecurring.map((s) => (
            <View
              key={s.merchant}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                backgroundColor: t.fill,
                borderRadius: 11,
                paddingHorizontal: 10,
                paddingVertical: 8,
                marginBottom: 6,
                gap: 8,
              }}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={{ fontSize: 12.5, fontWeight: '600', color: t.text }}>
                  {s.merchant} · {s.amountText}
                </Text>
                <Text style={{ fontSize: 10.5, color: t.text3, marginTop: 1 }}>
                  约每月 {s.dayOfMonth} 日 · 已连续出现 {s.monthsCount} 个月
                </Text>
              </View>
              {s.converted ? (
                <Text style={{ fontSize: 11, fontWeight: '600', color: incomeColor }}>已设周期 ✓</Text>
              ) : (
                <SpringPressable onPress={() => onConvertRecurring(s)} scaleTo={0.94}>
                  <View
                    style={{
                      paddingHorizontal: 9,
                      paddingVertical: 4.5,
                      borderRadius: 99,
                      backgroundColor: t.accent + '18',
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '600', color: t.accent }}>
                      设为周期
                    </Text>
                  </View>
                </SpringPressable>
              )}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex1: { flex: 1 },
  flex1Min0: { flex: 1, minWidth: 0 },
  header: {
    paddingHorizontal: 20,
    paddingBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerAvatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontSize: 18, fontWeight: '700' },
  headerStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 1,
  },
  offlineDot: { width: 6, height: 6, borderRadius: 3 },
  headerStatusText: { fontSize: 11 },
  newChatBtn: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 14,
    flexGrow: 1,
  },
  welcomeWrap: { paddingTop: 8, gap: 14 },
  welcomeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 14,
  },
  welcomeIconBox: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  welcomeTitle: { fontSize: 16, fontWeight: '700', flex: 1 },
  quickGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  quickGridCell: { width: '48.5%' },
  quickCard: {
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 15,
    borderWidth: 0.5,
  },
  quickCardTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  quickCardIcon: {
    width: 24,
    height: 24,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickCardLabel: { fontSize: 12.5, fontWeight: '600', flex: 1 },
  quickCardDesc: { fontSize: 10.5, lineHeight: 15, marginTop: 6 },
  historyHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  historyTitle: { fontSize: 13, fontWeight: '700', marginLeft: 6, flex: 1 },
  historyClearText: { fontSize: 12 },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    gap: 10,
  },
  historyRowTitle: { fontSize: 13.5, fontWeight: '500' },
  historyRowMeta: { fontSize: 11, marginTop: 2 },
  historyDeleteBtn: { padding: 4 },
  historyExpandBtn: { paddingTop: 8, alignItems: 'center' },
  historyExpandRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  historyExpandText: { fontSize: 12, fontWeight: '600' },
  userMsgWrap: { alignSelf: 'flex-end', maxWidth: '82%', marginBottom: 10 },
  userBubble: {
    borderRadius: 18,
    borderBottomRightRadius: 6,
    paddingHorizontal: 13,
    paddingVertical: 9,
  },
  userBubbleText: { fontSize: 14, lineHeight: 20, color: '#fff', fontWeight: '500' },
  assistantMsgWrap: { alignSelf: 'flex-start', width: '94%', marginBottom: 12 },
  cardDivider: { marginVertical: 9 },
  thinkingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 2 },
  thinkingText: { fontSize: 12.5 },
  assistantText: { fontSize: 13.5, lineHeight: 20 },
  copyToastWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 20,
  },
  copyToastPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(20, 28, 25, 0.90)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 99,
  },
  copyToastText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
  composerWrap: {
    paddingHorizontal: 16,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  quickBarContent: { gap: 6, paddingBottom: 8 },
  quickPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 99,
  },
  quickPillText: { fontSize: 11.5, fontWeight: '500' },
  composerBox: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    borderRadius: 23,
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 5,
    minHeight: 44,
  },
  composerInput: {
    flex: 1,
    fontSize: 14,
    lineHeight: 18,
    minHeight: 34,
    maxHeight: 92,
    paddingTop: Platform.OS === 'ios' ? 8 : 6,
    paddingBottom: Platform.OS === 'ios' ? 8 : 6,
    textAlignVertical: 'center',
  },
  composerActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  composerActionBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  composerVoiceBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  thoughtWrap: {
    marginBottom: 8,
  },
  thoughtToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    paddingVertical: 2,
  },
  thoughtToggleText: {
    fontSize: 12,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  thoughtBox: {
    marginTop: 6,
    borderLeftWidth: 2,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  thoughtBodyText: {
    fontSize: 12,
    lineHeight: 18,
  },
  ctxBackdrop: {
    flex: 1,
  },
  ctxMenuWrap: {
    position: 'absolute',
    width: 176,
    borderRadius: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.14,
    shadowRadius: 24,
    elevation: 12,
  },
  ctxMenuClip: {
    borderRadius: 20,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
  },
  ctxMenuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    height: 46,
  },
  ctxMenuLabel: {
    fontSize: 15,
    fontWeight: '500',
  },
  selectBackdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 22,
  },
  selectCard: {
    width: '100%',
    maxWidth: 380,
    maxHeight: '72%',
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
  },
  selectHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  selectHint: {
    fontSize: 11.5,
    marginBottom: 10,
  },
  selectScroll: {
    maxHeight: 340,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  selectTextInput: {
    fontSize: 14.5,
    lineHeight: 22,
    padding: 0,
  },
  selectFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 12,
  },
  selectCopyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 99,
  },
});

// ============================================================
// 毛玻璃长按悬浮菜单 + 自由划词选择浮层
// ============================================================

const MessageContextMenu = React.memo(function MessageContextMenu({
  menu,
  insetsTop,
  insetsBottom,
  onClose,
  onEdit,
  onCopy,
  onSelectText,
  onShare,
}: {
  menu: MessageMenuState | null;
  insetsTop: number;
  insetsBottom: number;
  onClose: () => void;
  onEdit: (text: string) => void;
  onCopy: (text: string) => void;
  onSelectText: (text: string) => void;
  onShare: (text: string) => void;
}) {
  const t = useTheme();
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!menu) return;
    anim.setValue(0);
    Animated.timing(anim, {
      toValue: 1,
      duration: 170,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
    return () => anim.stopAnimation();
  }, [menu, anim]);

  if (!menu) return null;

  const items: Array<{
    key: string;
    icon: string;
    label: string;
    onPress: () => void;
  }> =
    menu.role === 'user'
      ? [
          { key: 'edit', icon: 'create-outline', label: '修改', onPress: () => onEdit(menu.text) },
          { key: 'copy', icon: 'copy-outline', label: '复制', onPress: () => onCopy(menu.text) },
          {
            key: 'select',
            icon: 'scan-outline',
            label: '选择文本',
            onPress: () => onSelectText(menu.text),
          },
          {
            key: 'share',
            icon: 'arrow-redo-outline',
            label: '分享',
            onPress: () => onShare(menu.text),
          },
        ]
      : [
          { key: 'copy', icon: 'copy-outline', label: '复制', onPress: () => onCopy(menu.text) },
          {
            key: 'select',
            icon: 'scan-outline',
            label: '选择文本',
            onPress: () => onSelectText(menu.text),
          },
          {
            key: 'share',
            icon: 'arrow-redo-outline',
            label: '分享',
            onPress: () => onShare(menu.text),
          },
        ];

  const win = Dimensions.get('window');
  const menuW = 176;
  const menuH = items.length * 46 + 4;
  const padX = 16;
  const rawLeft =
    menu.role === 'user'
      ? menu.anchor.x + menu.anchor.width - menuW
      : menu.anchor.x;
  const left = Math.max(padX, Math.min(win.width - menuW - padX, rawLeft));

  const minTop = insetsTop + 14;
  const maxTop = win.height - insetsBottom - menuH - 20;
  const preferAbove = menu.anchor.y - menuH - 10;
  const preferBelow = menu.anchor.y + menu.anchor.height + 10;
  let top: number;
  if (preferAbove >= minTop) {
    top = Math.min(maxTop, preferAbove);
  } else if (preferBelow <= maxTop) {
    top = Math.max(minTop, preferBelow);
  } else if (typeof menu.anchor.touchY === 'number') {
    // 气泡过高撑满屏幕时，贴近长按落点上方弹出
    top = Math.max(minTop, Math.min(maxTop, menu.anchor.touchY - menuH - 16));
  } else {
    top = Math.max(minTop, Math.min(maxTop, preferBelow));
  }

  const scale = anim.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] });
  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [6, 0] });

  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose}>
      <View
        style={[
          styles.ctxBackdrop,
          { backgroundColor: t.isDark ? 'rgba(0,0,0,0.22)' : 'rgba(0,0,0,0.06)' },
        ]}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <Animated.View
          style={[
            styles.ctxMenuWrap,
            {
              left,
              top,
              opacity: anim,
              transform: [{ translateY }, { scale }],
            },
          ]}
        >
          <View
            style={[
              styles.ctxMenuClip,
              {
                borderColor: t.isDark ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.78)',
                backgroundColor: t.isDark
                  ? 'rgba(34,34,38,0.86)'
                  : 'rgba(255,255,255,0.84)',
              },
            ]}
          >
            {Platform.OS === 'ios' ? (
              <BlurView
                intensity={70}
                tint={t.isDark ? 'dark' : 'light'}
                style={StyleSheet.absoluteFill}
              />
            ) : null}
            {items.map((item, idx) => (
              <View key={item.key}>
                {idx > 0 ? (
                  <View
                    style={{
                      height: StyleSheet.hairlineWidth,
                      backgroundColor: t.isDark
                        ? 'rgba(255,255,255,0.10)'
                        : 'rgba(0,0,0,0.06)',
                      marginHorizontal: 14,
                    }}
                  />
                ) : null}
                <Pressable
                  onPress={item.onPress}
                  style={({ pressed }) => [
                    styles.ctxMenuItem,
                    pressed
                      ? {
                          backgroundColor: t.isDark
                            ? 'rgba(255,255,255,0.08)'
                            : 'rgba(0,0,0,0.05)',
                        }
                      : null,
                  ]}
                >
                  <Ionicons name={item.icon as any} size={18} color={t.text} />
                  <Text style={[styles.ctxMenuLabel, { color: t.text }]}>{item.label}</Text>
                </Pressable>
              </View>
            ))}
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
});

const SelectTextModal = React.memo(function SelectTextModal({
  text,
  onClose,
  onCopyAll,
}: {
  text: string | null;
  onClose: () => void;
  onCopyAll: (text: string) => void;
}) {
  const t = useTheme();
  if (!text) return null;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View
        style={[
          styles.selectBackdrop,
          { backgroundColor: t.isDark ? 'rgba(0,0,0,0.56)' : 'rgba(0,0,0,0.28)' },
        ]}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View
          style={[
            styles.selectCard,
            { backgroundColor: t.surface, borderColor: t.cardBorder },
          ]}
        >
          <View style={styles.selectHeader}>
            <Text style={{ fontSize: 15.5, fontWeight: '700', color: t.text }}>选择文本</Text>
            <SpringPressable onPress={onClose} hitSlop={10} scaleTo={0.9}>
              <Ionicons name="close" size={20} color={t.text3} />
            </SpringPressable>
          </View>
          <Text style={[styles.selectHint, { color: t.text3 }]}>
            长按下方文字即可自由拖选需要的部分
          </Text>
          <ScrollView
            style={[styles.selectScroll, { backgroundColor: t.fill }]}
            showsVerticalScrollIndicator={false}
          >
            {Platform.OS === 'ios' ? (
              <TextInput
                value={text}
                editable={false}
                multiline
                scrollEnabled={false}
                style={[styles.selectTextInput, { color: t.text }]}
              />
            ) : (
              <Text selectable style={[styles.selectTextInput, { color: t.text }]}>
                {text}
              </Text>
            )}
          </ScrollView>
          <View style={styles.selectFooter}>
            <SpringPressable onPress={() => onCopyAll(text)} scaleTo={0.95}>
              <View style={[styles.selectCopyBtn, { backgroundColor: t.accent }]}>
                <Ionicons name="copy-outline" size={14} color="#fff" />
                <Text style={{ fontSize: 13, fontWeight: '600', color: '#fff' }}>复制全文</Text>
              </View>
            </SpringPressable>
          </View>
        </View>
      </View>
    </Modal>
  );
});
