/**
 * 账户图标统一修正表。
 *
 * 种子数据和老数据都会过一遍，保证同一账户在
 * 资产页 / 规则页 / 记一笔 / 新建规则里长得完全一样。
 *
 * 图标全部走 MaterialCommunityIcons（mci: 前缀）或平台 App 图，
 * 颜色用各品牌自己的色，不跟主题色走。
 */
export type AccountIconFix = {
  icon?: string;
  iconColor?: string;
  bankId?: string;
  brand?: string;
  cardType?: 'debit' | 'credit';
  cardTail?: string;
};

export const ACCOUNT_ICON_FIX: Record<string, AccountIconFix> = {
  // ---------------- 微信 ----------------
  // 主钱包：金色圆圈 + ¥（与微信大类官方图标区分）
  微信零钱: { brand: 'wx_lingqian', icon: 'mci:currency-cny', iconColor: '#F0B429' },
  // 零钱通：金色镂空钻石
  零钱通: { brand: 'wx_lingqiantong', icon: 'mci:diamond-stone', iconColor: '#F0B429' },
  // 理财通：蓝色锦鲤 + 菱形（同时兼容模板名与规则名）
  微信理财通: { brand: 'wx_licaitong', icon: 'mci:fish', iconColor: '#2E7BE6' },
  理财通: { brand: 'wx_licaitong', icon: 'mci:fish', iconColor: '#2E7BE6' },
  // 微粒贷：红点 + 蓝渐变 W
  微粒贷: { brand: 'wx_weilidai', icon: 'mci:alpha-w-box', iconColor: '#1E66C8' },
  // 微信分付：微信绿三环打勾
  微信分付: { brand: 'wx_fenfu', icon: 'mci:credit-card-outline', iconColor: '#07C160' },
  // 微信亲属卡：琥珀金交错卡环
  微信亲属卡: { brand: 'wx_qinshuka', icon: 'heart', iconColor: '#EC9D42' },
  // 小金罐：金色镂空存钱罐
  微信小金罐: { brand: 'wx_xiaojinguan', icon: 'mci:piggy-bank-outline', iconColor: '#F0B429' },
  小金罐: { brand: 'wx_xiaojinguan', icon: 'mci:piggy-bank-outline', iconColor: '#F0B429' },
  // 零花钱：金色镂空钱袋 + ¥
  微信零花钱: { brand: 'wx_linghuaqian', icon: 'mci:wallet-outline', iconColor: '#F0B429' },
  零花钱: { brand: 'wx_linghuaqian', icon: 'mci:wallet-outline', iconColor: '#F0B429' },

  // ---------------- 支付宝 ----------------
  // 余额：蓝底圆圈 + 白 ¥
  支付宝余额: { brand: 'ali_yue', icon: 'mci:currency-cny', iconColor: '#1677FF' },
  // 余额宝：橙红锦鲤 + 金珠
  余额宝: { brand: 'ali_yuebao', icon: 'mci:fish', iconColor: '#FF6A1A' },
  // 余利宝：蓝青双环 S
  余利宝: { brand: 'ali_yulibao', icon: 'mci:piggy-bank', iconColor: '#00A8FF' },
  // 花呗：蓝波纹漩涡
  花呗: { brand: 'ali_huabei', icon: 'mci:flower', iconColor: '#1677FF' },
  // 借呗：蓝贝壳 + 白珍珠
  借呗: { brand: 'ali_jiebei', icon: 'mci:fishbowl', iconColor: '#0070FF' },
  // 网商贷：蓝绿折带
  网商贷: { brand: 'ali_wangshangdai', icon: 'mci:store-outline', iconColor: '#0099FF' },
  // 亲情卡：橙圆心形小屋（兼容模板名与简称）
  支付宝亲情卡: { brand: 'ali_qinqingka', icon: 'heart', iconColor: '#FF6319' },
  亲情卡: { brand: 'ali_qinqingka', icon: 'heart', iconColor: '#FF6319' },

  // ---------------- 美团 ----------------
  // 美团钱包（余额）：橙红圆币 + 白 ¥
  美团钱包: { brand: 'mt_qianbao', icon: 'mci:wallet-bifold', iconColor: '#FF5E1A' },
  美团余额: { brand: 'mt_qianbao', icon: 'mci:wallet-bifold', iconColor: '#FF5E1A' },
  // 美团月付：金黄气泡 + 白「月」
  美团月付: { brand: 'mt_yuefu', icon: 'mci:calendar-month-outline', iconColor: '#FFB020' },
  // 美团借钱：蓝色钱袋 + 白菱形
  美团借钱: { brand: 'mt_jieqian', icon: 'mci:hand-coin', iconColor: '#2E80FF' },

  // ---------------- 京东 ----------------
  // 白条：珊瑚红折角单 + 白横杠
  京东白条: { brand: 'jd_baitiao', icon: 'mci:bird', iconColor: '#FA3E38' },
  // 京东钱包（余额）：珊瑚红钱包 + 右扣圆点
  京东钱包: { brand: 'jd_qianbao', icon: 'mci:wallet-membership', iconColor: '#FA3E38' },
  京东余额: { brand: 'jd_qianbao', icon: 'mci:wallet-membership', iconColor: '#FA3E38' },
  // 小金库：暖橙微笑钱袋
  京东小金库: { brand: 'jd_xiaojinku', icon: 'mci:home-variant', iconColor: '#FF8A34' },
  小金库: { brand: 'jd_xiaojinku', icon: 'mci:home-variant', iconColor: '#FF8A34' },
  // 金条：暖橙圆币 + 白 ¥
  京东金条: { brand: 'jd_jintiao', icon: 'mci:gold', iconColor: '#FF8A34' },
  // 京东闪付：珊瑚红「东付」卡片
  京东闪付: { brand: 'jd_shanfu', icon: 'mci:credit-card-wireless', iconColor: '#FA3E38' },
  // 京东亲密卡：珊瑚红卡 + 白爱心
  京东亲密卡: { brand: 'jd_qinmika', icon: 'heart', iconColor: '#FA3E38' },
  亲密卡: { brand: 'jd_qinmika', icon: 'heart', iconColor: '#FA3E38' },

  // ---------------- 抖音 ----------------
  // 抖音钱包（抖音支付）：黑环音符
  抖音钱包: { brand: 'dy_qianbao', icon: 'mci:wallet-travel', iconColor: '#1E2026' },
  抖音支付: { brand: 'dy_qianbao', icon: 'mci:wallet-travel', iconColor: '#1E2026' },
  抖音零钱: { brand: 'dy_qianbao', icon: 'mci:wallet-travel', iconColor: '#1E2026' },
  // 抖音月付：青绿缺口环音符 + 月付
  抖音月付: { brand: 'dy_yuefu', icon: 'mci:calendar-clock', iconColor: '#16B3AC' },
  // 放心借：蓝线双环心形
  放心借: { brand: 'dy_fangxinjie', icon: 'mci:cash-fast', iconColor: '#3E7EFF' },
  // 抖音亲情卡：金橙环心形卡
  抖音亲情卡: { brand: 'dy_qinqingka', icon: 'heart', iconColor: '#EA9422' },
  // 抖音理财：玫粉线稿钱袋 + ¥
  抖音理财: { brand: 'dy_licai', icon: 'mci:piggy-bank-outline', iconColor: '#E25C7E' },

  // ---------------- 快手 ----------------
  // 快手钱包：快手橙圆角钱包 + 白 ¥
  快手钱包: { brand: 'ks_qianbao', icon: 'mci:wallet-outline', iconColor: '#FF4906' },
  快手支付: { brand: 'ks_qianbao', icon: 'mci:wallet-outline', iconColor: '#FF4906' },
  快手余额: { brand: 'ks_qianbao', icon: 'mci:wallet-outline', iconColor: '#FF4906' },
  // 快手月付：炭黑线稿摄影机
  快手月付: { brand: 'ks_yuefu', icon: 'mci:video-outline', iconColor: '#22252C' },
  // 快手借钱：炭黑双层菱形钻石
  快手借钱: { brand: 'ks_jieqian', icon: 'mci:diamond-outline', iconColor: '#22252C' },

  // ---------------- 现金 ----------------
  // 和「餐饮·现金」分类区分开：账户用多张钞票
  现金: { icon: 'mci:cash-multiple', iconColor: '#34C759' },

  // ---------------- 银行 ----------------
  // 名称统一成银行全称，全部 34 家自动回填 bankId，卡类型单独用 cardType 字段
  招商银行: { bankId: 'cmb' },
  工商银行: { bankId: 'icbc' },
  建设银行: { bankId: 'ccb' },
  农业银行: { bankId: 'abc' },
  中国银行: { bankId: 'boc' },
  交通银行: { bankId: 'bocom' },
  邮储银行: { bankId: 'psbc' },
  中信银行: { bankId: 'citic' },
  浦发银行: { bankId: 'spdb' },
  民生银行: { bankId: 'cmbc' },
  兴业银行: { bankId: 'cib' },
  光大银行: { bankId: 'ceb' },
  平安银行: { bankId: 'pab' },
  华夏银行: { bankId: 'hxb' },
  广发银行: { bankId: 'gdb' },
  北京银行: { bankId: 'bob' },
  浙商银行: { bankId: 'zheshang' },
  渤海银行: { bankId: 'bohai' },
  恒丰银行: { bankId: 'hengfeng' },
  微众银行: { bankId: 'webank' },
  网商银行: { bankId: 'mybank' },
  上海银行: { bankId: 'bosh' },
  江苏银行: { bankId: 'jsb' },
  宁波银行: { bankId: 'nbcb' },
  南京银行: { bankId: 'njcb' },
  杭州银行: { bankId: 'hzb' },
  成都银行: { bankId: 'bocd' },
  天津银行: { bankId: 'tjcb' },
  长沙银行: { bankId: 'cscb' },
  郑州银行: { bankId: 'zzb' },
  徽商银行: { bankId: 'hsb' },
  重庆银行: { bankId: 'cqcb' },
  农商银行: { bankId: 'rcb' },
  农村信用社: { bankId: 'rcc' },
  招商银行储蓄卡: { bankId: 'cmb', cardType: 'debit' },
  工商银行储蓄卡: { bankId: 'icbc', cardType: 'debit' },
  建设银行储蓄卡: { bankId: 'ccb', cardType: 'debit' },
  招商银行信用卡: { bankId: 'cmb', cardType: 'credit' },
  招商信用卡: { bankId: 'cmb', cardType: 'credit' },

  // ---------------- QQ ----------------
  // QQ钱包：QQ天蓝圆角钱包 + 白 ¥
  QQ钱包: { brand: 'qq_qianbao', icon: 'mci:wallet-outline', iconColor: '#12B7F5' },
  // Q币：金黄浮雕硬币 + 白 Q
  Q币: { brand: 'qq_qbi', icon: 'mci:alpha-q-circle', iconColor: '#FFA000' },
  // QQ小金库：琥珀橙线稿钱袋 + ¥
  QQ小金库: { brand: 'qq_xiaojinku', icon: 'mci:piggy-bank-outline', iconColor: '#F59A18' },

  // ---------------- 银行 · 跨行/法定支付 ----------------
  储蓄卡: { brand: 'bank_debit', icon: 'card', iconColor: '#0A84FF' },
  信用卡: { brand: 'bank_credit', icon: 'card-outline', iconColor: '#FF9500' },
  云闪付: { brand: 'unionpay', icon: 'mci:credit-card-wireless', iconColor: '#E1251B' },
  数字人民币: { brand: 'ecny', icon: 'mci:currency-cny', iconColor: '#D4232A' },

  // ---------------- 充值账户 ----------------
  'Apple Pay': { icon: 'logo-apple', iconColor: '#1C1C1E' },
  公交卡: { icon: 'mci:train-variant', iconColor: '#5AC8FA' },
  校园卡: { icon: 'school', iconColor: '#5B6CFF' },
  加油卡: { icon: 'mci:gas-station', iconColor: '#FF5722' },
  饭卡: { icon: 'mci:silverware-fork-knife', iconColor: '#FF9500' },
  储值卡: { icon: 'mci:gift-outline', iconColor: '#AF52DE' },
  游戏点卡: { icon: 'mci:gamepad-variant-outline', iconColor: '#5856D6' },

  // ---------------- 投资 ----------------
  朝朝宝: { icon: 'sunny', iconColor: '#D81E28' },
  股票账户: { icon: 'mci:finance', iconColor: '#0A84FF' },
  股票: { icon: 'mci:finance', iconColor: '#0A84FF' },
  基金: { icon: 'mci:chart-donut', iconColor: '#0A84FF' },
  定期存款: { icon: 'mci:safe', iconColor: '#34C759' },
  黄金: { icon: 'mci:gold', iconColor: '#D4A017' },
  债券: { icon: 'mci:file-certificate', iconColor: '#5AC8FA' },
  保险: { icon: 'mci:shield-account', iconColor: '#AF52DE' },
  医保账户: { icon: 'medkit', iconColor: '#0096D6' },
  公积金: { icon: 'mci:home-city', iconColor: '#8E8E93' },
  数字货币: { icon: 'mci:currency-btc', iconColor: '#F7931A' },

  // ---------------- 其他 ----------------
  借出款: { icon: 'mci:cash-minus', iconColor: '#FF9500' },
  预付卡: { icon: 'mci:card-account-details', iconColor: '#8E8E93' },
  房贷: { icon: 'mci:home-heart', iconColor: '#FF3B30' },
  车贷: { icon: 'mci:car', iconColor: '#FF3B30' },
  消费贷: { icon: 'mci:credit-card-clock-outline', iconColor: '#F97316' },
  借入款: { icon: 'mci:cash-plus', iconColor: '#FF3B30' },
};

export function applyAccountIconFix<T extends { name: string }>(account: T): T {
  const fix = ACCOUNT_ICON_FIX[account.name];
  if (!fix) return account;

  const next: any = { ...account, ...fix };

  // 显式指定了 icon 就清掉 brand，否则头像会优先用平台 App 图把新图标盖住
  if (fix.icon && !fix.brand) next.brand = undefined;

  return next as T;
}

/**
 * 只同步「图标 / 图标色 / 平台图」，不碰银行卡信息。
 * 用户自己建的账户用这个，保证和「添加账户」页显示一致。
 */
export function applyIconOnly<T extends { name: string; icon: string; brand?: string; bankId?: string }>(
  account: T
): T {
  const fix = ACCOUNT_ICON_FIX[account.name];
  if (!fix) return account;

  const next: any = { ...account };
  if (fix.icon) next.icon = fix.icon;
  if (fix.iconColor) next.iconColor = fix.iconColor;
  if (!next.bankId && fix.bankId) next.bankId = fix.bankId;
  // 显式带了 brand 的账户（微信零钱/支付宝余额/云闪付等）同步官方平台图；否则清掉平台图使用统一系统矢量图标
  if (fix.brand) next.brand = fix.brand;
  else if (fix.icon) next.brand = undefined;
  return next as T;
}
