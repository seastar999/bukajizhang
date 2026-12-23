import { AccountGroup } from './types';

/**
 * 账户分组：资产页和规则页共用同一套，保证两处分类一致。
 */
export const GROUP_META: Array<{
  key: AccountGroup;
  name: string;
  icon: string;
  color: string;
  brand?: string;
}> = [
  // —— 上半区：常用支付与银行（真实品牌 Logo） ——
  { key: 'wechat', name: '微信', icon: 'chatbubble-ellipses', color: '#07C160', brand: 'wechat' },
  { key: 'alipay', name: '支付宝', icon: 'wallet', color: '#1677FF', brand: 'alipay' },
  { key: 'bank', name: '银行', icon: 'business', color: '#0A84FF', brand: 'bank' },
  { key: 'meituan', name: '美团', icon: 'bicycle', color: '#FFB020', brand: 'meituan' },
  { key: 'jd', name: '京东', icon: 'bag-handle', color: '#E1251B', brand: 'jd' },
  { key: 'douyin', name: '抖音', icon: 'musical-notes', color: '#FE2C55', brand: 'douyin' },
  { key: 'qq', name: 'QQ', icon: 'wallet', color: '#12B7F5', brand: 'qq' },
  { key: 'kuaishou', name: '快手', icon: 'videocam', color: '#FF4906', brand: 'kuaishou' },
  // —— 下半区：日常通用与资产负债（统一系统矢量图标） ——
  { key: 'cash', name: '现金', icon: 'cash-outline', color: '#34C759' },
  { key: 'prepaid', name: '充值账户', icon: 'train', color: '#5AC8FA' },
  { key: 'invest', name: '投资理财', icon: 'trending-up', color: '#AF52DE' },
  { key: 'loan', name: '贷款', icon: 'home', color: '#FF3B30' },
  { key: 'other', name: '其他资产', icon: 'ellipsis-horizontal', color: '#8E8E93' },
];

/** 银行名归一：招商银行储蓄卡 / 招行一卡通 / 招商 / 招行 → 招商 */
const BANK_KEY_ALIASES: Record<string, string> = {
  招行: '招商',
  中国招商: '招商',
  工行: '工商',
  中国工商: '工商',
  建行: '建设',
  中国建设: '建设',
  农行: '农业',
  中国农业: '农业',
  中行: '中国',
  交行: '交通',
  中国交通: '交通',
  邮储: '邮储',
  中国邮储: '邮储',
  邮政: '邮储',
  邮政储蓄: '邮储',
  中国邮政储蓄: '邮储',
  浦发: '浦发',
  上海浦东发展: '浦发',
  中信: '中信',
  民生: '民生',
  中国民生: '民生',
  兴业: '兴业',
  光大: '光大',
  中国光大: '光大',
  平安: '平安',
  中国平安: '平安',
  华夏: '华夏',
  广发: '广发',
  微众: '微众',
  深圳前海微众: '微众',
  网商: '网商',
  浙江网商: '网商',
  北京: '北京',
  上海: '上海',
  江苏: '江苏',
  宁波: '宁波',
  南京: '南京',
  杭州: '杭州',
  成都: '成都',
  天津: '天津',
  长沙: '长沙',
  郑州: '郑州',
  徽商: '徽商',
  重庆: '重庆',
  农信: '农村信用社',
  农村信用: '农村信用社',
  农信社: '农村信用社',
  农商行: '农商',
  农村商业: '农商',
};

export function normalizeBankKey(name: string): string {
  let s = (name ?? '').replace(/\s+/g, '');
  s = s.replace(/(储蓄卡|借记卡|信用卡|一卡通|储蓄|信用)$/g, '');
  s = s.replace(/银行$/g, '');
  return BANK_KEY_ALIASES[s] ?? s;
}

/**
 * 根据账户名猜分组：用于「账户还没建」的规则，把它挂到正确的分组下。
 */
export function guessGroup(name: string): AccountGroup {
  const n = name;

  if (/微信|零钱|理财通|微粒贷|分付|亲属卡|小金罐|零花钱/.test(n)) return 'wechat';
  if (/抖音|放心借/.test(n)) return 'douyin';
  if (/快手/.test(n)) return 'kuaishou';
  if (/支付宝|余额宝|余利宝|花呗|借呗|网商贷|亲情卡/.test(n)) return 'alipay';
  if (/美团/.test(n)) return 'meituan';
  if (/qq|QQ|Q币|q币/i.test(n)) return 'qq';
  if (/京东|白条|金条|小金库|京东闪付|亲密卡/.test(n)) return 'jd';
  if (/云闪付|数字人民币|数币|银行|信用卡|储蓄卡|借记卡|招行一卡通|招商银行一卡通|招行|工行|建行|农行|中行|交行|邮储|浦发|中信|民生|兴业|光大|广发|华夏|微众|网商|农商|农信|农村信用社/.test(n)) {
    return 'bank';
  }
  if (/Apple Pay|apple pay|applepay|交通卡|一卡通|公交卡|校园卡|加油卡|饭卡|储值卡|预付卡|游戏点卡/.test(n)) {
    return 'prepaid';
  }
  if (/股票|证券|基金|定期|存款|黄金|积存|债券|保险|医保|公积金|数字货币|朝朝宝/.test(n)) {
    return 'invest';
  }
  if (/房贷|车贷|消费贷|借入|借款|贷款|分期/.test(n)) return 'loan';
  if (/现金/.test(n)) return 'cash';
  return 'other';
}
