import { analyzeAutoText } from '../autoCore';
import {
  describeParseRule,
  isUnsafeParseRule,
  maskSensitiveText,
  parseDateTimeText,
  parseMoneyToken,
  SandboxResult,
  validateParseRuleInSandbox,
} from '../parseRules';
import { parseSentence } from '../parser';
import {
  Account,
  Category,
  Direction,
  ParseProposal,
  ParseRule,
  ParseRuleKind,
  Rule,
  Txn,
  uid,
} from '../types';
import { completeWithThinkingJson } from './localLlm';

type AiParseRuleItem = {
  kind: ParseRuleKind;
  trigger?: string;
  pattern: string;
  replacement?: string;
  summary?: string;
  reason?: string;
};

type AiParseRuleResponse =
  | { rules: AiParseRuleItem[] }
  | AiParseRuleItem;

type CandidateRuleDraft = Omit<
  ParseRule,
  'id' | 'enabled' | 'hitCount' | 'createdAt' | 'updatedAt'
>;

type ParsedSnapshot = {
  merchant: string;
  amount?: number;
  direction?: Direction;
  accountName?: string;
  date?: number;
  matchedParseRuleIds?: string[];
};

type BillLineInfo = {
  lineNo: number;
  raw: string;
  clean: string;
  label?: string;
  value?: string;
};

type BillEvidence = {
  summaryLines: string[];
  merchantMatch?: {
    lineNo: number;
    line: string;
    label?: string;
    position: 'same_line' | 'next_line' | 'prev_line' | 'standalone';
    extractedRaw: string;
  };
  wrongMerchantLine?: { lineNo: number; line: string; label?: string };
  expectedAmountLines: Array<{ lineNo: number; line: string; label?: string }>;
  wrongAmountLines: Array<{ lineNo: number; line: string; label?: string }>;
  expectedDateLines: Array<{ lineNo: number; line: string; label?: string; position: 'same_line' | 'next_line' }>;
  payContextLines: Array<{ lineNo: number; line: string; label?: string; value?: string }>;
};

export type SynthesizedPlan = {
  rules: CandidateRuleDraft[];
  sandbox: SandboxResult;
  generalityScore: number;
  label: string;
};

const VALID_KINDS = new Set<ParseRuleKind>([
  'noise_line',
  'merchant_extract',
  'merchant_normalize',
  'amount_extract',
  'account_alias',
  'direction_hint',
  'time_extract',
]);

const PARSE_RULE_JSON_SCHEMA = {
  type: 'object',
  properties: {
    rules: {
      type: 'array',
      minItems: 1,
      maxItems: 2,
      items: {
        type: 'object',
        properties: {
          kind: {
            type: 'string',
            enum: [
              'noise_line',
              'merchant_extract',
              'merchant_normalize',
              'amount_extract',
              'account_alias',
              'direction_hint',
              'time_extract',
            ],
          },
          trigger: { type: 'string' },
          pattern: { type: 'string' },
          replacement: { type: 'string' },
          summary: { type: 'string' },
          reason: { type: 'string' },
        },
        required: ['kind', 'pattern'],
      },
    },
  },
  required: ['rules'],
  additionalProperties: false,
};

function fmtDateTimeShort(ts?: number): string {
  if (!ts || !Number.isFinite(ts)) return '未提取';
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function formatPreviewSample(p: {
  merchant: string;
  amount?: number;
  direction?: Direction;
  accountName?: string;
  date?: number;
}) {
  const dirLabel =
    p.direction === 'income' ? '收入' : p.direction === 'transfer' ? '互转' : '支出';
  const amt = typeof p.amount === 'number' ? `¥${p.amount.toFixed(2)}` : '未识别金额';
  const acc = p.accountName ? ` · ${p.accountName}` : '';
  return `${p.merchant || '空'} · ${amt} (${dirLabel})${acc}`;
}

export type ParseEvolutionProgress = {
  stage: string;
  round: number;
  maxRounds: number;
  diagnosticTrace: string[];
  consultedRulesCount: number;
  thinkingStream: string;
  attemptLogs: string[];
};

const MAX_ROUNDS = 3;

const KNOWN_FIELD_LABELS = [
  '交易对象', '交易摘要', '交易备注', '商户名称', '商户全称', '收款方全称', '收款方',
  '交易对方', '对方户名', '对方姓名', '对方名称', '对方账户', '转账备注', '付款备注',
  '附言', '转账附言', '商品说明', '商品名称', '商品订单', '服务详情', '订单详情',
  '账单说明', '交易说明', '银行交易类型', '交易类型', '交易类别', '当前状态',
  '交易金额', '实付金额', '实付款', '支付金额', '付款金额', '扣款金额', '订单金额',
  '付款方式', '支付方式', '付款账户', '支付账户', '交易卡号', '收款方式', '到账方式',
  '付款银行', '收款银行', '卡号', '交易时间', '支付时间', '付款时间', '转账时间',
  '创建时间', '到账时间', '还款时间', '入账时间', '可用余额', '账户余额', '余额',
];

function parseBillLines(rawText: string): BillLineInfo[] {
  const rawLines = rawText
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 48);

  return rawLines.map((raw, idx) => {
    const clean = raw.replace(/^\[(?:主标题|主金额)\]\s*/, '').trim();
    let label: string | undefined;
    let value: string | undefined;

    const colonM = clean.match(/^([\u4e00-\u9fa5A-Za-z]{2,8})\s*[:：]\s*(.*)$/);
    if (colonM) {
      label = colonM[1].trim();
      value = colonM[2].trim() || undefined;
    } else {
      const known = KNOWN_FIELD_LABELS.find(
        (lb) => clean === lb || clean.startsWith(lb + ' ')
      );
      if (known) {
        label = known;
        value = clean.slice(known.length).trim() || undefined;
      } else {
        const spaceM = clean.match(/^([\u4e00-\u9fa5]{2,6})\s+(.+)$/);
        if (spaceM && !/^\d/.test(spaceM[1])) {
          label = spaceM[1].trim();
          value = spaceM[2].trim();
        }
      }
    }

    return { lineNo: idx + 1, raw, clean, label, value };
  });
}

function extractAmountsInLine(line: string): number[] {
  const stripped = line
    .replace(/\*{2,}\s*\d{4}\b/g, ' ')
    .replace(/[（(\[]\s*(?:[\u4e00-\u9fa5A-Za-z]{0,12})?\d{4}\s*[)）\]]/g, ' ')
    .replace(/(?:尾号|卡号|后四位|末四位)[为是:：\s]*\d{4}/g, ' ')
    .replace(/\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}/g, ' ')
    .replace(/\d{1,2}[:：]\d{2}(?::\d{2})?/g, ' ');
  const out: number[] = [];
  for (const m of stripped.matchAll(/(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{1,7}(?:[.,]\d{1,2})?)/g)) {
    const v = parseMoneyToken(m[1]);
    if (v !== undefined && v > 0) out.push(v);
  }
  return out;
}

/**
 * 在调用离线模型之前，精确扫描原文，标出「期望值」与「误识别值」分别位于哪一行、属于什么字段标签，
 * 避免端侧小模型凭空猜错字段名（例如把「交易对象」误猜成「交易摘要」）。
 */
export function locateBillEvidence(
  rawText: string,
  before: ParsedSnapshot,
  expected: {
    merchant?: string;
    amount?: number;
    direction?: Direction;
    accountName?: string;
    date?: number;
  },
  refNow: number
): BillEvidence {
  const lines = parseBillLines(rawText);
  const summaryLines: string[] = [];
  let merchantMatch: BillEvidence['merchantMatch'];
  let wrongMerchantLine: BillEvidence['wrongMerchantLine'];
  const expectedAmountLines: BillEvidence['expectedAmountLines'] = [];
  const wrongAmountLines: BillEvidence['wrongAmountLines'] = [];
  const expectedDateLines: BillEvidence['expectedDateLines'] = [];
  const payContextLines: BillEvidence['payContextLines'] = [];

  // 1) 定位期望商户名和误识别商户名
  const expMerch = expected.merchant?.trim();
  const prevMerch = before.merchant?.trim();
  if (expMerch && expMerch !== prevMerch) {
    const expLow = expMerch.toLowerCase();
    const coreProbe = expMerch.length >= 4 ? expLow.slice(0, Math.min(6, expMerch.length)) : expLow;

    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];
      if (ln.raw.startsWith('[主金额]')) continue;
      const low = ln.clean.toLowerCase();
      if (!low.includes(expLow) && !(coreProbe.length >= 3 && low.includes(coreProbe))) {
        continue;
      }
      // 优先选择带明确字段标签的行（或其紧邻标签行）
      if (ln.label && ln.value && ln.value.toLowerCase().includes(coreProbe)) {
        merchantMatch = {
          lineNo: ln.lineNo,
          line: ln.clean,
          label: ln.label,
          position: 'same_line',
          extractedRaw: ln.value,
        };
        break;
      }
      const prevLn = i > 0 ? lines[i - 1] : undefined;
      const nextLn = i + 1 < lines.length ? lines[i + 1] : undefined;
      if (prevLn?.label && !prevLn.value) {
        merchantMatch = {
          lineNo: ln.lineNo,
          line: ln.clean,
          label: prevLn.label,
          position: 'next_line',
          extractedRaw: ln.clean,
        };
        break;
      }
      if (nextLn?.label && (!nextLn.value || nextLn.value.length <= 6)) {
        merchantMatch = {
          lineNo: ln.lineNo,
          line: ln.clean,
          label: nextLn.label,
          position: 'prev_line',
          extractedRaw: ln.clean,
        };
        break;
      }
      if (!merchantMatch) {
        merchantMatch = {
          lineNo: ln.lineNo,
          line: ln.clean,
          label: ln.label,
          position: 'standalone',
          extractedRaw: ln.clean,
        };
      }
    }

    if (prevMerch && prevMerch.length >= 2) {
      const prevLow = prevMerch.toLowerCase();
      const prevCompact = prevLow.replace(/[\s:：]+/g, '');
      const hit =
        lines.find(
          (l) => !l.raw.startsWith('[主金额]') && l.clean.toLowerCase().includes(prevLow)
        ) ??
        lines.find(
          (l) =>
            !l.raw.startsWith('[主金额]') &&
            prevCompact.length >= 2 &&
            l.clean.replace(/[\s:：]+/g, '').toLowerCase().includes(prevCompact)
        );
      if (hit) {
        wrongMerchantLine = { lineNo: hit.lineNo, line: hit.clean, label: hit.label };
      }
    }

    if (merchantMatch) {
      const posDesc =
        merchantMatch.position === 'same_line'
          ? `同行标签「${merchantMatch.label}」(replacement="same_line")`
          : merchantMatch.position === 'next_line'
            ? `位于标签「${merchantMatch.label}」下一行(replacement="next_line")`
            : merchantMatch.position === 'prev_line'
              ? `位于标签「${merchantMatch.label}」上一行(replacement="prev_line"，折行排版)`
              : '独立行（无显式冒号标签）';
      summaryLines.push(
        `- 期望商户「${expMerch}」位于第 ${merchantMatch.lineNo} 行「${merchantMatch.line}」→ ${posDesc}`
      );
    } else {
      summaryLines.push(
        `- 期望商户「${expMerch}」未原字出现在原文中（属于简称/归一化目标，可优先用 merchant_normalize）`
      );
    }
    if (wrongMerchantLine) {
      summaryLines.push(
        `- 当前误识别商户「${prevMerch}」来源于第 ${wrongMerchantLine.lineNo} 行「${wrongMerchantLine.line}」${wrongMerchantLine.label ? `（字段「${wrongMerchantLine.label}」）` : ''}`
      );
    }
  }

  // 2) 定位期望金额与误识别金额
  if (
    expected.amount !== undefined &&
    (typeof before.amount !== 'number' || Math.abs(before.amount - expected.amount) >= 0.01)
  ) {
    for (const ln of lines) {
      const nums = extractAmountsInLine(ln.clean);
      if (nums.some((v) => Math.abs(v - expected.amount!) < 0.005)) {
        expectedAmountLines.push({ lineNo: ln.lineNo, line: ln.clean, label: ln.label });
      }
      if (
        typeof before.amount === 'number' &&
        nums.some((v) => Math.abs(v - before.amount!) < 0.005)
      ) {
        wrongAmountLines.push({ lineNo: ln.lineNo, line: ln.clean, label: ln.label });
      }
    }
    if (expectedAmountLines.length > 0) {
      summaryLines.push(
        `- 期望金额 ${expected.amount} 位于第 ${expectedAmountLines[0].lineNo} 行「${expectedAmountLines[0].line}」`
      );
    }
    if (wrongAmountLines.length > 0) {
      summaryLines.push(
        `- 干扰金额 ${before.amount} 位于第 ${wrongAmountLines[0].lineNo} 行「${wrongAmountLines[0].line}」`
      );
    }
  }

  // 3) 定位账户线索行
  if (expected.accountName && before.accountName !== expected.accountName) {
    const PAY_HINT =
      /付款方式|支付方式|付款账户|支付账户|交易卡号|收款方式|到账方式|付款银行|收款银行|卡号|尾号|余额|零钱|月付|白条|花呗|借呗|银行|云闪付|闪付|钱包/;
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];
      if (!PAY_HINT.test(ln.clean)) continue;
      const val = ln.value ?? (ln.label && lines[i + 1] ? lines[i + 1].clean : undefined);
      payContextLines.push({ lineNo: ln.lineNo, line: ln.clean, label: ln.label, value: val });
    }
    if (payContextLines.length > 0) {
      summaryLines.push(
        `- 账户相关线索行：${payContextLines
          .slice(0, 3)
          .map((p) => `第${p.lineNo}行「${p.line}」`)
          .join('、')}`
      );
    }
  }

  // 4) 定位期望时间行
  if (
    expected.date !== undefined &&
    (typeof before.date !== 'number' || Math.abs(before.date - expected.date) >= 60_000)
  ) {
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];
      const ts = parseDateTimeText(ln.clean, refNow);
      if (ts && Math.abs(ts - expected.date) < 60_000) {
        if (ln.label) {
          expectedDateLines.push({
            lineNo: ln.lineNo,
            line: ln.clean,
            label: ln.label,
            position: 'same_line',
          });
        } else if (i > 0 && lines[i - 1].label && !lines[i - 1].value) {
          expectedDateLines.push({
            lineNo: ln.lineNo,
            line: ln.clean,
            label: lines[i - 1].label,
            position: 'next_line',
          });
        } else {
          expectedDateLines.push({
            lineNo: ln.lineNo,
            line: ln.clean,
            position: 'same_line',
          });
        }
      }
    }
    if (expectedDateLines.length > 0) {
      summaryLines.push(
        `- 期望时间 ${fmtDateTimeShort(expected.date)} 位于第 ${expectedDateLines[0].lineNo} 行「${expectedDateLines[0].line}」${expectedDateLines[0].label ? `（标签「${expectedDateLines[0].label}」）` : ''}`
      );
    }
  }

  return {
    summaryLines,
    merchantMatch,
    wrongMerchantLine,
    expectedAmountLines,
    wrongAmountLines,
    expectedDateLines,
    payContextLines,
  };
}

function extractDistinctiveTokens(
  rawText: string,
  historicalTxns: Txn[],
  expectedDirection?: Direction
): string[] {
  const genericNoise = new Set([
    '交易时间', '交易摘要', '交易备注', '交易卡号', '银行交易类型', '付款账号',
    '付款银行', '付款方式', '支付方式', '商户名称', '余额', '分类', '所属账本',
    '不计入本月收支', '记录点什么', '账单详情', '交易详情', '人民币',
    '当前状态', '支付成功', '交易成功', '先用后付', '查看商家订单', '在此商户的交易',
    '交易服务', '管理扣费服务', '请选择', '查看余额', '请登录', '喜欢', '服务',
    '去逛逛', '本服务由财付通提供', '财付通支付科技有限公司', '网联付款交易', '转账给自己',
  ]);
  const lines = rawText
    .split('\n')
    .map((l) => l.replace(/^\[(?:主标题|主金额)\]\s*/, '').trim())
    .filter(Boolean);
  const rawTokens: string[] = [];
  for (const ln of lines) {
    const parts = ln.split(/[:：，,。\s/]+/).map((p) => p.trim());
    for (const p of parts) {
      if (
        p.length >= 2 &&
        p.length <= 14 &&
        !/^\d+$/.test(p) &&
        !/[*＊]/.test(p) &&
        !/\[(?:手机号|长编号)\]/.test(p) &&
        !genericNoise.has(p)
      ) {
        rawTokens.push(p);
      }
    }
  }
  const uniqueTokens = Array.from(new Set(rawTokens));
  const otherHist = historicalTxns.filter(
    (t) =>
      t.status === 'confirmed' &&
      !!t.rawText &&
      t.rawText.trim() !== rawText.trim() &&
      (!expectedDirection || t.direction !== expectedDirection)
  );
  return uniqueTokens
    .map((tok) => {
      const low = tok.toLowerCase();
      const hitsInOther = otherHist.filter((t) => t.rawText!.toLowerCase().includes(low)).length;
      return { tok, hitsInOther, score: (hitsInOther === 0 ? 10 : -hitsInOther * 3) + Math.min(tok.length, 6) };
    })
    .filter((x) => x.hitsInOther <= 1)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .map((x) => x.tok);
}

/** 提取高泛化结构触发词（平台/银行模板特征，避免过拟合到单次商户名） */
function extractTemplateTriggers(rawText: string, distinctiveTokens: string[]): string[] {
  const STRUCTURAL_MARKERS = [
    '储蓄账户最新交易提醒',
    '中国银联成员机构',
    '银联交易详情',
    '银联代付',
    '银联无卡支付',
    '银行交易类型',
    '极速支付成功',
    '先用后付自动扣款成功',
    '财付通支付科技有限公司',
    '查看商家订单',
    '在此商户的交易',
    '管理扣费服务',
    '先用后付',
    '当前状态',
    '支付成功',
    '支付方式',
    '商家转账',
    '动账详情',
    '还款详情',
    '提现详情',
    '交易卡号',
    '交易对象',
    '交易摘要',
    '受理服务机构',
    '服务详情',
    '商品订单',
  ];
  const out: string[] = [];
  for (const m of STRUCTURAL_MARKERS) {
    if (rawText.includes(m)) out.push(m);
  }
  for (const tok of distinctiveTokens) {
    if (!out.includes(tok)) out.push(tok);
  }
  return out.slice(0, 8);
}

function makeDraft(
  base: {
    kind: ParseRuleKind;
    trigger?: string;
    pattern: string;
    replacement?: string;
    summary?: string;
    reason?: string;
  },
  existingParseRules: ParseRule[],
  beforeParsed: ParsedSnapshot,
  claimedReplaceIds?: Set<string>
): CandidateRuleDraft {
  const trigger = base.trigger?.trim() || undefined;
  const pattern = base.pattern.trim();
  const replacement = base.replacement?.trim() || undefined;
  const nextTrig = (trigger ?? '').toLowerCase();
  const nextPat = pattern.toLowerCase();
  const existingSame = existingParseRules.find(
    (r) =>
      !claimedReplaceIds?.has(r.id) &&
      r.kind === base.kind &&
      (r.pattern.toLowerCase() === nextPat ||
        (nextTrig.length > 0 && (r.trigger ?? '').toLowerCase() === nextTrig))
  );
  if (existingSame && claimedReplaceIds) {
    claimedReplaceIds.add(existingSame.id);
  }
  return {
    kind: base.kind,
    origin: existingSame ? 'ai_evolved' : 'ai_new',
    trigger,
    pattern,
    replacement,
    summary:
      (base.summary ?? '').trim() ||
      describeParseRule({ kind: base.kind, trigger, pattern, replacement, summary: '' }),
    reason: (base.reason ?? '').trim() || undefined,
    beforeSample: formatPreviewSample(beforeParsed),
    afterSample: '',
    replacesRuleId: existingSame?.id,
  };
}

/**
 * 本地确定性候选规则合成 + 毫秒级沙盒预筛：
 * 按「结构/字段泛化优先」自动构造候选规则并在沙盒中用真实历史账单 + 黄金基准集验证，
 * 只保留 0 误伤且真正改善当前账单的方案，供离线模型参考择优或在模型失误时稳妥收敛。
 */
export function synthesizeVerifiedCandidates(params: {
  rawText: string;
  beforeParsed: ParsedSnapshot;
  expected: {
    merchant?: string;
    amount?: number;
    direction?: Direction;
    accountName?: string;
    date?: number;
  };
  evidence: BillEvidence;
  distinctiveTokens: string[];
  existingParseRules: ParseRule[];
  accounts: Account[];
  historicalTxns: Txn[];
  runParse: (text: string, rules: ParseRule[]) => ParsedSnapshot;
}): SynthesizedPlan[] {
  const {
    rawText,
    beforeParsed,
    expected,
    evidence,
    distinctiveTokens,
    existingParseRules,
    accounts,
    historicalTxns,
    runParse,
  } = params;

  const templateTriggers = extractTemplateTriggers(rawText, distinctiveTokens);
  const topTrigger = templateTriggers[0];
  const secondTrigger = templateTriggers[1];
  const comboTrigger =
    topTrigger && secondTrigger ? `${topTrigger}&${secondTrigger}` : topTrigger;

  const candidateSets: Array<{
    rules: CandidateRuleDraft[];
    generalityScore: number;
    label: string;
  }> = [];
  const seenSig = new Set<string>();

  const pushCandidate = (
    items: Array<{
      kind: ParseRuleKind;
      trigger?: string;
      pattern: string;
      replacement?: string;
      summary?: string;
      reason?: string;
    }>,
    generalityScore: number,
    label: string
  ) => {
    const drafts: CandidateRuleDraft[] = [];
    const localClaimed = new Set<string>();
    for (const it of items) {
      if (!it.pattern?.trim()) return;
      if (isUnsafeParseRule(it)) return;
      drafts.push(makeDraft(it, existingParseRules, beforeParsed, localClaimed));
    }
    if (drafts.length === 0) return;
    const sig = drafts
      .map((d) => `${d.kind}|${d.trigger ?? ''}|${d.pattern}|${d.replacement ?? ''}`)
      .join(';;');
    if (seenSig.has(sig)) return;
    seenSig.add(sig);
    candidateSets.push({ rules: drafts, generalityScore, label });
  };

  const merchWrong =
    expected.merchant !== undefined &&
    beforeParsed.merchant.trim() !== expected.merchant.trim();
  const dirWrong =
    expected.direction !== undefined &&
    (beforeParsed.direction ?? 'expense') !== expected.direction;
  const amtWrong =
    expected.amount !== undefined &&
    (typeof beforeParsed.amount !== 'number' ||
      Math.abs(beforeParsed.amount - expected.amount) >= 0.01);
  const accWrong =
    expected.accountName !== undefined && beforeParsed.accountName !== expected.accountName;
  const dateWrong =
    expected.date !== undefined &&
    (typeof beforeParsed.date !== 'number' || Math.abs(beforeParsed.date - expected.date) >= 60_000);

  // A. 方向修正候选
  const dirRuleDrafts: Array<{
    kind: ParseRuleKind;
    trigger?: string;
    pattern: string;
    replacement: string;
    summary: string;
    reason: string;
  }> = [];
  if (dirWrong && expected.direction) {
    const dirLabel =
      expected.direction === 'income' ? '收入' : expected.direction === 'transfer' ? '互转' : '支出';
    // 方向纠错必须优先使用高区分度特征词（如「抖音极速版提现」「抖音支付」），避免仅用泛模板标签（如「交易卡号」「银行交易类型」）误伤同银行的正常支出/互转账单
    const dirPatterns = Array.from(
      new Set([
        ...distinctiveTokens.slice(0, 4),
        ...templateTriggers.slice(0, 2),
      ])
    ).slice(0, 6);
    const conflictAnchor = rawText.includes('转账给自己')
      ? '转账给自己'
      : topTrigger;
    for (const pat of dirPatterns) {
      const trigCandidates = Array.from(
        new Set([
          conflictAnchor && conflictAnchor !== pat && !pat.includes(conflictAnchor)
            ? conflictAnchor
            : undefined,
          topTrigger && topTrigger !== pat && !pat.includes(topTrigger)
            ? topTrigger
            : undefined,
          distinctiveTokens.includes(pat) ? undefined : templateTriggers.find((t) => t !== pat && !pat.includes(t)),
        ])
      );
      for (const trig of trigCandidates) {
        const item = {
          kind: 'direction_hint' as const,
          trigger: trig,
          pattern: pat,
          replacement: expected.direction,
          summary: `${trig ? `含「${trig}」且` : ''}命中「${pat}」时判定为${dirLabel}`,
          reason: `前置锁定收支方向为 ${expected.direction}`,
        };
        dirRuleDrafts.push(item);
        pushCandidate([item], trig ? 96 : 91, `方向锁定(${pat}→${dirLabel})`);
      }
    }
    if (comboTrigger) {
      const item = {
        kind: 'direction_hint' as const,
        trigger: comboTrigger,
        pattern: distinctiveTokens[0] ?? topTrigger!,
        replacement: expected.direction,
        summary: `命中「${comboTrigger}」时判定为${dirLabel}`,
        reason: '高区分度组合触发词锁定方向',
      };
      dirRuleDrafts.push(item);
      pushCandidate([item], 92, `组合方向锁定(${comboTrigger})`);
    }
  }

  // B. 商户修正候选（按泛化程度从高到低）
  const merchRuleDrafts: Array<{
    kind: ParseRuleKind;
    trigger?: string;
    pattern: string;
    replacement?: string;
    summary: string;
    reason: string;
  }> = [];
  if (merchWrong && expected.merchant) {
    const expM = expected.merchant.trim();
    const mm = evidence.merchantMatch;

    // B1. 从真实所在字段标签提取（泛化度最高：对同 App 所有商户生效）
    if (mm?.label) {
      const posList: Array<'same_line' | 'next_line' | 'prev_line'> =
        mm.position === 'prev_line'
          ? ['prev_line', 'same_line']
          : mm.position === 'next_line'
            ? ['next_line', 'same_line']
            : ['same_line', 'next_line'];

      for (const pos of posList) {
        const triggersToTry = [topTrigger, comboTrigger, undefined].filter(
          (v, i, arr) => arr.indexOf(v) === i
        );
        for (const trig of triggersToTry) {
          const item = {
            kind: 'merchant_extract' as const,
            trigger: trig,
            pattern: mm.label,
            replacement: pos,
            summary: `${trig ? `含「${trig}」时` : ''}从「${mm.label}」提取商户名`,
            reason: `原文第 ${mm.lineNo} 行期望商户位于「${mm.label}」字段`,
          };
          merchRuleDrafts.push(item);
          pushCandidate([item], trig ? 100 : 94, `字段提取(${mm.label}/${pos})`);
        }
      }
    }

    // B2. 屏蔽误抢主标题的干扰行（泛化度高）
    if (evidence.wrongMerchantLine) {
      const wl = evidence.wrongMerchantLine;
      const cleanWrongLine = wl.line.replace(/^\[主标题\]\s*/, '').trim();
      const noiseKeys = Array.from(
        new Set(
          [
            wl.label,
            cleanWrongLine.length <= 14 ? cleanWrongLine : cleanWrongLine.slice(0, 10),
          ].filter((x): x is string => !!x && x.length >= 2)
        )
      );
      const noiseTriggers = Array.from(
        new Set(
          [
            topTrigger,
            comboTrigger,
            expM.length >= 2 && rawText.includes(expM) ? expM : undefined,
            distinctiveTokens[0],
          ].filter((x): x is string => !!x)
        )
      ).slice(0, 3);
      for (const noiseKey of noiseKeys) {
        for (const trig of noiseTriggers) {
          if (trig === noiseKey) continue;
          const item = {
            kind: 'noise_line' as const,
            trigger: trig,
            pattern: noiseKey,
            summary: `含「${trig}」时屏蔽干扰行「${noiseKey}」`,
            reason: `第 ${wl.lineNo} 行干扰行抢占了真实商户名`,
          };
          merchRuleDrafts.push(item);
          pushCandidate([item], 88, `屏蔽干扰行(${noiseKey})`);
          // 若真实商户所在行还附带按钮尾缀（如「拼多多 ♡ 喜欢」），补充「屏蔽干扰行 + 归一化」协同方案
          if (mm?.extractedRaw && mm.extractedRaw !== expM && mm.extractedRaw.includes(expM)) {
            const normAfter = {
              kind: 'merchant_normalize' as const,
              trigger: expM,
              pattern: mm.extractedRaw.slice(0, 14),
              replacement: expM,
              summary: `将「${mm.extractedRaw.slice(0, 14)}」归一化为「${expM}」`,
              reason: '屏蔽干扰行后再清洗真实商户行尾缀',
            };
            pushCandidate([item, normAfter], 82, `屏蔽+清洗(${noiseKey}→${expM})`);
          }
        }
      }
    }

    // B3. 字段提取 + 商户归一化（例如长全称「海南今日头条科技有限公司」/ 含后缀 → 简称）
    if (mm?.label && mm.extractedRaw && mm.extractedRaw !== expM) {
      const extractItem = {
        kind: 'merchant_extract' as const,
        trigger: topTrigger,
        pattern: mm.label,
        replacement: mm.position === 'prev_line' ? 'prev_line' : mm.position === 'next_line' ? 'next_line' : 'same_line',
        summary: `从「${mm.label}」提取原始商户名`,
        reason: '先提取准确字段再做名称归一化',
      };
      const normItem = {
        kind: 'merchant_normalize' as const,
        trigger: topTrigger,
        pattern: mm.extractedRaw.slice(0, 12),
        replacement: expM,
        summary: `将「${mm.extractedRaw.slice(0, 12)}」归一化为「${expM}」`,
        reason: '收敛长商户名/带后缀名称',
      };
      pushCandidate([extractItem, normItem], 78, `提取+归一化(${mm.label}→${expM})`);
    }

    // B4. 商户名归一化 / 去噪前缀与尾巴（涵盖 Logo 误读前缀如「是糕拼多多」→「拼多多」以及小程序误抢标题）
    const prevM = beforeParsed.merchant.trim();
    const expInRaw = expM.length >= 2 && rawText.includes(expM);
    if (prevM.length >= 2 && prevM.includes(expM) && prevM.length > expM.length) {
      const expIdx = prevM.indexOf(expM);
      const extraPrefix = prevM.slice(0, expIdx).trim();
      const extraSuffix = prevM.slice(expIdx + expM.length).trim();
      if (extraPrefix.length >= 1) {
        if (extraPrefix.length >= 2) {
          for (const trig of Array.from(new Set([expM, topTrigger].filter((x): x is string => !!x)))) {
            const stripPrefItem = {
              kind: 'merchant_normalize' as const,
              trigger: trig,
              pattern: extraPrefix,
              replacement: 'strip',
              summary: `含「${trig}」时剔除商户名前缀乱码「${extraPrefix}」`,
              reason: '去除图标 OCR 误读前缀保留主体商户名',
            };
            merchRuleDrafts.push(stripPrefItem);
            pushCandidate([stripPrefItem], trig === expM ? 87 : 85, `去商户前缀(${extraPrefix})`);
          }
        }
        const exactPrefItem = {
          kind: 'merchant_normalize' as const,
          trigger: expM,
          pattern: prevM.slice(0, 16),
          replacement: expM,
          summary: `将「${prevM.slice(0, 16)}」归一化为「${expM}」`,
          reason: '精准纠正带乱码前缀的商户名且不误伤其它门店',
        };
        merchRuleDrafts.push(exactPrefItem);
        pushCandidate([exactPrefItem], 82, `前缀精准归正(${prevM}→${expM})`);
      }
      if (extraSuffix.length >= 2) {
        for (const trig of Array.from(new Set([topTrigger, expM].filter((x): x is string => !!x)))) {
          const stripSufItem = {
            kind: 'merchant_normalize' as const,
            trigger: trig,
            pattern: extraSuffix,
            replacement: 'strip',
            summary: `从商户名中剔除后缀「${extraSuffix}」`,
            reason: '去除商户名多余尾缀保留主体名称',
          };
          merchRuleDrafts.push(stripSufItem);
          pushCandidate([stripSufItem], 84, `去商户后缀(${extraSuffix})`);
        }
      }
      if (expM.length >= 3) {
        pushCandidate(
          [
            {
              kind: 'merchant_normalize',
              trigger: expM,
              pattern: expM,
              replacement: expM,
              summary: `将含「${expM}」的分支门店统一为「${expM}」`,
              reason: '合并门店/后缀变体',
            },
          ],
          74,
          `商户分支归并(${expM})`
        );
      }
    } else {
      const normTriggers = Array.from(
        new Set(
          [
            expInRaw && topTrigger && topTrigger !== expM ? `${topTrigger}&${expM}` : undefined,
            expInRaw ? expM : undefined,
            ...distinctiveTokens.slice(0, 3),
          ].filter((x): x is string => !!x)
        )
      );
      for (const trig of normTriggers) {
        const normItem = {
          kind: 'merchant_normalize' as const,
          trigger: trig,
          pattern: prevM.length >= 2 ? prevM.slice(0, 14) : '*',
          replacement: expM,
          summary: `含「${trig}」时将商户归一化为「${expM}」`,
          reason: expInRaw ? '原文含真实商户名，定向修正误抢标题' : '按高区分度特征词映射目标商户名',
        };
        merchRuleDrafts.push(normItem);
        pushCandidate([normItem], expInRaw && trig.includes(expM) ? 72 : 58, `特征归一化(${trig}→${expM})`);
      }
    }
  }

  // B+A 组合：同时修方向和商户（按不同 pattern / 规则类型各挑代表，避免重复 trigger 变体占满配额）
  if (dirWrong && merchWrong && dirRuleDrafts.length > 0 && merchRuleDrafts.length > 0) {
    const distinctDirDrafts: typeof dirRuleDrafts = [];
    const seenDirPat = new Set<string>();
    for (const d of dirRuleDrafts) {
      if (seenDirPat.has(d.pattern)) continue;
      seenDirPat.add(d.pattern);
      distinctDirDrafts.push(d);
      if (distinctDirDrafts.length >= 4) break;
    }
    const distinctMerchDrafts: typeof merchRuleDrafts = [];
    const seenMerchKind = new Set<string>();
    const seenMerchKey = new Set<string>();
    for (const m of merchRuleDrafts) {
      if (!seenMerchKind.has(m.kind)) {
        seenMerchKind.add(m.kind);
        seenMerchKey.add(`${m.kind}|${m.pattern}`);
        distinctMerchDrafts.push(m);
      }
    }
    for (const m of merchRuleDrafts) {
      if (distinctMerchDrafts.length >= 4) break;
      const k = `${m.kind}|${m.pattern}`;
      if (seenMerchKey.has(k)) continue;
      seenMerchKey.add(k);
      distinctMerchDrafts.push(m);
    }
    for (const d of distinctDirDrafts) {
      for (const m of distinctMerchDrafts) {
        pushCandidate([d, m], 95, '方向锁定+商户提取协同');
      }
    }
  }

  // C. 金额修正候选
  if (amtWrong && expected.amount !== undefined) {
    const expLine = evidence.expectedAmountLines[0];
    const badLine = evidence.wrongAmountLines[0];
    if (expLine?.label) {
      for (const trig of [topTrigger, comboTrigger]) {
        pushCandidate(
          [
            {
              kind: 'amount_extract',
              trigger: trig,
              pattern: expLine.label,
              replacement: 'prefer',
              summary: `${trig ? `含「${trig}」时` : ''}优先取「${expLine.label}」行金额`,
              reason: `期望实付金额位于第 ${expLine.lineNo} 行「${expLine.label}」`,
            },
          ],
          96,
          `金额锚定(${expLine.label})`
        );
      }
    }
    if (badLine) {
      const badPat =
        badLine.label ??
        badLine.line.replace(/[\d.,¥￥+\-−\s]+/g, '').trim().slice(0, 10);
      if (badPat.length >= 2) {
        pushCandidate(
          [
            {
              kind: 'amount_extract',
              trigger: topTrigger,
              pattern: badPat,
              replacement: 'exclude',
              summary: `排除含「${badPat}」行的干扰金额`,
              reason: `第 ${badLine.lineNo} 行干扰数字抢占了实付金额`,
            },
          ],
          90,
          `排除干扰金额(${badPat})`
        );
        if (expLine?.label) {
          pushCandidate(
            [
              {
                kind: 'amount_extract',
                trigger: topTrigger,
                pattern: badPat,
                replacement: 'exclude',
                summary: `排除「${badPat}」干扰金额`,
                reason: '先屏蔽干扰金额',
              },
              {
                kind: 'amount_extract',
                trigger: topTrigger,
                pattern: expLine.label,
                replacement: 'prefer',
                summary: `优先取「${expLine.label}」行金额`,
                reason: '再锁定实付金额行',
              },
            ],
            84,
            `排干扰+锁金额(${badPat}/${expLine.label})`
          );
        }
      }
    }
  }

  // D. 账户映射候选
  if (accWrong && expected.accountName) {
    const payHints: string[] = [];
    for (const p of evidence.payContextLines) {
      if (
        p.value &&
        p.value.length >= 2 &&
        p.value.length <= 20 &&
        !/\[(?:手机号|长编号)\]/.test(p.value)
      ) {
        payHints.push(p.value);
      }
      const tailM = p.line.match(/(?:\*{2,}|[（(\[])\s*(\d{4})\b/);
      if (tailM) payHints.push(tailM[1]);
    }
    for (const tok of distinctiveTokens.slice(0, 3)) {
      if (!payHints.includes(tok)) payHints.push(tok);
    }
    for (const pat of payHints.slice(0, 5)) {
      pushCandidate(
        [
          {
            kind: 'account_alias',
            trigger: topTrigger && topTrigger !== pat ? topTrigger : undefined,
            pattern: pat,
            replacement: expected.accountName,
            summary: `识别到「${pat}」时关联账户「${expected.accountName}」`,
            reason: '将账单原文支付渠道映射到用户账户',
          },
        ],
        92,
        `账户别名(${pat}→${expected.accountName})`
      );
    }
  }

  // E. 时间提取候选
  if (dateWrong && expected.date !== undefined) {
    for (const dl of evidence.expectedDateLines.slice(0, 2)) {
      if (!dl.label) continue;
      pushCandidate(
        [
          {
            kind: 'time_extract',
            trigger: topTrigger,
            pattern: dl.label,
            replacement: dl.position,
            summary: `优先从「${dl.label}」提取交易时间`,
            reason: `期望时间位于第 ${dl.lineNo} 行「${dl.label}」`,
          },
        ],
        95,
        `时间提取(${dl.label})`
      );
    }
  }

  // 在本地沙盒逐一试跑，只保留 0 误伤且通过的方案
  const verified: SynthesizedPlan[] = [];
  for (const cand of candidateSets.slice(0, 56)) {
    const sb = validateParseRuleInSandbox({
      candidates: cand.rules,
      existingRules: existingParseRules,
      rawText,
      expected,
      historicalTxns,
      accounts,
      runParse,
    });
    if (!sb.ok) continue;
    const totalReg = sb.regressionChangedCount + (sb.goldenRegressionCount ?? 0);
    if (totalReg > 0) continue;
    verified.push({
      rules: cand.rules,
      sandbox: sb,
      generalityScore: cand.generalityScore,
      label: cand.label,
    });
  }

  verified.sort((a, b) => {
    if (a.sandbox.matchedExpectedCount !== b.sandbox.matchedExpectedCount) {
      return b.sandbox.matchedExpectedCount - a.sandbox.matchedExpectedCount;
    }
    if (a.generalityScore !== b.generalityScore) {
      return b.generalityScore - a.generalityScore;
    }
    if (a.rules.length !== b.rules.length) {
      return a.rules.length - b.rules.length;
    }
    return b.sandbox.bonusFixedCount - a.sandbox.bonusFixedCount;
  });

  return verified.slice(0, 3);
}

/**
 * 模块三：端侧离线大模型深度诊断 + 本地证据定位与零误伤泛化候选协同进化。
 * - 先在本地定位期望值坐标并预筛 0 误伤泛化候选；
 * - 再由离线模型深度思考（流式展示思考过程），可自由创新或择优精炼触发词与人话说明；
 * - 每轮沙盒回放历史账单 + 黄金基准集，失败时回传精确 JSON 与逐条命中诊断；
 * - 若 3 轮自由生成仍未稳妥通过但本地已验证存在 0 误伤泛化方案，则稳妥收敛至最优方案，
 *   兼顾高成功率与「零破坏旧规则」底线。
 */
export async function diagnoseParseRuleWithAi(params: {
  rawText: string;
  expected: {
    merchant?: string;
    amount?: number;
    direction?: Direction;
    accountName?: string;
    date?: number;
  };
  existingParseRules: ParseRule[];
  rules?: Rule[];
  categories: Category[];
  accounts: Account[];
  historicalTxns: Txn[];
  onProgress?: (p: ParseEvolutionProgress) => void;
  signal?: { cancelled: boolean };
  /** 仅测试注入：替换默认端侧 LLM 调用 */
  completer?: typeof completeWithThinkingJson;
}): Promise<
  | { ok: true; proposal: ParseProposal }
  | { ok: false; error: string; thinkingStream?: string; attemptLogs?: string[] }
> {
  const {
    rawText,
    expected,
    existingParseRules,
    rules = [],
    categories,
    accounts,
    historicalTxns,
    onProgress,
    signal,
    completer = completeWithThinkingJson,
  } = params;

  const refNow = Date.now();
  const masked = maskSensitiveText(rawText);
  const numberedLines = masked
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 40)
    .map((l, i) => `${i + 1}. ${l}`)
    .join('\n');

  const runParse = (text: string, pRules: ParseRule[]): ParsedSnapshot => {
    const autoRes = analyzeAutoText(text, rules, categories, accounts, refNow, pRules);
    if (autoRes.ok) {
      return {
        merchant: autoRes.merchant,
        amount: autoRes.amount,
        direction: autoRes.direction,
        accountName: autoRes.accountName,
        date: autoRes.date,
        matchedParseRuleIds: autoRes.matchedParseRuleIds,
      };
    }
    const s = parseSentence(text, categories, accounts, 'expense', refNow, pRules);
    return {
      merchant: s.merchant,
      amount: s.amount,
      direction: s.direction,
      accountName: s.account?.name,
      date: s.date,
      matchedParseRuleIds: s.matchedParseRuleIds,
    };
  };

  const beforeSentence = parseSentence(
    rawText,
    categories,
    accounts,
    'expense',
    refNow,
    existingParseRules
  );
  const diagnosticTrace = beforeSentence.trace ?? [];
  const beforeParsed = runParse(rawText, existingParseRules);

  const alreadyMatches =
    (expected.merchant === undefined || beforeParsed.merchant.trim() === expected.merchant.trim()) &&
    (expected.amount === undefined ||
      (typeof beforeParsed.amount === 'number' &&
        Math.abs(beforeParsed.amount - expected.amount) < 0.01)) &&
    (expected.direction === undefined ||
      (beforeParsed.direction ?? 'expense') === expected.direction) &&
    (expected.accountName === undefined || beforeParsed.accountName === expected.accountName) &&
    (expected.date === undefined ||
      (typeof beforeParsed.date === 'number' &&
        Math.abs(beforeParsed.date - expected.date) < 60_000));

  if (alreadyMatches) {
    return {
      ok: false,
      error: '当前解析规则已能正确识别这笔账单，无需再新增解析规则。',
    };
  }

  const rawLower = rawText.toLowerCase();
  const scoreRuleRelevance = (r: ParseRule) => {
    let score = 0;
    const toks = `${r.trigger ?? ''}|${r.pattern}`
      .split(/[|&]/)
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.length >= 2);
    for (const tok of toks) {
      if (rawLower.includes(tok)) score += 10;
    }
    return score;
  };
  // 精简上下文：只带最相关的 6 条已有规则，把上下文预算留给推理与 JSON
  const consultedRules = [...existingParseRules]
    .filter((r) => r.enabled)
    .sort((a, b) => {
      const diff = scoreRuleRelevance(b) - scoreRuleRelevance(a);
      if (diff !== 0) return diff;
      return (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0);
    })
    .slice(0, 6);
  const existingRulesText =
    consultedRules.length > 0
      ? consultedRules
          .map(
            (r, idx) =>
              `${idx + 1}. [${r.kind}] trigger="${r.trigger ?? ''}" pattern="${r.pattern}" replacement="${r.replacement ?? ''}" -> ${describeParseRule(r)}`
          )
          .join('\n')
      : '（当前暂无自定义进化规则，仅运行内置 5 步管线）';

  const distinctiveTokens = extractDistinctiveTokens(
    masked,
    historicalTxns,
    expected.direction ?? beforeParsed.direction
  );

  // 本地先做精确行坐标证据定位 + 零误伤泛化候选预筛
  const evidence = locateBillEvidence(masked, beforeParsed, expected, refNow);
  const verifiedPlans = synthesizeVerifiedCandidates({
    rawText,
    beforeParsed,
    expected,
    evidence,
    distinctiveTokens,
    existingParseRules,
    accounts,
    historicalTxns,
    runParse,
  });

  const verifiedHintsText =
    verifiedPlans.length > 0
      ? verifiedPlans
          .map((p, idx) => {
            const jsonStr = JSON.stringify({
              rules: p.rules.map((r) => ({
                kind: r.kind,
                trigger: r.trigger ?? '',
                pattern: r.pattern,
                replacement: r.replacement ?? '',
                summary: r.summary,
              })),
            });
            return `参考方案${idx + 1}（已沙盒预验 0 误伤，泛化分 ${p.generalityScore}）：${jsonStr}`;
          })
          .join('\n')
      : '';

  const system =
    '你是离线记账软件的「解析规则架构师」。\n' +
    '请先在思考区用150字以内直奔根因（不要重复抄写原文），再立即输出严谨的 JSON。\n\n' +
    '规则执行管线顺序（固定）：\n' +
    '- 前置阶段：noise_line（整行屏蔽）→ amount_extract(replacement="exclude") → direction_hint（强制锁定方向）\n' +
    '- 后置阶段：direction_hint → amount_extract(prefer) → account_alias → time_extract → merchant_extract → merchant_normalize\n\n' +
    '7 种可用规则类型 kind：\n' +
    '1) direction_hint: 方向锁定（pattern 为原文特征词，replacement 填 "income" / "expense" / "transfer"）\n' +
    '2) noise_line: 整行屏蔽干扰行（pattern 为干扰行关键词，replacement 留空）\n' +
    '3) merchant_extract: 按标签提取商户名（pattern 必须是原文实际存在的字段标签如“交易对象”“交易摘要”，严禁把商户值填进 pattern！replacement 填 "same_line"、"next_line" 或折行居中时的 "prev_line"，引擎会自动清理无感支付等括号尾巴）\n' +
    '4) merchant_normalize: 商户名归一化或去后缀（pattern 为原关键词或 "*"，replacement 填目标名或留空表示剔除）\n' +
    '5) amount_extract: 指定或屏蔽金额行（pattern 为金额行关键词，replacement 填 "prefer" 或 "exclude"）\n' +
    '6) account_alias: 账户别名映射（pattern 为原文支付渠道词，replacement 填可用账户列表里的准确名称）\n' +
    '7) time_extract: 交易时间提取（pattern 为时间标签，replacement 填 "same_line" 或 "next_line"）\n\n' +
    '严格约束：\n' +
    '- 务必以【本地程序精准定位证据】为准，绝不编造原文不存在的字段标签！\n' +
    '- 如果下方提供了【沙盒已预验零误伤候选思路】，你可以直接采纳并优化它的 trigger/summary/reason，或提出泛化性更强的规则；优先用平台/模板级 trigger（支持 `|` 或、`&` 且），避免把单一商户名写死成 trigger。\n' +
    '- 能用 1 条规则解决绝不写 2 条；最终只输出一个纯 JSON 对象：\n' +
    '{"rules":[{"kind":"...","trigger":"...","pattern":"...","replacement":"...","summary":"一句话说明","reason":"诊断原因"}]}';

  const baseUser = [
    '【账单原文（按行，已脱敏）】',
    numberedLines,
    '',
    evidence.summaryLines.length > 0
      ? `【本地程序精准定位证据（事实坐标）】\n${evidence.summaryLines.join('\n')}`
      : '',
    distinctiveTokens.length > 0
      ? `【高区分度触发词参考】${distinctiveTokens.join('、')}`
      : '',
    verifiedHintsText
      ? `【沙盒已预验零误伤候选思路（可直接采纳精炼或自行改进）】\n${verifiedHintsText}`
      : '',
    '【内置解析器诊断轨迹】',
    diagnosticTrace.length > 0 ? diagnosticTrace.join('\n') : '（无特殊覆盖轨迹）',
    '',
    `【当前本地已有解析规则（共 ${existingParseRules.length} 条，展示最相关 ${consultedRules.length} 条）】`,
    existingRulesText,
    '',
    `【原识别结果】商户：${beforeParsed.merchant || '空'}，金额：${beforeParsed.amount ?? '空'}，方向：${beforeParsed.direction ?? '默认支出'}，账户：${beforeParsed.accountName ?? '未识别'}${expected.date !== undefined ? `，时间：${fmtDateTimeShort(beforeParsed.date)}` : ''}`,
    `【用户期望结果】商户：${expected.merchant ?? beforeParsed.merchant}，金额：${expected.amount ?? beforeParsed.amount ?? '空'}，方向：${expected.direction ?? beforeParsed.direction ?? '支出'}，账户：${expected.accountName ?? beforeParsed.accountName ?? '未指定'}${expected.date !== undefined ? `，时间：${fmtDateTimeShort(expected.date)}` : ''}`,
    accounts.length > 0 ? `【可用账户列表】${accounts.map((a) => a.name).join('、')}` : '',
    '请先简短推理根因（150字内），再直接输出 {"rules":[...]} JSON。',
  ]
    .filter(Boolean)
    .join('\n');

  let lastFeedback = '';
  let lastDetailedFeedback = '';
  let latestThinking = '';
  const attemptLogs: string[] = [];

  const emit = (stage: string, round: number, thinking: string) => {
    onProgress?.({
      stage,
      round,
      maxRounds: MAX_ROUNDS,
      diagnosticTrace,
      consultedRulesCount: existingParseRules.length,
      thinkingStream: thinking,
      attemptLogs: [...attemptLogs],
    });
  };

  const buildProposal = (
    chosenCandidates: CandidateRuleDraft[],
    chosenSandbox: SandboxResult
  ): ParseProposal => {
    const afterSample = formatPreviewSample(chosenSandbox.after);
    const finalized = chosenCandidates.map((c) => ({ ...c, afterSample }));
    const hasEvolved = finalized.some((c) => c.origin === 'ai_evolved');
    return {
      id: uid(),
      origin: hasEvolved ? 'ai_evolved' : 'ai_new',
      rule: finalized[0],
      extraRules: finalized.length > 1 ? finalized.slice(1) : undefined,
      thinkingText: latestThinking ? latestThinking.slice(-2400) : undefined,
      diagnosticTrace,
      historicalCheckedCount: chosenSandbox.historicalCheckedCount,
      beforePreview: {
        merchant: chosenSandbox.before.merchant,
        amount: chosenSandbox.before.amount,
        direction: chosenSandbox.before.direction,
        accountName: beforeParsed.accountName,
        date: beforeParsed.date,
      },
      afterPreview: {
        merchant: chosenSandbox.after.merchant,
        amount: chosenSandbox.after.amount,
        direction: chosenSandbox.after.direction,
        accountName: chosenSandbox.after.accountName,
        date: chosenSandbox.after.date,
      },
      regressionChangedCount: chosenSandbox.regressionChangedCount,
      bonusFixedCount: chosenSandbox.bonusFixedCount,
      status: 'pending',
      createdAt: Date.now(),
    };
  };

  for (let attempt = 0; attempt < MAX_ROUNDS; attempt++) {
    if (signal?.cancelled) {
      return { ok: false, error: '已取消', thinkingStream: latestThinking, attemptLogs };
    }

    const round = attempt + 1;
    emit(
      `正在查阅本地 ${existingParseRules.length} 条规则并深度思考（第 ${round}/${MAX_ROUNDS} 轮）...`,
      round,
      latestThinking
    );

    const userPrompt =
      attempt === 0
        ? baseUser
        : `${baseUser}\n\n【前几轮试跑记录与精确诊断，严禁重复相同错误参数】\n${attemptLogs.join('\n')}\n最新精确诊断：\n${lastDetailedFeedback || lastFeedback}`;

    const aiRes = await completer<AiParseRuleResponse>({
      system,
      user: userPrompt,
      maxTokens: 1600,
      temperature: attempt === 0 ? 0.15 : 0.25,
      fallbackSchema: PARSE_RULE_JSON_SCHEMA,
      signal,
      onProgress: ({ thinking }) => {
        if (thinking) {
          latestThinking = thinking;
          emit(`离线模型深度思考中（第 ${round}/${MAX_ROUNDS} 轮）...`, round, latestThinking);
        }
      },
    });

    if (signal?.cancelled) {
      return { ok: false, error: '已取消', thinkingStream: latestThinking, attemptLogs };
    }

    if (aiRes.thinkingText) {
      latestThinking = aiRes.thinkingText;
    }

    if (!aiRes.ok) {
      lastFeedback = aiRes.error;
      lastDetailedFeedback = `输出解析失败：${aiRes.error}。请直接输出合法 JSON：{"rules":[...]}`;
      attemptLogs.push(`第 ${round} 轮：${aiRes.error}`);
      emit(`第 ${round} 轮输出格式未通过，准备重试...`, round, latestThinking);
      continue;
    }

    const rawItems = Array.isArray((aiRes.data as any).rules)
      ? ((aiRes.data as any).rules as AiParseRuleItem[])
      : [aiRes.data as AiParseRuleItem];

    const candidates: CandidateRuleDraft[] = [];
    const claimedReplaceIds = new Set<string>();
    const unsafeReasons: string[] = [];

    for (const item of rawItems.slice(0, 2)) {
      if (!item || !VALID_KINDS.has(item.kind)) continue;
      const pattern = (item.pattern ?? '').trim();
      if (!pattern) continue;
      const trigger = item.trigger?.trim() || undefined;
      const replacement = item.replacement?.trim() || undefined;

      const unsafe = isUnsafeParseRule({ kind: item.kind, trigger, pattern, replacement });
      if (unsafe) {
        unsafeReasons.push(unsafe);
        continue;
      }

      const nextTrig = (trigger ?? '').toLowerCase();
      const nextPat = pattern.toLowerCase();
      const existingSame = existingParseRules.find(
        (r) =>
          !claimedReplaceIds.has(r.id) &&
          r.kind === item.kind &&
          (r.pattern.toLowerCase() === nextPat ||
            (nextTrig.length > 0 && (r.trigger ?? '').toLowerCase() === nextTrig))
      );
      if (existingSame) claimedReplaceIds.add(existingSame.id);

      candidates.push({
        kind: item.kind,
        origin: existingSame ? 'ai_evolved' : 'ai_new',
        trigger,
        pattern,
        replacement,
        summary:
          (item.summary ?? '').trim() ||
          describeParseRule({
            kind: item.kind,
            trigger,
            pattern,
            replacement,
            summary: '',
          }),
        reason: (item.reason ?? '').trim() || undefined,
        beforeSample: formatPreviewSample(beforeParsed),
        afterSample: '',
        replacesRuleId: existingSame?.id,
      });
    }

    if (candidates.length === 0) {
      lastFeedback = unsafeReasons[0] ?? '未产出合法的 kind 或 pattern';
      lastDetailedFeedback = `上轮规则被安全校验拒绝：${lastFeedback}`;
      attemptLogs.push(`第 ${round} 轮：${lastFeedback}`);
      continue;
    }

    emit(`正在沙盒回放校验历史账单（第 ${round}/${MAX_ROUNDS} 轮）...`, round, latestThinking);

    const ruleSubsets: Array<typeof candidates> = [candidates];
    if (candidates.length > 1) {
      for (const single of candidates) {
        ruleSubsets.push([single]);
      }
    }

    let chosenCandidates = candidates;
    let chosenSandbox = validateParseRuleInSandbox({
      candidates,
      existingRules: existingParseRules,
      rawText,
      expected,
      historicalTxns,
      accounts,
      runParse,
    });

    const regCountOf = (sb: SandboxResult) =>
      sb.regressionChangedCount + (sb.goldenRegressionCount ?? 0);

    if (ruleSubsets.length > 1) {
      const evaluated = ruleSubsets.map((sub, idx) => ({
        sub,
        sb:
          idx === 0
            ? chosenSandbox
            : validateParseRuleInSandbox({
                candidates: sub,
                existingRules: existingParseRules,
                rawText,
                expected,
                historicalTxns,
                accounts,
                runParse,
              }),
      }));
      const passing = evaluated.filter((e) => e.sb.ok);
      if (passing.length > 0) {
        passing.sort((a, b) => {
          const regDiff = regCountOf(a.sb) - regCountOf(b.sb);
          if (regDiff !== 0) return regDiff;
          if (a.sb.matchedExpectedCount !== b.sb.matchedExpectedCount) {
            return b.sb.matchedExpectedCount - a.sb.matchedExpectedCount;
          }
          if (a.sub.length !== b.sub.length) {
            return a.sub.length - b.sub.length;
          }
          return b.sb.bonusFixedCount - a.sb.bonusFixedCount;
        });
        chosenCandidates = passing[0].sub;
        chosenSandbox = passing[0].sb;
      }
    }

    const summaryDesc = chosenCandidates.map((c) => describeParseRule(c)).join('；');

    if (!chosenSandbox.ok) {
      lastFeedback = chosenSandbox.reason ?? '沙箱验证未改善当前识别结果';
      const submittedJson = JSON.stringify(
        chosenCandidates.map((c) => ({
          kind: c.kind,
          trigger: c.trigger ?? '',
          pattern: c.pattern,
          replacement: c.replacement ?? '',
        }))
      );
      const diagLines = (chosenSandbox.ruleDiagnostics ?? [])
        .map((d) => `  · [${d.kind}] pattern="${d.pattern}" → ${d.detail}`)
        .join('\n');
      lastDetailedFeedback = [
        `上轮提交参数：${submittedJson}`,
        diagLines ? `逐条命中诊断：\n${diagLines}` : '',
        `沙箱结果：${lastFeedback}（试跑后：${formatPreviewSample(chosenSandbox.after)}）`,
        verifiedPlans.length > 0
          ? '提示：请参考上方【本地程序精准定位证据】或直接采纳并优化【沙盒已预验零误伤候选思路】中的方案！'
          : '提示：请严格对照【本地程序精准定位证据】修正 kind/pattern/replacement 后重试。',
      ]
        .filter(Boolean)
        .join('\n');
      attemptLogs.push(`第 ${round} 轮尝试「${summaryDesc}」→ 未通过（${lastFeedback}）`);
      continue;
    }

    const totalRegressions = regCountOf(chosenSandbox);
    const mergedRegSamples = [
      ...chosenSandbox.regressionSamples,
      ...(chosenSandbox.goldenRegressionSamples ?? []),
    ].slice(0, 2);

    if (totalRegressions > 0 && attempt < MAX_ROUNDS - 1) {
      const sampleDetail =
        mergedRegSamples.length > 0 ? `；误伤示例：${mergedRegSamples.join('；')}` : '';
      lastFeedback = `该规则把 ${totalRegressions} 笔原本识别正确的账单改坏了${sampleDetail}`;
      lastDetailedFeedback = `${lastFeedback}。请从【高区分度触发词参考】收窄 trigger（支持 & 组合条件），或参考【沙盒已预验零误伤候选思路】重试`;
      attemptLogs.push(
        `第 ${round} 轮尝试「${summaryDesc}」→ 误伤 ${totalRegressions} 笔账单${
          chosenSandbox.bonusFixedCount > 0 ? `（另顺带修好 ${chosenSandbox.bonusFixedCount} 笔）` : ''
        }`
      );
      continue;
    }
    if (chosenSandbox.regressionChangedCount > 2 || (chosenSandbox.goldenRegressionCount ?? 0) > 0) {
      const sampleDetail =
        mergedRegSamples.length > 0 ? `（${mergedRegSamples.join('；')}）` : '';
      lastFeedback = `该规则改坏了 ${totalRegressions} 笔标准或历史账单${sampleDetail}，风险过高`;
      lastDetailedFeedback = lastFeedback;
      attemptLogs.push(`第 ${round} 轮尝试「${summaryDesc}」→ 风险拦截（误伤 ${totalRegressions} 笔）`);
      continue;
    }

    const checkedTotal =
      chosenSandbox.historicalCheckedCount + (chosenSandbox.goldenCheckedCount ?? 0);
    const bonusText =
      chosenSandbox.bonusFixedCount > 0 ? `，顺带修好 ${chosenSandbox.bonusFixedCount} 笔旧单` : '';
    attemptLogs.push(
      `第 ${round} 轮验证通过「${summaryDesc}」（回放 ${checkedTotal} 笔，误伤 ${totalRegressions} 笔${bonusText}）`
    );

    return { ok: true, proposal: buildProposal(chosenCandidates, chosenSandbox) };
  }

  // 智能收敛保底：若 3 轮自由生成均未过沙盒，但本地已通过完整沙盒+黄金集验出 0 误伤泛化方案，则稳妥收敛采用
  if (verifiedPlans.length > 0 && !signal?.cancelled) {
    const best = verifiedPlans[0];
    const desc = best.rules.map((c) => describeParseRule(c)).join('；');
    const checkedTotal =
      best.sandbox.historicalCheckedCount + (best.sandbox.goldenCheckedCount ?? 0);
    attemptLogs.push(
      `已收敛至沙盒零误伤最优泛化方案「${desc}」（回放 ${checkedTotal} 笔，误伤 0 笔）`
    );
    emit('已通过沙盒零误伤校验，生成进化提案', MAX_ROUNDS, latestThinking);
    return { ok: true, proposal: buildProposal(best.rules, best.sandbox) };
  }

  return {
    ok: false,
    error: `离线模型 ${MAX_ROUNDS} 轮深度诊断后仍未能稳妥修正（${lastFeedback || '结果未达预期'}），已保护原解析规则不被破坏。`,
    thinkingStream: latestThinking,
    attemptLogs,
  };
}
