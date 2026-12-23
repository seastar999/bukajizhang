import { exactIncludesKeyword, norm, replay, replayAccount } from '../engine';
import { cleanRawTextForLearning, LEARNING_STOP_WORDS } from '../learn';
import { maskSensitiveText } from '../parseRules';
import { Category, CategoryKind, Proposal, Rule, RuleKind, Txn } from '../types';
import { completeStructuredJson } from './localLlm';

export type AiKeywordCandidate = {
  keyword: string;
  hits: number;
  affected: number;
  newlyCorrect: number;
  newlyWrong: number;
  source: 'ai';
  note?: string;
};

const KEYWORD_STOP = new Set([
  '微信支付',
  '支付宝',
  '余额宝',
  '零钱通',
  '付款方式',
  '交易成功',
  '支付成功',
  '商品说明',
  '账单详情',
  '消费',
  '付款',
  '支出',
  '收入',
  '转账',
  '订单',
  '代付',
  '银联代付',
  '代扣',
  '银联代扣',
  '中国银联',
  '成员机构',
  '其他收入',
  '其他支出',
  '现金红包',
  '支付红包',
  '交易类型',
  '银联',
]);

const SCHEMA = {
  type: 'object',
  properties: {
    candidates: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          keyword: { type: 'string' },
          reason: { type: 'string' },
        },
        required: ['keyword', 'reason'],
        additionalProperties: false,
      },
    },
  },
  required: ['candidates'],
  additionalProperties: false,
};

function sanitizeKeyword(raw: string): string {
  return (raw ?? '')
    .trim()
    .replace(/^[「"']+|[」"']+$/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, 18);
}

/**
 * 模块二：调用内置 Qwen3-4B（非思考模式）丰富规则候选关键词，
 * 所有候选词都经过本地 replay() 真实统计命中与冲突数后再返回给用户，绝不自动写入规则。
 */
export async function suggestKeywordsWithAi(params: {
  merchant: string;
  rawText?: string;
  kind: RuleKind;
  targetId: string;
  targetName: string;
  categoryKind?: CategoryKind;
  existingKeywords?: string[];
  txns: Txn[];
  rules: Rule[];
  categories: Category[];
}): Promise<{ ok: true; candidates: AiKeywordCandidate[] } | { ok: false; error: string }> {
  const {
    merchant,
    rawText,
    kind,
    targetId,
    targetName,
    categoryKind,
    existingKeywords = [],
    txns,
    rules,
  } = params;

  const cleanedRaw = cleanRawTextForLearning(rawText, kind);
  const maskedRaw = cleanedRaw ? maskSensitiveText(cleanedRaw).slice(0, 260) : '';
  const sampleRules = rules
    .filter((r) => r.enabled && r.kind === kind && r.targetId === targetId)
    .slice(0, 6)
    .map((r) => r.keyword)
    .join('、');

  const system =
    '你是离线记账规则助手。任务是从消费商户或账单描述中提取 3 到 5 个适合做“包含关键词匹配”的短词，帮用户更快自动归类。' +
    '只允许输出 JSON。关键词要求：长度 2 到 10 字，优先品牌名、商户主词或具体业务特征词；严禁输出通用停用词、交易类型/支付渠道词（如「代付」「银联代付」「代扣」「快捷支付」「转账」）、银行页面标签（「其他收入」「所属账本」）或营销广告词（「现金红包」「立减」「达标领」）。';

  const user = [
    `规则类型：${kind === 'account' ? '账户识别规则' : `${categoryKind === 'income' ? '收入' : '支出'}分类规则`}`,
    `目标：${targetName}`,
    `商户名：${merchant}`,
    maskedRaw ? `账单有效正文：${maskedRaw}` : '',
    sampleRules ? `该目标已有类似关键词：${sampleRules}` : '',
    existingKeywords.length > 0 ? `已有候选词（尽量给出不同切分）：${existingKeywords.join('、')}` : '',
    '请给出 3-5 个候选关键词及简短原因（8字以内）。',
  ]
    .filter(Boolean)
    .join('\n');

  const res = await completeStructuredJson<{
    candidates: Array<{ keyword: string; reason: string }>;
  }>({
    system,
    user,
    schema: SCHEMA,
    thinking: false,
    maxTokens: 220,
    temperature: 0.25,
  });

  if (!res.ok) return res;

  const contextLower = norm(`${merchant} ${cleanedRaw}`);
  const merchantLower = merchant.toLowerCase();
  const seen = new Set(existingKeywords.map((k) => k.toLowerCase()));
  const verified: AiKeywordCandidate[] = [];

  for (const item of res.data.candidates ?? []) {
    const kw = sanitizeKeyword(item.keyword);
    if (kw.length < 2) continue;
    const low = kw.toLowerCase();
    if (KEYWORD_STOP.has(low) || LEARNING_STOP_WORDS.has(low) || seen.has(low)) continue;
    if (!exactIncludesKeyword(contextLower, norm(kw))) continue;
    const note = (item.reason ?? '').trim().slice(0, 16);
    // 拦截模型把银行交易类型/渠道/广告当成特征词（除非这个词就在商户名本身）
    if (
      kind === 'category' &&
      !merchantLower.includes(low) &&
      /交易类型|支付方式|支付渠道|银行渠道|营销|广告|红包活动/.test(note)
    ) {
      continue;
    }
    seen.add(low);

    if (kind === 'category') {
      const rp = replay(kw, targetId, txns, categoryKind);
      verified.push({
        keyword: kw,
        hits: rp.affected,
        affected: rp.affected,
        newlyCorrect: rp.newlyCorrect,
        newlyWrong: rp.newlyWrong,
        source: 'ai',
        note: note || 'AI 推荐',
      });
    } else {
      const rp = replayAccount(kw, targetId, txns);
      verified.push({
        keyword: kw,
        hits: rp.affected,
        affected: rp.affected,
        newlyCorrect: rp.newlyCorrect,
        newlyWrong: rp.newlyWrong,
        source: 'ai',
        note: note || 'AI 推荐',
      });
    }
  }

  verified.sort((a, b) => a.newlyWrong - b.newlyWrong || b.newlyCorrect - a.newlyCorrect);

  return { ok: true, candidates: verified };
}

export function mergeProposalAiOptions(
  proposal: Proposal,
  aiOptions: AiKeywordCandidate[]
): AiKeywordCandidate[] {
  const existing = new Set((proposal.options ?? []).map((o) => o.keyword.toLowerCase()));
  return aiOptions.filter((o) => !existing.has(o.keyword.toLowerCase()));
}
