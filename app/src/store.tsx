import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState as RNAppState, Pressable, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  Account,
  AccountGroup,
  AiSettings,
  AppState,
  AutoNotifySettings,
  AutoSweepRule,
  Category,
  CategoryKind,
  Direction,
  ParseEvolutionJob,
  ParseProposal,
  ParseRule,
  PrivacyLockSettings,
  Proposal,
  RecurringBill,
  ReimburseStatus,
  Rule,
  ThemeSettings,
  Txn,
  TxnStatus,
  uid,
} from './types';
import {
  ACC_SEEDS,
  buildAccountSeedRulesForAccounts,
  buildSeedState,
  matchAccountForSeedTarget,
  SEED_VERSION,
} from './seed';
import { DEFAULT_ACCENT, DEFAULT_BG } from './theme';
import { proposeFromCorrection, reclassifyWithRule, ruleFromProposal } from './learn';
import { analyzeAutoText } from './autoCore';
import { diagnoseParseRuleWithAi } from './ai/parseAdvisor';
import { getLocalLlmStatus, setActiveLlmModel, stopLocalLlmCompletion } from './ai/localLlm';
import { applyAccountIconFix, applyIconOnly } from './accountIcons';
import { upgradeDefaultCategoryIcons } from './categoryIcons';
import { LOCAL_IMAGE_PREFIX, migrateLegacyImageUri } from './localImages';
import { GROUP_META, guessGroup, normalizeBankKey } from './accountGroups';
import { isVipPromoActive } from './vip';
import {
  applyTxnDelta,
  applyTxnsDeltaBatch,
  roundMoney,
  sanitizePositiveAmount,
  txnAccountDelta,
} from './domain/ledger';
import {
  collectDueRecurringTxns,
  computeNextRunAt,
  normalizeRecurringTime,
  recurringRunKey,
} from './domain/recurring';

/** 改版本号 = 旧数据作废，重新写种子。数据结构改动时必须升版本。 */
const STORAGE_KEY = 'ledger.state.v7';
/** 上一次启动/切后台时的快照：主存储损坏时兜底，不会直接退回种子数据 */
const BACKUP_KEY = 'ledger.state.v7.backup';
const BACKUP_AT_KEY = 'ledger.state.v7.backupAt';
/** 解析失败时把原始内容留一份，方便人工找回 */
const CORRUPT_KEY = 'ledger.state.v7.corrupt';

/** 免费版可添加的自定义规则条数。种子规则不计入。 */
export const FREE_RULE_LIMIT = 100;

/** 账户规则指向的账户被删/还没建时，按同名或同银行迁移到现有账户 */
function migrateAccountRules(st: AppState): AppState {
  const byId = new Map(st.accounts.map((a) => [a.id, a]));
  let changed = false;
  const rules = st.rules.map((r) => {
    if (r.kind !== 'account') return r;
    if (r.targetId && byId.has(r.targetId)) {
      const acc = byId.get(r.targetId)!;
      if (!r.targetName || r.targetName !== acc.name) {
        changed = true;
        return { ...r, targetName: acc.name };
      }
      return r;
    }
    if (!r.targetName) return r;

    const name = r.targetName.trim();
    const exact = st.accounts.find((a) => a.name.trim() === name);
    let target = exact;
    if (!target) {
      const key = normalizeBankKey(name);
      const credit = /信用卡/.test(name);
      const savings = /储蓄卡|借记卡/.test(name);
      target = st.accounts.find((a) => {
        const isBank =
          a.group === 'bank' ||
          !!a.bankId ||
          /银行|储蓄卡|借记卡|信用卡/.test(a.name);
        if (!isBank) return false;
        const isCreditAcc =
          a.cardType === 'credit' || a.kind === 'liability' || /信用卡/.test(a.name);
        if (credit && !isCreditAcc) return false;
        if (savings && isCreditAcc) return false;
        return normalizeBankKey(a.name) === key;
      });
    }
    if (!target) return r;
    changed = true;
    return { ...r, targetId: target.id, targetName: target.name };
  });
  return changed ? { ...st, rules } : st;
}

/** 贴纸是文具，不是收藏爱好；旧数据里也要挪过去 */
function migrateStickerKeyword(st: AppState): AppState {
  let changed = false;
  const categories = st.categories.map((c) => {
    if (c.name === '收藏爱好' && c.keywords?.includes('贴纸')) {
      changed = true;
      return { ...c, keywords: c.keywords.filter((k) => k !== '贴纸') };
    }
    if (c.name === '文具' && c.keywords && !c.keywords.includes('贴纸')) {
      changed = true;
      return { ...c, keywords: [...c.keywords, '贴纸'] };
    }
    return c;
  });
  return changed ? { ...st, categories } : st;
}

/** 同关键词 + 同目标只保留一条；用户规则优先，关闭状态优先 */
function dedupeRuleList(rules: Rule[]): Rule[] {
  const rank = (r: Rule) =>
    (r.provenance === 'seed' ? 0 : 2) + (r.enabled ? 0 : 1);
  const byKey = new Map<string, number>();
  const out: Rule[] = [];
  for (const r of rules) {
    const key = `${r.kind}|${(r.keyword ?? '').toLowerCase()}|${r.targetId ?? ''}`;
    const i = byKey.get(key);
    if (i === undefined) {
      byKey.set(key, out.length);
      out.push(r);
    } else if (rank(r) > rank(out[i])) {
      out[i] = r;
    }
  }
  return out;
}

/**
 * 规则被关掉后，分类词典里同关键词也要移除；
 * 否则 parser 仍然会按分类关键词命中，看起来像“开关没用”。
 */
function syncDisabledRuleKeywords(st: AppState): AppState {
  const disabled = new Set<string>();
  const enabled = new Set<string>();
  for (const r of st.rules) {
    if (r.kind !== 'category' || !r.targetId || !r.keyword) continue;
    const key = `${r.targetId}|${r.keyword.toLowerCase()}`;
    (r.enabled ? enabled : disabled).add(key);
  }
  if (disabled.size === 0) return st;

  let changed = false;
  const categories = st.categories.map((c) => {
    if (!c.keywords?.length) return c;
    const kept = c.keywords.filter((k) => {
      const key = `${c.id}|${k.toLowerCase()}`;
      return !(disabled.has(key) && !enabled.has(key));
    });
    if (kept.length === c.keywords.length) return c;
    changed = true;
    return { ...c, keywords: kept };
  });
  return changed ? { ...st, categories } : st;
}

/** 导入去重键：日期 + 金额 + 商户 + 账户 + 方向 */
function txnDedupeKey(t: Omit<Txn, 'id'> | Txn): string {
  return [
    t.direction,
    t.amount.toFixed(2),
    (t.merchant ?? '').trim().toLowerCase(),
    t.date,
    t.accountId ?? '',
    t.toAccountId ?? '',
  ].join('|');
}

/** 老数据里没有 group 的账户，统一委托 guessGroup 补齐（与规则页/添加账户单一事实源一致） */
function deriveGroup(a: Account): AccountGroup {
  const guessed = guessGroup(a.name ?? '');
  if (guessed !== 'other') return guessed;
  // 兜底：负债一律进"贷款"，其余进"其他资产"
  return a.kind === 'liability' ? 'loan' : 'other';
}

/** 历代未手动拖拽过的默认分组顺序：升级时自动迁移到新版默认排序，保留用户自定义拖拽顺序 */
const LEGACY_DEFAULT_GROUP_ORDERS = new Set<string>([
  'cash,wechat,alipay,meituan,jd,douyin,bank,prepaid,invest,other,loan',
  'cash,wechat,alipay,meituan,jd,douyin,qq,bank,prepaid,invest,other,loan',
  'cash,wechat,alipay,meituan,jd,douyin,kuaishou,qq,bank,prepaid,invest,other,loan',
]);

/** 回收站保留时长：7 天 */
const TRASH_TTL = 7 * 24 * 60 * 60 * 1000;

export type RuleResetScope = 'expense' | 'income' | 'account' | 'parse';

/** 按模块重置规则（纯函数）：仅重置指定模块，保留其余规则、学习成果与账目 */
export function applyResetRuleScope(
  s: AppState,
  scope: RuleResetScope,
  fresh: AppState = buildSeedState()
): AppState {
  if (scope === 'parse') {
    return {
      ...s,
      parseRules: [],
      parseProposals: [],
      autoSweepRules: [],
    };
  }

  if (scope === 'account') {
    const keptRules = s.rules.filter((r) => r.kind !== 'account');
    const freshAccRules = buildAccountSeedRulesForAccounts(s.accounts, true).map((r) => ({
      ...r,
      enabled: true,
      edited: false,
      suppressedBy: undefined,
    }));
    return {
      ...s,
      rules: dedupeRuleList([...keptRules, ...freshAccRules]),
      proposals: s.proposals.filter((p) => p.kind !== 'account'),
    };
  }

  // expense / income 分类规则重置
  const freshCatById = new Map(fresh.categories.map((c) => [c.id, c]));
  const userCatById = new Map(s.categories.map((c) => [c.id, c]));
  const catIdMap = new Map<string, string>();
  const freshCatByUserId = new Map<string, Category>();
  for (const fc of fresh.categories) {
    if (fc.kind !== scope) continue;
    const parent = fc.parentId ? freshCatById.get(fc.parentId) : undefined;
    const cands = s.categories.filter((c) => c.name === fc.name && c.kind === fc.kind);
    const exact = parent
      ? cands.find((c) => {
          const p = c.parentId ? userCatById.get(c.parentId) : undefined;
          return p?.name === parent.name;
        })
      : cands.find((c) => !c.parentId);
    const match = exact ?? cands[0];
    if (match) {
      catIdMap.set(fc.id, match.id);
      if (!freshCatByUserId.has(match.id)) {
        freshCatByUserId.set(match.id, fc);
      }
    }
  }

  const scopeCatIds = new Set(s.categories.filter((c) => c.kind === scope).map((c) => c.id));
  const removedCustomKws = new Set<string>();
  const keptRules = s.rules.filter((r) => {
    const inScope = r.kind === 'category' && r.targetId && scopeCatIds.has(r.targetId);
    if (!inScope) return true;
    if (r.provenance !== 'seed' && r.keyword) {
      removedCustomKws.add(r.keyword.trim().toLowerCase());
    }
    return false;
  });

  const categories = upgradeDefaultCategoryIcons(
    s.categories.map((c) => {
      if (c.kind !== scope) return c;
      const freshCat = freshCatByUserId.get(c.id);
      if (freshCat) {
        return { ...c, keywords: [...freshCat.keywords] };
      }
      const nameLower = c.name.trim().toLowerCase();
      return {
        ...c,
        keywords: (c.keywords ?? []).filter((kw) => {
          const low = kw.trim().toLowerCase();
          return low === nameLower || !removedCustomKws.has(low);
        }),
      };
    })
  ).categories;

  const freshScopeRules: Rule[] = [];
  for (const fr of fresh.rules) {
    if (fr.provenance !== 'seed' || fr.kind !== 'category' || !fr.targetId) continue;
    const fc = freshCatById.get(fr.targetId);
    if (!fc || fc.kind !== scope) continue;
    const mappedTargetId = catIdMap.get(fr.targetId);
    if (!mappedTargetId) continue;
    freshScopeRules.push({
      ...fr,
      targetId: mappedTargetId,
      enabled: true,
      edited: false,
      suppressedBy: undefined,
    });
  }

  return {
    ...s,
    categories,
    rules: dedupeRuleList([...keptRules, ...freshScopeRules]),
    proposals: s.proposals.filter(
      (p) => !(p.kind === 'category' && scopeCatIds.has(p.targetId))
    ),
  };
}

/** 读到的数据可能有字段缺失（老版本 / 热更新残留），这里补齐 */
function normalize(parsed: AppState): AppState {
  const savedOrder = parsed.accountGroupOrder;
  const isLegacyDefaultOrder =
    !savedOrder ||
    savedOrder.length === 0 ||
    LEGACY_DEFAULT_GROUP_ORDERS.has(savedOrder.join(','));
  return {
    accountGroupOrder: isLegacyDefaultOrder
      ? GROUP_META.map((g) => g.key)
      : savedOrder,
    categories: (parsed.categories ?? []).map((c) => ({
      ...c,
      enabled: c.enabled ?? true,
      keywords: c.keywords ?? [],
      kind: c.kind ?? 'expense',
    })),
    accounts: (parsed.accounts ?? []).map((a) => {
      const raw = a.group as string | undefined;
      // 'credit' 是旧版的组，已取消：按名字重新归到对应平台；
      // 旧版归在 prepaid 下的 QQ 钱包/Q币 迁入 qq，云闪付/数字人民币 迁入 bank
      const group =
        !raw || raw === 'credit'
          ? deriveGroup(a)
          : raw === 'prepaid' && /qq|q币/i.test(a.name ?? '')
            ? 'qq'
            : raw === 'prepaid' && /云闪付|数字人民币|数币/.test(a.name ?? '')
              ? 'bank'
              : (raw as AccountGroup);

      const base: Account = {
        ...a,
        group,
        balance: typeof a.balance === 'number' ? roundMoney(a.balance) : 0,
      };
      if (base.openingBalance == null) {
        base.openingBalance = base.balance;
      } else {
        base.openingBalance = roundMoney(base.openingBalance);
      }

      // 老数据里名字带「储蓄卡 / 信用卡」：拆成 名称 + cardType
      // 「建设银行储蓄卡」→「建设银行」+ 储蓄卡
      const suffix = base.name.match(/(储蓄卡|借记卡|信用卡)$/);
      const looksBank = /银行|信用社|农商/.test(base.name);
      if (suffix && looksBank) {
        base.cardType = base.cardType ?? (suffix[1] === '信用卡' ? 'credit' : 'debit');
        base.name = base.name.replace(/(储蓄卡|借记卡|信用卡)$/, '').trim();
      }

      const BRAND_BY_NAME: Record<string, string> = {
        云闪付: 'unionpay',
        数字人民币: 'ecny',
      };

      // 用户自己建的账户：图标跟「添加账户」页保持一致（套用同名修正表的 icon / brand），
      // 但不覆盖他自己填的银行卡信息
      if (base.custom) return applyIconOnly(base);

      // 老数据补齐平台图标
      if (!base.brand && BRAND_BY_NAME[base.name]) base.brand = BRAND_BY_NAME[base.name];

      // 种子/老账户：统一图标（银行 logo / 平台图标 / 产品图标）
      return applyAccountIconFix(base);
    }),
    rules: (parsed.rules ?? []).map((r) => ({ ...r, enabled: r.enabled ?? true })),
    // 自动识别原文只保留 30 天（学习上下文用），过期就抹掉
    txns: (parsed.txns ?? []).map((t) =>
      t.rawText && Date.now() - t.date > 30 * 24 * 60 * 60 * 1000
        ? { ...t, rawText: undefined }
        : t
    ),
    // 回收站只保留 7 天
    trash: (parsed.trash ?? []).filter(
      (x) => x && x.txn && Date.now() - (x.deletedAt ?? 0) < TRASH_TTL
    ),
    budgets: parsed.budgets ?? {},
    categoryBudgets: parsed.categoryBudgets ?? {},
    recurringBills: Array.isArray(parsed.recurringBills) ? parsed.recurringBills : [],
    privacyHideAmounts: Boolean(parsed.privacyHideAmounts),
    privacyLock: {
      enabled: Boolean(parsed.privacyLock?.enabled),
      timeoutSec:
        parsed.privacyLock?.timeoutSec === 0 ||
        parsed.privacyLock?.timeoutSec === 60 ||
        parsed.privacyLock?.timeoutSec === 300
          ? parsed.privacyLock.timeoutSec
          : 60,
    },
    autoNotify: {
      style:
        parsed.autoNotify?.style === 'island' ||
        parsed.autoNotify?.style === 'banner' ||
        parsed.autoNotify?.style === 'both' ||
        parsed.autoNotify?.style === 'silent'
          ? parsed.autoNotify.style
          : 'island',
      sound: parsed.autoNotify?.sound !== false,
    },
    theme: {
      accent: parsed.theme?.accent ?? DEFAULT_ACCENT,
      background: parsed.theme?.background ?? DEFAULT_BG,
      mode:
        parsed.theme?.mode === 'light' ||
        parsed.theme?.mode === 'dark' ||
        parsed.theme?.mode === 'system'
          ? parsed.theme.mode
          : 'system',
    },
    proposals: parsed.proposals ?? [],
    parseRules: (parsed.parseRules ?? []).map((r) => ({
      ...r,
      enabled: r.enabled ?? true,
      hitCount: typeof r.hitCount === 'number' ? r.hitCount : 0,
    })),
    parseProposals: parsed.parseProposals ?? [],
    autoSweepRules: (parsed.autoSweepRules ?? [])
      .filter(
        (r) =>
          r &&
          typeof r.fromAccountId === 'string' &&
          typeof r.toAccountId === 'string' &&
          r.fromAccountId !== r.toAccountId
      )
      .map((r) => ({
        ...r,
        triggerDirection: 'income' as const,
        enabled: r.enabled ?? true,
        hitCount: typeof r.hitCount === 'number' ? r.hitCount : 0,
      })),
    aiSettings: {
      autoEnrichKeywords: parsed.aiSettings?.autoEnrichKeywords ?? false,
      selectedModelId: parsed.aiSettings?.selectedModelId,
      customModelFilename: parsed.aiSettings?.customModelFilename,
      downloadRegion: parsed.aiSettings?.downloadRegion,
    },
    profile: {
      name: parsed.profile?.name ?? '我的账本',
      avatarUri: parsed.profile?.avatarUri,
      vip: parsed.profile?.vip ?? false,
      vipSince: parsed.profile?.vipSince,
      vipPromo: parsed.profile?.vipPromo ?? false,
      firstOpenAt: parsed.profile?.firstOpenAt ?? Date.now(),
    },
    seedVersion: parsed.seedVersion ?? 0,
    version: parsed.version ?? 1,
  };
}

export type NewCategoryInput = {
  name: string;
  parentId?: string;
  kind: CategoryKind;
  icon: string;
  color: string;
  /** 分类关键词；不传则只用名称 */
  keywords?: string[];
};

export type NewAccountInput = {
  name: string;
  icon: string;
  kind: 'asset' | 'liability';
  group: AccountGroup;
  balance: number;
  cardTail?: string;
  /** 储蓄卡 / 信用卡 */
  cardType?: 'debit' | 'credit';
  repaymentDay?: number;
  note?: string;
  imageUri?: string;
  bankId?: string;
  brand?: string;
  bankShort?: string;
  bankColor?: string;
};

type Store = {
  ready: boolean;
  loadError: boolean;
  retryLoad: () => void;
  /** 立即把内存状态刷入磁盘并等待写入队列完成 */
  flushPersist: () => Promise<void>;
  state: AppState;
  addTxn: (t: Omit<Txn, 'id'>) => void;
  setTxnMerchant: (txnId: string, merchant: string) => void;
  /** 删一笔：进回收站（保留 7 天），余额原路退回 */
  removeTxn: (txnId: string) => void;
  /** 从回收站恢复 */
  restoreTxn: (txnId: string) => void;
  /** 彻底删掉回收站里的一条 */
  purgeTxn: (txnId: string) => void;
  /** 清空回收站 */
  emptyTrash: () => void;
  /** 只清账目：流水和回收站清空，账户回到初始余额 */
  resetTxns: () => void;
  /** 只清自定义规则：保留开箱种子规则 */
  resetCustomRules: () => void;
  /** 按规则域重置（支出/收入/账户/解析） */
  resetRuleScope: (scope: RuleResetScope) => void;
  /** 清空全部资产：账户保留，余额归零 */
  zeroAllBalances: () => void;
  /** 清空全部资产：账户一起删掉 */
  removeAllAccounts: () => void;
  /** 改收支方向：先撤销旧方向对余额的影响，再按新方向记一次 */
  setTxnDirection: (txnId: string, direction: 'expense' | 'income') => void;
  setTxnCategory: (txnId: string, categoryId: string) => void;
  setTxnAccount: (txnId: string, accountId: string | undefined) => void;
  setTxnAmount: (txnId: string, amount: number) => void;
  /** 编辑互转：金额 / 转出账户变化时，统一重算转出、转入两边的余额 */
  updateTransfer: (
    txnId: string,
    patch: {
      amount?: number;
      accountId?: string;
      toAccountId?: string;
      merchant?: string;
      date?: number;
    }
  ) => void;
  /** 改记账时间 */
  setTxnDate: (txnId: string, date: number) => void;
  addRule: (r: Omit<Rule, 'id' | 'createdAt'>) => void;
  updateRule: (id: string, patch: Partial<Rule>) => void;
  removeRule: (id: string) => void;
  addCategory: (input: NewCategoryInput) => void;
  updateCategory: (id: string, patch: Partial<Category>) => void;
  /** 把 source 分类合并进 target：迁移规则/流水/关键词，然后删除 source */
  mergeCategory: (sourceId: string, targetId: string) => void;
  removeCategory: (id: string) => void;
  addAccount: (input: NewAccountInput) => void;
  removeAccount: (id: string) => void;
  updateAccount: (id: string, patch: Partial<Account>) => void;
  renameAccount: (id: string, name: string) => void;
  transfer: (
    fromId: string,
    toId: string,
    amount: number,
    meta?: { date?: number; rawText?: string; auto?: boolean; createdAt?: number; merchant?: string }
  ) => void;
  setProfile: (patch: Partial<{ name: string; avatarUri?: string }>) => void;
  /** 购买 VIP（永久）。promo=true 表示用了首购 9.9 优惠 */
  purchaseVip: (promo: boolean) => void;
  /** 恢复购买 / 取消（开发用） */
  setVip: (vip: boolean) => void;
  importTxns: (rows: Omit<Txn, 'id'>[]) => number;
  importRules: (rules: Rule[]) => number;
  acceptProposal: (
    id: string,
    keyword?: string,
    opts?: { forceNew?: boolean }
  ) => void;
  rejectProposal: (id: string) => void;
  enrichProposalOptions: (
    id: string,
    aiOptions: Array<{
      keyword: string;
      hits: number;
      affected: number;
      newlyCorrect: number;
      newlyWrong: number;
      source?: 'local' | 'ai';
      note?: string;
    }>
  ) => void;
  addParseProposal: (proposal: ParseProposal) => void;
  acceptParseProposal: (id: string) => void;
  rejectParseProposal: (id: string) => void;
  toggleParseRule: (id: string, enabled: boolean) => void;
  deleteParseRule: (id: string) => void;
  addParseRuleDirect: (input: Omit<ParseRule, 'id' | 'createdAt' | 'updatedAt' | 'hitCount'>) => void;
  addAutoSweepRule: (input: { fromAccountId: string; toAccountId: string; summary?: string }) => void;
  toggleAutoSweepRule: (id: string, enabled: boolean) => void;
  deleteAutoSweepRule: (id: string) => void;
  recordParseRuleHits: (ruleIds: string[]) => void;
  parseEvolutionJob: ParseEvolutionJob | null;
  lastParseAppliedMsg: string;
  startParseEvolution: (params: {
    txnId: string;
    rawText: string;
    expected: {
      merchant?: string;
      amount?: number;
      direction?: Direction;
      accountName?: string;
      date?: number;
    };
  }) => void;
  cancelParseEvolution: () => void;
  dismissParseEvolutionJob: () => void;
  clearParseAppliedMsg: () => void;
  setAiSettings: (patch: Partial<AiSettings>) => void;
  setTheme: (patch: Partial<ThemeSettings>) => void;
  setBudget: (monthKey: string, amount: number) => void;
  setCategoryBudget: (monthKey: string, rootCategoryId: string, amount: number) => void;
  setPrivacyHideAmounts: (hide: boolean) => void;
  setPrivacyLock: (patch: Partial<PrivacyLockSettings>) => void;
  setAutoNotify: (patch: Partial<AutoNotifySettings>) => void;
  setTxnFlags: (
    txnId: string,
    patch: {
      excludeFromStats?: boolean;
      reimburseStatus?: ReimburseStatus | null;
      note?: string;
    }
  ) => void;
  markTxnReimbursed: (
    txnId: string,
    opts?: { creditAccountId?: string; excludeFromStats?: boolean }
  ) => void;
  addRecurringBill: (
    input: Omit<RecurringBill, 'id' | 'createdAt' | 'lastRunKey'>
  ) => void;
  updateRecurringBill: (id: string, patch: Partial<RecurringBill>) => void;
  removeRecurringBill: (id: string) => void;
  runRecurringBillNow: (id: string) => void;
  runDueRecurringBills: () => number;
  restoreFullBackup: (snapshot: AppState) => Promise<void>;
  setAccountBalance: (accountId: string, balance: number) => void;
  /** 保存资产页分组顺序 */
  setAccountGroupOrder: (order: AccountGroup[]) => void;
  /** 按传入顺序重排账户（只改 sortIndex） */
  reorderAccounts: (ids: string[]) => void;
  resetAll: () => void;
};

/** 把旧的「早餐 / 面食」分类并入「家常」，并把引用一起改过去 */
function migrateDiningCategories(st: AppState): AppState {
  const home = st.categories.find((c) => !!c.parentId && c.name === '家常');
  if (!home) return st;

  const oldIds = new Set(
    st.categories
      .filter((c) => !!c.parentId && (c.name === '早餐' || c.name === '面食'))
      .map((c) => c.id)
  );

  const remap = (id?: string) => (id && oldIds.has(id) ? home.id : id);

  // 图标 / 颜色也一起更新（旧种子是 fast-food / home，颜色是绿的）
  let categories = st.categories
    .filter((c) => !oldIds.has(c.id))
    .map((c) => {
      if (c.id === home.id && c.icon !== 'mci:rice') {
        return { ...c, icon: 'mci:rice' };
      }
      if (c.name === '做饭食材' && c.color !== '#FF9500') {
        return { ...c, color: '#FF9500' };
      }
      return c;
    });

  // 新分类：做饭食材（老数据里没有就补一个）
  if (!categories.some((c) => c.parentId === home.parentId && c.name === '做饭食材')) {
    categories = [
      ...categories,
      {
        id: uid(),
        name: '做饭食材',
        icon: 'mci:carrot',
        color: '#FF9500',
        parentId: home.parentId,
        keywords: [],
        sortIndex: 7,
        enabled: true,
        kind: 'expense',
      },
    ];
  }

  if (oldIds.size === 0) return { ...st, categories };

  return {
    ...st,
    categories,
    rules: st.rules.map((r) => (r.targetId && oldIds.has(r.targetId) ? { ...r, targetId: home.id } : r)),
    txns: st.txns.map((x) =>
      x.categoryId && oldIds.has(x.categoryId) ? { ...x, categoryId: home.id } : x
    ),
    trash: st.trash.map((item) =>
      item.txn.categoryId && oldIds.has(item.txn.categoryId)
        ? { ...item, txn: { ...item.txn, categoryId: home.id } }
        : item
    ),
    proposals: st.proposals.map((p) =>
      p.targetId && oldIds.has(p.targetId) ? { ...p, targetId: home.id } : p
    ),
  };
}

/** 把旧的「兴趣班 / 早教 / 线上课程」并入「培训」 */
function migrateEducationCategories(st: AppState): AppState {
  const root = st.categories.find((c) => !c.parentId && c.name === '教育');
  if (!root) return st;
  const training = st.categories.find((c) => c.parentId === root.id && c.name === '培训');
  if (!training) return st;

  const oldCats = st.categories.filter(
    (c) =>
      c.parentId === root.id &&
      (c.name === '兴趣班' || c.name === '早教' || c.name === '线上课程')
  );
  if (oldCats.length === 0) return st;

  const oldIds = new Set(oldCats.map((c) => c.id));
  const seen = new Set(training.keywords.map((k) => k.toLowerCase()));
  const extraKeywords: string[] = [];
  for (const c of oldCats) {
    for (const kw of c.keywords) {
      const k = kw.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      extraKeywords.push(kw);
    }
  }

  const remap = (id?: string) => (id && oldIds.has(id) ? training.id : id);

  return {
    ...st,
    categories: st.categories
      .filter((c) => !oldIds.has(c.id))
      .map((c) =>
        c.id === training.id
          ? { ...c, keywords: [...c.keywords, ...extraKeywords] }
          : c
      ),
    rules: st.rules.map((r) =>
      r.targetId && oldIds.has(r.targetId) ? { ...r, targetId: training.id } : r
    ),
    txns: st.txns.map((x) =>
      x.categoryId && oldIds.has(x.categoryId) ? { ...x, categoryId: training.id } : x
    ),
    trash: st.trash.map((item) =>
      item.txn.categoryId && oldIds.has(item.txn.categoryId)
        ? { ...item, txn: { ...item.txn, categoryId: training.id } }
        : item
    ),
    proposals: st.proposals.map((q) =>
      q.targetId && oldIds.has(q.targetId) ? { ...q, targetId: training.id } : q
    ),
  };
}

/** 交通：打车 + 单车骑行 → 打车租车；高速 / 机票 → 城际出行 */
function migrateTrafficCategories(st: AppState): AppState {
  const root = st.categories.find((c) => !c.parentId && c.name === '交通');
  if (!root) return st;

  const under = st.categories.filter((c) => c.parentId === root.id);
  const rideCats = under.filter(
    (c) => c.name === '打车' || c.name === '单车骑行' || c.name === '打车租车'
  );
  const highway = under.find((c) => c.name === '高速过路费');
  const travel = st.categories.find((c) => c.parentId && c.name === '旅行');

  if (rideCats.length === 0 && !highway) return st;

  const ride =
    rideCats.find((c) => c.name === '打车租车') ??
    rideCats.find((c) => c.name === '打车') ??
    rideCats[0];

  const movedWords = new Set([
    '机票', '飞机票', '飞机', '航班', '高铁', '高铁票', '火车', '火车票',
    '动车', '动车票', '12306', '长途汽车', '大巴', '汽车票', '客运',
    '船票', '轮渡', '过路费', '高速费', 'etc', '通行费', '粤通卡', '苏通卡',
    '高速通行费', 'etc充值', '服务区', '机场大巴', '机场快线',
  ]);

  let intercity = under.find((c) => c.name === '城际出行');
  let createdIntercity = false;
  if (!intercity) {
    intercity = {
      id: uid(),
      name: '城际出行',
      icon: 'airplane',
      color: root.color,
      parentId: root.id,
      keywords: [],
      sortIndex: 6,
      enabled: true,
      kind: 'expense',
    };
    createdIntercity = true;
  }

  const removeIds = new Set<string>();
  for (const c of rideCats) if (c.id !== ride.id) removeIds.add(c.id);
  if (highway) removeIds.add(highway.id);

  const rideKeywords = Array.from(new Set(rideCats.flatMap((c) => c.keywords)));

  const intercityKeywords = new Set(intercity.keywords);
  if (highway) for (const k of highway.keywords) intercityKeywords.add(k);
  const travelKeywords = travel ? [...travel.keywords] : [];
  const keptTravelKeywords: string[] = [];
  for (const k of travelKeywords) {
    if (movedWords.has(k.toLowerCase())) intercityKeywords.add(k);
    else keptTravelKeywords.push(k);
  }

  const remapRide = (id?: string) =>
    id && rideCats.some((c) => c.id === id) ? ride.id : id;
  const remapHighway = (id?: string) =>
    id && highway && id === highway.id ? intercity!.id : id;

  const fixCategory = (id?: string) => remapHighway(remapRide(id));

  const rules = st.rules.map((r) => {
    let targetId = r.targetId;
    targetId = remapRide(targetId);
    targetId = remapHighway(targetId);
    if (
      travel &&
      r.targetId === travel.id &&
      r.keyword &&
      movedWords.has(r.keyword.toLowerCase())
    ) {
      targetId = intercity!.id;
    }
    if (targetId === r.targetId) return r;
    return { ...r, targetId };
  });

  const merchantMoved = (m: string) => {
    const text = m.toLowerCase();
    return [...movedWords].some((w) => text.includes(w));
  };

  const txns = st.txns.map((x) => {
    let categoryId = fixCategory(x.categoryId);
    if (travel && x.categoryId === travel.id && merchantMoved(x.merchant)) {
      categoryId = intercity!.id;
    }
    if (categoryId === x.categoryId) return x;
    return { ...x, categoryId };
  });

  let finalCategories = st.categories
    .filter((c) => !removeIds.has(c.id))
    .map((c) => {
      if (c.id === ride.id) {
        return { ...c, name: '打车租车', icon: 'mci:taxi', keywords: rideKeywords };
      }
      if (travel && c.id === travel.id) {
        return { ...c, keywords: keptTravelKeywords };
      }
      if (c.id === intercity!.id) {
        return { ...c, keywords: [...intercityKeywords] };
      }
      return c;
    });

  if (createdIntercity) {
    finalCategories = [
      ...finalCategories,
      { ...intercity!, keywords: [...intercityKeywords] },
    ];
  }

  return {
    ...st,
    categories: finalCategories,
    rules,
    txns,
    trash: st.trash.map((item) => {
      const categoryId = fixCategory(item.txn.categoryId);
      return categoryId === item.txn.categoryId
        ? item
        : { ...item, txn: { ...item.txn, categoryId } };
    }),
    proposals: st.proposals.map((q) => {
      const targetId = remapHighway(remapRide(q.targetId)) ?? q.targetId;
      return targetId === q.targetId ? q : { ...q, targetId };
    }),
  };
}

/**
 * 同一个关键词在同一收支体系里只保留一条用户规则。
 * 历史版本可能因为“学习只做新增”堆出多条互相打架的规则，
 * 这里保留最近操作/优先级最高的那条，关闭状态优先保留。
 */
function collapseUserRuleScopes(st: AppState): AppState {
  const catKind = new Map(st.categories.map((c) => [c.id, c.kind]));
  const scope = (r: Rule) => {
    if (r.kind === 'account') return `account|${(r.keyword ?? '').toLowerCase()}`;
    return `category|${(r.keyword ?? '').toLowerCase()}|${catKind.get(r.targetId ?? '') ?? 'none'}`;
  };
  const groups = new Map<string, Rule[]>();
  for (const r of st.rules) {
    const key = scope(r);
    const arr = groups.get(key) ?? [];
    arr.push(r);
    groups.set(key, arr);
  }

  const drop = new Set<string>();
  for (const arr of groups.values()) {
    const userRules = arr.filter((r) => r.provenance !== 'seed' || r.edited);
    if (userRules.length <= 1) continue;
    const chosen = [...userRules].sort(
      (a, b) =>
        (b.createdAt ?? 0) - (a.createdAt ?? 0) ||
        (b.priority ?? 0) - (a.priority ?? 0) ||
        (a.enabled ? 1 : 0) - (b.enabled ? 1 : 0)
    )[0];
    for (const r of userRules) if (r.id !== chosen.id) drop.add(r.id);
  }
  if (drop.size === 0) return st;
  return { ...st, rules: st.rules.filter((r) => !drop.has(r.id)) };
}

function isUserRule(r: Rule): boolean {
  return r.provenance !== 'seed' || !!r.edited;
}

function ruleScopeKey(r: Rule, catKind: Map<string, CategoryKind>): string {
  if (r.kind === 'account') return `account|${(r.keyword ?? '').toLowerCase()}`;
  return `category|${(r.keyword ?? '').toLowerCase()}|${catKind.get(r.targetId ?? '') ?? 'none'}`;
}

/** 规则重新启用时，把关键词补回分类词典（关闭时被 syncDisabledRuleKeywords 删掉过） */
function addKeywordToCategory(
  st: AppState,
  targetId: string | undefined,
  keyword: string | undefined
): AppState {
  if (!targetId || !keyword) return st;
  const lower = keyword.toLowerCase();
  let changed = false;
  const categories = st.categories.map((c) => {
    if (c.id !== targetId) return c;
    if ((c.keywords ?? []).some((k) => k.toLowerCase() === lower)) return c;
    changed = true;
    return { ...c, keywords: [...(c.keywords ?? []), keyword] };
  });
  return changed ? { ...st, categories } : st;
}

/** 用户规则应该压过同关键词的种子规则，否则会出现“手动规则不生效/关不掉” */
function disableSeedOverriddenByUser(st: AppState): AppState {
  const catKind = new Map(st.categories.map((c) => [c.id, c.kind]));
  const scope = (r: Rule) => ruleScopeKey(r, catKind);
  const userRules = st.rules.filter(isUserRule);
  const userByScope = new Map<string, string>();
  for (const r of userRules) {
    userByScope.set(scope(r), r.id);
  }
  const userById = new Set(userRules.map((r) => r.id));
  if (userByScope.size === 0 && !st.rules.some((r) => r.suppressedBy)) return st;

  let changed = false;
  const restored: Rule[] = [];
  const rules = st.rules.map((r) => {
    if (isUserRule(r)) return r;

    const suppressor = userByScope.get(scope(r));
    if (suppressor) {
      if (!r.enabled || r.suppressedBy !== suppressor) {
        changed = true;
        return { ...r, enabled: false, suppressedBy: suppressor };
      }
      return r;
    }

    // 压制它的用户规则已经不在了：恢复种子规则，并清掉标记。
    if (r.suppressedBy && !userById.has(r.suppressedBy)) {
      changed = true;
      const next: Rule = { ...r, enabled: true, suppressedBy: undefined };
      restored.push(next);
      return next;
    }
    return r;
  });
  if (!changed) return st;
  let next = { ...st, rules };
  for (const r of restored) next = addKeywordToCategory(next, r.targetId, r.keyword);
  return next;
}

/**
 * 修复旧版本丢失的「交通」分类。
 *
 * 旧种子漏掉了交通大类，已经安装过的 App 里没有这一项；
 * 这里按名字补回大类，并把可能残留的交通小类重新挂到新大类下。
 */
function restoreTrafficCategories(st: AppState): AppState {
  const root = st.categories.find(
    (c) => !c.parentId && c.kind === 'expense' && c.name === '交通'
  );
  if (root) return st;

  const fresh = buildSeedState();
  const freshRoot = fresh.categories.find(
    (c) => !c.parentId && c.kind === 'expense' && c.name === '交通'
  );
  if (!freshRoot) return st;

  const freshChildren = fresh.categories.filter((c) => c.parentId === freshRoot.id);
  const childNames = new Set(freshChildren.map((c) => c.name));
  const rootIds = new Set(st.categories.map((c) => c.id));

  let categories = st.categories.map((c) => {
    if (c.kind !== 'expense' || !childNames.has(c.name)) return c;
    if (c.parentId && rootIds.has(c.parentId)) return c;
    return { ...c, parentId: freshRoot.id };
  });

  const have = new Set(
    categories.filter((c) => c.parentId === freshRoot.id).map((c) => c.name)
  );
  const missing = freshChildren.filter((c) => !have.has(c.name));

  categories = [...categories, freshRoot, ...missing];
  return { ...st, categories };
}

/** 修复历史遗留的重复分类（同 id 或同名同父），并把加油改名 */
function repairCategoryDuplicates(st: AppState): AppState {
  const seenId = new Set<string>();
  const byName = new Map<string, number>();
  const kept: Category[] = [];
  const idMap = new Map<string, string>();

  for (const c of st.categories) {
    if (seenId.has(c.id)) continue;
    seenId.add(c.id);
    const key = `${c.parentId ?? ''}|${c.kind}|${c.name}`;
    const existIdx = byName.get(key);
    if (existIdx !== undefined) {
      const exist = kept[existIdx];
      const merged = new Set([...exist.keywords, ...c.keywords]);
      kept[existIdx] = { ...exist, keywords: [...merged] };
      idMap.set(c.id, exist.id);
      continue;
    }
    byName.set(key, kept.length);
    kept.push(c);
  }

  // 加油 → 加油充电
  const rootNames = new Map(st.categories.map((r) => [r.id, r.name]));
  const finalCategories = kept.map((c) =>
    c.name === '加油' && c.parentId && rootNames.get(c.parentId) === '交通'
      ? { ...c, name: '加油充电' }
      : c
  );

  const remap = (id?: string) => (id && idMap.has(id) ? idMap.get(id)! : id);
  const seenRuleIds = new Set<string>();
  const dedupedRules: Rule[] = [];
  for (const r of st.rules) {
    if (seenRuleIds.has(r.id)) continue;
    seenRuleIds.add(r.id);
    dedupedRules.push(
      r.targetId && idMap.has(r.targetId) ? { ...r, targetId: remap(r.targetId) } : r
    );
  }

  return {
    ...st,
    categories: finalCategories,
    rules: dedupedRules,
    txns: st.txns.map((x) =>
      x.categoryId && idMap.has(x.categoryId) ? { ...x, categoryId: remap(x.categoryId) } : x
    ),
    trash: st.trash.map((item) =>
      item.txn.categoryId && idMap.has(item.txn.categoryId)
        ? { ...item, txn: { ...item.txn, categoryId: remap(item.txn.categoryId) } }
        : item
    ),
    proposals: st.proposals.map((q) => {
      const next = remap(q.targetId) ?? q.targetId;
      return next === q.targetId ? q : { ...q, targetId: next };
    }),
  };
}

/** 休闲娱乐：合并成 旅游度假 / 线下娱乐 / 数字娱乐 三个小类 */
function migrateLeisureCategories(st: AppState): AppState {
  const root = st.categories.find((c) => !c.parentId && c.name === '休闲娱乐');
  if (!root) return st;

  const BAD_TRANSPORT = new Set([
    '机票', '飞机票', '飞机', '航班', '高铁', '高铁票', '火车', '火车票',
    '动车', '动车票', '12306', '过路费', '高速费', 'etc', '通行费',
    '大巴', '汽车票', '船票', '轮渡', '机场大巴', '机场快线',
  ]);

  const trafficRoot = st.categories.find((c) => !c.parentId && c.name === '交通');
  const intercity = trafficRoot
    ? st.categories.find((c) => c.parentId === trafficRoot.id && c.name === '城际出行')
    : undefined;

  const groups: Array<{
    target: string;
    icon: string;
    sort: number;
    names: string[];
  }> = [
    {
      target: '旅游度假',
      icon: 'mci:beach',
      sort: 0,
      names: ['旅行', '景点门票', '旅游度假'],
    },
    {
      target: '线下娱乐',
      icon: 'ticket',
      sort: 1,
      names: ['演出展览', '电影', '酒吧夜店', '户外', '休闲玩乐', '线下娱乐'],
    },
    {
      target: '数字娱乐',
      icon: 'mci:play-box-multiple',
      sort: 2,
      names: ['音乐会员', '视频会员', '小说漫画', '游戏', '直播打赏', '数字娱乐'],
    },
  ];

  let categories = [...st.categories];
  let rules = [...st.rules];
  let txns = [...st.txns];
  let trash = [...st.trash];
  let proposals = [...st.proposals];

  for (const g of groups) {
    const olds = categories.filter(
      (c) => c.parentId === root.id && g.names.includes(c.name)
    );
    if (olds.length === 0) continue;

    let target =
      olds.find((c) => c.name === g.target) ??
      categories.find((c) => c.parentId === root.id && c.name === g.target);

    if (!target) {
      target = {
        id: uid(),
        name: g.target,
        icon: g.icon,
        color: root.color,
        parentId: root.id,
        keywords: [],
        sortIndex: g.sort,
        enabled: true,
        kind: 'expense',
      };
      categories.push(target);
    }

    const oldIds = new Set(olds.map((c) => c.id).filter((id) => id !== target!.id));

    const seen = new Set(target.keywords.map((k) => k.toLowerCase()));
    const merged: string[] = [...target.keywords];
    for (const c of olds) {
      for (const kw of c.keywords) {
        const lower = kw.toLowerCase();
        if (seen.has(lower)) continue;
        // 旅游度假里不要出现机票 / 高铁 / 过路费这类通行词
        if (g.target === '旅游度假' && BAD_TRANSPORT.has(lower)) continue;
        seen.add(lower);
        merged.push(kw);
      }
    }

    const travelId = g.target === '旅游度假' ? target.id : undefined;

    rules = rules.map((r) => {
      if (!r.targetId) return r;
      // 通行类关键词一律不留在旅游度假
      if (
        travelId &&
        (r.targetId === travelId || oldIds.has(r.targetId)) &&
        r.keyword &&
        BAD_TRANSPORT.has(r.keyword.toLowerCase()) &&
        intercity
      ) {
        return { ...r, targetId: intercity.id };
      }
      if (oldIds.has(r.targetId)) {
        return { ...r, targetId: target!.id };
      }
      return r;
    });

    txns = txns.map((x) =>
      x.categoryId && oldIds.has(x.categoryId)
        ? { ...x, categoryId: target!.id }
        : x
    );
    trash = trash.map((item) =>
      item.txn.categoryId && oldIds.has(item.txn.categoryId)
        ? { ...item, txn: { ...item.txn, categoryId: target!.id } }
        : item
    );
    proposals = proposals.map((q) => {
      const next =
        q.targetId && oldIds.has(q.targetId) ? target!.id : q.targetId;
      return next === q.targetId ? q : { ...q, targetId: next };
    });

    categories = categories
      .filter((c) => !oldIds.has(c.id))
      .map((c) => (c.id === target!.id ? { ...c, keywords: merged } : c));
  }

  return {
    ...st,
    categories,
    rules,
    txns,
    trash,
    proposals,
  };
}

/** 住房：通讯 / 宽带 → 话费网费；维修 / 装修 / 家居 → 装修维修；洗衣 → 家政保洁 */
function migrateHousingCategories(st: AppState): AppState {
  const root = st.categories.find((c) => !c.parentId && c.name === '住房');
  const shopRoot = st.categories.find((c) => !c.parentId && c.name === '购物');
  if (!root) return st;

  let categories = [...st.categories];
  let rules = [...st.rules];
  let txns = [...st.txns];
  let trash = [...st.trash];
  let proposals = [...st.proposals];

  const remapAll = (oldIds: Set<string>, targetId: string, skipKeywords?: Set<string>) => {
    rules = rules.map((r) => {
      if (!r.targetId) return r;
      if (skipKeywords && r.keyword && skipKeywords.has(r.keyword.toLowerCase())) {
        return r;
      }
      return oldIds.has(r.targetId) ? { ...r, targetId } : r;
    });
    txns = txns.map((x) =>
      x.categoryId && oldIds.has(x.categoryId) ? { ...x, categoryId: targetId } : x
    );
    trash = trash.map((item) =>
      item.txn.categoryId && oldIds.has(item.txn.categoryId)
        ? { ...item, txn: { ...item.txn, categoryId: targetId } }
        : item
    );
    proposals = proposals.map((q) => {
      const next = q.targetId && oldIds.has(q.targetId) ? targetId : q.targetId;
      return next === q.targetId ? q : { ...q, targetId: next };
    });
  };

  const ensureChild = (name: string, icon: string, sort: number) => {
    const found = categories.find((c) => c.parentId === root.id && c.name === name);
    if (found) return found;
    const created: Category = {
      id: uid(),
      name,
      icon,
      color: root.color,
      parentId: root.id,
      keywords: [],
      sortIndex: sort,
      enabled: true,
      kind: 'expense',
    };
    categories.push(created);
    return created;
  };

  // 1) 话费网费：通讯 + 宽带
  const comm = shopRoot
    ? categories.find((c) => c.parentId === shopRoot.id && c.name === '通讯')
    : undefined;
  const broadband = categories.find((c) => c.parentId === root.id && c.name === '宽带');
  if (comm || broadband) {
    const target = ensureChild('话费网费', 'wifi', 4);
    const olds = [comm, broadband].filter((c): c is Category => !!c);
    const oldIds = new Set(olds.map((c) => c.id).filter((id) => id !== target.id));
    const seen = new Set(target.keywords.map((k) => k.toLowerCase()));
    const merged = [...target.keywords];
    for (const c of olds) {
      for (const kw of c.keywords) {
        const l = kw.toLowerCase();
        if (seen.has(l)) continue;
        seen.add(l);
        merged.push(kw);
      }
    }
    remapAll(oldIds, target.id);
    categories = categories
      .filter((c) => !oldIds.has(c.id))
      .map((c) => (c.id === target.id ? { ...c, keywords: merged } : c));

    // 水电燃气里的「网费」也挪过来
    const utility = categories.find((c) => c.parentId === root.id && c.name === '水电燃气');
    if (utility && utility.keywords.some((k) => k.toLowerCase() === '网费')) {
      categories = categories.map((c) => {
        if (c.id === utility.id) {
          return { ...c, keywords: c.keywords.filter((k) => k.toLowerCase() !== '网费') };
        }
        if (c.id === target.id && !c.keywords.some((k) => k.toLowerCase() === '网费')) {
          return { ...c, keywords: [...c.keywords, '网费'] };
        }
        return c;
      });
      rules = rules.map((r) =>
        r.targetId === utility.id && r.keyword?.toLowerCase() === '网费'
          ? { ...r, targetId: target.id }
          : r
      );
    }
  }

  // 2) 家政保洁：家政 + 洗衣
  const housekeeping = categories.find((c) => c.parentId === root.id && c.name === '家政');
  const laundry = categories.find((c) => c.parentId === root.id && c.name === '洗衣');
  if (housekeeping || laundry) {
    const target = ensureChild('家政保洁', 'mci:broom', 5);
    const olds = [housekeeping, laundry].filter((c): c is Category => !!c);
    const oldIds = new Set(olds.map((c) => c.id).filter((id) => id !== target.id));
    const seen = new Set(target.keywords.map((k) => k.toLowerCase()));
    const merged = [...target.keywords];
    for (const c of olds) {
      for (const kw of c.keywords) {
        const l = kw.toLowerCase();
        if (seen.has(l)) continue;
        seen.add(l);
        merged.push(kw);
      }
    }
    remapAll(oldIds, target.id);
    categories = categories
      .filter((c) => !oldIds.has(c.id))
      .map((c) => (c.id === target.id ? { ...c, keywords: merged } : c));
  }

  // 3) 装修维修：维修 + 装修 + 家居
  const repair = categories.find((c) => c.parentId === root.id && c.name === '维修');
  const renovate = categories.find((c) => c.parentId === root.id && c.name === '装修');
  const furniture = categories.find((c) => c.parentId === root.id && c.name === '家居');
  if (repair || renovate || furniture) {
    const target = ensureChild('装修维修', 'mci:hammer-screwdriver', 6);
    const olds = [repair, renovate, furniture].filter((c): c is Category => !!c);
    const oldIds = new Set(olds.map((c) => c.id).filter((id) => id !== target.id));
    const seen = new Set(target.keywords.map((k) => k.toLowerCase()));
    const merged = [...target.keywords];
    for (const c of olds) {
      for (const kw of c.keywords) {
        const l = kw.toLowerCase();
        if (seen.has(l)) continue;
        seen.add(l);
        merged.push(kw);
      }
    }
    remapAll(oldIds, target.id);
    categories = categories
      .filter((c) => !oldIds.has(c.id))
      .map((c) => (c.id === target.id ? { ...c, keywords: merged } : c));
  }

  return { ...st, categories, rules, txns, trash, proposals };
}

/** 母婴：合并为 婴儿食品 / 母婴用品 / 母婴服务 三个小类 */
function migrateBabyCategories(st: AppState): AppState {
  const root = st.categories.find((c) => !c.parentId && c.name === '母婴');
  if (!root) return st;

  const groups: Array<{ target: string; icon: string; sort: number; names: string[] }> = [
    {
      target: '婴儿食品',
      icon: 'mci:baby-bottle',
      sort: 0,
      names: ['奶粉', '婴儿食品'],
    },
    {
      target: '母婴用品',
      icon: 'mci:baby-carriage',
      sort: 1,
      names: ['尿布', '玩具', '母婴用品'],
    },
    {
      target: '母婴服务',
      icon: 'mci:human-pregnant',
      sort: 2,
      names: ['月嫂', '母婴服务'],
    },
  ];

  let categories = [...st.categories];
  let rules = [...st.rules];
  let txns = [...st.txns];
  let trash = [...st.trash];
  let proposals = [...st.proposals];

  for (const g of groups) {
    const olds = categories.filter(
      (c) => c.parentId === root.id && g.names.includes(c.name)
    );
    if (olds.length === 0) continue;

    let target =
      olds.find((c) => c.name === g.target) ??
      categories.find((c) => c.parentId === root.id && c.name === g.target);

    if (!target) {
      target = {
        id: uid(),
        name: g.target,
        icon: g.icon,
        color: root.color,
        parentId: root.id,
        keywords: [],
        sortIndex: g.sort,
        enabled: true,
        kind: 'expense',
      };
      categories.push(target);
    }

    const oldIds = new Set(olds.map((c) => c.id).filter((id) => id !== target!.id));
    const seen = new Set(target.keywords.map((k) => k.toLowerCase()));
    const merged = [...target.keywords];
    for (const c of olds) {
      for (const kw of c.keywords) {
        const l = kw.toLowerCase();
        if (seen.has(l)) continue;
        seen.add(l);
        merged.push(kw);
      }
    }

    rules = rules.map((r) =>
      r.targetId && oldIds.has(r.targetId) ? { ...r, targetId: target!.id } : r
    );
    txns = txns.map((x) =>
      x.categoryId && oldIds.has(x.categoryId) ? { ...x, categoryId: target!.id } : x
    );
    trash = trash.map((item) =>
      item.txn.categoryId && oldIds.has(item.txn.categoryId)
        ? { ...item, txn: { ...item.txn, categoryId: target!.id } }
        : item
    );
    proposals = proposals.map((q) => {
      const next = q.targetId && oldIds.has(q.targetId) ? target!.id : q.targetId;
      return next === q.targetId ? q : { ...q, targetId: next };
    });

    categories = categories
      .filter((c) => !oldIds.has(c.id))
      .map((c) => (c.id === target!.id ? { ...c, keywords: merged } : c));
  }

  return { ...st, categories, rules, txns, trash, proposals };
}

/** 清理种子规则里的跨分类重复关键词（只处理 seed 规则，不动用户规则） */
function cleanupExpenseRuleConflicts(st: AppState): AppState {
  const RENAMES: Array<[string, string, string]> = [
    ['花椒', '数字娱乐', '花椒直播'],
    ['疫苗', '宠物医疗', '宠物疫苗'],
    ['狂犬疫苗', '宠物医疗', '宠物狂犬疫苗'],
    ['羊奶粉', '宠物食品', '宠物羊奶粉'],
    ['收纳', '家政保洁', '收纳服务'],
    ['湿巾', '母婴用品', '婴儿湿巾'],
  ];
  const WINNERS: Record<string, string> = {
    保姆: '家政保洁',
    羊奶粉: '婴儿食品',
    盒马: '生鲜',
    叮咚买菜: '生鲜',
    美团买菜: '生鲜',
    朴朴: '生鲜',
    钱大妈: '生鲜',
    永辉: '生鲜',
    掌阅: '数字娱乐',
    桌游: '线下娱乐',
    按摩: '个护服务',
    足疗: '个护服务',
    spa: '个护服务',
    洗浴: '线下娱乐',
    乐高: '母婴用品',
    钟点工: '家政保洁',
    月嫂: '母婴服务',
    足浴: '个护服务',
    停车费: '停车',
    疫苗: '疫苗',
    狂犬疫苗: '疫苗',
    皮肤管理: '个护服务',
    四件套: '生活用品',
    枕头: '生活用品',
    育儿嫂: '母婴服务',
    点读笔: '教育硬件',
    公积金: '房贷',
    礼品: '人情往来',
    礼物: '人情往来',
    打印机: '数码',
    花椒: '做饭食材',
    小说: '数字娱乐',
    收纳: '生活用品',
    湿巾: '生活用品',
    车位费: '停车',
    无印良品: '生活用品',
  };
  const INCOME_WINNERS: Record<string, string> = {
    收红包: '红包收入',
    红包收入: '红包收入',
    群红包: '红包收入',
    微信红包收入: '红包收入',
    压岁钱: '人情往来',
    压岁钱收入: '人情往来',
    退款: '退款',
    退款到账: '退款',
    退货退款: '退款',
    退货款: '退款',
    退差价: '退款',
    退运费: '退款',
    运费退回: '退款',
    微信收款: '个体经营',
    支付宝收款: '个体经营',
    收款码: '个体经营',
    意外之财: '其他款项',
  };
  const catNameById = new Map(st.categories.map((c) => [c.id, c.name]));
  const catKindById = new Map(st.categories.map((c) => [c.id, c.kind]));
  const DELETE_KEYWORDS = new Set([
    '药',
    '书',
    '笔',
    '鞋',
    '包',
    '床',
    '灯',
    '袜',
    '串',
    '无卡支付',
  ]);

  const categories = st.categories.map((c) => {
    if (c.name === '杂项') {
      return { ...c, keywords: c.keywords.filter((k) => k !== '打印费') };
    }
    return c;
  });

  const rules = st.rules
    .map((r) => {
      if (r.kind !== 'category' || !r.targetId || r.provenance !== 'seed') return r;
      const name = catNameById.get(r.targetId);
      const rn = RENAMES.find(
        ([kw, oldTarget]) => r.keyword === kw && oldTarget === name
      );
      return rn ? { ...r, keyword: rn[2] } : r;
    })
    .filter((r) => {
      if (r.kind !== 'category' || !r.targetId || r.provenance !== 'seed') return true;
      if (r.provenance === 'seed' && DELETE_KEYWORDS.has((r.keyword ?? '').toLowerCase())) {
        return false;
      }
      const kw = (r.keyword ?? '').toLowerCase();
      const winner =
        (catKindById.get(r.targetId) === 'income' ? INCOME_WINNERS[kw] : undefined) ??
        WINNERS[kw];
      if (!winner) return true;
      const name = catNameById.get(r.targetId);
      return !name || name === winner;
    });

  return { ...st, categories, rules };
}

/** 经营收入：闲鱼转卖并入旧物出售 */
function migrateBusinessCategories(st: AppState): AppState {
  const root = st.categories.find((c) => !c.parentId && c.name === '经营收入');
  if (!root) return st;

  const old = st.categories.find(
    (c) => c.parentId === root.id && c.name === '闲鱼转卖'
  );
  if (!old) return st;

  let categories = [...st.categories];
  let target = categories.find(
    (c) => c.parentId === root.id && c.name === '旧物出售'
  );

  if (!target) {
    target = {
      id: uid(),
      name: '旧物出售',
      icon: 'mci:recycle',
      color: root.color,
      parentId: root.id,
      keywords: [],
      sortIndex: 4,
      enabled: true,
      kind: 'income',
    };
    categories.push(target);
  }

  const seen = new Set(target.keywords.map((k) => k.toLowerCase()));
  const merged = [...target.keywords];
  for (const kw of old.keywords) {
    const l = kw.toLowerCase();
    if (seen.has(l)) continue;
    seen.add(l);
    merged.push(kw);
  }

  return {
    ...st,
    categories: categories
      .filter((c) => c.id !== old!.id)
      .map((c) => (c.id === target!.id ? { ...c, keywords: merged } : c)),
    rules: st.rules.map((r) =>
      r.targetId === old!.id ? { ...r, targetId: target!.id } : r
    ),
    txns: st.txns.map((x) =>
      x.categoryId === old!.id ? { ...x, categoryId: target!.id } : x
    ),
    trash: st.trash.map((item) =>
      item.txn.categoryId === old!.id
        ? { ...item, txn: { ...item.txn, categoryId: target!.id } }
        : item
    ),
    proposals: st.proposals.map((q) =>
      q.targetId === old!.id ? { ...q, targetId: target!.id } : q
    ),
  };
}

/** 收入侧保险理财：恢复大类、改名为投资收入、把三个小类挂回去 */
function migrateIncomeInsurance(st: AppState): AppState {
  const EXPENSE_NAME = '保险理财';
  const INCOME_CHILDREN = ['投资收入', '投资收益', '保险理赔', '租金收入'];

  const expenseRoot = st.categories.find(
    (c) => !c.parentId && c.name === EXPENSE_NAME && c.kind === 'expense'
  );
  let incomeRoot = st.categories.find(
    (c) => !c.parentId && c.name === EXPENSE_NAME && c.kind === 'income'
  );

  let categories = [...st.categories];

  if (!incomeRoot) {
    incomeRoot = {
      id: uid(),
      name: EXPENSE_NAME,
      icon: 'trending-up',
      color: '#AF52DE',
      parentId: undefined,
      keywords: [],
      sortIndex: 12,
      enabled: true,
      kind: 'income',
    };
    categories.push(incomeRoot);
  }

  categories = categories.map((c) => {
    if (c.kind !== 'income' || !INCOME_CHILDREN.includes(c.name)) return c;
    const parentExists = c.parentId
      ? categories.some((p) => p.id === c.parentId)
      : false;
    const parentIsExpense = !!expenseRoot && c.parentId === expenseRoot.id;
    const name = c.name === '投资收益' ? '投资收入' : c.name;
    if (!parentExists || parentIsExpense) {
      return { ...c, name, parentId: incomeRoot!.id };
    }
    return name === c.name ? c : { ...c, name };
  });

  return { ...st, categories };
}

/** 收入侧资金往来：恢复大类，合并为四个小类 */
function migrateIncomeFunds(st: AppState): AppState {
  const NAME = '资金往来';
  let incomeRoot = st.categories.find(
    (c) => !c.parentId && c.name === NAME && c.kind === 'income'
  );
  let categories = [...st.categories];

  if (!incomeRoot) {
    incomeRoot = {
      id: uid(),
      name: NAME,
      icon: 'swap-horizontal',
      color: '#5AC8FA',
      parentId: undefined,
      keywords: [],
      sortIndex: 13,
      enabled: true,
      kind: 'income',
    };
    categories.push(incomeRoot);
  }

  const targets = [
    { name: '退款返现', icon: 'mci:cash-refund', sort: 0, from: ['报销款', '押金退回'] },
    { name: '他人还款', icon: 'mci:cash-check', sort: 1, from: ['转账收款', '借款收回'] },
    { name: '人情往来', icon: 'mci:hand-heart', sort: 2, from: [] as string[] },
    { name: '退税收入', icon: 'mci:file-percent', sort: 3, from: [] as string[] },
  ];

  let rules = [...st.rules];
  let txns = [...st.txns];
  let trash = [...st.trash];
  let proposals = [...st.proposals];

  for (const def of targets) {
    let target = categories.find(
      (c) => c.kind === 'income' && c.name === def.name && c.parentId === incomeRoot!.id
    );
    if (!target) {
      target = categories.find((c) => c.kind === 'income' && c.name === def.name);
    }
    if (!target) {
      target = {
        id: uid(),
        name: def.name,
        icon: def.icon,
        color: incomeRoot.color,
        parentId: incomeRoot.id,
        keywords: [],
        sortIndex: def.sort,
        enabled: true,
        kind: 'income',
      };
      categories.push(target);
    }

    const olds = categories.filter(
      (c) => c.kind === 'income' && def.from.includes(c.name)
    );
    const oldIds = new Set(olds.map((c) => c.id).filter((id) => id !== target!.id));

    const seen = new Set(target.keywords.map((k) => k.toLowerCase()));
    const merged = [...target.keywords];
    for (const c of olds) {
      for (const kw of c.keywords) {
        const l = kw.toLowerCase();
        if (seen.has(l)) continue;
        seen.add(l);
        merged.push(kw);
      }
    }

    rules = rules.map((r) =>
      r.targetId && oldIds.has(r.targetId) ? { ...r, targetId: target!.id } : r
    );
    txns = txns.map((x) =>
      x.categoryId && oldIds.has(x.categoryId) ? { ...x, categoryId: target!.id } : x
    );
    trash = trash.map((item) =>
      item.txn.categoryId && oldIds.has(item.txn.categoryId)
        ? { ...item, txn: { ...item.txn, categoryId: target!.id } }
        : item
    );
    proposals = proposals.map((q) => {
      const next = q.targetId && oldIds.has(q.targetId) ? target!.id : q.targetId;
      return next === q.targetId ? q : { ...q, targetId: next };
    });

    categories = categories
      .filter((c) => !oldIds.has(c.id))
      .map((c) =>
        c.id === target!.id
          ? { ...c, parentId: incomeRoot!.id, keywords: merged }
          : c
      );
  }

  return { ...st, categories, rules, txns, trash, proposals };
}

const CURRENT_SCHEMA_VERSION = 2;

/** 种子版本升级同步：对齐最新内置分类规则与词典，保留用户停用状态、自定义规则和学习/AI规则 */
export function syncSeedStateOnUpgrade(
  normalized: AppState,
  fresh: AppState = buildSeedState()
): AppState {
  const freshCatById = new Map(fresh.categories.map((c) => [c.id, c]));
  const userCatById = new Map(normalized.categories.map((c) => [c.id, c]));

  const catIdMap = new Map<string, string>();
  const freshCatByUserId = new Map<string, Category>();
  for (const fc of fresh.categories) {
    const parent = fc.parentId ? freshCatById.get(fc.parentId) : undefined;
    const cands = normalized.categories.filter(
      (c) => c.name === fc.name && c.kind === fc.kind
    );
    const exact = parent
      ? cands.find((c) => {
          const p = c.parentId ? userCatById.get(c.parentId) : undefined;
          return p?.name === parent.name;
        })
      : cands.find((c) => !c.parentId);
    const match = exact ?? cands[0];
    if (match) {
      catIdMap.set(fc.id, match.id);
      if (!freshCatByUserId.has(match.id)) {
        freshCatByUserId.set(match.id, fc);
      }
    }
  }
  const mappedSeedCatIds = new Set(catIdMap.values());

  const accById = new Map(normalized.accounts.map((a) => [a.id, a]));
  const accSeedTargetByKw = new Map(
    ACC_SEEDS.map(([kw, targetName]) => [kw.toLowerCase(), targetName])
  );

  const key = (r: { kind: string; keyword?: string; targetId?: string }) =>
    `${r.kind}|${(r.keyword ?? '').toLowerCase()}|${r.targetId ?? ''}`;

  // 记录用户手动关闭过的内置规则（非用户覆盖压制）
  const userDisabledSeedKeys = new Set<string>();
  const userDisabledUnboundAccKws = new Set<string>();
  for (const r of normalized.rules) {
    if (r.provenance === 'seed' && !r.enabled && !r.suppressedBy) {
      userDisabledSeedKeys.add(key(r));
      if (r.kind === 'account' && !r.targetId && r.keyword) {
        userDisabledUnboundAccKws.add(r.keyword.toLowerCase());
      }
    }
  }

  // 构建最新内置规则全集：分类规则按 ID 映射，账户规则按用户已有账户实例化
  const mappedFreshRules: Rule[] = [];
  const freshSeedCatByKey = new Map<string, Rule>();
  for (const fr of fresh.rules) {
    if (fr.provenance !== 'seed' || fr.kind !== 'category' || !fr.targetId) continue;
    const targetId = catIdMap.get(fr.targetId);
    if (!targetId) continue;
    const next = { ...fr, targetId };
    mappedFreshRules.push(next);
    freshSeedCatByKey.set(key(next), next);
  }

  const freshAccSeeds = buildAccountSeedRulesForAccounts(normalized.accounts, true);
  const freshSeedAccByKey = new Map<string, Rule>();
  for (const ar of freshAccSeeds) {
    mappedFreshRules.push(ar);
    freshSeedAccByKey.set(key(ar), ar);
  }

  // 先清掉指向不存在分类/账户的规则；对旧内置种子规则，若已从最新种子移除/改迁则同步删除
  const alive = (r: Rule) => {
    if (r.kind === 'account') {
      if (r.targetId && !accById.has(r.targetId)) return false;
      if (!r.targetId && !r.targetName) return false;
      if (r.provenance !== 'seed') return true;
      const kl = (r.keyword ?? '').toLowerCase();
      const expectedTarget = accSeedTargetByKw.get(kl);
      if (!expectedTarget) return false;
      if (!r.targetId) return freshSeedAccByKey.has(key(r));
      if (freshSeedAccByKey.has(key(r))) return true;
      // 若同银行有多张卡且用户手工改绑到另一张卡，只要卡类型与新种子一致仍保留
      const matched = matchAccountForSeedTarget(expectedTarget, [accById.get(r.targetId)!]);
      return !!matched;
    }
    if (!r.targetId) return false;
    if (!normalized.categories.some((c) => c.id === r.targetId)) return false;
    if (r.provenance === 'seed' && mappedSeedCatIds.has(r.targetId)) {
      return freshSeedCatByKey.has(key(r));
    }
    return true;
  };

  const rules = normalized.rules.filter(alive);
  const indexOf = new Map<string, number>();
  rules.forEach((r, i) => indexOf.set(key(r), i));

  for (const next of mappedFreshRules) {
    const k = key(next);
    const i = indexOf.get(k);
    const keepDisabled =
      userDisabledSeedKeys.has(k) ||
      (next.kind === 'account' &&
        !!next.keyword &&
        userDisabledUnboundAccKws.has(next.keyword.toLowerCase()));
    if (i === undefined) {
      indexOf.set(k, rules.length);
      rules.push(keepDisabled ? { ...next, enabled: false } : next);
    } else if (rules[i].provenance === 'seed') {
      if (rules[i].priority !== next.priority || (keepDisabled && rules[i].enabled)) {
        rules[i] = {
          ...rules[i],
          priority: next.priority,
          enabled: keepDisabled ? false : rules[i].enabled,
        };
      }
    }
  }

  // 最终去重：同「类型 + 关键词 + 目标」只留一条
  const dedupSeen = new Map<string, number>();
  const finalRules: Rule[] = [];
  for (const r of rules) {
    const k = key(r);
    const i = dedupSeen.get(k);
    if (i === undefined) {
      dedupSeen.set(k, finalRules.length);
      finalRules.push(r);
    } else {
      const cur = finalRules[i];
      if (r.provenance === 'seed' && cur.provenance === 'seed') {
        if (r.priority > cur.priority) finalRules[i] = r;
      } else if (cur.provenance === 'seed' && r.provenance !== 'seed') {
        // 用户规则优先，丢掉重复种子
        finalRules[i] = r;
      }
    }
  }

  // 各分类范围内按关键词去重（只处理种子规则）
  let cleaned = finalRules;
  for (const rootName of [
    '资金往来', '购物', '教育', '餐饮', '交通', '休闲娱乐', '住房', '宠物',
    '保险理财', '医疗健康', '母婴', '其他支出',
    '职业收入', '经营收入', '好运收入', '生活费', '其他收入',
  ]) {
    for (const root of normalized.categories.filter(
      (c) => c.name === rootName && !c.parentId
    )) {
      const ids = new Set<string>([
        root.id,
        ...normalized.categories
          .filter((c) => c.parentId === root.id)
          .map((c) => c.id),
      ]);
      const best = new Map<string, number>();
      const drop = new Set<number>();
      cleaned.forEach((r, i) => {
        if (
          r.kind !== 'category' ||
          !r.targetId ||
          !ids.has(r.targetId) ||
          r.provenance !== 'seed'
        ) {
          return;
        }
        const k = (r.keyword ?? '').toLowerCase();
        const cur = best.get(k);
        if (cur === undefined) {
          best.set(k, i);
        } else if (r.priority > cleaned[cur].priority) {
          drop.add(cur);
          best.set(k, i);
        } else {
          drop.add(i);
        }
      });
      if (drop.size > 0) cleaned = cleaned.filter((_, i) => !drop.has(i));
    }
  }

  // 统计用户非种子规则关键词，清理已退役内置关键词的同时保留用户规则关键词
  const userRuleKwsByCat = new Map<string, Set<string>>();
  for (const r of cleaned) {
    if (r.kind !== 'category' || r.provenance === 'seed' || !r.targetId || !r.keyword) {
      continue;
    }
    if (!userRuleKwsByCat.has(r.targetId)) {
      userRuleKwsByCat.set(r.targetId, new Set());
    }
    userRuleKwsByCat.get(r.targetId)!.add(r.keyword.toLowerCase());
  }

  // 分类关键词同步对齐最新种子（清掉已退役旧内置词，补齐新增内置词）
  const mergedCategories = normalized.categories.map((c) => {
    const fc = freshCatByUserId.get(c.id);
    if (!fc) return c;
    const fcLower = new Set(fc.keywords.map((k) => k.toLowerCase()));
    const userKws = userRuleKwsByCat.get(c.id);
    const seenKw = new Set<string>();
    const nextKeywords: string[] = [];

    for (const k of c.keywords) {
      const kl = k.toLowerCase();
      if (seenKw.has(kl)) continue;
      if (fcLower.has(kl) || userKws?.has(kl)) {
        seenKw.add(kl);
        nextKeywords.push(k);
      }
    }
    for (const k of fc.keywords) {
      const kl = k.toLowerCase();
      if (seenKw.has(kl)) continue;
      if (userDisabledSeedKeys.has(`category|${kl}|${c.id}`)) continue;
      seenKw.add(kl);
      nextKeywords.push(k);
    }
    return { ...c, keywords: nextKeywords };
  });

  const upgradedCategories = upgradeDefaultCategoryIcons(mergedCategories).categories;

  return cleanupExpenseRuleConflicts(
    migrateStickerKeyword(
      migrateAccountRules(
        syncDisabledRuleKeywords(
          disableSeedOverriddenByUser(
            collapseUserRuleScopes({
              ...normalized,
              version: CURRENT_SCHEMA_VERSION,
              seedVersion: SEED_VERSION,
              categories: upgradedCategories,
              rules: dedupeRuleList(cleaned),
            })
          )
        )
      )
    )
  );
}

/** 新建账户并自动为其挂载内置账户规则，同时保留用户已有/停用规则 */
export function applyAddAccountState(s: AppState, input: NewAccountInput): AppState {
  const maxSort = s.accounts.reduce((m, a) => Math.max(m, a.sortIndex), -1);
  const rawAccount: Account = {
    id: uid(),
    name: input.name,
    icon: input.icon,
    kind: input.kind,
    group: input.group,
    balance: roundMoney(input.balance),
    openingBalance: roundMoney(input.balance),
    cardTail: input.cardTail,
    cardType: input.cardType,
    repaymentDay:
      input.kind === 'liability' &&
      typeof input.repaymentDay === 'number' &&
      Number.isInteger(input.repaymentDay) &&
      input.repaymentDay >= 1 &&
      input.repaymentDay <= 31
        ? input.repaymentDay
        : undefined,
    note: input.note,
    imageUri: input.imageUri,
    bankId: input.bankId,
    brand: input.brand,
    bankShort: input.bankShort,
    bankColor: input.bankColor,
    custom: true,
    sortIndex: maxSort + 1,
  };
  const applied = applyIconOnly(rawAccount);
  const migrated = migrateAccountRules({
    ...s,
    accounts: [...s.accounts, applied],
  });

  const existingKeys = new Set(
    migrated.rules
      .filter((r) => r.kind === 'account')
      .map((r) => `${(r.keyword ?? '').toLowerCase()}|${r.targetId ?? ''}`)
  );
  const extraSeedRules = buildAccountSeedRulesForAccounts([applied], false).filter(
    (r) => !existingKeys.has(`${(r.keyword ?? '').toLowerCase()}|${r.targetId ?? ''}`)
  );
  if (extraSeedRules.length === 0) return migrated;

  return {
    ...migrated,
    rules: dedupeRuleList([...migrated.rules, ...extraSeedRules]),
  };
}

const EMPTY_BOOT_STATE: AppState = {
  categories: [],
  accounts: [],
  rules: [],
  txns: [],
  trash: [],
  budgets: {},
  proposals: [],
  parseRules: [],
  parseProposals: [],
  aiSettings: { autoEnrichKeywords: false },
  profile: { name: '我的账本', firstOpenAt: Date.now() },
  theme: { accent: DEFAULT_ACCENT, background: DEFAULT_BG, mode: 'system' },
  seedVersion: SEED_VERSION,
  version: CURRENT_SCHEMA_VERSION,
};

type LoadResult =
  | { status: 'empty' }
  | { status: 'ok'; parsed: AppState; raw: string; fromBackup: boolean }
  | { status: 'corrupt' };

/**
 * 读取持久化状态：
 * 主存储 → 备份存储。主存储解析失败时先把原文留档，再用备份继续。
 * 只要主存储或备份非空却损坏，就返回 'corrupt' 触发 loadError，绝不静默覆盖老数据。
 */
async function loadStoredState(): Promise<LoadResult> {
  const primary = await AsyncStorage.getItem(STORAGE_KEY);
  let sawAnyData = primary !== null;
  if (primary) {
    try {
      const parsed = JSON.parse(primary) as AppState;
      if (Array.isArray(parsed?.categories) && parsed.categories.length > 0) {
        return { status: 'ok', parsed, raw: primary, fromBackup: false };
      }
    } catch {
      // fall through to backup
    }
    try {
      await AsyncStorage.setItem(CORRUPT_KEY, primary);
    } catch {
      // ignore
    }
  }

  const backup = await AsyncStorage.getItem(BACKUP_KEY);
  if (backup !== null) sawAnyData = true;
  if (backup) {
    try {
      const parsed = JSON.parse(backup) as AppState;
      if (Array.isArray(parsed?.categories) && parsed.categories.length > 0) {
        return { status: 'ok', parsed, raw: backup, fromBackup: true };
      }
    } catch {
      // ignore
    }
  }

  return sawAnyData ? { status: 'corrupt' } : { status: 'empty' };
}

/** 备份最多每天写一次；切后台时会强制刷新，避免每次启动都多写 600KB。 */
async function refreshBackupIfStale(raw: string): Promise<void> {
  try {
    const at = Number(await AsyncStorage.getItem(BACKUP_AT_KEY));
    if (Number.isFinite(at) && at > 0 && Date.now() - at < 24 * 60 * 60 * 1000) {
      return;
    }
    await AsyncStorage.setItem(BACKUP_KEY, raw);
    await AsyncStorage.setItem(BACKUP_AT_KEY, String(Date.now()));
  } catch {
    // 备份失败不影响主流程
  }
}

export type StoreActions = Omit<
  Store,
  'ready' | 'loadError' | 'state' | 'parseEvolutionJob' | 'lastParseAppliedMsg'
>;
const StoreContext = createContext<Store | null>(null);
const StoreActionsContext = createContext<StoreActions | null>(null);

export function applyAcceptParseProposal(
  s: AppState,
  id: string,
  now = Date.now()
): AppState {
  const curProposals = s.parseProposals ?? [];
  const p = curProposals.find((x) => x.id === id);
  if (!p || p.status !== 'pending') return s;

  const curRules = s.parseRules ?? [];
  const allSpecs = [p.rule, ...(p.extraRules ?? [])];
  let nextRules = [...curRules];

  for (const spec of allSpecs) {
    const trigKey = (spec.trigger ?? '').trim().toLowerCase();
    const patKey = spec.pattern.trim().toLowerCase();
    const targetRule = spec.replacesRuleId
      ? nextRules.find((r) => r.id === spec.replacesRuleId)
      : nextRules.find(
          (r) =>
            r.kind === spec.kind &&
            (r.trigger ?? '').trim().toLowerCase() === trigKey &&
            r.pattern.trim().toLowerCase() === patKey
        );
    if (targetRule) {
      const evolved: ParseRule = {
        ...targetRule,
        ...spec,
        origin: 'ai_evolved',
        enabled: true,
        updatedAt: now,
      };
      nextRules = nextRules.map((r) => (r.id === targetRule.id ? evolved : r));
    } else {
      const fresh: ParseRule = {
        ...spec,
        id: uid(),
        enabled: true,
        hitCount: 0,
        createdAt: now,
        updatedAt: now,
      };
      nextRules = [fresh, ...nextRules];
    }
  }

  return {
    ...s,
    parseRules: nextRules,
    parseProposals: curProposals.map((x) =>
      x.id === id ? { ...x, status: 'accepted' as const } : x
    ),
  };
}

export function applyToggleParseRule(
  s: AppState,
  id: string,
  enabled: boolean,
  now = Date.now()
): AppState {
  const cur = s.parseRules ?? [];
  let changed = false;
  const next = cur.map((r) => {
    if (r.id !== id || r.enabled === enabled) return r;
    changed = true;
    return { ...r, enabled, updatedAt: now };
  });
  return changed ? { ...s, parseRules: next } : s;
}

export function applyDeleteParseRule(s: AppState, id: string): AppState {
  const cur = s.parseRules ?? [];
  const next = cur.filter((r) => r.id !== id);
  return next.length === cur.length ? s : { ...s, parseRules: next };
}

export function findRuleConflict(
  rules: Rule[],
  categories: Category[],
  params: {
    kind: 'category' | 'account';
    catKind?: CategoryKind;
    keyword: string;
    targetId?: string;
    editingId?: string;
  }
): { type: 'same' | 'conflict'; existing: Rule; targetName: string } | undefined {
  const kwLower = params.keyword.trim().toLowerCase();
  if (!kwLower) return undefined;
  const catById = new Map(categories.map((c) => [c.id, c]));
  for (const r of rules) {
    if (params.editingId && r.id === params.editingId) continue;
    if (r.kind !== params.kind) continue;
    if ((r.keyword ?? '').trim().toLowerCase() !== kwLower) continue;
    if (r.kind === 'category') {
      const existingKind = r.targetId ? catById.get(r.targetId)?.kind : undefined;
      if (params.catKind && existingKind && existingKind !== params.catKind) continue;
    }
    const targetName =
      r.kind === 'category'
        ? (r.targetId ? catById.get(r.targetId)?.name : undefined) ?? '未知分类'
        : r.targetName ?? '其它账户';
    if (params.targetId && r.targetId === params.targetId) {
      if (r.enabled) {
        return { type: 'same', existing: r, targetName };
      }
      continue;
    }
    return { type: 'conflict', existing: r, targetName };
  }
  return undefined;
}

export function applyUpdateRule(
  s: AppState,
  id: string,
  patch: Partial<Rule>,
  now = Date.now()
): AppState {
  const current = s.rules.find((r) => r.id === id);
  if (!current) return s;

  const trimmedKw =
    patch.keyword !== undefined ? patch.keyword.trim() : undefined;
  if (patch.keyword !== undefined && !trimmedKw) {
    return s;
  }
  const nextPatch: Partial<Rule> =
    trimmedKw !== undefined ? { ...patch, keyword: trimmedKw } : patch;

  const nextKeyword = nextPatch.keyword ?? current.keyword;
  const nextTargetId =
    nextPatch.targetId !== undefined ? nextPatch.targetId : current.targetId;
  const changedKeywordOrTarget =
    (nextPatch.keyword !== undefined && nextPatch.keyword !== current.keyword) ||
    (nextPatch.targetId !== undefined && nextPatch.targetId !== current.targetId);

  const catKindMap = new Map(s.categories.map((c) => [c.id, c.kind]));
  const currentScope =
    current.kind === 'category'
      ? `category|${catKindMap.get(nextTargetId ?? '') ?? catKindMap.get(current.targetId ?? '') ?? ''}`
      : 'account';

  let rules = s.rules.map((r) => {
    if (r.id !== id) return r;
    const next = { ...r, ...nextPatch };
    if (
      r.provenance === 'seed' &&
      (nextPatch.keyword !== undefined || nextPatch.targetId !== undefined) &&
      (nextPatch.keyword !== r.keyword || nextPatch.targetId !== r.targetId)
    ) {
      next.edited = true;
    }
    if (nextPatch.keyword !== undefined || nextPatch.targetId !== undefined) {
      next.priority = Math.max(next.priority, 95);
    }
    if (r.kind === 'account' && nextPatch.targetId !== undefined) {
      const acc = s.accounts.find((a) => a.id === nextPatch.targetId);
      if (acc) next.targetName = acc.name;
    }
    next.createdAt = now;
    return next;
  });

  // 改名或改目标后，移除同范围内同关键词的冲突旧规则，再统一去重
  if (changedKeywordOrTarget) {
    const kwLow = nextKeyword.trim().toLowerCase();
    rules = rules.filter((r) => {
      if (r.id === id || r.kind !== current.kind) return true;
      if ((r.keyword ?? '').trim().toLowerCase() !== kwLow) return true;
      const rScope =
        r.kind === 'category'
          ? `category|${catKindMap.get(r.targetId ?? '') ?? ''}`
          : 'account';
      return rScope !== currentScope;
    });
  }

  if (nextPatch.enabled === false) {
    const key = `${current.kind}|${(current.keyword ?? '').toLowerCase()}|${current.targetId ?? ''}`;
    rules = rules.map((r) =>
      `${r.kind}|${(r.keyword ?? '').toLowerCase()}|${r.targetId ?? ''}` === key
        ? { ...r, enabled: false }
        : r
    );
  }

  rules = dedupeRuleList(rules);

  const next = { ...s, rules };
  if (nextPatch.enabled === false) return syncDisabledRuleKeywords(next);
  if (nextPatch.enabled === true || changedKeywordOrTarget) {
    const updated = rules.find((r) => r.id === id);
    if (updated?.kind === 'category' && updated.enabled) {
      return addKeywordToCategory(next, updated.targetId, updated.keyword);
    }
  }
  return next;
}

export function applyAddCategory(
  s: AppState,
  input: NewCategoryInput
): { state: AppState; error?: string } {
  const cleanName = (input.name ?? '').trim().slice(0, 16);
  if (!cleanName) return { state: s, error: '分类名称不能为空' };

  if (input.parentId) {
    const parent = s.categories.find((c) => c.id === input.parentId);
    if (!parent || parent.kind !== input.kind || parent.parentId) {
      return { state: s, error: '上级分类无效，小类只能挂在大类下' };
    }
  }

  const siblings = input.parentId
    ? s.categories.filter((c) => c.parentId === input.parentId)
    : s.categories.filter((c) => !c.parentId && c.kind === input.kind);

  const dup = siblings.some(
    (c) => c.name.trim().toLowerCase() === cleanName.toLowerCase()
  );
  if (dup) {
    return { state: s, error: `同级下已有「${cleanName}」` };
  }

  const seen = new Set<string>();
  const keywords: string[] = [];
  for (const raw of [cleanName, ...(input.keywords ?? [])]) {
    const value = (raw ?? '').trim();
    if (!value) continue;
    const lower = value.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    keywords.push(value);
  }

  const maxSort = siblings.reduce((m, c) => Math.max(m, c.sortIndex ?? 0), -1);
  const category: Category = {
    id: uid(),
    name: cleanName,
    icon: input.icon,
    color: input.color,
    parentId: input.parentId,
    keywords,
    sortIndex: maxSort + 1,
    enabled: true,
    kind: input.kind,
  };
  return { state: { ...s, categories: [...s.categories, category] } };
}

export function applyUpdateCategory(
  s: AppState,
  id: string,
  patch: Partial<Category>
): { state: AppState; error?: string } {
  const current = s.categories.find((c) => c.id === id);
  if (!current) return { state: s };

  const nextPatch: Partial<Category> = { ...patch };
  if (nextPatch.name !== undefined) {
    const cleanName = nextPatch.name.trim().slice(0, 16);
    if (!cleanName) return { state: s, error: '分类名称不能为空' };
    const dup = s.categories.some(
      (c) =>
        c.id !== id &&
        c.kind === current.kind &&
        (c.parentId ?? '') === (current.parentId ?? '') &&
        c.name.trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (dup) return { state: s, error: `同级下已有「${cleanName}」` };
    nextPatch.name = cleanName;
  }

  if (nextPatch.keywords !== undefined) {
    const seen = new Set<string>();
    const deduped: string[] = [];
    for (const raw of nextPatch.keywords) {
      const v = (raw ?? '').trim();
      if (!v) continue;
      const lower = v.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      deduped.push(v);
    }
    nextPatch.keywords = deduped;
  }

  const enableParentId =
    nextPatch.enabled === true && current.parentId ? current.parentId : undefined;

  return {
    state: {
      ...s,
      categories: s.categories.map((c) => {
        if (c.id === id) return { ...c, ...nextPatch };
        if (enableParentId && c.id === enableParentId && !c.enabled) {
          return { ...c, enabled: true };
        }
        return c;
      }),
    },
  };
}

export function applyMergeCategory(
  s: AppState,
  sourceId: string,
  targetId: string
): AppState {
  if (sourceId === targetId) return s;
  const source = s.categories.find((c) => c.id === sourceId);
  const target = s.categories.find((c) => c.id === targetId);
  if (!source || !target) return s;
  if (source.kind !== target.kind || source.parentId !== target.parentId) return s;
  const sourceHasChildren = s.categories.some((c) => c.parentId === sourceId);
  const targetHasChildren = s.categories.some((c) => c.parentId === targetId);
  // 两边都有小类时合并会产生同名冲突，先让用户处理掉一边。
  if (sourceHasChildren && targetHasChildren) return s;

  const seen = new Set((target.keywords ?? []).map((k) => k.toLowerCase()));
  const keywords = [...(target.keywords ?? [])];
  for (const raw of [source.name, ...(source.keywords ?? [])]) {
    const value = (raw ?? '').trim();
    if (!value) continue;
    const lower = value.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    keywords.push(value);
  }

  const rules = dedupeRuleList(
    s.rules.map((r) => (r.targetId === sourceId ? { ...r, targetId } : r))
  );
  const txns = s.txns.map((t) =>
    t.categoryId === sourceId
      ? {
          ...t,
          categoryId: targetId,
          status: t.status === 'pending' ? ('auto' as TxnStatus) : t.status,
        }
      : t
  );
  const trash = (s.trash ?? []).map((item) =>
    item.txn.categoryId === sourceId
      ? { ...item, txn: { ...item.txn, categoryId: targetId } }
      : item
  );
  const proposals = s.proposals.map((p) =>
    p.targetId === sourceId ? { ...p, targetId, targetName: target.name } : p
  );

  return {
    ...s,
    categories: s.categories
      .filter((c) => c.id !== sourceId)
      .map((c) => {
        if (c.id === targetId) return { ...c, keywords };
        if (sourceHasChildren && c.parentId === sourceId) {
          return { ...c, parentId: targetId };
        }
        return c;
      }),
    rules,
    txns,
    trash,
    proposals,
  };
}

export function applyRemoveCategory(
  s: AppState,
  id: string
): { state: AppState; error?: string } {
  const target = s.categories.find((c) => c.id === id);
  if (!target) return { state: s };

  const ids = new Set<string>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const c of s.categories) {
      if (c.parentId && ids.has(c.parentId) && !ids.has(c.id)) {
        ids.add(c.id);
        grew = true;
      }
    }
  }

  const remainingSameKind = s.categories.filter(
    (c) => c.kind === target.kind && !ids.has(c.id)
  );
  if (remainingSameKind.length === 0) {
    return { state: s, error: '至少保留一个支出或收入分类' };
  }

  const fallback = target.parentId;
  const txns = s.txns.map((t) => {
    if (!t.categoryId || !ids.has(t.categoryId)) return t;
    return {
      ...t,
      categoryId: fallback,
      status: fallback ? ('confirmed' as const) : ('pending' as const),
      matchedRuleId: undefined,
    };
  });
  const trash = (s.trash ?? []).map((item) => {
    if (!item.txn.categoryId || !ids.has(item.txn.categoryId)) return item;
    return {
      ...item,
      txn: {
        ...item.txn,
        categoryId: fallback,
        status: (fallback ? 'confirmed' : 'pending') as TxnStatus,
      },
    };
  });

  return {
    state: {
      ...s,
      categories: s.categories.filter((c) => !ids.has(c.id)),
      txns,
      trash,
      rules: s.rules.filter(
        (r) => r.kind !== 'category' || !r.targetId || !ids.has(r.targetId)
      ),
      proposals: s.proposals.filter(
        (p) => p.kind !== 'category' || !ids.has(p.targetId)
      ),
    },
  };
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AppState>(EMPTY_BOOT_STATE);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [loadSeq, setLoadSeq] = useState(0);
  const [parseEvolutionJob, setParseEvolutionJob] = useState<ParseEvolutionJob | null>(null);
  const [lastParseAppliedMsg, setLastParseAppliedMsg] = useState('');
  const evolutionSignalRef = useRef<{ cancelled: boolean; jobId: string } | null>(null);
  const appliedMsgTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (appliedMsgTimerRef.current) {
        clearTimeout(appliedMsgTimerRef.current);
        appliedMsgTimerRef.current = null;
      }
    };
  }, []);
  const loaded = useRef(false);
  const stateRef = useRef(state);
  stateRef.current = state;
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const writeChain = useRef<Promise<void>>(Promise.resolve());

  /** 串行写盘，避免连续 setState 时 AsyncStorage 调用互相覆盖。 */
  const persist = useCallback((withBackup: boolean) => {
    let payload: string;
    try {
      payload = JSON.stringify(stateRef.current);
    } catch (e) {
      console.warn('[store] serialize failed', e);
      return;
    }
    writeChain.current = writeChain.current.then(async () => {
      try {
        await AsyncStorage.setItem(STORAGE_KEY, payload);
        if (withBackup) {
          await AsyncStorage.setItem(BACKUP_KEY, payload);
          await AsyncStorage.setItem(BACKUP_AT_KEY, String(Date.now()));
        }
      } catch (e) {
        console.warn('[store] persist failed', e);
      }
    });
  }, []);

  // 自动迁移老版本存储的绝对路径账户图标 / 头像到稳定引用 local-image://
  const migratedImagesRef = useRef(false);
  useEffect(() => {
    if (!ready || migratedImagesRef.current) return;
    migratedImagesRef.current = true;
    const live = stateRef.current;
    const isLegacyFile = (u?: string) =>
      !!u && !u.startsWith(LOCAL_IMAGE_PREFIX) && !u.startsWith('data:') && !/^https?:\/\//i.test(u);
    const hasLegacy =
      live.accounts.some((a) => isLegacyFile(a.imageUri)) ||
      isLegacyFile(live.profile.avatarUri);
    if (!hasLegacy) return;

    void (async () => {
      const accMap = new Map<string, string>();
      for (const a of live.accounts) {
        if (!isLegacyFile(a.imageUri)) continue;
        const next = await migrateLegacyImageUri(a.imageUri, 'acc');
        if (next && next !== a.imageUri) accMap.set(a.id, next);
      }
      const nextAvatar = isLegacyFile(live.profile.avatarUri)
        ? await migrateLegacyImageUri(live.profile.avatarUri, 'avatar')
        : undefined;
      const avatarChanged = nextAvatar && nextAvatar !== live.profile.avatarUri;
      if (accMap.size === 0 && !avatarChanged) return;

      setState((s) => ({
        ...s,
        accounts:
          accMap.size > 0
            ? s.accounts.map((a) => (accMap.has(a.id) ? { ...a, imageUri: accMap.get(a.id) } : a))
            : s.accounts,
        profile: avatarChanged ? { ...s.profile, avatarUri: nextAvatar } : s.profile,
      }));
    })();
  }, [ready]);

  useEffect(() => {
    if (!ready) return;
    setActiveLlmModel(
      state.aiSettings?.selectedModelId,
      state.aiSettings?.customModelFilename
    );
  }, [ready, state.aiSettings?.selectedModelId, state.aiSettings?.customModelFilename]);

  const flushPersist = useCallback(async () => {
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    if (loaded.current) {
      persist(false);
    }
    await writeChain.current;
  }, [persist]);

  const retryLoad = useCallback(() => {
    setLoadError(false);
    setReady(false);
    setLoadSeq((n) => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let loadOk = false;
      try {
        const loadResult = await loadStoredState();
        if (cancelled) return;
        if (loadResult.status === 'corrupt') {
          if (!cancelled) setLoadError(true);
          return;
        }
        if (loadResult.status === 'ok') {
          const parsed = loadResult.parsed;
          const raw = loadResult.raw;
          // 主存储坏了、从备份恢复时，先把主存储修好，下次启动就不用再走备份。
          if (loadResult.fromBackup) {
            writeChain.current = writeChain.current.then(async () => {
              await AsyncStorage.setItem(STORAGE_KEY, raw).catch(() => {});
            });
          }
          // 备份写入纳入串行队列，避免与后续 persist() 互相覆盖 BACKUP_KEY
          writeChain.current = writeChain.current.then(() => refreshBackupIfStale(raw));

          let normalized: AppState;
          if (
            (parsed.version ?? 0) >= CURRENT_SCHEMA_VERSION &&
            parsed.seedVersion === SEED_VERSION
          ) {
            normalized = normalize(parsed);
          } else {
            normalized = cleanupExpenseRuleConflicts(
              repairCategoryDuplicates(
                migrateIncomeFunds(
                  migrateIncomeInsurance(
                    migrateBusinessCategories(
                      migrateBabyCategories(
                        migrateHousingCategories(
                          migrateLeisureCategories(
                            migrateTrafficCategories(
                              migrateEducationCategories(migrateDiningCategories(normalize(parsed)))
                            )
                          )
                        )
                      )
                    )
                  )
                )
              )
            );
            normalized = restoreTrafficCategories(normalized);
            normalized = migrateStickerKeyword(normalized);
            normalized = migrateAccountRules(normalized);
            {
              const upgraded = upgradeDefaultCategoryIcons(normalized.categories);
              if (upgraded.changed) {
                normalized = { ...normalized, categories: upgraded.categories };
              }
            }
            normalized = {
              ...normalized,
              version: CURRENT_SCHEMA_VERSION,
              rules: normalized.rules.map((r) =>
                r.provenance !== 'seed' || r.edited
                  ? { ...r, priority: Math.max(r.priority, 95) }
                  : r
              ),
            };
            normalized = collapseUserRuleScopes({
              ...normalized,
              rules: dedupeRuleList(normalized.rules),
            });
            normalized = disableSeedOverriddenByUser(normalized);
            normalized = syncDisabledRuleKeywords(normalized);
          }
          if (parsed.seedVersion === SEED_VERSION) {
            setState(normalized);
          } else {
            setState(syncSeedStateOnUpgrade(normalized));
          }
          } else {
            // 首次全新安装：懒加载创建完整种子数据
            setState({ ...buildSeedState(), version: CURRENT_SCHEMA_VERSION });
          }
        loadOk = true;
      } catch (e) {
        console.warn('[store] load failed', e);
        if (!cancelled) setLoadError(true);
      } finally {
        if (!cancelled) {
          // 只有确认读盘/迁移正常成功时才允许后续自动写盘，绝不静默用种子覆盖异常老数据
          loaded.current = loadOk;
          setReady(loadOk);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadSeq]);

  useEffect(() => {
    if (!loaded.current || !ready) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      saveTimer.current = null;
      persist(false);
    }, 250);
    return () => {
      if (saveTimer.current) {
        clearTimeout(saveTimer.current);
        saveTimer.current = null;
      }
    };
  }, [state, ready, persist]);

  // 切后台/退出前强制落盘并刷新备份；回到前台时检查到期周期账单。
  const runDueRecurringBills = useCallback(() => {
    let createdCount = 0;
    setState((s) => {
      const bills = s.recurringBills ?? [];
      if (bills.length === 0) return s;
      const res = collectDueRecurringTxns(bills, Date.now());
      if (!res.changed) return s;
      createdCount = res.generatedTxns.length;
      const accounts =
        res.generatedTxns.length > 0
          ? applyTxnsDeltaBatch(s.accounts, res.generatedTxns, 1)
          : s.accounts;
      return {
        ...s,
        accounts,
        recurringBills: res.updatedBills,
        txns:
          res.generatedTxns.length > 0
            ? [...res.generatedTxns, ...s.txns]
            : s.txns,
      };
    });
    return createdCount;
  }, []);

  useEffect(() => {
    if (!loaded.current || !ready) return;
    runDueRecurringBills();
  }, [ready, runDueRecurringBills]);

  useEffect(() => {
    const sub = RNAppState.addEventListener('change', (next) => {
      if (!loaded.current || !ready) return;
      if (next === 'active') {
        runDueRecurringBills();
        return;
      }
      if (saveTimer.current) {
        clearTimeout(saveTimer.current);
        saveTimer.current = null;
      }
      persist(true);
    });
    return () => sub.remove();
  }, [ready, persist, runDueRecurringBills]);

  /**
   * 记一笔。
   * 除了写流水，还要同步扣减/增加对应账户的余额：
   *   资产账户：支出 → 余额减少；收入 → 余额增加
   *   负债账户：支出 → 欠款增加；收入(还款) → 欠款减少
   *   互转：走统一 transferAccountDelta 规则
   */
  const addTxn = useCallback((t: Omit<Txn, 'id'>) => {
    const amount = sanitizePositiveAmount(t.amount);
    if (!amount) return;
    setState((s) => {
      const nextTxn: Txn = { ...t, amount, id: uid() };
      let accounts = applyTxnDelta(s.accounts, nextTxn, 1);
      let nextTxns: Txn[] = [nextTxn, ...s.txns];
      let nextSweepRules = s.autoSweepRules;

      // 命中已启用的账户联动互转规则（如「支付宝余额入账 → 自动互转至余额宝」）
      if (nextTxn.direction === 'income' && nextTxn.accountId) {
        const sweepRule = (s.autoSweepRules ?? []).find(
          (r) =>
            r.enabled &&
            r.triggerDirection === 'income' &&
            r.fromAccountId === nextTxn.accountId &&
            r.toAccountId !== nextTxn.accountId
        );
        if (sweepRule) {
          const fromAcc = accounts.find((a) => a.id === sweepRule.fromAccountId);
          const toAcc = accounts.find((a) => a.id === sweepRule.toAccountId);
          if (fromAcc && toAcc) {
            const transferCat =
              s.categories.find((c) => c.name === '转账' && !!c.parentId) ??
              s.categories.find((c) => c.name === '转账');
            const sweepTxn: Txn = {
              id: uid(),
              amount: nextTxn.amount,
              direction: 'transfer',
              accountId: fromAcc.id,
              toAccountId: toAcc.id,
              merchant: `${fromAcc.name} → ${toAcc.name}`,
              note: '自动联动互转',
              date: nextTxn.date + 1000,
              createdAt: Date.now(),
              status: 'auto',
              auto: nextTxn.auto,
              categoryId: transferCat?.id,
            };
            accounts = applyTxnDelta(accounts, sweepTxn, 1);
            nextTxns = [sweepTxn, nextTxn, ...s.txns];
            nextSweepRules = (s.autoSweepRules ?? []).map((r) =>
              r.id === sweepRule.id ? { ...r, hitCount: (r.hitCount ?? 0) + 1 } : r
            );
          }
        }
      }

      return {
        ...s,
        accounts,
        txns: nextTxns,
        ...(nextSweepRules !== s.autoSweepRules ? { autoSweepRules: nextSweepRules } : {}),
      };
    });
  }, []);

  const setTxnDate = useCallback((txnId: string, date: number) => {
    setState((s) => ({
      ...s,
      txns: s.txns.map((t) =>
        t.id === txnId ? { ...t, date } : t
      ),
    }));
  }, []);

  const setTxnMerchant = useCallback((txnId: string, merchant: string) => {
    setState((s) => ({
      ...s,
      txns: s.txns.map((t) =>
        t.id === txnId ? { ...t, merchant } : t
      ),
    }));
  }, []);

  const removeTxn = useCallback((txnId: string) => {
    setState((s) => {
      const txn = s.txns.find((x) => x.id === txnId);
      if (!txn) return s;
      const accounts = applyTxnDelta(s.accounts, txn, -1);
      return {
        ...s,
        accounts,
        txns: s.txns.filter((x) => x.id !== txnId),
        trash: [{ txn, deletedAt: Date.now() }, ...(s.trash ?? [])],
      };
    });
  }, []);

  /** 从回收站恢复：余额按当初记的方向重新作用一次 */
  const restoreTxn = useCallback((txnId: string) => {
    setState((s) => {
      const item = (s.trash ?? []).find((x) => x.txn.id === txnId);
      if (!item) return s;
      const txn = item.txn;
      const accounts = applyTxnDelta(s.accounts, txn, 1);

      return {
        ...s,
        accounts,
        txns: [txn, ...s.txns],
        trash: (s.trash ?? []).filter((x) => x.txn.id !== txnId),
      };
    });
  }, []);

  const purgeTxn = useCallback((txnId: string) => {
    setState((s) => ({
      ...s,
      trash: (s.trash ?? []).filter((x) => x.txn.id !== txnId),
    }));
  }, []);

  const emptyTrash = useCallback(() => {
    setState((s) => ({ ...s, trash: [] }));
  }, []);

  const setTxnDirection = useCallback(
    (txnId: string, direction: 'expense' | 'income') => {
      setState((s) => {
        const txn = s.txns.find((x) => x.id === txnId);
        if (!txn || txn.direction === direction) return s;
        // 成对互转（含转入账户）必须保持 transfer；仅无转入账户的单边互转允许改回普通收支
        if (txn.direction === 'transfer' && txn.toAccountId) return s;

        // 原分类不属于新方向就清掉，避免出现「收入 + 餐饮」这种脏数据
        const cat = txn.categoryId
          ? s.categories.find((c) => c.id === txn.categoryId)
          : undefined;
        const keep = !!cat && cat.kind === direction;

        const nextTxn: Txn = {
          ...txn,
          direction,
          categoryId: keep ? txn.categoryId : undefined,
          matchedRuleId: undefined,
          status: keep ? txn.status : ('pending' as const),
        };

        let accounts = applyTxnDelta(s.accounts, txn, -1);
        accounts = applyTxnDelta(accounts, nextTxn, 1);

        return {
          ...s,
          accounts,
          txns: s.txns.map((t) => (t.id === txnId ? nextTxn : t)),
        };
      });
    },
    []
  );

  const setTxnCategory = useCallback((txnId: string, categoryId: string) => {
    setState((s) => {
      const before = s.txns.find((t) => t.id === txnId);
      const txns = s.txns.map((t) =>
        // 用户手动改过 = confirmed，这是后续学习链路唯一合法的素材
        t.id === txnId ? { ...t, categoryId, status: 'confirmed' as const } : t
      );
      const next: AppState = { ...s, txns };

      if (!before || before.categoryId === categoryId) return next;

      // 学习链路：从这次纠正里提炼一条规则提案（只提案，不写库）
      const outcome = proposeFromCorrection(next, {
        txn: { ...before, categoryId },
        field: 'category',
        targetId: categoryId,
        matchedRuleId: before.matchedRuleId,
      });
      if (!outcome.ok) return next;

      const dup = next.proposals.some(
        (p) =>
          p.status === 'pending' &&
          p.kind === 'category' &&
          p.keyword.toLowerCase() === outcome.proposal.keyword.toLowerCase() &&
          p.targetId === categoryId
      );
      if (dup) return next;

      const kwLow = outcome.proposal.keyword.toLowerCase();
      const cleanedProposals = next.proposals.map((p) =>
        p.status === 'pending' &&
        p.kind === 'category' &&
        (p.keyword.toLowerCase() === kwLow ||
          (!!outcome.proposal.ruleId && p.ruleId === outcome.proposal.ruleId))
          ? { ...p, status: 'rejected' as const }
          : p
      );

      return { ...next, proposals: [outcome.proposal, ...cleanedProposals].slice(0, 20) };
    });
  }, []);

  /** 换账户（或清除账户）：把这笔账对旧账户的影响撤销，再作用到新账户 */
  const setTxnAccount = useCallback((txnId: string, accountId: string | undefined) => {
    setState((s) => {
      const txn = s.txns.find((x) => x.id === txnId);
      // 互转必须走 updateTransfer，两边一起重算；这里不能只改字段。
      if (!txn || txn.direction === 'transfer') return s;

      const patch = { ...txn, accountId };
      if (txn.accountId === accountId) {
        return { ...s, txns: s.txns.map((x) => (x.id === txnId ? patch : x)) };
      }

      let accounts = applyTxnDelta(s.accounts, txn, -1);
      accounts = applyTxnDelta(accounts, patch, 1);

      const updated = s.txns.map((x) => (x.id === txnId ? patch : x));
      const next: AppState = { ...s, accounts, txns: updated };

      // 账户也走学习链路：换账户 = 一次纠正（清除账户时不触发学习；不传分类 matchedRuleId，防止串改分类规则）
      if (accountId && txn.accountId !== accountId) {
        const outcome = proposeFromCorrection(next, {
          txn: { ...txn, accountId },
          field: 'account',
          targetId: accountId,
          matchedRuleId: undefined,
        });
        if (outcome.ok) {
          const kwLow = outcome.proposal.keyword.toLowerCase();
          const dup = next.proposals.some(
            (p) =>
              p.status === 'pending' &&
              p.kind === 'account' &&
              p.keyword.toLowerCase() === kwLow &&
              p.targetId === accountId
          );
          if (!dup) {
            const cleanedProposals = next.proposals.map((p) =>
              p.status === 'pending' &&
              p.kind === 'account' &&
              (p.keyword.toLowerCase() === kwLow ||
                (!!outcome.proposal.ruleId && p.ruleId === outcome.proposal.ruleId))
                ? { ...p, status: 'rejected' as const }
                : p
            );
            next.proposals = [outcome.proposal, ...cleanedProposals].slice(0, 20);
          }
        }
      }

      return next;
    });
  }, []);

  /** 改金额：按差额调整账户余额 */
  const setTxnAmount = useCallback((txnId: string, rawAmount: number) => {
    const amount = sanitizePositiveAmount(rawAmount);
    if (!amount) return;
    setState((s) => {
      const txn = s.txns.find((x) => x.id === txnId);
      // 互转必须走 updateTransfer，两边一起重算；这里不能只改字段。
      if (!txn || txn.direction === 'transfer') return s;

      const patch = { ...txn, amount };
      if (txn.amount === amount) {
        return { ...s, txns: s.txns.map((x) => (x.id === txnId ? patch : x)) };
      }

      let accounts = applyTxnDelta(s.accounts, txn, -1);
      accounts = applyTxnDelta(accounts, patch, 1);

      return { ...s, accounts, txns: s.txns.map((x) => (x.id === txnId ? patch : x)) };
    });
  }, []);

  /**
   * 编辑互转：先撤销旧的互转对两边账户的影响，
   * 再按新的金额和账户作用一次（支持资产/负债符号），避免两边余额对不上。
   */
  const updateTransfer = useCallback(
    (txnId: string, patch: {
      amount?: number;
      accountId?: string;
      toAccountId?: string;
      merchant?: string;
      date?: number;
    }) => {
      setState((s) => {
        const txn = s.txns.find((x) => x.id === txnId);
        if (!txn || txn.direction !== 'transfer') return s;

        const amount =
          typeof patch.amount === 'number'
            ? (sanitizePositiveAmount(patch.amount) ?? txn.amount)
            : txn.amount;

        let fromId = patch.accountId ?? txn.accountId;
        let toId = patch.toAccountId ?? txn.toAccountId;
        if (!fromId || !toId || fromId === toId) {
          fromId = txn.accountId;
          toId = txn.toAccountId;
        }

        const merchant =
          typeof patch.merchant === 'string' && patch.merchant.trim()
            ? patch.merchant.trim()
            : txn.merchant;
        const date =
          typeof patch.date === 'number' && Number.isFinite(patch.date) && patch.date > 0
            ? patch.date
            : txn.date;

        const hasPair =
          !!fromId &&
          !!toId &&
          fromId !== toId &&
          s.accounts.some((a) => a.id === fromId) &&
          s.accounts.some((a) => a.id === toId);

        // 账户被删过：没有两边账户可调整，只更新文字/时间，不改金额与账户引用，避免余额失真。
        if (!hasPair) {
          const textOnlyTxn: Txn = {
            ...txn,
            merchant,
            date,
            status: 'confirmed',
          };
          return {
            ...s,
            txns: s.txns.map((x) => (x.id === txnId ? textOnlyTxn : x)),
          };
        }

        const nextTxn: Txn = {
          ...txn,
          amount,
          accountId: fromId,
          toAccountId: toId,
          merchant,
          date,
          status: 'confirmed',
        };

        let accounts = applyTxnDelta(s.accounts, txn, -1);
        accounts = applyTxnDelta(accounts, nextTxn, 1);

        return {
          ...s,
          accounts,
          txns: s.txns.map((x) => (x.id === txnId ? nextTxn : x)),
        };
      });
    },
    []
  );
  const addRule = useCallback((r: Omit<Rule, 'id' | 'createdAt'>) => {
    setState((s) => {
      const targetKind =
        r.kind === 'category'
          ? s.categories.find((c) => c.id === r.targetId)?.kind ?? ''
          : '';
      const key = `${r.kind}|${(r.keyword ?? '').toLowerCase()}|${targetKind}`;
      const accountTarget =
        r.kind === 'account'
          ? s.accounts.find((a) => a.id === r.targetId)
          : undefined;
      const ruleInput = {
        ...r,
        targetName: accountTarget?.name ?? r.targetName,
      };
      const existing = s.rules.find((x) => {
        const xKind =
          x.kind === 'category'
            ? s.categories.find((c) => c.id === x.targetId)?.kind ?? ''
            : '';
        return `${x.kind}|${(x.keyword ?? '').toLowerCase()}|${xKind}` === key;
      });

      // 所有自定义规则已面向全部用户免费放开（不再限制条数）
      const kwLow = (r.keyword ?? '').trim().toLowerCase();
      const markMatchedProposals = (props: Proposal[]) =>
        props.map((p) =>
          p.status === 'pending' &&
          p.kind === r.kind &&
          p.targetId === r.targetId &&
          p.keyword.toLowerCase() === kwLow
            ? { ...p, status: 'accepted' as const }
            : p
        );

      if (existing) {
        // 同一个关键词只能指向一个目标：手动添加时迁移旧规则，
        // 而不是新增一条优先级更低、永远抢不过旧规则的新规则。
        return {
          ...s,
          proposals: markMatchedProposals(s.proposals),
          rules: dedupeRuleList(
            s.rules.map((x) => {
              const xKind =
                x.kind === 'category'
                  ? s.categories.find((c) => c.id === x.targetId)?.kind ?? ''
                  : '';
              return `${x.kind}|${(x.keyword ?? '').toLowerCase()}|${xKind}` === key
                ? {
                    ...x,
                    targetId: r.targetId,
                    targetName: ruleInput.targetName ?? x.targetName,
                    enabled: true,
                    priority: 95,
                    createdAt: Date.now(),
                    ...(x.provenance === 'seed' ? { provenance: 'user' as const } : {}),
                    edited: true,
                  }
                : x;
            }),
          ),
        };
      }
      return {
        ...s,
        proposals: markMatchedProposals(s.proposals),
        rules: dedupeRuleList([
          { ...ruleInput, id: uid(), createdAt: Date.now(), priority: 95 },
          ...s.rules,
        ]),
      };
    });
  }, []);

  const removeRule = useCallback((id: string) => {
    setState((s) => {
      const deleted = s.rules.find((r) => r.id === id);
      let rules = s.rules.filter((r) => r.id !== id);

      // 删掉用户规则后，把它压制过的种子规则恢复启用；
      // 如果同范围还有别的用户规则，则把压制标记转给剩下那条。
      if (deleted && isUserRule(deleted)) {
        const catKind = new Map(s.categories.map((c) => [c.id, c.kind]));
        const scope = ruleScopeKey(deleted, catKind);
        const remaining = rules.find((r) => isUserRule(r) && ruleScopeKey(r, catKind) === scope);
        const restored: Rule[] = [];
        rules = rules.map((r) => {
          if (r.suppressedBy !== id) return r;
          if (remaining) return { ...r, suppressedBy: remaining.id };
          const next: Rule = { ...r, enabled: true, suppressedBy: undefined };
          restored.push(next);
          return next;
        });

        let next: AppState = {
          ...s,
          rules,
          proposals: s.proposals.filter((p) => p.ruleId !== id),
        };
        for (const r of restored) {
          next = addKeywordToCategory(next, r.targetId, r.keyword);
        }
        return next;
      }

      return {
        ...s,
        rules,
        proposals: s.proposals.filter((p) => p.ruleId !== id),
      };
    });
  }, []);

  const updateRule = useCallback((id: string, patch: Partial<Rule>) => {
    setState((s) => applyUpdateRule(s, id, patch));
  }, []);

  const addCategory = useCallback((input: NewCategoryInput) => {
    setState((s) => applyAddCategory(s, input).state);
  }, []);

  const mergeCategory = useCallback((sourceId: string, targetId: string) => {
    setState((s) => applyMergeCategory(s, sourceId, targetId));
  }, []);

  const updateCategory = useCallback((id: string, patch: Partial<Category>) => {
    setState((s) => applyUpdateCategory(s, id, patch).state);
  }, []);

  const removeCategory = useCallback((id: string) => {
    setState((s) => applyRemoveCategory(s, id).state);
  }, []);

  const addAccount = useCallback((input: NewAccountInput) => {
    setState((s) => applyAddAccountState(s, input));
  }, []);

  const setAccountGroupOrder = useCallback((order: AccountGroup[]) => {
    setState((s) => ({ ...s, accountGroupOrder: order }));
  }, []);

  const reorderAccounts = useCallback((ids: string[]) => {
    const pos = new Map(ids.map((id, i) => [id, i]));
    setState((s) => ({
      ...s,
      accounts: s.accounts.map((a) =>
        pos.has(a.id) ? { ...a, sortIndex: pos.get(a.id) as number } : a
      ),
    }));
  }, []);

  const updateAccount = useCallback((id: string, patch: Partial<Account>) => {
    setState((s) => {
      const nextName = typeof patch.name === 'string' ? patch.name.trim() : undefined;
      const accounts = s.accounts.map((a) => {
        if (a.id !== id) return a;
        const next = {
          ...a,
          ...patch,
          ...(nextName ? { name: nextName } : {}),
          balance: roundMoney(patch.balance ?? a.balance),
        };
        if (typeof patch.openingBalance === 'number') {
          next.openingBalance = roundMoney(patch.openingBalance);
        }
        return next;
      });
      if (!nextName) return { ...s, accounts };
      const accById = new Map(accounts.map((a) => [a.id, a]));
      return {
        ...s,
        accounts,
        rules: s.rules.map((r) =>
          r.kind === 'account' && r.targetId === id ? { ...r, targetName: nextName } : r
        ),
        proposals: s.proposals.map((p) =>
          p.kind === 'account' && p.targetId === id ? { ...p, targetName: nextName } : p
        ),
        autoSweepRules: (s.autoSweepRules ?? []).map((sr) => {
          if (sr.fromAccountId !== id && sr.toAccountId !== id) return sr;
          const fn = accById.get(sr.fromAccountId)?.name ?? '原账户';
          const tn = accById.get(sr.toAccountId)?.name ?? '目标账户';
          return { ...sr, summary: `收入入账到「${fn}」后，自动互转至「${tn}」` };
        }),
      };
    });
  }, []);
  const removeAccount = useCallback((id: string) => {
    setState((s) => ({
      ...s,
      accounts: s.accounts.filter((a) => a.id !== id),
      rules: s.rules.map((r) =>
        r.kind === 'account' && r.targetId === id ? { ...r, targetId: undefined } : r
      ),
      proposals: s.proposals.filter(
        (p) => p.kind !== 'account' || p.targetId !== id
      ),
      autoSweepRules: (s.autoSweepRules ?? []).filter(
        (sr) => sr.fromAccountId !== id && sr.toAccountId !== id
      ),
    }));
  }, []);

  const renameAccount = useCallback((id: string, name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setState((s) => {
      const accounts = s.accounts.map((a) => (a.id === id ? { ...a, name: trimmed } : a));
      const accById = new Map(accounts.map((a) => [a.id, a]));
      return {
        ...s,
        accounts,
        rules: s.rules.map((r) =>
          r.kind === 'account' && r.targetId === id ? { ...r, targetName: trimmed } : r
        ),
        proposals: s.proposals.map((p) =>
          p.kind === 'account' && p.targetId === id ? { ...p, targetName: trimmed } : p
        ),
        autoSweepRules: (s.autoSweepRules ?? []).map((sr) => {
          if (sr.fromAccountId !== id && sr.toAccountId !== id) return sr;
          const fn = accById.get(sr.fromAccountId)?.name ?? '原账户';
          const tn = accById.get(sr.toAccountId)?.name ?? '目标账户';
          return { ...sr, summary: `收入入账到「${fn}」后，自动互转至「${tn}」` };
        }),
      };
    });
  }, []);

  const transfer = useCallback(
    (
      fromId: string,
      toId: string,
      rawAmount: number,
      meta?: { date?: number; rawText?: string; auto?: boolean; createdAt?: number; merchant?: string }
    ) => {
      const amount = sanitizePositiveAmount(rawAmount);
      if (!amount || fromId === toId) return;
      setState((s) => {
        const from = s.accounts.find((a) => a.id === fromId);
        const to = s.accounts.find((a) => a.id === toId);
        if (!from || !to) return s;

        // 互转也挂一个分类，列表里才不会显示「未分类」
        const transferCat = s.categories.find(
          (c) => c.name === '转账' && !!c.parentId
        ) ?? s.categories.find((c) => c.name === '转账');

        const txn: Txn = {
          id: uid(),
          amount,
          merchant: meta?.merchant?.trim() || `${from.name} → ${to.name}`,
          note: '',
          date: meta?.date ?? Date.now(),
          createdAt: meta?.createdAt,
          accountId: fromId,
          toAccountId: toId,
          direction: 'transfer',
          categoryId: transferCat?.id,
          status: 'confirmed',
          rawText: meta?.rawText,
          auto: meta?.auto,
        };

        const accounts = applyTxnDelta(s.accounts, txn, 1);
        return { ...s, accounts, txns: [txn, ...s.txns] };
      });
    },
    []
  );

  const purchaseVip = useCallback((promo: boolean) => {
    setState((s) => {
      // 首购优惠只在首次打开后的 30 天内有效；过期后按标准价记录。
      const usePromo = promo && isVipPromoActive(s.profile.firstOpenAt);
      return {
        ...s,
        profile: {
          ...s.profile,
          vip: true,
          vipSince: Date.now(),
          vipPromo: usePromo,
        },
      };
    });
  }, []);

  const setVip = useCallback((vip: boolean) => {
    setState((s) => ({ ...s, profile: { ...s.profile, vip, vipSince: vip ? s.profile.vipSince ?? Date.now() : undefined } }));
  }, []);

  const setProfile = useCallback((patch: Partial<{ name: string; avatarUri?: string }>) => {
    setState((s) => ({ ...s, profile: { ...s.profile, ...patch } }));
  }, []);

  /** 批量导入账目：返回导入条数 */
  const importTxns = useCallback((rows: Omit<Txn, 'id'>[]) => {
    if (rows.length === 0) return 0;

    // 同步预估新增条数（React 19 批处理下 updater 可能异步执行），同时在 setState 内做幂等去重
    const seenEstimate = new Set(stateRef.current.txns.map(txnDedupeKey));
    let estimatedCount = 0;
    for (const r of rows) {
      const amt = sanitizePositiveAmount(r.amount);
      if (!amt) continue;
      const key = txnDedupeKey({ ...r, amount: amt });
      if (seenEstimate.has(key)) continue;
      seenEstimate.add(key);
      estimatedCount += 1;
    }
    if (estimatedCount === 0) return 0;

    setState((s) => {
      const seen = new Set(s.txns.map(txnDedupeKey));
      const fresh: Txn[] = [];
      for (const r of rows) {
        const amt = sanitizePositiveAmount(r.amount);
        if (!amt) continue;
        const normalizedRow: Omit<Txn, 'id'> = { ...r, amount: amt };
        const key = txnDedupeKey(normalizedRow);
        if (seen.has(key)) continue;
        seen.add(key);
        fresh.push({ ...normalizedRow, id: uid() });
      }
      if (fresh.length === 0) return s;
      const accounts = applyTxnsDeltaBatch(s.accounts, fresh, 1);
      return {
        ...s,
        accounts,
        txns: [...fresh, ...s.txns],
      };
    });
    return estimatedCount;
  }, []);

  /** 批量导入规则：同关键词同目标（大小写不敏感）不重复导入，返回真实新增条数 */
  const importRules = useCallback((incoming: Rule[]) => {
    if (incoming.length === 0) return 0;
    const ruleKey = (r: { kind: string; keyword?: string; targetId?: string }) =>
      `${r.kind}|${(r.keyword ?? '').trim().toLowerCase()}|${r.targetId ?? ''}`;

    const estMap = new Map<string, boolean>();
    for (const r of stateRef.current.rules) {
      estMap.set(ruleKey(r), r.enabled);
    }
    let estimatedCount = 0;
    for (const r of incoming) {
      const kw = (r.keyword ?? '').trim();
      if (!kw) continue;
      const key = ruleKey(r);
      const nextEnabled = r.enabled ?? true;
      if (!estMap.has(key)) {
        estMap.set(key, nextEnabled);
        estimatedCount += 1;
      } else if (estMap.get(key) !== nextEnabled) {
        estMap.set(key, nextEnabled);
        estimatedCount += 1;
      }
    }
    if (estimatedCount === 0) return 0;

    setState((s) => {
      const existingByKey = new Map<string, Rule>();
      for (const r of s.rules) existingByKey.set(ruleKey(r), r);
      const fresh: Rule[] = [];
      const enabledOverride = new Map<string, boolean>();
      for (const r of incoming) {
        const kw = (r.keyword ?? '').trim();
        if (!kw) continue;
        const key = ruleKey(r);
        const nextEnabled = r.enabled ?? true;
        const existing = existingByKey.get(key);
        if (!existing) {
          const item: Rule = {
            ...r,
            keyword: kw,
            enabled: nextEnabled,
            id: uid(),
            createdAt: Date.now(),
            suppressedBy: undefined,
          };
          existingByKey.set(key, item);
          fresh.push(item);
        } else if (existing.enabled !== nextEnabled) {
          enabledOverride.set(existing.id, nextEnabled);
        }
      }
      if (fresh.length === 0 && enabledOverride.size === 0) return s;
      const baseRules =
        enabledOverride.size > 0
          ? s.rules.map((r) =>
              enabledOverride.has(r.id) ? { ...r, enabled: enabledOverride.get(r.id)! } : r
            )
          : s.rules;
      const next = collapseUserRuleScopes({
        ...s,
        rules: dedupeRuleList([...fresh, ...baseRules]),
      });
      return syncDisabledRuleKeywords(disableSeedOverriddenByUser(next));
    });
    return estimatedCount;
  }, []);
  /** 批准提案：确定性写库 + 重分类（confirmed 永不覆盖，账户重分类同步更新账户余额）*/
  const acceptProposal = useCallback(
    (id: string, keyword?: string, opts?: { forceNew?: boolean }) => {
      setState((s) => {
        const p = s.proposals.find((x) => x.id === id);
        if (!p || p.status !== 'pending') return s;

        // 校验目标分类/账户仍存在，避免写入失效规则或把流水挂到不存在的账户
        const targetExists =
          p.kind === 'category'
            ? s.categories.some((c) => c.id === p.targetId)
            : s.accounts.some((a) => a.id === p.targetId);
        if (!targetExists) {
          return {
            ...s,
            proposals: s.proposals.map((x) =>
              x.id === id ? { ...x, status: 'rejected' as const } : x
            ),
          };
        }

        // 用户可以换成别的候选词；仅当所选词与旧规则同词（或细化用户自定义旧词）时才迁移覆盖，
        // 绝不允许拿着具体商户词（如「北京快手科技」）跨词覆盖掉毫不相干的种子规则（如「其他收入」）。
        const picked = (keyword ?? p.keyword).trim() || p.keyword;
        const candidateBase =
          !opts?.forceNew && p.op === 'modify' && p.ruleId
            ? s.rules.find((r) => r.id === p.ruleId && r.kind === p.kind)
            : undefined;
        const pickedLow = picked.toLowerCase();
        const baseKwLow = (candidateBase?.keyword ?? '').trim().toLowerCase();
        const canSafelyModifyBase =
          Boolean(candidateBase) &&
          (pickedLow === baseKwLow ||
            (candidateBase!.provenance !== 'seed' &&
              (baseKwLow.includes(pickedLow) || pickedLow.includes(baseKwLow))));
        const base = canSafelyModifyBase ? candidateBase : undefined;

      let rule: Rule;
      let rules: Rule[];
      if (base) {
        // 迁移：改原来的规则，不要新增一条被旧规则压住的新规则
        rule = {
          ...base,
          keyword: picked,
          targetId: p.targetId,
          ...(p.kind === 'account' ? { targetName: p.targetName } : {}),
          enabled: true,
          priority: Math.max(base.priority, 95),
          createdAt: Date.now(),
          ...(base.provenance === 'seed' ? { edited: true } : {}),
        };
        rules = s.rules.map((r) => (r.id === base.id ? rule : r));
      } else {
        rule = {
          ...ruleFromProposal({ ...p, keyword: picked }),
          ...(p.kind === 'account' ? { targetName: p.targetName } : {}),
          id: uid(),
          createdAt: Date.now(),
        };
        rules = [rule, ...s.rules];
      }

      // 同关键词 + 同目标不能留两条，否则关闭其中一条仍然会命中
      const sameKey = (r: Rule) =>
        r.kind === rule.kind &&
        (r.keyword ?? '').toLowerCase() === (rule.keyword ?? '').toLowerCase() &&
        r.targetId === rule.targetId;
      rules = dedupeRuleList(rules.filter((r) => r.id === rule.id || !sameKey(r)));
      rules = collapseUserRuleScopes({ ...s, rules }).rules;

      const catKind =
        rule.kind === 'category'
          ? s.categories.find((c) => c.id === rule.targetId)?.kind
          : undefined;
      const { txns, movedAccountTxns } = reclassifyWithRule(s.txns, rule, {
        categoryKind: catKind,
      });

      let accounts = s.accounts;
      if (rule.kind === 'account' && movedAccountTxns.length > 0) {
        accounts = applyTxnsDeltaBatch(
          accounts,
          movedAccountTxns.map((m) => m.before),
          -1
        );
        accounts = applyTxnsDeltaBatch(
          accounts,
          movedAccountTxns.map((m) => m.after),
          1
        );
      }

      return syncDisabledRuleKeywords(
        disableSeedOverriddenByUser({
          ...s,
          accounts,
          rules,
          txns,
          proposals: s.proposals.map((x) =>
            x.id === id ? { ...x, status: 'accepted' as const } : x
          ),
        })
      );
    });
  }, []);

  const rejectProposal = useCallback((id: string) => {
    setState((s) => ({
      ...s,
      proposals: s.proposals.map((x) => (x.id === id ? { ...x, status: 'rejected' as const } : x)),
    }));
  }, []);

  const enrichProposalOptions = useCallback(
    (
      id: string,
      aiOptions: NonNullable<Proposal['options']>
    ) => {
      setState((s) => ({
        ...s,
        proposals: s.proposals.map((p) => {
          if (p.id !== id) return p;
          const existing = p.options ?? [
            {
              keyword: p.keyword,
              hits: p.affected,
              affected: p.affected,
              newlyCorrect: p.newlyCorrect,
              newlyWrong: p.newlyWrong,
              source: 'local' as const,
            },
          ];
          const seen = new Set(existing.map((o) => o.keyword.toLowerCase()));
          const merged = [...existing];
          for (const opt of aiOptions) {
            const k = opt.keyword.trim();
            if (!k || seen.has(k.toLowerCase())) continue;
            seen.add(k.toLowerCase());
            merged.push({ ...opt, keyword: k, source: 'ai' });
          }
          return { ...p, options: merged, aiEnriched: true };
        }),
      }));
    },
    []
  );

  const addParseProposal = useCallback((proposal: ParseProposal) => {
    setState((s) => {
      const cur = s.parseProposals ?? [];
      const patLow = proposal.rule.pattern.toLowerCase();
      const cleaned = cur.map((x) =>
        x.status === 'pending' &&
        x.rule.kind === proposal.rule.kind &&
        x.rule.pattern.toLowerCase() === patLow
          ? { ...x, status: 'rejected' as const }
          : x
      );
      return {
        ...s,
        parseProposals: [proposal, ...cleaned].slice(0, 15),
      };
    });
  }, []);

  const acceptParseProposal = useCallback((id: string) => {
    const targetProposal = (stateRef.current.parseProposals ?? []).find(
      (x) => x.id === id && x.status === 'pending'
    );

    setState((s) => applyAcceptParseProposal(s, id));

    if (targetProposal) {
      const count = 1 + (targetProposal.extraRules?.length ?? 0);
      if (appliedMsgTimerRef.current) {
        clearTimeout(appliedMsgTimerRef.current);
      }
      setLastParseAppliedMsg(
        `已应用 ${count} 条解析规则并实时同步到快捷指令引擎 · 可在「规则 → 解析规则」查看命中记录`
      );
      appliedMsgTimerRef.current = setTimeout(() => {
        appliedMsgTimerRef.current = null;
        setLastParseAppliedMsg('');
      }, 7000);
    }
  }, []);

  const rejectParseProposal = useCallback((id: string) => {
    setState((s) => ({
      ...s,
      parseProposals: (s.parseProposals ?? []).map((x) =>
        x.id === id ? { ...x, status: 'rejected' as const } : x
      ),
    }));
  }, []);

  const toggleParseRule = useCallback((id: string, enabled: boolean) => {
    setState((s) => applyToggleParseRule(s, id, enabled));
  }, []);

  const deleteParseRule = useCallback((id: string) => {
    setState((s) => applyDeleteParseRule(s, id));
  }, []);

  const startParseEvolution = useCallback(
    (params: {
      txnId: string;
      rawText: string;
      expected: {
        merchant?: string;
        amount?: number;
        direction?: Direction;
        accountName?: string;
        date?: number;
      };
    }) => {
      const live = stateRef.current;
      const rawText = (params.rawText ?? '').trim();
      if (rawText.length < 6) return;

      const curParseRules = live.parseRules ?? [];
      const curCheck = analyzeAutoText(
        rawText,
        live.rules,
        live.categories,
        live.accounts,
        Date.now(),
        curParseRules
      );
      if (curCheck.ok) {
        const exp = params.expected;
        const alreadyOk =
          (exp.merchant === undefined || curCheck.merchant.trim() === exp.merchant.trim()) &&
          (exp.amount === undefined || Math.abs(curCheck.amount - exp.amount) < 0.01) &&
          (exp.direction === undefined || curCheck.direction === exp.direction) &&
          (exp.accountName === undefined || curCheck.accountName === exp.accountName) &&
          (exp.date === undefined || Math.abs(curCheck.date - exp.date) < 60_000);
        if (alreadyOk) return;
      }

      if (evolutionSignalRef.current) {
        evolutionSignalRef.current.cancelled = true;
        void stopLocalLlmCompletion();
      }

      const jobId = uid();
      const signal = { cancelled: false, jobId };
      evolutionSignalRef.current = signal;

      setParseEvolutionJob({
        id: jobId,
        txnId: params.txnId,
        merchantLabel: params.expected.merchant || '账单识别异常',
        status: 'running',
        stage: `正在查阅本地 ${curParseRules.length} 条解析规则并分析识别轨迹...`,
        round: 1,
        maxRounds: 3,
        diagnosticTrace: [],
        consultedRulesCount: curParseRules.length,
        thinkingStream: '',
        attemptLogs: [],
        startedAt: Date.now(),
      });

      void (async () => {
        try {
          // 让出当前同步帧，确保 stateRef.current 反映刚保存的 txn 变更
          await new Promise((r) => setTimeout(r, 0));
          if (signal.cancelled) return;
          const snap = stateRef.current;
          const llmSt = await getLocalLlmStatus();
          if (signal.cancelled) return;
          if (!llmSt.modelBundled) {
            setParseEvolutionJob((prev) =>
              prev && prev.id === jobId
                ? {
                    ...prev,
                    status: 'failed',
                    stage: '尚未下载离线模型',
                    error: '请前往「我的 → 离线大模型」按你的机型下载模型后再试',
                  }
                : prev
            );
            return;
          }
          const res = await diagnoseParseRuleWithAi({
            rawText,
            expected: params.expected,
            existingParseRules: snap.parseRules ?? [],
            rules: snap.rules,
            categories: snap.categories,
            accounts: snap.accounts,
            historicalTxns: snap.txns,
            signal,
            onProgress: (p) => {
              if (signal.cancelled) return;
              setParseEvolutionJob((prev) =>
                prev && prev.id === jobId
                  ? {
                      ...prev,
                      stage: p.stage,
                      round: p.round,
                      maxRounds: p.maxRounds,
                      diagnosticTrace: p.diagnosticTrace,
                      consultedRulesCount: p.consultedRulesCount,
                      thinkingStream: p.thinkingStream,
                      attemptLogs: p.attemptLogs,
                    }
                  : prev
              );
            },
          });

          if (signal.cancelled) return;
          if (res.ok) {
            addParseProposal(res.proposal);
            setParseEvolutionJob((prev) => (prev && prev.id === jobId ? null : prev));
          } else {
            setParseEvolutionJob((prev) =>
              prev && prev.id === jobId
                ? {
                    ...prev,
                    status: 'failed',
                    stage: '未找到零风险修正方案，已保护原规则不被破坏',
                    error: res.error,
                    thinkingStream: res.thinkingStream ?? prev.thinkingStream,
                    attemptLogs: res.attemptLogs ?? prev.attemptLogs,
                  }
                : prev
            );
          }
        } catch (e: any) {
          if (signal.cancelled) return;
          setParseEvolutionJob((prev) =>
            prev && prev.id === jobId
              ? {
                  ...prev,
                  status: 'failed',
                  stage: '本地诊断运行异常',
                  error: String(e?.message ?? e),
                }
              : prev
          );
        }
      })();
    },
    [addParseProposal]
  );

  const cancelParseEvolution = useCallback(() => {
    const sig = evolutionSignalRef.current;
    if (sig) {
      sig.cancelled = true;
      evolutionSignalRef.current = null;
    }
    setParseEvolutionJob(null);
    // 下一帧再向原生引擎发出中断信号，避免与 UI 卸载同帧竞争
    setTimeout(() => {
      void stopLocalLlmCompletion();
    }, 0);
  }, []);

  const dismissParseEvolutionJob = useCallback(() => {
    setParseEvolutionJob(null);
  }, []);

  const clearParseAppliedMsg = useCallback(() => {
    if (appliedMsgTimerRef.current) {
      clearTimeout(appliedMsgTimerRef.current);
      appliedMsgTimerRef.current = null;
    }
    setLastParseAppliedMsg('');
  }, []);

  const addParseRuleDirect = useCallback(
    (input: Omit<ParseRule, 'id' | 'createdAt' | 'updatedAt' | 'hitCount'>) => {
      const pattern = (input.pattern ?? '').trim();
      if (!pattern) return;
      const trigger = input.trigger?.trim() || undefined;
      const replacement = input.replacement?.trim() || undefined;
      const now = Date.now();
      setState((s) => {
        const cur = s.parseRules ?? [];
        const dup = cur.find(
          (r) =>
            r.kind === input.kind &&
            r.pattern.trim().toLowerCase() === pattern.toLowerCase() &&
            (r.trigger ?? '').trim().toLowerCase() === (trigger ?? '').toLowerCase()
        );
        if (dup) {
          return {
            ...s,
            parseRules: cur.map((r) =>
              r.id === dup.id
                ? {
                    ...r,
                    replacement: replacement ?? r.replacement,
                    summary: input.summary?.trim() || r.summary,
                    enabled: true,
                    updatedAt: now,
                  }
                : r
            ),
          };
        }
        const next: ParseRule = {
          ...input,
          id: uid(),
          trigger,
          pattern,
          replacement,
          enabled: input.enabled ?? true,
          hitCount: 0,
          createdAt: now,
          updatedAt: now,
        };
        return { ...s, parseRules: [next, ...cur] };
      });
    },
    []
  );

  const addAutoSweepRule = useCallback(
    (input: { fromAccountId: string; toAccountId: string; summary?: string }) => {
      if (!input.fromAccountId || !input.toAccountId || input.fromAccountId === input.toAccountId) {
        return;
      }
      setState((s) => {
        const fromAcc = s.accounts.find((a) => a.id === input.fromAccountId);
        const toAcc = s.accounts.find((a) => a.id === input.toAccountId);
        if (!fromAcc || !toAcc) return s;
        const cur = s.autoSweepRules ?? [];
        const summary =
          input.summary?.trim() ||
          `收入入账到「${fromAcc.name}」后，自动互转至「${toAcc.name}」`;
        const dup = cur.find(
          (r) =>
            r.fromAccountId === input.fromAccountId &&
            r.toAccountId === input.toAccountId &&
            r.triggerDirection === 'income'
        );
        if (dup) {
          return {
            ...s,
            autoSweepRules: cur.map((r) =>
              r.id === dup.id ? { ...r, enabled: true, summary } : r
            ),
          };
        }
        const next: AutoSweepRule = {
          id: uid(),
          fromAccountId: fromAcc.id,
          toAccountId: toAcc.id,
          triggerDirection: 'income',
          enabled: true,
          summary,
          hitCount: 0,
          createdAt: Date.now(),
        };
        return { ...s, autoSweepRules: [next, ...cur] };
      });
    },
    []
  );

  const toggleAutoSweepRule = useCallback((id: string, enabled: boolean) => {
    setState((s) => ({
      ...s,
      autoSweepRules: (s.autoSweepRules ?? []).map((r) =>
        r.id === id ? { ...r, enabled } : r
      ),
    }));
  }, []);

  const deleteAutoSweepRule = useCallback((id: string) => {
    setState((s) => ({
      ...s,
      autoSweepRules: (s.autoSweepRules ?? []).filter((r) => r.id !== id),
    }));
  }, []);

  const recordParseRuleHits = useCallback((ruleIds: string[]) => {
    if (!ruleIds.length) return;
    const hitSet = new Set(ruleIds);
    setState((s) => {
      const cur = s.parseRules ?? [];
      if (cur.length === 0) return s;
      let changed = false;
      const next = cur.map((r) => {
        if (!hitSet.has(r.id)) return r;
        changed = true;
        return { ...r, hitCount: (r.hitCount ?? 0) + 1 };
      });
      return changed ? { ...s, parseRules: next } : s;
    });
  }, []);

  const setAiSettings = useCallback((patch: Partial<AiSettings>) => {
    setState((s) => {
      const nextAi: AiSettings = {
        autoEnrichKeywords: s.aiSettings?.autoEnrichKeywords ?? false,
        ...s.aiSettings,
        ...patch,
      };
      if ('selectedModelId' in patch || 'customModelFilename' in patch) {
        setActiveLlmModel(nextAi.selectedModelId, nextAi.customModelFilename);
      }
      return {
        ...s,
        aiSettings: nextAi,
      };
    });
  }, []);

  const setTheme = useCallback((patch: Partial<ThemeSettings>) => {
    setState((s) => ({ ...s, theme: { ...s.theme, ...patch } }));
  }, []);

  const setBudget = useCallback((key: string, amount: number) => {
    if (!Number.isFinite(amount) || amount < 0) return;
    setState((s) => ({ ...s, budgets: { ...s.budgets, [key]: roundMoney(amount) } }));
  }, []);

  const setCategoryBudget = useCallback(
    (key: string, rootCategoryId: string, amount: number) => {
      if (!Number.isFinite(amount) || amount < 0 || !rootCategoryId) return;
      setState((s) => {
        const curMap = { ...(s.categoryBudgets?.[key] ?? {}) };
        if (amount <= 0) {
          delete curMap[rootCategoryId];
        } else {
          curMap[rootCategoryId] = roundMoney(amount);
        }
        return {
          ...s,
          categoryBudgets: {
            ...(s.categoryBudgets ?? {}),
            [key]: curMap,
          },
        };
      });
    },
    []
  );

  const setPrivacyHideAmounts = useCallback((hide: boolean) => {
    setState((s) => ({ ...s, privacyHideAmounts: Boolean(hide) }));
  }, []);

  const setPrivacyLock = useCallback((patch: Partial<PrivacyLockSettings>) => {
    setState((s) => ({
      ...s,
      privacyLock: {
        enabled: patch.enabled ?? s.privacyLock?.enabled ?? false,
        timeoutSec: patch.timeoutSec ?? s.privacyLock?.timeoutSec ?? 60,
      },
    }));
  }, []);

  const setAutoNotify = useCallback((patch: Partial<AutoNotifySettings>) => {
    setState((s) => ({
      ...s,
      autoNotify: {
        style: patch.style ?? s.autoNotify?.style ?? 'island',
        sound: patch.sound ?? s.autoNotify?.sound ?? true,
      },
    }));
  }, []);

  const setTxnFlags = useCallback(
    (
      txnId: string,
      patch: {
        excludeFromStats?: boolean;
        reimburseStatus?: ReimburseStatus | null;
        note?: string;
      }
    ) => {
      setState((s) => ({
        ...s,
        txns: s.txns.map((t) => {
          if (t.id !== txnId) return t;
          const next: Txn = { ...t };
          if (patch.excludeFromStats !== undefined) {
            next.excludeFromStats = patch.excludeFromStats ? true : undefined;
          }
          if (patch.reimburseStatus !== undefined) {
            next.reimburseStatus = patch.reimburseStatus ?? undefined;
          }
          if (patch.note !== undefined) {
            next.note = patch.note;
          }
          return next;
        }),
      }));
    },
    []
  );

  const markTxnReimbursed = useCallback(
    (txnId: string, opts?: { creditAccountId?: string; excludeFromStats?: boolean }) => {
      setState((s) => {
        const target = s.txns.find((t) => t.id === txnId);
        if (!target || target.direction !== 'expense' || target.reimburseStatus === 'done') {
          return s;
        }
        const shouldExclude = opts?.excludeFromStats ?? true;
        const txns = s.txns.map((t) =>
          t.id === txnId
            ? {
                ...t,
                reimburseStatus: 'done' as ReimburseStatus,
                excludeFromStats: shouldExclude ? true : t.excludeFromStats,
              }
            : t
        );
        const creditAccId = opts?.creditAccountId ?? target.accountId;
        if (!creditAccId) {
          return { ...s, txns };
        }
        // 报销款退回账户：按收入方向恢复账户余额（且标记不计入统计，避免虚增月收入）
        const settleTxn: Txn = {
          id: uid(),
          amount: target.amount,
          merchant: `${target.merchant}（报销到账）`,
          note: '报销核销自动退回账户',
          date: Date.now(),
          accountId: creditAccId,
          direction: 'income',
          status: 'confirmed',
          excludeFromStats: true,
          reimburseStatus: 'done',
          createdAt: Date.now(),
        };
        const accounts = applyTxnDelta(s.accounts, settleTxn, 1);
        return { ...s, accounts, txns: [settleTxn, ...txns] };
      });
    },
    []
  );

  const addRecurringBill = useCallback(
    (input: Omit<RecurringBill, 'id' | 'createdAt' | 'lastRunKey'>) => {
      const amount = sanitizePositiveAmount(input.amount);
      if (!amount) return;
      const bill: RecurringBill = {
        ...input,
        id: uid(),
        name: input.name.trim() || '周期账单',
        amount,
        nextRunAt: normalizeRecurringTime(input.nextRunAt),
        createdAt: Date.now(),
      };
      setState((s) => ({
        ...s,
        recurringBills: [bill, ...(s.recurringBills ?? [])],
      }));
    },
    []
  );

  const updateRecurringBill = useCallback(
    (id: string, patch: Partial<RecurringBill>) => {
      setState((s) => ({
        ...s,
        recurringBills: (s.recurringBills ?? []).map((b) => {
          if (b.id !== id) return b;
          const nextAmount =
            patch.amount !== undefined
              ? sanitizePositiveAmount(patch.amount) ?? b.amount
              : b.amount;
          return {
            ...b,
            ...patch,
            amount: nextAmount,
            nextRunAt:
              patch.nextRunAt !== undefined
                ? normalizeRecurringTime(patch.nextRunAt)
                : b.nextRunAt,
          };
        }),
      }));
    },
    []
  );

  const removeRecurringBill = useCallback((id: string) => {
    setState((s) => ({
      ...s,
      recurringBills: (s.recurringBills ?? []).filter((b) => b.id !== id),
    }));
  }, []);

  const runRecurringBillNow = useCallback((id: string) => {
    setState((s) => {
      const bill = (s.recurringBills ?? []).find((b) => b.id === id);
      if (!bill) return s;
      const amt = sanitizePositiveAmount(bill.amount);
      if (!amt) return s;
      const now = Date.now();
      const newTxn: Txn = {
        id: uid(),
        amount: amt,
        merchant: bill.name.trim() || '周期账单',
        note: bill.note?.trim() || '周期账单手动入账',
        date: now,
        categoryId: bill.categoryId,
        accountId: bill.accountId,
        direction: bill.direction,
        status: 'confirmed',
        createdAt: now,
        recurringId: bill.id,
      };
      const accounts = applyTxnDelta(s.accounts, newTxn, 1);
      const nextRunAt = computeNextRunAt(bill, Math.max(bill.nextRunAt, now));
      const todayKey = recurringRunKey(now);
      return {
        ...s,
        accounts,
        txns: [newTxn, ...s.txns],
        recurringBills: (s.recurringBills ?? []).map((b) =>
          b.id === id ? { ...b, nextRunAt, lastRunKey: todayKey } : b
        ),
      };
    });
  }, []);

  const restoreFullBackup = useCallback(async (snapshot: AppState) => {
    // 取消可能挂起的旧状态防抖写盘，避免在恢复过程中交错覆盖 STORAGE_KEY
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    const prevRaw = JSON.stringify(stateRef.current);
    let next = normalize(snapshot);
    if ((next.seedVersion ?? 0) < SEED_VERSION) {
      next = syncSeedStateOnUpgrade(next);
    }
    setActiveLlmModel(next.aiSettings?.selectedModelId, next.aiSettings?.customModelFilename);
    stateRef.current = next;
    setState(next);
    const serialized = JSON.stringify(next);
    // 恢复前安全备份 + 新账本落盘全部串行进入 writeChain，保证原子有序且单次异常不污染后续队列
    const writePromise = writeChain.current.then(async () => {
      try {
        await AsyncStorage.setItem(BACKUP_KEY, prevRaw);
        await AsyncStorage.setItem(BACKUP_AT_KEY, String(Date.now()));
      } catch {
        // ignore backup error
      }
      await AsyncStorage.setItem(STORAGE_KEY, serialized);
    });
    writeChain.current = writePromise.catch(() => {});
    await writePromise;
  }, []);

  const setAccountBalance = useCallback((accountId: string, balance: number) => {
    setState((s) => ({
      ...s,
      accounts: s.accounts.map((a) =>
        a.id === accountId ? { ...a, balance: roundMoney(balance) } : a
      ),
    }));
  }, []);

  const zeroAllBalances = useCallback(() => {
    setState((s) => ({
      ...s,
      accounts: s.accounts.map((a) => ({ ...a, balance: 0, openingBalance: 0 })),
    }));
  }, []);

  const removeAllAccounts = useCallback(() => {
    setState((s) => ({
      ...s,
      accounts: [],
      // 同步解绑账户规则并移除过期的账户学习提案与联动互转规则
      rules: s.rules.map((r) => (r.kind === 'account' ? { ...r, targetId: undefined } : r)),
      proposals: s.proposals.filter((p) => p.kind !== 'account'),
      autoSweepRules: [],
    }));
  }, []);

  const resetTxns = useCallback(() => {
    setState((s) => ({
      ...s,
      txns: [],
      trash: [],
      accounts: s.accounts.map((a) => ({
        ...a,
        balance: roundMoney(a.openingBalance ?? 0),
      })),
    }));
  }, []);

  const resetCustomRules = useCallback(() => {
    setState((s) => ({
      ...s,
      rules: s.rules
        .filter((r) => r.provenance === 'seed')
        .map((r) => ({ ...r, enabled: true, edited: false, suppressedBy: undefined })),
      proposals: [],
      parseProposals: [],
      autoSweepRules: [],
    }));
  }, []);

  const resetRuleScope = useCallback((scope: RuleResetScope) => {
    setState((s) => applyResetRuleScope(s, scope));
  }, []);

  const resetAll = useCallback(() => {
    setState({ ...buildSeedState(), version: CURRENT_SCHEMA_VERSION });
  }, []);

  const actions = useMemo<StoreActions>(
    () => ({
      retryLoad,
      flushPersist,
      addTxn,
      setTxnMerchant,
      setTxnDate,
      removeTxn,
      restoreTxn,
      purgeTxn,
      emptyTrash,
      resetTxns,
      zeroAllBalances,
      removeAllAccounts,
      resetCustomRules,
      resetRuleScope,
      setTxnDirection,
      setTxnCategory,
      setTxnAccount,
      setTxnAmount,
      updateTransfer,
      addRule,
      updateRule,
      removeRule,
      addCategory,
      updateCategory,
      mergeCategory,
      removeCategory,
      addAccount,
      removeAccount,
      updateAccount,
      renameAccount,
      transfer,
      setProfile,
      purchaseVip,
      setVip,
      importTxns,
      importRules,
      acceptProposal,
      rejectProposal,
      enrichProposalOptions,
      addParseProposal,
      acceptParseProposal,
      rejectParseProposal,
      toggleParseRule,
      deleteParseRule,
      addParseRuleDirect,
      addAutoSweepRule,
      toggleAutoSweepRule,
      deleteAutoSweepRule,
      recordParseRuleHits,
      startParseEvolution,
      cancelParseEvolution,
      dismissParseEvolutionJob,
      clearParseAppliedMsg,
      setAiSettings,
      setTheme,
      setBudget,
      setCategoryBudget,
      setPrivacyHideAmounts,
      setPrivacyLock,
      setAutoNotify,
      setTxnFlags,
      markTxnReimbursed,
      addRecurringBill,
      updateRecurringBill,
      removeRecurringBill,
      runRecurringBillNow,
      runDueRecurringBills,
      restoreFullBackup,
      setAccountBalance,
      setAccountGroupOrder,
      reorderAccounts,
      resetAll,
    }),
    [
      retryLoad,
      flushPersist,
      addTxn,
      setTxnMerchant,
      setTxnDate,
      removeTxn,
      restoreTxn,
      purgeTxn,
      emptyTrash,
      resetTxns,
      zeroAllBalances,
      removeAllAccounts,
      resetCustomRules,
      resetRuleScope,
      setTxnDirection,
      setTxnCategory,
      setTxnAccount,
      setTxnAmount,
      updateTransfer,
      addRule,
      updateRule,
      removeRule,
      addCategory,
      updateCategory,
      mergeCategory,
      removeCategory,
      addAccount,
      removeAccount,
      updateAccount,
      renameAccount,
      transfer,
      setProfile,
      purchaseVip,
      setVip,
      importTxns,
      importRules,
      acceptProposal,
      rejectProposal,
      enrichProposalOptions,
      addParseProposal,
      acceptParseProposal,
      rejectParseProposal,
      toggleParseRule,
      deleteParseRule,
      addParseRuleDirect,
      addAutoSweepRule,
      toggleAutoSweepRule,
      deleteAutoSweepRule,
      recordParseRuleHits,
      startParseEvolution,
      cancelParseEvolution,
      dismissParseEvolutionJob,
      clearParseAppliedMsg,
      setAiSettings,
      setTheme,
      setBudget,
      setCategoryBudget,
      setPrivacyHideAmounts,
      setPrivacyLock,
      setAutoNotify,
      setTxnFlags,
      markTxnReimbursed,
      addRecurringBill,
      updateRecurringBill,
      removeRecurringBill,
      runRecurringBillNow,
      runDueRecurringBills,
      restoreFullBackup,
      setAccountBalance,
      setAccountGroupOrder,
      reorderAccounts,
      resetAll,
    ]
  );

  const value = useMemo<Store>(
    () => ({
      ready,
      loadError,
      state,
      parseEvolutionJob,
      lastParseAppliedMsg,
      ...actions,
    }),
    [ready, loadError, state, parseEvolutionJob, lastParseAppliedMsg, actions]
  );

  // 加载失败时禁止渲染并覆盖本地存储，提供重试与安全兜底入口
  if (loadError) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: DEFAULT_BG,
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: 28,
        }}
      >
        <Text style={{ fontSize: 17, fontWeight: '600', color: '#16161A', marginBottom: 8 }}>
          账本数据读取失败
        </Text>
        <Text style={{ fontSize: 13.5, color: '#6E6E73', textAlign: 'center', marginBottom: 20 }}>
          为防止覆盖原有记录，已暂停自动保存。你可以重试读取本地数据。
        </Text>
        <Pressable
          onPress={retryLoad}
          style={{
            backgroundColor: DEFAULT_ACCENT,
            paddingHorizontal: 22,
            paddingVertical: 11,
            borderRadius: 12,
          }}
        >
          <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: '600' }}>重试加载</Text>
        </Pressable>
      </View>
    );
  }

  // 加载完成前不渲染业务页面：避免先闪一屏种子数据，也避免早到的深链/自动记账
  // 在真实数据加载前写入后被覆盖。
  if (!ready) {
    return <View style={{ flex: 1, backgroundColor: DEFAULT_BG }} />;
  }

  return (
    <StoreActionsContext.Provider value={actions}>
      <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
    </StoreActionsContext.Provider>
  );
}

export function useStore(): Store {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore 必须在 StoreProvider 内使用');
  return ctx;
}

export function useStoreActions(): StoreActions {
  const ctx = useContext(StoreActionsContext);
  if (!ctx) throw new Error('useStoreActions 必须在 StoreProvider 内使用');
  return ctx;
}

/**
 * 非当前 Tab 的页面保持挂载，但不再跟随 Store 更新。
 * 页面本身已经在 App 里 React.memo，这里再把 Context 值冻结，
 * 避免规则页 3000+ 条规则、首页账目在后台反复重渲染。
 */
export function FreezeStoreWhenInactive({
  active,
  children,
}: {
  active: boolean;
  children: React.ReactNode;
}) {
  const store = useStore();
  const frozen = useRef(store);
  if (active) frozen.current = store;
  return (
    <StoreContext.Provider value={active ? store : frozen.current}>
      {children}
    </StoreContext.Provider>
  );
}
