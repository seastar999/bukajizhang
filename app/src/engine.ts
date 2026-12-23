import { Account, Category, CategoryKind, Rule, Txn } from './types';
import { segmentText } from './segment';
import { extractBillCardTail } from './parser';
import { normalizeBankKey } from './accountGroups';

/**
 * 自动分类引擎（纯规则，不调用任何模型）。
 *
 * 设计约束来自 02-完整链路设计.md：
 * - 运行时不联网、不推理，只做关键词匹配
 * - 命中不了就返回 pending，交给用户，而不是瞎猜
 * - 用户改过的账目永远是 confirmed，引擎永不覆盖
 */

export type ClassifyInput = {
  merchant: string;
  note?: string;
  direction: 'expense' | 'income' | 'transfer';
  accountId?: string;
};

export type ClassifyResult = {
  categoryId?: string;
  accountId?: string;
  matchedRuleId?: string;
  confidence: number;
  /** rule = 有规则命中；none = 没有依据 */
  reason: 'rule' | 'none';
};

const STOP_WORDS = [
  '支付',
  '成功',
  '订单',
  '详情',
  '查看',
  '确认',
  '已完成',
  '退款',
  '付款',
  '收款',
  '转账',
];

export function norm(s: string) {
  return (s ?? '').toLowerCase().trim();
}

/** 判断关键词是否为纯 ASCII 字母/数字（如 ai、api、120、bp） */
function isAsciiKeyword(k: string): boolean {
  return /^[a-z0-9]+$/i.test(k);
}

function isAsciiAlnumChar(ch: string): boolean {
  if (!ch) return false;
  const c = ch.charCodeAt(0);
  return (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
}

/**
 * 关键词精确包含判断：
 * - 纯 ASCII/数字词（如 AI / API / 120）做词边界检查，避免命中 Haier / 20261203 / App
 * - 含中文或符号的词直接做子串包含
 */
export function exactIncludesKeyword(lowerText: string, lowerKeyword: string): boolean {
  if (!lowerKeyword) return false;
  if (!isAsciiKeyword(lowerKeyword)) return lowerText.includes(lowerKeyword);
  let idx = lowerText.indexOf(lowerKeyword);
  while (idx >= 0) {
    const prev = idx > 0 ? lowerText[idx - 1] : '';
    const next = idx + lowerKeyword.length < lowerText.length
      ? lowerText[idx + lowerKeyword.length]
      : '';
    if (!isAsciiAlnumChar(prev) && !isAsciiAlnumChar(next)) return true;
    idx = lowerText.indexOf(lowerKeyword, idx + 1);
  }
  return false;
}

/**
 * OCR 容错：长度 ≥4 的纯中文关键词，允许「错一个字」也算命中（≤25% 错字率）。
 * 禁用在 ≤3 字短词（避免「特机电」误撞「特来电」篡改商户名）和纯 ASCII/数字词上。
 */
export function fuzzyIncludes(lower: string, keyword: string): boolean {
  if (/[a-z0-9]/i.test(keyword)) return false;
  const n = keyword.length;
  if (n < 4) return false;
  for (let i = 0; i + n <= lower.length; i++) {
    let diff = 0;
    for (let j = 0; j < n; j++) {
      if (lower[i + j] !== keyword[j]) {
        diff += 1;
        if (diff > 1) break;
      }
    }
    if (diff === 1) return true;
  }
  return false;
}

/**
 * 把文字里「模糊命中」的那一段，改写成规则里的正确写法。
 * 按 Unicode 码点比对，兼容扩展字符/emoji。
 */
export function correctOcrText(text: string, keyword: string): string {
  const k = norm(keyword);
  const raw = text ?? '';
  if (!k || /[a-z0-9]/i.test(k)) return raw;
  // 已经精确包含，说明写法没问题
  if (norm(raw).includes(k)) return raw;

  const kChars = [...k];
  const n = kChars.length;
  if (n < 4) return raw;
  const chars = [...raw];
  for (let i = 0; i + n <= chars.length; i++) {
    let diff = 0;
    let badAt = -1;
    for (let j = 0; j < n; j++) {
      if (norm(chars[i + j]) !== kChars[j]) {
        diff += 1;
        badAt = i + j;
        if (diff > 1) break;
      }
    }
    if (diff === 1 && badAt >= 0) {
      return [...chars.slice(0, i), keyword, ...chars.slice(i + n)].join('');
    }
  }
  return raw;
}

/** 这些是账单里的字段名，不能当账户规则的匹配词 */
const ACCOUNT_LABEL_STOP = new Set([
  '付款账户',
  '付款方式',
  '支付方式',
  '支付账户',
  '收款方',
  '商户名称',
  '对方账户',
  '银行卡',
  '卡号',
  '尾号',
  '余额',
  '账户',
  '付款',
]);

/** 按账户规则解析出账户（卡号优先，其次规则） */
export function resolveAccountRule(
  text: string,
  rules: Rule[],
  accounts: Account[]
): Account | undefined {
  const r = pickRule(text, rules, 'account');
  if (!r) return undefined;
  return resolveAccount(r, accounts, extractCardTail(text));
}

/** 这段文字能不能命中这个关键词（精确优先，长纯中文词 ≥4 才允许错一个字） */
export function matchesKeyword(text: string, keyword: string): boolean {
  const t = norm(text);
  const k = norm(keyword);
  if (!k) return false;
  if (exactIncludesKeyword(t, k)) return true;
  return !/[a-z0-9]/i.test(k) && [...k].length >= 4 && fuzzyIncludes(t, k);
}

type PreparedRule = { rule: Rule; key: string };
type DisabledCategoryRule = { key: string; targetId?: string };
type IndexedRules = {
  categoryEnabled: PreparedRule[];
  categoryDisabledRules: DisabledCategoryRule[];
  accountEnabled: PreparedRule[];
  accountDisabledKeys: string[];
};
const ruleIndexCache = new WeakMap<Rule[], IndexedRules>();

function getIndexedRules(rules: Rule[]): IndexedRules {
  const cached = ruleIndexCache.get(rules);
  if (cached) return cached;

  const categoryEnabled: PreparedRule[] = [];
  const categoryDisabledRules: DisabledCategoryRule[] = [];
  const accountEnabled: PreparedRule[] = [];
  const accountDisabledKeys: string[] = [];

  for (const r of rules) {
    const k = norm(r.keyword);
    if (!k) continue;
    if (r.kind === 'category') {
      if (r.enabled) {
        if (r.targetId) categoryEnabled.push({ rule: r, key: k });
      } else if (!r.suppressedBy && k.length >= 2) {
        categoryDisabledRules.push({ key: k, targetId: r.targetId });
      }
    } else if (r.kind === 'account') {
      if (r.enabled) {
        if ((r.targetId || r.targetName) && !ACCOUNT_LABEL_STOP.has(k)) {
          accountEnabled.push({ rule: r, key: k });
        }
      } else if (!r.suppressedBy && k.length >= 2) {
        accountDisabledKeys.push(k);
      }
    }
  }

  const indexed: IndexedRules = {
    categoryEnabled,
    categoryDisabledRules,
    accountEnabled,
    accountDisabledKeys,
  };
  ruleIndexCache.set(rules, indexed);
  return indexed;
}

/** 找命中的规则：关键词越长越具体，精确命中永远优先于模糊命中 */
function pickRule(
  text: string,
  rules: Rule[],
  kind: 'category' | 'account',
  /** 允许命中的目标集合；给了就只在这些目标里挑 */
  allowed?: Set<string>,
  /** 停用词作用域（按分类方向过滤，防止支出停用规则误伤收入或模糊识别） */
  sameKindCatIds?: Set<string>
): Rule | undefined {
  const lower = norm(text);
  if (!lower) return undefined;

  const idx = getIndexedRules(rules);
  const enabledList = kind === 'category' ? idx.categoryEnabled : idx.accountEnabled;
  const disabledKeywords =
    kind === 'category'
      ? idx.categoryDisabledRules
          .filter((d) => !sameKindCatIds || !d.targetId || sameKindCatIds.has(d.targetId))
          .map((d) => d.key)
      : idx.accountDisabledKeys;

  const disabledMatches = disabledKeywords.filter((k) => exactIncludesKeyword(lower, k));
  const textHasDisabled = disabledMatches.length > 0;
  // 关闭了「星河理工大学」，就不要让更短的「大学」再兜底命中同一段文字。
  const maskedByDisabled = (keyword: string) =>
    disabledMatches.some((d) => d.length > keyword.length && d.includes(keyword));

  let best: Rule | undefined;
  let bestScore = -1;

  // 第一轮：精确命中（ASCII 关键词使用词边界）
  for (const { rule: r, key: k } of enabledList) {
    if (allowed && r.targetId && !allowed.has(r.targetId)) continue;
    if (!exactIncludesKeyword(lower, k)) continue;
    if (maskedByDisabled(k)) continue;

    // 关键词越长越具体；同长度看 priority
    const score = [...k].length * 100 + (r.priority ?? 0);
    if (score > bestScore) {
      bestScore = score;
      best = r;
    }
  }

  // 只要精确匹配已命中，或不是分类规则，或出现被停用词，直接返回（避免百万级无效模糊扫描）
  if (best || kind !== 'category' || textHasDisabled) return best;

  // 第二轮：仅在完全未精确命中时对 ≥4 字纯中文分类规则做容错
  for (const { rule: r, key: k } of enabledList) {
    if (allowed && r.targetId && !allowed.has(r.targetId)) continue;
    if ([...k].length < 4 || /[a-z0-9]/i.test(k)) continue;
    if (maskedByDisabled(k)) continue;
    if (!fuzzyIncludes(lower, k)) continue;
    const score = [...k].length * 100 + (r.priority ?? 0);
    if (score > bestScore) {
      bestScore = score;
      best = r;
    }
  }
  return best;
}

export function classify(
  input: ClassifyInput,
  rules: Rule[],
  categories: Category[],
  accounts: Account[]
): ClassifyResult {
  const text = `${input.merchant} ${input.note ?? ''}`;

  // 账户规则：先按 id 找，找不到再按名字找（账户后来才建也能对上）
  const accRule = pickRule(text, rules, 'account');
  let accountId = input.accountId;
  if (!accountId && accRule) {
    const hit = resolveAccount(accRule, accounts, extractCardTail(text));
    if (hit) accountId = hit.id;
  }

  // 互转不匹配收支分类规则，直接返回账户匹配结果
  if (input.direction === 'transfer') {
    return {
      categoryId: undefined,
      accountId,
      matchedRuleId: undefined,
      confidence: accRule ? 0.5 : 0,
      reason: accRule ? 'rule' : 'none',
    };
  }

  const catMap = new Map(categories.map((c) => [c.id, c]));
  const wantedKind = input.direction === 'income' ? 'income' : 'expense';

  const sameKindCats = new Set(
    categories.filter((c) => c.kind === wantedKind).map((c) => c.id)
  );

  // 只允许命中「同体系 + 启用」的分类
  const allowedCats = new Set(
    categories
      // 大类也可以作为记账目标：只记到「餐饮」这种程度
      .filter((c) => c.enabled && c.kind === wantedKind)
      .map((c) => c.id)
  );

  // 分类规则：必须落在同收支体系、且启用的分类上
  const catRule = pickRule(text, rules, 'category', allowedCats, sameKindCats);
  let categoryId: string | undefined;
  let matchedRuleId: string | undefined;

  if (catRule?.targetId) {
    const cat = catMap.get(catRule.targetId);
    if (cat && cat.enabled && cat.kind === wantedKind) {
      categoryId = cat.id;
      matchedRuleId = catRule.id;
    }
  }

  if (categoryId) {
    return {
      categoryId,
      accountId,
      matchedRuleId,
      confidence: 0.9,
      reason: 'rule',
    };
  }

  // 只有账户命中，分类还是空的
  return {
    categoryId: undefined,
    accountId,
    matchedRuleId,
    confidence: accRule ? 0.5 : 0,
    reason: accRule ? 'rule' : 'none',
  };
}

/**
 * 从一句话里认「卡号后四位」：仅在付款/尾号/括弧掩码语境下提取，
 * 避免把日期年份（2026）、门店编号或普通 4 位金额误判成卡尾号。
 */
export function extractCardTail(text: string): string | undefined {
  return extractBillCardTail(text);
}

/**
 * 把账户规则落到一个真实账户上。
 * 1) 文本里带了卡号后四位 → 直接找尾号匹配的账户（多张同银行卡靠这个区分）
 * 2) 按 id
 * 3) 按名字精确匹配
 * 4) 按「银行名」前缀 + 卡类型模糊匹配
 */
function resolveAccount(
  rule: Rule,
  accounts: Account[],
  tail?: string
): Account | undefined {
  if (tail) {
    const byTail = accounts.find((a) => a.cardTail === tail);
    if (byTail) return byTail;
  }

  if (rule.targetId) {
    const byId = accounts.find((a) => a.id === rule.targetId);
    if (byId) return byId;
  }

  const tn = rule.targetName;
  if (!tn) return undefined;

  const exact = accounts.find((a) => a.name === tn);
  if (exact) return exact;

  // 关键词里也可能带卡类型
  const kw = rule.keyword ?? '';
  const wantCredit = tn.endsWith('信用卡') || /信用卡/.test(kw);
  const wantDebit = /储蓄卡|借记卡/.test(tn) || /储蓄卡|借记卡/.test(kw);
  const base = tn.replace(/储蓄卡$|信用卡$/, '');
  if (!base) return undefined;

  const isCreditAccount = (a: Account) =>
    a.cardType === 'credit' || a.kind === 'liability' || /信用卡/.test(a.name);

  // 账户名可能是「招商银行」「招行」「招商银行储蓄卡」「中行信用卡」都能对上
  const targetKey = normalizeBankKey(tn);
  const cands = accounts.filter(
    (a) =>
      a.name === base ||
      a.name.startsWith(base) ||
      (a.name.length >= 2 && base.startsWith(a.name)) ||
      (!!targetKey &&
        (a.group === 'bank' || !!a.bankId || /银行|储蓄卡|借记卡|信用卡/.test(a.name)) &&
        normalizeBankKey(a.name) === targetKey)
  );
  if (cands.length === 0) return undefined;

  // 明确要信用卡/储蓄卡时，没有同类型账户就不挂（避免挂错卡）
  if (wantCredit) return cands.find(isCreditAccount);
  if (wantDebit) return cands.find((a) => !isCreditAccount(a));
  return cands[0];
}
/** 支付方式 / 账户前缀：切候选词时先剥掉，避免「支付宝买书」这种整块 */
const PAY_PREFIXES = [
  '支付宝余额', '支付宝亲情卡', '支付宝', '微信零钱通', '微信零钱', '微信分付', '微信理财通',
  '微信亲属卡', '微信小金罐', '微信零花钱', '微信支付', '微信',
  '余额宝', '余利宝', '零钱通', '花呗分期', '花呗', '借呗', '网商贷',
  '京东小金库', '京东钱包', '京东余额', '京东白条', '京东闪付', '京东亲密卡', '白条', '金条',
  '美团月付', '美团钱包', '美团余额', '美团借钱', '美团支付',
  '抖音月付', '抖音钱包', '抖音支付', '抖音亲情卡', '抖音理财', '放心借',
  '快手钱包', '快手月付', '快手借钱', '快手支付',
  'QQ钱包', 'QQ小金库', 'Q币支付', 'Q币余额',
  '活期+', '银行卡', '信用卡', '储蓄卡', '借记卡', '现金', '云闪付', '数字人民币',
];

/** 动作/格式后缀：剥掉后更容易对上词典（「…报名缴费」→「…报名」） */
const PAY_SUFFIXES = [
  '缴费', '付款', '支付', '消费', '支出', '收入', '扣款', '退款',
];

/**
 * 从一段文字里切出候选关键词（确定性，不用模型）。
 *
 * 切词用 segment.ts：
 *   · 有 Intl.Segmenter 就走系统词库（公务员 / 考试 / 报名）
 *   · 没有就双向最大匹配，只用领域词典
 *   · 词典词优先，避免出现「员考试报名」这种断词
 */
export function extractCandidates(
  text: string,
  limit = 8,
  known: string[] = []
): string[] {
  let cleaned = (text ?? '')
    .replace(/[0-9]+(?:[.,][0-9]{1,2})?/g, ' ')
    .replace(/[，。、,.;；:：!！?？()（）\[\]【】<>《》"'“”‘’`~@#$%^&*+=|\\/_-]/g, ' ')
    .trim();

  // 剥支付前缀 / 动作后缀（只剥前导前缀，避免误伤「企业微信」/「白条鸡」）
  for (const pfx of PAY_PREFIXES) {
    if (cleaned.startsWith(pfx)) cleaned = cleaned.slice(pfx.length).trimStart();
  }
  for (const sfx of PAY_SUFFIXES) {
    if (cleaned.endsWith(sfx)) cleaned = cleaned.slice(0, -sfx.length);
  }
  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  const out: string[] = [];
  const seen = new Set<string>();
  const push = (raw: string) => {
    const v = raw.trim();
    if (v.length < 2) return;
    const low = v.toLowerCase();
    if (seen.has(low)) return;
    if (STOP_WORDS.includes(v)) return;
    if (PAY_PREFIXES.includes(v)) return;
    seen.add(low);
    out.push(v);
  };

  const chunks = cleaned.split(/\s+/).filter(Boolean);

  // ① 词典命中的整体短语（大小写不敏感、最长优先）—— 这类最可靠
  const chunkLowers = chunks.map((c) => c.toLowerCase());
  const hits = known
    .filter((k) => {
      const kl = (k ?? '').trim().toLowerCase();
      return kl.length >= 2 && chunkLowers.some((cl) => exactIncludesKeyword(cl, kl));
    })
    .sort((a, b) => b.length - a.length);
  for (const h of hits) {
    push(h);
    if (out.length >= limit) return out;
  }

  // ② 分词结果：只要多字的词，单字直接丢掉
  for (const chunk of chunks) {
    const tokens = segmentText(chunk, known);
    for (const tk of tokens) {
      if ([...tk].length < 2) continue;
      if (/^[0-9.,]+$/.test(tk)) continue;
      push(tk);
      if (out.length >= limit) return out;
    }
  }

  // ③ 整块兜底（品牌名/人名往往不在词典里）
  for (const chunk of chunks) {
    push(chunk);
    if (out.length >= limit) return out;
  }

  return out;
}

type ReplayStats = {
  affected: number;
  newlyCorrect: number;
  newlyWrong: number;
  wrongTxnIds: string[];
};

/** 一笔账参与学习时看的文字：商户名 + 自动识别的原始文本 */
export function txnText(t: { merchant: string; rawText?: string }): string {
  return t.rawText ? `${t.merchant} ${t.rawText}` : t.merchant;
}

/** 回放验证：只跑同收支体系的 confirmed 数据（跳过互转与跨方向账目） */
export function replay(
  keyword: string,
  targetCategoryId: string,
  txns: Txn[],
  categoryKind?: CategoryKind
): ReplayStats {
  const k = norm(keyword);
  let affected = 0;
  let newlyCorrect = 0;
  let newlyWrong = 0;
  const wrongTxnIds: string[] = [];

  for (const t of txns) {
    if (t.status !== 'confirmed' || t.direction === 'transfer') continue;
    if (categoryKind && t.direction !== categoryKind) continue;
    if (!exactIncludesKeyword(norm(txnText(t)), k)) continue;

    affected += 1;
    if (t.categoryId === targetCategoryId) {
      newlyCorrect += 1;
    } else {
      newlyWrong += 1;
      wrongTxnIds.push(t.id);
    }
  }

  return { affected, newlyCorrect, newlyWrong, wrongTxnIds };
}

/** 账户规则回放验证：只统计已有账户归属的已确认非互转账目 */
export function replayAccount(
  keyword: string,
  targetAccountId: string,
  txns: Txn[]
): ReplayStats {
  const k = norm(keyword);
  let affected = 0;
  let newlyCorrect = 0;
  let newlyWrong = 0;
  const wrongTxnIds: string[] = [];

  for (const t of txns) {
    if (t.status !== 'confirmed' || t.direction === 'transfer' || !t.accountId) continue;
    if (!exactIncludesKeyword(norm(txnText(t)), k)) continue;

    affected += 1;
    if (t.accountId === targetAccountId) {
      newlyCorrect += 1;
    } else {
      newlyWrong += 1;
      wrongTxnIds.push(t.id);
    }
  }

  return { affected, newlyCorrect, newlyWrong, wrongTxnIds };
}

/** 字符二元组相似度，替代 embedding 当「语义票」 */
export function similarity(a: string, b: string): number {
  const grams = (s: string) => {
    const chars = [...norm(s)];
    const set = new Set<string>();
    for (let i = 0; i < chars.length - 1; i++) set.add(chars[i] + chars[i + 1]);
    if (chars.length === 1) set.add(chars[0]);
    return set;
  };
  const A = grams(a);
  const B = grams(b);
  if (A.size === 0 || B.size === 0) return 0;
  let hit = 0;
  for (const g of A) if (B.has(g)) hit += 1;
  return hit / Math.max(A.size, B.size);
}

/** 统计票：覆盖率 × 精度 × 专有度（按收支体系隔离，排除互转） */
export function statScore(
  keyword: string,
  targetCategoryId: string,
  txns: Txn[],
  categoryKind?: CategoryKind
): { score: number; hits: number; precision: number; merchants: number } {
  const k = norm(keyword);
  // 统计时把「自动识别的原文」也算进来，否则只在原文里出现的词永远得不到票
  const matched = txns.filter(
    (t) =>
      t.status === 'confirmed' &&
      t.direction !== 'transfer' &&
      (!categoryKind || t.direction === categoryKind) &&
      exactIncludesKeyword(norm(txnText(t)), k)
  );

  if (matched.length === 0) {
    return { score: 0, hits: 0, precision: 0, merchants: 0 };
  }

  const hits = matched.length;
  const correct = matched.filter((t) => t.categoryId === targetCategoryId).length;
  const precision = correct / hits;
  const merchants = new Set(matched.map((t) => norm(t.merchant))).size;

  const coverage = Math.min(hits / 5, 1);
  const specificity = 1 / merchants;

  return { score: coverage * precision * specificity, hits, precision, merchants };
}
