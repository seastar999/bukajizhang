import { Account, Category, CategoryKind, ParseRule } from './types';
import {
  applyPostParseRules,
  applyPreParseRules,
  extractSpokenChineseMoney,
  extractSpokenScaleMoney,
  parseDateTimeText,
  parseMoneyToken,
  parseSpokenDateTime,
  SpokenDateTimeMatch,
} from './parseRules';
import { normalizeBankKey } from './accountGroups';

// ⚠️ 这是纯规则解析器，不调用任何模型。
// "余额宝买包子5元" 这类句子，词典 + 正则完全够用；
// 认不出来的就让它认不出来，弹手动选择，比瞎猜强。

export interface ParseResult {
  amount?: number;
  /** 收支方向：金额前面的 + / - 决定；账户间互转是 transfer */
  direction?: 'income' | 'expense' | 'transfer';
  /** 商品标题 / 转账备注这类长文本，分类时很有用 */
  goods?: string;
  /** 账单上的时间（支付时间 / 交易时间），取不到就用记账那一刻 */
  date?: number;
  /** 付款卡号后四位（招商银行储蓄卡(8842) → 8842） */
  cardTail?: string;
  /** 付款方式/付款账户里出现的文字（收单机构不算） */
  payText?: string;
  /** 互转：转出账户（付款方式里的那张卡） */
  transferFrom?: Account;
  /** 互转：转入账户（余额宝 / 基金 这类） */
  transferTo?: Account;
  account?: Account;
  category?: Category;
  merchant: string;
  hits: string[];
  matchedParseRuleIds?: string[];
  trace?: string[];
}

const STOP_WORDS = [
  '买了', '买', '花了', '花', '付了', '付', '支付', '消费', '用了', '用',
  '的', '了', '在', '给', '和', '元', '块', '钱', '¥', '￥', 'rmb', 'RMB',
  '支出', '花费', '一共', '总共', '今天', '昨天', '上午', '下午', '晚上', '中午',
];

const CURRENCY_MARKERS = ['元', '块', '¥', '￥'];

/** 账户别名（长词/具体产品优先于泛词；后续可由"用户纠正"自动扩充） */
const ACCOUNT_ALIASES: Array<[string, string]> = [
  ['微信零钱通', '零钱通'],
  ['零钱通', '零钱通'],
  ['微信零钱支付', '微信零钱'],
  ['微信零钱', '微信零钱'],
  ['微信理财通', '微信理财通'],
  ['理财通', '微信理财通'],
  ['微信分付', '微信分付'],
  ['微信亲属卡', '微信亲属卡'],
  ['亲属卡', '微信亲属卡'],
  ['微信小金罐', '微信小金罐'],
  ['小金罐', '微信小金罐'],
  ['微信零花钱', '微信零花钱'],
  ['微粒贷', '微粒贷'],
  // 微众银行的活期理财与银行卡
  ['微众银行活期+', '微众银行储蓄卡'],
  ['微众卡', '微众银行储蓄卡'],
  ['活期plus', '微众银行储蓄卡'],
  ['活期+', '微众银行储蓄卡'],
  ['活期 +', '微众银行储蓄卡'],
  ['活钱+', '微众银行储蓄卡'],
  ['活钱 +', '微众银行储蓄卡'],
  ['活期盈', '微众银行储蓄卡'],
  ['招商银行一卡通', '招商银行储蓄卡'],
  ['招行一卡通', '招商银行储蓄卡'],
  ['一卡通', '招商银行储蓄卡'],
  ['朝朝宝', '朝朝宝'],
  ['支付宝余额', '支付宝余额'],
  ['支付宝亲情卡', '支付宝亲情卡'],
  ['抖音亲情卡', '抖音亲情卡'],
  ['亲情卡', '支付宝亲情卡'],
  ['余额宝', '余额宝'],
  ['余利宝', '余利宝'],
  ['花呗分期', '花呗'],
  ['花呗', '花呗'],
  ['借呗', '借呗'],
  ['网商贷', '网商贷'],
  ['美团月付', '美团月付'],
  ['美团借钱', '美团借钱'],
  ['美团钱包', '美团钱包'],
  ['美团余额', '美团钱包'],
  ['京东小金库', '京东小金库'],
  ['京东白条', '京东白条'],
  ['白条|信用购', '京东白条'],
  ['白条信用购', '京东白条'],
  ['信用购', '京东白条'],
  ['京东金条', '京东金条'],
  ['京东钱包', '京东钱包'],
  ['京东余额', '京东钱包'],
  ['京东闪付', '京东闪付'],
  ['京东亲密卡', '京东亲密卡'],
  ['亲密卡', '京东亲密卡'],
  ['白条', '京东白条'],
  ['抖音月付', '抖音月付'],
  ['抖音钱包', '抖音钱包'],
  ['抖音支付', '抖音钱包'],
  ['抖音零钱', '抖音钱包'],
  ['抖音理财', '抖音理财'],
  ['放心借', '放心借'],
  ['快手月付', '快手月付'],
  ['快手借钱', '快手借钱'],
  ['快手钱包', '快手钱包'],
  ['快手支付', '快手钱包'],
  ['快手余额', '快手钱包'],
  ['QQ小金库', 'QQ小金库'],
  ['QQ钱包', 'QQ钱包'],
  ['Q币支付', 'Q币'],
  ['Q币余额', 'Q币'],
  ['Q币', 'Q币'],
  ['银联云闪付', '云闪付'],
  ['云闪付', '云闪付'],
  ['Apple Pay', 'Apple Pay'],
  ['apple pay', 'Apple Pay'],
  ['applepay', 'Apple Pay'],
  ['校园一卡通', '校园卡'],
  ['校园卡', '校园卡'],
  ['加油卡', '加油卡'],
  ['医保个人账户', '医保账户'],
  ['医保账户', '医保账户'],
  ['数字人民币钱包', '数字人民币'],
  ['数字人民币', '数字人民币'],
  ['数币', '数字人民币'],
  ['微信钱包', '微信零钱'],
  ['微信支付', '微信零钱'],
  ['微信', '微信零钱'],
  ['支付宝', '支付宝余额'],
  ['零钱', '微信零钱'],
];

/** 各家账单的字段名，统一成「商户」「付款」两类 */
const MERCHANT_FIELDS = [
  '商户名称',
  '商户全称',
  '商户',
  '收款方全称',
  '收款方',
  '交易对方',
  '对方账户',
  '对方户名',
  '对方',
  '交易对象',
  '交易对手',
  '对手方',
  '对方姓名',
  '对方名称',
  '收款方名称',
  '商家名称',
  '店铺名称',
  '户名',
];
const COUNTERPARTY_FIELDS = [
  '收款账户',
  '收款账号',
  '收款人',
  '收款方开户行',
  '收款银行',
  '对方账号',
  '对方银行卡',
];
const PAY_FIELDS = [
  '付款账户',
  '付款方式',
  '支付方式',
  '支付账户',
  '付款卡',
  '付款银行卡',
  '交易卡号',
  '交易账户',
  '入账账户',
  '收款方式',
  '到账方式',
  '卡号',
  '银行卡',
  '付款方',
  '扣款账户',
  '扣款卡',
  '支付卡',
  '付款账号',
  '出账账户',
  '付款户名',
];

/** 赎回 / 申购 / 转入 这类是「操作类型」，不是商户名 */
const OPERATION_WORDS = [
  '赎回',
  '申购',
  '转入',
  '转出',
  '还款',
  '消费',
  '支付',
  '收款',
  '转账',
  '充值',
  '退款',
  '提现',
  '还款成功',
  '转账成功',
];

/** 这一行是不是「标签行」（只有标签没有值） */
function isLabelLine(line: string): boolean {
  const t = line.trim();
  return [...MERCHANT_FIELDS, ...PAY_FIELDS, ...COUNTERPARTY_FIELDS, ...NON_MERCHANT_LINES].some(
    (l) => t === l || t === l + '：' || t === l + ':'
  );
}

/** 参与「标签块 ↔ 值块」对齐的字段 */
const KEY_FIELDS = [
  ...MERCHANT_FIELDS,
  ...PAY_FIELDS,
  ...COUNTERPARTY_FIELDS,
  // 账单里常见的其它字段：不取值，但要让「标签块 ↔ 值块」对齐不被打断
  '创建时间',
  '流水编号',
  '交易单号',
  '经营单号',
  '商家订单号',
  '订单号',
  '当前状态',
  '订单金额',
  '支付时间',
  '交易时间',
  '付款时间',
  '商品说明',
  '商品名称',
  '支付奖励',
  '收单机构',
  '清算机构',
  '受理服务机构',
  '服务详情',
  '交易详情',
  '交易说明',
  '账单说明',
  '商品订单',
  '交易类别',
  '受理网络',
  '入账情况',
  '服务类型',
  '退款记录',
  '免单奖励',
  '转账时间',
  '还款时间',
  '到账时间',
  '还款到',
  '提现至',
  '付款商家',
  '付款备注',
  '转账附言',
  '附言',
  '支付优惠',
  '支付立减',
  '碰一下立减',
  '抖音支付优惠券',
  '总订单编号',
  '订单编号',
  '下单平台',
  '消费场景',
  '优惠推荐',
  '备注',
];

const JUNK_VALUE = {
  time: /^(凌晨|早上|上午|中午|下午|晚上|傍晚)?\s*\d{1,2}[:：]\d{2}$/,
  money: /^[-−+]?\s*[¥￥]?\s*(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}\s*元?$/,
  status: /4G|5G|WiFi|WIFI|信号|电量|%/,
  header: /^(动账详情|交易详情|账单详情|银联交易详情|还款详情|全部账单|交易明细|主页|今天|昨天|前天|更多|返回|复制|查看原订单|常见问题|客服|帮助|首页|查看余额|请登录|点击展开|点击展开更多|收起|删除)$/,
};

/** 脱敏个人姓名（如「张**」「**英」）与脱敏企业名（如「抖***科***公*」「北***科***公*」） */
function isMaskedPersonName(s: string): boolean {
  const t = (s ?? '').trim();
  if (/^(?:[*＊]+\s*[\u4e00-\u9fa5]{1,2}|[\u4e00-\u9fa5]{1,2}\s*[*＊]+)$/.test(t)) return true;
  if (/[*＊]{2,}/.test(t) && (t.match(/[*＊]/g)?.length ?? 0) >= 3 && !/\d{4}/.test(t)) {
    return true;
  }
  return false;
}

/** 值块里夹着的噪声：状态栏、时间、金额、余额、标题、单字 */
function isJunkValue(line: string): boolean {
  const t = line.trim();
  if (t.length < 2) return true;
  if (isMaskedPersonName(t)) return true;
  // 状态栏、电量、信号这类：没有中文也没有字母
  if (!/[\u4e00-\u9fa5A-Za-z]/.test(t) && t.length <= 12) return true;
  if (JUNK_VALUE.time.test(t)) return true;
  if (JUNK_VALUE.money.test(t)) return true;
  if (JUNK_VALUE.status.test(t)) return true;
  if (JUNK_VALUE.header.test(t)) return true;
  if (NON_MERCHANT_LINES.includes(t)) return true;
  if (/您尾号为?\d{4}的.*交易提醒|储蓄账户最新交易提醒/.test(t)) return true;
  if (/^余额(?!宝)/.test(t)) return true;
  // 日期时间行（2026年12月2日17:08:21 / 2026-12-03 10:48）
  if (/^\d{4}[-/年]\d{1,2}[-/月]\d{1,2}/.test(t)) return true;
  // 支付成功/交易成功/提现成功/还款成功 这类状态行
  if (/^(?:支付成功|极速支付成功|交易成功|付款成功|交易完成|还款成功|提现成功|已还清|无)$/.test(t)) return true;
  // 纯编号
  if (/^\d{8,}$/.test(t)) return true;
  if (OPERATION_WORDS.includes(t)) return true;
  return false;
}

const isKeyLabel = (line: string) => {
  const t = line.trim();
  return KEY_FIELDS.some((l) => t === l || t === l + '：' || t === l + ':');
};

/**
 * 很多截图工具的 OCR 顺序是「标签一批、值一批」：
 *   商户名称 / 付款账户 / 创建时间
 *   星河理工大学 / 活期+ / 2026-12-03
 * 这里按顺序把两批对齐。
 */
function pairLabelValues(lines: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  let i = 0;
  while (i < lines.length) {
    if (!isKeyLabel(lines[i])) {
      i += 1;
      continue;
    }
    const labels: string[] = [];
    let j = i;
    while (j < lines.length && isKeyLabel(lines[j])) {
      labels.push(lines[j].trim());
      j += 1;
    }
    const values: string[] = [];
    let k = j;
    // 标签块和值块之间经常隔着状态栏、时间、金额这些噪声，跳过它们
    while (k < lines.length && values.length < labels.length && k < j + 16) {
      const v = lines[k].trim();
      if (!v) {
        k += 1;
        continue;
      }
      if (isKeyLabel(v) || isJunkValue(v)) {
        k += 1;
        continue;
      }
      values.push(v);
      k += 1;
    }
    labels.forEach((lb, idx) => {
      if (values[idx]) out[lb] = values[idx];
    });
    i = k > i ? k : i + 1;
  }
  return out;
}

/**
 * 通用字段解析：给一组标签，取出对应的值。
 *   · 同一行标签后面有内容 → 用它
 *   · 否则往下找第一行「不是标签、不是噪声」的
 * 这样不管哪家 App 的排版都能用。
 */
function fieldValues(
  lines: string[],
  labels: string[]
): string[] {
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    const t = ln.trim();
    // 标签后面必须跟冒号/空格，或者整行就是标签
    // 否则「收款方服务」会被误读成「收款方 = 服务」
    const hit = labels.find((l) => {
      if (t === l) return true;
      if (!t.startsWith(l)) return false;
      return /^[\s:：]+/.test(t.slice(l.length));
    });
    if (!hit) continue;

    const same = t.replace(hit, '').replace(/^[:：\s]+/, '').trim();
    const hasUnclosedOpen = (s: string) =>
      (s.match(/[（(]/g)?.length ?? 0) > (s.match(/[）)]/g)?.length ?? 0);
    const isClosingFrag = (s: string) =>
      s.length <= 6 && /[）)]/.test(s) && !/[（(]/.test(s);

    if (same && !isLabelLine(same)) {
      // 处理建行两行折行标签居中的情形：上一行是「星河理工大学（无感支」，本行是「交易对象：付）」
      if (isClosingFrag(same) && i > 0 && hasUnclosedOpen(lines[i - 1].trim())) {
        out.push(lines[i - 1].trim() + same);
      } else if (
        hasUnclosedOpen(same) &&
        i + 1 < lines.length &&
        isClosingFrag(lines[i + 1].trim())
      ) {
        out.push(same + lines[i + 1].trim());
      } else {
        out.push(same);
      }
      continue;
    }
    for (let j = i + 1; j < Math.min(lines.length, i + 4); j++) {
      const v = lines[j].trim();
      if (!v || isLabelLine(v)) continue;
      if (NON_MERCHANT_LINES.some((h) => v === h)) continue;
      if (isClosingFrag(v) && i > 0 && hasUnclosedOpen(lines[i - 1].trim())) {
        out.push(lines[i - 1].trim() + v);
      } else if (
        hasUnclosedOpen(v) &&
        j + 1 < lines.length &&
        isClosingFrag(lines[j + 1].trim())
      ) {
        out.push(v + lines[j + 1].trim());
      } else {
        out.push(v);
      }
      break;
    }
  }
  return out;
}

export function leafCategories(categories: Category[]): Category[] {
  const parentIds = new Set(categories.filter((c) => c.parentId).map((c) => c.parentId!));
  return categories
    .filter((c) => !parentIds.has(c.id))
    .sort((a, b) => a.sortIndex - b.sortIndex);
}

/** 取数字所在的那一行，用来判断上下文（实付/合计/余额…） */
function lineAround(text: string, index: number): string {
  const start = text.lastIndexOf('\n', index) + 1;
  const nl = text.indexOf('\n', index);
  const end = nl < 0 ? text.length : nl;
  return text.slice(start, end);
}

/** 金额相关的提示词（同业叫法基本就这些） */
const AMOUNT_HINTS = [
  '还款',
  '还款金额',
  '主动还款',
  '实付',
  '实付款',
  '合计',
  '总计',
  '应付',
  '支付金额',
  '订单金额',
  '交易金额',
  '扣款',
  '金额',
  '小计',
  '消费',
];

/** 明显不是金额的上下文 */
const NOISE_HINTS = ['余额', '积分', '订单号', '单号', '编号', '流水号', '验证码', '尾号', '账号'];
/** 这些词说明「这一屏的金额就在附近」 */
const SUCCESS_HINTS = ['交易成功', '支付成功', '付款成功', '交易完成', '已支付'];

/**
 * 这些行里的数字基本不可能是本次金额；只有同一行同时出现
 * 「实付/支付金额/订单金额…」这类强金额词时才放行。
 */
const HARD_NOISE_HINTS =
  /订单号|流水号|交易单号|商家订单号|经营单号|验证码|尾号|卡号|后四位|末四位|付款账号|收款账号|对方账号|转出账号|转入账号|扣款账号|入账账号|付款银行|收款银行|开户行|账号\s*[:：]|可用余额|账户余额|当前余额|卡内余额|活期余额|余额\s*[:：]?\s*[¥￥]?\s*\d|总资产|累计收益|持有金额|持仓金额|参考市值|成立以来年化|七日年化|万份收益|最高可实时转出|积分|手机号|联系电话|达标领|至高\s*\d|最高可?领|满\s*\d+\s*减|立减\s*\d|抵扣\s*\d|领.*现金红包|优惠券|返现券|政府补贴|国补|店铺优惠|店铺满减|满减优惠|淘金币抵扣|集分宝抵扣|积分抵扣|红包抵扣|已省|划线价|信用额度|可用额度|固定额度|临时额度|刷掌立减|随机立减|笔笔返现|运费险|退款记录/;
const HARD_MONEY_HINTS =
  /实付|实付款|实际支付|实际扣款|支付金额|付款金额|扣款金额|交易金额|订单金额|合计|总计|应付|消费|付款(?!账号|账户|方式|银行|机构|时间|人|方)|还款|支出|收入|转入|转出|取现|扣费|入账|折合人民币|约合人民币|退款金额|昨日收益|最新收益|日收益|当日收益/;
/** 自动记账不做大额兜底：超过这个数的多半是订单号/卡号没被过滤干净 */
const MAX_REASONABLE_AMOUNT = 10_000_000;

/** 兜底候选是否像一个真实金额 */
function isPlausibleAmount(raw: string, line: string): boolean {
  const value = parseMoneyToken(raw);
  if (!value || value > MAX_REASONABLE_AMOUNT) {
    return false;
  }
  const digits = raw.replace(/[^\d]/g, '');
  // 纯长数字：订单号 / 流水号 / 手机号
  if (digits.length >= 7 && !raw.includes('.') && !raw.includes(',')) return false;
  // 卡号尾号 (8842)
  if (
    digits.length === 4 &&
    !raw.includes('.') &&
    !raw.includes(',') &&
    /[（(]\s*\d{4}\s*[)）]/.test(line) &&
    /卡|付款|支付|尾号/.test(line)
  ) {
    return false;
  }
  return (
    /[¥￥]|元|块/.test(line) ||
    /\.\d{1,2}/.test(raw) ||
    AMOUNT_HINTS.some((h) => line.includes(h)) ||
    /工资|收入|到账|收款|退款|红包|转账|入账|还款/.test(line) ||
    SUCCESS_HINTS.some((h) => line.includes(h))
  );
}

/** 行内出现这些词，说明是「标价 / 优惠 / 账单应还参考」，不是实际付款 */
const NOMINAL_HINTS = [
  '订单金额',
  '原价',
  '总额',
  '商品金额',
  '标价',
  '本期应还',
  '最低还款',
  '剩余应还',
  '账单总额',
  '信用额度',
  '可用额度',
  '预估价',
  '已省',
  '划线价',
];
/** 行内出现这些词，说明是「实付 / 人民币入账 / 实际还款 / 实际退款」 */
const PAID_HINTS = [
  '实付',
  '实付款',
  '实际支付',
  '实际扣款',
  '合计实付',
  '优惠后金额',
  '支付金额',
  '付款金额',
  '扣款金额',
  '交易金额',
  '本次还款',
  '已还金额',
  '本次已还',
  '实际还款',
  '折合人民币',
  '约合人民币',
  '人民币入账',
  '退款金额',
  '实际退款',
];

/**
 * 从一段（可能是 OCR 出来的）文字里找金额。
 *
 * 比之前聪明的地方：
 *   · 认 ¥/￥ 前缀、元/块 后缀
 *   · 认「实付 / 合计 / 支付金额」这类行
 *   · 排除时间（20:31）、日期（2026/12/03）、订单号（长数字）、余额
 *   · 有两位小数的优先
 */
function extractAmount(text: string): { amount?: number; range?: [number, number] } {
  // 左边界 (?<![.\d]) 防止把 "0.500" / "0.300" 截成尾部整数 "500" / "300"；
  // 同步允许 3 位小数末尾为 0（招行右侧圆圈 ? 图标粘连误读为 0，如 "0.500" → 0.50）
  const re = /(?<![.\d])\d[\d,]*(?:\.\d{1,2}0?)?(?![.\d])/g;
  const matches = [...text.matchAll(re)];
  if (matches.length === 0) return {};

  type Cand = { m: RegExpMatchArray; score: number; line: string };
  const cands: Cand[] = [];
  const hasRmbSettlement =
    /折合人民币|约合人民币|人民币入账|记账金额/.test(text) ||
    (/(?:USD|HKD|JPY|EUR|GBP|KRW|SGD|AUD|CAD|TWD|US\$|HK\$|€|\$)\s*\d/i.test(text) &&
      /[¥￥]\s*\d|人民币\s*\d/.test(text));
  const hasAaSplit = /(?:AA|aa|人均|每人|平摊|均摊|我出了?|自己付)/.test(text);

  for (const m of matches) {
    const raw = m[0];
    const start = m.index ?? 0;
    const end = start + raw.length;
    const prev1 = text.slice(Math.max(0, start - 1), start);
    const prev2 = text.slice(Math.max(0, start - 2), start);
    const prev12 = text.slice(Math.max(0, start - 12), start);
    const next1 = text.slice(end, end + 1);
    const ahead = text.slice(end, end + 6);
    const line = lineAround(text, start);
    const digits = raw.replace(/[^\d]/g, '');

    // 订单号 / 验证码 / 余额这一行里的数字直接跳过；同一行有「实付/订单金额」才放行
    if (HARD_NOISE_HINTS.test(line) && !HARD_MONEY_HINTS.test(line)) continue;
    // 脱敏账号 / 卡号 / 手机号数字段（如 10*******42、6214********8842）绝不参与金额竞争
    if (/^[\*＊]{2,}/.test(ahead) || /[\*＊]{2,}$/.test(text.slice(Math.max(0, start - 6), start))) {
      continue;
    }
    // 卡号尾号 (8842) 不参与金额竞争
    if (
      raw.length === 4 &&
      /[（(]\s*\d{4}\s*[)）]/.test(line) &&
      /卡|付款|支付|尾号/.test(line)
    ) {
      continue;
    }

    let score = 0;

    // 货币符号（避免 ¥10 同时命中 prev1 与 prev2 双重加分；兼容招行粗体 ¥ 偶发误识为 Y）
    if (prev1 === '¥' || prev1 === '￥') score += 120;
    else if (prev2.includes('¥') || prev2.includes('￥')) score += 100;
    else if (/[+\-−]\s*Y\s*$/.test(prev12) && /\.\d{1,2}$/.test(raw)) score += 90;
    if (/^\s*元/.test(ahead)) score += 90;
    if (/^\s*块/.test(ahead)) score += 80;

    // 外币金额降权 + 人民币折算加权（Apple Services / 海淘 / 港澳刷卡）
    const isForeignCand = /(?:USD|HKD|JPY|EUR|GBP|KRW|SGD|AUD|CAD|TWD|US\$|HK\$|€|\$)\s*[-−+]?\s*$/i.test(
      prev12
    );
    if (isForeignCand && hasRmbSettlement) {
      score -= 180;
    }
    if (/折合人民币|约合人民币|人民币入账/.test(line) && !isForeignCand) {
      score += 130;
    }

    // 组合支付子通道括号内金额降权（如「微信零钱(12.40)+招商银行(8842)(74.00)」）
    if (
      (prev1 === '(' || prev1 === '（') &&
      (next1 === ')' || next1 === '）') &&
      /\.\d{1,2}$/.test(raw) &&
      /支付方式|付款方式|扣款账户|零钱|余额|银行|卡|花呗|白条|红包|优惠|\+/.test(line)
    ) {
      score -= 135;
    }

    // AA / 人均语义加权（如「吃饭一共300 AA每人75」优先 75，降权「一共300」）
    if (hasAaSplit) {
      if (/(?:AA|aa|人均|每人|平摊|均摊|我出了?|自己付)\s*[¥￥]?\s*$/.test(prev12)) {
        score += 140;
      } else if (/(?:一共|总共|总计|共计|共)\s*[¥￥]?\s*$/.test(prev12)) {
        score -= 130;
      }
    }

    // 关键词行（金额提示看整行，排除「付款账号/付款银行/付款方式」误加分）
    if (
      AMOUNT_HINTS.some((h) => line.includes(h)) ||
      /付款(?!账号|账户|方式|银行|机构|时间|人|方)/.test(line)
    ) {
      score += 70;
    }

    // 上一行是「还款（元）/ 金额」这种标题
    {
      const before = text.slice(0, start).trimEnd();
      const prevLine = before.split('\n').pop() ?? '';
      if (/（元）|\(元\)|金额|还款/.test(prevLine)) score += 60;
    }

    // 实付 > 标价 / 最低还款 / 本期应还
    const isPaidLine = PAID_HINTS.some((h) => line.includes(h));
    if (isPaidLine) score += 110;
    if (NOMINAL_HINTS.some((h) => line.includes(h)) && !isPaidLine) {
      score -= /本期应还|最低还款|剩余应还|信用额度|可用额度/.test(line) ? 140 : 80;
    }

    // 收入金额常写成 "+3.00" 或 "+ 1.00" / "+¥1.00"（兼容粗体 ¥ 被 OCR 误识为 Y）
    {
      const beforeAmt = text.slice(Math.max(0, start - 6), start);
      if (/(?:^|[^\d])\+\s*[¥￥Y]?\s*$/.test(beforeAmt)) score += 55;
    }

    // 卡号尾号 (8842)、百分比 93%、促销广告行都不是金额
    {
      const p1 = text.slice(Math.max(0, start - 1), start);
      const n1 = text.slice(end, end + 1);
      if ((p1 === '(' || p1 === '（') && (n1 === ')' || n1 === '）') && raw.length === 4) {
        score -= 80;
      }
      if (n1 === '%') score -= 120;
      // 仅惩罚紧邻银行/卡/尾号的 4 位数字（如「招行卡 8842」「尾号为6618」），
      // 避免「建行信用卡买电脑5999」「充交通卡50」的真实金额被行内的「卡」字误杀
      const beforeForCard = text.slice(Math.max(0, start - 10), start);
      const isCardTailCand =
        digits.length === 4 &&
        !raw.includes('.') &&
        /(?:尾号|卡号|后四位|末四位|银行卡|储蓄卡|信用卡|借记卡|一卡通|银行|卡)[为是:：\s（(\*]*$/.test(
          beforeForCard
        );
      if (isCardTailCand) score -= 120;
      else if (/尾号|卡号/.test(line) && digits.length === 4 && !raw.includes('.')) score -= 60;
      if (/达标领|至高\s*\d|最高可?领|满\s*\d+\s*减|领.*现金红包|有机会获得\s*\d+元|支付红包|碰一下立减|刷掌立减|随机立减|笔笔返现|支付立减|支付优惠|店铺满减|店铺优惠|政府补贴|国补|淘金币抵扣|集分宝抵扣|积分抵扣|红包抵扣|优惠券|已退款|退款记录|恢复可用额度/.test(line)) {
        score -= 140;
      }
    }

    // 数字前紧邻减号/负号：支付金额常见写法 "-9.42" 或 "- 2.10"
    // 但日期里的「2026-07-05」不能算
    {
      const beforeAmt = text.slice(Math.max(0, start - 6), start);
      if (/(?:^|[^\d])[-−]\s*[¥￥Y]?\s*$/.test(beforeAmt)) score += 55;
    }

    // 日期时间里的数字（2026-07-05 12:26:30）不是金额
    if (/\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(line)) score -= 140;

    // 下一行写着「交易成功 / 支付成功」→ 这个数字就是本次金额
    const restAfter = text.slice(end);
    const nextLine = restAfter.split('\n').map((x) => x.trim()).filter(Boolean)[0] ?? '';
    if (SUCCESS_HINTS.some((h) => nextLine.includes(h))) score += 100;
    // 上面两行内出现「交易成功」也算
    const beforeLine = text.slice(Math.max(0, start - 60), start);
    if (SUCCESS_HINTS.some((h) => beforeLine.includes(h))) score += 40;
    // 噪声按整行判断：避免「余额 12,345.67」被选中，同时排除账户名「余额宝」误伤
    const lineForNoise = line.replace(/余额宝/g, '');
    if (NOISE_HINTS.some((h) => lineForNoise.includes(h))) score -= 90;

    // 小数（含 OCR 逗号小数点 9,42 及招行圆圈问号粘连 0.500 / 0,500）
    if (/\.\d{2}0?$/.test(raw) || /^\d{1,7},\d{2}$/.test(raw) || /^0,\d{2}0$/.test(raw)) score += 45;
    else if (/\.\d{1}$/.test(raw) || /^\d{1,7},\d{1}$/.test(raw)) score += 25;

    // 时间 / 日期
    if (next1 === ':' || prev1 === ':') score -= 140;
    if (/^\d{4}$/.test(digits) && /[年/-]/.test(next1)) score -= 120;
    if (/[年月日]/.test(next1)) score -= 80;

    // 订单号 / 长数字（1,000.00 这种带小数/千分位的金额不算）
    if (digits.length >= 6 && !raw.includes(',') && !/\.\d{2}$/.test(raw)) {
      score -= 110;
    }
    if (/^\d{11}$/.test(digits)) score -= 120;

    // 「第 3 笔」这类序号、量词（「2个包子」「3杯奶茶」「3个人」「8折」「8.5公里」「18分钟」）、独立车次（G1234，排除 KFC35/ChatGPT140）及纯钟点（「8点吃面」）不是金额
    if (/第$/.test(prev2) || prev1 === '第') score -= 100;
    const prev2Char = start >= 2 ? text[start - 2] : '';
    if (
      /[GDCZTK]/.test(prev1) &&
      !/[A-Za-z]/.test(prev2Char) &&
      !raw.includes('.') &&
      digits.length <= 4
    ) {
      score -= 140;
    }
    if (/^(?:公里|千米|厘米|毫米|分钟|小时|个人|km|cm|mm|ml|[个杯瓶碗份张本件只斤包盒条根双套台辆次趟天岁号楼层排座车人折升度])/i.test(ahead)) {
      score -= 110;
    }
    if (next1 === '点' && !/^\d/.test(ahead.slice(1, 2))) {
      score -= 110;
    }

    // 纯整数且不长，给一点点基础分（「星巴克 32」这种）
    if (!raw.includes('.') && digits.length <= 4) score += 10;

    cands.push({ m, score, line });
  }

  if (cands.length === 0) return {};

  // 分数高的优先；同分取靠后的（小票金额一般在下方）
  cands.sort((a, b) => b.score - a.score || (b.m.index ?? 0) - (a.m.index ?? 0));
  const best = cands[0];

  // 正常候选：分数为正，且金额不能大到像订单号
  if (best.score > 0) {
    const value = parseMoneyToken(best.m[0]);
    if (value && value <= MAX_REASONABLE_AMOUNT) {
      const s = best.m.index ?? 0;
      return { amount: value, range: [s, s + best.m[0].length] };
    }
  }

  // 全部像噪声：只在「看起来确实是钱」的候选里兜底，
  // 不再盲取最后一个数字（否则订单号/余额/尾号会被自动入账）。
  const fallback = cands.find((c) => isPlausibleAmount(c.m[0], c.line));
  if (!fallback) return {};
  const value = parseMoneyToken(fallback.m[0]);
  if (!value) return {};
  const s = fallback.m.index ?? 0;
  return { amount: value, range: [s, s + fallback.m[0].length] };
}

/**
 * 只在「独立成词」时才把短语从商户名里去掉。
 * 「获得加班费」里的「加班」是词的一部分，不能拆 —— 否则会变成「获得 费」。
 */
function dropPhrase(text: string, phrase: string): string {
  if (!phrase) return text;
  const dropLine = (line: string) => {
    const tokens = line.split(/[ \t]+/).filter(Boolean);
    if (tokens.includes(phrase)) {
      return tokens.filter((x) => x !== phrase).join(' ');
    }
    if (line.trim() === phrase) return '';
    return line;
  };
  return text.split('\n').map(dropLine).join('\n');
}

/** 这些行是标签/字段/按钮，不可能是商户名 */
const NON_MERCHANT_LINES = [
  '详情',
  '账单详情',
  '交易币种',
  '交易类型',
  '交易摘要',
  '可用余额',
  '账户查询',
  '明细查询',
  '信用卡申请',
  '零钱理财',
  '理财非存款',
  '产品有风险',
  '赚到钱',
  '活钱管理',
  '全部账单',
  '交易成功',
  '支付成功',
  '交易失败',
  '订单金额',
  '花呗立减',
  '支付时间',
  '付款方式',
  '商品说明',
  '查看购物详情',
  '支付奖励',
  '收单机构',
  '清算机构',
  '收款方全称',
  '账单管理',
  '我的消费图鉴',
  '账单分类',
  '标签',
  '商业服务',
  '买软件',
  '月支出',
  '月收入',
  '月结余',
  '净资产',
  '请选择',
  '查看更多',
  '立即领取',
  '交易详情',
  '动账详情',
  '还款详情',
  '订单详情',
  '订单信息',
  '交易信息',
  '支付信息',
  '账单信息',
  '商户信息',
  '商品信息',
  '收款方信息',
  '付款信息',
  '备注',
  '复制',
  '常见问题',
  '查看原订单',
  '立即查看',
  '查看全部',
  '客服',
  '帮助',
  '首页',
  '还款去向',
  '还款时间',
  '还款成功',
  '去查看',
  '商户名称',
  '付款账户',
  '创建时间',
  '流水编号',
  '余额',
  '交易服务',
  '当前状态',
  '交易单号',
  '经营单号',
  '主页',
  '留言',
  '发起群收款',
  '对订单有疑问',
  '对订单有疑惑',
  '申请电子凭证',
  '电子凭证',
  '账单服务',
  '收款方服务',
  '小票',
  '本服务由',
  '页面',
  '返回',
  '为您推荐',
  '推荐',
  '猜你喜欢',
  '热销',
  '广告',
  '活动',
  '领券',
  '优惠券',
  '商户单号',
  '商家单号',
  '更多',
  '转账金额',
  '转账成功',
  '收款账户',
  '收款人',
  '我的账户',
  '继续转账',
  '通知收款人',
  '完成',
  '添加',
  '计入收支',
  '扣费解读',
  '已解锁',
  '去兑换',
  '贴纸',
  '交通出行',
  '通勤',
  '旅行公交地铁',
  '他人转入',
  '所属账本',
  '不计入本月收支',
  '银行交易类型',
  '交易卡号',
  '交易时间',
  '付款账号',
  '付款银行',
  '交易备注',
  '达标领',
  '记录点什么',
  '银联代付',
  '中国银联成员机构',
  '支付方式',
  '银联交易详情',
  '受理服务机构',
  '调研问卷',
  '查看余额',
  '请登录',
  '点击展开更多',
  '点击展开',
  '管理钱包快付',
  '在此商户的交易',
  '查看常见问题',
  '对此账单有疑问',
  '查看发票',
  '申请电子交易凭证',
  '查看月付账单',
  '对账单有疑问',
  '联系客服',
  '快捷管理',
  '云闪付银行卡一键查',
  '给TA转账',
  '查看往来记录',
  '极速支付成功',
  '先用后付自动扣款成功',
  '提现成功',
  '免单奖励',
  '下单后抽免单',
  '共1笔订单',
  '其他服务',
  '处理进度',
  '提现申请',
  '处理中',
  '提现已到账',
  '入账情况',
  '服务类型',
  '消费场景',
  '下单平台',
  '交易类别',
  '受理网络',
  '转账给自己',
  '查看刮现金机会',
  '即将失效',
  '恢复可用额度',
  '收起',
  '人喜欢',
  '特价外卖团购',
  '服务 交易详情',
  '打开美团App首页',
  '从我的页进入钱包',
  '使用记账本',
  '余额查询',
  '交易渠道',
  '转账附言',
  '交易说明',
  '到账方式',
  '收款方式',
  '付款商家',
  '转账时间',
  '到账时间',
  '付款备注',
  '账单说明',
  '商品订单',
  '月付账单信息',
  '账户查询',
  '明细查询',
  '信用卡申请',
  '零钱理财',
  '稳健投资',
  '再来一单',
  '去评价',
  '查看物流',
  '申请售后',
  '延长收货',
  '联系商家',
  '开发票',
  '申请开票',
  '退款详情',
  '退款成功',
  '退款已到账',
  '信用卡还款通知',
  '刷掌立减',
  '政府补贴',
  '店铺满减',
  '淘金币抵扣',
  '小程序',
  '拼着买才便宜',
  '查看商家订单',
  '管理扣费服务',
  '本服务由财付通提供',
  '交易服务',
  '去逛逛',
  '微信支付商户',
  '先用后付',
  '先享后付',
  '免密支付',
  '自动扣款',
];

/** 判断一行是不是「标签 / 按钮 / 数字」，不可能是商户名 */
function isNoiseLine(ln: string): boolean {
  if (!ln) return true;
  if (OPERATION_WORDS.includes(ln.trim())) return true;
  if (isMaskedPersonName(ln)) return true;
  if (ln.trim() === '分类' || ln.trim() === '删除') return true;
  if (ln.length < 2 || ln.length > 24) return true;
  if (/^(?:支付方式|付款方式|付款账户|支付账户|收款方式|到账方式|原路退回至|退回账户|卡号|分类|所属账本|交易摘要|交易备注|银行交易类型|交易卡号|付款账号|付款银行|收款账号|收款银行|付款时间|交易时间|入账时间|到账时间|转账时间|记账时间|查看详情|交易类别|受理网络|受理服务机构|交易说明|账单说明|交易渠道|转账附言|附言|付款备注|退款记录|入账情况|服务类型|免单奖励|手机号|本期应还|最低还款|本次已还|已还金额|退款金额|实付金额|实付款|商品金额|里程|时长|折合人民币|约合人民币)(?:\s*[:：]|\s+)/.test(ln)) {
    return true;
  }
  if (/您尾号为?\d{4}的.*交易提醒|储蓄账户最新交易提醒|计入\d{4}年\d{1,2}月账单|还款日\d{1,2}月\d{1,2}日|已退款|有机会获得\s*\d+元|活钱管理就用|理财非存款|^小程序|^[GDCZTK]\d{1,4}次|\d{1,2}车\d{1,3}[A-F]?号|(?:USD|HKD|JPY|EUR|GBP)\s*\d/i.test(ln)) {
    return true;
  }
  // 「余额宝＞ / 交通出行＞ / 添加＞」这类是页面按钮，不是商户名
  if (/[>＞]\s*$/.test(ln)) return true;
  if (NON_MERCHANT_LINES.some((h) => ln.includes(h))) return true;
  if (/¥|￥/.test(ln)) return true;
  if (/^\d{1,2}[:：]\d{2}/.test(ln)) return true;
  if (/\d{6,}/.test(ln)) return true;
  // 纯数字 / 纯符号（保留 7-11 便利店品牌）
  if (!/^7[\-\s]?11$/.test(ln.trim()) && /^[\d\s.,:：\-−+/%¥￥]+$/.test(ln)) return true;
  // 「7月主动还款（元）」「21.77已还至…账单」这类标题行
  if (/（元）|\(元\)/.test(ln)) return true;
  if (/已还至|月账单|还款去向|还款详情|去查看/.test(ln)) return true;
  // 分值特别小或特别大的整行
  if (/^\s*[-−+]?\s*\d+(?:[.,]\d{1,2})?\s*$/.test(ln)) return true;
  return false;
}

/** OCR 经常把箭头、方框、项目符号读进来，统一清掉 */
const OCR_JUNK = /[＞＜<>‹›«»⟨⟩❮❯➤➢▶◀▲▼►◄「」『』【】〔〕《》〈〉•·▪▫■□◆◇○●◎☆★※→←↑↓↗↘⇢➜➝~～`|]/g;

/** 全角数字、全角小数点、全角货币符转成半角；精准修复数字间 OCR 中圆点小数（28·50 → 28.50）与 Y28.50 → ¥28.50 */
function normalizeWidths(text: string): string {
  return text
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/￥/g, '¥')
    .replace(/(\d)[·•](\d{1,2})(?!\d)/g, '$1.$2')
    .replace(/(^|[\s:：+\-])Y(?=\s*\d{1,7}\.\d{1,2}(?:\s|$|[^\dA-Za-z]))/g, '$1¥')
    .replace(/[．。](?=\d)/g, '.')
    .replace(/(?<=\d)[，、](?=\d{3}\b)/g, ',')
    .replace(/：/g, ':')
    .replace(/[－–—−]/g, '-')
    // OCR 常见：+O.84 / 1O0 / 2l.50
    .replace(/([+\-¥])\s*[Oo](?=[.,]?\d)/g, '$10')
    .replace(/([+\-¥])\s*[lI](?=[.,]?\d)/g, '$11')
    .replace(/(\d)[Oo](?=[.,]?\d)/g, '$10')
    .replace(/(\d)[lI](?=[.,]?\d)/g, '$11');
}

export function stripOcrNoise(text: string): string {
  return normalizeWidths(text)
    .replace(OCR_JUNK, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n');
}

/** 从账单里读时间：优先「支付时间 / 交易时间」那几行 */
function extractBillDate(text: string, refNow = Date.now()): number | undefined {
  const lines = text.split('\n').map((l) => l.trim());
  // 优先用「支付时间」，其次交易/付款/入账，最后才是创建/下单
  const LABEL_ORDER = [
    '支付时间',
    '交易时间',
    '转账时间',
    '付款时间',
    '扣款时间',
    '入账时间',
    '到账时间',
    '记账时间',
    '还款时间',
    '账单时间',
    '乘车时间',
    '创建时间',
    '下单时间',
  ];

  // 按优先级找标签行 → 同行或下一行（优先带时分，其次纯日期）
  for (const requireTime of [true, false]) {
    for (const label of LABEL_ORDER) {
      for (let i = 0; i < lines.length; i++) {
        if (!lines[i].includes(label)) continue;
        const same = parseDateTimeText(lines[i], refNow, { requireTime });
        if (same) return same;
        for (let j = i + 1; j < Math.min(lines.length, i + 4); j++) {
          const v = parseDateTimeText(lines[j], refNow, { requireTime });
          if (v) return v;
        }
      }
    }
  }
  // 再退而求其次：全文第一个像日期时间的，然后才纯日期（跳过车票发车时间/到期还款日等非交易时间）
  const NON_TXN_DATE_LINE = /(?:开$|出发|到达|截止|有效期|还款日\d|免息期)/;
  for (const requireTime of [true, false]) {
    for (const l of lines) {
      if (NON_TXN_DATE_LINE.test(l)) continue;
      const v = parseDateTimeText(l, refNow, { requireTime });
      if (v) return v;
    }
  }

  return parseDateTimeText(text, refNow);
}

/** 商品说明 / 交易摘要 / 京东服务详情 / 抖音商品订单的值：门店编号或商品名里常有一长串文字，不能当噪声丢掉 */
function goodsValue(lines: string[]): string | undefined {
  const LABELS = [
    '商品说明',
    '交易摘要',
    '交易备注',
    '商品名称',
    '附言',
    '商品',
    '账单说明',
    '交易说明',
    '付款备注',
    '服务详情',
    '商品订单',
    '订单详情',
  ];
  for (const label of LABELS) {
    const at = lines.findIndex((l) => {
      const t = l.trim();
      return t === label || t.startsWith(label + '：') || t.startsWith(label + ':') || t.startsWith(label + ' ');
    });
    if (at < 0) continue;
    const same = lines[at].replace(label, '').replace(/^[:：\s]+/, '').trim();
    if (same && !isLabelLine(same) && !/^共\d+笔订单$|^查看原订单/.test(same)) return same;
    for (let k = at + 1; k < Math.min(lines.length, at + 4); k++) {
      const next = (lines[k] ?? '').trim();
      if (!next) continue;
      if (/^共\d+笔订单$|^查看原订单/.test(next)) continue;
      if (NON_MERCHANT_LINES.some((h) => next === h) || isLabelLine(next)) continue;
      return next;
    }
  }
  return undefined;
}

/** 找出最像「商品标题」的一行：优先商品说明/交易摘要字段，否则选长、含中文、非卡号的文本 */
function pickGoodsLine(text: string): string | undefined {
  const allLines = text.split('\n').map((l) => l.trim());
  const byField = goodsValue(allLines);
  if (byField) return byField;

  const lines = allLines.filter((l) => l.length >= 6);

  let best: string | undefined;
  for (const ln of lines) {
    if (!/[\u4e00-\u9fa5]/.test(ln)) continue;
    // 广告、短信字段、页面标签都不算商品名
    if (isNoiseLine(ln) || isJunkValue(ln)) continue;
    if (/有限责任公司|股份有限公司|集团有限公司/.test(ln)) continue;
    if (/订单号|流水号|验证码/.test(ln)) continue;
    // 银行短信的通知句不是商品
    if (/尾号|储蓄账户|交易提醒|账户余额|可用余额/.test(ln)) continue;
    // 纯方向金额行（「支出 35.50元」）不是商品
    if (/^(?:支出|收入|付款|扣款|消费|收款)\s*[-−+]?\s*[¥￥]?\s*\d[\d,]*(?:\.\d{1,2})?\s*元?$/.test(ln)) continue;
    // 银行卡 / 掩码卡号 / 付款方式：不是商品
    if (/储蓄卡|信用卡|银行卡|一卡通|余额宝|零钱|银联|\*{2,}\s*\d{4}|\(\d{4}\)|（\d{4}）/.test(ln)) continue;
    if (!best || ln.length > best.length) best = ln;
  }
  return best;
}

/** 去掉「纯标签行」（付款方式、收款方全称…），只留下值 */
function stripLabelLines(text: string): string {
  return text
    .split('\n')
    .map((l) => l.trim().replace(/[>＞\s]+$/, ''))
    .filter((l) => {
      if (!l) return false;
      return !NON_MERCHANT_LINES.some((h) => l === h);
    })
    .join('\n');
}

/** 取「标签 → 值」：同行有值用同行，否则取下一行的非标签内容 */
function labelValue(lines: string[], label: string): string | undefined {
  const idx = lines.findIndex((l) => l.includes(label));
  if (idx < 0) return undefined;
  const rest = lines[idx]
    .replace(label, '')
    .replace(/^[:：\s]+/, '')
    .replace(/[>＞\s]+$/, '')
    .trim();
  if (rest) return rest;
  const next = lines[idx + 1]?.trim();
  if (!next || isNoiseLine(next)) return undefined;
  return next.replace(/[>＞\s]+$/, '').trim() || undefined;
}

/** 金额样的一行：9.42 / -9.42 / ¥1,234.56 / ￥9.42 */
const MONEY_TOKEN_RE = '(\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?|\\d{1,7}(?:[.,]\\d{1,2})?)';
const MONEY_LINE = new RegExp(`^[-−+]?\\s*[¥￥]?\\s*${MONEY_TOKEN_RE}\\s*元?$`);
const MONEY_SAME_LINE = new RegExp(MONEY_TOKEN_RE);

/**
 * 账单截图专用解析：OCR 出来是「商户名 → 金额 → 交易成功」这种竖排结构，
 * 比逐行打分更可靠。
 *
 * 返回 undefined 表示这不像账单，交回通用逻辑。
 */
function parseReceipt(
  text: string
): {
  amount: number;
  direction?: 'income' | 'expense';
  merchant?: string;
  goods?: string;
  payMethod?: string;
} | undefined {
  if (!text.includes('\n')) return undefined;

  const lines = text
    .split(/\n+/)
    .map((x) => x.trim())
    .filter((x) => x.length > 0);

  if (lines.length < 3) return undefined;

  // ① 找「交易成功 / 支付成功 / 还款成功 / 提现成功」这行——它上面紧挨着的数字就是实付金额
  const okIdx = lines.findIndex((l) =>
    /交易成功|支付成功|付款成功|交易完成|已支付|还款成功|提现成功/.test(l)
  );

  // 没有成功标记：优先检测「独立退款终态页」，其次用「实付 / 订单金额 − 多重优惠」算实付
  if (okIdx < 1) {
    const numAfter = (label: string): number | undefined => {
      const idx = lines.findIndex((l) => l.includes(label));
      if (idx < 0) return undefined;
      const same = lines[idx].match(MONEY_SAME_LINE);
      if (same && !/^\d+$/.test(label)) {
        const v = parseMoneyToken(same[1]);
        if (v !== undefined) return v;
      }
      for (let k = idx + 1; k <= Math.min(lines.length - 1, idx + 3); k++) {
        const m = lines[k].match(MONEY_LINE);
        if (m) {
          const v = parseMoneyToken(m[1]);
          if (v !== undefined) return v;
        }
      }
      return undefined;
    };

    // ① 独立退款终态页（退款成功 / 退款已到账 / 原路退回至 / 全额退款，且非正常消费的「退款记录」行，且原文不含负号支出主金额）
    const hasNegativeMainAmount = lines.some((l) => /^[-−]\s*[¥￥]?\s*\d/.test(l));
    const refundOkIdx = hasNegativeMainAmount
      ? -1
      : lines.findIndex(
          (l) =>
            !/^退款记录/.test(l) &&
            (/^(?:退款成功|退款已到账|全额退款|部分退款成功|原路退回成功|退款到账)$/.test(l) ||
              /(?:退款成功|退款已到账|原路退回至)/.test(l))
        );
    if (refundOkIdx >= 0) {
      const refundAmt =
        numAfter('退款金额') ??
        numAfter('实际退款') ??
        (() => {
          for (let i = refundOkIdx - 1; i >= Math.max(0, refundOkIdx - 3); i--) {
            const rawLine = lines[i].trim();
            if (rawLine.startsWith('-') || rawLine.startsWith('−')) continue;
            const m = rawLine.match(MONEY_LINE);
            if (m) {
              const v = parseMoneyToken(m[1]);
              if (v !== undefined && v > 0) return v;
            }
          }
          return undefined;
        })();
      if (refundAmt && refundAmt > 0) {
        const merchantCand = lines.find(
          (l) => !isNoiseLine(l) && /[\u4e00-\u9fa5A-Za-z]{2}/.test(l)
        );
        return {
          amount: refundAmt,
          direction: 'income',
          merchant: merchantCand,
          goods: goodsValue(lines),
          payMethod:
            labelValue(lines, '原路退回至') ??
            labelValue(lines, '退回账户') ??
            labelValue(lines, '到账方式') ??
            labelValue(lines, '付款方式') ??
            labelValue(lines, '支付方式'),
        };
      }
    }

    // ② 显式实付款行直接胜出（避免有商品金额 + 多重补贴时漏扣）
    const explicitPaid =
      numAfter('实付款') ??
      numAfter('实付金额') ??
      numAfter('实际支付') ??
      numAfter('实际扣款') ??
      numAfter('实付');
    if (explicitPaid && explicitPaid > 0) {
      const merchantCand = lines.find(
        (l) => !isNoiseLine(l) && /[\u4e00-\u9fa5A-Za-z]{2}/.test(l)
      );
      return {
        amount: explicitPaid,
        merchant: merchantCand,
        goods: goodsValue(lines),
        payMethod:
          labelValue(lines, '付款方式') ??
          labelValue(lines, '支付方式') ??
          labelValue(lines, '付款账户'),
      };
    }

    // ③ 无实付行：订单金额/商品金额 减去所有立减/优惠/补贴/红包之和
    const order = numAfter('订单金额') ?? numAfter('商品金额');
    if (order && order > 0) {
      let totalOff = 0;
      const seenDiscountIdx = new Set<number>();
      for (let i = 0; i < lines.length; i++) {
        if (!/立减|优惠|红包|补贴|满减|抵扣/.test(lines[i])) continue;
        if (/优惠推荐|优惠券领/.test(lines[i])) continue;
        if (seenDiscountIdx.has(i)) continue;
        const mSame = lines[i].match(MONEY_SAME_LINE);
        let dVal: number | undefined;
        if (mSame) {
          dVal = parseMoneyToken(mSame[1]);
        } else if (i + 1 < lines.length) {
          const mNext = lines[i + 1].match(MONEY_LINE);
          if (mNext) dVal = parseMoneyToken(mNext[1]);
        }
        if (dVal && dVal > 0 && dVal < order) {
          seenDiscountIdx.add(i);
          totalOff += Math.abs(dVal);
        }
      }
      const paid = Math.round((order - totalOff) * 100) / 100;
      // 商户名交给 pickMerchantLine 打分，别随手取第一行中文（会取到「花呗＞」）
      return {
        amount: paid > 0 ? paid : order,
        goods: goodsValue(lines),
        payMethod: labelValue(lines, '付款方式') ?? labelValue(lines, '支付方式'),
      };
    }
    return undefined;
  }

  let amount: number | undefined;
  let direction: 'income' | 'expense' | undefined;
  let amountIdx = -1;
  for (let i = okIdx - 1; i >= Math.max(0, okIdx - 4); i--) {
    const m = lines[i].match(MONEY_LINE);
    if (!m) continue;
    const v = parseMoneyToken(m[1]);
    if (v !== undefined && v > 0) {
      amount = v;
      amountIdx = i;
      // 带 + 号是收入，带 - 号是支出
      const rawLine = lines[i].trim();
      if (rawLine.startsWith('+')) direction = 'income';
      else if (rawLine.startsWith('-') || rawLine.startsWith('−')) direction = 'expense';
      break;
    }
  }
  if (amount === undefined) return undefined;

  // ② 商户名：金额上方几行里，挑最像商户的那一行
  //    「城市通公用卡股份有限责任公司」这种长名字要赢过旁边的短广告词
  const COMPANY_HINT = /公司|店|行|馆|商|超市|餐厅|饭店|中心|银行|地铁|公交|医院|学校/;
  // 状态栏 / 信号 / 电量这类行，不可能是商户
  const STATUS_BAR = /4G|5G|WiFi|WIFI|%|信号|电量|定位|蓝牙/;
  let merchant: string | undefined;
  let bestScore = -1;
  // 微信账单把名字放在金额下面，支付宝/微信商户页放在上面（商户主页常有「喜欢/小程序/服务」隔开 4~5 行）
  for (let i = amountIdx - 5; i <= amountIdx + 2; i++) {
    if (i < 0 || i >= lines.length || i === amountIdx) continue;
    const ln = lines[i];
    if (isNoiseLine(ln)) continue;
    let score = ln.length;
    if (COMPANY_HINT.test(ln)) score += 30;
    if (/[\u4e00-\u9fa5]/.test(ln)) score += 20;   // 中文优先
    if (!/\d/.test(ln)) score += 10;                 // 不含数字优先
    if (STATUS_BAR.test(ln)) score -= 60;             // 状态栏直接压下去
    score += Math.max(0, 5 - Math.abs(i - amountIdx)); // 离金额越近越好
    if (score > bestScore) {
      bestScore = score;
      merchant = ln;
    }
  }

  return {
    amount,
    direction,
    merchant,
    goods: goodsValue(lines),
    payMethod:
      labelValue(lines, '付款方式') ??
      labelValue(lines, '支付方式') ??
      labelValue(lines, '收款方式') ??
      labelValue(lines, '到账方式') ??
      labelValue(lines, '交易卡号') ??
      labelValue(lines, '卡号') ??
      labelValue(lines, '付款账户'),
  };
}

/**
 * OCR 出来的小票/账单里挑出「像商户名」的那一行。
 * 单行文本（手打的一句话）不适用，返回 undefined 交给原逻辑。
 */
function pickMerchantLine(text: string): string | undefined {
  if (!text.includes('\n')) return undefined;

  const lines = text
    .split(/\n+/)
    .map((x) => x.trim())
    .filter((x) => x.length >= 2);

  if (lines.length === 0) return undefined;

  // 统一用全局的噪声判断（含标签、金额标题、账单行）
  const isNoise = (ln: string) => isNoiseLine(ln) || /\d{6,}/.test(ln) || ln.length > 24;

  const moneyLine = (ln: string) => /^[-−+]?\s*[¥￥]?\s*\d+[.,]\d{1,2}$/.test(ln);

  // 像「店 / 公司 / 中心」的加分，像「单号 / 时间 / 优惠」的减分
  const BIZ_SUFFIX =
    /店|超市|商场|餐厅|饭店|馆|中心|公司|集团|药房|药店|书店|咖啡|奶茶|餐饮|食品|商贸|market|store|shop/;
  const NOT_BIZ =
    /单号|编号|流水|时间|账单|还款|退款|优惠|活动|推荐|余额|卡号|尾号|实付|合计|订单|状态|备注/;

  let best: { ln: string; score: number } | undefined;

  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (isNoise(ln)) continue;

    let score = 0;
    if (/[\u4e00-\u9fa5]/.test(ln)) score += 30;
    if (ln.length >= 3 && ln.length <= 14) score += 15;
    if (!/\d/.test(ln)) score += 10;
    if (BIZ_SUFFIX.test(ln)) score += 25;
    if (NOT_BIZ.test(ln)) score -= 45;
    if (ln.length <= 2) score -= 30;
    score += Math.max(0, 20 - i * 3); // 越靠前越可能是商户名

    // 紧跟在这一行下面的就是金额 → 极强的信号
    const next = lines[i + 1] ?? '';
    if (moneyLine(next)) score += 60;

    if (!best || score > best.score) best = { ln, score };
  }

  return best && best.score >= 30 ? best.ln : undefined;
}

const SINGLE_STOP_RES = STOP_WORDS.filter((w) => [...w].length === 1).map(
  (w) => new RegExp(`(^|[\\s\\d])${w}(?=[\\s\\d]|$)`, 'g')
);
const MULTI_STOP_WORDS = STOP_WORDS.filter((w) => [...w].length > 1);

function cleanMerchant(text: string): string {
  let out = text;
  for (const re of SINGLE_STOP_RES) {
    re.lastIndex = 0;
    out = out.replace(re, ' ');
  }
  for (const w of MULTI_STOP_WORDS) {
    if (w === '支付') {
      // 「支付宝」不能被拆成「宝」
      out = out.replace(/支付(?!宝)/g, ' ');
    } else if (w === '下午') {
      // 「下午茶」不能被拆成「茶」
      out = out.replace(/下午(?!茶)/g, ' ');
    } else {
      out = out.split(w).join(' ');
    }
  }
  // 兜底：只保留中文、字母、数字、空格和 & - ' .
  // 这样任何 OCR 读进来的箭头、引号、方框、表情都会被清掉
  out = out.replace(/[^\u4e00-\u9fa5A-Za-z0-9\s&'\-.]/g, ' ');
  return out.replace(/\s+/g, ' ').trim();
}

/**
 * 自然语言一句话的收支方向识别（支持 卖出/卖掉/卖/收到/赚了 ↔ 买入/买了/买/花了/吃了 双向互通）。
 * 注意屏蔽「外卖 / 小卖部 / 专卖 / 好特卖 / 贩卖机」等含「卖」实为支出的词，
 * 并在同一句同时出现买和卖时按动作先后（主谓语）裁决。
 */
export function detectSentenceDirection(input: string): 'income' | 'expense' | undefined {
  const raw = (input ?? '').trim();
  if (!raw) return undefined;

  // 明确优先级最高：退票费/手续费/滞纳金 → 支出；退款/退货（如「外卖退款 20」「买菜退了 10」）→ 收入；发红包/给某人转账 → 支出
  if (/退卡费|退票费|手续费|违约金|滞纳金|罚金/.test(raw)) {
    return 'expense';
  }
  if (/外卖退款|退款成功|退款|退货|退回|退了|退押金|退费|退钱/.test(raw)) {
    return 'income';
  }
  if (/发红包|给红包|红包支出|转账给|转给|给[\u4e00-\u9fa5A-Za-z]{1,6}转了/.test(raw)) {
    return 'expense';
  }

  // 把容易误触发「卖」的支出复合词替换成等长占位，保留字符位置用于先后比较
  const maskedForSell = raw.replace(
    /外卖|小卖部|专卖店|专卖|热卖|特卖|好特卖|自动售卖|售卖机|贩卖机|贩卖|义卖|买卖|拍卖行/g,
    (m) => ' '.repeat(m.length)
  );
  const maskedForBuy = raw.replace(
    /买卖|买家|吃亏|吃惊|吃醋|吃苦|吃香|吃紧|吃力/g,
    (m) => ' '.repeat(m.length)
  );

  const INCOME_RE =
    /卖出|卖掉|卖了|卖给|卖出去|卖货|转卖|倒卖|变卖|售出|出售|卖闲置|卖旧|卖废品|卖书|二手出|出闲置|出掉了|出掉|出了个|出个|回血|卖|收到|收了|收款|收房租|收租金|入账|进账|到账|赚了|赚到|赚|挣了|挣到|挣|领了|领到|捡了|捡到|中奖|回款|返现|返利|返还|佣金|分红|利息|收益|报销|补贴|津贴|发津贴|发绩效|生活费|发工资|工资|发薪|奖金|年终奖|提现|跑单|兼职|副业|抢红包|收红包|领红包|红包|收入/g;
  const EXPENSE_RE =
    /买入|买进|买了|买个|买瓶|买杯|买点|买菜|买饭|买书|买药|买衣服|买东西|购买|采购|下单|买单|买|花了|花掉|花费|付了|付款|支付|消费|扣款|扣费|支出|给了|交了|缴了|交房租|交水电|交物业|交话费|充了|充话费|充流量|充值|续费|订阅|外卖|点外卖|点餐|点单|点了|小卖部|好特卖|吃了|吃早饭|吃午饭|吃晚饭|吃饭|吃夜宵|吃|喝了|喝|打车|坐地铁|坐公交|加油|停车费|停车|过路费|洗车|修车|保养|理发|剪头|看电影|看病|挂号|体检|寄快递|发快递|租房|逛超市|请客|随礼|还花呗|还白条|还借呗|还信用卡/g;

  let lastIncomeIdx = -1;
  let m: RegExpExecArray | null;
  while ((m = INCOME_RE.exec(maskedForSell)) !== null) {
    lastIncomeIdx = m.index + m[0].length;
  }

  let lastExpenseIdx = -1;
  while ((m = EXPENSE_RE.exec(maskedForBuy)) !== null) {
    lastExpenseIdx = m.index + m[0].length;
  }

  if (lastIncomeIdx < 0 && lastExpenseIdx < 0) return undefined;
  if (lastIncomeIdx >= 0 && lastExpenseIdx < 0) return 'income';
  if (lastExpenseIdx >= 0 && lastIncomeIdx < 0) return 'expense';
  // 同时出现（如「把买的耳机卖了 200」「卖旧书的钱买了奶茶 18」）：靠后的主动作生效
  return lastIncomeIdx > lastExpenseIdx ? 'income' : 'expense';
}

/** 关键词包含判断：纯 ASCII/数字词做词边界检查（避免 "ai" 误命中 "Lead Fair" / "Haier"） */
function matchesCategoryKeyword(lowerText: string, lowerKw: string): boolean {
  if (!lowerKw) return false;
  if (!/^[a-z0-9]+$/i.test(lowerKw)) return lowerText.includes(lowerKw);
  let idx = lowerText.indexOf(lowerKw);
  while (idx >= 0) {
    const prev = idx > 0 ? lowerText[idx - 1] : '';
    const next = idx + lowerKw.length < lowerText.length ? lowerText[idx + lowerKw.length] : '';
    if (!/[a-z0-9]/i.test(prev) && !/[a-z0-9]/i.test(next)) return true;
    idx = lowerText.indexOf(lowerKw, idx + 1);
  }
  return false;
}

/**
 * 资产/理财总览页的「昨日收益 / 最新收益 / 日收益」提取（如微众银行账户首页、余额宝/零钱通/朝朝宝总览）：
 * - 精准提取「昨日收益 +2.74」，不被大号「总资产 ¥26,101.78」或同行左侧「累计收益 +367.87」抢走
 * - 排除标准交易详情页（含交易卡号/交易摘要/付款方式/商户名称等），避免底部理财广告误触发
 */
function extractDailyYieldSummary(text: string):
  | { amount: number; direction: 'income' | 'expense'; merchant: string }
  | undefined {
  if (/交易卡号|交易摘要|银行交易类型|商户名称|商品说明|付款方式|支付方式|交易单号|流水编号|收单机构/.test(text)) {
    return undefined;
  }

  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  // ① 同行匹配「昨日收益 +2.74 / 昨日收益(元)：+2.74 / 最新收益 +1.25 / 日收益 +0.88」
  //    兼容「累计收益 +367.87 昨日收益 +2.74」位于同一行，精准定位「昨日收益」之后的数值
  const INLINE_RE =
    /(昨日收益|最新收益|日收益|当日收益|昨日盈亏)\s*(?:[（(][^）)\n]{1,6}[）)])?\s*[:：]?\s*([+\-−]?)\s*[¥￥]?\s*(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d{1,6}(?:[.,]\d{1,2})?)(?!\s*[%万亿])/;
  for (const ln of lines) {
    const m = ln.match(INLINE_RE);
    if (!m) continue;
    const val = parseMoneyToken(m[3]);
    if (val !== undefined && val > 0 && val <= 1_000_000) {
      const sign = m[2];
      return {
        amount: val,
        direction: sign === '-' || sign === '−' ? 'expense' : 'income',
        merchant: m[1] === '昨日盈亏' ? '昨日收益' : m[1],
      };
    }
  }

  // ② 竖排 / 双列并排卡片：
  //    - 单列：上一行「昨日收益(元)」，下一行「+2.74」
  //    - 双列：上一行「累计收益 昨日收益」（或「昨日收益 累计收益」），下一行「+367.87 +2.74」
  const STANDALONE_MONEY_RE =
    /^([+\-−]?)\s*[¥￥]?\s*(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d{1,6}(?:[.,]\d{1,2})?)$/;
  const MULTI_MONEY_RE =
    /([+\-−]?)\s*[¥￥]?\s*(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d{1,6}(?:[.,]\d{1,2})?)/g;
  for (let i = 0; i < lines.length; i++) {
    const singleLabelM = lines[i].match(
      /^(昨日收益|最新收益|日收益|当日收益|昨日盈亏)\s*(?:[（(][^）)]{1,6}[）)])?\s*[:：]?$/
    );
    if (singleLabelM) {
      for (let j = i + 1; j <= Math.min(lines.length - 1, i + 2); j++) {
        const mm = lines[j].match(STANDALONE_MONEY_RE);
        if (!mm) continue;
        const val = parseMoneyToken(mm[2]);
        if (val !== undefined && val > 0 && val <= 1_000_000) {
          const sign = mm[1];
          return {
            amount: val,
            direction: sign === '-' || sign === '−' ? 'expense' : 'income',
            merchant: singleLabelM[1] === '昨日盈亏' ? '昨日收益' : singleLabelM[1],
          };
        }
      }
      continue;
    }

    // 双列标题行：「累计收益 昨日收益」或「昨日收益 累计收益」紧跟两列数值行「+367.87 +2.74」
    const pairM = lines[i].match(
      /(累计收益|持有收益|总收益)(?:[（(][^）)]{1,6}[）)])?[\s:：/|]+(昨日收益|最新收益|当日收益|日收益|昨日盈亏)|(昨日收益|最新收益|当日收益|日收益|昨日盈亏)(?:[（(][^）)]{1,6}[）)])?[\s:：/|]+(累计收益|持有收益|总收益)/
    );
    if (pairM && i + 1 < lines.length) {
      const targetCol = pairM[2] ? 1 : 0;
      const labelText = pairM[2] ?? pairM[3] ?? '昨日收益';
      const nums = [...lines[i + 1].matchAll(MULTI_MONEY_RE)];
      const picked = nums[targetCol];
      if (picked) {
        const val = parseMoneyToken(picked[2]);
        if (val !== undefined && val > 0 && val <= 1_000_000) {
          const sign = picked[1];
          return {
            amount: val,
            direction: sign === '-' || sign === '−' ? 'expense' : 'income',
            merchant: labelText === '昨日盈亏' ? '昨日收益' : labelText,
          };
        }
      }
    }
  }

  // ③ 局部裁剪的理财产品卡片（如「活期 + 25,471.76 / 昨日 +2.74」），要求存在资产总览特征词且带显式正负号
  if (/总资产|累计收益|活期\s*\+|稳健理财|固收\s*\+|余额宝|零钱通|朝朝宝|理财通|余利宝|小金库/.test(text)) {
    const SHORT_YIELD_RE =
      /昨日\s*[:：]?\s*([+\-−])\s*[¥￥]?\s*(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d{1,6}(?:[.,]\d{1,2})?)(?!\s*[%万亿])/;
    for (const ln of lines) {
      const m = ln.match(SHORT_YIELD_RE);
      if (!m) continue;
      const val = parseMoneyToken(m[2]);
      if (val !== undefined && val > 0 && val <= 1_000_000) {
        return {
          amount: val,
          direction: m[1] === '-' || m[1] === '−' ? 'expense' : 'income',
          merchant: '昨日收益',
        };
      }
    }
  }

  return undefined;
}

export function parseSentence(
  input: string,
  categories: Category[],
  accounts: Account[],
  kind: CategoryKind = 'expense',
  now = Date.now(),
  parseRules: ParseRule[] = []
): ParseResult {
  const pre = applyPreParseRules((input ?? '').trim(), parseRules);
  let text = stripOcrNoise(pre.cleanedInput);
  let structuredTitle: string | undefined;
  let structuredAmount: number | undefined;
  let structuredDir: 'income' | 'expense' | undefined;
  {
    const strippedLines: string[] = [];
    for (const rawLine of text.split('\n')) {
      const trimmedLine = rawLine.trim();
      if (trimmedLine.startsWith('[主标题]')) {
        const val = trimmedLine
          .slice('[主标题]'.length)
          .replace(/[:：\s]*[♡♥❤🤍🩷○◯]?\s*(?:已?喜欢|已?关注|去逛逛)\s*[>＞›]*\s*$/, '')
          .trim();
        if (val) structuredTitle = val;
        continue;
      }
      if (trimmedLine.startsWith('[主金额]')) {
        const aRaw = trimmedLine.slice('[主金额]'.length).trim();
        const normAmt = aRaw
          .replace(/(\d)[·•](\d{2})0(?!\d)/g, '$1.$2')
          .replace(/(\d)[·•](\d{1,2})(?!\d)/g, '$1.$2')
          .replace(/[·•\s]/g, '')
          .replace(/(?<=[+\-¥￥])[Oo](?=[.,]?\d)/g, '0')
          .replace(/(?<=[+\-¥￥])[lI](?=[.,]?\d)/g, '1')
          .replace(/\bO\./g, '0.')
          .replace(/(?<=\d\.\d{2})[0OoQq@]+$/g, '')
          .replace(/＋/g, '+')
          .replace(/[－–—−]/g, '-')
          .trim();
        if (/^[+]|^[¥￥][+]/.test(normAmt)) structuredDir = 'income';
        else if (/^[-−]|^[¥￥][-−]/.test(normAmt)) structuredDir = 'expense';
        const numM = normAmt.match(/([1-9]\d{0,2}(?:,\d{3})+(?:\.\d{1,2})?|\d{1,7}(?:[.,]\d{1,2}0?)?)/);
        if (numM) {
          const v = parseMoneyToken(numM[1]);
          if (v !== undefined && v > 0 && v <= MAX_REASONABLE_AMOUNT) {
            structuredAmount = v;
          }
        }
        continue;
      }
      strippedLines.push(rawLine);
    }
    if (structuredTitle !== undefined || structuredAmount !== undefined) {
      text = strippedLines.join('\n').trim();
    }
  }
  const original = text;
  const trace: string[] = [];
  const result: ParseResult = { merchant: '', hits: [] };
  if (!text && !structuredTitle && structuredAmount === undefined) return result;

  if (pre.matchedIds.length > 0) {
    trace.push(`前置解析规则命中 ${pre.matchedIds.length} 条`);
  }
  if (pre.directionOverride) {
    result.direction = pre.directionOverride;
    trace.push(`前置方向规则锁定方向 → ${pre.directionOverride}`);
  }

  // ① 账单截图：走专用解析（商户名 → 金额 → 交易成功 的竖排结构）
  const receipt = parseReceipt(text);
  // ①-a 资产/理财总览页的「昨日收益 +X.XX」
  const dailyYield = !receipt ? extractDailyYieldSummary(original) : undefined;
  const nonEmptyLines = original.split('\n').map((l) => l.trim()).filter(Boolean);
  const isShortSentence = !receipt && !dailyYield && nonEmptyLines.length <= 2 && original.length <= 80;

  // 单行一句话里先识别口语时间（如「早上」「昨晚8点半」），屏蔽钟点数字以免被 extractAmount 抢走金额
  let spokenTime: SpokenDateTimeMatch | undefined;
  const exactBillDate = extractBillDate(original, now);
  if (!exactBillDate && isShortSentence) {
    spokenTime = parseSpokenDateTime(original, now);
  }

  // ①-b Apple Pay 钱包刷卡通知模板：「通过 Apple Pay 在 麦当劳 消费 ¥35.00」
  const applePayMatch = !receipt && !dailyYield
    ? original.match(
        /通过\s*Apple\s*Pay\s*在\s*([^\n¥￥]{1,28}?)\s*(?:消费|支付|付款)\s*[¥￥]?\s*(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{1,7}(?:[.,]\d{1,2})?)/i
      )
    : null;
  const applePayMerchant = applePayMatch?.[1]?.trim();
  const applePayAmount = applePayMatch ? parseMoneyToken(applePayMatch[2]) : undefined;

  let amountRange: [number, number] | undefined;
  let receiptMerchant: string | undefined;
  // 收据里真正能用来匹配分类/账户的，只有这几段
  let matchText = text;
  if (dailyYield) {
    result.amount = dailyYield.amount;
    if (!pre.directionOverride) result.direction = dailyYield.direction;
    receiptMerchant = dailyYield.merchant;
    matchText = `${dailyYield.merchant} ${original}`;
    trace.push(`理财总览收益识别: 「${dailyYield.merchant}」 金额 ${dailyYield.amount} 方向 ${result.direction ?? dailyYield.direction}`);
  } else if (structuredAmount !== undefined) {
    result.amount = structuredAmount;
    if (receipt) {
      receiptMerchant = receipt.merchant;
      matchText = [receipt.merchant, receipt.goods, receipt.payMethod]
        .filter(Boolean)
        .join(' ');
    } else if (!structuredDir && !pre.directionOverride) {
      const { range } = extractAmount(text);
      if (range) amountRange = range;
    }
    trace.push(`结构化主金额提取: ${structuredAmount}`);
  } else if (receipt) {
    result.amount = receipt.amount;
    if (!pre.directionOverride && receipt.direction) result.direction = receipt.direction;
    receiptMerchant = receipt.merchant;
    matchText = [receipt.merchant, receipt.goods, receipt.payMethod]
      .filter(Boolean)
      .join(' ');
    trace.push(
      `收据结构解析: 商户「${receipt.merchant || '空'}」 金额 ${receipt.amount ?? '空'} 方向 ${receipt.direction ?? '未定'}`
    );
  } else if (applePayAmount !== undefined && applePayMerchant) {
    result.amount = applePayAmount;
    if (!pre.directionOverride) result.direction = 'expense';
    receiptMerchant = applePayMerchant;
    matchText = applePayMerchant;
    trace.push(`Apple Pay 通知模板命中: 商户「${applePayMerchant}」 金额 ${applePayAmount}`);
  } else {
    const amountSource = spokenTime?.clockSpan
      ? text.slice(0, spokenTime.clockSpan[0]) +
        ' '.repeat(Math.max(0, spokenTime.clockSpan[1] - spokenTime.clockSpan[0])) +
        text.slice(spokenTime.clockSpan[1])
      : text;
    // 单行一句话优先识别千/万口语缩写（1.5k / 1k2 / 2.5w / 1万2），防 extractAmount 误截 1.5
    const scaleMoney = isShortSentence ? extractSpokenScaleMoney(amountSource) : undefined;
    if (scaleMoney) {
      result.amount = scaleMoney.amount;
      amountRange = scaleMoney.range;
      text = text.slice(0, scaleMoney.range[0]) + ' ' + text.slice(scaleMoney.range[1]);
      trace.push(`口语缩写金额提取: ${result.amount}`);
    } else {
      const { amount, range } = extractAmount(amountSource);
      if (amount !== undefined) {
        result.amount = amount;
        if (range) {
          amountRange = range;
          text = text.slice(0, range[0]) + ' ' + text.slice(range[1]);
        }
      } else if (isShortSentence) {
        // 单行一句话手打中文数字金额（如「五块 / 二十五块五 / 五毛 / 花了六十八」）
        const zhMoney = extractSpokenChineseMoney(amountSource);
        if (zhMoney) {
          result.amount = zhMoney.amount;
          amountRange = zhMoney.range;
          text = text.slice(0, zhMoney.range[0]) + ' ' + text.slice(zhMoney.range[1]);
        }
      }
      trace.push(`文本金额提取: ${result.amount ?? '未识别'}`);
    }
  }

  // 短信/账单里的「交易类型：支出」「交易类别：消费/入账」
  if (!result.direction) {
    const typeLine = original.match(/(?:交易类型|交易类别)\s*[:：]?\s*(支出|消费|收入|入账|转入|转出|存入|支取)/);
    if (typeLine) {
      result.direction =
        typeLine[1] === '支出' || typeLine[1] === '消费' || typeLine[1] === '转出' || typeLine[1] === '支取'
          ? 'expense'
          : 'income';
      trace.push(`方向: 匹配「交易类型/类别:${typeLine[1]}」 → ${result.direction}`);
    }
  }

  // 招商银行「转账给自己」与自有钱包提现到自己银行卡（如「京东余额提现 + 提现至 招商银行」）→ 账户互转
  // 注意：招行常把抖音极速版/快手极速版/任务赏金等平台收益提现误归类为「转账给自己」，这类实为收入；
  // 但「微信提现 / 支付宝提现 / 零钱提现 / 余额提现」属于自有钱包提现到本人银行卡，仍必须保持互转。
  const isOwnWalletWithdraw =
    /零钱提现|余额提现|微信提现|支付宝提现|京东余额提现|提现至|到账银行卡/.test(original);
  const isPlatformRewardWithdraw =
    !isOwnWalletWithdraw &&
    (/极速版提现|(?:抖音|快手|番茄|头条|今日头条|小红书|百度|拼多多|趣头条|红果)(?:极速版|小说|短剧|任务|活动|金币|红包|收益|创作|激励|众包|推广)?(?:提现|返现|赏金)|(?:支付宝|微信)(?:任务|活动|金币|红包|收益|赏金)(?:提现|返现|赏金)|(?:任务|收益|奖励|金币|佣金|返现|红包|签到|活动|赏金|零工|众包)提现/.test(
      original
    ) ||
      (/提现/.test(original) && /[\u4e00-\u9fa5][*＊]{2,}.*公[*＊]/.test(original)));
  if (
    !pre.directionOverride &&
    ((/转账给自己/.test(original) && !isPlatformRewardWithdraw) ||
      (/京东余额提现|零钱提现|余额提现/.test(original) && /提现至|到账银行卡|到账方式/.test(original)))
  ) {
    result.direction = 'transfer';
    trace.push('方向: 命中「转账给自己 / 自有钱包提现至银行卡」 → transfer');
  }

  // 基金申购 / 赎回、余额宝/零钱通转入转出这类银行/微信/支付宝账单，
  // 交易类型可能写「支出」或金额带「+」，但本质是账户间互转，不能当消费或收入。
  if (
    !pre.directionOverride &&
    /基金申购|基金赎回|基金转换|单次转入|单次转出|自动转入|自动转出|转入余额宝|转入零钱通|零钱通转出|余额宝转出|转出至|转出到/.test(
      original
    ) &&
    !/退款|退货|还款|商家转账|他人转入/.test(original)
  ) {
    result.direction = 'transfer';
    trace.push('方向: 命中全文强互转词（申购/转入零钱通/转入余额宝等） → transfer');
  }

  // 明确的信贷/月付主动还款（账单里指名了已存在的负债账户，如 美团月付 / 京东白条 / 花呗 / 放心借 / 抖音月付 / 借呗）→ 互转
  if (
    !pre.directionOverride &&
    result.direction !== 'transfer' &&
    /主动还款|白条主动还款|还款成功|还款到\s*[:：]?\s*(?:放心借|花呗|借呗|美团月付|京东白条|抖音月付|微粒贷)|消费场景\s*[:：]?\s*还款/.test(
      original
    ) &&
    !/计入\d{4}年\d{1,2}月账单[，,]?\s*还款日/.test(original)
  ) {
    const REPAY_LIABILITY_NAMES = ['美团月付', '京东白条', '抖音月付', '快手月付', '放心借', '花呗', '借呗', '微粒贷', '美团借钱', '京东金条', '网商贷'];
    const hasNamedLiability = REPAY_LIABILITY_NAMES.some(
      (n) =>
        (original.includes(n) || (n === '京东白条' && original.includes('白条'))) &&
        accounts.some((a) => a.name === n || a.name.includes(n))
    );
    if (hasNamedLiability) {
      result.direction = 'transfer';
      trace.push('方向: 命中指名信贷/月付主动还款 → transfer');
    }
  }

  // 信用卡主动/自动还款（含「信用卡还款 / 本次已还 / 已还金额 + 还款成功」）→ 互转
  if (
    !pre.directionOverride &&
    result.direction !== 'transfer' &&
    /信用卡/.test(original) &&
    /信用卡还款|还信用卡|还款成功|本次已还|已还金额|自动还款/.test(original) &&
    !/计入\d{4}年\d{1,2}月账单[，,]?\s*还款日/.test(original) &&
    !/消费|买|购物/.test(original.split('\n')[0] ?? '')
  ) {
    result.direction = 'transfer';
    trace.push('方向: 命中信用卡还款通知/回单 → transfer');
  }

  // 数字人民币充钱包 / 存银行 / 兑出兑回 → 互转
  if (
    !pre.directionOverride &&
    result.direction !== 'transfer' &&
    /数字人民币|数币/.test(original) &&
    /充钱包|存银行|兑出|兑回/.test(original)
  ) {
    result.direction = 'transfer';
    trace.push('方向: 命中数字人民币充钱包/存银行 → transfer');
  }

  // 单行一句话口语互转（「从招行转余额宝 500」「招行还了花呗 800」「零钱提现到招行 300」），
  // 严格要求左右两侧本身就是完整自有账户名（整词锚定），绝不误伤「转给张三 200」或「用微信买回转寿司支付宝 50」
  let spokenTransferPair: { fromText: string; toText: string } | undefined;
  if (isShortSentence && !pre.directionOverride && !result.direction) {
    const SELF_ACC_EXACT_RE =
      /^(?:余额宝|零钱通|微信零钱|微信钱包|微信|支付宝余额|支付宝|零钱|花呗|借呗|白条|京东白条|京东钱包|美团月付|美团钱包|抖音月付|抖音钱包|快手月付|放心借|微粒贷|数字人民币|数币|云闪付|活期\+|朝朝宝|(?:中国)?(?:招商|招行|建设|建行|工商|工行|农业|农行|中国|中行|交通|交行|微众|邮储|邮政|浦发|中信|兴业|广发|平安|光大|民生|华夏|北京|上海|江苏|宁波|南京|杭州|成都|大连)(?:银行)?(?:储蓄卡|信用卡|借记卡|银行卡|一卡通)?|信用卡|储蓄卡|借记卡)$/;
    const LIABILITY_EXACT_RE =
      /^(?:花呗|借呗|白条|京东白条|美团月付|抖音月付|快手月付|放心借|微粒贷|美团借钱|京东金条|网商贷|(?:中国)?(?:招商|招行|建设|建行|工商|工行|农业|农行|中国|中行|交通|交行|微众|邮储|邮政|浦发|中信|兴业|广发|平安|光大|民生|华夏)?(?:银行)?信用卡|信用卡)$/;
    const matchesKnownOrUserAcc = (s: string) => {
      const t = s.trim();
      if (t.length < 2 || t.length > 16) return false;
      return SELF_ACC_EXACT_RE.test(t) || accounts.some((a) => a.name === t);
    };
    const matchesLiabilityAcc = (s: string) => {
      const t = s.trim();
      if (t.length < 2 || t.length > 16) return false;
      return (
        LIABILITY_EXACT_RE.test(t) ||
        accounts.some((a) => (a.kind === 'liability' || a.cardType === 'credit') && a.name === t)
      );
    };
    const cleanSide = (s: string) =>
      s
        .replace(/^(?:从|用|把|将)\s*/, '')
        .replace(/\s*[-−+]?\s*[¥￥]?\s*\d[\d,]*(?:\.\d{1,2})?\s*[kKwW万千百元块钱]*\s*$/, '')
        .trim();
    const firstLine = original.trim();
    const mSpokenTr =
      firstLine.match(
        /^(?:从|把|用)?\s*([^\s\d,，。]{2,14}?)\s*(?:转入|转到|转至|转账到|转账至|提现到|提现至|转)\s*([^\s\d,，。]{2,14})/
      ) ??
      firstLine.match(
        /^(?:用|从)?\s*([^\s\d,，。]{2,14}?)\s*(?:还了?|还款到|还款至)\s*([^\s\d,，。]{2,14})/
      );
    if (mSpokenTr) {
      const isRepayVerb = /还/.test(mSpokenTr[0]);
      const fromCand = cleanSide(mSpokenTr[1]);
      const toCand = cleanSide(mSpokenTr[2]);
      const valid = isRepayVerb
        ? matchesKnownOrUserAcc(fromCand) && matchesLiabilityAcc(toCand)
        : matchesKnownOrUserAcc(fromCand) && matchesKnownOrUserAcc(toCand);
      if (valid && fromCand !== toCand) {
        spokenTransferPair = { fromText: fromCand, toText: toCand };
        result.direction = 'transfer';
        trace.push(`方向: 单行口语互转「${fromCand} → ${toCand}」 → transfer`);
      }
    }
  }

  // 全文强线索：先用后付 / 免密扣款 → 支出
  if (!result.direction && /先用后付|自动扣款|免密扣款|自动扣费/.test(original)) {
    result.direction = 'expense';
    trace.push('方向: 命中免密/先用后付 → expense');
  }

  // 商家转账（如 拼多多商家转账 +1.34）、外部代付 / 代发工资 / 活动音符提现 → 收入（优先于宽泛「转入/转账」误判）
  if (
    !result.direction &&
    !pre.directionOverride &&
    (/银联代付|跨行代付|代发工资|薪资代发|提现到账|快捷代付|音符提现|极速版提现|商家转账/.test(original) ||
      (/提现成功/.test(original) && !/京东余额提现|零钱提现|余额提现/.test(original))) &&
    !/基金申购|基金赎回|单次转入|自动转入|转账给自己/.test(original)
  ) {
    result.direction = 'income';
    trace.push('方向: 命中商家转账/银行代付/提现收入 → income');
  }

  if (!result.direction && structuredDir) {
    result.direction = structuredDir;
    trace.push(`方向: 结构化主金额符号 → ${structuredDir}`);
  }

  // 账户间互转：余额宝自动转入 / 基金申购、赎回 都不是收支（过滤「他人转入」类收支分类标签）
  if (!result.direction && !pre.directionOverride) {
    const head = original.slice(0, 500).replace(/他人转入/g, '');
    const hasMerchantField = /商户名称/.test(head);
    const transferHeadMatch = head.match(/转入|转出|自动转|单次转入|申购|赎回|基金转换|转存/);
    if (!hasMerchantField && transferHeadMatch) {
      const hitLine =
        head
          .split('\n')
          .map((l) => l.trim())
          .find((l) => l.includes(transferHeadMatch[0])) ?? transferHeadMatch[0];
      result.direction = 'transfer';
      trace.push(
        `方向: 前500字未见「商户名称」且含「${transferHeadMatch[0]}」(行: ${hitLine.slice(0, 24)}) → transfer`
      );
    }
  }

  // 账户互转 / 转账：整篇找强线索，不能只看手机屏幕前 500 字
  if (!result.direction && !pre.directionOverride) {
    const transferStrong =
      /单次转入|单次转出|自动转入|自动转出|转入余额宝|转入零钱通|转出至|转出到|转账成功/.test(original) ||
      (/转账金额/.test(original) && /收款账户|收款人/.test(original));
    if (transferStrong) {
      result.direction = 'transfer';
      trace.push('方向: 命中全文转账强线索 → transfer');
    }
  }

  // 没有账单结构时，单行一句话优先用自然语言动词识别（支持 卖出/卖 ↔ 买入/买 双向互通，未输金额也能即时切换）
  if (!result.direction && isShortSentence) {
    const signMatch = original.trim().match(/^([+\-−])\s*[¥￥]?\s*\d/);
    if (signMatch) {
      result.direction = signMatch[1] === '+' ? 'income' : 'expense';
    } else {
      const spokenDir = detectSentenceDirection(original);
      if (spokenDir) {
        result.direction = spokenDir;
        trace.push(`方向: 一句话动词识别 → ${spokenDir}`);
      }
    }
  }

  // 多行非收据文本，只在「金额所在的那一行」找收支线索。
  // 不能再扫全篇：页面底部的「AA收款」按钮会把支出误判成收入
  if (!result.direction && amountRange) {
    const [a0] = amountRange;
    const lineStart = original.lastIndexOf('\n', a0) + 1;
    const nl = original.indexOf('\n', a0);
    const thisLine = original.slice(lineStart, nl < 0 ? undefined : nl);
    // 金额上一行常见「收益 / 到账 / 收款」这类说明
    const prevNl = original.lastIndexOf('\n', lineStart - 2);
    const prevLine = original.slice(prevNl + 1, lineStart).trim();
    const line = `${prevLine} ${thisLine}`;
    // 金额行前面的 +/- 最直接（兼容 "+ 1.00" 与 "+¥1.00"）
    const signMatch = thisLine.trim().match(/^([+\-−])\s*[¥￥]?\s*\d/);
    if (signMatch) {
      result.direction = signMatch[1] === '+' ? 'income' : 'expense';
    } else {
      const lineDir = detectSentenceDirection(line);
      if (lineDir) result.direction = lineDir;
    }
  }

  // 卡号后四位：付款方式里的「(8842)」或「尾号 8842」
  // 卡号后四位只在「付款方式 / 银行卡」语境里取，
  // 否则「川蜀百味小吃店（6613）」的门店号会被当成卡号
  {
    const tail = extractBillCardTail(original);
    if (tail) result.cardTail = tail;
  }

  // 付款字段的值（活期+ / 零钱通 / 招商银行储蓄卡(8842)…）
  const payValues = (() => {
    const ls = original.split('\n').map((l) => l.trim());

    // ① 锚点法：找到「付款方式 / 支付方式 / 交易卡号 / 卡号 / 收款方式 / 到账方式 / 原路退回至」那一行，往后找第一个「像支付方式」的值
    const PAY_LABEL =
      /^(付款方式|支付方式|付款账户|支付账户|付款卡|付款银行卡|交易卡号|交易账户|收款方式|到账方式|原路退回至|退回账户|卡号|银行卡|扣款账户|扣款卡|支付卡|出账账户)\s*[:：]?/;
    // 强特征：一看就是账户/卡
    const PAY_STRONG =
      /余额|零钱|一卡通|卡|银行|宝|活期|花呗|借呗|白条|信用购|金条|分付|微粒贷|月付|放心借|借钱|小金库|小金罐|零花钱|Q币|q币|闪付|云闪付|数币|数字人民币|钱包|储蓄|信用|借记|亲属卡|亲情卡|亲密卡|Apple Pay|apple pay|applepay|医保|朝朝宝/;
    // 弱特征：只有「支付/微信」这类词，要求短、且不是商户名
    const PAY_WEAK = /支付|微信|支付宝|pay|Pay/;
    const out: string[] = [];

    for (let i = 0; i < ls.length; i++) {
      if (!PAY_LABEL.test(ls[i])) continue;
      const same = ls[i].replace(PAY_LABEL, '').replace(/^[:：\s]+/, '').trim();
      if (same && !isLabelLine(same)) {
        out.push(same);
        continue;
      }

      let weak: string | undefined;
      for (let j = i + 1; j < Math.min(ls.length, i + 20); j++) {
        const v = ls[j];
        if (!v || isLabelLine(v) || isJunkValue(v)) continue;
        // 支付机构（财付通/银联/XX支付科技）不是付款方式
        if (/有限公司|支付机构|股份有限公司|科技有限/.test(v)) continue;

        if (PAY_STRONG.test(v)) {
          out.push(v);
          break;
        }
        // 弱特征要短、且不像商户名：「星河理工大学（无感支付）」不能算
        if (
          !weak &&
          PAY_WEAK.test(v) &&
          v.length <= 8 &&
          !/大学|学院|公司|店|商户|无感/.test(v)
        ) {
          weak = v;
        }
      }
      if (weak && !out.includes(weak)) out.push(weak);
    }
    if (out.length > 0) return out;

    // ② 兜底：标签块对齐
    const paired = pairLabelValues(ls);
    const fromPair = PAY_FIELDS.map((f) => paired[f]).filter(Boolean) as string[];
    return fromPair.length > 0 ? fromPair : fieldValues(ls, PAY_FIELDS);
  })();

  // 组合支付（如「微信零钱(12.40)+招商银行储蓄卡(8842)(74.00)」）自动挑出主扣款通道（排除 活期+/活钱+）
  const primaryPayValues = payValues.map((pv) => {
    const subAmtMatches = pv.match(/[（(]\s*\d+\.\d{1,2}\s*元?\s*[)）]/g);
    if (!subAmtMatches || subAmtMatches.length < 2) return pv;
    const parts = pv
      .split(/(?<!活期|活钱)\s*\+\s*/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length < 2) return pv;
    let bestPart = pv;
    let bestAmt = -1;
    for (const part of parts) {
      if (/^(?:红包|优惠券|立减金|积分|淘金币|集分宝)/.test(part)) continue;
      const amtM = part.match(/[（(]\s*(\d+\.\d{1,2})\s*元?\s*[)）]/);
      const amt = amtM ? Number(amtM[1]) : 0;
      if (amt > bestAmt) {
        bestAmt = amt;
        bestPart = part.replace(/[（(]\s*\d+\.\d{1,2}\s*元?\s*[)）]\s*$/, '').trim();
      }
    }
    if (bestPart !== pv) {
      trace.push(`组合支付锁定主扣款通道: 「${bestPart}」(¥${bestAmt.toFixed(2)})`);
    }
    return bestPart;
  });

  // 若组合支付选出了带独立尾号的主通道，用主通道尾号覆盖
  if (primaryPayValues.length > 0 && primaryPayValues[0] !== payValues[0]) {
    const primaryTail = extractBillCardTail(`付款方式 ${primaryPayValues[0]}`);
    if (primaryTail) result.cardTail = primaryTail;
  }

  // 付款语境的文字：账户规则只在这段里匹配，避免「收单机构 招商银行」误命中
  result.payText = primaryPayValues.join(' ');

  // ② 账户 —— 必须取最长匹配，"微信零钱通"里也含"微信零钱"
  const accSource = `${text} ${primaryPayValues.join(' ')}`;
  const byTail =
    result.cardTail && accounts.find((a) => a.cardTail === result.cardTail);

  // 先在「付款方式」里找账户，找不到再看全文
  // （否则「收单机构 招商银行股份有限公司」会抢走 余额宝）
  const paySource = primaryPayValues.join(' ');
  const isCreditAcc = (a: Account) =>
    a.cardType === 'credit' || a.kind === 'liability' || /信用卡/.test(a.name);
  const rankAccounts = (list: Account[], sourceText: string) => {
    const wantCredit = /信用卡/.test(sourceText);
    const wantDebit = /储蓄卡|借记卡/.test(sourceText);
    return [...list].sort((a, b) => {
      const lenDiff = b.name.length - a.name.length;
      if (lenDiff !== 0) return lenDiff;
      if (wantCredit) return Number(isCreditAcc(b)) - Number(isCreditAcc(a));
      if (wantDebit) return Number(!isCreditAcc(b)) - Number(!isCreditAcc(a));
      return 0;
    });
  };
  const inPay = rankAccounts(
    accounts.filter((a) => paySource.includes(a.name)),
    paySource
  );
  const inAll = rankAccounts(
    accounts.filter((a) => accSource.includes(a.name)),
    accSource
  );

  // 付款方式里没找到账户时，不要退回全文匹配
  // （否则「收单机构 招商银行股份有限公司」会把账户抢走）
  const matched = byTail
    ? [byTail]
    : inPay.length > 0
      ? inPay
      : payValues.length > 0
        ? []
        : inAll;
  const matchedAccountTokens: string[] = [];
  if (matched.length > 0) {
    result.account = matched[0];
    result.hits.push(matched[0].name);
    matchedAccountTokens.push(matched[0].name);
    text = dropPhrase(text, matched[0].name);
  } else {
    // 付款字段里出现银行名（微众/招商/工商…），按银行找账户；
    // 单行一句话中也支持无歧义银行简称（招行/建行/工行/农行/中行/交行/微众/浦发/广发/兴业/邮储/中信/XX银行）
    const BANK_WORDS = [
      '中国邮政储蓄银行', '邮政储蓄银行', '微众银行', '网商银行',
      '招商银行', '工商银行', '建设银行', '农业银行', '中国银行',
      '交通银行', '邮储银行', '浦发银行', '中信银行', '民生银行', '兴业银行',
      '光大银行', '平安银行', '华夏银行', '广发银行', '北京银行', '上海银行',
      '江苏银行', '宁波银行', '南京银行', '杭州银行', '成都银行', '长沙银行',
      '郑州银行', '西安银行', '青岛银行', '大连银行', '盛京银行', '哈尔滨银行',
      '天津银行', '齐鲁银行', '中原银行', '湖北银行', '广州银行', '九江银行',
      '桂林银行', '北部湾银行', '重庆银行', '徽商银行', '浙商银行', '渤海银行',
      '恒丰银行', '新网银行', '百信银行', '众邦银行', '苏宁银行',
      '农商银行', '农村信用社', '邮政储蓄',
      '微众', '网商', '招商', '招行', '工商', '工行', '建设', '建行',
      '农业', '农行', '中行', '交通', '交行', '邮储', '浦发', '中信',
      '民生', '兴业', '光大', '平安', '华夏', '广发',
    ];
    const SHORT_SENTENCE_SAFE_BANKS = BANK_WORDS.filter(
      (w) =>
        w.endsWith('银行') ||
        w === '农村信用社' ||
        w === '邮政储蓄' ||
        ['微众', '网商', '招行', '工行', '建行', '农行', '中行', '交行', '邮储', '浦发', '中信', '兴业', '广发'].includes(w)
    );
    const bankSearchText = payValues.length > 0 ? payValues.join(' ') : isShortSentence ? text : '';
    const bankDict = payValues.length > 0 ? BANK_WORDS : SHORT_SENTENCE_SAFE_BANKS;
    const wantCredit = /信用卡/.test(bankSearchText);
    const wantDebit = /储蓄卡|借记卡/.test(bankSearchText);
    const bankHit = bankSearchText ? bankDict.find((w) => bankSearchText.includes(w)) : undefined;
    if (bankHit) {
      const bankHitKey = normalizeBankKey(bankHit);
      const matchesBank = (a: Account) =>
        a.name.includes(bankHit) ||
        (!!bankHitKey &&
          (a.group === 'bank' || !!a.bankId || /银行|储蓄卡|借记卡|信用卡/.test(a.name)) &&
          normalizeBankKey(a.name) === bankHitKey);
      const acc =
        accounts.find(
          (a) =>
            matchesBank(a) &&
            (!wantCredit || isCreditAcc(a)) &&
            (!wantDebit || !isCreditAcc(a))
        ) ?? accounts.find(matchesBank);
      if (acc) {
        result.account = acc;
        result.hits.push(bankHit);
        matchedAccountTokens.push(bankHit);
        for (const suf of ['信用卡', '储蓄卡', '借记卡', '银行卡']) {
          if (bankSearchText.includes(bankHit + suf)) {
            matchedAccountTokens.push(bankHit + suf);
          }
        }
      }
    }
  }

  if (!result.account) {
    // 账户名可能是「微众银行」而不是「微众银行储蓄卡」，按去后缀再找一次；朝朝宝无独立账户时回落招行储蓄卡
    const findAccount = (name: string): Account | undefined =>
      accounts.find((a) => a.name === name) ??
      accounts.find((a) => a.name === name.replace(/储蓄卡$|信用卡$/, '')) ??
      accounts.find((a) => name.startsWith(a.name) && a.name.length >= 2) ??
      (name === '朝朝宝' ? findAccount('招商银行储蓄卡') : undefined);

    const aliasSource = (payValues.length > 0 ? paySource : accSource).replace(/零钱理财|找零钱/g, '');
    for (const [alias, realName] of ACCOUNT_ALIASES) {
      if (aliasSource.includes(alias)) {
        const acc = findAccount(realName);
        if (acc) {
          result.account = acc;
          result.hits.push(alias);
          matchedAccountTokens.push(alias);
          text = dropPhrase(text, alias);
          break;
        }
      }
    }
  }

  // 账单时间：支付时间优先，其次口语相对时间（早上/昨晚/昨天下午3点等），没有就用记账那一刻
  const billDate = exactBillDate ?? spokenTime?.date;
  if (billDate) {
    result.date = billDate;
    trace.push(
      exactBillDate
        ? '时间: 已提取账单时间戳'
        : `时间: 口语时间「${spokenTime?.matched}」→ ${spokenTime?.label}`
    );
  } else {
    trace.push('时间: 未匹配到时间行，回退当前时间');
  }
  if (spokenTime?.stripSpan) {
    const phrase = original.slice(spokenTime.stripSpan[0], spokenTime.stripSpan[1]).trim();
    if (phrase) {
      // 中文一句话里时间词常与后续动词紧贴（如「下午一点半买奶茶」），直接整段剥离以免残留「一点半」
      text = isShortSentence ? text.split(phrase).join(' ') : dropPhrase(text, phrase);
    }
  }

  // 商品标题：分类的关键线索（「国考真题套卷」→ 书籍）
  const goodsLine = receipt?.goods ?? pickGoodsLine(original);
  if (goodsLine) result.goods = goodsLine;

  // 记下「去掉金额/账户之后的文字」，供商户名兜底用
  const merchantFallback = text;

  // 互转：转出 = 付款方式/描述/交易卡号里的账户；转入 = 余额宝/零钱通/收款银行/还款目标/提现目标账户
  if (result.direction === 'transfer') {
    const lines = original.split('\n').map((l) => l.trim());
    const findLabeledText = (re: RegExp) => {
      const idx = lines.findIndex((l) => re.test(l));
      if (idx < 0) return '';
      const same = lines[idx].replace(re, '').trim();
      if (same) return same;
      return (lines[idx + 1] ?? '').trim();
    };
    const matchAccountInText = (src: string, excludeId?: string): Account | undefined => {
      if (!src) return undefined;
      const tailM =
        src.match(/\*{2,}\s*(\d{4})\b/) ??
        src.match(/[（(\[]\s*(?:[\u4e00-\u9fa5A-Za-z]{0,12})?(\d{4})\s*[)）\]]/);
      if (tailM) {
        const byT = accounts.find((a) => a.id !== excludeId && a.cardTail === tailM[1]);
        if (byT) return byT;
      }
      const wantCredit = /信用卡/.test(src);
      const wantDebit = /储蓄卡|借记卡/.test(src);
      const direct = accounts
        .filter((a) => a.id !== excludeId && src.includes(a.name))
        .sort((a, b) => {
          const aMatch = (wantCredit && isCreditAcc(a)) || (wantDebit && !isCreditAcc(a)) ? 1 : 0;
          const bMatch = (wantCredit && isCreditAcc(b)) || (wantDebit && !isCreditAcc(b)) ? 1 : 0;
          return bMatch - aMatch || b.name.length - a.name.length;
        })[0];
      if (direct) return direct;
      for (const [alias, realName] of ACCOUNT_ALIASES) {
        if (src.includes(alias)) {
          const acc =
            accounts.find((a) => a.id !== excludeId && a.name === realName) ??
            accounts.find(
              (a) => a.id !== excludeId && a.name === realName.replace(/储蓄卡$|信用卡$/, '')
            );
          if (acc) return acc;
        }
      }
      // 微信/支付宝互转里常见简称「零钱」「余额」（需先剔除「零钱通 / 零钱通余额 / 余额宝 / 可用余额」防止误伤）
      const strippedZero = src.replace(/零钱通余额|零钱通/g, '');
      if (/零钱/.test(strippedZero)) {
        const wxCash = accounts.find((a) => a.id !== excludeId && a.name === '微信零钱');
        if (wxCash) return wxCash;
      }
      const strippedBal = src.replace(/零钱通余额|余额宝|可用余额|账户余额|当前余额|卡内余额|活期余额/g, '');
      if (/(?:^|[^\u4e00-\u9fa5])余额(?:[^\u4e00-\u9fa5]|$)/.test(strippedBal)) {
        const aliBal = accounts.find((a) => a.id !== excludeId && a.name === '支付宝余额');
        if (aliBal) return aliBal;
      }
      const key = normalizeBankKey(src);
      if (key) {
        const byBank = accounts.find(
          (a) =>
            a.id !== excludeId &&
            (a.group === 'bank' || !!a.bankId || /银行|储蓄卡|借记卡|信用卡/.test(a.name)) &&
            normalizeBankKey(a.name) === key
        );
        if (byBank) return byBank;
      }
      return undefined;
    };

    const payText = findLabeledText(
      /^(?:付款方式|支付方式|转入方式|转出账户|转出方式|资金来源|扣款方式|扣款账户)\s*[:：]?/
    );
    const cardText = findLabeledText(/^交易卡号\s*[:：]?/);
    const recvBankText = `${findLabeledText(/^收款银行\s*[:：]?/)} ${findLabeledText(/^收款账号\s*[:：]?/)}`.trim();
    const payBankText = `${findLabeledText(/^付款银行\s*[:：]?/)} ${findLabeledText(/^付款账号\s*[:：]?/)}`.trim();
    const withdrawToText = findLabeledText(
      /^(?:提现至|到账方式|到账银行卡|转出至|转出到|转入账户|转入至|存入至)\s*[:：]?/
    );
    const repayToText = findLabeledText(/^还款到\s*[:：]?/);
    const descLine =
      lines.find(
        (l) =>
          /单次转入|单次转出|自动转入|自动转出|转入|转出/.test(l) &&
          !/付款方式|支付方式|转入方式|转账金额|转账成功|商品说明|收款账户/.test(l)
      ) ?? '';

    // 显式双向标题句式：
    // 1) 「转入零钱通-来自零钱」「转入余额宝—来自招商银行(8842)」
    // 2) 「从零钱转入零钱通」「招商银行转入余额宝」
    // 3) 「零钱通转出到零钱」「零钱通转出-至招商银行」「余额宝转出至支付宝余额」
    let titleFromText = spokenTransferPair?.fromText ?? '';
    let titleToText = spokenTransferPair?.toText ?? '';
    if (!titleFromText && !titleToText) {
      for (const line of lines) {
        const mInFrom = line.match(/转入\s*([^\s\-—–－:：]{2,18})\s*[-—–－:：]?\s*来自\s*(.{1,28})$/);
        if (mInFrom) {
          titleToText = mInFrom[1].trim();
          titleFromText = mInFrom[2].trim();
          break;
        }
        const mFromTo = line.match(/^从?\s*([^\s\-—–－]{2,20})\s*转入\s*([^\s\-—–－]{2,20})$/);
        if (mFromTo && !/单次|自动|他人/.test(mFromTo[1])) {
          titleFromText = mFromTo[1].trim();
          titleToText = mFromTo[2].trim();
          break;
        }
        const mOutTo = line.match(/^从?\s*([^\s\-—–－]{2,20})\s*转出\s*[-—–－]?\s*[到至]\s*(.{1,28})$/);
        if (mOutTo && !/单次|自动/.test(mOutTo[1])) {
          titleFromText = mOutTo[1].trim();
          titleToText = mOutTo[2].trim();
          break;
        }
        const mFromOnly = line.match(/^从\s*([^\s\-—–－]{2,20})\s*转出$/);
        if (mFromOnly && !titleFromText) {
          titleFromText = mFromOnly[1].trim();
        }
      }
    }

    // 信用卡还款单自动补齐目标信用卡行（如「招商银行信用卡(4417)」）
    const creditCardLine =
      /信用卡/.test(original) && /还款/.test(original)
        ? lines.find(
            (l) =>
              /信用卡/.test(l) &&
              !/信用卡还款通知|扣款账户|付款方式|支付方式|付款账户/.test(l)
          ) ?? ''
        : '';
    // 数字人民币充钱包 / 存银行自动补齐方向
    const isEcnyTopUp = /数字人民币|数币/.test(original) && /充钱包|兑出/.test(original);
    const isEcnyWithdraw = /数字人民币|数币/.test(original) && /存银行|兑回/.test(original);

    const isPositiveSelfTransfer =
      /转账给自己/.test(original) &&
      (structuredDir === 'income' || /(?:^|\n)\s*\+\s*[¥￥]?\s*\d/.test(original));
    const isNegativeSelfTransfer = /转账给自己/.test(original) && !isPositiveSelfTransfer;

    if (isPositiveSelfTransfer) {
      // 招行「转账给自己 +¥330」：付款银行(微众2048) → 交易卡号(招行8842)
      result.transferFrom = matchAccountInText(payBankText);
      result.transferTo = matchAccountInText(cardText, result.transferFrom?.id) ?? result.account;
    } else if (isNegativeSelfTransfer) {
      // 招行「转账给自己 -¥520」：交易卡号(招行8842) → 收款银行(微众2048)
      result.transferFrom = matchAccountInText(cardText) ?? result.account;
      result.transferTo = matchAccountInText(recvBankText, result.transferFrom?.id);
    } else if (/京东余额提现/.test(original) && withdrawToText) {
      result.transferFrom = matchAccountInText('京东钱包');
      result.transferTo = matchAccountInText(withdrawToText, result.transferFrom?.id);
    } else if (isEcnyTopUp) {
      result.transferFrom = matchAccountInText(payText) ?? result.account;
      result.transferTo = matchAccountInText('数字人民币', result.transferFrom?.id);
    } else if (isEcnyWithdraw) {
      result.transferFrom = matchAccountInText('数字人民币');
      result.transferTo =
        matchAccountInText(withdrawToText, result.transferFrom?.id) ??
        matchAccountInText(payText, result.transferFrom?.id) ??
        result.account;
    } else {
      // 先解析显式目标（如「转入零钱通-来自零钱」里的 零钱通、信用卡还款里的 招商银行信用卡(4417)），防止被兜底误填进 transferFrom
      const explicitTo =
        matchAccountInText(titleToText) ??
        matchAccountInText(repayToText) ??
        matchAccountInText(withdrawToText) ??
        matchAccountInText(creditCardLine);

      // 转出：优先显式「来自/转入方式/付款方式/卡号后四位」，切勿把显式目标账户回填为转出方
      result.transferFrom =
        matchAccountInText(titleFromText, explicitTo?.id) ??
        matchAccountInText(payText, explicitTo?.id);

      if (!result.transferFrom && result.cardTail) {
        const byTail = accounts.find((a) => a.cardTail === result.cardTail && a.id !== explicitTo?.id);
        if (byTail) result.transferFrom = byTail;
      }
      if (!result.transferFrom && result.account && result.account.id !== explicitTo?.id) {
        result.transferFrom = result.account;
      }
      if (!result.transferFrom && descLine) {
        result.transferFrom = accounts
          .filter(
            (a) =>
              a.id !== explicitTo?.id &&
              /银行|储蓄卡|信用卡/.test(a.name) &&
              descLine.includes(a.name.replace(/储蓄卡|信用卡|借记卡$/, ''))
          )
          .sort((a, b) => b.name.length - a.name.length)[0];
      }

      // 转入：优先显式标题目标 /「还款到 / 提现至 / 转出至」，再看商品说明/整段文字里的自己账户
      const destText = `${titleToText} ${repayToText} ${withdrawToText} ${result.goods ?? ''} ${descLine} ${original}`;
      const isCardRepay = /还信用卡|信用卡还款/.test(original);
      result.transferTo =
        (explicitTo && explicitTo.id !== result.transferFrom?.id ? explicitTo : undefined) ??
        matchAccountInText(titleToText, result.transferFrom?.id) ??
        matchAccountInText(repayToText, result.transferFrom?.id) ??
        matchAccountInText(withdrawToText, result.transferFrom?.id) ??
        accounts
          .filter((a) => {
            if (a.id === result.transferFrom?.id) return false;
            if (result.transferFrom && a.name === result.transferFrom.name) {
              const hasDistinctTail =
                !!a.cardTail &&
                a.cardTail !== result.transferFrom.cardTail &&
                original.includes(a.cardTail);
              const isRepayPair = isCardRepay && isCreditAcc(a) !== isCreditAcc(result.transferFrom);
              if (!hasDistinctTail && !isRepayPair) return false;
            }
            return (
              destText.includes(a.name) ||
              (a.name === '京东白条' && /白条主动还款/.test(destText)) ||
              (a.name === '微信零钱' && /零钱/.test(destText.replace(/零钱通余额|零钱通/g, '')))
            );
          })
          .sort((a, b) => b.name.length - a.name.length)[0];
    }
  }

  // ③ 分类（只认叶子分类的关键词，取最长命中）
  //    互转不参与分类匹配，否则「转入 / 申购」这类词会误命中普通分类。
  if (result.direction !== 'transfer') {
    const targetKind: CategoryKind =
      result.direction === 'income'
        ? 'income'
        : result.direction === 'expense'
          ? 'expense'
          : kind;
    let best: { category: Category; keyword: string } | undefined;
    const catSource = dailyYield
      ? dailyYield.merchant
      : receipt
        ? (matchText || stripLabelLines(text))
        : isShortSentence
          ? text
          : text
              .split('\n')
              .map((l) => l.trim())
              .filter(
                (l) =>
                  l &&
                  !isNoiseLine(l) &&
                  !/理财非存款|活钱管理|赚到钱|稳健投资|账户查询|明细查询|信用卡申请|达标领|现金红包|已解锁.*贴纸|去兑换好礼/.test(
                    l
                  )
              )
              .join('\n') || text;
    const catSourceLower = catSource.toLowerCase();
    for (const category of leafCategories(categories)) {
      if (!category.enabled || category.kind !== targetKind) continue;
      for (const keyword of category.keywords) {
        if (!keyword) continue;
        if (!matchesCategoryKeyword(catSourceLower, keyword.toLowerCase())) continue;
        if (!best || keyword.length > best.keyword.length) {
          best = { category, keyword };
        }
      }
    }
    if (best) {
      result.category = best.category;
      result.hits.push(best.keyword);
      text = dropPhrase(text, best.keyword);
    } else if (dailyYield && targetKind === 'income') {
      const enabledIncome = leafCategories(categories).filter(
        (c) => c.enabled && c.kind === 'income'
      );
      const investCat =
        enabledIncome.find((c) => c.name === '投资收入') ??
        enabledIncome.find((c) => /投资|理财|利息/.test(c.name));
      if (investCat) {
        result.category = investCat;
        result.hits.push(dailyYield.merchant);
      }
    }
  }

  // ④ 商户名
  //    账单截图 → 用「金额上面那一行」
  //    其它多行 → 挑最像商户名的一行
  //    单行 → 剩下什么就是什么
  const validStructuredTitle =
    !dailyYield &&
    structuredTitle &&
    !OPERATION_WORDS.includes(structuredTitle.trim()) &&
    !isMaskedPersonName(structuredTitle) &&
    !isNoiseLine(structuredTitle)
      ? structuredTitle
      : undefined;
  let picked = dailyYield?.merchant ?? validStructuredTitle ?? receiptMerchant ?? pickMerchantLine(original);
  if (validStructuredTitle) {
    trace.push(`结构化主标题提取: 「${validStructuredTitle}」`);
  }

  // 银行/微信/支付宝流水里的「商户名称 / 收款方」最准，优先用
  if (!dailyYield) {
    const ls = original.split('\n').map((l) => l.trim());
    const paired = pairLabelValues(ls);

    // 只有真的出现「商户名称 / 收款方」这类字段时，才用它覆盖
    const hasMerchantField = MERCHANT_FIELDS.some((f) =>
      ls.some((l) => {
        const t = l.trim();
        if (t === f) return true;
        if (!t.startsWith(f)) return false;
        return /^[\s:：]+/.test(t.slice(f.length));
      })
    );
    // 付款/账户号码/支付清算机构这类行不是商户名（保留真实公司商户）
    const PAYMENT_INSTITUTION_RE =
      /财付通|网联清算|中国银联|银联成员机构|支付宝\(中国\)|支付科技|清算有限|支付机构/;
    const NOT_MERCHANT = new RegExp(
      `卡|余额|零钱|活期|宝$|银行|\\d{4}\\s?\\d{4}|^\\d+$|${PAYMENT_INSTITUTION_RE.source}`
    );

    const byPair = MERCHANT_FIELDS.map((f) => paired[f]).find(
      (v) => v && v.length >= 2 && !isLabelLine(v) && !NOT_MERCHANT.test(v)
    );
    const byScan = fieldValues(ls, MERCHANT_FIELDS).find(
      (v) => v.length >= 2 && !isLabelLine(v) && !NOT_MERCHANT.test(v)
    );

    // 兜底：标签块之后第一行「像名字」的
    const lastLabelIdx = ls.reduce(
      (last, l, i) => (isKeyLabel(l) ? i : last),
      -1
    );
    const afterLabels = ls
      .slice(lastLabelIdx + 1)
      .map((l) => l.trim())
      .find(
        (v) =>
          v.length >= 2 &&
          /[\u4e00-\u9fa5A-Za-z]/.test(v) &&
          !isLabelLine(v) &&
          !isJunkValue(v) &&
          !NOT_MERCHANT.test(v)
      );

    const value = hasMerchantField ? (byPair ?? byScan ?? afterLabels) : undefined;
    // 取到的值如果是页面标签（标签 / 账单管理…），就丢掉；已有简称且字段值只多了「人工智能…有限公司」长全称时保留简称
    const preferShortPicked =
      !!picked &&
      !!value &&
      ((value.startsWith(picked) && value.length > picked.length && /有限公司$/.test(value)) ||
        (picked === '美团' && /三快在线/.test(value)));
    if (value && !isNoiseLine(value) && !isJunkValue(value) && !preferShortPicked) {
      picked = value;
    }
  }
  // 打码的对方账户（**英 / 张**）或主标题被过滤为空时，优先从「交易摘要 / 交易备注 / 转账备注 / 附言」取真实有意义的名称
  if (!picked || isMaskedPersonName(picked)) {
    const ls = original.split('\n').map((l) => l.trim());
    const SUMMARY_LABELS = ['转账备注', '交易摘要', '交易备注', '附言', '付款备注'];
    const GENERIC_SUMMARY = /^(?:银联无卡支付|银联在线支付|银联代付|转账|转账汇款|汇入汇款|消费|无)$/;
    for (const lb of SUMMARY_LABELS) {
      const vals = fieldValues(ls, [lb]);
      const found = vals.find((v) => v.length >= 2 && !GENERIC_SUMMARY.test(v));
      if (found) {
        const remark = found
          .replace(/关联订单号.*$/, '')
          .replace(/[\s\-—]+$/, '')
          .trim();
        if (remark.length >= 2) {
          picked = remark;
          trace.push(`商户: 脱敏/缺省标题回退「${lb}」→「${picked}」`);
          break;
        }
      }
    }
  }
  // 微信-美团先骑后付：商户为「美团」或全称「北京三快在线科技有限公司」时归一化为更易懂的「美团骑行」
  if (picked && (/北京三快在线科技/.test(picked) || picked === '美团') && /先骑后付|美团骑行/.test(original)) {
    picked = '美团骑行';
  }
  result.merchant = picked ? cleanMerchant(picked) : cleanMerchant(text);
  // 「炒饼」「米线」这种整句就是一个词的情况，关键词被剥掉后不能变成空
  // 银行/账户/卡号这类不是商户名（保留「音符提现到银行卡」这类含提现语义的真实标题）
  if (
    /银行|储蓄卡|信用卡|账户|余额|零钱|尾号|活期|活钱/.test(result.merchant) &&
    !/提现/.test(result.merchant)
  ) {
    const isRepay = /还款/.test(original);
    const goods = result.goods ?? '';
    const goodsUsable =
      !isRepay && !/账单|还款|时间|编号|流水|单号/.test(goods) && goods.length > 0;

    if (goodsUsable) {
      const goodsBrand = goods
        .replace(/\d+/g, ' ')
        .replace(/[（(][^）)]*[）)]/g, ' ')
        .replace(/\s+/g, '')
        .slice(0, 12);
      // 只接受「像品牌」的字符串：纯文字、2~12 字、不含金额/账户词
      const isBrandLike =
        goodsBrand.length >= 2 &&
        goodsBrand.length <= 12 &&
        /^[\u4e00-\u9fa5A-Za-z·\s&-]+$/.test(goodsBrand) &&
        !/余额|元|账户|银行|卡/.test(goodsBrand);
      result.merchant = isBrandLike ? goodsBrand : '';
    } else {
      result.merchant = '';
    }
  }

  // 转账页面的商户名以「转出 → 转入 / 转账给某人」为准，
  // 不要被「点击展开 / 计入收 / 更多」这类按钮抢走。
  if (result.direction === 'transfer') {
    const lines = original.split('\n').map((l) => l.trim());
    const at = lines.findIndex((l) => /收款账户|收款人/.test(l));
    let recipient = '';
    if (at >= 0) {
      for (let j = at + 1; j < Math.min(lines.length, at + 4); j++) {
        const line = lines[j];
        if (!line || /^[-−+]?\s*\d/.test(line)) continue;
        const m = line.match(/^([\u4e00-\u9fa5·]{2,12})/);
        if (m) {
          recipient = m[1];
          break;
        }
      }
    }
    if (result.transferFrom && result.transferTo) {
      result.merchant = `${result.transferFrom.name} → ${result.transferTo.name}`;
    } else if (recipient) {
      result.merchant = `转账给 ${recipient}`;
    } else {
      result.merchant = '转账';
    }
    trace.push(`商户: 因判定为 transfer，商户名被覆盖为「${result.merchant}」`);
  }

  // 商户名括号没闭合（被 OCR 折行）：「星河理工大学（无感支」+「付）」
  if (result.merchant) {
    const open = (result.merchant.match(/[（(]/g) ?? []).length;
    const close = (result.merchant.match(/[）)]/g) ?? []).length;
    if (open > close) {
      const ls = original.split('\n').map((l) => l.trim());
      const idx = ls.findIndex((l) => l.includes(result.merchant!.slice(0, 4)));
      if (idx >= 0) {
        for (let j = idx + 1; j < Math.min(ls.length, idx + 4); j++) {
          const next = ls[j];
          if (!next || isNoiseLine(next)) continue;
          if (!/[）)]/.test(next)) continue;
          result.merchant = result.merchant + next;
          break;
        }
      }
    }
  }

  // 商户名被拆成两行：「星河理工大学」+「（无感支付）」
  if (result.merchant && result.merchant.length <= 5) {
    const idx = original.split('\n').findIndex((l) => l.trim() === result.merchant);
    const next = idx >= 0 ? (original.split('\n')[idx + 1] ?? '').trim() : '';
    if (/^[（(].+[）)]$/.test(next)) {
      result.merchant = result.merchant + next;
    }
  }

  // 没有中文也没有字母（且非 7-11 / H&M 这类短品牌）的「名字」肯定是噪声（75、:!!!@ 之流）
  if (
    result.merchant &&
    !/[\u4e00-\u9fa5A-Za-z]{2}|^[A-Za-z]&[A-Za-z]$|^7[\-\s]?11$/i.test(result.merchant)
  ) {
    result.merchant = '';
  }

  // 去掉支付方式类的前后缀：「美团骑行-免密扣款」→「美团骑行」、「碰一下支付-7-11便利店」→「7-11便利店」
  if (result.merchant) {
    result.merchant = result.merchant
      .replace(
        /^\s*(?:支付宝|微信(?:支付)?|财付通|银联|抖音(?:支付)?|碰一下(?:支付)?|刷掌(?:支付)?|乘车码|ETC通行费|先用后付|退款)\s*[-—·:：]\s*/,
        ''
      )
      .replace(/\s*[-—·]\s*(免密扣款|免密支付|消费付款|自动扣款|自动扣费|代扣|快捷支付)\s*$/, '')
      .replace(/\s*[（(][^）)]*(无感支付|免密支付|扫码支付)[）)]\s*$/, '')
      .replace(/\s*[（(]\s*\d{3,6}\s*[)）]\s*$/, '')
      .replace(/\s*(商户订单|订单卡片|订单信息|订单)$/, '')
      // 去掉尾巴上的孤立「支付」及 OCR 折行残片（保留云闪付/美团月付等以「付」结尾的品牌名）
      .replace(/\s*(?:无感支|免密支|扫码支|在线支|支付)$/, '')
      .replace(/\s*(无感|免密|扫码|在线)$/, '')
      .replace(/[:：\s]*[♡♥❤🤍🩷○◯]?\s*(?:已?喜欢|已?关注|去逛逛)\s*$/, '')
      .trim();
    // 多行账单截图里，清理 Apple Vision 将商户左侧彩色 Logo 误读为 1~2 个乱码字符的前缀（如「是糕拼多多」→「拼多多」）
    if (original.includes('\n')) {
      const iconPrefM = result.merchant.match(
        /^(?![新老大好爱超专官直旗真买去逛吃喝点坐打充看刷])([\u4e00-\u9fa5A-Za-z0-9]{1,2})\s*(拼多多|淘宝网?|天猫|京东|美团|饿了么|滴滴出行|星巴克|瑞幸咖啡|蜜雪冰城|霸王茶姬|麦当劳|肯德基|喜茶|奈雪的茶|盒马|山姆|哔哩哔哩|抖音|快手|小红书|中国移动|中国联通|中国电信)$/
      );
      if (
        iconPrefM &&
        !/^(?:北京|上海|广州|深圳|杭州|成都|南京|武汉|西安|苏州|重庆|天津|大连|校园|企业|商家|官方|会员|精选|我的)$/.test(
          iconPrefM[1]
        )
      ) {
        result.merchant = iconPrefM[2];
      }
    }
  }

  // 收益类账单也没有商户名
  if (!result.merchant && /收益|利息|分红|到账/.test(original)) {
    result.merchant = '收益';
  }

  // 还款类账单里没有真正的商户：别把「招商银行 8842」当名字（互转已拼好「A → B」时不覆盖）
  if (
    result.direction !== 'transfer' &&
    /还款/.test(original) &&
    (!result.merchant || /银行|储蓄卡|信用卡|账户|余额|零钱|卡$|\d{4}/.test(result.merchant))
  ) {
    result.merchant = '还款';
  }
  if (!result.merchant) {
    // 多行时取「最长的一行」，不要把两条不相干的行拼在一起
    const lines = merchantFallback
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !isNoiseLine(l));
    const longest = lines.sort((a, b) => b.length - a.length)[0];
    result.merchant = cleanMerchant(longest ?? merchantFallback.split('\n')[0]);
  }
  // 最后再做一次：商品名其实就是商户名 → 丢掉
  if (result.goods && result.merchant) {
    const m = result.merchant.replace(/\s/g, '');
    const g = result.goods.replace(/\s/g, '');
    if (g.includes(m.slice(0, 4)) || m.includes(g.slice(0, 4))) {
      result.goods = undefined;
    }
  }

  if (result.direction !== 'transfer') {
    result.merchant = stripAccountFromMerchant(
      result.merchant,
      result.account,
      original,
      matchedAccountTokens
    );
    // 单行一句话中，若分类关键词恰好就是唯一商户词（如「工资到账8500招行」「奶茶15余额宝」），
    // 剥离账户别名后变空时，回退用去掉账户/时间/金额后的短句作为商户名，避免空白
    if (isShortSentence && !result.merchant && merchantFallback.trim()) {
      result.merchant = stripAccountFromMerchant(
        cleanMerchant(merchantFallback),
        result.account,
        original,
        matchedAccountTokens
      );
    }
    // 单行一句话去掉开头残留时间词、纯动作前缀与数量量词（「下午一点半买奶茶15」→「奶茶」）
    if (isShortSentence && result.merchant) {
      let mClean = result.merchant;
      if (spokenTime?.stripSpan) {
        const phrase = original.slice(spokenTime.stripSpan[0], spokenTime.stripSpan[1]).trim();
        if (phrase && mClean.includes(phrase)) {
          mClean = mClean.split(phrase).join(' ').trim();
        }
      }
      // 去掉金额后缀残留（如「五块钱」剥离后若剩「块/元/块钱」）及口语 AA/人数/折扣噪声
      mClean = mClean
        .replace(/^(?:块钱|块|元|毛|角)\s*/, '')
        .replace(/\s*(?:块钱|块|元)$/, '')
        .replace(/\s*(?:AA|aa)?\s*(?:人均|每人|平摊|均摊|我出了?|自己付)\s*$/g, '')
        .replace(/(?:一共|总共|总计)?\s*\d+(?:\.\d{1,2})?\s*(?:元|块)?\s*(?=(?:AA|aa|人均|每人))/g, ' ')
        .replace(/\d+(?:\.\d)?\s*折/g, ' ')
        .trim();
      const stripLeadingOnce = (str: string) =>
        str
          .replace(/^\s*(?:刚才|刚刚|刚|跟)\s*/, '')
          .replace(/^\s*(?:[一二两三四五六七八九十\d]+(?:个人|人|位))\s*/, '')
          .replace(
            /^\s*(?:去吃了|去买了|去喝了|买了|买入|买进|买(?!菜$|书$|药$|单$)|吃了|吃(?!饭$|夜宵$|早饭$|午饭$|晚饭$)|喝了|喝|花了|花|付了|付|点了|卖了|卖掉|卖出|发了|发(?!工资$))\s*/,
            ''
          )
          .replace(/^\s*(?:[一二两三四五六七八九十\d]+[个杯瓶碗份张本件只斤包盒条根双套台辆])\s*/, '')
          .trim();
      let candidate = mClean;
      for (let step = 0; step < 3; step++) {
        const next = stripLeadingOnce(candidate);
        if (!next || next === candidate || next.length < 2) break;
        candidate = next;
      }
      mClean = candidate;
      result.merchant = cleanMerchant(mClean) || result.merchant;
    }
  }

  if (parseRules.length > 0) {
    const matchedIds = applyPostParseRules(
      result,
      original,
      accounts,
      parseRules,
      pre.matchedIds
    );
    if (matchedIds.length > 0) result.matchedParseRuleIds = matchedIds;
  }

  if (trace.length > 0) result.trace = trace;

  return result;
}

/**
 * 一句话里经常把支付账户也写进商户：
 * 「星河理工大学余额宝花20」→ 星河理工大学
 * 只处理非互转账目，避免破坏互转的「A → B」名称。
 */
function stripAccountFromMerchant(
  merchant: string,
  account: Account | undefined,
  original: string,
  extraTokens: string[] = []
): string {
  if (!account || !merchant) return merchant;
  let out = merchant;
  const tokens = Array.from(new Set([account.name, ...extraTokens].filter(Boolean))).sort(
    (a, b) => b.length - a.length
  );
  let removedAny = false;
  for (const tok of tokens) {
    if (tok && out.includes(tok)) {
      out = out.split(tok).join(' ');
      removedAny = true;
    }
  }
  // 账户名被去掉后，前后常残留「用 / 花 / 化 / 支付」这类动词
  if (removedAny || (account.name && original.includes(account.name))) {
    let prev = '';
    while (out !== prev) {
      prev = out;
      out = out
        .replace(/^\s*(?:用|使用|通过|从|在|花|化|刷|扫码|付款|支付|扣款|扣|走)\s*/, '')
        .replace(/\s*(?:用|使用|通过|从|在|花|化|刷|扫码|付款|支付|扣款|扣|走)\s*$/, '');
    }
  }
  return cleanMerchant(out);
}

/**
 * 从文本里提取银行卡尾号（4 位）：
 * 只在显式尾号标记、掩码卡号或付款/银行卡语境下的括号内提取，
 * 避免把年份（2026）、门店号或普通金额误判成卡号。
 */
export function extractBillCardTail(text: string): string | undefined {
  const original = (text ?? '').toString();
  if (!original) return undefined;
  const lines = original.split('\n').map((l) => l.trim());
  const payContextLines: string[] = [];
  const PAY_CTX_RE = /付款|支付|银行卡|卡号|尾号|扣款|交易卡号|交易账户|入账账户|到账方式|收款方式|原路退回|退回账户|交易提醒|一卡通/;
  const PURE_PAY_LABEL_RE = /^(付款方式|支付方式|付款账户|支付账户|付款卡|付款银行卡|交易卡号|交易账户|到账方式|收款方式|原路退回至|退回账户|卡号|银行卡|扣款账户)[:：]?$/;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (PAY_CTX_RE.test(l)) {
      payContextLines.push(l);
      if (PURE_PAY_LABEL_RE.test(l) && lines[i + 1]) {
        payContextLines.push(lines[i + 1]);
      }
    }
  }
  const payLineText = payContextLines.join(' ');

  const explicit = original.match(/(?:尾号|卡号|后四位|末四位)[为是:：\s]*(\d{4})(?!\d|\s*\*)/);
  const maskedInPay = payLineText.match(/\*{2,}\s*(\d{4})\b/);
  const masked = maskedInPay ?? original.match(/\*{2,}\s*(\d{4})\b/);
  // 支持 (8842)、（6618）、[6618]（云闪付）、以及 (建行储蓄卡6618)（抖音支付）
  const inPayText = payLineText.match(/[（(\[]\s*(?:[\u4e00-\u9fa5A-Za-z]{0,12})?(\d{4})\s*[)）\]]/);

  return explicit?.[1] ?? masked?.[1] ?? inPayText?.[1];
}

/**
 * 只根据商户名猜分类（用于记账时"这个店以前归过什么"之外的兜底）。
 * 同样是纯规则：命中分类关键词即返回。
 */
export function guessCategoryByKeyword(
  merchant: string,
  categories: Category[],
  kind?: CategoryKind
): Category | undefined {
  const merchantLower = merchant.toLowerCase();
  let best: { category: Category; length: number } | undefined;
  for (const category of leafCategories(categories)) {
    if (!category.enabled) continue;
    if (kind && category.kind !== kind) continue;
    for (const keyword of category.keywords) {
      if (!keyword) continue;
      if (!matchesCategoryKeyword(merchantLower, keyword.toLowerCase())) continue;
      if (!best || keyword.length > best.length) {
        best = { category, length: keyword.length };
      }
    }
  }
  return best?.category;
}
