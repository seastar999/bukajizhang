import {
  Account,
  Direction,
  ParseRule,
  Txn,
} from './types';
import { normalizeBankKey } from './accountGroups';

/**
 * 声明式解析规则引擎（纯 JS，零 React Native 依赖，同步打包进 native/generated/auto-engine.js）。
 *
 * 规则分两阶段执行：
 * 1) pre：在内置解析前，过滤特定噪声行 / 屏蔽干扰金额行 / 锁定收支方向
 * 2) post：在内置解析后，按触发条件修正商户提取、名称归一化、实付金额定位、账户映射与时间
 */

export type PreParseOutput = {
  cleanedInput: string;
  matchedIds: string[];
  hitCountById: Record<string, number>;
  directionOverride?: Direction;
};

export type PostParseTarget = {
  amount?: number;
  direction?: Direction;
  account?: Account;
  merchant: string;
  date?: number;
  payText?: string;
};

export type SandboxExpectation = {
  merchant?: string;
  amount?: number;
  direction?: Direction;
  accountName?: string;
  date?: number;
};

export type RuleDiagnostic = {
  summary: string;
  kind: ParseRule['kind'];
  trigger?: string;
  pattern: string;
  replacement?: string;
  triggerMatched: boolean;
  matchedInRun: boolean;
  detail: string;
};

export type SandboxResult = {
  ok: boolean;
  reason?: string;
  before: {
    merchant: string;
    amount?: number;
    direction?: Direction;
    accountName?: string;
    date?: number;
    matchedParseRuleIds?: string[];
  };
  after: {
    merchant: string;
    amount?: number;
    direction?: Direction;
    accountName?: string;
    date?: number;
    matchedParseRuleIds?: string[];
  };
  historicalCheckedCount: number;
  regressionChangedCount: number;
  bonusFixedCount: number;
  regressionSamples: string[];
  goldenCheckedCount?: number;
  goldenRegressionCount?: number;
  goldenRegressionSamples?: string[];
  matchedExpectedCount: number;
  totalExpectedCount: number;
  ruleDiagnostics?: RuleDiagnostic[];
};

/** 归一化规则匹配时的空白、全角空格与冒号 */
function normalizeMatchText(s: string): string {
  return (s ?? '')
    .replace(/\u3000/g, ' ')
    .replace(/：/g, ':')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * 支持 `|`（或）与 `&`（且）：
 * 如 `招商银行&银联代付|红果短剧` 表示 `(招商银行 AND 银联代付) OR 红果短剧`
 */
export function matchesTokens(haystack: string, spec?: string): boolean {
  if (!spec || !spec.trim()) return true;
  const orBranches = spec
    .split('|')
    .map((p) => p.trim())
    .filter(Boolean);
  if (orBranches.length === 0) return true;
  const hay = normalizeMatchText(haystack);
  return orBranches.some((branch) => {
    const andTerms = branch
      .split('&')
      .map((t) => normalizeMatchText(t))
      .filter(Boolean);
    return andTerms.length > 0 && andTerms.every((term) => hay.includes(term));
  });
}

const GENERIC_GLOBAL_WORDS = new Set([
  '元', '金额', '实付', '支付', '付款', '收款', '交易', '成功', '时间', '日期',
  '商户', '银行', '账单', '余额', '订单', '转入', '转出', '转账', '备注', '分类',
]);

/** 拦截无触发词且过宽的危险规则，避免新用户/冷启动阶段破坏普通账单 */
export function isUnsafeParseRule(
  rule: Pick<ParseRule, 'kind' | 'trigger' | 'pattern' | 'replacement'>
): string | undefined {
  const pat = (rule.pattern ?? '').trim();
  if (!pat || !/[\u4e00-\u9fa5A-Za-z0-9*]/.test(pat)) {
    return '规则匹配模式为空或仅包含符号';
  }
  const hasTrigger = !!(rule.trigger && rule.trigger.trim());
  if (!hasTrigger && pat === '*' && rule.kind === 'merchant_normalize') {
    return '通配符 * 归一化必须设置触发词 trigger';
  }
  if (!hasTrigger && (rule.kind === 'noise_line' || rule.kind === 'direction_hint')) {
    if (pat === '*') {
      return '噪声屏蔽或方向规则不能在无触发词时使用通配符 *';
    }
    const branches = pat.split('|').map((b) => b.trim()).filter(Boolean);
    for (const br of branches) {
      const andTerms = br.split('&').map((t) => t.trim()).filter(Boolean);
      const allTooShort = andTerms.length > 0 && andTerms.every((t) => [...t].length < 2);
      if (allTooShort) {
        return `无触发词时禁止使用过短匹配词「${br}」`;
      }
      if (andTerms.length === 1 && GENERIC_GLOBAL_WORDS.has(andTerms[0].toLowerCase())) {
        return `无触发词时禁止使用泛用词「${andTerms[0]}」，请补充 trigger 或 & 组合条件`;
      }
    }
  }
  if (rule.kind === 'merchant_extract' && pat === '*') {
    return 'merchant_extract 必须指定原文字段标签，不能使用通配符 *';
  }
  if (rule.kind === 'account_alias' && !(rule.replacement ?? '').trim()) {
    return 'account_alias 缺少目标账户名称';
  }
  return undefined;
}

/**
 * 解析金额字符串，安全区分千分位逗号（1,234.56 / 12,345）与 OCR 逗号小数点（9,42）。
 */
export function parseMoneyToken(raw: string): number | undefined {
  const s = (raw ?? '').trim();
  if (!s) return undefined;
  let normalized = s;
  // 合法千分位金额必须以 1-9 开头；"0,500" / "0,300" 是小数点误读为逗号 + 尾部图标误读为 0
  if (/^0,(\d{2})0?$/.test(s)) {
    normalized = s.replace(/^0,(\d{2})0?$/, '0.$1');
  } else if (/^(\d+)\.(\d{2})0$/.test(s)) {
    // 人民币最多两位小数，"0.500" / "0.300" 还原为 "0.50" / "0.30"
    normalized = s.slice(0, -1);
  } else if (/^0(\d{2})0?$/.test(s)) {
    // 小数点漏读（如 "050" / "0500" / "0300" → "0.50" / "0.30"）
    normalized = s.replace(/^0(\d{2})0?$/, '0.$1');
  } else if (/^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d{1,2})?$/.test(s)) {
    normalized = s.replace(/,/g, '');
  } else if (/^\d{1,7},\d{1,2}$/.test(s)) {
    normalized = s.replace(',', '.');
  } else {
    normalized = s.replace(/,/g, '');
  }
  const v = Number(normalized);
  return Number.isFinite(v) && v > 0 ? v : undefined;
}

function parseMoneyFromLine(line: string): number | undefined {
  const s = (line ?? '')
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 65248))
    // 精准还原数字间 OCR 错点小数（0·500 → 0.50，28·50 → 28.50），再清理游离中圆点（保留招行 + ·1.00 兼容）
    .replace(/(\d)[·•](\d{2})0(?!\d)/g, '$1.$2')
    .replace(/(\d)[·•](\d{1,2})(?!\d)/g, '$1.$2')
    .replace(/[·•]/g, '')
    .replace(/(?<=[+\-¥￥])\s*[Oo](?=[.,]?\d)/g, '0')
    .replace(/(?<=[+\-¥￥])\s*[lI](?=[.,]?\d)/g, '1')
    .replace(/(\d)[Oo](?=[.,]?\d)/g, '$10')
    .replace(/(\d)[lI](?=[.,]?\d)/g, '$11')
    // 剔除掩码卡号与括号尾号，防止「招商银行(8842) 实付 28.50」误取 8842
    .replace(/\*{2,}\s*\d{4}\b/g, ' ')
    .replace(/[（(]\s*\d{4}\s*[)）]/g, ' ')
    .replace(/(?:尾号|卡号|后四位|末四位)[为是:：\s]*\d{4}/g, ' ');
  // 若同行同时出现外币与人民币折算金额（如 USD 9.99 约合人民币 ¥72.30），优先取人民币金额
  const rmbM = s.match(
    /(?:折合人民币|约合人民币|人民币|RMB|CNY|[¥￥])\s*[-−+]?\s*(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{1,7}(?:[.,]\d{1,2})?)/i
  );
  if (rmbM) {
    const rv = parseMoneyToken(rmbM[1]);
    if (rv && rv <= 10_000_000) return rv;
  }
  const m = s.match(/(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{1,7}(?:[.,]\d{1,2})?)/);
  if (!m) return undefined;
  const v = parseMoneyToken(m[1]);
  return v && v <= 10_000_000 ? v : undefined;
}

/** 校验构造出的本地日历时间未发生月份/日期溢出 */
export function buildValidatedDate(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0
): number | undefined {
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59 ||
    second < 0 ||
    second > 59
  ) {
    return undefined;
  }
  const d = new Date(year, month - 1, day, hour, minute, second);
  if (
    d.getFullYear() !== year ||
    d.getMonth() !== month - 1 ||
    d.getDate() !== day ||
    d.getHours() !== hour ||
    d.getMinutes() !== minute ||
    d.getSeconds() !== second
  ) {
    return undefined;
  }
  const ts = d.getTime();
  return Number.isFinite(ts) ? ts : undefined;
}

function normalizeHourByPeriod(hour: number, period?: string): number {
  if ((period === '下午' || period === '晚上') && hour < 12) return hour + 12;
  if (period === '中午' && hour < 11) return hour + 12;
  if (period === '凌晨' && hour === 12) return 0;
  return hour;
}

/**
 * 统一日期时间提取：支持 YYYY-MM-DD / YYYY/MM/DD / YYYY.MM.DD / YYYY年M月D日、
 * 无年份 M月D日 / MM-DD HH:mm（跨年回退）、以及 今天/昨天/前天。
 */
export function parseDateTimeText(
  text: string,
  refNow = Date.now(),
  opts?: { requireTime?: boolean }
): number | undefined {
  const s = (text ?? '')
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 65248))
    .replace(/：/g, ':');

  // 1) 完整年月日（支持 - / . 年月日）
  const full = s.match(
    /(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?[\sT]*(?:(\d{1,2}):(\d{2})(?::(\d{2}))?)?/
  );
  if (full && (!opts?.requireTime || full[4] !== undefined)) {
    const ts = buildValidatedDate(
      Number(full[1]),
      Number(full[2]),
      Number(full[3]),
      Number(full[4] ?? 0),
      Number(full[5] ?? 0),
      Number(full[6] ?? 0)
    );
    if (ts) return ts;
  }
  if (opts?.requireTime) return undefined;

  // 2) 无年份：12月8日 14:25 或 12-08 14:25（若超过当前 7 天则回退至去年）
  const now = new Date(refNow);
  const noYearZh = s.match(
    /(\d{1,2})月(\d{1,2})日?\s*(?:(上午|中午|下午|晚上|凌晨)\s*)?(\d{1,2})\s*:\s*(\d{2})(?::(\d{2}))?/
  );
  if (noYearZh) {
    const hour = normalizeHourByPeriod(Number(noYearZh[4]), noYearZh[3]);
    const year = now.getFullYear();
    let ts = buildValidatedDate(
      year,
      Number(noYearZh[1]),
      Number(noYearZh[2]),
      hour,
      Number(noYearZh[5]),
      Number(noYearZh[6] ?? 0)
    );
    if (ts && ts - now.getTime() > 7 * 24 * 60 * 60 * 1000) {
      ts =
        buildValidatedDate(
          year - 1,
          Number(noYearZh[1]),
          Number(noYearZh[2]),
          hour,
          Number(noYearZh[5]),
          Number(noYearZh[6] ?? 0)
        ) ?? ts;
    }
    if (ts) return ts;
  }

  const noYearDash = s.match(
    /(?:^|[^\d.])(\d{1,2})[-/](\d{1,2})\s+(?:(上午|中午|下午|晚上|凌晨)\s*)?(\d{1,2})\s*:\s*(\d{2})(?::(\d{2}))?/
  );
  if (noYearDash) {
    const hour = normalizeHourByPeriod(Number(noYearDash[4]), noYearDash[3]);
    const year = now.getFullYear();
    let ts = buildValidatedDate(
      year,
      Number(noYearDash[1]),
      Number(noYearDash[2]),
      hour,
      Number(noYearDash[5]),
      Number(noYearDash[6] ?? 0)
    );
    if (ts && ts - now.getTime() > 7 * 24 * 60 * 60 * 1000) {
      ts =
        buildValidatedDate(
          year - 1,
          Number(noYearDash[1]),
          Number(noYearDash[2]),
          hour,
          Number(noYearDash[5]),
          Number(noYearDash[6] ?? 0)
        ) ?? ts;
    }
    if (ts) return ts;
  }

  // 3) 相对日期：今天 / 昨天 / 前天
  const rel = s.match(
    /(今天|昨天|前天)[\s\n]*(上午|中午|下午|晚上|凌晨)?[\s\n]*(\d{1,2})\s*:\s*(\d{2})(?::(\d{2}))?/
  );
  if (rel) {
    const back = rel[1] === '昨天' ? 1 : rel[1] === '前天' ? 2 : 0;
    const hour = normalizeHourByPeriod(Number(rel[3]), rel[2]);
    const base = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
    const ts = buildValidatedDate(
      base.getFullYear(),
      base.getMonth() + 1,
      base.getDate(),
      hour,
      Number(rel[4]),
      Number(rel[5] ?? 0)
    );
    if (ts) return ts;
  }

  return undefined;
}

const SPOKEN_CN_DIGITS: Record<string, number> = {
  零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
};

function parseSpokenSmallInt(raw?: string): number | undefined {
  if (!raw) return undefined;
  const s = raw.trim();
  if (/^\d{1,2}$/.test(s)) return Number(s);
  if (s === '十') return 10;
  if (s.includes('十')) {
    const [a, b] = s.split('十');
    const tens = a ? SPOKEN_CN_DIGITS[a] : 1;
    const ones = b ? SPOKEN_CN_DIGITS[b] : 0;
    if (tens === undefined || ones === undefined) return undefined;
    return tens * 10 + ones;
  }
  if (s.length === 1 && SPOKEN_CN_DIGITS[s] !== undefined) return SPOKEN_CN_DIGITS[s];
  if (s.length === 2 && SPOKEN_CN_DIGITS[s[0]] !== undefined && SPOKEN_CN_DIGITS[s[1]] !== undefined) {
    return SPOKEN_CN_DIGITS[s[0]] * 10 + SPOKEN_CN_DIGITS[s[1]];
  }
  return undefined;
}

export function formatRelativeDateTimeLabel(ts: number, refNow = Date.now()): string {
  const d = new Date(ts);
  const now = new Date(refNow);
  const dDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const nDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const diffDays = Math.round((nDay - dDay) / (24 * 60 * 60 * 1000));
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (diffDays === 0) return `今天 ${hh}:${mm}`;
  if (diffDays === 1) return `昨天 ${hh}:${mm}`;
  if (diffDays === 2) return `前天 ${hh}:${mm}`;
  return `${d.getMonth() + 1}月${d.getDate()}日 ${hh}:${mm}`;
}

export interface SpokenDateTimeMatch {
  date: number;
  matched: string;
  /** 纯时间词区间，可从商户名中剥离（早饭/午饭/夜宵等兼作菜名/分类词时不设） */
  stripSpan?: [number, number];
  /** 明确钟点数字区间（如 8点半 / 15:30），提取金额前屏蔽以防抢金额 */
  clockSpan?: [number, number];
  label: string;
}

/**
 * 口语/自然语言时间提取（仅用于单行一句话记账，不干扰多行账单截图）：
 * 支持「早上 / 今早 / 昨晚 / 昨天下午3点半 / 前天中午 / 上午十点 / 晚上八点二十 / 早饭 / 午饭」等。
 */
export function parseSpokenDateTime(
  text: string,
  refNow = Date.now()
): SpokenDateTimeMatch | undefined {
  const s = (text ?? '')
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 65248))
    .replace(/：/g, ':')
    .replace(/．/g, '.')
    // 等长屏蔽奶茶品牌「一点点」，防止「下午一点点奶茶」误解析出「一点」且保留原字符下标
    .replace(/一点点/g, '___');
  if (!s.trim()) return undefined;

  const now = new Date(refNow);
  const PERIOD_DEFAULT: Record<string, [number, number]> = {
    凌晨: [1, 0],
    半夜: [0, 30],
    深夜: [23, 0],
    清晨: [7, 0],
    一大早: [7, 30],
    早上: [8, 0],
    早晨: [8, 0],
    今早: [8, 0],
    今晨: [8, 0],
    昨早: [8, 0],
    早饭: [8, 0],
    早餐: [8, 0],
    上午: [10, 0],
    中午: [12, 0],
    晌午: [12, 0],
    今午: [12, 0],
    午饭: [12, 0],
    午餐: [12, 0],
    下午: [15, 0],
    傍晚: [18, 0],
    黄昏: [18, 0],
    晚上: [19, 30],
    晚间: [19, 30],
    夜里: [21, 0],
    今晚: [19, 30],
    昨晚: [19, 30],
    昨夜: [21, 0],
    前晚: [19, 30],
    晚饭: [19, 0],
    晚餐: [19, 0],
    夜宵: [22, 0],
    宵夜: [22, 0],
  };

  const WEEKDAY_MAP: Record<string, number> = {
    日: 0,
    天: 0,
    一: 1,
    二: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
  };

  // 1) 统一匹配：可选日期（M月D号 / 上个月D号 / 上周X / 孤立周X / 昨天等） + 可选时段 + 可选钟点（点半/点一刻/点零五/HH:mm/H.mm）
  //    注意：
  //    - 不带「分」的分钟数排除紧跟「块/元/毛/角」，避免「早上8点5块」吞掉「5块」
  //    - 点号钟点「1.30」仅允许两位合法分钟 [0-5]\d，且排除紧跟货币/量级词
  const re =
    /(?:(上个?月|\d{1,2}月)(\d{1,2})[日号]|(上周|上个周|上礼拜|上个礼拜|这周|本周|这礼拜|本礼拜|周|星期|礼拜)([一二三四五六日天])|(大前天|前天|前晚|昨天|昨日|昨晚|昨早|昨夜|今天|今日|今早|今晨|今午|今晚))?\s*(凌晨|半夜|深夜|清晨|一大早|早上|早晨|上午|中午|晌午|下午|傍晚|黄昏|晚上|晚间|夜里)?\s*(?:(\d{1,2}|[零〇一二两三四五六七八九十]{1,3})\s*(?:点(?:(半|一刻|三刻|整)|([零〇一二三四五六七八九十\d]{1,3})分|((?:[0-5]\d|零[一二三四五六七八九]|十[一二三四五六七八九]?|[二三四五]十[一二三四五六七八九]?))(?![零〇一二三四五六七八九十\d块元毛角]))?|:([0-5]\d)|\.([0-5]\d)(?![\d块元毛角万千百])))?/;

  const scanRe = new RegExp(re.source, 'g');
  let bestMatch: RegExpExecArray | undefined;
  let bestScore = -1;
  let m: RegExpExecArray | null;
  while ((m = scanRe.exec(s)) !== null) {
    if (!m[0]) {
      scanRe.lastIndex += 1;
      continue;
    }
    const monthTok = m[1];
    const mdayTok = m[2];
    const weekPrefix = m[3];
    const weekDayChar = m[4];
    const dayTok = m[5];
    const perTok = m[6];
    const hourTok = m[7];
    const minWord = m[8];
    const minZhExplicit = m[9];
    const minZhBare = m[10];
    const minColon = m[11];
    const minDot = m[12];

    const beforeChar = m.index > 0 ? s[m.index - 1] : '';
    const afterChar = s[m.index + m[0].length] ?? '';

    // 防止「每周三 / 下周三 / 每礼拜五」被当成过去日期
    if (
      weekPrefix &&
      (weekPrefix === '周' || weekPrefix === '星期' || weekPrefix === '礼拜') &&
      /[每下]/.test(beforeChar)
    ) {
      continue;
    }

    const hasDatePrefix = !!(monthTok || weekPrefix || dayTok);
    const hasDayOrPeriod = hasDatePrefix || !!perTok;

    // 防止「3.5元 / 三点五元」被当成钟点
    if (!hasDayOrPeriod && /[块元毛角]/.test(afterChar)) continue;

    // 校验钟点部分合法性
    let hasValidClock = false;
    if (hourTok !== undefined) {
      const parsedH = parseSpokenSmallInt(hourTok);
      const hourOk = parsedH !== undefined && parsedH >= 0 && parsedH <= 23;
      if (!hourOk) {
        if (!hasDayOrPeriod) continue;
      } else if (minDot !== undefined) {
        // 点号分隔钟点（下午1.30 / 昨天2.30 / 中午12.30 / 1.30买奶茶15）：
        // 紧前是金额符号/消费动词时是钱不是钟点（如「下午花了1.30」）
        const prefixBeforeHour = s.slice(
          Math.max(0, m.index),
          m.index + m[0].lastIndexOf(hourTok)
        );
        const charBeforeHour =
          prefixBeforeHour.trim().slice(-1) || beforeChar;
        const looksMoneyPrefix = /[¥￥+\-*/=花付买卖赚收转共]/.test(charBeforeHour);
        if (!looksMoneyPrefix && !/[块元毛角万千百]/.test(afterChar)) {
          if (hasDayOrPeriod) {
            hasValidClock = true;
          } else {
            // 裸「1.30买奶茶15」：只有句中还存在其它金额且紧跟非数字中文动作/名词时才当钟点
            const restOutside = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length);
            const hasOtherAmount =
              /\d+(?:\.\d{1,2})?/.test(restOutside) ||
              /[零〇一壹二两三四五六七八九十百千万]+[块元毛角]/.test(restOutside);
            if (hasOtherAmount && /[\u4e00-\u9fa5]/.test(afterChar) && !/[块元毛角万千百]/.test(afterChar)) {
              hasValidClock = true;
            }
          }
        }
      } else if (
        minWord !== undefined ||
        minColon !== undefined ||
        minZhExplicit !== undefined ||
        minZhBare !== undefined
      ) {
        // 「一点半 / 两点零五 / 八点二十 / 13:30 / 8点15分」都是强钟点
        hasValidClock = true;
      } else if (hasDayOrPeriod && m[0].includes('点')) {
        // 「早上8点 / 昨天三点」
        hasValidClock = true;
      }
    }

    // 仅有裸小数/裸数字且无日期时段前缀，跳过
    if (!hasDayOrPeriod && !hasValidClock) continue;

    // 若整段只是「下午」且紧接「茶」（如「三点一刻喝下午茶」），不要让它赢过真正的钟点「三点一刻」
    const isAfternoonTeaOnly =
      m[0].trim() === '下午' && s.slice(m.index, m.index + 3) === '下午茶';
    const score =
      (hasValidClock ? 100 : 0) +
      (hasDatePrefix ? 40 : 0) +
      (perTok ? 20 : 0) +
      m[0].trim().length -
      (isAfternoonTeaOnly ? 50 : 0);

    if (score > bestScore) {
      bestScore = score;
      bestMatch = m;
    }
  }

  if (bestMatch) {
    const full = bestMatch[0];
    const monthTok = bestMatch[1];
    const mdayTok = bestMatch[2];
    const weekPrefix = bestMatch[3];
    const weekDayChar = bestMatch[4];
    const dayTok = bestMatch[5];
    const perTok = bestMatch[6];
    const hourTok = bestMatch[7];
    const minWord = bestMatch[8];
    const minZh = bestMatch[9] ?? bestMatch[10];
    const minColon = bestMatch[11];
    const minDot = bestMatch[12];

    let targetYear = now.getFullYear();
    let targetMonth = now.getMonth() + 1;
    let targetDay = now.getDate();
    let isPastDay = false;
    let hasNumericDate = false;

    if (monthTok && mdayTok) {
      let mo: number;
      if (monthTok === '上个月' || monthTok === '上月') {
        mo = targetMonth - 1;
        if (mo < 1) {
          mo = 12;
          targetYear -= 1;
        }
      } else {
        mo = Number(monthTok.replace('月', ''));
      }
      const da = Number(mdayTok);
      let candidate = buildValidatedDate(targetYear, mo, da, 12, 0, 0);
      if (
        monthTok !== '上个月' &&
        monthTok !== '上月' &&
        candidate &&
        candidate - now.getTime() > 7 * 24 * 60 * 60 * 1000
      ) {
        candidate = buildValidatedDate(targetYear - 1, mo, da, 12, 0, 0) ?? candidate;
        targetYear -= 1;
      }
      if (!candidate) return undefined;
      targetMonth = mo;
      targetDay = da;
      hasNumericDate = true;
      const candDay = new Date(targetYear, targetMonth - 1, targetDay).getTime();
      const todayDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      isPastDay = candDay < todayDay;
    } else if (weekPrefix && weekDayChar && WEEKDAY_MAP[weekDayChar] !== undefined) {
      const targetDow = WEEKDAY_MAP[weekDayChar];
      const todayDow = now.getDay();
      // 按周一为一周起点计算本周/上周偏移
      const todayMonIdx = (todayDow + 6) % 7;
      const targetMonIdx = (targetDow + 6) % 7;
      let deltaDays = targetMonIdx - todayMonIdx;
      if (weekPrefix.startsWith('上')) {
        deltaDays -= 7;
      } else if (deltaDays > 0) {
        // 「这周X」若还没到则保持本周，避免跳太远；已过则为过去几天
        deltaDays -= 7;
      }
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + deltaDays);
      targetYear = d.getFullYear();
      targetMonth = d.getMonth() + 1;
      targetDay = d.getDate();
      isPastDay = deltaDays < 0;
    } else {
      let backDays = 0;
      if (dayTok === '大前天') backDays = 3;
      else if (dayTok === '前天' || dayTok === '前晚') backDays = 2;
      else if (
        dayTok === '昨天' ||
        dayTok === '昨日' ||
        dayTok === '昨晚' ||
        dayTok === '昨早' ||
        dayTok === '昨夜'
      ) {
        backDays = 1;
      }
      if (backDays > 0) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - backDays);
        targetYear = d.getFullYear();
        targetMonth = d.getMonth() + 1;
        targetDay = d.getDate();
        isPastDay = true;
      }
    }

    const effectivePeriod =
      perTok ??
      (dayTok === '今早' || dayTok === '今晨' || dayTok === '昨早'
        ? '早上'
        : dayTok === '今午'
          ? '中午'
          : dayTok === '今晚' || dayTok === '昨晚' || dayTok === '前晚'
            ? '晚上'
            : dayTok === '昨夜'
              ? '夜里'
              : undefined);

    let hour: number | undefined;
    let minute = 0;
    let hasExplicitClock = false;
    let clockSpan: [number, number] | undefined;

    const hasClockSep = full.includes('点') || full.includes(':') || minDot !== undefined;
    if (hourTok !== undefined && hasClockSep) {
      const parsedH = parseSpokenSmallInt(hourTok);
      if (parsedH !== undefined && parsedH >= 0 && parsedH <= 23) {
        hour = parsedH;
        hasExplicitClock = true;
        if (minColon !== undefined) minute = Number(minColon);
        else if (minDot !== undefined) minute = Number(minDot);
        else if (minWord === '半') minute = 30;
        else if (minWord === '一刻') minute = 15;
        else if (minWord === '三刻') minute = 45;
        else if (minZh !== undefined) {
          const pm = parseSpokenSmallInt(minZh);
          if (pm !== undefined && pm >= 0 && pm <= 59) minute = pm;
        }
        // 12 小时制按时段归一；未说时段时，日常「一点半~六点半」默认按下午 13:00~18:59（凌晨 0~6 点除外）
        if (
          (effectivePeriod === '下午' ||
            effectivePeriod === '傍晚' ||
            effectivePeriod === '黄昏' ||
            effectivePeriod === '晚上' ||
            effectivePeriod === '晚间' ||
            effectivePeriod === '夜里') &&
          hour < 12
        ) {
          hour += 12;
        } else if (
          (effectivePeriod === '晚上' || effectivePeriod === '晚间' || effectivePeriod === '夜里') &&
          hour === 12 &&
          minute === 0
        ) {
          hour = 23;
          minute = 59;
        } else if (effectivePeriod === '中午' && hour >= 1 && hour <= 4) {
          hour += 12;
        } else if ((effectivePeriod === '凌晨' || effectivePeriod === '半夜') && hour === 12) {
          hour = 0;
        } else if (
          !effectivePeriod &&
          minColon === undefined &&
          hour >= 1 &&
          hour <= 6 &&
          (isPastDay || now.getHours() >= 7)
        ) {
          hour += 12;
        }
        // 从日期/时段前缀之后开始定位 hourTok，避免「一大早一点半」误命中「一大早」里的「一」
        const datePrefixLen =
          (monthTok && mdayTok ? monthTok.length + mdayTok.length + 1 : 0) +
          (weekPrefix?.length ?? 0) +
          (weekDayChar?.length ?? 0) +
          (dayTok?.length ?? 0) +
          (perTok?.length ?? 0);
        const hIdx = full.indexOf(hourTok, datePrefixLen);
        if (hIdx >= 0) {
          clockSpan = [bestMatch.index + (hasNumericDate ? 0 : hIdx), bestMatch.index + full.length];
        }
      }
    }

    if (!clockSpan && hasNumericDate) {
      // 「12月8号买衣服」无钟点时也要把「12月8号」屏蔽出金额候选区
      clockSpan = [bestMatch.index, bestMatch.index + full.length];
    }

    if (hour === undefined) {
      if (effectivePeriod && PERIOD_DEFAULT[effectivePeriod]) {
        [hour, minute] = PERIOD_DEFAULT[effectivePeriod];
      } else {
        // 仅说了「昨天 / 前天 / 大前天 / 12月8号 / 上周三」没说时段：用中午 12:00；仅说「今天」则不覆盖当前时间
        if (!isPastDay && !hasNumericDate && !weekPrefix) return undefined;
        hour = 12;
        minute = 0;
      }
    }

    let ts = buildValidatedDate(targetYear, targetMonth, targetDay, hour, minute, 0);
    if (!ts) return undefined;

    // 仅说「早上 / 中午 / 晚上」或今天日期未指定具体钟点且落在今天未来时刻时，钳到当前时间，不产生未来账单
    if (!isPastDay && !hasExplicitClock && ts > refNow) {
      ts = refNow;
    }

    // 像「下午茶」这种词，不要把「下午」从商户名里硬删导致变成孤立「茶」
    const isAfternoonTea =
      full.trim() === '下午' && s.slice(bestMatch.index, bestMatch.index + 3) === '下午茶';
    return {
      date: ts,
      matched: full.trim(),
      stripSpan: isAfternoonTea ? undefined : [bestMatch.index, bestMatch.index + full.length],
      clockSpan,
      label: formatRelativeDateTimeLabel(ts, refNow),
    };
  }

  // 2) 兜底：仅提到了餐次词（早饭 / 早餐 / 午饭 / 午餐 / 晚饭 / 晚餐 / 夜宵 / 宵夜），不从商户/分类词里删掉
  const mealM = s.match(/(早饭|早餐|午饭|午餐|晚饭|晚餐|夜宵|宵夜)/);
  if (mealM) {
    const [mh, mm] = PERIOD_DEFAULT[mealM[1]];
    let ts = buildValidatedDate(now.getFullYear(), now.getMonth() + 1, now.getDate(), mh, mm, 0);
    if (!ts) return undefined;
    if (ts > refNow) ts = refNow;
    return {
      date: ts,
      matched: mealM[1],
      label: formatRelativeDateTimeLabel(ts, refNow),
    };
  }

  return undefined;
}

const MONEY_CN_DIGITS: Record<string, number> = {
  零: 0,
  〇: 0,
  一: 1,
  壹: 1,
  二: 2,
  两: 2,
  贰: 2,
  三: 3,
  叁: 3,
  四: 4,
  肆: 4,
  五: 5,
  伍: 5,
  六: 6,
  陆: 6,
  七: 7,
  柒: 7,
  八: 8,
  捌: 8,
  九: 9,
  玖: 9,
};
const MONEY_CN_UNITS: Record<string, number> = {
  十: 10,
  拾: 10,
  百: 100,
  佰: 100,
  千: 1000,
  仟: 1000,
};

function parseChineseMoneyInt(token: string): number | undefined {
  const s = (token ?? '').trim();
  if (!s) return undefined;
  if (/^\d+$/.test(s)) return Number(s);
  if (s.includes('万')) {
    const [hi, lo = ''] = s.split('万');
    const hiVal = hi ? parseChineseMoneyInt(hi) : 1;
    if (hiVal === undefined) return undefined;
    if (!lo) return hiVal * 10_000;
    if (lo.length === 1 && MONEY_CN_DIGITS[lo] !== undefined && MONEY_CN_DIGITS[lo] > 0) {
      return hiVal * 10_000 + MONEY_CN_DIGITS[lo] * 1000;
    }
    const loClean = lo.replace(/^[零〇]/, '');
    const loVal = loClean ? parseChineseMoneyInt(loClean) : 0;
    if (loVal === undefined) return undefined;
    return hiVal * 10_000 + loVal;
  }
  const abbr = s.match(
    /^([一壹二两贰三叁四肆五伍六陆七柒八捌九玖])([百佰千仟])([一壹二两三四五六七八九])$/
  );
  if (abbr) {
    const head = MONEY_CN_DIGITS[abbr[1]];
    const unit = MONEY_CN_UNITS[abbr[2]];
    const tail = MONEY_CN_DIGITS[abbr[3]];
    if (head !== undefined && unit && tail !== undefined) {
      return head * unit + tail * (unit / 10);
    }
  }
  let total = 0;
  let num = 0;
  let hasAny = false;
  for (const ch of s) {
    if (MONEY_CN_DIGITS[ch] !== undefined) {
      num = MONEY_CN_DIGITS[ch];
      hasAny = true;
    } else if (MONEY_CN_UNITS[ch] !== undefined) {
      const u = MONEY_CN_UNITS[ch];
      if (num === 0 && u === 10 && total === 0) num = 1;
      total += num * u;
      num = 0;
      hasAny = true;
    } else {
      return undefined;
    }
  }
  return hasAny ? total + num : undefined;
}

function parseChineseMoneyFloat(token: string): number | undefined {
  const s = (token ?? '').trim();
  if (!s) return undefined;
  if (/^\d+(?:\.\d{1,2})?$/.test(s)) return Number(s);
  if (s.includes('点')) {
    const [intPart, decPart = ''] = s.split('点');
    const intVal = intPart ? parseChineseMoneyInt(intPart) : 0;
    if (intVal === undefined) return undefined;
    const decDigits = [...decPart]
      .slice(0, 2)
      .map((c) => (MONEY_CN_DIGITS[c] !== undefined ? String(MONEY_CN_DIGITS[c]) : /\d/.test(c) ? c : ''))
      .join('');
    if (!decDigits) return intVal;
    return Number(`${intVal}.${decDigits}`);
  }
  return parseChineseMoneyInt(s);
}

/**
 * 从单行口语短句中提取中文数字金额（支持键盘手动输入「五块 / 二十五块五 / 五毛 / 花了六十八 / 卖了两百五」）。
 * 会先屏蔽「一点点 / 万达 / 零钱通 / 一卡通 / 七十一」等专有名词与「两个包子 / 三杯奶茶」等数量词。
 */
export function extractSpokenChineseMoney(
  text: string
): { amount: number; range: [number, number] } | undefined {
  if (!text) return undefined;
  let masked = text;
  const PROTECTED = [
    '一卡通', '万达广场', '万达', '万象城', '百盛', '百果园', '全家', '全季',
    '千问', '七天', '七十一', '零钱通', '零钱', '十里', '一点点', '一鸣', '三只松鼠',
    '五芳斋', '八合里', '九毛九', '十分', '一半', '一下', '一起', '一直', '一般', '一共',
  ];
  for (const w of PROTECTED) {
    if (masked.includes(w)) {
      masked = masked.split(w).join(' '.repeat(w.length));
    }
  }

  const CN_NUM = '[零〇一壹二两贰三叁四肆五伍六陆七柒八捌九玖十拾百佰千仟万点\\d]+';

  // 1) 「二十五块五 / 三块零五 / 一块五毛 / 五块钱」
  const yuanJiaoRe = new RegExp(
    `(${CN_NUM})(?:块钱|块|元)(?:([零〇]?[一二三四五六七八九\\d])(?:[毛角])?|([一二三四五六七八九\\d])分)(?:([零〇一二三四五六七八九\\d])分?)?`,
    'g'
  );
  const m1 = yuanJiaoRe.exec(masked);
  if (m1) {
    const yuan = parseChineseMoneyFloat(m1[1]);
    if (yuan !== undefined) {
      let cents = 0;
      if (m1[2]) {
        const clean = m1[2].replace(/^[零〇]/, '');
        const d = MONEY_CN_DIGITS[clean] ?? (/^\d$/.test(clean) ? Number(clean) : 0);
        cents += m1[2].startsWith('零') || m1[2].startsWith('〇') ? d : d * 10;
      }
      if (m1[3]) {
        cents += MONEY_CN_DIGITS[m1[3]] ?? (/^\d$/.test(m1[3]) ? Number(m1[3]) : 0);
      }
      if (m1[4]) {
        const clean = m1[4].replace(/^[零〇]/, '');
        cents += MONEY_CN_DIGITS[clean] ?? (/^\d$/.test(clean) ? Number(clean) : 0);
      }
      const val = Math.round((yuan + cents / 100) * 100) / 100;
      if (val > 0 && val <= 10_000_000) {
        return { amount: val, range: [m1.index, m1.index + m1[0].length] };
      }
    }
  }

  // 2) 「五块 / 五块钱 / 三十八元 / 一百二十三点五元」
  const yuanRe = new RegExp(`(${CN_NUM})(?:块钱|块|元)`, 'g');
  const m2 = yuanRe.exec(masked);
  if (m2) {
    const val = parseChineseMoneyFloat(m2[1]);
    if (val !== undefined && val > 0 && val <= 10_000_000) {
      return { amount: Math.round(val * 100) / 100, range: [m2.index, m2.index + m2[0].length] };
    }
  }

  // 3) 「五毛 / 八角钱」
  const jiaoRe = /([一二三四五六七八九\d])(?:毛|角)(?:钱)?/g;
  const m3 = jiaoRe.exec(masked);
  if (m3) {
    const d = MONEY_CN_DIGITS[m3[1]] ?? (/^\d$/.test(m3[1]) ? Number(m3[1]) : undefined);
    if (d !== undefined && d > 0) {
      return { amount: Math.round(d * 10) / 100, range: [m3.index, m3.index + m3[0].length] };
    }
  }

  // 4) 记账动词后无单位中文数（如「花了六十八 / 卖了两百五 / 赚了一万二」；排除紧跟量词的「买了两个包子」）
  const verbRe =
    /(?:花了|花|付了|付|消费|支出|收入|赚了|赚到|赚|挣了|挣到|发了|工资|收到|收了|收|卖出|卖了|卖掉|卖给|卖|买入|买进|买了|买|出掉|出了|退了|退回|报销|打车|转了|转账|给了|给|共|一共)\s*([零〇一壹二两贰三叁四肆五伍六陆七柒八捌九玖十拾百佰千仟万点]+)(?![个杯瓶碗份张本件只斤包盒条根双套台辆次趟天岁号楼层排座])/g;
  let m4: RegExpExecArray | null;
  while ((m4 = verbRe.exec(masked)) !== null) {
    const nRaw = m4[1];
    // 排除单个「一/二/两」（如「买一杯」「吃一顿」的半截输入）
    if ([...nRaw].length < 2 && !/十/.test(nRaw)) continue;
    const val = parseChineseMoneyFloat(nRaw);
    if (val !== undefined && val > 0 && val <= 10_000_000) {
      const start = m4.index + m4[0].lastIndexOf(nRaw);
      return { amount: Math.round(val * 100) / 100, range: [start, start + nRaw.length] };
    }
  }

  // 5) 句尾或独立多字中文复合数字（如「吃饭 六十八 / 奶茶 十五 / 工资 八千五」，排除后接量词）
  const bareRe =
    /([零〇一壹二两贰三叁四肆五伍六陆七柒八捌九玖]*[十拾百佰千仟万][零〇一壹二两贰三叁四肆五伍六陆七柒八捌九玖十拾百佰千仟万点]*)(?![个杯瓶碗份张本件只斤包盒条根双套台辆次趟天岁号楼层排座])/g;
  let lastBare: { amount: number; range: [number, number] } | undefined;
  let m5: RegExpExecArray | null;
  while ((m5 = bareRe.exec(masked)) !== null) {
    const val = parseChineseMoneyFloat(m5[1]);
    if (val !== undefined && val > 0 && val <= 10_000_000) {
      lastBare = { amount: Math.round(val * 100) / 100, range: [m5.index, m5.index + m5[0].length] };
    }
  }
  return lastBare;
}

/**
 * 从单行口语短句中提取「千/万缩写金额」（如 1.5k、1k2、2.5w、1万2、3千5、2百5）。
 * 严格排除 4K 显示器 / 65W 快充 / 万达 等非金额词，确保零误伤。
 */
export function extractSpokenScaleMoney(
  text: string
): { amount: number; range: [number, number] } | undefined {
  if (!text) return undefined;
  let masked = text;
  const PROTECTED = [
    '万达广场', '万达', '万象城', '百盛', '百果园', '千问', '万科', '百草味', '百事',
  ];
  for (const w of PROTECTED) {
    if (masked.includes(w)) {
      masked = masked.split(w).join(' '.repeat(w.length));
    }
  }
  const TECH_AFTER =
    /^\s*(?:的\s*)?(?:屏|电视|显示器|画质|像素|视频|电影|快充|充电|充|瓦|功率|灯泡|电源|适配器|镜头|风扇|音箱|空调|米|公里|步|字)/;

  // 1) 1k2 / 2k5 / 1.5k / 2.5w / 3w（排除紧邻英文标识符与 4K屏/65W快充）
  const kwRe = /(?<![A-Za-z0-9.])(\d{1,3}(?:\.\d{1,2})?)([kKwW])(\d)?(?![A-Za-z0-9])/g;
  let mk: RegExpExecArray | null;
  while ((mk = kwRe.exec(masked)) !== null) {
    const after = masked.slice(mk.index + mk[0].length);
    if (TECH_AFTER.test(after)) continue;
    const base = Number(mk[1]);
    const unit = mk[2].toLowerCase();
    const tail = mk[3] ? Number(mk[3]) : undefined;
    if (!Number.isFinite(base) || base <= 0) continue;
    // 若同时写了小数点和尾数（如 1.5k2）不合法
    if (tail !== undefined && mk[1].includes('.')) continue;
    // 防误伤 65W/100W（无金额动词时，大整数 W 极可能是功率）
    if (unit === 'w' && base >= 20 && !mk[1].includes('.') && tail === undefined) {
      if (!/工资|奖金|年终奖|收入|存款|首付|买房|买车|赚|挣|转|发|收|还|花|付|卖|进账|到账/.test(masked)) {
        continue;
      }
    }
    const mult = unit === 'w' ? 10_000 : 1_000;
    const val =
      tail !== undefined ? base * mult + tail * (mult / 10) : Math.round(base * mult * 100) / 100;
    if (val > 0 && val <= 10_000_000) {
      return { amount: val, range: [mk.index, mk.index + mk[0].length] };
    }
  }

  // 2) 阿拉伯数字 + 中文量级：1.5万 / 1万2 / 3千5 / 2百5 / 2.5千
  const zhUnitRe = /(?<![\d.])(\d{1,4}(?:\.\d{1,2})?)(万|千|百)(\d)?(?![\d个杯瓶碗份张本件只斤包盒条根双套台辆次趟天岁号楼层排座人折米])/g;
  let mz: RegExpExecArray | null;
  while ((mz = zhUnitRe.exec(masked)) !== null) {
    const base = Number(mz[1]);
    const unit = mz[2];
    const tail = mz[3] ? Number(mz[3]) : undefined;
    if (!Number.isFinite(base) || base <= 0) continue;
    if (tail !== undefined && mz[1].includes('.')) continue;
    const mult = unit === '万' ? 10_000 : unit === '千' ? 1_000 : 100;
    const val =
      tail !== undefined ? base * mult + tail * (mult / 10) : Math.round(base * mult * 100) / 100;
    if (val > 0 && val <= 10_000_000) {
      return { amount: val, range: [mz.index, mz.index + mz[0].length] };
    }
  }

  return undefined;
}

/** 计算声明式解析规则的特异性分值：带 trigger 且 & 组合条件越多的精准规则得分越高 */
export function getParseRuleSpecificity(
  r: Pick<ParseRule, 'trigger' | 'pattern'>
): number {
  const trig = (r.trigger ?? '').trim();
  const pat = (r.pattern ?? '').trim();
  let score = 0;
  if (trig) {
    score += 100;
    const trigAnds = trig
      .split('|')
      .reduce((max, b) => Math.max(max, b.split('&').filter((x) => x.trim()).length), 0);
    score += trigAnds * 20 + Math.min(trig.length, 24);
  }
  if (pat && pat !== '*') {
    const patAnds = pat
      .split('|')
      .reduce((max, b) => Math.max(max, b.split('&').filter((x) => x.trim()).length), 0);
    score += patAnds * 10 + Math.min(pat.length, 20);
  }
  return score;
}

export function applyPreParseRules(
  input: string,
  parseRules: ParseRule[] = []
): PreParseOutput {
  // 前置规则中 direction_hint 先命中先锁定，因此按特异性从高到低排，让最精准规则优先锁定方向
  const active = parseRules
    .filter((r) => r.enabled && !isUnsafeParseRule(r))
    .sort((a, b) => getParseRuleSpecificity(b) - getParseRuleSpecificity(a));
  if (active.length === 0 || !input) {
    return { cleanedInput: input, matchedIds: [], hitCountById: {} };
  }

  let lines = input.split('\n');
  const matchedSet = new Set<string>();
  const hitCountById: Record<string, number> = {};
  let directionOverride: Direction | undefined;

  for (const r of active) {
    if (!matchesTokens(input, r.trigger)) continue;

    if (r.kind === 'noise_line' && r.pattern.trim()) {
      const nextLines = lines.filter((l) => !matchesTokens(l, r.pattern));
      if (nextLines.length < lines.length && nextLines.some((l) => l.trim().length > 0)) {
        lines = nextLines;
        matchedSet.add(r.id);
        hitCountById[r.id] = (hitCountById[r.id] ?? 0) + 1;
      }
    } else if (
      r.kind === 'amount_extract' &&
      r.replacement === 'exclude' &&
      r.pattern.trim()
    ) {
      let changed = false;
      lines = lines.map((l) => {
        if (!matchesTokens(l, r.pattern)) return l;
        const stripped = l.replace(/\d[\d,]*(?:[.,]\d{1,2})?/g, '').trim();
        changed = true;
        return stripped;
      });
      if (changed) {
        matchedSet.add(r.id);
        hitCountById[r.id] = (hitCountById[r.id] ?? 0) + 1;
      }
    } else if (
      !directionOverride &&
      r.kind === 'direction_hint' &&
      r.pattern.trim() &&
      matchesTokens(input, r.pattern)
    ) {
      const dir = r.replacement?.trim();
      if (dir === 'expense' || dir === 'income' || dir === 'transfer') {
        directionOverride = dir;
        matchedSet.add(r.id);
        hitCountById[r.id] = (hitCountById[r.id] ?? 0) + 1;
      }
    }
  }

  return {
    cleanedInput: lines.join('\n'),
    matchedIds: [...matchedSet],
    hitCountById,
    directionOverride,
  };
}

const POST_STAGE_ORDER: Record<ParseRule['kind'], number> = {
  direction_hint: 0,
  amount_extract: 1,
  account_alias: 2,
  time_extract: 3,
  merchant_extract: 4,
  merchant_normalize: 5,
  noise_line: 99,
};

function hasUnclosedOpenParen(s: string): boolean {
  return (s.match(/[（(]/g)?.length ?? 0) > (s.match(/[）)]/g)?.length ?? 0);
}

function isShortClosingParenFrag(s: string): boolean {
  return s.length <= 8 && /[）)]/.test(s) && !/[（(]/.test(s);
}

function cleanExtractedMerchantValue(raw: string): string {
  return (raw ?? '')
    .replace(/^[：:\s]+/, '')
    .replace(/[>＞\s]+$/, '')
    .replace(/\s*[（(][^）)]*(?:无感支付|免密支付|扫码支付|在线支付|自动扣款|快捷支付)[）)]\s*$/, '')
    .replace(/\s*[（(](?:无感支|免密支|扫码支|在线支)\s*$/, '')
    .replace(/\s*[-—·]\s*(?:免密扣款|免密支付|自动扣款|自动扣费|快捷支付)\s*$/, '')
    .trim();
}

export function applyPostParseRules(
  result: PostParseTarget,
  originalText: string,
  accounts: Account[],
  parseRules: ParseRule[] = [],
  preMatchedIds: string[] = []
): string[] {
  // 按固定语义管线顺序执行；同阶段内按特异性从低到高排（泛规则先跑、精准规则后跑覆盖），
  // 确保带 trigger / 多条件 & 的精准规则永远胜过宽泛规则
  const active = parseRules
    .filter((r) => r.enabled && !isUnsafeParseRule(r))
    .sort(
      (a, b) =>
        (POST_STAGE_ORDER[a.kind] ?? 50) - (POST_STAGE_ORDER[b.kind] ?? 50) ||
        getParseRuleSpecificity(a) - getParseRuleSpecificity(b)
    );
  const matched = new Set<string>(preMatchedIds);
  if (active.length === 0) return [...matched];

  const lines = originalText
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const preMatchedDirection = active.some(
    (r) => r.kind === 'direction_hint' && matched.has(r.id)
  );

  for (const r of active) {
    if (!matchesTokens(originalText, r.trigger)) continue;

    if (r.kind === 'direction_hint' && matchesTokens(originalText, r.pattern)) {
      if (preMatchedDirection) continue;
      const dir = r.replacement?.trim();
      if (dir === 'expense' || dir === 'income' || dir === 'transfer') {
        result.direction = dir;
        matched.add(r.id);
      }
    } else if (
      r.kind === 'amount_extract' &&
      r.replacement !== 'exclude' &&
      r.pattern.trim()
    ) {
      let picked: number | undefined;
      for (let i = 0; i < lines.length; i++) {
        if (!matchesTokens(lines[i], r.pattern)) continue;
        picked = parseMoneyFromLine(lines[i]);
        if (!picked && i + 1 < lines.length) {
          picked = parseMoneyFromLine(lines[i + 1]);
        }
        if (picked) break;
      }
      if (picked && picked > 0) {
        result.amount = picked;
        matched.add(r.id);
      }
    } else if (r.kind === 'merchant_extract' && r.pattern.trim()) {
      const orBranches = r.pattern
        .split('|')
        .map((p) => p.trim())
        .filter(Boolean);
      let extracted: string | undefined;
      for (let i = 0; i < lines.length && !extracted; i++) {
        const line = lines[i];
        const lowerLine = line.toLowerCase();
        const colonIdx = line.search(/[:：]/);
        for (const branch of orBranches) {
          if (!matchesTokens(line, branch)) continue;
          const andTerms = branch.split('&').map((t) => t.trim()).filter(Boolean);
          const anchor = andTerms[andTerms.length - 1] ?? branch;
          const idx = lowerLine.indexOf(anchor.toLowerCase());
          if (idx < 0) continue;
          const after = line
            .slice(idx + anchor.length)
            .replace(/^[\s:：]+/, '')
            .replace(/[>＞\s]+$/, '')
            .trim();
          const inValueSide = colonIdx >= 0 && idx > colonIdx;
          if (r.replacement === 'next_line') {
            if (!inValueSide && i + 1 < lines.length) {
              let v = lines[i + 1];
              if (hasUnclosedOpenParen(v) && i + 2 < lines.length && isShortClosingParenFrag(lines[i + 2])) {
                v = v + lines[i + 2];
              }
              extracted = cleanExtractedMerchantValue(v);
            }
          } else if (r.replacement === 'prev_line') {
            if (!inValueSide && i > 0) {
              let v = lines[i - 1];
              if (hasUnclosedOpenParen(v) && after && isShortClosingParenFrag(after)) {
                v = v + after;
              }
              extracted = cleanExtractedMerchantValue(v);
            }
          } else if (
            after.length >= 2 ||
            (after.length >= 1 &&
              isShortClosingParenFrag(after) &&
              i > 0 &&
              hasUnclosedOpenParen(lines[i - 1]))
          ) {
            let v = after;
            if (isShortClosingParenFrag(v) && i > 0 && hasUnclosedOpenParen(lines[i - 1])) {
              v = lines[i - 1] + v;
            } else if (hasUnclosedOpenParen(v) && i + 1 < lines.length && isShortClosingParenFrag(lines[i + 1])) {
              v = v + lines[i + 1];
            }
            extracted = cleanExtractedMerchantValue(v);
          } else if (!inValueSide && idx === 0 && i + 1 < lines.length) {
            let v = lines[i + 1];
            if (isShortClosingParenFrag(v) && i > 0 && hasUnclosedOpenParen(lines[i - 1])) {
              v = lines[i - 1] + v;
            } else if (hasUnclosedOpenParen(v) && i + 2 < lines.length && isShortClosingParenFrag(lines[i + 2])) {
              v = v + lines[i + 2];
            }
            extracted = cleanExtractedMerchantValue(v);
          }
          if (extracted && extracted.length >= 2) break;
        }
      }
      if (extracted && extracted.length >= 2) {
        result.merchant = extracted.slice(0, 32).trim();
        matched.add(r.id);
      }
    } else if (r.kind === 'merchant_normalize' && r.pattern.trim()) {
      const repRaw = (r.replacement ?? '').trim();
      const rep = repRaw === 'strip' ? '' : repRaw;
      if (r.pattern.trim() === '*') {
        if (rep && result.merchant) {
          result.merchant = rep;
          matched.add(r.id);
        }
      } else if (
        matchesTokens(result.merchant, r.pattern) ||
        (!!r.trigger && matchesTokens(originalText, r.pattern))
      ) {
        if (rep) {
          result.merchant = rep;
          matched.add(r.id);
        } else {
          const parts = r.pattern.split('|').map((x) => x.trim()).filter(Boolean);
          let nextName = result.merchant;
          for (const p of parts) {
            if (nextName.includes(p)) nextName = nextName.split(p).join(' ');
          }
          nextName = nextName.replace(/\s+/g, ' ').trim();
          if (nextName.length >= 2 && nextName !== result.merchant) {
            result.merchant = nextName;
            matched.add(r.id);
          }
        }
      }
    } else if (r.kind === 'account_alias' && r.pattern.trim() && r.replacement?.trim()) {
      const ctx = `${originalText} ${result.payText ?? ''}`;
      if (matchesTokens(ctx, r.pattern)) {
        const targetName = r.replacement.trim();
        const isCredit = (a: Account) =>
          a.cardType === 'credit' || a.kind === 'liability' || /信用卡/.test(a.name);
        const wantCredit = /信用卡/.test(targetName) || /信用卡/.test(r.pattern);
        const wantDebit = /储蓄卡|借记卡/.test(targetName) || /储蓄卡|借记卡/.test(r.pattern);
        const targetBankKey = normalizeBankKey(targetName);

        const matchesTarget = (a: Account) => {
          if (a.name === targetName) return true;
          if (a.name.includes(targetName) || targetName.includes(a.name)) return true;
          if (
            targetBankKey &&
            (a.group === 'bank' || !!a.bankId || /银行|储蓄卡|借记卡|信用卡/.test(a.name)) &&
            normalizeBankKey(a.name) === targetBankKey
          ) {
            return true;
          }
          return false;
        };

        const found =
          accounts.find(
            (a) =>
              a.name === targetName &&
              (!wantCredit || isCredit(a)) &&
              (!wantDebit || !isCredit(a))
          ) ??
          accounts.find(
            (a) =>
              matchesTarget(a) &&
              (!wantCredit || isCredit(a)) &&
              (!wantDebit || !isCredit(a))
          ) ??
          accounts.find(matchesTarget);

        if (found) {
          result.account = found;
          matched.add(r.id);
        }
      }
    } else if (r.kind === 'time_extract' && r.pattern.trim()) {
      let pickedDate: number | undefined;
      for (let i = 0; i < lines.length && !pickedDate; i++) {
        const line = lines[i];
        if (!matchesTokens(line, r.pattern)) continue;
        if (r.replacement === 'next_line') {
          if (i + 1 < lines.length) pickedDate = parseDateTimeText(lines[i + 1]);
        } else {
          pickedDate = parseDateTimeText(line);
          if (!pickedDate && i + 1 < lines.length) {
            pickedDate = parseDateTimeText(lines[i + 1]);
          }
        }
      }
      if (pickedDate) {
        result.date = pickedDate;
        matched.add(r.id);
      }
    }
  }

  const preSet = new Set(preMatchedIds);
  const orderedMatched = [
    ...preMatchedIds,
    ...parseRules.filter((r) => !preSet.has(r.id) && matched.has(r.id)).map((r) => r.id),
  ];
  return orderedMatched;
}

/** 把结构化解析规则翻译成人话，方便在首页提案卡和规则页展示 */
export function describeParseRule(
  rule: Pick<ParseRule, 'kind' | 'trigger' | 'pattern' | 'replacement' | 'summary'>
): string {
  if (rule.summary && rule.summary.trim()) return rule.summary.trim();
  const trig = rule.trigger?.trim() ? `当原文含「${rule.trigger.trim()}」时，` : '';
  switch (rule.kind) {
    case 'noise_line':
      return `${trig}屏蔽含「${rule.pattern}」的干扰行`;
    case 'merchant_extract': {
      const pos =
        rule.replacement === 'next_line'
          ? '下一行'
          : rule.replacement === 'prev_line'
            ? '上一行'
            : '字段';
      return `${trig}从「${rule.pattern}」${pos}提取商户名`;
    }
    case 'merchant_normalize':
      return rule.replacement?.trim()
        ? `${trig}将「${rule.pattern}」归一化为「${rule.replacement.trim()}」`
        : `${trig}从商户名中剔除「${rule.pattern}」`;
    case 'amount_extract':
      return rule.replacement === 'exclude'
        ? `${trig}排除含「${rule.pattern}」行的金额干扰`
        : `${trig}优先取「${rule.pattern}」行作为金额`;
    case 'account_alias':
      return `${trig}识别到「${rule.pattern}」时关联账户「${rule.replacement ?? ''}」`;
    case 'direction_hint': {
      const label =
        rule.replacement === 'income'
          ? '收入'
          : rule.replacement === 'transfer'
            ? '互转'
            : '支出';
      return `${trig}包含「${rule.pattern}」时判定为${label}`;
    }
    case 'time_extract':
      return `${trig}优先从「${rule.pattern}」行提取交易时间`;
  }
}

/** 发给本地模型前做基础脱敏：抹掉手机号与超长敏感数字，保留 4 位尾号和金额 */
export function maskSensitiveText(raw: string): string {
  return (raw ?? '')
    .replace(/(^|[^\d])1[3-9]\d{9}(?!\d)/g, '$1[手机号]')
    .replace(/\d{12,}/g, '[长编号]');
}

/** 内置黄金基准账单：当用户历史账单极少（冷启动）时，防止宽泛规则误伤常见标准账单 */
export const DEFAULT_SANDBOX_GOLDEN_CASES: Array<{
  label: string;
  rawText: string;
  expect: { merchant?: string; amount: number; direction: Direction };
}> = [
  {
    label: '支付宝·地铁',
    rawText: '账单详情\n天津地铁\n-2.00\n交易成功\n支付时间\n2026-11-22 16:31:02\n付款方式\n余额宝',
    expect: { merchant: '天津地铁', amount: 2, direction: 'expense' },
  },
  {
    label: '支付宝·商业服务',
    rawText: '账单详情\n杭州深度求索\n-10.00\n交易成功\n2026-12-03 22:27:20\n付款方式\n余额宝＞\n收单机构\n招商银行股份有限公司',
    expect: { merchant: '杭州深度求索', amount: 10, direction: 'expense' },
  },
  {
    label: '微信·零钱通消费',
    rawText: '交易详情\n维他哥\n-20.00\n支付成功\n支付时间\n2026年12月2日17:08:21\n支付方式\n零钱通',
    expect: { merchant: '维他哥', amount: 20, direction: 'expense' },
  },
  {
    label: '银行短信·消费支出',
    rawText: '支出\n-20.00\n您尾号为6618的储蓄账户最新交易提醒：\n交易时间：2026/12/04 09:01:59\n交易类型：支出\n交易金额：20.00\n交易对象：星河理工大学（无感支付）',
    expect: { merchant: '星河理工大学', amount: 20, direction: 'expense' },
  },
  {
    label: '支付宝·余额宝转入',
    rawText: '账单详情\n余额宝＞\n50.00\n交易成功\n2026-12-08 05:30:04\n建设银行储蓄卡（6618）＞余额宝-单次转入',
    expect: { amount: 50, direction: 'transfer' },
  },
  {
    label: '银行·基金申购互转',
    rawText: '支出\n-50.00\n您尾号为6618的储蓄账户最新交易提醒：\n交易类型：支出\n交易金额：50.00\n交易对象：支付宝-蚂蚁基金\n交易摘要：基金申购',
    expect: { amount: 50, direction: 'transfer' },
  },
  {
    label: '银行卡·退款收入',
    rawText: '退款到账\n39.90\n付款方式\n招商银行储蓄卡(8842)',
    expect: { amount: 39.9, direction: 'income' },
  },
  {
    label: '微众银行·活期收益',
    rawText: '动账详情\n收益\n+O.84\n余额18,420.50元\n活期+\n2026-12-01 02:25',
    expect: { merchant: '收益', amount: 0.84, direction: 'income' },
  },
  {
    label: '美团·免密扣款',
    rawText: '账单详情\n美团骑行-免密扣款\n-2.10\n先用后付自动扣款成功\n支付方式\n微信支付\n先用后付扣费 实付2.10元',
    expect: { merchant: '美团骑行', amount: 2.1, direction: 'expense' },
  },
  {
    label: '招行·银联代付收入',
    rawText: '海南今日头条科技有限公司\n+ ·1.00\n余额¥5,54\n交易卡号 一卡通6214********8842\n交易时间 2026-12-08 14:25:52\n交易摘要 红果短剧，边看边赚钱\n银行交易类型 银联代付\n分类 他人转入＞',
    expect: { amount: 1, direction: 'income' },
  },
  {
    label: 'OCR中圆点小数·瑞幸',
    rawText: '账单详情\n瑞幸咖啡\n-28·50\n交易成功\n支付时间\n2026-12-16 09:15:22\n付款方式\n微信零钱',
    expect: { merchant: '瑞幸咖啡', amount: 28.5, direction: 'expense' },
  },
  {
    label: '独立退款页·山姆退款',
    rawText: '退款详情\n山姆会员商店\n退款金额 ¥69.90\n退款成功\n原路退回至 招商银行储蓄卡(8842)\n到账时间 2026-12-16 14:20:10',
    expect: { merchant: '山姆会员商店', amount: 69.9, direction: 'income' },
  },
  {
    label: '含退款记录按钮的正常消费（反例）',
    rawText: '账单详情\n海底捞火锅\n-188.00\n交易成功\n支付时间 2026-12-15 19:20:00\n付款方式 余额宝\n退款记录\n申请售后',
    expect: { merchant: '海底捞火锅', amount: 188, direction: 'expense' },
  },
  {
    label: '外币消费·人民币折算',
    rawText: '交易详情\nApple Services\nUSD 9.99\n折合人民币 ¥72.30\n交易成功\n交易时间 2026-12-16 10:02:11\n交易卡号 招商银行信用卡(4417)',
    expect: { merchant: 'Apple Services', amount: 72.3, direction: 'expense' },
  },
  {
    label: '京东国补·多重优惠实付',
    rawText: '订单详情\n京东自营数码旗舰店\n商品金额 ¥1,299.00\n政府补贴 -¥194.85\n店铺满减 -¥50.00\n淘金币抵扣 -¥4.15\n实付款 ¥1,050.00\n付款方式 京东白条',
    expect: { merchant: '京东自营数码旗舰店', amount: 1050, direction: 'expense' },
  },
  {
    label: '组合支付·零钱加银行卡',
    rawText: '账单详情\n盒马鲜生\n-86.40\n支付成功\n支付时间 2026-12-16 18:45:00\n支付方式 微信零钱(12.40)+招商银行储蓄卡(8842)(74.00)',
    expect: { merchant: '盒马鲜生', amount: 86.4, direction: 'expense' },
  },
  {
    label: '铁路12306·防抢车次与发车时间',
    rawText: '订单详情\n铁路12306\nG1234次 08车05A号\n2026年12月20日 09:30开\n实付金额 ¥243.50\n支付时间 2026-12-16 11:05:12\n付款方式 余额宝',
    expect: { merchant: '铁路12306', amount: 243.5, direction: 'expense' },
  },
  {
    label: 'Apple Pay 刷卡通知',
    rawText: '通过 Apple Pay 在 麦当劳 消费 ¥35.00\n招商银行储蓄卡 ****8842\n2026-12-16 12:18',
    expect: { merchant: '麦当劳', amount: 35, direction: 'expense' },
  },
  {
    label: '信用卡还款·防抢最低还款',
    rawText: '信用卡还款通知\n招商银行信用卡(4417)\n本期应还 3,240.50\n最低还款 324.05\n本次已还金额 1,500.00\n还款成功\n扣款账户 建设银行储蓄卡(6618)',
    expect: { amount: 1500, direction: 'transfer' },
  },
  {
    label: '支付宝碰一下·立减',
    rawText: '账单详情\n碰一下支付-7-11便利店\n-12.80\n交易成功\n订单金额 14.00\n碰一下立减 -1.20\n付款方式 余额宝',
    expect: { merchant: '7-11便利店', amount: 12.8, direction: 'expense' },
  },
  {
    label: '网约车·防抢里程与时长',
    rawText: '订单详情\n高德打车\n里程 8.5公里\n时长 18分钟\n优惠券 -5.00\n实付 23.40元\n支付成功\n支付方式 微信零钱',
    expect: { merchant: '高德打车', amount: 23.4, direction: 'expense' },
  },
  {
    label: '数字人民币·充钱包互转',
    rawText: '数字人民币\n充钱包\n100.00\n交易成功\n付款方式 招商银行储蓄卡(8842)\n2026-12-16 15:10:00',
    expect: { amount: 100, direction: 'transfer' },
  },
  {
    label: '一句话口语·互转',
    rawText: '从招行转余额宝 500',
    expect: { amount: 500, direction: 'transfer' },
  },
  {
    label: '一句话口语·对外转账防误伤',
    rawText: '转给张三 200',
    expect: { amount: 200, direction: 'expense' },
  },
  {
    label: '一句话口语·AA人均',
    rawText: '跟朋友吃饭一共300 AA每人75',
    expect: { amount: 75, direction: 'expense' },
  },
  {
    label: '一句话口语·千分位缩写',
    rawText: '发奖金 1.5k 招行',
    expect: { amount: 1500, direction: 'income' },
  },
];

/** 在本地沙箱用候选规则试跑当前错例 + 最近历史已确认账单（以用户确认真实值为准）+ 黄金基准集，确保只修对、不改坏 */
export function validateParseRuleInSandbox(params: {
  candidate?: Omit<ParseRule, 'id' | 'enabled' | 'hitCount' | 'createdAt' | 'updatedAt'>;
  candidates?: Array<Omit<ParseRule, 'id' | 'enabled' | 'hitCount' | 'createdAt' | 'updatedAt'>>;
  existingRules: ParseRule[];
  rawText: string;
  expected: SandboxExpectation;
  historicalTxns: Txn[];
  accounts?: Account[];
  runParse: (
    text: string,
    rules: ParseRule[]
  ) => {
    merchant: string;
    amount?: number;
    direction?: Direction;
    accountName?: string;
    date?: number;
    matchedParseRuleIds?: string[];
  };
}): SandboxResult {
  const { candidate, candidates, existingRules, rawText, expected, historicalTxns, accounts, runParse } = params;
  const ruleList = candidates && candidates.length > 0 ? candidates : candidate ? [candidate] : [];
  const now = Date.now();
  const replacedIds = new Set(
    ruleList.map((c) => c.replacesRuleId).filter((id): id is string => !!id)
  );
  const probeRules: ParseRule[] = ruleList.map((c, idx) => ({
    ...c,
    id: `__sandbox_probe_${idx}__`,
    enabled: true,
    hitCount: 0,
    createdAt: now,
    updatedAt: now,
  }));

  const emptyParse = { merchant: '', amount: undefined, direction: undefined, accountName: undefined, date: undefined };
  for (const pr of probeRules) {
    const unsafeReason = isUnsafeParseRule(pr);
    if (unsafeReason) {
      return {
        ok: false,
        reason: unsafeReason,
        before: emptyParse,
        after: emptyParse,
        historicalCheckedCount: 0,
        regressionChangedCount: 0,
        bonusFixedCount: 0,
        regressionSamples: [],
        goldenCheckedCount: 0,
        goldenRegressionCount: 0,
        goldenRegressionSamples: [],
        matchedExpectedCount: 0,
        totalExpectedCount: 0,
      };
    }
  }

  const nextRuleSet = [
    ...probeRules,
    ...existingRules.filter((r) => !replacedIds.has(r.id)),
  ];

  const before = runParse(rawText, existingRules);
  const after = runParse(rawText, nextRuleSet);

  const matchedIds = after.matchedParseRuleIds;
  const matchedSet = new Set(Array.isArray(matchedIds) ? matchedIds : []);
  const ruleDiagnostics: RuleDiagnostic[] = probeRules.map((pr) => {
    const triggerMatched = matchesTokens(rawText, pr.trigger);
    const matchedInRun = matchedSet.has(pr.id);
    let detail = '已命中当前账单';
    if (!triggerMatched) {
      detail = `触发词 trigger="${pr.trigger ?? ''}" 在原文中未命中（必须原字复制自原文）`;
    } else if (!matchedInRun) {
      if (pr.kind === 'merchant_extract') {
        detail = `原文各行未命中标签 pattern="${pr.pattern}"，或提取到的值不足 2 字`;
      } else if (pr.kind === 'noise_line') {
        detail = `原文中没有可剔除的行匹配 pattern="${pr.pattern}"`;
      } else if (pr.kind === 'amount_extract') {
        detail = `pattern="${pr.pattern}" 匹配行未提取到有效金额`;
      } else if (pr.kind === 'account_alias') {
        detail = `pattern="${pr.pattern}" 未命中原文，或可用账户列表中找不到 replacement="${pr.replacement ?? ''}"`;
      } else if (pr.kind === 'direction_hint') {
        detail = `pattern="${pr.pattern}" 未命中原文或 replacement 不是 income/expense/transfer`;
      } else if (pr.kind === 'time_extract') {
        detail = `pattern="${pr.pattern}" 匹配行未解析出合法日期时间`;
      } else {
        detail = `pattern="${pr.pattern}" 未命中当前商户或原文`;
      }
    }
    return {
      summary: describeParseRule(pr),
      kind: pr.kind,
      trigger: pr.trigger,
      pattern: pr.pattern,
      replacement: pr.replacement,
      triggerMatched,
      matchedInRun,
      detail,
    };
  });

  // 防止多规则中混入“搭便车”的 0 命中死规则
  if (Array.isArray(matchedIds) && probeRules.length > 1) {
    const dead = probeRules.find((pr) => !matchedSet.has(pr.id));
    if (dead) {
      return {
        ok: false,
        reason: `规则「${describeParseRule(dead)}」在当前账单上未实际命中，属于冗余规则`,
        before,
        after,
        historicalCheckedCount: 0,
        regressionChangedCount: 0,
        bonusFixedCount: 0,
        regressionSamples: [],
        goldenCheckedCount: 0,
        goldenRegressionCount: 0,
        goldenRegressionSamples: [],
        matchedExpectedCount: 0,
        totalExpectedCount: 0,
        ruleDiagnostics,
      };
    }
  }

  const merchantChangedOrGood =
    expected.merchant === undefined || after.merchant.trim() === expected.merchant.trim();
  const amountChangedOrGood =
    expected.amount === undefined ||
    (typeof after.amount === 'number' && Math.abs(after.amount - expected.amount) < 0.01);
  const directionChangedOrGood =
    expected.direction === undefined || (after.direction ?? 'expense') === expected.direction;
  const accountChangedOrGood =
    expected.accountName === undefined || after.accountName === expected.accountName;
  const dateChangedOrGood =
    expected.date === undefined ||
    (typeof after.date === 'number' && Math.abs(after.date - expected.date) < 60_000);

  const checks = [
    expected.merchant !== undefined
      ? {
          beforeOk: before.merchant.trim() === expected.merchant.trim(),
          afterOk: after.merchant.trim() === expected.merchant.trim(),
        }
      : null,
    expected.amount !== undefined
      ? {
          beforeOk:
            typeof before.amount === 'number' &&
            Math.abs(before.amount - expected.amount) < 0.01,
          afterOk:
            typeof after.amount === 'number' &&
            Math.abs(after.amount - expected.amount) < 0.01,
        }
      : null,
    expected.direction !== undefined
      ? {
          beforeOk: (before.direction ?? 'expense') === expected.direction,
          afterOk: (after.direction ?? 'expense') === expected.direction,
        }
      : null,
    expected.accountName !== undefined
      ? {
          beforeOk: before.accountName === expected.accountName,
          afterOk: after.accountName === expected.accountName,
        }
      : null,
    expected.date !== undefined
      ? {
          beforeOk:
            typeof before.date === 'number' && Math.abs(before.date - expected.date) < 60_000,
          afterOk:
            typeof after.date === 'number' && Math.abs(after.date - expected.date) < 60_000,
        }
      : null,
  ].filter((c): c is { beforeOk: boolean; afterOk: boolean } => c !== null);

  const didImprove = checks.some((c) => !c.beforeOk && c.afterOk);
  const noRegressedExpected = checks.every((c) => !c.beforeOk || c.afterOk);
  const mismatchedBeforeCount = checks.filter((c) => !c.beforeOk).length;
  const allMatchedAfter = checks.every((c) => c.afterOk);

  const matchedExpectedCount = checks.filter((c) => c.afterOk).length;
  const totalExpectedCount = checks.length;

  if (
    ruleList.length === 0 ||
    !didImprove ||
    !noRegressedExpected ||
    (mismatchedBeforeCount <= 1 && !allMatchedAfter)
  ) {
    const reasons: string[] = [];
    if (!merchantChangedOrGood) {
      reasons.push(`商户期望「${expected.merchant}」，沙箱结果仍为「${after.merchant}」`);
    }
    if (!amountChangedOrGood) {
      reasons.push(`金额期望 ${expected.amount}，沙箱结果仍为 ${after.amount ?? '空'}`);
    }
    if (!directionChangedOrGood) {
      reasons.push(`方向期望 ${expected.direction}，沙箱结果仍为 ${after.direction ?? '默认支出'}`);
    }
    if (!accountChangedOrGood) {
      reasons.push(`账户期望「${expected.accountName}」，沙箱结果仍为「${after.accountName ?? '未匹配'}」`);
    }
    if (!dateChangedOrGood) {
      reasons.push('时间提取未命中用户修正后的交易时间');
    }
    if (reasons.length === 0) reasons.push('该规则未对当前识别结果产生有效改善或破坏了已对字段');
    return {
      ok: false,
      reason: reasons.join('；'),
      before,
      after,
      historicalCheckedCount: 0,
      regressionChangedCount: 0,
      bonusFixedCount: 0,
      regressionSamples: [],
      goldenCheckedCount: 0,
      goldenRegressionCount: 0,
      goldenRegressionSamples: [],
      matchedExpectedCount,
      totalExpectedCount,
      ruleDiagnostics,
    };
  }

  let regressionChangedCount = 0;
  let bonusFixedCount = 0;
  const regressionSamples: string[] = [];
  const checkDateRegression = ruleList.some((r) => r.kind === 'time_extract');
  const accNameById = new Map((accounts ?? []).map((a) => [a.id, a.name]));
  const samples = historicalTxns
    .filter((t) => t.status === 'confirmed' && !!t.rawText && t.rawText.trim() !== rawText.trim())
    .slice(0, 80);

  for (const t of samples) {
    const prev = runParse(t.rawText!, existingRules);
    const next = runParse(t.rawText!, nextRuleSet);

    const prevMerchOk = prev.merchant.trim() === t.merchant.trim();
    const nextMerchOk = next.merchant.trim() === t.merchant.trim();
    const prevAmtOk = typeof prev.amount === 'number' && Math.abs(prev.amount - t.amount) < 0.01;
    const nextAmtOk = typeof next.amount === 'number' && Math.abs(next.amount - t.amount) < 0.01;
    const prevDirOk = (prev.direction ?? 'expense') === t.direction;
    const nextDirOk = (next.direction ?? 'expense') === t.direction;

    const confirmedAccName = t.accountId ? accNameById.get(t.accountId) : undefined;
    const prevAccOk = confirmedAccName ? prev.accountName === confirmedAccName : true;
    const nextAccOk = confirmedAccName
      ? next.accountName === confirmedAccName
      : prev.accountName === next.accountName;

    const prevDateOk =
      !checkDateRegression ||
      (typeof prev.date === 'number' && Math.abs(prev.date - t.date) < 60_000);
    const nextDateOk =
      !checkDateRegression ||
      (typeof next.date === 'number' && Math.abs(next.date - t.date) < 60_000);

    const brokeFields: string[] = [];
    if (prevMerchOk && !nextMerchOk) {
      brokeFields.push(`商户「${prev.merchant}」→「${next.merchant}」`);
    }
    if (prevAmtOk && !nextAmtOk) {
      brokeFields.push(`金额 ${prev.amount}→${next.amount ?? '空'}`);
    }
    if (prevDirOk && !nextDirOk) {
      brokeFields.push(`方向 ${prev.direction ?? 'expense'}→${next.direction ?? 'expense'}`);
    }
    if (prevAccOk && !nextAccOk) {
      brokeFields.push(`账户「${prev.accountName ?? '空'}」→「${next.accountName ?? '空'}」`);
    }
    if (prevDateOk && !nextDateOk) {
      brokeFields.push('交易时间错位');
    }

    if (brokeFields.length > 0) {
      regressionChangedCount += 1;
      if (regressionSamples.length < 2) {
        const snippet = t.rawText!.replace(/\s+/g, ' ').trim().slice(0, 48);
        regressionSamples.push(`「${t.merchant}」(${brokeFields.join('，')})｜原文：${snippet}`);
      }
    } else if (
      (!prevMerchOk && nextMerchOk) ||
      (!prevAmtOk && nextAmtOk) ||
      (!prevDirOk && nextDirOk) ||
      (!prevAccOk && nextAccOk) ||
      (!prevDateOk && nextDateOk)
    ) {
      bonusFixedCount += 1;
    }
  }

  // 黄金基准账单回归检验：冷启动阶段防止宽泛规则改坏常见支付宝/微信/银行账单
  let goldenCheckedCount = 0;
  let goldenRegressionCount = 0;
  const goldenRegressionSamples: string[] = [];
  const normRaw = rawText.trim();
  for (const g of DEFAULT_SANDBOX_GOLDEN_CASES) {
    if (g.rawText.trim() === normRaw) continue;
    goldenCheckedCount += 1;
    const prev = runParse(g.rawText, existingRules);
    const next = runParse(g.rawText, nextRuleSet);
    const prevMerchOk = !g.expect.merchant || prev.merchant.trim() === g.expect.merchant;
    const nextMerchOk = !g.expect.merchant || next.merchant.trim() === g.expect.merchant;
    const prevAmtOk = typeof prev.amount === 'number' && Math.abs(prev.amount - g.expect.amount) < 0.01;
    const nextAmtOk = typeof next.amount === 'number' && Math.abs(next.amount - g.expect.amount) < 0.01;
    const prevDirOk = (prev.direction ?? 'expense') === g.expect.direction;
    const nextDirOk = (next.direction ?? 'expense') === g.expect.direction;

    const broken: string[] = [];
    if (prevMerchOk && !nextMerchOk) broken.push(`商户「${prev.merchant}」→「${next.merchant}」`);
    if (prevAmtOk && !nextAmtOk) broken.push(`金额 ${prev.amount}→${next.amount ?? '空'}`);
    if (prevDirOk && !nextDirOk) broken.push(`方向 ${prev.direction ?? 'expense'}→${next.direction ?? 'expense'}`);
    if (broken.length > 0) {
      goldenRegressionCount += 1;
      if (goldenRegressionSamples.length < 2) {
        goldenRegressionSamples.push(`基准「${g.label}」(${broken.join('，')})`);
      }
    }
  }

  return {
    ok: true,
    before,
    after,
    historicalCheckedCount: samples.length,
    regressionChangedCount,
    bonusFixedCount,
    regressionSamples,
    goldenCheckedCount,
    goldenRegressionCount,
    goldenRegressionSamples,
    matchedExpectedCount,
    totalExpectedCount,
    ruleDiagnostics,
  };
}
