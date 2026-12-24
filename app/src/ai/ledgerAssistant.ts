import { analyzeAutoText } from '../autoCore';
import { isUnsafeParseRule } from '../parseRules';
import { isTxnCountedInStats } from '../domain/ledger';
import { getUpcomingLiabilityReminders } from '../domain/repayment';
import {
  describeRecurringSchedule,
  formatRecurringNextDate,
  normalizeRecurringTime,
} from '../domain/recurring';
import type {
  Account,
  AppState,
  Category,
  Direction,
  ParseRule,
  RecurringBill,
  RecurringFrequency,
  Rule,
  Txn,
} from '../types';

export type TimeRange = {
  label: string;
  start: number;
  end: number;
  prevStart?: number;
  prevEnd?: number;
  isExplicit: boolean;
};

export type StatsCardData = {
  kind: 'stats';
  title: string;
  periodLabel: string;
  headlineLabel: string;
  headlineValue: string;
  headlineTone: 'expense' | 'income' | 'neutral' | 'accent';
  countText: string;
  deltaText?: string;
  metrics?: Array<{
    label: string;
    value: string;
    tone?: 'expense' | 'income' | 'neutral';
  }>;
  bars?: Array<{
    label: string;
    value: number;
    amountText: string;
    ratio: number;
    color?: string;
  }>;
  topItems?: Array<{
    id: string;
    merchant: string;
    amountText: string;
    meta: string;
    positive?: boolean;
  }>;
};

export type AuditCardData = {
  kind: 'audit';
  title: string;
  uncategorizedCount: number;
  uncategorizedSamples: Array<{
    id: string;
    merchant: string;
    amountText: string;
    dateText: string;
  }>;
  duplicateCount: number;
  duplicateSamples: Array<{
    key: string;
    txnIds: string[];
    merchant: string;
    amountText: string;
    count: number;
    dateText: string;
    cleaned?: boolean;
  }>;
  unruledMerchants: Array<{
    merchant: string;
    count: number;
    totalText: string;
    suggestedCategory?: string;
    suggestedCategoryId?: string;
  }>;
};

export type CompareTrackEntry = {
  amount: number;
  direction: Direction;
  merchant: string;
  categoryId?: string;
  categoryName: string;
  accountId?: string;
  accountName: string;
  date: number;
  transfer?: {
    fromId: string;
    fromName: string;
    toId: string;
    toName: string;
  };
  reason?: string;
};

export type CompareEntryCardData = {
  kind: 'compare_entry';
  rawInput: string;
  ruleEntry: CompareTrackEntry;
  ruleParseRuleIds?: string[];
  aiEntry?: CompareTrackEntry;
  aiPending?: boolean;
  aiError?: string;
  diffs: string[];
  agreed: boolean;
  savedChoice?: 'rule' | 'ai';
  savedTxnId?: string;
  learnedRuleKeyword?: string;
  learnedAccountKeyword?: string;
  parseEvolved?: boolean;
  /** 复合句「记账 + 查记账后余额」时附带的实时余额测算 */
  balancePreview?: {
    accountId: string;
    accountName: string;
    accountKind: 'asset' | 'liability';
    currentBalance: number;
    afterBalance: number;
  };
};

export type RecurringBillDraft = {
  name: string;
  amount: number;
  direction: 'expense' | 'income';
  frequency: RecurringFrequency;
  dayOfMonth?: number;
  intervalDays?: number;
  categoryId?: string;
  categoryName: string;
  accountId?: string;
  accountName: string;
  nextRunAt: number;
  scheduleLabel: string;
  nextDateText: string;
};

export type RecurringActionCardData = {
  kind: 'recurring_action';
  mode: 'create' | 'list';
  draft?: RecurringBillDraft;
  existingBills: Array<{
    id: string;
    name: string;
    amountText: string;
    direction: 'expense' | 'income';
    scheduleLabel: string;
    nextDateText: string;
    enabled: boolean;
  }>;
  created?: boolean;
};

export type RecurringManageCardData = {
  kind: 'recurring_manage_action';
  op: 'pause' | 'enable' | 'delete';
  billId: string;
  name: string;
  amountText: string;
  scheduleLabel: string;
  currentEnabled: boolean;
  applied?: boolean;
};

export type BudgetActionCardData = {
  kind: 'budget_action';
  monthKey: string;
  monthLabel: string;
  amount: number;
  rootCategoryId?: string;
  rootCategoryName?: string;
  applied?: boolean;
};

export type TxnModifyActionCardData = {
  kind: 'txn_modify_action';
  op: 'edit' | 'delete';
  txnId: string;
  merchant: string;
  amountText: string;
  dateText: string;
  direction: Direction;
  beforeSummary: string;
  afterSummary: string;
  patch?: {
    categoryId?: string;
    categoryName?: string;
    accountId?: string;
    accountName?: string;
    amount?: number;
    merchant?: string;
  };
  applied?: boolean;
};

export type ReimburseActionCardData = {
  kind: 'reimburse_action';
  items: Array<{
    txnId: string;
    merchant: string;
    amount: number;
    amountText: string;
    dateText: string;
    accountId?: string;
    accountName: string;
  }>;
  totalText: string;
  appliedIds?: string[];
};

export type MonthCompareCardData = {
  kind: 'month_compare';
  currentMonthLabel: string;
  prevMonthLabel: string;
  currentExpenseText: string;
  prevExpenseText: string;
  deltaText: string;
  deltaTone: 'expense' | 'income' | 'neutral';
  categoryDiffs: Array<{
    label: string;
    currentText: string;
    prevText: string;
    deltaText: string;
    increase: boolean;
    ratio: number;
    color?: string;
  }>;
  suspectedRecurring: Array<{
    merchant: string;
    amount: number;
    amountText: string;
    dayOfMonth: number;
    monthsCount: number;
    categoryId?: string;
    categoryName: string;
    accountId?: string;
    accountName: string;
    converted?: boolean;
  }>;
};

export type AutoSweepActionCardData = {
  kind: 'auto_sweep_action';
  fromAccountId: string;
  fromAccountName: string;
  toAccountId: string;
  toAccountName: string;
  sweepSummary: string;
  aliasPattern: string;
  aliasSummary: string;
  alreadyExists?: boolean;
  appliedMode?: 'sweep' | 'alias';
};

export type RuleActionCardData = {
  kind: 'rule_action';
  ruleScope: 'category' | 'account' | 'parse';
  title: string;
  summary: string;
  keywordRule?: {
    kind: 'category' | 'account';
    keyword: string;
    targetId: string;
    targetName: string;
  };
  parseRule?: {
    kind: ParseRule['kind'];
    trigger?: string;
    pattern: string;
    replacement?: string;
    summary: string;
  };
  applied?: boolean;
};

export type AssistantCardData =
  | StatsCardData
  | AuditCardData
  | CompareEntryCardData
  | RecurringActionCardData
  | RecurringManageCardData
  | BudgetActionCardData
  | TxnModifyActionCardData
  | ReimburseActionCardData
  | MonthCompareCardData
  | AutoSweepActionCardData
  | RuleActionCardData;

export type LlmRouteTool =
  | 'none'
  | 'query_ledger'
  | 'month_compare'
  | 'audit'
  | 'net_worth'
  | 'budget'
  | 'set_budget'
  | 'create_recurring'
  | 'manage_recurring'
  | 'settle_reimburse'
  | 'edit_last_txn'
  | 'compare_entry'
  | 'auto_sweep'
  | 'create_rule';

export type AssistantPlan = {
  intent:
    | 'ledger_query'
    | 'net_worth'
    | 'budget'
    | 'audit'
    | 'compare_entry'
    | 'recurring_action'
    | 'recurring_manage_action'
    | 'budget_action'
    | 'txn_modify_action'
    | 'reimburse_action'
    | 'month_compare'
    | 'auto_sweep_action'
    | 'rule_action'
    | 'general_chat';
  card?: AssistantCardData;
  fallbackReply: string;
  llmSystemPrompt: string;
  llmUserPrompt: string;
  /** 动作确认卡/精确列表卡无需强行让小模型长篇复述或胡编，可直接展示精准答复 */
  skipLlmText?: boolean;
  comparePrompt?: {
    system: string;
    user: string;
    schema: object;
  };
  /** 当确定性快路径未命中时，交由端侧模型跑一次轻量结构化意图路由 */
  routerPrompt?: {
    system: string;
    user: string;
    schema: object;
  };
};

type LedgerSnapshot = Pick<
  AppState,
  | 'txns'
  | 'categories'
  | 'accounts'
  | 'rules'
  | 'budgets'
  | 'categoryBudgets'
  | 'parseRules'
  | 'autoSweepRules'
  | 'recurringBills'
>;

function fmtMoney(v: number): string {
  const abs = Math.abs(Number.isFinite(v) ? v : 0);
  const [i, d] = abs.toFixed(2).split('.');
  return `¥${i.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${d}`;
}

function fmtSignedMoney(v: number): string {
  if (!Number.isFinite(v)) return '¥0.00';
  const rounded = Math.sign(v) * Math.round(Math.abs(v) * 100) / 100;
  return `${rounded < 0 ? '-' : ''}${fmtMoney(rounded)}`;
}

function fmtShortDate(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
}

function monthKeyOf(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function startOfDayLocal(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime();
}

function endOfDayLocal(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).getTime();
}

function parseSmallZhInt(raw: string): number | undefined {
  const s = raw.trim();
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  const map: Record<string, number> = {
    一: 1,
    二: 2,
    两: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9,
    十: 10,
  };
  if (s in map) return map[s];
  if (s.startsWith('十') && s.length === 2 && s[1] in map) return 10 + map[s[1]];
  if (s.endsWith('十') && s.length === 2 && s[0] in map) return map[s[0]] * 10;
  if (s.length === 3 && s[1] === '十' && s[0] in map && s[2] in map) {
    return map[s[0]] * 10 + map[s[2]];
  }
  return undefined;
}

/**
 * 解析自然语言查询里的精确时间范围（严格按本地时区自然日/自然周/自然月计算，周一为一周起始）。
 */
export function parseQueryTimeRange(query: string, now = Date.now()): TimeRange {
  const q = (query || '').trim();
  const cur = new Date(now);
  const todayStart = startOfDayLocal(cur);
  const todayEnd = endOfDayLocal(cur);
  const DAY = 86_400_000;

  if (/前天/.test(q)) {
    const s = todayStart - 2 * DAY;
    return { label: '前天', start: s, end: s + DAY - 1, prevStart: s - DAY, prevEnd: s - 1, isExplicit: true };
  }
  if (/昨天|昨日/.test(q)) {
    const s = todayStart - DAY;
    return { label: '昨天', start: s, end: s + DAY - 1, prevStart: s - DAY, prevEnd: s - 1, isExplicit: true };
  }
  if (/今天|今日/.test(q)) {
    return {
      label: '今天',
      start: todayStart,
      end: todayEnd,
      prevStart: todayStart - DAY,
      prevEnd: todayStart - 1,
      isExplicit: true,
    };
  }

  // 上周（上周一 00:00:00 至 上周日 23:59:59.999）
  const weekdayMon0 = (cur.getDay() + 6) % 7; // Mon=0 .. Sun=6
  const thisWeekStart = todayStart - weekdayMon0 * DAY;
  if (/上周|上星期|上礼拜/.test(q)) {
    const start = thisWeekStart - 7 * DAY;
    const end = thisWeekStart - 1;
    return {
      label: '上周',
      start,
      end,
      prevStart: start - 7 * DAY,
      prevEnd: start - 1,
      isExplicit: true,
    };
  }
  if (/本周|这周|这星期|这礼拜/.test(q)) {
    return {
      label: '本周',
      start: thisWeekStart,
      end: todayEnd,
      prevStart: thisWeekStart - 7 * DAY,
      prevEnd: thisWeekStart - 1,
      isExplicit: true,
    };
  }

  // 最近 N 天 / 近 N 天
  const recentM = q.match(/(?:最近|近|过去)\s*([0-9一二两三四五六七八九十]+)\s*天/);
  if (recentM) {
    const days = Math.max(1, Math.min(365, parseSmallZhInt(recentM[1]) ?? 7));
    const start = todayStart - (days - 1) * DAY;
    return {
      label: `近 ${days} 天`,
      start,
      end: todayEnd,
      prevStart: start - days * DAY,
      prevEnd: start - 1,
      isExplicit: true,
    };
  }

  // 最近 N 个月 / 近半年 / 本季度 / 上季度
  const recentMonths = q.match(/(?:最近|近|过去)\s*([0-9一二两三四五六七八九十]+)\s*个?\s*月/);
  if (recentMonths) {
    const months = Math.max(1, Math.min(24, parseSmallZhInt(recentMonths[1]) ?? 3));
    const start = new Date(cur.getFullYear(), cur.getMonth() - (months - 1), 1, 0, 0, 0, 0).getTime();
    const prevStart = new Date(cur.getFullYear(), cur.getMonth() - (months * 2 - 1), 1, 0, 0, 0, 0).getTime();
    return {
      label: `近 ${months} 个月`,
      start,
      end: todayEnd,
      prevStart,
      prevEnd: start - 1,
      isExplicit: true,
    };
  }
  if (/近半年|最近半年|过去半年|半年/.test(q)) {
    const start = new Date(cur.getFullYear(), cur.getMonth() - 5, 1, 0, 0, 0, 0).getTime();
    const prevStart = new Date(cur.getFullYear(), cur.getMonth() - 11, 1, 0, 0, 0, 0).getTime();
    return { label: '近半年', start, end: todayEnd, prevStart, prevEnd: start - 1, isExplicit: true };
  }
  if (/上季度|上一季度|上个季度/.test(q)) {
    const qIdx = Math.floor(cur.getMonth() / 3);
    const start = new Date(cur.getFullYear(), (qIdx - 1) * 3, 1, 0, 0, 0, 0).getTime();
    const end = new Date(cur.getFullYear(), qIdx * 3, 0, 23, 59, 59, 999).getTime();
    const prevStart = new Date(cur.getFullYear(), (qIdx - 2) * 3, 1, 0, 0, 0, 0).getTime();
    return { label: '上季度', start, end, prevStart, prevEnd: start - 1, isExplicit: true };
  }
  if (/本季度|这季度|这个季度/.test(q)) {
    const qIdx = Math.floor(cur.getMonth() / 3);
    const start = new Date(cur.getFullYear(), qIdx * 3, 1, 0, 0, 0, 0).getTime();
    const prevStart = new Date(cur.getFullYear(), (qIdx - 1) * 3, 1, 0, 0, 0, 0).getTime();
    return { label: '本季度', start, end: todayEnd, prevStart, prevEnd: start - 1, isExplicit: true };
  }

  // YYYY年M月 / 去年M月 / 今年M月
  const ym = q.match(/(20\d{2})\s*年\s*(\d{1,2})\s*月/);
  if (ym) {
    const y = parseInt(ym[1], 10);
    const m = Math.max(1, Math.min(12, parseInt(ym[2], 10)));
    const start = new Date(y, m - 1, 1, 0, 0, 0, 0).getTime();
    const end = new Date(y, m, 0, 23, 59, 59, 999).getTime();
    const prevStart = new Date(y, m - 2, 1, 0, 0, 0, 0).getTime();
    const prevEnd = start - 1;
    return { label: `${y}年${m}月`, start, end, prevStart, prevEnd, isExplicit: true };
  }
  const relYm = q.match(/(去年|今年|本年)\s*(\d{1,2})\s*月/);
  if (relYm) {
    const y = relYm[1] === '去年' ? cur.getFullYear() - 1 : cur.getFullYear();
    const m = Math.max(1, Math.min(12, parseInt(relYm[2], 10)));
    const start = new Date(y, m - 1, 1, 0, 0, 0, 0).getTime();
    const end = new Date(y, m, 0, 23, 59, 59, 999).getTime();
    const prevStart = new Date(y, m - 2, 1, 0, 0, 0, 0).getTime();
    return { label: `${y}年${m}月`, start, end, prevStart, prevEnd: start - 1, isExplicit: true };
  }

  // 上月 / 上个月
  if (/上个月|上月/.test(q)) {
    const start = new Date(cur.getFullYear(), cur.getMonth() - 1, 1, 0, 0, 0, 0).getTime();
    const end = new Date(cur.getFullYear(), cur.getMonth(), 0, 23, 59, 59, 999).getTime();
    const prevStart = new Date(cur.getFullYear(), cur.getMonth() - 2, 1, 0, 0, 0, 0).getTime();
    return { label: '上月', start, end, prevStart, prevEnd: start - 1, isExplicit: true };
  }

  // 单写「X月」（如「11月吃饭花了多少」）
  const mOnly = q.match(/(?:^|[^\d])(1[0-2]|[1-9])\s*月/);
  if (mOnly) {
    const m = parseInt(mOnly[1], 10);
    const y = m > cur.getMonth() + 1 ? cur.getFullYear() - 1 : cur.getFullYear();
    const start = new Date(y, m - 1, 1, 0, 0, 0, 0).getTime();
    const end = new Date(y, m, 0, 23, 59, 59, 999).getTime();
    const prevStart = new Date(y, m - 2, 1, 0, 0, 0, 0).getTime();
    return { label: `${m}月`, start, end, prevStart, prevEnd: start - 1, isExplicit: true };
  }

  if (/去年/.test(q)) {
    const y = cur.getFullYear() - 1;
    const start = new Date(y, 0, 1, 0, 0, 0, 0).getTime();
    const end = new Date(y, 11, 31, 23, 59, 59, 999).getTime();
    return { label: `${y}年`, start, end, isExplicit: true };
  }

  if (/今年|本年/.test(q)) {
    const y = cur.getFullYear();
    const start = new Date(y, 0, 1, 0, 0, 0, 0).getTime();
    return { label: '今年', start, end: todayEnd, isExplicit: true };
  }

  const thisMonthStart = new Date(cur.getFullYear(), cur.getMonth(), 1, 0, 0, 0, 0).getTime();
  const prevMonthStart = new Date(cur.getFullYear(), cur.getMonth() - 1, 1, 0, 0, 0, 0).getTime();
  const explicitThisMonth = /本月|这个月|当月/.test(q);
  return {
    label: '本月',
    start: thisMonthStart,
    end: todayEnd,
    prevStart: prevMonthStart,
    prevEnd: thisMonthStart - 1,
    isExplicit: explicitThisMonth,
  };
}

/** 口语分类同义词 → 真实种子分类名（严禁放单字宽泛词以免误拦截） */
const CATEGORY_SYNONYMS: Array<[RegExp, string]> = [
  [/喝奶茶|奶茶钱/, '奶茶'],
  [/喝咖啡|咖啡钱/, '咖啡'],
  [/买水果|水果钱/, '水果'],
  [/买菜|食材/, '做饭食材'],
  [/外卖|汉堡|炸鸡/, '快餐'],
  [/吃饭|干饭|饭钱|吃喝|饮食|点餐|餐费|吃的/, '餐饮'],
  [/买衣服|穿衣|衣服|鞋子|包包/, '服装鞋包'],
  [/化妆品|护肤品|美妆/, '美妆护肤'],
  [/网购|买东西|购物/, '购物'],
  [/打车|滴滴|网约车/, '打车租车'],
  [/坐地铁|公交|地铁/, '公共交通'],
  [/加油|充电/, '加油充电'],
  [/坐车|通勤|出行|车费/, '交通'],
  [/房租|租房/, '房租'],
  [/水电|电费|水费|燃气/, '水电燃气'],
  [/话费|网费|宽带/, '话费网费'],
  [/看病|挂号|医院/, '门诊'],
  [/买药|药店/, '药品'],
  [/医疗|看医生/, '医疗健康'],
  [/买书|看书/, '书籍'],
  [/学习|上课|教育|课程/, '教育'],
  [/旅游|度假|出游/, '旅游度假'],
  [/健身|运动|游泳/, '运动健身'],
  [/玩游戏|看电影|娱乐|追剧/, '休闲娱乐'],
  [/养宠|猫粮|狗粮|宠物/, '宠物'],
  [/发工资|工资|发薪|薪水/, '职业收入'],
  [/副业|兼职|提现/, '副业兼职'],
];

function resolveQueriedCategory(
  query: string,
  categories: Category[],
  wantedDirection?: 'expense' | 'income'
): { cat: Category; matchedIds: Set<string>; label: string } | undefined {
  const q = query.trim();
  const byId = new Map(categories.map((c) => [c.id, c]));

  const collectIds = (cat: Category): Set<string> => {
    const ids = new Set<string>([cat.id]);
    if (!cat.parentId) {
      for (const child of categories) {
        if (child.parentId === cat.id) ids.add(child.id);
      }
    }
    return ids;
  };

  // 1) 优先精确命中用户分类树中的名称（长名优先，避免「饮食」撞车）
  const pool = wantedDirection
    ? categories.filter((c) => c.kind === wantedDirection)
    : categories;
  const direct = pool
    .filter((c) => c.name.length >= 2 && q.includes(c.name))
    .sort((a, b) => b.name.length - a.name.length)[0];
  if (direct) {
    const parent = direct.parentId ? byId.get(direct.parentId) : undefined;
    return {
      cat: direct,
      matchedIds: collectIds(direct),
      label: parent ? `${parent.name} · ${direct.name}` : direct.name,
    };
  }

  // 2) 口语同义词映射（如「吃饭」→「餐饮」整个大类含全部小类）
  for (const [re, targetName] of CATEGORY_SYNONYMS) {
    if (!re.test(q)) continue;
    const hit =
      pool.find((c) => c.name === targetName && !c.parentId) ??
      pool.find((c) => c.name === targetName) ??
      categories.find((c) => c.name === targetName && !c.parentId) ??
      categories.find((c) => c.name === targetName);
    if (hit) {
      const parent = hit.parentId ? byId.get(hit.parentId) : undefined;
      return {
        cat: hit,
        matchedIds: collectIds(hit),
        label: parent ? `${parent.name} · ${hit.name}` : hit.name,
      };
    }
  }
  return undefined;
}

function resolveQueriedAccount(query: string, accounts: Account[]): Account | undefined {
  const q = query.trim();
  const direct = accounts
    .filter((a) => a.name.length >= 2 && q.includes(a.name))
    .sort((a, b) => b.name.length - a.name.length)[0];
  if (direct) return direct;
  if (/微信零钱|微信/.test(q)) return accounts.find((a) => a.name === '微信零钱');
  if (/支付宝/.test(q)) return accounts.find((a) => a.name === '支付宝余额');
  return undefined;
}

const MERCHANT_STOP_WORDS = new Set([
  '今天', '今日', '昨天', '昨日', '前天', '本周', '这周', '上周', '本月', '这个月', '当月', '上月', '上个月',
  '今年', '去年', '最近', '过去', '半年', '季度', '收入', '支出', '消费', '花费', '开销', '结余', '账单',
  '流水', '预算', '资产', '净资产', '总资产', '负债', '余额', '一共', '总共', '合计', '累计', '多少', '多少钱',
  '几笔', '帮我', '算下', '查下', '看看', '统计', '复盘', '分析', '对比', '记账', '规则',
]);

function extractQueriedMerchant(
  query: string,
  txns: Txn[],
  excludedTerms: Set<string>,
  allowDirectPrefix: boolean
): string | undefined {
  const q = query.trim();
  const qLow = q.toLowerCase();

  // 1) 优先从用户真实历史商户里最长匹配（支持「瑞幸咖啡花了多少」「麦当劳这个月消费多少」）
  const uniqueMerchants = new Set<string>();
  for (const t of txns) {
    const m = (t.merchant || '').trim();
    if (m.length >= 2 && m.length <= 20 && !MERCHANT_STOP_WORDS.has(m)) {
      uniqueMerchants.add(m);
    }
  }
  const matchedFromHistory = [...uniqueMerchants]
    .filter((m) => !excludedTerms.has(m.toLowerCase()) && qLow.includes(m.toLowerCase()))
    .sort((a, b) => b.length - a.length)[0];
  if (matchedFromHistory) return matchedFromHistory;

  // 2) 显式「在 XX 花了/消费/买了」
  const inMatch = q.match(/在\s*([^\s花消费支用了多少几笔，,。！？?]{2,14})\s*(?:花|消费|买|支|用)/);
  if (inMatch) {
    const cand = inMatch[1].trim();
    if (!MERCHANT_STOP_WORDS.has(cand) && !excludedTerms.has(cand.toLowerCase())) return cand;
  }

  // 3) 未命中分类/账户时，去掉时间/语气词后提取「XX 花了多少 / XX 消费多少 / XX 一共多少」
  if (!allowDirectPrefix) return undefined;
  const stripped = q
    .replace(/^(?:帮我|请帮我|麻烦|查一下|算一下|查下|算下|看看|问下)+/, '')
    .replace(/(?:今天|今日|昨天|昨日|前天|本周|这周|上周|本月|这个月|当月|上月|上个月|今年|去年|近\s*[0-9一二两三四五六七八九十]+\s*[天月]|最近\s*[0-9一二两三四五六七八九十]+\s*[天月]|20\d{2}年\d{1,2}月|\d{1,2}月)/g, ' ')
    .trim();
  const directM = stripped.match(
    /^([^\s花消费支用了多少几笔一共总共，,。！？?]{2,12})\s*(?:一共|总共|累计)?\s*(?:花了|花多少|消费|买了|用了)/
  );
  if (directM) {
    const cand = directM[1].trim();
    if (!MERCHANT_STOP_WORDS.has(cand) && !excludedTerms.has(cand.toLowerCase())) return cand;
  }
  return undefined;
}

function formatDelta(cur: number, prev: number): string | undefined {
  if (prev <= 0 && cur <= 0) return undefined;
  if (prev <= 0) return '上期无记录';
  const pct = ((cur - prev) / prev) * 100;
  const sign = pct >= 0 ? '+' : '';
  return `较上期 ${sign}${pct.toFixed(1)}%`;
}

function catPathOf(catId: string | undefined, catById: Map<string, Category>): string {
  if (!catId) return '待分类';
  const c = catById.get(catId);
  if (!c) return '待分类';
  const p = c.parentId ? catById.get(c.parentId) : undefined;
  return p ? `${p.name} · ${c.name}` : c.name;
}

function buildCompactLedgerContext(state: LedgerSnapshot, now: number): string {
  const curMonth = parseQueryTimeRange('本月', now);
  const monthTxns = state.txns.filter(
    (t) => isTxnCountedInStats(t) && t.date >= curMonth.start && t.date <= curMonth.end
  );
  let exp = 0;
  let inc = 0;
  const catTotals = new Map<string, number>();
  const catById = new Map(state.categories.map((c) => [c.id, c]));
  for (const t of monthTxns) {
    if (t.direction === 'expense') {
      exp += t.amount;
      const c = t.categoryId ? catById.get(t.categoryId) : undefined;
      const rootName = c?.parentId ? catById.get(c.parentId)?.name ?? c.name : c?.name ?? '待分类';
      catTotals.set(rootName, (catTotals.get(rootName) ?? 0) + t.amount);
    } else if (t.direction === 'income') {
      inc += t.amount;
    }
  }
  const topCats = [...catTotals.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([k, v]) => `${k} ${fmtMoney(v)}`)
    .join('、');
  const assets = state.accounts
    .filter((a) => a.kind === 'asset')
    .reduce((s, a) => s + a.balance, 0);
  const liabs = state.accounts
    .filter((a) => a.kind === 'liability')
    .reduce((s, a) => s + a.balance, 0);
  const accSummary = state.accounts
    .filter((a) => a.balance > 0)
    .sort((a, b) => b.balance - a.balance)
    .slice(0, 6)
    .map((a) => `${a.name} ${fmtMoney(a.balance)}`)
    .join('、');
  const mk = monthKeyOf(now);
  const budget = state.budgets[mk] ?? 0;
  const pendingReimb = state.txns.filter(
    (t) => t.direction === 'expense' && t.reimburseStatus === 'pending'
  );
  const pendingReimbSum = pendingReimb.reduce((s, t) => s + t.amount, 0);
  const activeBills = (state.recurringBills ?? []).filter((b) => b.enabled);
  const recentTxns = [...state.txns]
    .sort((a, b) => b.date - a.date)
    .slice(0, 6)
    .map(
      (t) =>
        `${fmtShortDate(t.date)} ${t.merchant} ${t.direction === 'income' ? '+' : '-'}${fmtMoney(t.amount)}`
    )
    .join('；');

  return [
    `本月支出 ${fmtMoney(exp)}，本月收入 ${fmtMoney(inc)}，本月结余 ${fmtSignedMoney(inc - exp)}，共 ${monthTxns.length} 笔。`,
    topCats ? `本月支出前三：${topCats}。` : '本月暂无支出记录。',
    budget > 0 ? `本月预算 ${fmtMoney(budget)}，剩余 ${fmtSignedMoney(budget - exp)}。` : '本月未设置总预算。',
    `当前总资产 ${fmtMoney(assets)}，总负债 ${fmtMoney(liabs)}，净资产 ${fmtSignedMoney(assets - liabs)}${accSummary ? `（主要账户：${accSummary}）` : ''}。`,
    pendingReimb.length > 0
      ? `待报销账单 ${pendingReimb.length} 笔，合计 ${fmtMoney(pendingReimbSum)}。`
      : '当前无待报销账单。',
    activeBills.length > 0
      ? `已启用周期账单 ${activeBills.length} 条：${activeBills.slice(0, 4).map((b) => `${b.name} ${fmtMoney(b.amount)}`).join('、')}。`
      : '当前尚未配置周期/固定账单。',
    recentTxns ? `最近几笔流水：${recentTxns}。` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function parseWeekdayToken(ch: string): number | undefined {
  const m: Record<string, number> = {
    日: 0,
    天: 0,
    一: 1,
    二: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    '1': 1,
    '2': 2,
    '3': 3,
    '4': 4,
    '5': 5,
    '6': 6,
    '7': 0,
  };
  return m[ch];
}

function parseZhAmount(raw: string): number | undefined {
  const s = raw.trim();
  if (!s) return undefined;
  if (/^\d+(?:\.\d{1,2})?$/.test(s)) {
    const v = Number(s);
    return Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : undefined;
  }
  const small = parseSmallZhInt(s);
  if (small && small > 0) return small;

  const digitMap: Record<string, number> = {
    零: 0,
    〇: 0,
    一: 1,
    二: 2,
    两: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9,
  };
  const unitMap: Record<string, number> = {
    十: 10,
    百: 100,
    千: 1000,
    万: 10000,
  };

  let total = 0;
  let section = 0;
  let num = 0;
  let lastUnit = 0;
  let sawAny = false;

  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch in digitMap) {
      num = digitMap[ch];
      sawAny = true;
    } else if (ch in unitMap) {
      const unit = unitMap[ch];
      sawAny = true;
      if (unit === 10000) {
        section = (section + (num || (section === 0 ? 1 : 0))) * unit;
        total += section;
        section = 0;
        num = 0;
      } else {
        section += (num === 0 && ch === '十' ? 1 : num) * unit;
        num = 0;
      }
      lastUnit = unit;
    } else {
      return undefined;
    }
  }
  // 口语简称：「一千五」= 1500，「两万三」= 23000，「三百五」= 350
  if (num > 0 && lastUnit >= 100 && !s.includes('零') && !s.includes('〇')) {
    total += section + num * (lastUnit / 10);
  } else {
    total += section + num;
  }
  return sawAny && total > 0 ? total : undefined;
}

function extractFlexibleAmount(query: string, stripSpan?: string): number | undefined {
  const work = stripSpan ? query.replace(stripSpan, ' ') : query;
  const allMatches = [...work.matchAll(/(\d+(?:\.\d{1,2})?)/g)];
  for (const m of allMatches) {
    const idx = m.index ?? 0;
    const before = work.slice(Math.max(0, idx - 3), idx);
    const after = work.slice(idx + m[0].length, idx + m[0].length + 2);
    if (/^[号日天月年]/.test(after)) continue;
    if (/(?:周|星期|礼拜)\s*$/.test(before)) continue;
    if (/每\s*$/.test(before) && /^[天月年]/.test(after)) continue;
    const v = Number(m[1]);
    if (Number.isFinite(v) && v > 0) return Math.round(v * 100) / 100;
  }
  const zhM = work.match(/([零〇一二两三四五六七八九十百千万]+)\s*(?:元|块)/);
  if (zhM) {
    const val = parseZhAmount(zhM[1]);
    if (val && val > 0) return val;
  }
  return undefined;
}

/**
 * 解析自然语言创建周期账单指令（如「每个月一号支出 10 元话费」「每周五支出 35 元外卖」「每月15号工资收入 8000」）。
 */
function parseRecurringBillDraft(
  query: string,
  state: LedgerSnapshot,
  now: number
): RecurringBillDraft | null {
  const q = query.trim();
  if (/算多吗|贵吗|合理吗|花了多少|平均|一共多少|预算|上限|额度|怎么|如何/.test(q)) return null;
  const cur = new Date(now);
  let frequency: RecurringFrequency | null = null;
  let dayOfMonth: number | undefined;
  let intervalDays: number | undefined;
  let nextRunAt = 0;
  let scheduleSpan = '';

  const monthlyM = q.match(
    /(?:每个月|每月)\s*(?:(月底|月末)|第\s*([0-9一二两三四五六七八九十]+)\s*(?:号|日|天)?|([0-9一二两三四五六七八九十]+)\s*(?:号|日))/
  );
  const weeklyM = q.match(/(?:每个?星期|每个?礼拜|每周)\s*([一二三四五六日天1-7])/);
  const yearlyM = q.match(/每年\s*([0-9一二两三四五六七八九十]+)\s*月\s*([0-9一二两三四五六七八九十]+)\s*(?:号|日)?/);
  const dailyM = q.match(/(?:每隔|每)\s*([0-9一二两三四五六七八九十]+)\s*天|每天|每日/);

  if (yearlyM) {
    frequency = 'yearly';
    scheduleSpan = yearlyM[0];
    const ym = Math.max(1, Math.min(12, parseSmallZhInt(yearlyM[1]) ?? cur.getMonth() + 1));
    const yd = Math.max(1, Math.min(31, parseSmallZhInt(yearlyM[2]) ?? cur.getDate()));
    const lastCur = new Date(cur.getFullYear(), ym, 0).getDate();
    const tsCur = new Date(cur.getFullYear(), ym - 1, Math.min(yd, lastCur), 9, 0, 0, 0).getTime();
    if (tsCur > now) {
      nextRunAt = tsCur;
    } else {
      const lastNext = new Date(cur.getFullYear() + 1, ym, 0).getDate();
      nextRunAt = new Date(cur.getFullYear() + 1, ym - 1, Math.min(yd, lastNext), 9, 0, 0, 0).getTime();
    }
  } else if (monthlyM) {
    frequency = 'monthly';
    scheduleSpan = monthlyM[0];
    const rawD = monthlyM[1] || monthlyM[2] || monthlyM[3] || '';
    dayOfMonth =
      rawD === '月底' || rawD === '月末'
        ? 31
        : Math.max(1, Math.min(31, parseSmallZhInt(rawD) ?? cur.getDate()));
    const lastCur = new Date(cur.getFullYear(), cur.getMonth() + 1, 0).getDate();
    const tsCur = new Date(
      cur.getFullYear(),
      cur.getMonth(),
      Math.min(dayOfMonth, lastCur),
      9,
      0,
      0,
      0
    ).getTime();
    if (tsCur > now) {
      nextRunAt = tsCur;
    } else {
      const lastNext = new Date(cur.getFullYear(), cur.getMonth() + 2, 0).getDate();
      nextRunAt = new Date(
        cur.getFullYear(),
        cur.getMonth() + 1,
        Math.min(dayOfMonth, lastNext),
        9,
        0,
        0,
        0
      ).getTime();
    }
  } else if (weeklyM) {
    frequency = 'weekly';
    scheduleSpan = weeklyM[0];
    const dow = parseWeekdayToken(weeklyM[1]) ?? cur.getDay();
    let delta = (dow - cur.getDay() + 7) % 7;
    const cand = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() + delta, 9, 0, 0, 0).getTime();
    if (cand <= now) delta += 7;
    nextRunAt = normalizeRecurringTime(now + delta * 86_400_000);
  } else if (dailyM) {
    frequency = 'daily';
    scheduleSpan = dailyM[0];
    intervalDays = dailyM[1] ? Math.max(1, Math.min(365, parseSmallZhInt(dailyM[1]) ?? 1)) : 1;
    nextRunAt = normalizeRecurringTime(now + intervalDays * 86_400_000);
  } else if (/每月|每个月/.test(q)) {
    frequency = 'monthly';
    scheduleSpan = q.match(/每个月|每月/)?.[0] ?? '';
    dayOfMonth = cur.getDate();
    const lastNext = new Date(cur.getFullYear(), cur.getMonth() + 2, 0).getDate();
    nextRunAt = new Date(
      cur.getFullYear(),
      cur.getMonth() + 1,
      Math.min(dayOfMonth, lastNext),
      9,
      0,
      0,
      0
    ).getTime();
  }

  if (!frequency) return null;
  const amount = extractFlexibleAmount(q, scheduleSpan);
  if (!amount) return null;

  const isIncome = /收入|工资|发薪|进账|到账|房租收入|收租|分红|补贴|生活费/.test(q) && !/支出|交房租|付房租|扣款|扣费|缴费/.test(q);
  const direction: 'expense' | 'income' = isIncome ? 'income' : 'expense';

  const matchedAcc = resolveQueriedAccount(q, state.accounts);
  let cleaned = q.replace(scheduleSpan, ' ');
  if (matchedAcc) {
    cleaned = cleaned.replace(new RegExp(`(?:用|从|通过)?\\s*${matchedAcc.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'g'), ' ');
  }
  cleaned = cleaned
    .replace(/^(?:帮我|请帮我|麻烦|添加|新增|创建|设置|开启|启动|建一个|加一个|记一个)+/g, ' ')
    .replace(/周期账单|周期记账|固定账单|定期记账|自动入账|自动记账|自动扣款/g, ' ')
    .replace(/\d+(?:\.\d{1,2})?\s*(?:元|块|rmb|人民币)?/gi, ' ')
    .replace(/[零〇一二两三四五六七八九十百千万]+\s*(?:元|块)/g, ' ')
    .replace(/支出|收入|消费|扣款|扣费|记一笔|记账|通过/g, ' ')
    .replace(/(?:^|\s)(?:交(?!通|易|友)|付(?!款)|用|从|到)(?=\S)/g, ' ')
    .replace(/的(?=\s|$)/g, ' ');
  const nameRaw = cleaned.replace(/[\s，,。！!？?：:、]+/g, ' ').trim();

  // 用本地解析引擎 + 分类同义词识别最贴切的分类
  const catById = new Map(state.categories.map((c) => [c.id, c]));
  const probe = analyzeAutoText(
    `${nameRaw || q} ${amount}`,
    state.rules,
    state.categories,
    state.accounts,
    now,
    state.parseRules ?? []
  );
  const synCat = resolveQueriedCategory(nameRaw || q, state.categories, direction);
  const probeCat =
    probe.ok && probe.categoryId && catById.get(probe.categoryId)?.kind === direction
      ? catById.get(probe.categoryId)
      : undefined;
  const chosenCat = probeCat ?? synCat?.cat;
  const finalName = nameRaw || chosenCat?.name || (direction === 'income' ? '固定收入' : '固定支出');
  const tempBill: RecurringBill = {
    id: 'preview',
    name: finalName,
    amount,
    direction,
    frequency,
    dayOfMonth,
    intervalDays,
    nextRunAt,
    enabled: true,
    createdAt: now,
  };

  return {
    name: finalName,
    amount,
    direction,
    frequency,
    dayOfMonth,
    intervalDays,
    categoryId: chosenCat?.id,
    categoryName: catPathOf(chosenCat?.id, catById),
    accountId: matchedAcc?.id ?? (probe.ok ? probe.accountId : undefined),
    accountName:
      matchedAcc?.name ??
      (probe.ok && probe.accountName ? probe.accountName : '未指定账户'),
    nextRunAt,
    scheduleLabel: describeRecurringSchedule(tempBill),
    nextDateText: formatRecurringNextDate(nextRunAt),
  };
}

/**
 * 解析自然语言设置预算指令（如「把本月预算设为 3000」「餐饮预算设 1200」）。
 */
function parseBudgetSetAction(
  query: string,
  state: LedgerSnapshot,
  now: number
): BudgetActionCardData | null {
  const q = query.trim();
  const hasBudgetCue = /预算/.test(q);
  const hasControlCue = /控制在|不超过|上限设为|限额设为/.test(q);
  if (!hasBudgetCue && !hasControlCue) return null;
  if (
    hasBudgetCue &&
    !/(?:设为|设置为|设定为|设置|改成|改为|调成|调为|定为|调整为|设成|设|控制在|不超过)/.test(q)
  ) {
    return null;
  }
  const amount = extractFlexibleAmount(q);
  if (!amount) return null;

  const cur = new Date(now);
  let targetDate: Date;
  if (/下个月|下月/.test(q)) {
    targetDate = new Date(cur.getFullYear(), cur.getMonth() + 1, 1);
  } else {
    const tr = parseQueryTimeRange(q, now);
    targetDate = new Date(tr.isExplicit ? tr.start : now);
  }
  const mk = monthKeyOf(targetDate.getTime());
  const mLabel = `${targetDate.getFullYear()}年${targetDate.getMonth() + 1}月`;

  const expRoots = state.categories.filter((c) => !c.parentId && c.kind === 'expense' && c.enabled);
  const matchedRoot =
    expRoots.find((c) => q.includes(c.name)) ??
    (() => {
      const qCat = resolveQueriedCategory(q, state.categories, 'expense');
      if (!qCat) return undefined;
      return qCat.cat.parentId
        ? state.categories.find((c) => c.id === qCat.cat.parentId)
        : qCat.cat;
    })();

  return {
    kind: 'budget_action',
    monthKey: mk,
    monthLabel: mLabel,
    amount,
    rootCategoryId: matchedRoot?.id,
    rootCategoryName: matchedRoot?.name,
  };
}

/**
 * 解析启停/删除已有周期账单指令（如「暂停房租周期账单」「恢复话费周期账单」「删掉视频会员固定账单」）。
 */
function parseRecurringManageAction(
  query: string,
  state: LedgerSnapshot
): RecurringManageCardData | null {
  const q = query.trim();
  const bills = state.recurringBills ?? [];
  if (bills.length === 0) return null;

  const isDelete = /(?:删掉|删除|移除|取消)/.test(q) && /周期|固定|自动入账|自动扣款/.test(q);
  const isPause = /(?:暂停|停用|关闭|先停)/.test(q);
  const isEnable = /(?:恢复|重新开启|重新启用|打开|启用)/.test(q) && !/怎么|如何|能帮我/.test(q);
  if (!isDelete && !isPause && !isEnable) return null;

  const hasRecurringCue = /周期|固定|定期|自动扣款|自动入账/.test(q);
  const matchedBill =
    bills.find((b) => b.name && q.includes(b.name)) ??
    (hasRecurringCue && bills.length === 1 ? bills[0] : undefined);
  if (!matchedBill) return null;
  // 若没提「周期/固定」关键词，避免误把普通账单删除指令错配成删周期账单
  if (!hasRecurringCue && isDelete) return null;

  const op: 'pause' | 'enable' | 'delete' = isDelete
    ? 'delete'
    : isPause
      ? 'pause'
      : 'enable';

  return {
    kind: 'recurring_manage_action',
    op,
    billId: matchedBill.id,
    name: matchedBill.name,
    amountText: fmtMoney(matchedBill.amount),
    scheduleLabel: describeRecurringSchedule(matchedBill),
    currentEnabled: matchedBill.enabled,
  };
}

/**
 * 解析核销待报销指令（如「把滴滴报销核销了」「核销全部待报销」「把上周打车报销入账」）。
 */
function parseReimburseSettleAction(
  query: string,
  state: LedgerSnapshot
): ReimburseActionCardData | null {
  const q = query.trim();
  if (!/核销|报销.*(?:到账|入账|退回|已报|完成|结清)|(?:到账|已报).*报销/.test(q)) {
    return null;
  }
  const accById = new Map(state.accounts.map((a) => [a.id, a]));
  const pending = state.txns
    .filter((t) => t.direction === 'expense' && t.reimburseStatus === 'pending')
    .sort((a, b) => b.date - a.date);
  if (pending.length === 0) return null;

  const isAll = /全部|所有|都核销/.test(q);
  let targets = pending;
  if (!isAll) {
    const qLow = q.toLowerCase();
    // 支持双向匹配：用户说「把滴滴报销核销了」也能精准命中「滴滴出行」
    const strippedCue = q
      .replace(/^(?:帮我|请帮我|麻烦|请)?(?:把|将)?/, '')
      .replace(/(?:上周|本周|这周|上个月|本月|这个月|昨天|今天|刚才|那笔|这笔|待报销|未报销|的|报销|核销|了|到账|入账|退回|已报|完成|结清|账单|费用)+/g, ' ')
      .replace(/[\s，,。！!？?]+/g, ' ')
      .trim();
    const probeTokens = strippedCue
      .split(' ')
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.length >= 2);

    const byMerch = pending.filter((t) => {
      const mLow = t.merchant.toLowerCase();
      if (mLow.length >= 2 && qLow.includes(mLow)) return true;
      return probeTokens.some((tok) => mLow.includes(tok));
    });
    if (byMerch.length > 0) {
      targets = byMerch;
    } else {
      const amtHint = extractFlexibleAmount(q);
      if (amtHint) {
        const byAmt = pending.filter((t) => Math.abs(t.amount - amtHint) < 0.01);
        if (byAmt.length > 0) targets = byAmt;
      } else {
        const qCat = resolveQueriedCategory(q, state.categories, 'expense');
        if (qCat) {
          const byCat = pending.filter((t) => t.categoryId && qCat.matchedIds.has(t.categoryId));
          if (byCat.length > 0) targets = byCat;
        }
      }
    }
  }

  const picked = targets.slice(0, 6);
  const total = picked.reduce((s, t) => s + t.amount, 0);
  return {
    kind: 'reimburse_action',
    items: picked.map((t) => ({
      txnId: t.id,
      merchant: t.merchant,
      amount: t.amount,
      amountText: fmtMoney(t.amount),
      dateText: fmtShortDate(t.date),
      accountId: t.accountId,
      accountName: (t.accountId && accById.get(t.accountId)?.name) || '未指定账户',
    })),
    totalText: fmtMoney(total),
    appliedIds: [],
  };
}

/**
 * 解析修改/删除最近一笔账单的指令（如「把刚才那笔瑞幸改成下午茶」「把上一笔金额改成 28」「删掉刚才记错的那笔」）。
 */
function parseTxnModifyAction(
  query: string,
  state: LedgerSnapshot
): TxnModifyActionCardData | null {
  const q = query.trim();
  if (state.txns.length === 0) return null;
  if (/预算|周期账单|固定账单|规则/.test(q)) return null;

  const isDelete =
    /(?:删掉|删除|撤回|撤销).*(?:刚才|上一笔|最近|那笔|这笔)|(?:刚才|上一笔|最近|那笔|这笔).*(?:删掉|删除|撤回|不要了)/.test(
      q
    );
  const isEdit =
    /(?:把|将)?(?:刚才|刚刚|上一笔|最后一笔|最近那笔|最近一笔|那笔|这笔).*(?:改成|改为|换到|换成|归到|归类到|调成|改为|分类为)/.test(
      q
    ) ||
    /(?:刚才|刚刚|上一笔|最近一笔).*(?:算作|归为|应该算|改一下)/.test(q);

  if (!isDelete && !isEdit) return null;

  const recentPool = [...state.txns]
    .sort((a, b) => (b.createdAt ?? b.date) - (a.createdAt ?? a.date))
    .slice(0, 20);

  // 先把“改成/改为/换成”前面的指代部分提取出来，用于定位目标账单
  const splitM = q.split(/(?:改成|改为|换成|换到|归到|归类到|调成|算作|归为|分类为)/);
  const subjectPart = (splitM[0] ?? q).trim();
  const targetPart = (splitM[1] ?? '').trim();

  const subjLow = subjectPart.toLowerCase();
  const subjProbeTokens = subjectPart
    .replace(
      /(?:帮我|请帮我|麻烦|把|将|删掉|删除|撤回|撤销|刚才|刚刚|上一笔|最后一笔|最近那笔|最近一笔|记错的|那笔|这笔|金额|账户|分类|的)+/g,
      ' '
    )
    .replace(/\d+(?:\.\d{1,2})?\s*(?:元|块)?/g, ' ')
    .replace(/[\s，,。！!？?]+/g, ' ')
    .trim()
    .split(' ')
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length >= 2);

  const targetTxn =
    recentPool.find(
      (t) => t.merchant.length >= 2 && subjLow.includes(t.merchant.toLowerCase())
    ) ??
    recentPool.find(
      (t) =>
        subjProbeTokens.length > 0 &&
        subjProbeTokens.some((tok) => t.merchant.toLowerCase().includes(tok))
    ) ??
    (() => {
      const subjAmt = extractFlexibleAmount(subjectPart);
      if (subjAmt) {
        const hitAmt = recentPool.find((t) => Math.abs(t.amount - subjAmt) < 0.01);
        if (hitAmt) return hitAmt;
      }
      return recentPool[0];
    })();

  if (!targetTxn) return null;

  const catById = new Map(state.categories.map((c) => [c.id, c]));
  const accById = new Map(state.accounts.map((a) => [a.id, a]));
  const beforeCat =
    targetTxn.direction === 'transfer' ? '互转' : catPathOf(targetTxn.categoryId, catById);
  const beforeAcc = (targetTxn.accountId && accById.get(targetTxn.accountId)?.name) || '未指定账户';
  const beforeSummary = `${beforeCat} · ${beforeAcc} · ${fmtMoney(targetTxn.amount)}`;

  if (isDelete) {
    return {
      kind: 'txn_modify_action',
      op: 'delete',
      txnId: targetTxn.id,
      merchant: targetTxn.merchant,
      amountText: `${targetTxn.direction === 'income' ? '+' : '-'}${fmtMoney(targetTxn.amount)}`,
      dateText: fmtShortDate(targetTxn.date),
      direction: targetTxn.direction,
      beforeSummary,
      afterSummary: '移入回收站（7 天内随时可恢复）',
    };
  }

  if (!targetPart || targetTxn.direction === 'transfer') return null;

  const patch: NonNullable<TxnModifyActionCardData['patch']> = {};
  const changes: string[] = [];

  // 1) 改金额
  const nextAmt = extractFlexibleAmount(targetPart);
  if (nextAmt && Math.abs(nextAmt - targetTxn.amount) >= 0.01) {
    patch.amount = nextAmt;
    changes.push(`金额 → ${fmtMoney(nextAmt)}`);
  }

  // 2) 改账户
  const nextAcc = resolveQueriedAccount(targetPart, state.accounts);
  if (nextAcc && nextAcc.id !== targetTxn.accountId) {
    patch.accountId = nextAcc.id;
    patch.accountName = nextAcc.name;
    changes.push(`账户 → ${nextAcc.name}`);
  }

  // 3) 改分类
  const dirKind = targetTxn.direction === 'income' ? 'income' : 'expense';
  const nextCat = resolveQueriedCategory(targetPart, state.categories, dirKind);
  if (nextCat && nextCat.cat.id !== targetTxn.categoryId) {
    // 优先选小类；若只命中大类则选其第一个启用小类或大类本身
    const chosen =
      nextCat.cat.parentId
        ? nextCat.cat
        : state.categories.find(
            (c) => c.parentId === nextCat.cat.id && c.enabled && c.kind === dirKind
          ) ?? nextCat.cat;
    patch.categoryId = chosen.id;
    patch.categoryName = catPathOf(chosen.id, catById);
    changes.push(`分类 → ${patch.categoryName}`);
  }

  if (changes.length === 0) return null;

  return {
    kind: 'txn_modify_action',
    op: 'edit',
    txnId: targetTxn.id,
    merchant: targetTxn.merchant,
    amountText: `${targetTxn.direction === 'income' ? '+' : '-'}${fmtMoney(targetTxn.amount)}`,
    dateText: fmtShortDate(targetTxn.date),
    direction: targetTxn.direction,
    beforeSummary,
    afterSummary: changes.join('；'),
    patch,
  };
}

/**
 * 构建跨月环比对比 + 隐形固定扣费发现卡片（100% 本地精确计算）。
 */
function buildMonthCompareCard(
  state: LedgerSnapshot,
  now: number
): { card: MonthCompareCardData; facts: string; fallbackReply: string } {
  const curDate = new Date(now);
  const curStart = new Date(curDate.getFullYear(), curDate.getMonth(), 1, 0, 0, 0, 0).getTime();
  const curEnd = endOfDayLocal(curDate);
  const prevMonthDate = new Date(curDate.getFullYear(), curDate.getMonth() - 1, 1);
  const prevStart = new Date(
    prevMonthDate.getFullYear(),
    prevMonthDate.getMonth(),
    1,
    0,
    0,
    0,
    0
  ).getTime();
  const prevEnd = new Date(
    prevMonthDate.getFullYear(),
    prevMonthDate.getMonth() + 1,
    0,
    23,
    59,
    59,
    999
  ).getTime();

  const curLabel = `${curDate.getMonth() + 1}月`;
  const prevLabel = `${prevMonthDate.getMonth() + 1}月`;
  const catById = new Map(state.categories.map((c) => [c.id, c]));
  const accById = new Map(state.accounts.map((a) => [a.id, a]));

  const curTxns = state.txns.filter(
    (t) =>
      isTxnCountedInStats(t) &&
      t.direction === 'expense' &&
      t.date >= curStart &&
      t.date <= curEnd
  );
  const prevTxns = state.txns.filter(
    (t) =>
      isTxnCountedInStats(t) &&
      t.direction === 'expense' &&
      t.date >= prevStart &&
      t.date <= prevEnd
  );

  const curTotal = curTxns.reduce((s, t) => s + t.amount, 0);
  const prevTotal = prevTxns.reduce((s, t) => s + t.amount, 0);
  const totalDiff = curTotal - prevTotal;

  const rootBucket = (list: Txn[]) => {
    const m = new Map<string, { sum: number; color?: string }>();
    for (const t of list) {
      const c = t.categoryId ? catById.get(t.categoryId) : undefined;
      const root = c?.parentId ? catById.get(c.parentId) : c;
      const label = root?.name ?? '待分类';
      const entry = m.get(label) ?? { sum: 0, color: root?.color ?? '#4D96FF' };
      entry.sum += t.amount;
      m.set(label, entry);
    }
    return m;
  };

  const curMap = rootBucket(curTxns);
  const prevMap = rootBucket(prevTxns);
  const allLabels = new Set([...curMap.keys(), ...prevMap.keys()]);
  const rawDiffs = [...allLabels]
    .map((label) => {
      const cv = curMap.get(label)?.sum ?? 0;
      const pv = prevMap.get(label)?.sum ?? 0;
      const diff = cv - pv;
      return {
        label,
        cv,
        pv,
        diff,
        color: curMap.get(label)?.color ?? prevMap.get(label)?.color ?? '#4D96FF',
      };
    })
    .filter((x) => Math.abs(x.diff) >= 1)
    .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))
    .slice(0, 5);

  const maxAbs = Math.max(1, ...rawDiffs.map((x) => Math.abs(x.diff)));
  const categoryDiffs = rawDiffs.map((x) => ({
    label: x.label,
    currentText: fmtMoney(x.cv),
    prevText: fmtMoney(x.pv),
    deltaText: `${x.diff >= 0 ? '+' : '-'}${fmtMoney(Math.abs(x.diff))}`,
    increase: x.diff > 0,
    ratio: Math.min(1, Math.abs(x.diff) / maxAbs),
    color: x.color,
  }));

  // 隐形固定扣费扫描：近 95 天内同一商户在 >=2 个不同月份出现，且扣款日差 <=3 天、金额浮差 <=10%，且未建周期账单
  const existingRecNames = new Set(
    (state.recurringBills ?? []).map((b) => b.name.trim().toLowerCase())
  );
  const ninetyFiveDaysAgo = now - 95 * 86_400_000;
  const byMerch = new Map<string, Txn[]>();
  for (const t of state.txns) {
    if (!isTxnCountedInStats(t) || t.direction !== 'expense') continue;
    if (t.date < ninetyFiveDaysAgo || t.merchant.trim().length < 2) continue;
    const key = t.merchant.trim().toLowerCase();
    if (existingRecNames.has(key)) continue;
    const arr = byMerch.get(key) ?? [];
    arr.push(t);
    byMerch.set(key, arr);
  }

  const suspectedRecurring: MonthCompareCardData['suspectedRecurring'] = [];
  for (const [, list] of byMerch.entries()) {
    const byMonth = new Map<string, Txn[]>();
    for (const item of list.sort((a, b) => b.date - a.date)) {
      const mk = monthKeyOf(item.date);
      const arr = byMonth.get(mk) ?? [];
      arr.push(item);
      byMonth.set(mk, arr);
    }
    if (byMonth.size < 2) continue;
    // 排除高频日常消费（例如咖啡/地铁/食堂每月消费 >2 次），只识别真正按月固定扣费的订阅/账单
    if ([...byMonth.values()].some((arr) => arr.length > 2)) continue;
    const samples = [...byMonth.values()].map((arr) => arr[0]);
    const ref = samples[0];
    const refDay = new Date(ref.date).getDate();
    const consistent = samples.every((s) => {
      const dayDiff = Math.abs(new Date(s.date).getDate() - refDay);
      const amtDiffRatio = Math.abs(s.amount - ref.amount) / Math.max(1, ref.amount);
      return dayDiff <= 3 && amtDiffRatio <= 0.1;
    });
    if (!consistent) continue;
    suspectedRecurring.push({
      merchant: ref.merchant,
      amount: ref.amount,
      amountText: fmtMoney(ref.amount),
      dayOfMonth: refDay,
      monthsCount: samples.length,
      categoryId: ref.categoryId,
      categoryName: catPathOf(ref.categoryId, catById),
      accountId: ref.accountId,
      accountName: (ref.accountId && accById.get(ref.accountId)?.name) || '未指定账户',
    });
  }
  suspectedRecurring.sort((a, b) => b.monthsCount - a.monthsCount || b.amount - a.amount);

  const deltaText =
    prevTotal <= 0
      ? `${curLabel}已支出 ${fmtMoney(curTotal)}`
      : `${totalDiff >= 0 ? '多花' : '少花'} ${fmtMoney(Math.abs(totalDiff))}（${totalDiff >= 0 ? '+' : ''}${Math.round((totalDiff / prevTotal) * 100)}%）`;

  const card: MonthCompareCardData = {
    kind: 'month_compare',
    currentMonthLabel: curLabel,
    prevMonthLabel: prevLabel,
    currentExpenseText: fmtMoney(curTotal),
    prevExpenseText: fmtMoney(prevTotal),
    deltaText,
    deltaTone: totalDiff > 1 ? 'expense' : totalDiff < -1 ? 'income' : 'neutral',
    categoryDiffs,
    suspectedRecurring: suspectedRecurring.slice(0, 3),
  };

  const diffSummary = categoryDiffs
    .slice(0, 3)
    .map((d) => `${d.label} ${d.deltaText}`)
    .join('、');
  const subSummary =
    card.suspectedRecurring.length > 0
      ? `发现 ${card.suspectedRecurring.length} 项疑似固定扣费：${card.suspectedRecurring.map((s) => `${s.merchant}(每月${s.dayOfMonth}日左右 ${s.amountText})`).join('、')}。`
      : '';
  const facts = [
    `${curLabel}支出 ${fmtMoney(curTotal)}，${prevLabel}支出 ${fmtMoney(prevTotal)}，${deltaText}。`,
    diffSummary ? `变动最大分类：${diffSummary}。` : '',
    subSummary,
  ]
    .filter(Boolean)
    .join('\n');

  const fallbackReply = `${curLabel}支出 ${fmtMoney(curTotal)}，较${prevLabel}（${fmtMoney(prevTotal)}）${deltaText}${diffSummary ? `；主要变化在 ${diffSummary}` : ''}。${subSummary}`;

  return { card, facts, fallbackReply };
}

const LLM_ROUTER_SCHEMA = {
  type: 'object',
  properties: {
    tool: {
      type: 'string',
      enum: [
        'none',
        'query_ledger',
        'month_compare',
        'audit',
        'net_worth',
        'budget',
        'set_budget',
        'create_recurring',
        'manage_recurring',
        'settle_reimburse',
        'edit_last_txn',
        'compare_entry',
        'auto_sweep',
        'create_rule',
      ],
    },
    normalizedQuery: { type: 'string' },
  },
  required: ['tool', 'normalizedQuery'],
  additionalProperties: false,
};

function buildLlmRouterPrompt(query: string, accounts: Account[] = []): {
  system: string;
  user: string;
  schema: object;
} {
  const accList = accounts.map((a) => a.name).slice(0, 14).join('、') || '暂无';
  return {
    system: [
      '你是记账 App 的轻量意图路由器，只输出严格 JSON。',
      `用户已有账户：${accList}`,
      '判断用户原话属于哪一个本地工具：',
      '- auto_sweep: 设置账户入账自动联动互转（如「支付宝余额入账后自动互转到余额宝」「微信零钱自动转零钱通」）',
      '- create_rule: 新建分类规则、账户映射规则或解析规则（如「以后买星巴克归到咖啡」「看到XX识别为收入」「把XX改成YY」）',
      '- query_ledger: 查消费/收入/某分类/某商户/某时间段花了多少',
      '- month_compare: 跨月环比对比、多花在哪、隐形扣费/连续订阅发现',
      '- audit: 账本体检、清理待分类、排查重复记账、整理未分类',
      '- net_worth: 仅在明确查询净资产、总资产、负债或某账户当前余额时才选此项；提及余额做规则/功能讨论时绝不选此项',
      '- budget: 查本月预算剩余或进度',
      '- set_budget: 修改/设置月预算或分类预算（如把餐饮控制在1500以内）',
      '- create_recurring: 新建周期固定账单',
      '- manage_recurring: 暂停/恢复/删除已有周期账单',
      '- settle_reimburse: 核销待报销账单',
      '- edit_last_txn: 修改或删除刚才/最近记的一笔账',
      '- compare_entry: 记一笔或对比规则记账',
      '- none: 功能咨询、理财建议、闲聊或当前工具无法直接覆盖的复合问题',
      '若非 none，请在 normalizedQuery 中将原话改写为简洁清晰的中文标准指令（保留原账户名、金额、日期、商户名）。',
    ].join('\n'),
    user: `用户原话：「${query}」`,
    schema: LLM_ROUTER_SCHEMA,
  };
}

/**
 * 识别「账户入账自动联动互转」需求（如「支付宝开通了余额自动转入余额宝，以后放到余额的自动再互转到余额宝」）。
 * 精准识别源账户（from）与目标账户（to），返回双方案确认卡。
 */
function parseAutoSweepAction(
  query: string,
  state: LedgerSnapshot
): AutoSweepActionCardData | null {
  const q = query.trim();
  const hasSweepIntent =
    /(?:自动(?:再)?(?:互转|转入|转到|转至|转进|归集)|(?:放到|入账到?|进到?|到账到?).{1,14}(?:自动|再)?(?:互转|转入|转到|转至)|联动互转)/.test(
      q
    );
  if (!hasSweepIntent) return null;

  const accounts = state.accounts;
  if (accounts.length === 0) return null;

  const splitM = q.match(
    /(?:自动(?:再)?(?:互转|转入|转到|转至|转进|归集)|(?:互转|转入|转到|转至)(?:到|至)?)\s*([\u4e00-\u9fa5A-Za-z0-9+]{2,14})/
  );
  const targetRaw = splitM?.[1]?.replace(/(?:的?功能|里|里面|中|账户|卡).*$/, '').trim() ?? '';

  const findAccountByPhrase = (
    phrase: string,
    excludeId?: string,
    preferAsset = false
  ): Account | undefined => {
    const p = phrase.trim();
    if (!p) return undefined;
    const rawPool = accounts.filter((a) => a.id !== excludeId);
    const pool = preferAsset
      ? [...rawPool].sort((a, b) => (a.kind === 'asset' ? 0 : 1) - (b.kind === 'asset' ? 0 : 1))
      : rawPool;
    // 先识别带平台语义的复合账户（如「支付宝…余额」优先于同名「支付宝」），避免误选宽泛账户
    if (/余额宝/.test(p)) {
      const hit = pool.find((a) => a.name.includes('余额宝'));
      if (hit) return hit;
    }
    if (/零钱通/.test(p)) {
      const hit = pool.find((a) => a.name.includes('零钱通'));
      if (hit) return hit;
    }
    if (/支付宝.*余额|余额.*支付宝/.test(p)) {
      const hit = pool.find((a) => /支付宝余额/.test(a.name)) ?? pool.find((a) => a.name === '支付宝');
      if (hit) return hit;
    }
    if (/微信.*零钱|零钱.*微信/.test(p)) {
      const hit = pool.find((a) => /微信零钱/.test(a.name)) ?? pool.find((a) => a.name === '微信');
      if (hit) return hit;
    }
    const exact = [...pool]
      .sort(
        (a, b) =>
          (preferAsset ? (a.kind === 'asset' ? 0 : 1) - (b.kind === 'asset' ? 0 : 1) : 0) ||
          b.name.length - a.name.length
      )
      .find((a) => p.includes(a.name) || (p.length >= 2 && a.name.includes(p)));
    if (exact) return exact;
    if (/零钱/.test(p)) {
      return pool.find((a) => /微信零钱/.test(a.name)) ?? pool.find((a) => a.name === '微信');
    }
    if (/活期\s*\+|微众/.test(p)) return pool.find((a) => /微众/.test(a.name));
    if (/朝朝宝/.test(p)) return pool.find((a) => /朝朝宝|招商/.test(a.name));
    return undefined;
  };

  let toAcc = findAccountByPhrase(targetRaw, undefined, false);
  if (!toAcc) {
    const allTargets = [...q.matchAll(/(?:互转到?|转入|转到|转至)\s*([\u4e00-\u9fa5A-Za-z0-9+]{2,12})/g)];
    for (let i = allTargets.length - 1; i >= 0; i--) {
      const cand = allTargets[i][1].replace(/(?:的?功能|里|里面|中).*$/, '').trim();
      toAcc = findAccountByPhrase(cand, undefined, false);
      if (toAcc) break;
    }
  }
  if (!toAcc) return null;

  const withoutTarget = q.split(toAcc.name).join(' ');
  let fromAcc = findAccountByPhrase(withoutTarget, toAcc.id, true);
  if (!fromAcc && /余额宝/.test(toAcc.name) && /余额/.test(withoutTarget)) {
    fromAcc =
      accounts.find((a) => a.id !== toAcc!.id && /支付宝余额/.test(a.name)) ??
      accounts.find((a) => a.id !== toAcc!.id && a.name === '支付宝');
  }
  if (!fromAcc && /零钱通/.test(toAcc.name) && /零钱/.test(withoutTarget)) {
    fromAcc =
      accounts.find((a) => a.id !== toAcc!.id && /微信零钱/.test(a.name)) ??
      accounts.find((a) => a.id !== toAcc!.id && a.name === '微信');
  }
  if (!fromAcc || fromAcc.id === toAcc.id) return null;

  const alreadyExists = (state.autoSweepRules ?? []).some(
    (r) =>
      r.enabled &&
      r.fromAccountId === fromAcc!.id &&
      r.toAccountId === toAcc!.id &&
      r.triggerDirection === 'income'
  );

  return {
    kind: 'auto_sweep_action',
    fromAccountId: fromAcc.id,
    fromAccountName: fromAcc.name,
    toAccountId: toAcc.id,
    toAccountName: toAcc.name,
    sweepSummary: `收入入账到「${fromAcc.name}」后，自动补记同金额「${fromAcc.name} → ${toAcc.name}」互转`,
    aliasPattern: fromAcc.name,
    aliasSummary: `账单识别到「${fromAcc.name}」时直接归入「${toAcc.name}」`,
    alreadyExists,
  };
}

/**
 * 识别自然语言新建规则（分类规则 / 账户规则 / 解析规则）：
 * - 「以后买山姆都归到生活用品」「把瑞幸算作咖啡」
 * - 「解析规则：看到支付宝余额自动归到余额宝」
 * - 「解析规则：看到抖音极速版提现识别为收入」
 * - 「解析规则：把是糕拼多多改成拼多多」
 */
function parseNaturalRuleAction(
  query: string,
  state: LedgerSnapshot
): RuleActionCardData | null {
  const q = query.trim();
  const hasExplicitRulePrefix =
    /^(?:解析规则|分类规则|账户规则|新建规则|添加规则|设置规则)\s*[:：]/.test(q);
  // 指向单笔已有账单的修改句（如「把刚才那笔瑞幸改成咖啡 22元」），绝不拦截，留给 txn_modify_action
  if (!hasExplicitRulePrefix && /刚才|刚刚|上一笔|最后那笔|那笔|这笔|记错/.test(q)) {
    return null;
  }
  const hasRuleCue =
    hasExplicitRulePrefix ||
    /(?:以后|之后|每次|凡是|只要|遇到|看到|识别到|买|消费|收到|包含|出现).{1,18}(?:都|自动|统一|直接|全部|一律)?(?:归到|归类到?|归入|算作|算到|分到|放到|识别为|判定为|关联到|映射到|改成|改为|归一化为)/.test(
      q
    ) ||
    /^(?:把|将).{1,16}(?:都|自动|统一|直接|全部|一律)?(?:归到|归类到?|归入|算作|算到|分到|识别为|判定为|关联到|映射到|改成|改为)/.test(
      q
    );
  if (!hasRuleCue) return null;

  const body = q
    .replace(/^(?:解析规则|分类规则|账户规则|新建规则|添加规则|设置规则)\s*[:：]\s*/, '')
    .trim();

  const cleanCapturedKw = (raw: string) =>
    raw
      .replace(/^(?:账单里?|以后|之后|每次|凡是|只要|买|消费|收到)+/, '')
      .replace(/(?:的|都|自动|统一|直接|全部|一律|商户名?)+$/, '')
      .trim();

  // 1) 方向解析规则
  const dirM = body.match(
    /(?:遇到|看到|识别到|包含|出现|把|将|以后|之后|每次|凡是|只要)\s*[「"']?([^「」"'\s，,。]{2,16}?)[」"']?\s*(?:的)?(?:都|自动|统一|直接|全部|一律)*(?:识别为|判定为|算作?|归为|当成)\s*(收入|支出|互转|转账)/
  );
  if (dirM) {
    const pat = cleanCapturedKw(dirM[1]);
    const dirWord = dirM[2];
    const dirVal: Direction =
      dirWord === '收入' ? 'income' : dirWord === '支出' ? 'expense' : 'transfer';
    const dirLabel = dirVal === 'income' ? '收入' : dirVal === 'expense' ? '支出' : '互转';
    if (
      pat.length >= 2 &&
      !isUnsafeParseRule({ kind: 'direction_hint', pattern: pat, replacement: dirVal })
    ) {
      const summary = `账单含「${pat}」时自动判定为${dirLabel}`;
      return {
        kind: 'rule_action',
        ruleScope: 'parse',
        title: '新建解析方向规则',
        summary,
        parseRule: {
          kind: 'direction_hint',
          pattern: pat,
          replacement: dirVal,
          summary,
        },
      };
    }
  }

  // 2) 账户映射解析规则 / 分类关键词规则
  const accM = body.match(
    /(?:遇到|看到|识别到|放到|买|消费|包含|出现|把|将|以后|之后|每次|凡是|只要)\s*[「"']?([^「」"'\s，,。]{2,16}?)[」"']?\s*(?:的)?(?:都|自动|统一|直接|全部|一律)*(?:归到|归类到?|归入|关联到?|映射到?|算作|算到|分到|记到|记入)\s*[「"']?([^「」"'\s，,。]{2,16})[」"']?/
  );
  if (accM) {
    const rawKw = cleanCapturedKw(accM[1]);
    const rawTarget = accM[2].replace(/(?:账户|分类|里面?|中)$/, '').trim();
    const targetAcc = state.accounts.find(
      (a) =>
        a.name === rawTarget ||
        (rawTarget.length >= 2 && (a.name.includes(rawTarget) || rawTarget.includes(a.name)))
    );
    if (
      targetAcc &&
      rawKw.length >= 2 &&
      rawKw !== targetAcc.name &&
      !isUnsafeParseRule({ kind: 'account_alias', pattern: rawKw, replacement: targetAcc.name })
    ) {
      const summary = `识别到「${rawKw}」时自动关联账户「${targetAcc.name}」`;
      return {
        kind: 'rule_action',
        ruleScope: 'parse',
        title: '新建账户映射规则',
        summary,
        parseRule: {
          kind: 'account_alias',
          pattern: rawKw,
          replacement: targetAcc.name,
          summary,
        },
      };
    }

    const enabledCats = state.categories.filter((c) => c.enabled);
    const leafCats = enabledCats.filter((c) => !!c.parentId);
    const targetCat =
      leafCats.find((c) => c.name === rawTarget) ??
      enabledCats.find((c) => c.name === rawTarget) ??
      (rawTarget.length >= 2
        ? leafCats.find((c) => c.name.includes(rawTarget) || rawTarget.includes(c.name)) ??
          enabledCats.find((c) => c.name.includes(rawTarget) || rawTarget.includes(c.name))
        : undefined);
    if (targetCat && rawKw.length >= 2) {
      return {
        kind: 'rule_action',
        ruleScope: 'category',
        title: '新建分类规则',
        summary: `账单含「${rawKw}」时自动归类到「${targetCat.name}」`,
        keywordRule: {
          kind: 'category',
          keyword: rawKw,
          targetId: targetCat.id,
          targetName: targetCat.name,
        },
      };
    }
  }

  // 3) 商户归一化解析规则
  const normM = body.match(
    /(?:把|将|遇到|看到)\s*[「"']?([^「」"'\s，,。]{2,18}?)[」"']?\s*(?:商户名?)?(?:都|自动|统一|直接|全部|一律)*(?:改成|改为|统一成|统一为|归一化为|替换为)\s*[「"']?([^「」"'\s，,。]{2,16})[」"']?/
  );
  if (normM) {
    const pat = cleanCapturedKw(normM[1]);
    const rep = normM[2].trim();
    if (
      pat.length >= 2 &&
      rep.length >= 2 &&
      pat !== rep &&
      !isUnsafeParseRule({ kind: 'merchant_normalize', trigger: pat, pattern: pat, replacement: rep })
    ) {
      const summary = `商户含「${pat}」时自动整理为「${rep}」`;
      return {
        kind: 'rule_action',
        ruleScope: 'parse',
        title: '新建商户清洗规则',
        summary,
        parseRule: {
          kind: 'merchant_normalize',
          trigger: pat,
          pattern: pat,
          replacement: rep,
          summary,
        },
      };
    }
  }

  return null;
}

/** 识别纯闲聊、打招呼或身份/能力询问（绝不走账本工具路由，也不硬塞资产明细） */
function isChitchatOrIdentityQuery(query: string, accounts: Account[] = []): boolean {
  const q = query.trim();
  if (!q) return true;
  if (hasLedgerIntentSignal(q, accounts)) return false;
  if (
    /^(?:你是谁|你是哪位|你叫什么(?:名字)?|你是啥|介绍一下你(?:自己)?|自我介绍|你好|您好|哈喽|嗨|hello|hi|hey|在吗|在不在|早上好|中午好|晚上好|早安|晚安|谢谢|感谢|多谢|辛苦了|再见|拜拜|你能做什么|你会什么|你可以做什么|你可以干嘛|你能干嘛|怎么用|使用帮助|帮助)[？?！!。，,\s~～]*$/i.test(
      q
    )
  ) {
    return true;
  }
  if (/^(?:你(?:是|叫|能|会|可以)|请问你(?:是|叫|能|会))/.test(q) && q.length <= 24) {
    return true;
  }
  return false;
}

/** 原文是否包含与记账、账本查询、资产预算或规则配置相关的真实语义信号 */
function hasLedgerIntentSignal(query: string, accounts: Account[] = []): boolean {
  const q = query.trim();
  if (!q) return false;
  if (
    /账单|账本|记账|记一笔|花(?:了|掉|费|钱)?|消费|支出|收入|挣|赚|工资|预算|净资产|总资产|资产|负债|欠款|余额|账户|银行卡|储蓄卡|信用卡|花呗|白条|零钱|微众|支付宝|微信|规则|分类|归类|互转|转账|转入|转出|自动转|报销|周期|固定|体检|重复|待分类|未分类|统计|复盘|排行|对比|环比|订阅|扣费|扣款|理财|存钱|省钱|明细|流水|多少钱|几笔|改一下|删掉|删除|最近|昨天|今天|前天|上周|本周|这周|上月|本月|这个月|今年|去年|\d/.test(
      q
    )
  ) {
    return true;
  }
  return accounts.some((a) => a.name.length >= 2 && q.includes(a.name));
}

/**
 * 执行双层路由结果：由离线模型识别出的工具名 + 标准问法，再次交由 100% 本地精确引擎生成真实卡片。
 */
export function executeRoutedToolCall(
  routed: { tool?: string; normalizedQuery?: string },
  originalQuery: string,
  state: LedgerSnapshot,
  now = Date.now()
): AssistantPlan | null {
  const tool = (routed.tool ?? 'none') as LlmRouteTool;
  if (tool === 'none') return null;

  const raw = originalQuery.trim();
  // 防止小模型把纯闲聊/身份问题胡乱路由到账本工具
  if (isChitchatOrIdentityQuery(raw, state.accounts) || !hasLedgerIntentSignal(raw, state.accounts)) {
    return null;
  }

  const q = (routed.normalizedQuery ?? '').trim() || raw;
  const baseSystem = [
    '你是「咘咔 AI」，运行在用户 iPhone 本地离线环境中的私人记账助手。',
    '1. 只引用提供的真实数据，绝不编造任何未给出的金额、商户或记录。',
    '2. 若当前回复没有附带确认卡片，严禁谎称已经完成修改。',
    '3. 控制在 2～4 句内。',
  ].join('\n');

  if (tool === 'month_compare') {
    if (!/对比|环比|比上|多花|少花|变化|订阅|隐形|扣费|扣款|自动扣|连续|涨|降|差异|背刺/.test(raw)) {
      return null;
    }
    const cmp = buildMonthCompareCard(state, now);
    return {
      intent: 'month_compare',
      card: cmp.card,
      fallbackReply: cmp.fallbackReply,
      llmSystemPrompt: baseSystem,
      llmUserPrompt: `用户询问跨月消费对比与扣费发现。真实数据：\n${cmp.facts}\n请给出简短点评。`,
    };
  }
  if (tool === 'audit') {
    if (!/体检|待分类|未分类|重复|乱|检查|整理|清理|异常|排查/.test(raw)) {
      return null;
    }
    return planAssistantTurn('帮我体检一下账本和规则，排查待分类或重复账单', state, now);
  }
  if (tool === 'net_worth') {
    const mentionsAccount = state.accounts.some((a) => a.name.length >= 2 && raw.includes(a.name));
    if (
      !mentionsAccount &&
      !/净资产|总资产|总负债|负债|资产|余额|卡里|手里|账户|还有多少钱|剩多少钱|欠款|欠多少/.test(
        raw
      )
    ) {
      return null;
    }
    return planAssistantTurn('看看我现在的净资产和账户余额', state, now);
  }
  if (tool === 'budget') {
    if (!/预算|额度|超支|还能花|够不够花/.test(raw)) {
      return null;
    }
    return planAssistantTurn('看看本月预算剩余情况', state, now);
  }

  // 其余带参数工具：用模型改写后的清晰指令重新过一遍确定性规划器（禁止无限递归）
  const replanned = planAssistantTurn(q, state, now, true);
  if (replanned.intent !== 'general_chat') {
    return replanned;
  }
  return null;
}

/**
 * 识别复合指令：「<记一笔内容>，之后/然后/记完 <账户> 还有多少钱/余额多少」
 * 返回拆分后的记账子句与追问余额子句。
 */
function splitCompoundBookkeepingAndBalance(
  query: string
): { entryClause: string; balanceClause: string } | null {
  const q = query.trim();
  const m = q.match(
    /^(.{4,}?)(?:[，,。；;\s]+(?:之后|然后|记完|记好|入账后|扣完|算完|加上后|减去后|再看下?|再算下?)|(?:之后|然后|记完|记好|入账后))\s*(.*(?:多少钱|余额|还有多少|还剩多少|剩多少|多少了).*)$/
  );
  if (!m) return null;
  const entryClause = m[1].trim().replace(/[，,。；;\s]+$/, '');
  const balanceClause = m[2].trim();
  if (entryClause.length < 4) return null;
  // 前半句必须包含一个疑似金额的数字（剔除日期时间数字）
  const stripped = entryClause
    .replace(/\d{4}\s*[-/年]\s*\d{1,2}(?:\s*[-/月]\s*\d{1,2}日?)?/g, ' ')
    .replace(/\d{1,2}\s*[:：]\s*\d{2}/g, ' ')
    .replace(/\d+\s*(?:年|月|日|号|天|周|笔|次)/g, ' ');
  if (!/\d+(?:\.\d{1,2})?/.test(stripped)) return null;
  return { entryClause, balanceClause };
}

function looksLikeCompareBookkeeping(
  query: string,
  categories?: Category[],
  accounts?: Account[]
): boolean {
  const q = query.trim();
  if (/^(?:对比记账|对比规则|帮我记|记一笔|记账|测试规则)[:：\s]/.test(q)) return true;
  if (
    /多少|几笔|花了多少|收入多少|统计|复盘|排行|预算|净资产|余额|体检|检查|\?|？|有没有|哪几笔|明细|查一下|帮我查/.test(
      q.replace(/余额宝/g, '')
    )
  ) {
    return false;
  }
  // 去掉日期/时间/天数/笔数后，检查是否仍有独立金额数字
  const nonDate = q
    .replace(/\d{4}\s*[-/年]\s*\d{1,2}(?:\s*[-/月]\s*\d{1,2}日?)?/g, ' ')
    .replace(/\d{1,2}\s*[:：]\s*\d{2}/g, ' ')
    .replace(/\d+\s*(?:年|月|日|号|天|周|笔|次)/g, ' ');
  const hasMoney = /\d+(?:\.\d{1,2})?\s*(?:元|块|毛|角)?/.test(nonDate);
  if (!hasMoney || q.length < 4) return false;

  // 1) 经典口语消费/收入/账单提示词
  const hasEntryCue =
    /花了|买了|吃了|喝了|付了|打车|外卖|转账|收到|发工资|收入|卖了|付款方式|支付方式|交易时间|实付|订单金额|转入|转出|支出|消费|入账|到账|赚了|兼职|副业|充值|交了|房租|话费/.test(
      q
    );
  if (hasEntryCue) return true;

  // 2) 自然免前缀记账：「账户名 + 分类/事项 + 金额」（如「招商银行副业兼职 2」「微信午饭 25」）
  const hitAcc = accounts ? Boolean(resolveQueriedAccount(q, accounts)) : false;
  const hitCat = categories ? Boolean(resolveQueriedCategory(q, categories)) : false;
  if (hitAcc || hitCat) return true;

  return false;
}

const COMPARE_AI_SCHEMA = {
  type: 'object',
  properties: {
    direction: { type: 'string', enum: ['expense', 'income', 'transfer'] },
    amount: { type: 'number' },
    merchant: { type: 'string' },
    categoryName: { type: 'string' },
    accountName: { type: 'string' },
    reason: { type: 'string' },
  },
  required: ['direction', 'amount', 'merchant', 'categoryName', 'accountName', 'reason'],
  additionalProperties: false,
};

/**
 * 将 AI 结构化记账结果映射到真实分类/账户 ID，并与本地规则引擎结果做逐项差异对比。
 */
export function resolveAiCompareEntry(
  rawAi: {
    direction?: string;
    amount?: number;
    merchant?: string;
    categoryName?: string;
    accountName?: string;
    reason?: string;
  },
  ruleEntry: CompareTrackEntry,
  categories: Category[],
  accounts: Account[]
): { aiEntry: CompareTrackEntry; diffs: string[]; agreed: boolean } {
  const catById = new Map(categories.map((c) => [c.id, c]));
  const dir: Direction =
    rawAi.direction === 'income' || rawAi.direction === 'transfer' || rawAi.direction === 'expense'
      ? rawAi.direction
      : ruleEntry.direction;
  const amount =
    typeof rawAi.amount === 'number' && Number.isFinite(rawAi.amount) && rawAi.amount > 0
      ? Math.round(rawAi.amount * 100) / 100
      : ruleEntry.amount;
  const rawMerchant = (rawAi.merchant ?? '').trim();
  const isPureAccountName =
    rawMerchant.length > 0 && accounts.some((a) => a.name === rawMerchant);
  const merchant =
    !rawMerchant || (isPureAccountName && ruleEntry.merchant && ruleEntry.merchant !== rawMerchant)
      ? ruleEntry.merchant
      : rawMerchant;

  // 匹配真实分类（按名称长度降序匹配，且跨方向时绝不借用异方向 ruleEntry.categoryId）
  const wantedKind = dir === 'income' ? 'income' : 'expense';
  const rawCat = (rawAi.categoryName ?? '').trim();
  const rawCatParts = rawCat
    .split(/[·/／\-—>\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const catPool = categories
    .filter((c) => c.kind === wantedKind && c.enabled)
    .sort((a, b) => b.name.length - a.name.length);
  const sameKindRuleCat =
    ruleEntry.categoryId && catById.get(ruleEntry.categoryId)?.kind === wantedKind
      ? catById.get(ruleEntry.categoryId)
      : undefined;
  const matchedCat =
    dir === 'transfer'
      ? categories.find((c) => c.name === '转账')
      : catPool.find((c) => !!c.parentId && (c.name === rawCat || rawCatParts.includes(c.name))) ??
        catPool.find((c) => !!c.parentId && rawCat.includes(c.name)) ??
        catPool.find((c) => !c.parentId && (c.name === rawCat || rawCatParts.includes(c.name))) ??
        catPool.find((c) => !!c.parentId && rawCat.length >= 2 && c.name.includes(rawCat)) ??
        catPool.find((c) => rawCat.includes(c.name)) ??
        sameKindRuleCat;

  const rawAcc = (rawAi.accountName ?? '').trim();
  const matchedAcc =
    accounts.find((a) => a.name === rawAcc) ??
    accounts.find((a) => rawAcc && (a.name.includes(rawAcc) || rawAcc.includes(a.name))) ??
    (ruleEntry.accountId ? accounts.find((a) => a.id === ruleEntry.accountId) : undefined);

  const aiEntry: CompareTrackEntry = {
    amount,
    direction: dir,
    merchant,
    categoryId: matchedCat?.id,
    categoryName: dir === 'transfer' ? '互转' : catPathOf(matchedCat?.id, catById),
    accountId: matchedAcc?.id,
    accountName: matchedAcc?.name ?? (rawAcc || '未指定账户'),
    date: ruleEntry.date,
    transfer: dir === 'transfer' ? ruleEntry.transfer : undefined,
    reason: (rawAi.reason ?? '').trim() || '端侧模型语义综合判断',
  };

  const diffs: string[] = [];
  if (Math.abs(aiEntry.amount - ruleEntry.amount) >= 0.01) {
    diffs.push(`金额：规则 ${fmtMoney(ruleEntry.amount)} vs AI ${fmtMoney(aiEntry.amount)}`);
  }
  if (aiEntry.direction !== ruleEntry.direction) {
    const dLabel = (d: Direction) => (d === 'income' ? '收入' : d === 'transfer' ? '互转' : '支出');
    diffs.push(`方向：规则「${dLabel(ruleEntry.direction)}」vs AI「${dLabel(aiEntry.direction)}」`);
  }
  if (aiEntry.categoryId !== ruleEntry.categoryId && aiEntry.categoryName !== ruleEntry.categoryName) {
    diffs.push(`分类：规则「${ruleEntry.categoryName}」vs AI「${aiEntry.categoryName}」`);
  }
  if (aiEntry.accountId !== ruleEntry.accountId && aiEntry.accountName !== ruleEntry.accountName) {
    diffs.push(`账户：规则「${ruleEntry.accountName}」vs AI「${aiEntry.accountName}」`);
  }

  return { aiEntry, diffs, agreed: diffs.length === 0 };
}

/**
 * 统一入口：根据用户自然语言输入，先执行本地 100% 精确计算与规则引擎，
 * 返回可视化卡片 + 无模型兜底回复 + 交给离线大模型的精炼事实 Prompt。
 */
export function planAssistantTurn(
  rawQuery: string,
  state: LedgerSnapshot,
  now = Date.now(),
  skipRouter = false,
  recentHistory?: Array<{ role: 'user' | 'assistant'; text: string }>
): AssistantPlan {
  const query = (rawQuery || '').trim();
  const catById = new Map(state.categories.map((c) => [c.id, c]));
  const accById = new Map(state.accounts.map((a) => [a.id, a]));
  const accNamesSummary =
    state.accounts.map((a) => a.name).slice(0, 12).join('、') || '暂未添加账户';
  const baseSystem = [
    '你是「咘咔 AI」，运行在用户 iPhone 本地离线环境中的私人记账助手。',
    '你所在 App 的真实功能：手动/语音/截屏自动记账、分类规则、账户规则、解析规则（方向/商户清洗/账户映射）、账户入账自动联动互转规则、周期账单、预算与分大类预算、待报销核销、查账与消费复盘。',
    `用户已有账户：${accNamesSummary}。`,
    '请严格遵守以下原则：',
    '1. 先准确理解用户的真实意图（例如配置自动化规则、功能咨询、记账或查账），绝不答非所问，绝不因为句子里出现「余额」二字就瞎报账户余额。',
    '2. 只引用提供的真实数据，绝不编造任何未给出的金额、商户或记录。',
    '3. 若当前回复没有附带确认卡片，严禁谎称「已经帮你开启/修改/删除/记好了」，必须如实说明或引导用户用标准句式生成确认卡。',
    '4. 回复真诚简洁、自然像真人，控制在 2～4 句内。',
  ].join('\n');

  // 00-A) 账户入账自动联动互转（如「支付宝开通了余额自动转入余额宝，以后放到余额的自动再互转到余额宝」）
  const sweepAction = parseAutoSweepAction(query, state);
  if (sweepAction) {
    return {
      intent: 'auto_sweep_action',
      card: sweepAction,
      skipLlmText: true,
      fallbackReply: sweepAction.alreadyExists
        ? `你已启用「${sweepAction.fromAccountName} → ${sweepAction.toAccountName}」自动联动互转规则。每次收入记入「${sweepAction.fromAccountName}」时，系统都会自动补记一笔同金额互转到「${sweepAction.toAccountName}」。`
        : `可以做到！已为你准备好两种方案：\n1）自动联动互转：以后每笔收入记进「${sweepAction.fromAccountName}」时，自动补记一笔同金额的「${sweepAction.fromAccountName} → ${sweepAction.toAccountName}」互转；\n2）直接归入「${sweepAction.toAccountName}」：新增账户映射规则，精简流水。\n点击上方卡片中的任一按钮即可立即生效。`,
      llmSystemPrompt: baseSystem,
      llmUserPrompt: '',
    };
  }

  // 00-B) 自然语言新建分类 / 账户 / 解析规则
  const ruleAction = parseNaturalRuleAction(query, state);
  if (ruleAction) {
    return {
      intent: 'rule_action',
      card: ruleAction,
      skipLlmText: true,
      fallbackReply: `已为你生成规则：${ruleAction.summary}。点击上方「确认启用」即可立即生效，后续可在「规则」页随时开关或删除。`,
      llmSystemPrompt: baseSystem,
      llmUserPrompt: '',
    };
  }

  // 防误伤守卫：包含规则/自动化/功能咨询/条件诉求的长句，绝不让简单关键词（余额/预算/待报销）粗暴截胡
  const isRuleOrMetaRequest =
    /^(?:解析规则|分类规则|账户规则|新建规则|添加规则|设置规则|联动规则)\s*[:：]/.test(query) ||
    /(?:能不能|可不可以|可以吗|支持吗|怎么设置|如何设置|开通了.*功能|以后.*自动|之后.*自动|每次.*自动|自动(?:再)?(?:互转|转入|转到|归到|归类|识别为|映射)|建一条规则|加一条规则|互转到)/.test(
      query
    );

  // 00) 启停/删除已有周期账单
  const recManage = parseRecurringManageAction(query, state);
  if (recManage) {
    const opLabel =
      recManage.op === 'delete'
        ? '删除'
        : recManage.op === 'pause'
          ? '暂停'
          : '恢复启用';
    return {
      intent: 'recurring_manage_action',
      card: recManage,
      skipLlmText: true,
      fallbackReply: `准备${opLabel}周期账单「${recManage.name}」（${recManage.scheduleLabel} ${recManage.amountText}），点击上方确认即可立即生效。`,
      llmSystemPrompt: baseSystem,
      llmUserPrompt: '',
    };
  }

  // 0A) 周期 / 固定账单创建或查看（最高优先级，避免「每个月一号支出 10 元话费」误落入查账统计）
  const recurringDraft = parseRecurringBillDraft(query, state, now);
  const asksRecurring =
    recurringDraft !== null ||
    /周期记账|周期账单|固定账单|定期记账|定时记账|每月自动|每周自动|自动扣款/.test(query);

  if (asksRecurring) {
    const existingBills = (state.recurringBills ?? []).map((b) => ({
      id: b.id,
      name: b.name,
      amountText: fmtMoney(b.amount),
      direction: b.direction,
      scheduleLabel: describeRecurringSchedule(b),
      nextDateText: formatRecurringNextDate(b.nextRunAt),
      enabled: b.enabled,
    }));

    if (recurringDraft) {
      const card: RecurringActionCardData = {
        kind: 'recurring_action',
        mode: 'create',
        draft: recurringDraft,
        existingBills,
      };
      return {
        intent: 'recurring_action',
        card,
        skipLlmText: true,
        fallbackReply: `已为你整理好周期账单「${recurringDraft.name}」：${recurringDraft.scheduleLabel}${recurringDraft.direction === 'income' ? '收入' : '支出'} ${fmtMoney(recurringDraft.amount)}（分类：${recurringDraft.categoryName}），点击上方「确认启用周期账单」即可立即生效。`,
        llmSystemPrompt: baseSystem,
        llmUserPrompt: '',
      };
    }

    const card: RecurringActionCardData = {
      kind: 'recurring_action',
      mode: 'list',
      existingBills,
    };
    const activeCount = existingBills.filter((b) => b.enabled).length;
    return {
      intent: 'recurring_action',
      card,
      skipLlmText: true,
      fallbackReply:
        activeCount > 0
          ? `你当前已启用 ${activeCount} 条周期账单。直接发我一句如「每个月1号支出 10 元话费」即可快速新建，也可以点下方按钮管理全部周期账单。`
          : '可以！直接发我一句具体内容就能一键创建，例如：「每个月1号支出 10 元话费」或「每月15号发工资 8000」，也可以点下方按钮打开周期账单管理页。',
      llmSystemPrompt: baseSystem,
      llmUserPrompt: '',
    };
  }

  // 0B) 设置月预算 / 分大类预算动作卡片
  const budgetAction = parseBudgetSetAction(query, state, now);
  if (budgetAction) {
    const targetDesc = budgetAction.rootCategoryName
      ? `${budgetAction.monthLabel}「${budgetAction.rootCategoryName}」分类预算`
      : `${budgetAction.monthLabel}总预算`;
    return {
      intent: 'budget_action',
      card: budgetAction,
      skipLlmText: true,
      fallbackReply: `准备将 ${targetDesc} 设为 ${fmtMoney(budgetAction.amount)}，点击上方「确认应用」即可立即生效。`,
      llmSystemPrompt: baseSystem,
      llmUserPrompt: '',
    };
  }

  // 0B-2) 一键核销待报销动作卡片
  const reimburseAction = parseReimburseSettleAction(query, state);
  if (reimburseAction) {
    return {
      intent: 'reimburse_action',
      card: reimburseAction,
      skipLlmText: true,
      fallbackReply: `找到 ${reimburseAction.items.length} 笔待报销账单（合计 ${reimburseAction.totalText}），点击上方按钮即可确认核销并退回原账户余额。`,
      llmSystemPrompt: baseSystem,
      llmUserPrompt: '',
    };
  }

  // 0B-3) 修改 / 删除最近一笔账单动作卡片
  const txnModify = parseTxnModifyAction(query, state);
  if (txnModify) {
    return {
      intent: 'txn_modify_action',
      card: txnModify,
      skipLlmText: true,
      fallbackReply:
        txnModify.op === 'delete'
          ? `已定位到「${txnModify.merchant}」${txnModify.amountText}（${txnModify.dateText}），点击上方确认即可移入回收站。`
          : `已定位到「${txnModify.merchant}」${txnModify.amountText}，将修改为：${txnModify.afterSummary}。点击上方确认立即生效。`,
      llmSystemPrompt: baseSystem,
      llmUserPrompt: '',
    };
  }

  // 0B-4) 跨月环比对比 & 隐形固定扣费发现
  if (
    /比上个?月|上个?月比|跨月|环比|多花在哪|少花在哪|消费变化|隐形.*(?:扣费|订阅|消费)|连续扣费|哪些订阅/.test(
      query
    )
  ) {
    const cmp = buildMonthCompareCard(state, now);
    return {
      intent: 'month_compare',
      card: cmp.card,
      fallbackReply: cmp.fallbackReply,
      llmSystemPrompt: baseSystem,
      llmUserPrompt: `用户询问跨月消费对比与隐形扣费。真实数据：\n${cmp.facts}\n请给出简短实用的洞察。`,
    };
  }

  // 0C) 待报销查询
  if (!isRuleOrMetaRequest && /待报销|未报销|报销明细|有哪些报销|多少报销/.test(query)) {
    const pendingList = state.txns
      .filter((t) => t.direction === 'expense' && t.reimburseStatus === 'pending')
      .sort((a, b) => b.date - a.date);
    const total = pendingList.reduce((s, t) => s + t.amount, 0);
    const card: StatsCardData = {
      kind: 'stats',
      title: '待报销账单汇总',
      periodLabel: '全部待核销',
      headlineLabel: '待报销总额',
      headlineValue: fmtMoney(total),
      headlineTone: total > 0 ? 'expense' : 'neutral',
      countText: `共 ${pendingList.length} 笔`,
      topItems: pendingList.slice(0, 6).map((t) => ({
        id: t.id,
        merchant: t.merchant,
        amountText: `-${fmtMoney(t.amount)}`,
        meta: `${fmtShortDate(t.date)} · ${catPathOf(t.categoryId, catById)}${
          t.accountId && accById.get(t.accountId) ? ` · ${accById.get(t.accountId)!.name}` : ''
        }`,
        positive: false,
      })),
    };
    return {
      intent: 'ledger_query',
      card,
      skipLlmText: pendingList.length === 0,
      fallbackReply:
        pendingList.length === 0
          ? '目前没有待报销账单。记一笔或编辑账单时可标记「待报销」，到账后支持一键核销。'
          : `当前共有 ${pendingList.length} 笔待报销账单，合计 ${fmtMoney(total)}，可在首页点「待报销」一键核销退回账户。`,
      llmSystemPrompt: baseSystem,
      llmUserPrompt: `用户查询待报销账单。真实数据：共 ${pendingList.length} 笔，合计 ${fmtMoney(total)}。请用 1～2 句简洁回应并提醒可在首页「待报销」一键核销。`,
    };
  }

  // 1) 对比规则记账（支持免前缀自然记账 +「记账后某账户有多少钱」复合指令）
  const explicitComparePrefix = /^(?:对比记账|对比规则|帮我记|记一笔|记账|测试规则)\s*[:：\s]/.test(query);
  const compoundEntry = splitCompoundBookkeepingAndBalance(query);
  const compareSourceText = compoundEntry ? compoundEntry.entryClause : query;
  if (
    compoundEntry !== null ||
    looksLikeCompareBookkeeping(query, state.categories, state.accounts)
  ) {
    const cleanedInput = compareSourceText
      .replace(/^(?:对比记账|对比规则|帮我记|记一笔|记账|测试规则)\s*[:：]?\s*/, '')
      .trim();
    const analysis = analyzeAutoText(
      cleanedInput,
      state.rules,
      state.categories,
      state.accounts,
      now,
      state.parseRules ?? []
    );

    if (!analysis.ok && explicitComparePrefix) {
      return {
        intent: 'general_chat',
        fallbackReply:
          '这句里还没有识别到有效金额，请补充具体金额后再试，例如：\n「对比记账：中午吃牛肉面 26 块，微信零钱」或直接粘贴一段支付账单文本。',
        llmSystemPrompt: baseSystem,
        llmUserPrompt: `用户想测试对比记账，但输入「${query}」中缺少明确金额。请用 1～2 句友好提醒用户补充金额并给出一个简短示例。`,
      };
    }

    if (analysis.ok) {
      const ruleEntry: CompareTrackEntry = {
        amount: analysis.amount,
        direction: analysis.direction,
        merchant: analysis.merchant,
        categoryId: analysis.categoryId,
        categoryName:
          analysis.direction === 'transfer'
            ? '互转'
            : analysis.categoryPath ?? catPathOf(analysis.categoryId, catById),
        accountId: analysis.accountId,
        accountName: analysis.transfer
          ? `${analysis.transfer.fromName} → ${analysis.transfer.toName}`
          : analysis.accountName ?? '未指定账户',
        date: analysis.date,
        transfer: analysis.transfer,
        reason: analysis.matchedRuleId ? '命中本地关键词规则' : '本地解析引擎自动识别',
      };

      // 若是复合句「记账 + 追问记完后该账户余额」，本地 100% 精确测算入账前/后余额
      let balancePreview: CompareEntryCardData['balancePreview'];
      if (compoundEntry) {
        const previewAcc =
          resolveQueriedAccount(compoundEntry.balanceClause, state.accounts) ??
          (ruleEntry.accountId ? accById.get(ruleEntry.accountId) : undefined);
        if (previewAcc) {
          let afterBal = previewAcc.balance;
          if (ruleEntry.direction === 'transfer' && ruleEntry.transfer) {
            if (ruleEntry.transfer.fromId === previewAcc.id) {
              afterBal =
                previewAcc.kind === 'liability'
                  ? previewAcc.balance + ruleEntry.amount
                  : previewAcc.balance - ruleEntry.amount;
            } else if (ruleEntry.transfer.toId === previewAcc.id) {
              afterBal =
                previewAcc.kind === 'liability'
                  ? Math.max(0, previewAcc.balance - ruleEntry.amount)
                  : previewAcc.balance + ruleEntry.amount;
            }
          } else if (
            !ruleEntry.accountId ||
            ruleEntry.accountId === previewAcc.id
          ) {
            if (previewAcc.kind === 'liability') {
              afterBal =
                ruleEntry.direction === 'expense'
                  ? previewAcc.balance + ruleEntry.amount
                  : Math.max(0, previewAcc.balance - ruleEntry.amount);
            } else {
              afterBal =
                ruleEntry.direction === 'income'
                  ? previewAcc.balance + ruleEntry.amount
                  : previewAcc.balance - ruleEntry.amount;
            }
          }
          balancePreview = {
            accountId: previewAcc.id,
            accountName: previewAcc.name,
            accountKind: previewAcc.kind,
            currentBalance: previewAcc.balance,
            afterBalance: Math.round(afterBal * 100) / 100,
          };
        }
      }

      const expCatList = state.categories
        .filter((c) => c.kind === 'expense' && !!c.parentId && c.enabled)
        .map((c) => c.name)
        .slice(0, 60)
        .join('、');
      const incCatList = state.categories
        .filter((c) => c.kind === 'income' && !!c.parentId && c.enabled)
        .map((c) => c.name)
        .slice(0, 24)
        .join('、');
      const accList = state.accounts.map((a) => a.name).join('、') || '暂无账户';

      const card: CompareEntryCardData = {
        kind: 'compare_entry',
        rawInput: cleanedInput,
        ruleEntry,
        ruleParseRuleIds: analysis.matchedParseRuleIds,
        diffs: [],
        agreed: true,
        balancePreview,
      };

      const previewReply = balancePreview
        ? `${balancePreview.accountName}当前${balancePreview.accountKind === 'liability' ? '待还' : '余额'} ${fmtMoney(balancePreview.currentBalance)}；记入这笔${ruleEntry.direction === 'income' ? '+' : '-'}${fmtMoney(ruleEntry.amount)}（${ruleEntry.categoryName}）后预计为 ${fmtMoney(balancePreview.afterBalance)}。点上方卡片按钮即可确认入账。`
        : `本地规则已解析：「${ruleEntry.merchant}」${fmtMoney(ruleEntry.amount)}（${ruleEntry.categoryName} · ${ruleEntry.accountName}），你可以直接点下方按钮入账。`;

      return {
        intent: 'compare_entry',
        card,
        fallbackReply: previewReply,
        llmSystemPrompt: baseSystem,
        llmUserPrompt: '',
        comparePrompt: {
          system:
            '你是私人记账语义分类专家。请独立理解用户这笔消费/收入/互转，并严格从给定分类名和账户名里选出最准确的一项，只输出严格 JSON。',
          user: [
            `用户输入：${cleanedInput}`,
            `可选支出小类：${expCatList}`,
            `可选收入小类：${incCatList}`,
            `可选账户：${accList}`,
            '请输出 direction（expense/income/transfer）、amount、merchant（必须是消费/收入事项或真实商户名，如「副业兼职收入」「牛肉面」，禁止把银行名或支付账户名填作 merchant）、categoryName（必须从上述分类选）、accountName（尽量从上述账户选，未提及写"未指定账户"）、reason（15字以内简短理由）。',
          ].join('\n'),
          schema: COMPARE_AI_SCHEMA,
        },
      };
    }
  }

  // 2) 账本 & 规则智能体检（避免把「这个月体检花了多少」这类医疗健康消费查询误判为账本体检）
  const isLedgerAuditQuery =
    /账本体检|规则体检|体检账本|体检一下|检查账本|账本问题|待分类|未分类|批量归类|整理分类|重复记账|重复账单|规则建议/.test(
      query
    ) ||
    (/体检/.test(query) && !/花了|花多少|消费|支出|费用|多少钱|医院|几笔/.test(query));

  if (isLedgerAuditQuery) {
    const uncat = state.txns
      .filter((t) => t.direction !== 'transfer' && !t.categoryId)
      .sort((a, b) => b.date - a.date);

    // 疑似重复：按 5 分钟滑动窗口对同方向同金额同商户做严格聚类（每笔仅入一个簇，跨天不合并）
    const sorted = [...state.txns].sort((a, b) => b.date - a.date);
    const visitedDup = new Set<string>();
    const dupClusters: Array<{
      key: string;
      txnIds: string[];
      merchant: string;
      amount: number;
      count: number;
      latestDate: number;
    }> = [];
    for (let i = 0; i < sorted.length; i++) {
      if (visitedDup.has(sorted[i].id)) continue;
      const cluster = [sorted[i]];
      for (let j = i + 1; j < sorted.length; j++) {
        if (sorted[i].date - sorted[j].date > 5 * 60_000) break;
        if (visitedDup.has(sorted[j].id)) continue;
        if (
          sorted[i].direction === sorted[j].direction &&
          Math.abs(sorted[i].amount - sorted[j].amount) < 0.005 &&
          sorted[i].merchant === sorted[j].merchant
        ) {
          cluster.push(sorted[j]);
        }
      }
      if (cluster.length >= 2) {
        for (const item of cluster) visitedDup.add(item.id);
        dupClusters.push({
          key: cluster.map((x) => x.id).join('|'),
          txnIds: cluster.map((x) => x.id),
          merchant: sorted[i].merchant,
          amount: sorted[i].amount,
          count: cluster.length,
          latestDate: sorted[i].date,
        });
      }
    }
    const duplicateSamples = dupClusters.slice(0, 5).map((d) => ({
      key: d.key,
      txnIds: d.txnIds,
      merchant: d.merchant,
      amountText: fmtMoney(d.amount),
      count: d.count,
      dateText: fmtShortDate(d.latestDate),
    }));

    // 高频商户但无自定义/学习规则
    const activeRuleKws = new Set(
      state.rules
        .filter((r) => r.enabled && r.kind === 'category')
        .map((r) => r.keyword.toLowerCase())
    );
    const merchStats = new Map<string, { count: number; total: number; catId?: string }>();
    for (const t of state.txns) {
      if (t.direction === 'transfer' || !t.merchant || t.merchant.length < 2) continue;
      const m = t.merchant.trim();
      const s = merchStats.get(m) ?? { count: 0, total: 0, catId: t.categoryId };
      s.count += 1;
      s.total += t.amount;
      if (!s.catId && t.categoryId) s.catId = t.categoryId;
      merchStats.set(m, s);
    }
    const unruledMerchants = [...merchStats.entries()]
      .filter(([m, s]) => {
        if (s.count < 2) return false;
        const low = m.toLowerCase();
        for (const kw of activeRuleKws) {
          if (kw.length >= 2 && low.includes(kw)) return false;
        }
        return true;
      })
      .sort((a, b) => b[1].count - a[1].count || b[1].total - a[1].total)
      .slice(0, 5)
      .map(([merchant, s]) => ({
        merchant,
        count: s.count,
        totalText: fmtMoney(s.total),
        suggestedCategory: s.catId ? catPathOf(s.catId, catById) : undefined,
        suggestedCategoryId: s.catId,
      }));

    const card: AuditCardData = {
      kind: 'audit',
      title: '账本与规则体检报告',
      uncategorizedCount: uncat.length,
      uncategorizedSamples: uncat.slice(0, 5).map((t) => ({
        id: t.id,
        merchant: t.merchant,
        amountText: fmtMoney(t.amount),
        dateText: fmtShortDate(t.date),
      })),
      duplicateCount: dupClusters.length,
      duplicateSamples,
      unruledMerchants,
    };

    const issuesSummary = [
      `账本总计 ${state.txns.length} 笔流水、${state.rules.length} 条规则。`,
      `待分类账目：${uncat.length} 笔。`,
      `5 分钟内疑似重复记账：${dupClusters.length} 组。`,
      `出现 2 次以上但尚未建规则的高频商户：${unruledMerchants.length} 个${
        unruledMerchants.length > 0
          ? `（如 ${unruledMerchants.map((x) => `${x.merchant} ${x.count}笔`).join('、')}）`
          : ''
      }。`,
    ].join('\n');

    return {
      intent: 'audit',
      card,
      fallbackReply:
        uncat.length === 0 && dupClusters.length === 0 && unruledMerchants.length === 0
          ? '账本非常整洁！没有待分类账目，也没有检测到疑似重复记账。'
          : `体检完成：发现 ${uncat.length} 笔待分类、${dupClusters.length} 组疑似重复、${unruledMerchants.length} 个高频未建规则商户，详情见上方卡片。`,
      llmSystemPrompt: baseSystem,
      llmUserPrompt: `用户请求做账本与规则体检。真实体检结果如下：\n${issuesSummary}\n请给出简短清晰的整理建议。`,
    };
  }

  // 3) 净资产 / 指定单账户余额 / 负债还款查询（严格校验查询意图，避免含「余额」的规则/功能讨论被误拦截）
  const queryNoYeb = query.replace(/余额宝/g, '');
  const asksGlobalAssets =
    /净资产|总资产|总负债|负债情况|欠款|账户余额|还款日|临近还款|要还什么|有哪些要还|近期还款|这周.*还|最近.*还/.test(
      queryNoYeb
    );
  const asksSomeBalance =
    /(?:有多少钱|还有多少|还剩多少|余额(?:是多少|多少|还有|还剩|查询|查下|看看|呢|[?？]?$)|查(?:一下|下|看)?.*余额|看(?:一下|下)?.*余额)/.test(
      queryNoYeb
    ) && !/预算/.test(queryNoYeb);
  if (
    !isRuleOrMetaRequest &&
    (asksGlobalAssets || asksSomeBalance) &&
    !/花了|收入多少|消费|支出/.test(queryNoYeb)
  ) {
    // 3A) 若明确点名了某个账户且未问全局净资产，直接返回该账户精准余额卡 + 近期流水
    const specificAcc =
      !/净资产|总资产|总负债|全部账户|所有账户/.test(query)
        ? resolveQueriedAccount(query, state.accounts)
        : undefined;
    if (specificAcc) {
      const tr = parseQueryTimeRange('本月', now);
      const accTxns = state.txns
        .filter(
          (t) =>
            (t.accountId === specificAcc.id || t.toAccountId === specificAcc.id)
        )
        .sort((a, b) => b.date - a.date);
      const monthTxns = accTxns.filter(
        (t) => isTxnCountedInStats(t) && t.date >= tr.start && t.date <= tr.end
      );
      const accInc = monthTxns
        .filter((t) => t.direction === 'income')
        .reduce((s, t) => s + t.amount, 0);
      const accExp = monthTxns
        .filter((t) => t.direction === 'expense')
        .reduce((s, t) => s + t.amount, 0);
      const isLiab = specificAcc.kind === 'liability';
      const card: StatsCardData = {
        kind: 'stats',
        title: `${specificAcc.name}${specificAcc.cardTail ? ` (${specificAcc.cardTail})` : ''}`,
        periodLabel: isLiab ? '负债账户' : '实时余额',
        headlineLabel: isLiab ? '当前待还金额' : '当前账户余额',
        headlineValue: fmtMoney(specificAcc.balance),
        headlineTone: isLiab ? 'expense' : 'accent',
        countText: `共 ${accTxns.length} 笔流水`,
        metrics: [
          { label: '本月收入', value: fmtMoney(accInc), tone: 'income' },
          { label: '本月支出', value: fmtMoney(accExp), tone: 'expense' },
        ],
        topItems: accTxns.slice(0, 5).map((t) => ({
          id: t.id,
          merchant: t.merchant,
          amountText: `${t.direction === 'income' ? '+' : t.direction === 'transfer' ? '' : '-'}${fmtMoney(t.amount)}`,
          meta: `${fmtShortDate(t.date)} · ${t.direction === 'transfer' ? '账户互转' : catPathOf(t.categoryId, catById)}`,
          positive: t.direction === 'income',
        })),
      };
      const balLabel = isLiab ? '待还金额' : '当前余额';
      const facts = `账户「${specificAcc.name}」${balLabel} ${fmtMoney(specificAcc.balance)}，本月收入 ${fmtMoney(accInc)}，本月支出 ${fmtMoney(accExp)}，累计 ${accTxns.length} 笔流水。`;
      return {
        intent: 'net_worth',
        card,
        skipLlmText: true,
        fallbackReply: `「${specificAcc.name}」${balLabel}为 ${fmtMoney(specificAcc.balance)}（本月收入 ${fmtMoney(accInc)}，支出 ${fmtMoney(accExp)}）。`,
        llmSystemPrompt: baseSystem,
        llmUserPrompt: `用户查询单个账户余额。真实数据：${facts}请用 1～2 句简洁答复。`,
      };
    }

    const assets = state.accounts.filter((a) => a.kind === 'asset');
    const liabs = state.accounts.filter((a) => a.kind === 'liability');
    const assetSum = assets.reduce((s, a) => s + a.balance, 0);
    const liabSum = liabs.reduce((s, a) => s + a.balance, 0);
    const netWorth = assetSum - liabSum;
    const upcomingRepays = getUpcomingLiabilityReminders(state.accounts, now, 7);

    const alsoBudget = /预算/.test(query);
    let budgetMetric: { label: string; value: string; tone?: 'expense' | 'income' | 'neutral' } | undefined;
    let budgetFact = '';
    if (alsoBudget) {
      const tr = parseQueryTimeRange('本月', now);
      const budget = state.budgets[monthKeyOf(now)] ?? 0;
      const spent = state.txns
        .filter(
          (t) =>
            isTxnCountedInStats(t) &&
            t.direction === 'expense' &&
            t.date >= tr.start &&
            t.date <= tr.end
        )
        .reduce((s, t) => s + t.amount, 0);
      if (budget > 0) {
        const remain = budget - spent;
        budgetMetric = {
          label: remain >= 0 ? '本月预算剩余' : '本月已超支',
          value: fmtMoney(Math.abs(remain)),
          tone: remain >= 0 ? 'income' : 'expense',
        };
        budgetFact = `本月预算 ${fmtMoney(budget)}，已支出 ${fmtMoney(spent)}，${remain >= 0 ? `剩余 ${fmtMoney(remain)}` : `已超支 ${fmtMoney(-remain)}`}。`;
      } else {
        budgetMetric = { label: '本月已支出', value: fmtMoney(spent), tone: 'neutral' };
        budgetFact = `本月暂未设置预算，已支出 ${fmtMoney(spent)}。`;
      }
    }

    const sortedAccs = [...state.accounts]
      .filter((a) => a.balance > 0)
      .sort((a, b) => b.balance - a.balance)
      .slice(0, 5);
    const maxBal = Math.max(1, sortedAccs[0]?.balance ?? 1);

    const repayFact =
      upcomingRepays.length > 0
        ? `近 7 天临近还款：${upcomingRepays
            .map((r) => `${r.accountName}（${r.dueDateLabel}·${r.label}，待还 ${fmtMoney(r.balance)}）`)
            .join('、')}。`
        : '';

    const card: StatsCardData = {
      kind: 'stats',
      title: alsoBudget ? '资产与本月预算概览' : '我的资产概览',
      periodLabel: upcomingRepays.length > 0 ? `${upcomingRepays.length} 笔临近还款` : '实时余额',
      headlineLabel: '当前净资产',
      headlineValue: fmtSignedMoney(netWorth),
      headlineTone: netWorth >= 0 ? 'accent' : 'expense',
      countText: `共 ${state.accounts.length} 个账户`,
      metrics: [
        { label: '总资产', value: fmtMoney(assetSum), tone: 'income' },
        { label: '总负债', value: fmtMoney(liabSum), tone: liabSum > 0 ? 'expense' : 'neutral' },
        ...(budgetMetric ? [budgetMetric] : []),
      ],
      bars: sortedAccs.map((a) => ({
        label: `${a.name}${a.kind === 'liability' ? '（负债）' : ''}`,
        value: a.balance,
        amountText: fmtMoney(a.balance),
        ratio: Math.min(1, a.balance / maxBal),
        color: a.kind === 'liability' ? '#FF9500' : '#4D96FF',
      })),
      topItems:
        upcomingRepays.length > 0
          ? upcomingRepays.slice(0, 4).map((r) => ({
              id: `repay-${r.accountId}`,
              merchant: r.accountName,
              amountText: `待还 ${fmtMoney(r.balance)}`,
              meta: `${r.dueDateLabel} · ${r.label}`,
              positive: false,
            }))
          : undefined,
    };

    const facts = [
      `总资产 ${fmtMoney(assetSum)}，总负债 ${fmtMoney(liabSum)}，净资产 ${fmtSignedMoney(netWorth)}。`,
      budgetFact,
      repayFact,
      `主要账户：${sortedAccs.map((a) => `${a.name} ${fmtMoney(a.balance)}`).join('、') || '暂无余额'}。`,
    ]
      .filter(Boolean)
      .join('\n');
    return {
      intent: 'net_worth',
      card,
      fallbackReply: `当前净资产为 ${fmtSignedMoney(netWorth)}（总资产 ${fmtMoney(assetSum)}，总负债 ${fmtMoney(liabSum)}）${budgetFact ? `；${budgetFact}` : ''}${repayFact ? `\n${repayFact}` : budgetFact ? '' : '。'}`,
      llmSystemPrompt: baseSystem,
      llmUserPrompt: `用户询问资产${alsoBudget ? '与预算' : ''}及负债还款状况。真实数据：\n${facts}\n请给出简短点评。`,
    };
  }

  // 4) 预算查询（含分大类预算进度）
  if (!isRuleOrMetaRequest && /预算|还能花多少|超支/.test(query)) {
    const tr = parseQueryTimeRange('本月', now);
    const mk = monthKeyOf(now);
    const budget = state.budgets[mk] ?? 0;
    const monthExpTxns = state.txns.filter(
      (t) =>
        isTxnCountedInStats(t) &&
        t.direction === 'expense' &&
        t.date >= tr.start &&
        t.date <= tr.end
    );
    const spent = monthExpTxns.reduce((s, t) => s + t.amount, 0);
    const curDate = new Date(now);
    const daysInMonth = new Date(curDate.getFullYear(), curDate.getMonth() + 1, 0).getDate();
    const remainDays = Math.max(1, daysInMonth - curDate.getDate() + 1);
    const remain = budget - spent;
    const dailyAllow = budget > 0 ? Math.max(0, remain) / remainDays : 0;

    // 计算分大类预算进度条
    const catBudgetMap = state.categoryBudgets?.[mk] ?? {};
    const spentByRoot = new Map<string, number>();
    for (const t of monthExpTxns) {
      const c = t.categoryId ? catById.get(t.categoryId) : undefined;
      const rootId = c?.parentId ?? c?.id;
      if (!rootId) continue;
      spentByRoot.set(rootId, (spentByRoot.get(rootId) ?? 0) + t.amount);
    }
    const catBudgetBars = Object.entries(catBudgetMap)
      .filter(([, limit]) => Number.isFinite(limit) && limit > 0)
      .map(([rootId, limit]) => {
        const root = catById.get(rootId);
        const used = spentByRoot.get(rootId) ?? 0;
        const ratio = used / limit;
        return {
          label: `${root?.name ?? '分类'}（已用 ${Math.round(ratio * 100)}%）`,
          value: used,
          amountText: `${fmtMoney(used)} / ${fmtMoney(limit)}`,
          ratio: Math.min(1, ratio),
          color: ratio >= 1 ? '#FF3B30' : ratio >= 0.8 ? '#FF9500' : root?.color ?? '#4D96FF',
        };
      })
      .sort((a, b) => b.ratio - a.ratio)
      .slice(0, 5);

    const card: StatsCardData = {
      kind: 'stats',
      title: `${curDate.getMonth() + 1}月预算进度`,
      periodLabel: `本月还剩 ${remainDays} 天`,
      headlineLabel: budget > 0 ? (remain >= 0 ? '预算剩余' : '已超出预算') : '本月已支出',
      headlineValue: budget > 0 ? fmtMoney(Math.abs(remain)) : fmtMoney(spent),
      headlineTone: budget > 0 ? (remain >= 0 ? 'income' : 'expense') : 'neutral',
      countText: budget > 0 ? `已用 ${Math.round((spent / budget) * 100)}%` : '暂未设置月预算',
      metrics: [
        { label: '本月预算', value: budget > 0 ? fmtMoney(budget) : '未设置' },
        { label: '已支出', value: fmtMoney(spent), tone: 'expense' },
        {
          label: '日均可用',
          value: budget > 0 ? fmtMoney(dailyAllow) : '—',
          tone: remain >= 0 ? 'income' : 'expense',
        },
      ],
      bars: catBudgetBars.length > 0 ? catBudgetBars : undefined,
    };

    const catBudgetDesc =
      catBudgetBars.length > 0
        ? `分大类预算：${catBudgetBars.map((b) => `${b.label} ${b.amountText}`).join('；')}。`
        : '';
    const facts = [
      budget > 0
        ? `本月预算 ${fmtMoney(budget)}，已支出 ${fmtMoney(spent)}（占比 ${((spent / budget) * 100).toFixed(1)}%），${remain >= 0 ? `剩余 ${fmtMoney(remain)}，余下 ${remainDays} 天日均可用 ${fmtMoney(dailyAllow)}` : `已超支 ${fmtMoney(-remain)}`}。`
        : `本月暂未设置总预算，目前已支出 ${fmtMoney(spent)}，还剩 ${remainDays} 天。`,
      catBudgetDesc,
    ]
      .filter(Boolean)
      .join('\n');

    return {
      intent: 'budget',
      card,
      fallbackReply: facts,
      llmSystemPrompt: baseSystem,
      llmUserPrompt: `用户询问本月预算情况。真实数据：\n${facts}\n请给出实用的预算控制建议。`,
    };
  }

  // 5) 精确查账问答（上周收入 / 吃饭花了多少 / 某商户 / 某账户 / 消费复盘 / 支出排行）
  if (!isRuleOrMetaRequest) {
  const isReview = /复盘|分析|总结|报告|排行|最多|最高|花在哪/.test(query);
  const askIncome = /收入|赚了|进账|发了多少|工资多少|兼职赚/.test(query) && !/支出|花了|消费/.test(query);
  const askExpense =
    /花了|花多少|消费|支出|开销|用了多少|买.*多少|吃.*多少|贵/.test(query) && !askIncome;
  const wantedDir: 'expense' | 'income' | undefined = askIncome
    ? 'income'
    : askExpense
      ? 'expense'
      : undefined;

  const timeRange = parseQueryTimeRange(query, now);
  const queriedCat = resolveQueriedCategory(query, state.categories, wantedDir);
  const queriedAcc = resolveQueriedAccount(query, state.accounts);
  const excludedMerchTerms = new Set<string>();
  if (queriedAcc) excludedMerchTerms.add(queriedAcc.name.toLowerCase());
  if (queriedCat) excludedMerchTerms.add(queriedCat.cat.name.toLowerCase());
  for (const c of state.categories) {
    if (c.name.length >= 2) excludedMerchTerms.add(c.name.toLowerCase());
  }
  const queriedMerch = extractQueriedMerchant(
    query,
    state.txns,
    excludedMerchTerms,
    !queriedCat && !queriedAcc
  );

  const isLedgerQuery =
    isReview ||
    askIncome ||
    askExpense ||
    Boolean(queriedCat) ||
    Boolean(queriedAcc) ||
    Boolean(queriedMerch) ||
    timeRange.isExplicit ||
    /多少|几笔|账单|流水|收支|结余/.test(query);

  if (isLedgerQuery) {
    const filterFn = (t: Txn, start: number, end: number) => {
      if (!isTxnCountedInStats(t)) return false;
      if (t.date < start || t.date > end) return false;
      if (wantedDir) {
        if (t.direction !== wantedDir) return false;
      } else if (queriedCat) {
        if (t.direction !== queriedCat.cat.kind) return false;
      } else if (t.direction === 'transfer' && !queriedAcc) {
        return false;
      }
      if (queriedCat && (!t.categoryId || !queriedCat.matchedIds.has(t.categoryId))) {
        return false;
      }
      if (queriedAcc && t.accountId !== queriedAcc.id && t.toAccountId !== queriedAcc.id) {
        return false;
      }
      if (queriedMerch) {
        const low = queriedMerch.toLowerCase();
        const hitM =
          t.merchant.toLowerCase().includes(low) || (t.note ?? '').toLowerCase().includes(low);
        if (!hitM) return false;
      }
      return true;
    };

    const matched = state.txns
      .filter((t) => filterFn(t, timeRange.start, timeRange.end))
      .sort((a, b) => b.amount - a.amount);

    const prevMatched =
      timeRange.prevStart !== undefined && timeRange.prevEnd !== undefined
        ? state.txns.filter((t) => filterFn(t, timeRange.prevStart!, timeRange.prevEnd!))
        : [];

    const effDir: 'expense' | 'income' | 'both' = wantedDir
      ? wantedDir
      : queriedCat
        ? queriedCat.cat.kind
        : isReview || (!queriedMerch && !queriedAcc)
          ? 'both'
          : 'expense';

    const expSum = matched
      .filter((t) => t.direction === 'expense')
      .reduce((s, t) => s + t.amount, 0);
    const incSum = matched
      .filter((t) => t.direction === 'income')
      .reduce((s, t) => s + t.amount, 0);
    const primarySum = effDir === 'income' ? incSum : expSum;
    const prevPrimarySum =
      effDir === 'income'
        ? prevMatched.filter((t) => t.direction === 'income').reduce((s, t) => s + t.amount, 0)
        : prevMatched.filter((t) => t.direction === 'expense').reduce((s, t) => s + t.amount, 0);

    // 分组柱状图：若查大类则按小类拆解；否则按大类拆解
    const groupTotals = new Map<string, { value: number; color?: string }>();
    const barTxns =
      effDir === 'income'
        ? matched.filter((t) => t.direction === 'income')
        : matched.filter((t) => t.direction === 'expense');
    for (const t of barTxns) {
      const c = t.categoryId ? catById.get(t.categoryId) : undefined;
      const parent = c?.parentId ? catById.get(c.parentId) : undefined;
      const label = queriedCat
        ? c?.name ?? '待分类'
        : parent?.name ?? c?.name ?? '待分类';
      const color = c?.color ?? parent?.color ?? '#4D96FF';
      const curG = groupTotals.get(label) ?? { value: 0, color };
      curG.value += t.amount;
      groupTotals.set(label, curG);
    }
    const sortedBars = [...groupTotals.entries()]
      .sort((a, b) => b[1].value - a[1].value)
      .slice(0, 5);
    const denom = Math.max(0.01, primarySum);

    const subjectParts: string[] = [];
    if (queriedAcc) subjectParts.push(queriedAcc.name);
    if (queriedMerch) subjectParts.push(`「${queriedMerch}」`);
    if (queriedCat) subjectParts.push(`「${queriedCat.label}」`);
    const subjectStr = subjectParts.join(' ');
    const dirLabel = effDir === 'income' ? '收入' : effDir === 'expense' ? '支出' : '收支';
    const title = `${timeRange.label}${subjectStr ? ` ${subjectStr}` : ''}${dirLabel}统计`;

    const card: StatsCardData = {
      kind: 'stats',
      title,
      periodLabel: timeRange.label,
      headlineLabel:
        effDir === 'income'
          ? `${timeRange.label}${subjectStr}收入`
          : effDir === 'both'
            ? `${timeRange.label}${subjectStr}总支出`
            : `${timeRange.label}${subjectStr}支出`,
      headlineValue: fmtMoney(primarySum),
      headlineTone: effDir === 'income' ? 'income' : 'expense',
      countText: effDir === 'both' ? `收支共 ${matched.length} 笔` : `共 ${barTxns.length} 笔`,
      deltaText: formatDelta(primarySum, prevPrimarySum),
      metrics:
        effDir === 'both'
          ? [
              { label: '支出', value: fmtMoney(expSum), tone: 'expense' },
              { label: '收入', value: fmtMoney(incSum), tone: 'income' },
              {
                label: '结余',
                value: fmtSignedMoney(incSum - expSum),
                tone: incSum - expSum >= 0 ? 'income' : 'expense',
              },
            ]
          : undefined,
      bars: sortedBars.map(([label, g]) => ({
        label,
        value: g.value,
        amountText: fmtMoney(g.value),
        ratio: Math.min(1, g.value / denom),
        color: g.color,
      })),
      topItems: barTxns.slice(0, 5).map((t) => ({
        id: t.id,
        merchant: t.merchant,
        amountText: `${t.direction === 'income' ? '+' : '-'}${fmtMoney(t.amount)}`,
        meta: `${fmtShortDate(t.date)} · ${catPathOf(t.categoryId, catById)}${
          t.accountId && accById.get(t.accountId) ? ` · ${accById.get(t.accountId)!.name}` : ''
        }`,
        positive: t.direction === 'income',
      })),
    };

    const barDesc = sortedBars
      .map(([k, g]) => `${k} ${fmtMoney(g.value)}（${Math.round((g.value / denom) * 100)}%）`)
      .join('、');
    const topDesc = barTxns
      .slice(0, 4)
      .map((t) => `${t.merchant} ${fmtMoney(t.amount)}`)
      .join('、');
    const facts = [
      `查询范围：${title}`,
      effDir === 'both'
        ? `总支出 ${fmtMoney(expSum)}，总收入 ${fmtMoney(incSum)}，结余 ${fmtSignedMoney(incSum - expSum)}，共 ${matched.length} 笔。`
        : `总${dirLabel} ${fmtMoney(primarySum)}，共 ${barTxns.length} 笔${card.deltaText ? `（${card.deltaText}）` : ''}。`,
      barDesc ? `明细构成：${barDesc}。` : '该条件下暂无记录。',
      topDesc ? `金额最高几笔：${topDesc}。` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const fallbackReply =
      (effDir === 'both' ? matched.length : barTxns.length) === 0
        ? `${timeRange.label}${subjectStr ? `在 ${subjectStr}` : ''}暂无${dirLabel}记录。`
        : effDir === 'both'
          ? `${timeRange.label}共记录 ${matched.length} 笔：支出 ${fmtMoney(expSum)}，收入 ${fmtMoney(incSum)}，结余 ${fmtSignedMoney(incSum - expSum)}。`
          : `${timeRange.label}${subjectStr ? ` ${subjectStr}` : ''}共${dirLabel} ${fmtMoney(primarySum)}（${barTxns.length} 笔）${
              card.deltaText ? `，${card.deltaText}` : ''
            }${barDesc ? `；主要分布：${barDesc}` : ''}。`;

    return {
      intent: 'ledger_query',
      card,
      fallbackReply,
      llmSystemPrompt: baseSystem,
      llmUserPrompt: `用户提问：「${query}」\n本地账本精确统计结果如下（请直接引用这些准确数字，不要自行重算）：\n${facts}\n请给出简短清晰的回答与一句贴心点评。`,
    };
  }
  }

  // 6) 开放对话（纯闲聊/身份问答直接友好应答且不硬塞资产明细；含财务意图的句子才附带账本概况与语义路由器）
  const pureChitchat = isChitchatOrIdentityQuery(query, state.accounts);
  const ledgerSignal = !pureChitchat && hasLedgerIntentSignal(query, state.accounts);
  const historyCtx =
    recentHistory && recentHistory.length > 0
      ? `最近对话上下文：\n${recentHistory
          .slice(-4)
          .map((m) => `${m.role === 'user' ? '用户' : '咘咔AI'}：${m.text.slice(0, 140)}`)
          .join('\n')}\n\n`
      : '';

  if (pureChitchat) {
    return {
      intent: 'general_chat',
      fallbackReply:
        '你好！我是「咘咔 AI」，运行在你 iPhone 本地的离线记账助手。我可以帮你查收支、复盘消费、做账本体检、对比规则记账，也可以用一句话帮你新建分类规则或账户自动互转规则。',
      llmSystemPrompt:
        '你是「咘咔记账」App 内置的本地离线 AI 助手，名叫「咘咔 AI」。所有账目和推理均在用户手机本地完成。请用简洁、亲切、自然的中文直接回答用户的问候或身份问题（2–3 句话即可），不要输出任何思考过程，也不要主动分析或罗列账目数字。',
      llmUserPrompt: `${historyCtx}用户说：「${query}」`,
      routerPrompt: undefined,
    };
  }

  const snapshotCtx = buildCompactLedgerContext(state, now);
  const sweepCount = (state.autoSweepRules ?? []).filter((r) => r.enabled).length;
  return {
    intent: 'general_chat',
    fallbackReply: isRuleOrMetaRequest
      ? `听懂了你想配置自动化/解析规则。你可以直接告诉我具体的两个账户或关键词，例如：\n·「以后放到支付宝余额的自动互转到余额宝」\n·「解析规则：看到抖音极速版提现识别为收入」\n·「以后买瑞幸都归到咖啡」\n（若相关账户还未建立，先在首页「管理」中新建账户即可一键启用。）`
      : `当前未启用离线大模型，但我已经汇总了你的最新账本：\n${snapshotCtx}\n你也可以直接问我「上周收入多少」「这月比上月多花在哪」「以后放到支付宝余额的自动互转到余额宝」或前往「我的 → 离线大模型」下载端侧 AI 开启自由对话。`,
    llmSystemPrompt: baseSystem,
    llmUserPrompt: ledgerSignal
      ? `${historyCtx}当前账本概况：${snapshotCtx}（已启用联动互转规则 ${sweepCount} 条、解析规则 ${state.parseRules?.length ?? 0} 条）\n\n用户说：「${query}」\n请先准确理解用户真正想解决什么问题，再给出自然、直接、有用的中文答复。`
      : `${historyCtx}用户说：「${query}」\n请直接、简洁地回答用户的问题；如果与记账无关也正常友好作答，不要强行分析用户的资产或账单。`,
    routerPrompt:
      !skipRouter && ledgerSignal && query.length >= 3
        ? buildLlmRouterPrompt(query, state.accounts)
        : undefined,
  };
}
