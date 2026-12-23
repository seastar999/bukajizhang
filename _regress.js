// 回归测试：用真实账单的 OCR 文本验证识别结果
// 用法：node _regress.js  （需要先编译 src/parser.ts 到临时目录）
const os = require('os');
const path = require('path');
const { execSync } = require('child_process');

const tmp = path.join(os.tmpdir(), 'ptregress');
const fs = require('fs');
if (fs.existsSync(tmp)) fs.rmSync(tmp, { recursive: true, force: true });
fs.mkdirSync(tmp);
execSync(
  `"${process.execPath}" "./node_modules/typescript/bin/tsc" "src/parser.ts" "src/engine.ts" "--outDir" "${tmp}" "--module" commonjs "--target" es2020 "--lib" es2020,dom --skipLibCheck --ignoreConfig true`,
  { stdio: 'ignore', cwd: require('path').join(__dirname, 'app') }
);

const { parseSentence } = require(path.join(tmp, 'parser.js'));
const { resolveAccountRule } = require(path.join(tmp, 'engine.js'));

const accounts = [
  { id: 'a1', name: '微众银行', kind: 'asset' },
  { id: 'a2', name: '招商银行', cardTail: '8842', kind: 'asset' },
  { id: 'a3', name: '零钱通', kind: 'asset' },
  { id: 'a4', name: '余额宝', kind: 'asset' },
  { id: 'a5', name: '微信零钱', kind: 'asset' },
  { id: 'a6', name: '招商银行', cardTail: '4417', cardType: 'credit', kind: 'liability' },
  { id: 'a7', name: '微众银行', cardTail: '8888', kind: 'asset' },
  { id: 'a8', name: '花呗', kind: 'liability' },
  { id: 'a9', name: '建设银行储蓄卡', cardTail: '6618', kind: 'asset' },
  { id: 'a10', name: '基金', kind: 'asset' },
];

const CASES = [
  {
    name: '支付宝·地铁',
    text: ['账单详情', '天津地铁', '-2.00', '交易成功', '支付时间', '2026-11-22 16:31:02', '付款方式', '余额宝'].join('\n'),
    expect: { amount: 2, merchant: '天津地铁', direction: 'expense', account: '余额宝' },
  },
  {
    name: '支付宝·超市',
    text: ['11:24', '账单详情', '天添鲜生鲜超市', '-14.64', '交易成功', '支付时间', '2026-11-02 19:26:15', '付款方式', '余额宝', '商品说明', '天添鲜果品（理工区店）-消费付款'].join('\n'),
    expect: { amount: 14.64, merchant: '天添鲜生鲜超市', direction: 'expense', account: '余额宝' },
  },
  {
    name: '支付宝·基金转入',
    text: ['账单详情', '国泰基金管理有限公司', '0.01', '交易成功', '创建时间', '2026-10-03 14:02:01', '付款方式', '余额', '商品说明', '余额宝-自动转入'].join('\n'),
    expect: { amount: 0.01, direction: 'transfer' },
  },
  {
    name: '微信·转账',
    text: ['主页', '交易详情', '-3.00', 'AAA文智图', '当前状态', '支付成功', '支付时间', '2026年12月01日 16:45:58', '支付方式', '零钱通'].join('\n'),
    expect: { amount: 3, merchant: 'AAA文智图', direction: 'expense', account: '零钱通' },
  },
  {
    name: '支付宝·蜜雪门店码',
    text: ['账单详情', '阳光饮品店', '-7.00', '交易成功', '付款方式', '招商银行储蓄卡(8842)', '商品说明', '蜜雪冰城619000084店'].join('\n'),
    expect: { amount: 7, direction: 'expense', account: '招商银行' },
  },
  {
    name: '银行·拼多多（标签值分组）',
    text: ['12:54', '12:53', '商户名称', '收款账户', '付款账户', '创建时间', '流水编号', '!!4G 89', '今天', '凌晨12:53', '动账详情', '赎回', '-8.37', '余额12,337.30元 ①', '拼多多平台商户', '拼多多平台商户', '16 0546 0747', '财付通支付科技有限公司［支付机构', '活期+', '2026-12-03 10:48', '26120301E00000000000000000000001'].join('\n'),
    expect: { amount: 8.37, merchant: '拼多多平台商户', account: '微众银行' },
  },
  {
    name: '银行·理工大学（标签值分组）',
    text: ['12:50', '12:39', '商户名称', '付款账户', '创建时间', '流水编号', '山', '!!!:4G 90', '今天', '凌晨12:39', ':. 4G 92', '动账详情', '赎回', '-20.00', '余额12,345.67元 ①', '星河理工大学（无感支付）', '活期+', '2026-12-0309:01', '26120301B00000000000000000000002'].join('\n'),
    expect: { amount: 20, merchant: '星河理工大学', account: '微众银行' },
  },
  {
    name: '抖音月付·还款',
    text: ['1:11', '4G 85', '还款详情', '7月主动还款（元）', '21.77', '还款成功', '还款去向', '21.77已还至2026年7月账单', '2026年7月账单', '去查看', '付款方式', '还款时间', '招商银行（8842）', '2026-07-05 12:26:30', 'RP20260705122609255240247400', '644258'].join('\n'),
    expect: { amount: 21.77, merchant: '还款', account: '招商银行' },
  },
  {
    name: '美团·骑行',
    text: ['1:01', '87', '账单详情', '全部账单', '美团骑行-免密扣款', '- 2.10', '先用后付自动扣款成功', '支付方式', '下单时间', '支付时间', '下单平台', '消费场景', '优惠推荐', '交易单号', '微信支付', '2026-10-26 09:08:22', '先用后付下单 实付0.00元', '2026-10-26 09:08:26', '先用后付扣费 实付2.10元', '奥团 美团App', '骑车', '【即将失效】查看刮现金机会＞', '2610261120070167000829171257', '订单详情', '美团骑行-免密扣款', '查看原订单', '常见问题', '更多'].join('\n'),
    expect: { amount: 2.1, merchant: '美团骑行', account: '微信零钱' },
  },
  {
    name: '全角数字·卡号尾号',
    text: ['账单详情', '汉堡王', '－１２．５０', '交易成功', '付款方式', '招商银行储蓄卡（１２３４）', '可用余额 ９３％'].join('\n'),
    expect: { amount: 12.5, merchant: '汉堡王', direction: 'expense' },
  },
  {
    name: '微信·今天时间',
    text: ['主页', '交易详情', '瑞幸咖啡', '今天', '下午2:31', '-9.90', '支付成功', '当前状态', '支付成功'].join('\n'),
    expect: { amount: 9.9, merchant: '瑞幸咖啡', direction: 'expense' },
  },
  {
    name: '商户名拆两行',
    text: ['商户名称', '星河理工大学', '（无感支付）', '-20.00', '余额 100.00元'].join('\n'),
    expect: { amount: 20 },
  },
  {
    name: '订单号不当金额',
    text: ['账单详情', '星巴克', '实付 32.50', '交易成功', '订单号 2026120312345678'].join('\n'),
    expect: { amount: 32.5, merchant: '星巴克' },
  },
  {
    name: '信用卡优先（卡类型）',
    text: ['账单详情', '星巴克', '-58.00', '交易成功', '付款方式', '招商银行信用卡'].join('\n'),
    expect: { amount: 58, account: '招商银行' },
  },
  {
    name: '支付时间优先于创建时间',
    text: ['创建时间', '2026-11-01 08:00:00', '支付时间', '2026-11-02 19:26:15', '账单详情', '天津地铁', '-2.00', '交易成功'].join('\n'),
    expect: { amount: 2 },
  },
  {
    name: '门店编号不是卡号（川蜀百味）',
    text: ['支付时间', '付款方式', '商品说明', '收单机构', '清算机构', '订单号', '商家订单号', '账单管理', '账单分类', '标签', '为您推荐', '账单详情', '全部账单', '川蜀百味小吃店', '-13.00', '交易成功', '2026-11-25 18:20:27', '余额宝＞', '川蜀百味小吃店（6613）', '福建星驿支付科技有限公司', '中国银联股份有限公司', '2026112522001407091442643458'].join('\n'),
    expect: { amount: 13, merchant: '川蜀百味小吃店', direction: 'expense', account: '余额宝', cardTail: undefined },
  },
  {
    name: '飞猪·状态栏噪声（75）',
    text: ['1:57', '商户名称', '付款账户', '创建时间', '流水编号', ':!!!@ 75', '动账详情', '赎回', '-600.00', '余额15,420.00元 ①', '飞猪旅行商户订单', '活期+', '2026-12-01 11:24', '26120101B00000000000000000000003'].join('\n'),
    expect: { amount: 600, merchant: '飞猪旅行', account: '微众银行' },
  },
  {
    name: '活期收益（+O.84）',
    text: ['2:00', '付款账户', '创建时间', '流水编号', '75', '动账详情', '收益', '+O.84', '余额16,020.00元 0', '活期+', '2026-12-01 02:25', '26120102000000000000000000000004'].join('\n'),
    expect: { amount: 0.84, direction: 'income', merchant: '收益', account: '微众银行' },
  },
  {
    name: '微信·维他哥（收款方服务）',
    text: ['2:05', '全部账单', '维他哥', '-20.00', '当前状态', '收单机构', '支付时间', '支付方式', '交易单号', '经营单号', '支付成功', '财付通支付科技有限公司', '2026年12月2日17:08:21', '零钱通 ①', '450000063520261202867663510', '1011852100651796202496016392', '4500', '小票', '账单服务', '⑦ 对订单有疑惑', '③ 申请电子凭证', '园 发起群收款', '收款方服务'].join('\n'),
    expect: { amount: 20, merchant: '维他哥', direction: 'expense', account: '零钱通' },
  },
  {
    name: '支付宝·DeepSeek（收单机构是招商银行）',
    text: ['2:09', '账单详情', '全部账单', '支付时间', '付款方式', '商品说明', '支付奖励', '收单机构', '清算机构', '收款方全称', '杭州深度求索', '-10.00', '交易成功', '2026-12-03 22:27:20', '余额宝＞', 'DeepSeek-API服务（138*＊****00）', '查看购物详情＞', '立即领取10积分', '招商银行股份有限公司', '网联清算有限公司', '杭州深度求索人工智能基础技术研究有限公司'].join('\n'),
    expect: { amount: 10, merchant: '杭州深度求索', direction: 'expense', account: '余额宝', cardTail: undefined },
  },
  {
    name: 'DeepSeek·标签块版（名称不取「标签」）',
    text: ['2:12', '订单金额', '花呗立减', '支付时间', '付款方式', '商品说明', '支付奖励', '收单机构', '清算机构', '收款方全称', '账单管理', '账单分类', '标签', '账单详情', '全部账单', '杭州深度求索', '-9.42', '交易成功', '10.00', '-0.58', '2026-12-03 14:11:25', '花呗＞', 'DeepSeek-API服务（138*＊****00）', '查看购物详情＞', 'v 立即领取10积分', '招商银行股份有限公司', '网联清算有限公司', '杭州深度求索人工智能基础技术研究有限公司', '更多～', '我的消费图鉴少', '商业服务＞', '请选择＞'].join('\n'),
    expect: { amount: 9.42, merchant: '杭州深度求索', direction: 'expense', account: '花呗' },
  },
  {
    name: '银行短信·尾号为6618',
    text: ['11:04', '详情', '支出', '· -20.00', '您尾号为6618的储蓄账户最新交易提醒：', '赚到钱再放心花！', '活钱管理就用龙钱宝1号', '理财非存款，产品有风险，投资續道價（中国建设很行代順）', '交易币种：', '人民币', '交易时间：', '2026/12/04 09:01:59', '交易类型：', '支出', '交易金额：', '20.00', '交易对象：', '星河理工大学（无感支', '付）', '交易摘要：', '银联无卡支付', '可用余额：', '11.56', '账户查询', '明细查询', '信用卡申请', '零钱理财'].join('\n'),
    expect: { amount: 20, direction: 'expense', merchant: '星河理工大学', account: '建设银行储蓄卡' },
  },
  {
    name: '账单按钮（添加＞）不当商户名',
    text: ['账单详情', '成都天府通数字科技有限公司', '-11.00', '交易成功', '支付时间', '2026-12-06 19:26:56', '付款方式', '余额宝＞', '商品说明', '成都地铁（幸福大道2026-12-06 18:11:57', '收款方全称', '成都天府通数字科技有限公司', '账单管理', '账单分类', '标签', '计入收支', '交通出行＞', '添加＞'].join('\n'),
    expect: { amount: 11, direction: 'expense', merchant: '成都天府通数字科技有限公司' },
  },
  {
    name: '基金申购识别为互转',
    text: ['5:36', '详情', '支出', '· -50.00', '您尾号为6618的储蓄账户最新交易提醒：', '交易时间：', '2026/12/08 05:30:06', '交易类型：', '支出', '交易金额：', '50.00', '交易对象：', '支付宝-蚂蚁（杭州）基金', '销售有限公司', '交易摘要：', '基金申购', '可用余额：', '41.56'].join('\n'),
    expect: { amount: 50, direction: 'transfer', account: '建设银行储蓄卡' },
  },
  {
    name: '余额宝单次转入识别为互转',
    text: ['5:39', '账单详情', '全部账单', '创建时间', '付款方式', '商品说明', '订单号', '余额宝＞', '50.00', '交易成功', '2026-12-08 05:30:04', '建设银行储蓄卡（6618）＞余额宝-单次转入', '20261208019130100010090093886161', '账单管理', '账单分类', '标签', '为您推荐', '计入收支', '备注', '投资理财＞', '请选择＞', '添加＞'].join('\n'),
    expect: { amount: 50, direction: 'transfer', account: '余额宝' },
  },
  {
    name: '退款到账不被卡号尾号抢金额',
    text: ['退款到账', '39.90', '付款方式', '招商银行储蓄卡(8842)'].join('\n'),
    expect: { amount: 39.9, direction: 'income', account: '招商银行' },
  },
  {
    name: '超长订单号不当金额',
    text: ['订单号 2026120312345678', '交易成功'].join('\n'),
    expect: { amount: undefined },
  },
  {
    name: '余额行不当金额',
    text: ['余额 12,345.67 元'].join('\n'),
    expect: { amount: undefined },
  },
  {
    name: '尾号单独出现不当金额',
    text: ['尾号 8842'].join('\n'),
    expect: { amount: undefined },
  },
  {
    name: '微信·转入零钱通-来自零钱（互转）',
    text: [
      '转入零钱通-来自零钱',
      '+13.20',
      '转入方式 零钱',
      '交易时间 2026-12-13 18:36:57',
      '零钱通余额 ¥48.40',
      '交易单号 180000793226121300218413901',
    ].join('\n'),
    expect: {
      amount: 13.2,
      direction: 'transfer',
      transferFrom: '微信零钱',
      transferTo: '零钱通',
      merchant: '微信零钱 → 零钱通',
    },
  },
  {
    name: '微信·零钱通转出到零钱（互转）',
    text: [
      '零钱通转出到零钱',
      '-50.00',
      '转出至 零钱',
      '交易时间 2026-12-14 09:10:00',
      '零钱通余额 ¥12.00',
    ].join('\n'),
    expect: {
      amount: 50,
      direction: 'transfer',
      transferFrom: '零钱通',
      transferTo: '微信零钱',
      merchant: '零钱通 → 微信零钱',
    },
  },
  {
    name: '支付宝·转入余额宝-来自招商银行(8842)',
    text: [
      '转入余额宝-来自招商银行(8842)',
      '+200.00',
      '转入方式 招商银行(8842)',
      '交易时间 2026-12-14 10:20:00',
    ].join('\n'),
    expect: {
      amount: 200,
      direction: 'transfer',
      transferFrom: '招商银行',
      transferTo: '余额宝',
      merchant: '招商银行 → 余额宝',
    },
  },
];

// —— 账户规则解析单测 ——
const ruleAccounts = [
  { id: 'b1', name: '招商银行储蓄卡', cardType: 'debit', kind: 'asset' },
  { id: 'b2', name: '招商信用卡', cardType: 'credit', kind: 'liability' },
  { id: 'b3', name: '微众银行', kind: 'asset' },
  { id: 'b4', name: '支付宝余额', kind: 'asset' },
];
const mkRule = (keyword, targetName, priority = 80) => ({
  id: keyword + targetName,
  keyword,
  kind: 'account',
  targetName,
  enabled: true,
  priority,
  provenance: 'seed',
  createdAt: 0,
});
const RULE_CASES = [
  {
    name: '账户规则·银行名匹配',
    rules: [mkRule('招商银行', '招商银行储蓄卡')],
    text: '招商银行 扣款',
    expect: '招商银行储蓄卡',
  },
  {
    name: '账户规则·按卡类型选信用卡',
    rules: [mkRule('招商信用卡', '招商信用卡')],
    text: '招商信用卡 消费',
    expect: '招商信用卡',
  },
  {
    name: '账户规则·没有同类型卡片就不挂',
    rules: [mkRule('招商信用卡', '招商信用卡')],
    text: '招商信用卡 消费',
    accounts: [{ id: 'only-debit', name: '招商银行储蓄卡', cardType: 'debit', kind: 'asset' }],
    expect: undefined,
  },
  {
    name: '账户规则·微众银行别名',
    rules: [mkRule('微众', '微众银行')],
    text: '活期+ 付款',
    expect: undefined,
  },
  {
    name: '账户规则·活期+ → 微众银行（账户名不带储蓄卡）',
    rules: [mkRule('活期+', '微众银行储蓄卡')],
    text: '活期+ 扣款 20.00',
    accounts: [{ id: 'wb', name: '微众银行', kind: 'asset' }],
    expect: '微众银行',
  },
];

let rulePass = 0;
for (const c of RULE_CASES) {
  const acc = resolveAccountRule(c.text, c.rules, c.accounts ?? ruleAccounts);
  const got = acc?.name;
  if (got === c.expect) {
    rulePass += 1;
    console.log(`✓ ${c.name}`);
  } else {
    console.log(`✗ ${c.name}  期望 ${JSON.stringify(c.expect)} 实际 ${JSON.stringify(got)}`);
  }
}

let pass = 0;
for (const c of CASES) {
  const r = parseSentence(c.text, [], accounts);
  const got = {
    amount: r.amount,
    merchant: r.merchant,
    direction: r.direction,
    account: r.account?.name,
    cardTail: r.cardTail,
    transferFrom: r.transferFrom?.name,
    transferTo: r.transferTo?.name,
  };
  const bad = [];
  for (const [k, v] of Object.entries(c.expect)) {
    if (got[k] !== v) bad.push(`${k}: 期望 ${JSON.stringify(v)} 实际 ${JSON.stringify(got[k])}`);
  }
  if (bad.length === 0) {
    pass += 1;
    console.log(`✓ ${c.name}`);
  } else {
    console.log(`✗ ${c.name}`);
    for (const b of bad) console.log(`    ${b}`);
  }
}
const total = pass + rulePass;
const all = CASES.length + RULE_CASES.length;
console.log(`\n账单解析 ${pass}/${CASES.length} · 账户规则 ${rulePass}/${RULE_CASES.length} · 合计 ${total}/${all}`);
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(total === all ? 0 : 1);
