import { exactIncludesKeyword, norm, similarity } from '../engine';
import { maskSensitiveText } from '../parseRules';
import type { Account, Category, CategoryKind, Rule, Txn } from '../types';
import { completeStructuredJson, getLocalLlmStatus } from './localLlm';

export type SmartClassifySuggestion = {
  txnId: string;
  merchant: string;
  amount: number;
  direction: CategoryKind;
  date: number;
  categoryId: string;
  categoryName: string;
  categoryPath: string;
  reason: string;
  source: 'ai' | 'history' | 'keyword';
  /** 是否适合顺便沉淀一条关键词规则 */
  canCreateRule: boolean;
};

export type CategoryHint = {
  categoryId: string;
  categoryName: string;
  categoryPath: string;
  reason: string;
  source: 'ai' | 'history' | 'keyword';
};

export type RuleConflictItem = {
  id: string;
  kind: 'category' | 'account';
  keyword: string;
  ruleIds: string[];
  targetNames: string[];
  type: 'conflict' | 'duplicate';
};

const STOP_MERCHANTS = new Set([
  '消费',
  '付款',
  '支付',
  '转账',
  '红包',
  '收款',
  '收入',
  '支出',
  '订单',
  '账单',
  '商品',
  '服务',
  '其他',
  '未知',
  '扫码付款',
  '二维码收款',
]);

export function formatCategoryPath(
  catId: string | undefined,
  catById: Map<string, Category>
): string {
  if (!catId) return '待分类';
  const c = catById.get(catId);
  if (!c) return '待分类';
  const parent = c.parentId ? catById.get(c.parentId) : undefined;
  return parent ? `${parent.name} · ${c.name}` : c.name;
}

/**
 * 将模型返回的分类名称严格映射到真实存在的启用分类（绝不跨收支方向）。
 */
export function resolveCategoryByName(
  rawName: string | undefined,
  kind: CategoryKind,
  categories: Category[]
): Category | undefined {
  const clean = (rawName ?? '').trim();
  if (!clean) return undefined;
  const parts = clean
    .split(/[·/／\-—>\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const pool = categories
    .filter((c) => c.kind === kind && c.enabled)
    .sort((a, b) => b.name.length - a.name.length);

  return (
    pool.find((c) => !!c.parentId && (c.name === clean || parts.includes(c.name))) ??
    pool.find((c) => !!c.parentId && clean.includes(c.name)) ??
    pool.find((c) => !c.parentId && (c.name === clean || parts.includes(c.name))) ??
    pool.find((c) => !!c.parentId && clean.length >= 2 && c.name.includes(clean)) ??
    pool.find((c) => clean.includes(c.name))
  );
}

/**
 * 确定性本地预判：先查同方向历史已分类记录，再查分类内置关键词与名称相似度。
 * 不消耗任何模型算力，可单独在无离线模型时兜底生效。
 */
export function inferCategoryLocally(params: {
  merchant: string;
  rawText?: string;
  direction: CategoryKind;
  categories: Category[];
  historyTxns: Txn[];
}): CategoryHint | null {
  const { merchant, rawText, direction, categories, historyTxns } = params;
  const cleanMerch = (merchant ?? '').trim();
  if (cleanMerch.length < 2 && !(rawText && rawText.trim().length >= 2)) return null;

  const catById = new Map(categories.map((c) => [c.id, c]));
  const merchLow = norm(cleanMerch);
  const ctxNorm = norm(`${cleanMerch} ${rawText ?? ''}`);

  // 1) 同商户历史已分类高频投票（精确优先，其次长子串）
  if (cleanMerch.length >= 2 && !STOP_MERCHANTS.has(cleanMerch)) {
    const votes = new Map<string, number>();
    for (const h of historyTxns) {
      if (h.direction !== direction || !h.categoryId) continue;
      const cat = catById.get(h.categoryId);
      if (!cat || !cat.enabled || cat.kind !== direction) continue;
      const hm = norm(h.merchant);
      if (!hm || hm.length < 2) continue;
      if (hm === merchLow) {
        votes.set(cat.id, (votes.get(cat.id) ?? 0) + 3);
      } else if (
        merchLow.length >= 3 &&
        hm.length >= 3 &&
        (hm.includes(merchLow) || merchLow.includes(hm))
      ) {
        votes.set(cat.id, (votes.get(cat.id) ?? 0) + 1);
      }
    }
    const sortedVotes = [...votes.entries()].sort((a, b) => b[1] - a[1]);
    if (sortedVotes.length > 0 && sortedVotes[0][1] >= 2) {
      const [bestId, bestScore] = sortedVotes[0];
      const secondScore = sortedVotes[1]?.[1] ?? 0;
      if (bestScore >= secondScore * 2) {
        const c = catById.get(bestId)!;
        return {
          categoryId: c.id,
          categoryName: c.name,
          categoryPath: formatCategoryPath(c.id, catById),
          reason: '与历史同类消费一致',
          source: 'history',
        };
      }
    }
  }

  // 2) 分类词典关键词 + 名称语义相似度匹配
  const candidates = categories.filter((c) => c.kind === direction && c.enabled && !!c.parentId);
  let bestCat: Category | undefined;
  let bestScore = 0;
  let bestReason = '';

  for (const c of candidates) {
    for (const kw of c.keywords ?? []) {
      const k = kw.trim();
      if (k.length < 2) continue;
      if (exactIncludesKeyword(ctxNorm, norm(k))) {
        const sc = 0.7 + Math.min(0.25, k.length * 0.04);
        if (sc > bestScore) {
          bestScore = sc;
          bestCat = c;
          bestReason = `包含关键词「${k}」`;
        }
      }
    }
    if (cleanMerch.length >= 2) {
      const sim = similarity(cleanMerch, c.name);
      if (sim >= 0.55 && sim > bestScore) {
        bestScore = sim;
        bestCat = c;
        bestReason = `语义接近「${c.name}」`;
      }
    }
  }

  if (bestCat && bestScore >= 0.55) {
    return {
      categoryId: bestCat.id,
      categoryName: bestCat.name,
      categoryPath: formatCategoryPath(bestCat.id, catById),
      reason: bestReason,
      source: 'keyword',
    };
  }

  return null;
}

const BATCH_CLASSIFY_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          idx: { type: 'number' },
          categoryName: { type: 'string' },
          reason: { type: 'string' },
        },
        required: ['idx', 'categoryName', 'reason'],
        additionalProperties: false,
      },
    },
  },
  required: ['items'],
  additionalProperties: false,
};

/**
 * 批量智能归类待分类账单（最多 8 笔）：
 * 先走本地历史习惯与词典零延迟秒判，剩余交由端侧离线模型批量 JSON 推断，严格映射白名单分类。
 */
export async function batchClassifyTxnsWithAi(params: {
  targets: Txn[];
  historyTxns: Txn[];
  categories: Category[];
  rules: Rule[];
  allowLlm?: boolean;
  signal?: { cancelled: boolean };
}): Promise<{
  suggestions: SmartClassifySuggestion[];
  usedLlm: boolean;
  llmError?: string;
}> {
  const { targets, historyTxns, categories, rules, allowLlm = true, signal } = params;
  const catById = new Map(categories.map((c) => [c.id, c]));
  const eligible = targets
    .filter((t) => t.direction !== 'transfer' && !t.categoryId)
    .slice(0, 8);

  if (eligible.length === 0) {
    return { suggestions: [], usedLlm: false };
  }

  const activeRuleKws = new Set(
    rules.filter((r) => r.enabled && r.kind === 'category').map((r) => norm(r.keyword))
  );
  const canLearnMerchant = (m: string) => {
    const clean = m.trim();
    if (clean.length < 2 || STOP_MERCHANTS.has(clean)) return false;
    const low = norm(clean);
    for (const kw of activeRuleKws) {
      if (kw.length >= 2 && low.includes(kw)) return false;
    }
    return true;
  };

  const results = new Map<string, SmartClassifySuggestion>();
  const unresolved: Txn[] = [];

  for (const txn of eligible) {
    const dir: CategoryKind = txn.direction === 'income' ? 'income' : 'expense';
    const local = inferCategoryLocally({
      merchant: txn.merchant,
      rawText: txn.rawText,
      direction: dir,
      categories,
      historyTxns,
    });
    if (local) {
      results.set(txn.id, {
        txnId: txn.id,
        merchant: txn.merchant,
        amount: txn.amount,
        direction: dir,
        date: txn.date,
        categoryId: local.categoryId,
        categoryName: local.categoryName,
        categoryPath: local.categoryPath,
        reason: local.reason,
        source: local.source,
        canCreateRule: canLearnMerchant(txn.merchant),
      });
    } else {
      unresolved.push(txn);
    }
  }

  if (unresolved.length === 0 || !allowLlm) {
    return {
      suggestions: eligible
        .map((t) => results.get(t.id))
        .filter((x): x is SmartClassifySuggestion => Boolean(x)),
      usedLlm: false,
    };
  }

  const st = await getLocalLlmStatus().catch(() => ({
    engineAvailable: false,
    modelBundled: false,
  }));
  if (signal?.cancelled) {
    return { suggestions: [], usedLlm: false };
  }
  if (!st.engineAvailable || !st.modelBundled) {
    return {
      suggestions: eligible
        .map((t) => results.get(t.id))
        .filter((x): x is SmartClassifySuggestion => Boolean(x)),
      usedLlm: false,
      llmError: '未下载离线模型，已仅按本地历史习惯推断',
    };
  }

  const needExpense = unresolved.some((t) => t.direction === 'expense');
  const needIncome = unresolved.some((t) => t.direction === 'income');
  const expCats = needExpense
    ? categories
        .filter((c) => c.kind === 'expense' && !!c.parentId && c.enabled)
        .map((c) => c.name)
        .slice(0, 64)
        .join('、')
    : '';
  const incCats = needIncome
    ? categories
        .filter((c) => c.kind === 'income' && !!c.parentId && c.enabled)
        .map((c) => c.name)
        .slice(0, 24)
        .join('、')
    : '';

  const lines = unresolved.map((t, i) => {
    const rawClip = t.rawText ? ` | 原文:${maskSensitiveText(t.rawText).slice(0, 48)}` : '';
    const noteClip = t.note ? ` | 备注:${t.note.slice(0, 24)}` : '';
    return `[${i}] ${t.direction === 'income' ? '收入' : '支出'} ¥${t.amount.toFixed(2)} 商户:${t.merchant}${noteClip}${rawClip}`;
  });

  const res = await completeStructuredJson<{
    items: Array<{ idx: number; categoryName: string; reason: string }>;
  }>({
    system:
      '你是私人记账离线分类助手。根据每条账单的商户、金额和上下文，严格从提供的分类名中选出最准确的一项，只输出严格 JSON。',
    user: [
      expCats ? `可选支出分类：${expCats}` : '',
      incCats ? `可选收入分类：${incCats}` : '',
      '待分类账单：',
      ...lines,
      '请返回 items 数组，每项包含 idx（对应方括号编号）、categoryName（必须从上述分类名中选）和 reason（10字以内简短理由）。',
    ]
      .filter(Boolean)
      .join('\n'),
    schema: BATCH_CLASSIFY_SCHEMA,
    thinking: false,
    maxTokens: 320,
    temperature: 0.15,
    signal,
  });

  if (signal?.cancelled) {
    return { suggestions: [], usedLlm: true };
  }

  if (res.ok) {
    for (const item of res.data.items ?? []) {
      const idx = Math.round(Number(item.idx));
      if (!Number.isFinite(idx) || idx < 0 || idx >= unresolved.length) continue;
      const txn = unresolved[idx];
      if (!txn || results.has(txn.id)) continue;
      const dir: CategoryKind = txn.direction === 'income' ? 'income' : 'expense';
      const matched = resolveCategoryByName(item.categoryName, dir, categories);
      if (!matched) continue;
      results.set(txn.id, {
        txnId: txn.id,
        merchant: txn.merchant,
        amount: txn.amount,
        direction: dir,
        date: txn.date,
        categoryId: matched.id,
        categoryName: matched.name,
        categoryPath: formatCategoryPath(matched.id, catById),
        reason: (item.reason ?? '').trim().slice(0, 14) || '本地 AI 语义推断',
        source: 'ai',
        canCreateRule: canLearnMerchant(txn.merchant),
      });
    }
  }

  return {
    suggestions: eligible
      .map((t) => results.get(t.id))
      .filter((x): x is SmartClassifySuggestion => Boolean(x)),
    usedLlm: true,
    llmError: res.ok ? undefined : res.error,
  };
}

const SINGLE_HINT_SCHEMA = {
  type: 'object',
  properties: {
    categoryName: { type: 'string' },
    reason: { type: 'string' },
  },
  required: ['categoryName', 'reason'],
  additionalProperties: false,
};

/**
 * 记一笔「冷门消费 AI 轻推荐」：
 * 当本地规则未命中分类时静默推断 1 个最可能小类，不阻塞用户输入。
 */
export async function suggestCategoryHintWithAi(params: {
  merchant: string;
  rawText?: string;
  direction: CategoryKind;
  categories: Category[];
  historyTxns: Txn[];
  allowLlm?: boolean;
  signal?: { cancelled: boolean };
}): Promise<CategoryHint | null> {
  const { merchant, rawText, direction, categories, historyTxns, allowLlm = true, signal } = params;
  const local = inferCategoryLocally({
    merchant,
    rawText,
    direction,
    categories,
    historyTxns,
  });
  if (local) return local;
  if (!allowLlm) return null;

  const cleanText = `${merchant} ${rawText ?? ''}`.trim();
  if (cleanText.length < 2) return null;

  const st = await getLocalLlmStatus().catch(() => ({
    engineAvailable: false,
    modelBundled: false,
  }));
  if (signal?.cancelled || !st.engineAvailable || !st.modelBundled) return null;

  const catNames = categories
    .filter((c) => c.kind === direction && !!c.parentId && c.enabled)
    .map((c) => c.name)
    .slice(0, 64)
    .join('、');
  if (!catNames) return null;

  const res = await completeStructuredJson<{ categoryName: string; reason: string }>({
    system:
      '你是离线记账分类助手。请从给定分类名中选出最匹配该消费的一类，只输出严格 JSON。',
    user: [
      `收支方向：${direction === 'income' ? '收入' : '支出'}`,
      `消费描述：${maskSensitiveText(cleanText).slice(0, 120)}`,
      `可选分类：${catNames}`,
      '请输出 categoryName（严格从可选分类选）和 reason（8字以内）。',
    ].join('\n'),
    schema: SINGLE_HINT_SCHEMA,
    thinking: false,
    maxTokens: 90,
    temperature: 0.15,
    signal,
  });

  if (signal?.cancelled || !res.ok) return null;
  const matched = resolveCategoryByName(res.data.categoryName, direction, categories);
  if (!matched) return null;

  const catById = new Map(categories.map((c) => [c.id, c]));
  return {
    categoryId: matched.id,
    categoryName: matched.name,
    categoryPath: formatCategoryPath(matched.id, catById),
    reason: (res.data.reason ?? '').trim().slice(0, 12) || 'AI 语义猜测',
    source: 'ai',
  };
}

/**
 * 扫描启用规则中的潜在冲突（同关键词同方向指向不同目标）与重复规则。
 */
export function findRuleConflicts(
  rules: Rule[],
  categories: Category[],
  accounts: Account[]
): RuleConflictItem[] {
  const catById = new Map(categories.map((c) => [c.id, c]));
  const accById = new Map(accounts.map((a) => [a.id, a]));
  const buckets = new Map<string, Rule[]>();

  for (const r of rules) {
    if (!r.enabled || !r.keyword?.trim()) continue;
    const kw = r.keyword.trim().toLowerCase();
    const catKind =
      r.kind === 'category' ? (catById.get(r.targetId ?? '')?.kind ?? 'expense') : 'account';
    const key = `${r.kind}|${catKind}|${kw}`;
    const list = buckets.get(key) ?? [];
    list.push(r);
    buckets.set(key, list);
  }

  const out: RuleConflictItem[] = [];
  for (const [key, list] of buckets.entries()) {
    if (list.length < 2) continue;
    // 只关心涉及至少一条非种子规则（已学习或用户自定义）的冲突/重复
    if (!list.some((r) => r.provenance !== 'seed')) continue;
    const targetIds = new Set(list.map((r) => r.targetId ?? ''));
    const kind = list[0].kind;
    const targetNames = [...targetIds].map((tid) => {
      if (kind === 'account') return accById.get(tid)?.name ?? '未知账户';
      return formatCategoryPath(tid, catById);
    });
    out.push({
      id: key,
      kind,
      keyword: list[0].keyword.trim(),
      ruleIds: list.map((r) => r.id),
      targetNames,
      type: targetIds.size > 1 ? 'conflict' : 'duplicate',
    });
  }

  return out.sort((a, b) => (a.type === 'conflict' ? -1 : 1) - (b.type === 'conflict' ? -1 : 1));
}
