import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  Keyboard,
  Linking,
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
import { GlassCard, Hairline } from '../components/Glass';
import { FadeSlideIn, SlideFadeView, SpringPressable } from '../components/Motion';
import { CategoryRowPicker } from '../components/CategoryPicker';
import { AccountAvatar } from '../components/AccountAvatar';
import { accountLabel } from '../accountLabel';
import { parseSentence } from '../parser';
import { formatRelativeDateTimeLabel } from '../parseRules';
import { classify } from '../engine';
import { accountUsage, categoryUsage } from '../usage';
import { Account, Category, CategoryKind, Direction, TxnStatus } from '../types';
import {
  cancelVoiceRecognition,
  normalizeSpokenAccountingText,
  startVoiceRecognition,
  stopVoiceRecognition,
} from '../nativeSpeech';
import { CategoryHint, suggestCategoryHintWithAi } from '../ai/smartClassify';

/** 大类的口语别名：一句话里出现这些词，就选对应大类或子分类 */
const ROOT_ALIASES: Array<{ words: string[]; root: string; leaf?: string; kind?: CategoryKind }> = [
  { words: ['吃饭', '吃早饭', '吃午饭', '吃晚饭', '早饭', '早餐', '午饭', '午餐', '晚饭', '晚餐', '包子', '豆浆', '油条', '聚餐', '下馆子', '外卖', '夜宵', '宵夜', '奶茶', '咖啡', '下午茶', '喝水', '买水', '水果', '零食', '火锅', '烧烤', '吃面', '肯德基', '麦当劳', '瑞幸', '星巴克', '蜜雪', '一点点'], root: '餐饮', kind: 'expense' },
  { words: ['买东西', '买衣服', '衣服', '网购', '超市', '逛超市', '商场', '日用品', '淘宝', '拼多多', '买菜'], root: '购物', kind: 'expense' },
  { words: ['打车', '坐车', '地铁', '公交', '骑车', '出行', '加油', '停车', '过路费', '洗车', '修车', '高铁', '机票'], root: '交通', kind: 'expense' },
  { words: ['房租', '租房', '水费', '电费', '物业', '水电费', '话费', '流量', '宽带', '快递'], root: '住房', kind: 'expense' },
  { words: ['电影', '看电影', '游戏', '唱歌', '旅游', '健身', '露营', '剧本杀'], root: '休闲娱乐', kind: 'expense' },
  { words: ['看病', '买药', '医院', '体检', '挂号'], root: '医疗健康', kind: 'expense' },
  { words: ['学费', '报班', '培训', '考试报名', '买书'], root: '教育', kind: 'expense' },
  { words: ['宠物', '猫粮', '狗粮', '铲屎'], root: '宠物', kind: 'expense' },
  { words: ['发红包', '红包', '份子钱', '随礼', '请客', '转了', '转账给', '转给'], root: '资金往来', kind: 'expense' },
  { words: ['工资', '薪水', '发薪', '奖金', '绩效', '津贴', '补贴'], root: '职业收入', kind: 'income' },
  { words: ['送外卖', '跑外卖', '跑单', '兼职', '副业', '摆摊', '代驾', '提现'], root: '职业收入', leaf: '副业兼职', kind: 'income' },
  { words: ['卖出', '卖掉', '卖了', '卖给', '卖出去', '卖货', '转卖', '倒卖', '出售', '售出', '出闲置', '出掉', '出了个', '回血', '二手', '闲置', '卖废品', '卖书', '卖旧'], root: '经营收入', leaf: '旧物出售', kind: 'income' },
  { words: ['理财', '基金', '股票', '存款', '利息', '分红', '收益'], root: '保险理财' },
];

const VOICE_WEIGHTS = [0.55, 0.9, 1, 0.8, 0.5] as const;

export const AddScreen = React.memo(function AddScreen({
  onClose,
  initialAccountId,
  initialDate,
  initialDirection,
  scrollOffsetRef,
}: {
  onClose: () => void;
  initialAccountId?: string;
  initialDate?: number;
  initialDirection?: Direction;
  scrollOffsetRef?: React.MutableRefObject<number>;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { state, addTxn, transfer, recordParseRuleHits } = useStore();

  const amountRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  const [amountText, setAmountText] = useState('');
  const [inputText, setInputText] = useState('');
  const [customName, setCustomName] = useState('');
  const [categoryId, setCategoryId] = useState<string | undefined>(undefined);
  const [accountId, setAccountId] = useState<string | undefined>(initialAccountId);
  const [toAccountId, setToAccountId] = useState<string | undefined>(undefined);
  const [direction, setDirection] = useState<Direction>(initialDirection ?? 'expense');
  const [txnDate, setTxnDate] = useState<number | undefined>(initialDate);
  const [txnDateLabel, setTxnDateLabel] = useState<string>(() =>
    initialDate ? formatRelativeDateTimeLabel(initialDate, Date.now()) : ''
  );
  const [excludeFromStats, setExcludeFromStats] = useState(false);
  const [reimbursePending, setReimbursePending] = useState(false);

  const [touched, setTouched] = useState(false);
  const amountLocked = useRef(false);
  const accLocked = useRef(false);
  const toAccLocked = useRef(false);
  const dirLocked = useRef(false);
  const dismissedDateRef = useRef<number | undefined>(undefined);
  const baseDirectionRef = useRef<Direction>(initialDirection ?? 'expense');
  const categoryIdRef = useRef<string | undefined>(categoryId);
  categoryIdRef.current = categoryId;
  const accAuto = useRef(false);
  const toAccAuto = useRef(false);
  const catAuto = useRef(false);
  const dirAuto = useRef(false);
  const dateAuto = useRef(false);
  const matchedParseIdsRef = useRef<string[]>([]);
  const [hints, setHints] = useState<string[]>([]);
  const [merchant, setMerchant] = useState('');
  const [voiceState, setVoiceState] = useState<'idle' | 'listening' | 'processing'>('idle');
  const [voiceError, setVoiceError] = useState('');
  const [voiceHadSpeech, setVoiceHadSpeech] = useState(false);
  const voiceLevelAnim = useRef(new Animated.Value(0)).current;
  const voiceGenRef = useRef(0);
  const voiceDeadlineRef = useRef(0);
  const voiceHadSpeechRef = useRef(false);
  const voiceStateRef = useRef(voiceState);
  voiceStateRef.current = voiceState;
  const [amountFocused, setAmountFocused] = useState(false);
  const prevDirRef = useRef<Direction>(initialDirection ?? 'expense');
  const dirSlideRef = useRef<'left' | 'right' | 'up'>('up');
  if (prevDirRef.current !== direction) {
    const order: Record<Direction, number> = { expense: 0, income: 1, transfer: 2 };
    dirSlideRef.current = order[direction] > order[prevDirRef.current] ? 'right' : 'left';
    prevDirRef.current = direction;
  }
  const dirSlide = dirSlideRef.current;
  const swapSpin = useRef(new Animated.Value(0)).current;
  const swapTurnsRef = useRef(0);
  const swapRotate = useMemo(
    () =>
      swapSpin.interpolate({
        inputRange: [0, 1],
        outputRange: ['0deg', '180deg'],
      }),
    [swapSpin]
  );

  const dirAccent =
    direction === 'income' ? incomeColor : direction === 'transfer' ? '#5856D6' : t.accent;

  const handleVoiceAutoFinish = useCallback(() => {
    setVoiceState('processing');
    void stopVoiceRecognition();
  }, []);

  const handleVoiceCancel = useCallback(() => {
    voiceGenRef.current += 1;
    cancelVoiceRecognition();
    setVoiceState('idle');
    voiceLevelAnim.setValue(0);
    setVoiceHadSpeech(false);
  }, [voiceLevelAnim]);

  const kind: CategoryKind = direction === 'income' ? 'income' : 'expense';
  const touchedRef = useRef(touched);
  touchedRef.current = touched;
  const kindRef = useRef(kind);
  kindRef.current = kind;
  const directionRef = useRef(direction);
  directionRef.current = direction;
  const inputTextRef = useRef(inputText);
  inputTextRef.current = inputText;
  const accountIdRef = useRef(accountId);
  accountIdRef.current = accountId;
  const toAccountIdRef = useRef(toAccountId);
  toAccountIdRef.current = toAccountId;
  const savingRef = useRef(false);

  const amount = Number(amountText.replace(',', '.')) || 0;
  // 互转需要金额 > 0 且选好两个不同的账户；普通收支允许不选分类直接保存进待分类队列
  const canSave =
    direction === 'transfer'
      ? amount > 0 && Boolean(accountId) && Boolean(toAccountId) && accountId !== toAccountId
      : amount > 0;
  // 金额位数多时自动降字号，避免顶部输入框显示不全
  const amountFontSize = (() => {
    const digits = amountText.replace(/\D/g, '').length;
    if (digits >= 8) return 34;
    if (digits >= 6) return 38;
    if (digits >= 5) return 42;
    return 46;
  })();

  const selectedCategory = useMemo(
    () => state.categories.find((c) => c.id === categoryId),
    [state.categories, categoryId]
  );

  // 冷门消费本地规则未命中分类时：防抖 480ms 静默推断 1 个轻推荐小类（不抢焦点、不阻塞保存）
  const [aiCatHint, setAiCatHint] = useState<CategoryHint | null>(null);
  const aiHintSignalRef = useRef<{ cancelled: boolean } | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    if (aiHintSignalRef.current) {
      aiHintSignalRef.current.cancelled = true;
      aiHintSignalRef.current = null;
    }
    const probeMerchant = (customName.trim() || merchant.trim()).trim();
    const probeRaw = inputText.trim();
    if (
      direction === 'transfer' ||
      Boolean(categoryId) ||
      touched ||
      (probeMerchant.length < 2 && probeRaw.length < 2)
    ) {
      setAiCatHint(null);
      return;
    }

    const signal = { cancelled: false };
    aiHintSignalRef.current = signal;
    const timer = setTimeout(() => {
      const snap = stateRef.current;
      void suggestCategoryHintWithAi({
        merchant: probeMerchant || probeRaw,
        rawText: probeRaw || undefined,
        direction: kind,
        categories: snap.categories,
        historyTxns: snap.txns,
        allowLlm: true,
        signal,
      })
        .then((hint) => {
          if (!signal.cancelled) setAiCatHint(hint);
        })
        .catch(() => {
          if (!signal.cancelled) setAiCatHint(null);
        });
    }, 480);

    return () => {
      clearTimeout(timer);
      signal.cancelled = true;
      if (aiHintSignalRef.current === signal) aiHintSignalRef.current = null;
    };
  }, [direction, kind, categoryId, touched, customName, merchant, inputText]);

  // 常用优先
  const catUsage = useMemo(() => categoryUsage(state.txns), [state.txns]);
  const accUsage = useMemo(() => accountUsage(state.txns), [state.txns]);
  const sortedAccounts = useMemo(
    () =>
      [...state.accounts].sort((a, b) => {
        // 位置固定：常用优先 + 固定顺序，选中不会把别的账户挤走
        const d = (accUsage.get(b.id) ?? 0) - (accUsage.get(a.id) ?? 0);
        return d !== 0 ? d : a.sortIndex - b.sortIndex;
      }),
    [state.accounts, accUsage]
  );

  const transferToAccounts = useMemo(
    () => sortedAccounts.filter((a) => a.id !== accountId),
    [sortedAccounts, accountId]
  );

  const handleSelectSingleAccount = useCallback((id: string) => {
    accLocked.current = true;
    accAuto.current = false;
    setAccountId((prev) => (prev === id ? undefined : id));
    requestAnimationFrame(() => Keyboard.dismiss());
  }, []);

  const handleSelectTransferFrom = useCallback((id: string) => {
    accLocked.current = true;
    accAuto.current = false;
    setAccountId((prev) => {
      const nextFrom = prev === id ? undefined : id;
      if (nextFrom && nextFrom === toAccountIdRef.current) {
        setToAccountId(undefined);
      }
      return nextFrom;
    });
    requestAnimationFrame(() => Keyboard.dismiss());
  }, []);

  const handleSelectTransferTo = useCallback((id: string) => {
    toAccLocked.current = true;
    toAccAuto.current = false;
    setToAccountId((prev) => (prev === id ? undefined : id));
    requestAnimationFrame(() => Keyboard.dismiss());
  }, []);

  const handleSwapAccounts = useCallback(() => {
    if (!accountIdRef.current && !toAccountIdRef.current) return;
    swapTurnsRef.current += 1;
    Animated.spring(swapSpin, {
      toValue: swapTurnsRef.current,
      damping: 18,
      stiffness: 260,
      mass: 0.75,
      useNativeDriver: true,
    }).start();
    accLocked.current = true;
    toAccLocked.current = true;
    const prevFrom = accountIdRef.current;
    const prevTo = toAccountIdRef.current;
    setAccountId(prevTo);
    setToAccountId(prevFrom);
  }, [swapSpin]);

  const handleSelectCategory = useCallback((c: Category) => {
    setCategoryId(c.id);
    setTouched(true);
    catAuto.current = false;
    requestAnimationFrame(() => Keyboard.dismiss());
  }, []);

  const parseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      savingRef.current = false;
      voiceGenRef.current += 1;
      cancelVoiceRecognition();
      if (parseTimerRef.current) clearTimeout(parseTimerRef.current);
    };
  }, []);

  const runSentenceParse = useCallback((text: string) => {
    if (!text.trim()) {
      matchedParseIdsRef.current = [];
      setHints([]);
      setMerchant('');
      if (!amountLocked.current) setAmountText('');
      if (!accLocked.current && accAuto.current) {
        setAccountId(undefined);
        accAuto.current = false;
      }
      if (!toAccLocked.current && toAccAuto.current) {
        setToAccountId(undefined);
        toAccAuto.current = false;
      }
      if (!touchedRef.current && catAuto.current) {
        setCategoryId(undefined);
        catAuto.current = false;
      }
      if (!dirLocked.current && dirAuto.current) {
        setDirection(baseDirectionRef.current);
        dirAuto.current = false;
      }
      // 句子清空后解除方向/时间手动锁，方便下一句重新自由互通识别
      dirLocked.current = false;
      dismissedDateRef.current = undefined;
      if (dateAuto.current) {
        setTxnDate(undefined);
        setTxnDateLabel('');
        dateAuto.current = false;
      }
      return;
    }

    const nowTs = Date.now();
    let r: ReturnType<typeof parseSentence>;
    try {
      r = parseSentence(
        text,
        state.categories,
        state.accounts,
        kindRef.current,
        nowTs,
        state.parseRules ?? []
      );
      matchedParseIdsRef.current = r.matchedParseRuleIds ?? [];
    } catch (error) {
      console.warn('[bukajizhang] parse failed', error);
      return;
    }

    const wantedDir: Direction =
      !dirLocked.current &&
      (r.direction === 'income' || r.direction === 'expense' || r.direction === 'transfer')
        ? r.direction
        : directionRef.current;
    const wantedKind: CategoryKind = wantedDir === 'income' ? 'income' : 'expense';

    // 实时输入也必须走规则引擎：用户可能刚把「星河理工大学」从教育关掉、
    // 在餐饮里打开，解析器只认关键词会继续落在「学费」。
    const ruleDirection: Direction = wantedDir;
    let auto: ReturnType<typeof classify> | undefined;
    try {
      auto = classify(
        {
          merchant: r.merchant || text,
          note: r.goods ?? '',
          direction: ruleDirection,
          accountId: r.account?.id,
        },
        state.rules,
        state.categories,
        state.accounts
      );
    } catch (error) {
      console.warn('[bukajizhang] add classify failed', error);
    }
    const ruleCategory = auto?.categoryId
      ? state.categories.find((c) => c.id === auto!.categoryId)
      : undefined;
    const ruleAccount = auto?.accountId
      ? state.accounts.find((a) => a.id === auto!.accountId)
      : undefined;

    // 金额：只要用户没手动改过金额，就跟着句子实时更新
    if (r.amount !== undefined && !amountLocked.current) {
      setAmountText(String(r.amount));
    } else if (r.amount === undefined && !amountLocked.current) {
      setAmountText('');
    }

    // 时间：识别出「早上 / 昨晚 / 昨天下午3点」等口语或具体时间时实时同步；
    // 若用户点 × 清掉了某个时间点，只抑制该时间点，改口输入新时间（如改「昨晚」）仍会重新生效
    if (r.date !== undefined) {
      if (dismissedDateRef.current !== r.date) {
        dismissedDateRef.current = undefined;
        setTxnDate(r.date);
        setTxnDateLabel(formatRelativeDateTimeLabel(r.date, nowTs));
        dateAuto.current = true;
      }
    } else if (dateAuto.current) {
      dismissedDateRef.current = undefined;
      setTxnDate(undefined);
      setTxnDateLabel('');
      dateAuto.current = false;
    }

    // 账户：互转时优先填充转出/转入双账户；普通收支填充单账户
    if (r.direction === 'transfer' && (r.transferFrom || r.transferTo || r.account)) {
      const fromAcc = r.transferFrom ?? r.account;
      if (fromAcc && !accLocked.current) {
        setAccountId(fromAcc.id);
        accAuto.current = true;
      }
      if (r.transferTo && !toAccLocked.current) {
        setToAccountId(r.transferTo.id);
        toAccAuto.current = true;
      }
    } else if ((r.account || ruleAccount) && !accLocked.current) {
      setAccountId((r.account ?? ruleAccount)!.id);
      accAuto.current = true;
      if (!toAccLocked.current && toAccAuto.current) {
        setToAccountId(undefined);
        toAccAuto.current = false;
      }
    } else if (!r.account && !ruleAccount && !accLocked.current && accAuto.current) {
      setAccountId(undefined);
      accAuto.current = false;
      if (!toAccLocked.current && toAccAuto.current) {
        setToAccountId(undefined);
        toAccAuto.current = false;
      }
    }

    // 收支方向：句子识别出明确收入/支出/互转且未在当前句手动改过，就自动互通切换
    if (!dirLocked.current) {
      if (r.direction === 'income' || r.direction === 'expense' || r.direction === 'transfer') {
        if (directionRef.current !== r.direction) {
          setDirection(r.direction);
          // 方向自动切换时，如果此前手动选中的分类属于另一边，自动解锁以便重选正确分类
          if (r.direction !== 'transfer' && touchedRef.current) {
            const curCat = state.categories.find((c) => c.id === categoryIdRef.current);
            if (curCat && curCat.kind !== wantedKind) {
              setTouched(false);
              touchedRef.current = false;
            }
          }
        }
        dirAuto.current = true;
      } else if (dirAuto.current) {
        setDirection(baseDirectionRef.current);
        dirAuto.current = false;
      }
    }

    // 分类：用户手动点过就不动（且确保分类与最终收支方向一致）
    if (!touchedRef.current) {
      let nextCat =
        (ruleCategory && ruleCategory.kind === wantedKind ? ruleCategory : undefined) ??
        (r.category && r.category.kind === wantedKind ? r.category : undefined);
      if (!nextCat) {
        const byName = state.categories.find(
          (c) => !c.parentId && c.enabled && c.kind === wantedKind && text.includes(c.name)
        );
        if (byName) {
          nextCat = byName;
        } else {
          const maskedAliasText = text.replace(
            /外卖|小卖部|专卖店|专卖|热卖|特卖|好特卖|贩卖|售卖/g,
            ''
          );
          const alias = ROOT_ALIASES.find(
            (a) =>
              (!a.kind || a.kind === wantedKind) &&
              a.words.some((w) =>
                a.leaf === '旧物出售' ? maskedAliasText.includes(w) : text.includes(w)
              )
          );
          if (alias) {
            if (alias.leaf) {
              nextCat = state.categories.find(
                (c) => c.enabled && c.kind === wantedKind && c.name === alias.leaf
              );
            }
            if (!nextCat) {
              nextCat = state.categories.find(
                (c) => !c.parentId && c.enabled && c.kind === wantedKind && c.name === alias.root
              );
            }
          }
        }
      }

      if (nextCat) {
        setCategoryId(nextCat.id);
        catAuto.current = true;
      } else if (catAuto.current) {
        setCategoryId(undefined);
        catAuto.current = false;
      }
    }

    setMerchant(r.merchant);
    const ruleHit = auto?.matchedRuleId
      ? state.rules.find((x) => x.id === auto!.matchedRuleId)
      : undefined;
    const nextHints = ruleHit?.keyword ? [ruleHit.keyword] : r.hits;
    setHints((prev) =>
      prev.length === nextHints.length && prev.every((h, i) => h === nextHints[i])
        ? prev
        : nextHints
    );
  }, [state.categories, state.accounts, state.rules, state.parseRules]);

  const applySpokenText = useCallback(
    (spoken: string) => {
      const normalized = normalizeSpokenAccountingText(spoken);
      setInputText(normalized);
      if (parseTimerRef.current) {
        clearTimeout(parseTimerRef.current);
        parseTimerRef.current = null;
      }
      runSentenceParse(normalized);
    },
    [runSentenceParse]
  );

  const toggleVoiceInput = useCallback(async () => {
    const curState = voiceStateRef.current;
    if (curState === 'listening') {
      setVoiceState('processing');
      await stopVoiceRecognition();
      return;
    }
    if (curState === 'processing') {
      voiceGenRef.current += 1;
      cancelVoiceRecognition();
      setVoiceState('idle');
      voiceLevelAnim.setValue(0);
      return;
    }

    Keyboard.dismiss();
    setVoiceError('');
    const gen = ++voiceGenRef.current;
    voiceHadSpeechRef.current = false;
    setVoiceHadSpeech(false);
    voiceDeadlineRef.current = Date.now() + 5000;
    setVoiceState('listening');
    voiceLevelAnim.setValue(0.15);

    const res = await startVoiceRecognition({
      locale: 'zh-CN',
      onPartial: (txt) => {
        if (voiceGenRef.current !== gen) return;
        if (txt.trim()) {
          voiceHadSpeechRef.current = true;
          setVoiceHadSpeech(true);
          voiceDeadlineRef.current = Date.now() + 4000;
        }
        applySpokenText(txt);
      },
      onFinal: (txt) => {
        if (voiceGenRef.current !== gen) return;
        if (txt.trim()) {
          applySpokenText(txt);
        }
        setVoiceState('idle');
        voiceLevelAnim.setValue(0);
        setVoiceHadSpeech(false);
      },
      onVolume: (lvl) => {
        if (voiceGenRef.current !== gen) return;
        // 原生驱动 65ms 顺滑插值，0 次 React 重渲染，并与声波脉动解耦避免跨子图原生驱动冲突
        Animated.timing(voiceLevelAnim, {
          toValue: Math.max(0, Math.min(1, lvl)),
          duration: 65,
          useNativeDriver: true,
        }).start();
      },
      onError: (code, msg) => {
        if (voiceGenRef.current !== gen) return;
        setVoiceState('idle');
        voiceLevelAnim.setValue(0);
        setVoiceHadSpeech(false);
        if (code === 'PERMISSION_DENIED') {
          Alert.alert('需要麦克风与语音识别权限', msg, [
            { text: '取消', style: 'cancel' },
            { text: '去设置', onPress: () => Linking.openSettings() },
          ]);
        } else {
          setVoiceError(msg);
        }
      },
      onEnd: () => {
        if (voiceGenRef.current !== gen) return;
        setVoiceState('idle');
        voiceLevelAnim.setValue(0);
        setVoiceHadSpeech(false);
      },
    });

    if (!res.ok) {
      if (voiceGenRef.current !== gen) return;
      setVoiceState('idle');
      voiceLevelAnim.setValue(0);
      setVoiceHadSpeech(false);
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
    // 权限弹窗确认并真正启动收音后，再重置一次 5s 静默倒计时，避免弹窗耗时提前触发自动收起
    if (voiceGenRef.current === gen && !voiceHadSpeechRef.current) {
      voiceDeadlineRef.current = Date.now() + 5000;
    }
  }, [applySpokenText, voiceLevelAnim]);

  const handleTextChange = useCallback(
    (text: string) => {
      setInputText(text);
      if (parseTimerRef.current) {
        clearTimeout(parseTimerRef.current);
        parseTimerRef.current = null;
      }
      if (!text.trim()) {
        runSentenceParse(text);
        return;
      }
      parseTimerRef.current = setTimeout(() => {
        parseTimerRef.current = null;
        runSentenceParse(text);
      }, 90);
    },
    [runSentenceParse]
  );

  const switchDirection = useCallback((d: Direction) => {
    // 已有句子时手动点切换 = 纠正本句方向（锁定）；空输入时切页签 = 改默认方向，不锁死后续一句话互通
    if (inputTextRef.current.trim()) {
      dirLocked.current = true;
    } else {
      dirLocked.current = false;
      baseDirectionRef.current = d;
    }
    dirAuto.current = false;
    setDirection(d);
    if (d === 'transfer') {
      if (toAccountIdRef.current && toAccountIdRef.current === accountIdRef.current) {
        setToAccountId(undefined);
      }
      return;
    }
    const nextKind = d === 'income' ? 'income' : 'expense';
    const curCat = categoryIdRef.current
      ? stateRef.current.categories.find((c) => c.id === categoryIdRef.current)
      : undefined;
    if (curCat && curCat.kind !== nextKind) {
      setCategoryId(undefined);
      setTouched(false);
    }
  }, []);

  function save() {
    if (!canSave || savingRef.current) return;
    savingRef.current = true;
    voiceGenRef.current += 1;
    cancelVoiceRecognition();
    try {
      let liveAmount = amount;
      let liveMerchant = merchant;
      let liveDirection = direction;
      let liveDate = txnDate;
      let liveAccountId = accountId;
      let liveToAccountId = toAccountId;
      let liveCategoryId = categoryId;
      if (parseTimerRef.current) {
        clearTimeout(parseTimerRef.current);
        parseTimerRef.current = null;
        if (inputText.trim()) {
          const quick = parseSentence(
            inputText,
            state.categories,
            state.accounts,
            kindRef.current,
            Date.now(),
            state.parseRules ?? []
          );
          if (!amountLocked.current && quick.amount && quick.amount > 0) {
            liveAmount = quick.amount;
          }
          if (quick.merchant) liveMerchant = quick.merchant;
          if (
            !dirLocked.current &&
            (quick.direction === 'income' ||
              quick.direction === 'expense' ||
              quick.direction === 'transfer')
          ) {
            liveDirection = quick.direction;
          }
          if (quick.date !== undefined && dismissedDateRef.current !== quick.date) {
            liveDate = quick.date;
          } else if (quick.date === undefined && dateAuto.current) {
            liveDate = undefined;
          }
          if (quick.direction === 'transfer' && (quick.transferFrom || quick.transferTo || quick.account)) {
            const fromAcc = quick.transferFrom ?? quick.account;
            if (!accLocked.current && fromAcc) liveAccountId = fromAcc.id;
            if (!toAccLocked.current && quick.transferTo) liveToAccountId = quick.transferTo.id;
          } else if (!accLocked.current && quick.account) {
            liveAccountId = quick.account.id;
          }
          if (!touched && quick.category) {
            liveCategoryId = quick.category.id;
          }
          matchedParseIdsRef.current = quick.matchedParseRuleIds ?? [];
        }
      }

      if (liveDirection === 'transfer') {
        if (!liveAccountId || !liveToAccountId || liveAccountId === liveToAccountId) {
          savingRef.current = false;
          Alert.alert('互转信息不完整', '请选择两个不同的转出与转入账户。');
          return;
        }
        transfer(liveAccountId, liveToAccountId, liveAmount, {
          date: liveDate ?? Date.now(),
          rawText: inputText.trim() || undefined,
          createdAt: Date.now(),
          merchant: customName.trim() || undefined,
        });
        if (matchedParseIdsRef.current.length > 0) {
          recordParseRuleHits(matchedParseIdsRef.current);
        }
        onClose();
        return;
      }

      const liveKind: CategoryKind = liveDirection === 'income' ? 'income' : 'expense';
      if (liveCategoryId) {
        const catObj = state.categories.find((c) => c.id === liveCategoryId);
        if (catObj && catObj.kind !== liveKind) {
          liveCategoryId = undefined;
        }
      }
      const liveCatName = liveCategoryId
        ? state.categories.find((c) => c.id === liveCategoryId)?.name
        : selectedCategory?.name;
      const finalMerchant =
        customName.trim() || liveMerchant || liveCatName || '一笔记录';

    // 自动分类：用本地规则库跑一遍（不联网、不推理）
    const auto = classify(
      { merchant: finalMerchant, note: '', direction: liveDirection, accountId: liveAccountId },
      state.rules,
      state.categories,
      state.accounts
    );

    const autoCatValid =
      auto.categoryId &&
      state.categories.find((c) => c.id === auto.categoryId)?.kind === liveKind
        ? auto.categoryId
        : undefined;
    const finalCategoryId = touched ? liveCategoryId : (autoCatValid ?? liveCategoryId);
    const finalAccountId = liveAccountId ?? auto.accountId;

    // 有规则命中 → auto；没命中 → pending，等用户确认
    const status: TxnStatus = touched
      ? 'confirmed'
      : finalCategoryId && auto.reason === 'rule'
        ? 'auto'
        : 'pending';

      addTxn({
        amount: liveAmount,
        merchant: finalMerchant,
        note: '',
        date: liveDate ?? Date.now(),
        categoryId: finalCategoryId,
        accountId: finalAccountId,
        direction: liveDirection,
        status,
        matchedRuleId: auto.matchedRuleId,
        ...(inputText.trim().length >= 4 ? { rawText: inputText.trim() } : {}),
        ...(excludeFromStats ? { excludeFromStats: true } : {}),
        ...(liveDirection === 'expense' && reimbursePending
          ? { reimburseStatus: 'pending' as const }
          : {}),
      });
      if (matchedParseIdsRef.current.length > 0) {
        recordParseRuleHits(matchedParseIdsRef.current);
      }
      onClose();
    } catch (error) {
      savingRef.current = false;
      console.error('[bukajizhang] save failed', error);
      Alert.alert('保存失败', '数据没有丢失，请再试一次。');
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView
        onScroll={(e) => {
          if (scrollOffsetRef) scrollOffsetRef.current = e.nativeEvent.contentOffset.y;
        }}
        scrollEventThrottle={16}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: 18,
          paddingBottom: Math.max(24, Math.min(insets.bottom, 34) + 16),
        }}
        keyboardShouldPersistTaps="always"
        showsVerticalScrollIndicator={false}
      >
        {/* 顶部：三段弹簧滑块 + 弹性保存按钮 */}
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ width: 72 }}>
            <Text style={{ fontSize: 19, fontWeight: '700', color: t.text }}>记一笔</Text>
          </View>

          <View style={{ flex: 1, alignItems: 'center' }}>
            <AddDirectionSegment
              value={direction}
              accentColor={t.accent}
              onChange={switchDirection}
            />
          </View>

          <View style={{ width: 72, alignItems: 'flex-end' }}>
            <SpringPressable onPress={save} disabled={!canSave} hitSlop={10} scaleTo={0.93}>
              <View
                style={{
                  paddingHorizontal: 15,
                  paddingVertical: 7,
                  borderRadius: 99,
                  backgroundColor: dirAccent,
                  opacity: canSave ? 1 : 0.35,
                }}
              >
                <Text style={{ fontSize: 14, fontWeight: '700', color: '#fff' }}>保存</Text>
              </View>
            </SpringPressable>
          </View>
        </View>

        {/* 金额：¥ 固定在最左侧，金额输入框维持水平居中，聚焦时点亮方向语义浅描边 */}
        <Pressable onPress={() => amountRef.current?.focus()} style={{ marginTop: 14 }}>
          <GlassCard
            radius={22}
            padding={16}
            style={
              amountFocused
                ? {
                    borderWidth: 1,
                    borderColor: dirAccent + '78',
                  }
                : undefined
            }
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                width: '100%',
                paddingHorizontal: 2,
              }}
            >
              <View style={{ width: 26, alignItems: 'flex-start', justifyContent: 'center' }}>
                <Text
                  style={{
                    fontSize: 24,
                    color: t.text3,
                    fontWeight: '500',
                  }}
                >
                  ¥
                </Text>
              </View>
              <TextInput
                ref={amountRef}
                value={amountText}
                onFocus={() => setAmountFocused(true)}
                onBlur={() => setAmountFocused(false)}
                onChangeText={(v) => {
                  setAmountText(v);
                  // 手动碰过金额就锁住，删空也不让句子再填
                  amountLocked.current = true;
                }}
                placeholder="0"
                placeholderTextColor={t.text3}
                keyboardType="decimal-pad"
                maxLength={12}
                numberOfLines={1}
                style={{
                  flex: 1,
                  fontSize: amountFontSize,
                  fontWeight: '700',
                  color:
                    direction === 'income'
                      ? incomeColor
                      : direction === 'transfer'
                        ? '#5856D6'
                        : t.text,
                  letterSpacing: -1.2,
                  textAlign: 'center',
                  fontVariant: ['tabular-nums'],
                  padding: 0,
                }}
              />
              <View style={{ width: 26 }} />
            </View>
          </GlassCard>
        </Pressable>

        {/* 复合输入卡：上栏一句话+语音，下栏自定义名称+不计入/待报销轻量开关 */}
        <GlassCard radius={18} style={{ marginTop: 12 }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              paddingHorizontal: 14,
              paddingVertical: 9,
            }}
          >
            <TextInput
              value={inputText}
              onChangeText={handleTextChange}
              placeholder={direction === 'transfer' ? '一句话互转' : '一句话记账'}
              placeholderTextColor={t.text3}
              style={{ flex: 1, fontSize: 14, color: t.text, paddingVertical: 4 }}
              returnKeyType="done"
            />
            <SpringPressable onPress={toggleVoiceInput} hitSlop={8} scaleTo={0.9}>
              <View
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 16,
                  backgroundColor:
                    voiceState !== 'idle' ? dirAccent : dirAccent + '1E',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Ionicons
                  name={voiceState !== 'idle' ? 'stop' : 'mic'}
                  size={14}
                  color={voiceState !== 'idle' ? '#fff' : dirAccent}
                />
              </View>
            </SpringPressable>
          </View>

          <Hairline style={{ marginHorizontal: 14 }} />

          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              paddingHorizontal: 14,
              paddingVertical: 8,
            }}
          >
            <TextInput
              value={customName}
              onChangeText={setCustomName}
              placeholder={
                direction === 'transfer'
                  ? '账单名称 · 留空则使用默认互转名称'
                  : '账单名称 · 留空则使用所选小类名'
              }
              placeholderTextColor={t.text3}
              maxLength={30}
              returnKeyType="done"
              style={{ flex: 1, minWidth: 0, fontSize: 13, color: t.text, paddingVertical: 3 }}
            />

            {direction !== 'transfer' ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 0 }}>
                <SpringPressable
                  onPress={() => setExcludeFromStats((v) => !v)}
                  hitSlop={4}
                  scaleTo={0.93}
                >
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 3,
                      paddingHorizontal: 7,
                      paddingVertical: 4,
                      borderRadius: 99,
                      backgroundColor: excludeFromStats ? t.accent + '1A' : 'transparent',
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: excludeFromStats ? t.accent + '55' : 'transparent',
                    }}
                  >
                    <Ionicons
                      name={excludeFromStats ? 'eye-off' : 'eye-off-outline'}
                      size={11.5}
                      color={excludeFromStats ? t.accent : t.text3}
                    />
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: excludeFromStats ? '600' : '400',
                        color: excludeFromStats ? t.accent : t.text3,
                      }}
                    >
                      不计入
                    </Text>
                  </View>
                </SpringPressable>

                {direction === 'expense' ? (
                  <SpringPressable
                    onPress={() => setReimbursePending((v) => !v)}
                    hitSlop={4}
                    scaleTo={0.93}
                  >
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 3,
                        paddingHorizontal: 7,
                        paddingVertical: 4,
                        borderRadius: 99,
                        backgroundColor: reimbursePending ? '#FF95001E' : 'transparent',
                        borderWidth: StyleSheet.hairlineWidth,
                        borderColor: reimbursePending ? '#FF950055' : 'transparent',
                      }}
                    >
                      <Ionicons
                        name={reimbursePending ? 'receipt' : 'receipt-outline'}
                        size={11.5}
                        color={reimbursePending ? '#FF9500' : t.text3}
                      />
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: reimbursePending ? '600' : '400',
                          color: reimbursePending ? '#FF9500' : t.text3,
                        }}
                      >
                        待报销
                      </Text>
                    </View>
                  </SpringPressable>
                ) : null}
              </View>
            ) : null}
          </View>
        </GlassCard>

        {voiceState !== 'idle' ? (
          <VoiceStatusBanner
            voiceState={voiceState}
            voiceHadSpeech={voiceHadSpeech}
            dirAccent={dirAccent}
            levelAnim={voiceLevelAnim}
            deadlineRef={voiceDeadlineRef}
            hadSpeechRef={voiceHadSpeechRef}
            onAutoFinish={handleVoiceAutoFinish}
            onCancel={handleVoiceCancel}
            onDone={toggleVoiceInput}
          />
        ) : voiceError ? (
          <Text style={addStyles.voiceErrorText}>{voiceError}</Text>
        ) : null}

        {hints.length > 0 || txnDateLabel ? (
          <FadeSlideIn enabled distance={5} durationMs={180}>
            <View
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: 6,
                marginTop: 8,
                paddingHorizontal: 4,
              }}
            >
              <Ionicons name="sparkles" size={10} color={dirAccent} />
              {txnDateLabel ? (
                <SpringPressable
                  onPress={() => {
                    dismissedDateRef.current = txnDate;
                    dateAuto.current = false;
                    setTxnDate(undefined);
                    setTxnDateLabel('');
                  }}
                  hitSlop={6}
                  scaleTo={0.94}
                >
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 3,
                      backgroundColor: '#34C7591F',
                      paddingHorizontal: 8,
                      paddingVertical: 2.5,
                      borderRadius: 99,
                    }}
                  >
                    <Ionicons name="time-outline" size={10.5} color="#249A48" />
                    <Text style={{ fontSize: 10, fontWeight: '600', color: '#249A48' }}>
                      {txnDateLabel}
                    </Text>
                    <Ionicons name="close" size={10} color="#249A48" />
                  </View>
                </SpringPressable>
              ) : null}
              {hints.map((h) => (
                <View
                  key={h}
                  style={{
                    backgroundColor: dirAccent + '1F',
                    paddingHorizontal: 7,
                    paddingVertical: 2,
                    borderRadius: 99,
                  }}
                >
                  <Text style={{ fontSize: 10, fontWeight: '500', color: dirAccent }}>{h}</Text>
                </View>
              ))}
            </View>
          </FadeSlideIn>
        ) : null}

        <SlideFadeView triggerKey={direction} direction={dirSlide} distance={14}>
        {direction === 'transfer' ? (
          <GlassCard radius={20} padding={14} style={addStyles.mt12}>
            <View style={addStyles.transferHeader}>
              <Text style={[addStyles.transferLabel, { color: t.text2 }]}>转出账户</Text>
              <SpringPressable onPress={handleSwapAccounts} hitSlop={8} scaleTo={0.93}>
                <View style={[addStyles.swapBtn, { backgroundColor: t.fill }]}>
                  <Animated.View style={{ transform: [{ rotate: swapRotate }] }}>
                    <Ionicons name="swap-vertical" size={12} color={t.text2} />
                  </Animated.View>
                  <Text style={[addStyles.swapText, { color: t.text2 }]}>互换</Text>
                </View>
              </SpringPressable>
            </View>
            <AddAccountRow
              accounts={sortedAccounts}
              selectedId={accountId}
              activeBg="#5856D6"
              onToggle={handleSelectTransferFrom}
            />

            <Hairline style={addStyles.my12} />

            <Text style={[addStyles.transferLabel, addStyles.mb8, { color: t.text2 }]}>
              转入账户
            </Text>
            {sortedAccounts.length < 2 ? (
              <Text style={[addStyles.emptyTransferText, { color: t.text3 }]}>
                需至少添加 2 个账户才能进行互转
              </Text>
            ) : (
              <AddAccountRow
                accounts={transferToAccounts}
                selectedId={toAccountId}
                activeBg="#5856D6"
                onToggle={handleSelectTransferTo}
              />
            )}

            <Text style={[addStyles.transferTip, { color: t.text3 }]}>
              互转会同步扣减转出账户并增加转入账户余额，不计入本月收支。
            </Text>
          </GlassCard>
        ) : (
          <>
            {/* 账户（在分类上面）*/}
            <View style={addStyles.h10} />
            <AddAccountRow
              accounts={sortedAccounts}
              selectedId={accountId}
              activeBg={dirAccent}
              autoScroll
              onToggle={handleSelectSingleAccount}
            />

            {/* 分类：紧凑多列 */}
            <GlassCard radius={20} padding={14} style={addStyles.mt10}>
              {aiCatHint && !categoryId ? (
                <FadeSlideIn enabled distance={5} durationMs={200} style={{ marginBottom: 10 }}>
                  <SpringPressable
                    scaleTo={0.97}
                    onPress={() => {
                      const cat = state.categories.find((c) => c.id === aiCatHint.categoryId);
                      if (cat) handleSelectCategory(cat);
                      setAiCatHint(null);
                    }}
                  >
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        paddingHorizontal: 11,
                        paddingVertical: 7.5,
                        borderRadius: 12,
                        backgroundColor: aiCatHint.source === 'ai' ? '#AF52DE16' : t.accent + '14',
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, minWidth: 0 }}>
                        <Ionicons
                          name="sparkles"
                          size={12.5}
                          color={aiCatHint.source === 'ai' ? '#AF52DE' : t.accent}
                        />
                        <Text
                          numberOfLines={1}
                          style={{
                            fontSize: 12,
                            fontWeight: '600',
                            color: aiCatHint.source === 'ai' ? '#AF52DE' : t.accent,
                            flexShrink: 1,
                          }}
                        >
                          {aiCatHint.source === 'ai' ? 'AI 猜：' : '习惯推荐：'}
                          {aiCatHint.categoryPath}
                        </Text>
                      </View>
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: '600',
                          color: aiCatHint.source === 'ai' ? '#AF52DE' : t.accent,
                        }}
                      >
                        点此选用
                      </Text>
                    </View>
                  </SpringPressable>
                </FadeSlideIn>
              ) : null}
              <ScrollView
                style={{ maxHeight: 290 }}
                showsVerticalScrollIndicator={false}
                nestedScrollEnabled
                keyboardShouldPersistTaps="always"
              >
                <CategoryRowPicker
                  categories={state.categories}
                  kind={kind}
                  usage={catUsage}
                  selectedId={categoryId}
                  onSelect={handleSelectCategory}
                />
              </ScrollView>
            </GlassCard>
          </>
        )}
        </SlideFadeView>

      </ScrollView>
    </View>
  );
});

/** 记忆化账户横向选择条：金额/句子/名称打字期间 0 重渲染 */
const AddAccountRow = React.memo(function AddAccountRow({
  accounts,
  selectedId,
  activeBg,
  autoScroll = false,
  onToggle,
}: {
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
    <ScrollView
      ref={autoScroll ? scrollRef : undefined}
      horizontal
      keyboardShouldPersistTaps="always"
      showsHorizontalScrollIndicator={false}
    >
      <View style={addStyles.accRow}>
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
                <View style={[addStyles.accChip, { backgroundColor: on ? activeBg : t.fill }]}>
                  <AccountAvatar account={a} color={t.text2} size={18} />
                  <Text
                    style={[
                      addStyles.accChipText,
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
  );
});

/** 独立语音聆听状态条：隔离 250ms 静默倒计时，不连带 AddScreen 整页刷新 */
const VoiceStatusBanner = React.memo(function VoiceStatusBanner({
  voiceState,
  voiceHadSpeech,
  dirAccent,
  levelAnim,
  deadlineRef,
  hadSpeechRef,
  onAutoFinish,
  onCancel,
  onDone,
}: {
  voiceState: 'listening' | 'processing';
  voiceHadSpeech: boolean;
  dirAccent: string;
  levelAnim: Animated.Value;
  deadlineRef: React.MutableRefObject<number>;
  hadSpeechRef: React.MutableRefObject<boolean>;
  onAutoFinish: () => void;
  onCancel: () => void;
  onDone: () => void;
}) {
  const t = useTheme();
  const [countdown, setCountdown] = useState(() =>
    Math.max(0, Math.ceil((deadlineRef.current - Date.now()) / 1000))
  );

  useEffect(() => {
    if (voiceState === 'processing') {
      const guard = setTimeout(() => {
        onCancel();
      }, 3000);
      return () => clearTimeout(guard);
    }
    let timer: ReturnType<typeof setInterval> | null = null;
    const tick = () => {
      const remMs = deadlineRef.current - Date.now();
      const remSec = Math.max(0, Math.ceil(remMs / 1000));
      setCountdown((prev) => (prev === remSec ? prev : remSec));
      if (remMs <= 0) {
        if (timer) {
          clearInterval(timer);
          timer = null;
        }
        if (hadSpeechRef.current) onAutoFinish();
        else onCancel();
      }
    };
    tick();
    if (deadlineRef.current - Date.now() > 0) {
      timer = setInterval(tick, 250);
    }
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [voiceState, deadlineRef, hadSpeechRef, onAutoFinish, onCancel]);

  return (
    <FadeSlideIn enabled distance={6} durationMs={200} style={addStyles.mt8}>
      <GlassCard radius={14}>
        <View style={addStyles.voiceBannerRow}>
          <VoiceWaveBars
            color={dirAccent}
            levelAnim={levelAnim}
            active={voiceState === 'listening'}
          />
          <Text numberOfLines={1} style={[addStyles.voiceBannerText, { color: t.text2 }]}>
            {voiceState === 'processing'
              ? '正在完成最后识别…'
              : voiceHadSpeech
                ? `正在聆听 · 停顿 ${countdown}s 自动完成`
                : `正在聆听 · ${countdown}s 无声自动收起`}
          </Text>
          <SpringPressable onPress={onCancel} hitSlop={6} scaleTo={0.93}>
            <Text style={[addStyles.voiceCancelText, { color: t.text3 }]}>取消</Text>
          </SpringPressable>
          <SpringPressable onPress={onDone} hitSlop={6} scaleTo={0.93}>
            <View style={[addStyles.voiceDoneBtn, { backgroundColor: dirAccent }]}>
              <Text style={addStyles.voiceDoneText}>完成</Text>
            </View>
          </SpringPressable>
        </View>
      </GlassCard>
    </FadeSlideIn>
  );
});

/** 语音聆听柔和 5 柱声波（100% 原生 GPU scaleY 合成，音量回调 0 React 重渲染、0 布局重算） */
const VoiceWaveBars = React.memo(function VoiceWaveBars({
  color,
  levelAnim,
  active,
}: {
  color: string;
  levelAnim: Animated.Value;
  active: boolean;
}) {
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!active) {
      pulse.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 520,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 520,
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [active, pulse]);

  // 外层 levelScale（长生命周期）与内层 pulseScale（随挂载重建）分属独立原生驱动子图，避免 Animated.multiply 多次启停冲突
  const levelScales = useMemo(
    () =>
      VOICE_WEIGHTS.map((w) =>
        levelAnim.interpolate({
          inputRange: [0, 1],
          outputRange: [6 / 18, (6 + 12 * w) / 18],
          extrapolate: 'clamp',
        })
      ),
    [levelAnim]
  );

  const pulseScales = useMemo(
    () =>
      VOICE_WEIGHTS.map((_, idx) => {
        const odd = idx % 2 === 1;
        return pulse.interpolate({
          inputRange: [0, 1],
          outputRange: odd ? [0.72, 1.12] : [1.08, 0.72],
        });
      }),
    [pulse]
  );

  return (
    <View style={addStyles.waveRow}>
      {VOICE_WEIGHTS.map((_, idx) => (
        <Animated.View
          key={idx}
          style={[addStyles.waveBarOuter, { transform: [{ scaleY: levelScales[idx] }] }]}
        >
          <Animated.View
            style={[
              addStyles.waveBar,
              { backgroundColor: color, transform: [{ scaleY: pulseScales[idx] }] },
            ]}
          />
        </Animated.View>
      ))}
    </View>
  );
});

/** 记一笔顶部三段弹簧滑块（支出 / 收入 / 互转） */
const AddDirectionSegment = React.memo(function AddDirectionSegment({
  value,
  accentColor,
  onChange,
}: {
  value: Direction;
  accentColor: string;
  onChange: (d: Direction) => void;
}) {
  const t = useTheme();
  const items = useMemo<Array<{ key: Direction; label: string; color: string }>>(
    () => [
      { key: 'expense', label: '支出', color: accentColor },
      { key: 'income', label: '收入', color: incomeColor },
      { key: 'transfer', label: '互转', color: '#5856D6' },
    ],
    [accentColor]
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
        inputRange: [0, 1, 2],
        outputRange: [0, segW, segW * 2],
      }),
    [slide, segW]
  );

  return (
    <View
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        if (w > 0 && Math.abs(w - barW) > 0.5) setBarW(w);
      }}
      style={[addStyles.segTrack, { backgroundColor: t.fill }]}
    >
      {segW > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            addStyles.segThumb,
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
          <Pressable key={item.key} onPress={() => onChange(item.key)} style={addStyles.segBtn}>
            <View
              style={[
                addStyles.segBtnInner,
                { backgroundColor: segW === 0 && on ? item.color : 'transparent' },
              ]}
            >
              <Text
                style={[
                  addStyles.segLabel,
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

const addStyles = StyleSheet.create({
  mt8: { marginTop: 8 },
  mt10: { marginTop: 10 },
  mt12: { marginTop: 12 },
  my12: { marginVertical: 12 },
  mb8: { marginBottom: 8 },
  h10: { height: 10 },
  voiceErrorText: { fontSize: 11.5, color: '#FF3B30', marginTop: 6, paddingHorizontal: 4 },
  voiceBannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  voiceBannerText: { flex: 1, fontSize: 12 },
  voiceCancelText: { fontSize: 12 },
  voiceDoneBtn: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 99 },
  voiceDoneText: { fontSize: 11.5, fontWeight: '600', color: '#fff' },
  waveRow: { flexDirection: 'row', alignItems: 'center', gap: 2.5, height: 18 },
  waveBarOuter: { width: 3, height: 18, alignItems: 'center', justifyContent: 'center' },
  waveBar: { width: 3, height: 18, borderRadius: 1.5 },
  transferHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  transferLabel: { fontSize: 12.5, fontWeight: '600' },
  swapBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 99,
  },
  swapText: { fontSize: 11, fontWeight: '600' },
  emptyTransferText: { fontSize: 12, paddingVertical: 6 },
  transferTip: { fontSize: 11, marginTop: 10 },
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
    width: 164,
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
