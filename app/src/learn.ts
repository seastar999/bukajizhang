import {
  AppState,
  Category,
  CategoryKind,
  Proposal,
  Rule,
  Txn,
  uid,
} from './types';
import {
  exactIncludesKeyword,
  extractCandidates,
  norm,
  replay,
  similarity,
  statScore,
  txnText,
} from './engine';

/**
 * 学习链路（链路二）。
 *
 * 用户改了一次分类之后，系统尝试从中提炼一条规则。
 * 全程确定性 + 统计，不调用模型；提不出来就明确说「学不会」。
 *
 * 铁律：系统永远不直接写规则库，只产生冻结的提案，由用户批准。
 */

export type CorrectionInput = {
  /** 被改的那笔账（改后状态） */
  txn: Txn;
  /** 改的是什么 */
  field: 'category' | 'account';
  /** 改完之后的目标 id */
  targetId: string;
  /** 改之前命中的规则（可能没有） */
  matchedRuleId?: string;
};

export type LearnOutcome =
  | { ok: true; proposal: Proposal }
  | { ok: false; reason: 'no-candidate' | 'would-hurt' | 'no-evidence' };

function categoryName(state: AppState, id: string): string {
  const c = state.categories.find((x) => x.id === id);
  return c ? (c.parentId ? c.name : c.name) : '未知分类';
}

function accountName(state: AppState, id: string): string {
  return state.accounts.find((x) => x.id === id)?.name ?? '未知账户';
}

/** 已经有一条同样的规则了吗 */
function alreadyCovered(
  state: AppState,
  field: 'category' | 'account',
  keyword: string,
  targetId: string
): boolean {
  const k = keyword.toLowerCase();
  const targetKind =
    field === 'category'
      ? state.categories.find((c) => c.id === targetId)?.kind
      : undefined;

  const covered = state.rules.filter(
    (r) =>
      r.enabled &&
      r.kind === field &&
      r.targetId === targetId &&
      r.keyword.toLowerCase() === k
  );
  if (covered.length === 0) return false;

  // 同一个关键词如果还有一条优先级更高的规则指向别的分类，
  // 实际命中会是那条旧规则，这次纠正应该迁移，而不是认为“已经覆盖”。
  const conflicts = state.rules.filter((r) => {
    if (!r.enabled || r.kind !== field || !r.targetId || r.targetId === targetId) {
      return false;
    }
    if (r.keyword.toLowerCase() !== k) return false;
    if (field !== 'category') return true;
    return state.categories.find((c) => c.id === r.targetId)?.kind === targetKind;
  });
  if (conflicts.length === 0) return true;

  const targetPriority = Math.max(...covered.map((r) => r.priority ?? 0));
  const conflictPriority = Math.max(...conflicts.map((r) => r.priority ?? 0));
  return targetPriority > conflictPriority;
}

/**
 * 账单原文里的银行界面标签、广告词、通用兜底分类词与交易通道词，
 * 绝不能被自动学习提炼成规则关键词，也绝不能触发对全局兜底种子规则的“迁移”。
 */
export const LEARNING_STOP_WORDS = new Set([
  '订单金额', '交易成功', '支付成功', '付款成功', '交易失败',
  '支付时间', '付款方式', '商品说明', '支付奖励', '收单机构',
  '清算机构', '收款方全称', '账单详情', '全部账单', '账单管理',
  '账单分类', '查看购物详情', '立即领取', '请选择', '更多',
  '金额', '交易', '成功', '订单', '支付', '时间', '方式',
  '说明', '机构', '详情', '查看', '选择', '标签', '账单',
  '全部', '奖励', '领取', '立即', '服务费',
  // 招行 / 银行 / 支付宝 / 微信固定界面字段与通用兜底分类
  '其他收入', '其他支出', '其他款项', '其他', '未分类', '待分类',
  '所属账本', '不计入本月收支', '查看余额', '请登录', '余额',
  '记录点什么', '交易卡号', '交易时间', '付款账号', '收款账号',
  '付款银行', '收款银行', '银行交易类型', '交易类型', '交易摘要',
  '交易备注', '分类', '备注', '一卡通',
  // 银行/支付页营销广告词
  '现金红包', '支付红包', '达标领', '立减', '随机立减', '刷掌立减',
  '碰一下立减', '优惠券', '返现券', '笔笔返现', '满减', '优惠',
  // 通用交易通道 / 结算类型（误伤面极大）
  '代付', '银联代付', '代扣', '银联代扣', '中国银联', '中国银联成员机构',
  '成员机构', '银联', '网联', '快捷支付', '扫码付款', '二维码收款',
  '跨行转账', '转账', '收款', '付款', '消费', '支出', '收入',
]);

/** 不允许被自动迁移（modify）的通用兜底词 */
const GENERIC_FALLBACK_KEYWORDS = new Set([
  '其他收入', '其他支出', '其他款项', '其他', '消费', '收入', '支出',
  '红包', '现金红包', '代付', '银联代付', '转账', '收款', '付款',
]);

/** 剥离账单原文中的广告行、银行界面字段标签与通用兜底分类行，供本地学习与 AI 拓词共用 */
export function cleanRawTextForLearning(
  rawText?: string,
  field: 'category' | 'account' = 'category'
): string {
  if (!rawText) return '';
  const adOrUiLineRe =
    /达标领|至高\s*\d|最高可?领|满\s*\d+\s*减|现金红包|支付红包|优惠券|返现券|刷掌立减|碰一下立减|随机立减|笔笔返现|免单奖励|刮现金|恢复可用额度|特价外卖|人喜欢|中国银联成员机构|银联代付|网联清算|不计入本月收支|查看余额|请登录|记录点什么|请选择/;
  const noiseFieldRe =
    field === 'account'
      ? /^(?:分类|账单分类|所属账本|不计入本月收支|交易时间|支付时间|付款时间|创建时间|交易单号|订单号|商户单号|商家订单号|流水号|经营单号|当前状态|交易状态|可用余额|账户余额|余额)\s*[:：]?/
      : /^(?:分类|账单分类|所属账本|不计入本月收支|银行交易类型|交易类型|付款账号|收款账号|对方账号|交易卡号|交易时间|支付时间|付款时间|创建时间|付款银行|收款银行|清算机构|收单机构|受理服务机构|交易单号|订单号|商户单号|商家订单号|流水号|经营单号|当前状态|交易状态|可用余额|账户余额|余额)\s*[:：]?/;
  const bareLabelRe = /^(?:备注|其他收入|其他支出|其他款项|交易详情|账单详情|动账详情|全部账单|已完成|交易成功|支付成功|收款成功)\s*[:：]?$/;

  return rawText
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => {
      if (!l) return false;
      if (adOrUiLineRe.test(l)) return false;
      if (noiseFieldRe.test(l)) return false;
      if (bareLabelRe.test(l)) return false;
      return true;
    })
    .join('\n');
}

export function proposeFromCorrection(
  state: AppState,
  input: CorrectionInput
): LearnOutcome {
  const { txn, field, targetId } = input;

  // 词典 = 规则关键词 + 分类词典 + 账户名，切词时优先认这些
  const known = [
    ...state.rules.filter((r) => r.enabled).map((r) => r.keyword),
    ...state.categories.flatMap((c) => c.keywords ?? []),
    ...state.accounts.map((a) => a.name),
  ];

  // 有自动识别的原文时，先按学习字段类型剥离银行界面字段与广告行，再结合商户名提取候选
  const cleanedRaw = cleanRawTextForLearning(txn.rawText, field);
  const contextText = cleanedRaw ? `${txn.merchant}\n${cleanedRaw}` : txn.merchant;
  const rawCandidates = extractCandidates(contextText, 8, known);

  // 原文里出现过、且词典里认得的词，也要进候选（仅在去噪后的有效正文里匹配，杜绝广告词/界面标签混入）
  if (cleanedRaw) {
    const rawLower = norm(cleanedRaw);
    for (const k of known) {
      const low = k.toLowerCase();
      if (
        low.length >= 2 &&
        !LEARNING_STOP_WORDS.has(low) &&
        rawLower.includes(norm(k)) &&
        !rawCandidates.includes(k)
      ) {
        rawCandidates.push(k);
      }
    }
  }

  const merchantLower = txn.merchant.toLowerCase();
  const knownLower = new Set(known.map((k) => k.toLowerCase()));

  const candidates = rawCandidates.filter((c) => {
    const low = c.toLowerCase();
    if (LEARNING_STOP_WORDS.has(low)) return false;
    // 商户名里有的词，永远可以学
    if (merchantLower.includes(low)) return true;
    // 词典里认得的词（包括账户名），可以学
    if (knownLower.has(low)) return true;
    // 只在原文里出现、词典又没收录的，要求至少 3 个字，避免学到「金额」这种碎片
    return c.length >= 3;
  });
  if (candidates.length === 0) return { ok: false, reason: 'no-candidate' };

  const confirmed = state.txns.filter((t) => t.status === 'confirmed' || t.id === txn.id);

  type Scored = {
    keyword: string;
    stat: number;
    sim: number;
    hits: number;
    mixed: number;
    fromMerchant: boolean;
  };

  const scored: Scored[] = [];

  for (const cand of candidates) {
    if (cand.length < 2) continue;
    if (alreadyCovered(state, field, cand, targetId)) continue;
    const fromMerchant = merchantLower.includes(cand.toLowerCase());

    if (field === 'category') {
      const target = state.categories.find((c) => c.id === targetId);
      const st = statScore(cand, targetId, confirmed, target?.kind);
      const sim = target ? similarity(cand, target.name) : 0;

      // 第一次纠正也要能提案：只要这笔（已 confirmed）里出现过就给一张基础票
      // 同时检查 merchant 与 rawText，避免仅来自原文的首次候选被直接过滤
      const candLow = norm(cand);
      const direct = confirmed.filter(
        (x) =>
          x.direction !== 'transfer' &&
          (!target?.kind || x.direction === target.kind) &&
          x.categoryId === targetId &&
          exactIncludesKeyword(norm(txnText(x)), candLow)
      ).length;

      // 统计票 > 0.4 算强票；证据不足时用「直接命中」兜底
      const statVote =
        st.score > 0.4 ? st.score : direct > 0 ? 0.45 + Math.min(direct, 5) * 0.06 : 0;
      const simVote = sim > 0.35 ? sim : 0;

      if (statVote > 0 || simVote > 0) {
        scored.push({
          keyword: cand,
          stat: statVote,
          sim: simVote,
          hits: st.hits,
          mixed: Math.round((1 - st.precision) * st.hits),
          fromMerchant,
        });
      }
    } else {
      // 账户规则：同时在 merchant + rawText 中按边界匹配，并统计冲突账户数
      const candNorm = norm(cand);
      let hits = 0;
      let otherHits = 0;
      for (const t of confirmed) {
        if (t.direction === 'transfer' || !t.accountId) continue;
        if (!exactIncludesKeyword(norm(txnText(t)), candNorm)) continue;
        if (t.accountId === targetId) hits += 1;
        else otherHits += 1;
      }
      if (hits > 0 && otherHits === 0) {
        scored.push({ keyword: cand, stat: hits / 5, sim: 0, hits, mixed: 0, fromMerchant });
      }
    }
  }

  if (scored.length === 0) return { ok: false, reason: 'no-evidence' };

  // 综合排序：优先来自商户名本身的词，其次统计票 + 语义票，同分优先更长的具体词
  scored.sort(
    (a, b) =>
      b.stat + b.sim + (b.fromMerchant ? 0.35 : 0) - (a.stat + a.sim + (a.fromMerchant ? 0.35 : 0)) ||
      b.keyword.length - a.keyword.length ||
      b.hits - a.hits
  );
  const best = scored[0];

  // 如果这个词本身已经有一条指向别的同类型分类/账户的规则，才考虑迁移旧规则；
  // 若旧命中规则是通用兜底种子词（如「其他收入」）或并不在当前商户名中，应新增商户特例规则，绝不误迁移旧规则。
  const targetKind = state.categories.find((c) => c.id === targetId)?.kind;
  const rawMatched = input.matchedRuleId
    ? state.rules.find((r) => r.id === input.matchedRuleId)
    : undefined;
  const matchedKwLow = (rawMatched?.keyword ?? '').trim().toLowerCase();
  const matchedIsGenericOrUnrelatedSeed =
    Boolean(rawMatched) &&
    (GENERIC_FALLBACK_KEYWORDS.has(matchedKwLow) ||
      LEARNING_STOP_WORDS.has(matchedKwLow) ||
      (rawMatched!.provenance === 'seed' &&
        !merchantLower.includes(matchedKwLow) &&
        best.keyword.toLowerCase() !== matchedKwLow));
  const matched =
    rawMatched &&
    !matchedIsGenericOrUnrelatedSeed &&
    rawMatched.kind === field &&
    (field !== 'category' ||
      !targetKind ||
      state.categories.find((c) => c.id === rawMatched.targetId)?.kind === targetKind)
      ? rawMatched
      : undefined;
  const sameKeyword = state.rules
    .filter(
      (r) => {
        if (!r.enabled || r.kind !== field || !r.targetId || r.targetId === targetId) {
          return false;
        }
        const rk = (r.keyword ?? '').toLowerCase();
        if (rk !== best.keyword.toLowerCase()) return false;
        if (GENERIC_FALLBACK_KEYWORDS.has(rk)) return false;
        if (field !== 'category') return true;
        return state.categories.find((c) => c.id === r.targetId)?.kind === targetKind;
      }
    )
    .sort((a, b) => b.priority - a.priority)[0];
  const ruleToModify =
    sameKeyword ??
    (matched && matched.targetId && matched.targetId !== targetId ? matched : undefined);

  // 回放验证：会误伤就宁可学不会
  if (field === 'category') {
    // 多给几个候选：整句商户名优先，其次是 best.keyword、去噪原文里命中的合法词典词
    const ctxNorm = norm(contextText);
    const optionList: Array<{
      keyword: string;
      hits: number;
      affected: number;
      newlyCorrect: number;
      newlyWrong: number;
    }> = [];
    const seenOption = new Set<string>();

    const tryAddOption = (raw: string) => {
      const kw = (raw ?? '').trim();
      if (kw.length < 2) return;
      const low = kw.toLowerCase();
      if (LEARNING_STOP_WORDS.has(low)) return;
      if (seenOption.has(low)) return;
      if (!exactIncludesKeyword(ctxNorm, norm(kw))) return;
      if (alreadyCovered(state, 'category', kw, targetId)) return;
      const r = replay(kw, targetId, state.txns, targetKind);
      if (r.newlyWrong > 0 || r.newlyCorrect === 0) return;
      seenOption.add(low);
      optionList.push({
        keyword: kw,
        hits: r.affected,
        affected: r.affected,
        newlyCorrect: r.newlyCorrect,
        newlyWrong: 0,
      });
    };

    // ① 整句商户名（最具体）
    tryAddOption(txn.merchant);
    // ② 最优统计候选
    tryAddOption(best.keyword);
    // ③ 去噪上下文里能匹配的合法词典词，长的优先（考试报名 > 报名）
    const knownSorted = [...known].sort((a, b) => b.length - a.length);
    for (const k of knownSorted) {
      if (optionList.length >= 3) break;
      tryAddOption(k);
    }
    // ④ 评分靠前的其它候选
    for (const s2 of scored) {
      if (optionList.length >= 3) break;
      tryAddOption(s2.keyword);
    }

    const categoryOptions = optionList.slice(0, 3);
    // 提案主词与 options[0] 保持语义一致，避免标题说 A 词、默认勾选 B 词
    const primaryKeyword = categoryOptions[0]?.keyword ?? best.keyword;
    const primaryLow = primaryKeyword.toLowerCase();
    const sameKeywordForPrimary = !GENERIC_FALLBACK_KEYWORDS.has(primaryLow)
      ? state.rules
          .filter((r) => {
            if (!r.enabled || r.kind !== 'category' || !r.targetId || r.targetId === targetId) {
              return false;
            }
            if ((r.keyword ?? '').toLowerCase() !== primaryLow) return false;
            return state.categories.find((c) => c.id === r.targetId)?.kind === targetKind;
          })
          .sort((a, b) => b.priority - a.priority)[0]
      : undefined;
    const effectiveRuleToModify =
      sameKeywordForPrimary ??
      (ruleToModify &&
      (ruleToModify.keyword.toLowerCase() === primaryLow ||
        (ruleToModify.provenance !== 'seed' &&
          (ruleToModify.keyword.toLowerCase().includes(primaryLow) ||
            primaryLow.includes(ruleToModify.keyword.toLowerCase()))))
        ? ruleToModify
        : undefined);
    const rp = replay(primaryKeyword, targetId, state.txns, targetKind);
    // 第一次纠正时仍然保护历史；已经确认过的账目再改一次，
    // 说明用户是在修正之前的学习结果，以这次为准，不再直接拦掉。
    if (rp.newlyWrong > 0 && txn.status !== 'confirmed') {
      return { ok: false, reason: 'would-hurt' };
    }

    const primaryStat =
      primaryLow === best.keyword.toLowerCase()
        ? { hits: best.hits, mixed: best.mixed, stat: best.stat }
        : (() => {
            const stP = statScore(primaryKeyword, targetId, confirmed, targetKind);
            return {
              hits: stP.hits,
              mixed: Math.round((1 - stP.precision) * stP.hits),
              stat: stP.score,
            };
          })();

    const directBest = confirmed.filter(
      (x) =>
        x.categoryId === targetId &&
        exactIncludesKeyword(norm(txnText(x)), norm(primaryKeyword))
    ).length;

    const confidence: Proposal['confidence'] =
      primaryStat.hits >= 3 && primaryStat.stat > 0.4
        ? 'high'
        : primaryStat.hits >= 2 || directBest >= 2
          ? 'medium'
          : 'low';

    const thinking: string[] = [
      `从「${txn.merchant}」里切出候选：${candidates.slice(0, 4).join('、')}`,
      `「${primaryKeyword}」在你确认过的账目里出现 ${Math.max(primaryStat.hits, directBest)} 次${
        primaryStat.mixed > 0 ? `，其中 ${primaryStat.mixed} 次归了别的分类` : '，全部同一个分类'
      }`,
      `回放全量账目：影响 ${rp.affected} 笔，${rp.newlyCorrect} 笔会变对，${rp.newlyWrong} 笔会变错`,
      rp.newlyWrong === 0
        ? `结论：不会制造新错误 → 建议「含「${primaryKeyword}」→ ${categoryName(state, targetId)}」`
        : txn.status === 'confirmed'
          ? '结论：这是对已确认账目的再次纠正，以本次为准 → 建议更新规则'
          : '结论：会误伤历史账目 → 暂不建议',
    ];

    const fromTargetName = effectiveRuleToModify
      ? effectiveRuleToModify.targetId
        ? categoryName(state, effectiveRuleToModify.targetId)
        : effectiveRuleToModify.targetName
      : undefined;

    return {
      ok: true,
      proposal: {
        id: uid(),
        op: effectiveRuleToModify ? 'modify' : 'new',
        kind: 'category',
        keyword: primaryKeyword,
        targetId,
        targetName: categoryName(state, targetId),
        ruleId: effectiveRuleToModify?.id,
        fromKeyword: effectiveRuleToModify?.keyword,
        fromTargetName,
        affected: rp.affected,
        newlyCorrect: rp.newlyCorrect,
        newlyWrong: rp.newlyWrong,
        evidenceTxnIds: confirmed
          .filter(
            (t) =>
              t.direction !== 'transfer' &&
              exactIncludesKeyword(norm(txnText(t)), norm(primaryKeyword))
          )
          .slice(0, 10)
          .map((t) => t.id),
        confidence,
        thinking,
        options:
          categoryOptions.length > 0
            ? categoryOptions.map((o) => ({ ...o, source: 'local' as const }))
            : undefined,
        reasonText: effectiveRuleToModify
          ? `把已有「${effectiveRuleToModify.keyword}」规则从「${fromTargetName ?? '原分类'}」迁移到「${categoryName(state, targetId)}」`
          : `名字里含「${primaryKeyword}」的都归到 ${categoryName(state, targetId)}`,
        createdAt: Date.now(),
        status: 'pending',
      },
    };
  }

  const fromAccName = ruleToModify
    ? ruleToModify.targetId
      ? accountName(state, ruleToModify.targetId)
      : ruleToModify.targetName
    : undefined;

  return {
    ok: true,
    proposal: {
      id: uid(),
      op: ruleToModify ? 'modify' : 'new',
      kind: 'account',
      keyword: best.keyword,
      targetId,
      targetName: accountName(state, targetId),
      ruleId: ruleToModify?.id,
      fromKeyword: ruleToModify?.keyword,
      fromTargetName: fromAccName,
      affected: best.hits,
      newlyCorrect: best.hits,
      newlyWrong: 0,
      evidenceTxnIds: confirmed
        .filter(
          (t) =>
            t.direction !== 'transfer' &&
            t.accountId === targetId &&
            exactIncludesKeyword(norm(txnText(t)), norm(best.keyword))
        )
        .slice(0, 10)
        .map((t) => t.id),
      confidence: best.hits >= 3 ? 'medium' : 'low',
      thinking: [
        `从「${txn.merchant}」里切出候选：${candidates.slice(0, 4).join('、')}`,
        `「${best.keyword}」在「${accountName(state, targetId)}」的已确认账目里出现 ${best.hits} 次`,
        `结论：建议「含「${best.keyword}」→ ${accountName(state, targetId)}」`,
      ],
      options: scored.slice(0, 3).map((s2) => ({
        keyword: s2.keyword,
        hits: s2.hits,
        affected: s2.hits,
        newlyCorrect: s2.hits,
        newlyWrong: 0,
        source: 'local' as const,
      })),
      reasonText: ruleToModify
        ? `把已有「${ruleToModify.keyword}」从「${fromAccName ?? '原账户'}」迁移到「${accountName(state, targetId)}」`
        : `文字里含「${best.keyword}」时默认用 ${accountName(state, targetId)} 付款`,
      createdAt: Date.now(),
      status: 'pending',
    },
  };
}

/** 把提案变成真正的规则 */
export function ruleFromProposal(p: Proposal): Omit<Rule, 'id' | 'createdAt'> {
  return {
    keyword: p.keyword,
    targetId: p.targetId,
    kind: p.kind,
    priority: 95,
    enabled: true,
    provenance: 'synthesized',
  };
}

/** 重分类：只动 auto / pending，confirmed 永不覆盖，且跳过互转与跨收支方向 */
export function reclassifyWithRule(
  txns: Txn[],
  rule: Pick<Rule, 'keyword' | 'kind' | 'targetId'> & { id?: string },
  options?: { categoryKind?: CategoryKind }
): {
  txns: Txn[];
  changed: number;
  movedAccountTxns: Array<{ before: Txn; after: Txn }>;
} {
  const k = norm(rule.keyword);
  if (!k || !rule.targetId) {
    return { txns, changed: 0, movedAccountTxns: [] };
  }

  let changed = 0;
  const movedAccountTxns: Array<{ before: Txn; after: Txn }> = [];

  const next = txns.map((t) => {
    if (t.status === 'confirmed' || t.direction === 'transfer') return t;
    if (
      rule.kind === 'category' &&
      options?.categoryKind &&
      t.direction !== options.categoryKind
    ) {
      return t;
    }
    if (!exactIncludesKeyword(norm(txnText(t)), k)) return t;

    const fieldId = rule.kind === 'category' ? t.categoryId : t.accountId;
    const target = rule.targetId;
    if (fieldId === target) return t;

    changed += 1;
    if (rule.kind === 'category') {
      return {
        ...t,
        categoryId: target,
        ...(rule.id ? { matchedRuleId: rule.id } : {}),
        status: 'auto' as const,
      };
    }
    const after: Txn = {
      ...t,
      accountId: target,
      // 尚未归类时不要误将 pending 改成 auto，避免漏出待分类列表
      status: t.categoryId ? ('auto' as const) : t.status,
    };
    movedAccountTxns.push({ before: t, after });
    return after;
  });

  return { txns: next, changed, movedAccountTxns };
}

/** 给一条账目找「最像的已有分类」，用于提示 */
export function suggestCategory(
  merchant: string,
  categories: Category[],
  kind: 'expense' | 'income'
): Category | undefined {
  const leaves = categories.filter((c) => c.parentId && c.enabled && c.kind === kind);
  let best: Category | undefined;
  let bestScore = 0;
  for (const c of leaves) {
    const s = similarity(merchant, c.name);
    if (s > bestScore) {
      bestScore = s;
      best = c;
    }
  }
  return bestScore > 0.3 ? best : undefined;
}
