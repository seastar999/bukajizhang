/**
 * 核心纯逻辑自动化测试（Accounting / Learn / Parser / Engine / AutoCore / Importers / Native JS Bundle）
 * 用法：node scripts/test-core.js  （或从仓库根目录 node app/scripts/test-core.js）
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { createRequire } = require('module');

const APP_ROOT = path.resolve(__dirname, '..');
const appRequire = createRequire(path.join(APP_ROOT, 'package.json'));
const esbuild = appRequire('esbuild');

// 把 TS 模块用 esbuild 在内存中编译成 CommonJS，并桩掉 React Native 原生依赖
const moduleCache = new Map();

function loadTsModule(relPath) {
  const fullPath = path.join(APP_ROOT, relPath);
  if (moduleCache.has(fullPath)) return moduleCache.get(fullPath);

  const built = esbuild.buildSync({
    entryPoints: [fullPath],
    bundle: true,
    format: 'cjs',
    platform: 'node',
    target: 'es2020',
    write: false,
    logLevel: 'silent',
    external: [
      'react',
      'react-native',
      'expo-clipboard',
      'expo-constants',
      'expo-file-system',
      'expo-file-system/legacy',
      'expo-linking',
      '@react-native-async-storage/async-storage',
      'xlsx',
      'llama.rn',
      'react-native-svg',
    ],
  });

  const code = built.outputFiles[0].text;
  const mod = { exports: {} };

  const mocks = {
    react: {
      createContext: (def) => ({ Provider: () => null, Consumer: () => null, _currentValue: def }),
      useContext: (ctx) => ctx?._currentValue,
      useEffect: () => {},
      useRef: (v) => ({ current: v }),
      useState: (v) => [typeof v === 'function' ? v() : v, () => {}],
      useMemo: (fn) => fn(),
      useCallback: (fn) => fn,
      createElement: () => null,
    },
    'react-native': {
      AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
      Linking: {
        getInitialURL: async () => null,
        addEventListener: () => ({ remove() {} }),
      },
      Platform: { OS: 'ios', select: (o) => o.ios ?? o.default },
      useColorScheme: () => 'light',
    },
    'expo-clipboard': {
      getStringAsync: async () => '',
    },
    'expo-constants': {
      default: { expoConfig: { extra: {} } },
    },
    'expo-file-system': {
      documentDirectory: 'file:///var/mobile/Containers/Data/Application/NEW-UUID/Documents/',
      makeDirectoryAsync: async () => {},
      copyAsync: async () => {},
      readAsStringAsync: async () => '',
      writeAsStringAsync: async () => {},
      getInfoAsync: async () => ({ exists: false }),
      EncodingType: { Base64: 'base64' },
    },
    'expo-file-system/legacy': {
      documentDirectory: 'file:///var/mobile/Containers/Data/Application/NEW-UUID/Documents/',
      makeDirectoryAsync: async () => {},
      copyAsync: async () => {},
      readAsStringAsync: async () => '',
      writeAsStringAsync: async () => {},
      getInfoAsync: async () => ({ exists: false }),
      EncodingType: { Base64: 'base64' },
    },
    'expo-linking': {
      getInitialURL: async () => null,
      addEventListener: () => ({ remove() {} }),
    },
    '@react-native-async-storage/async-storage': {
      default: {
        getItem: async () => null,
        setItem: async () => {},
        removeItem: async () => {},
      },
    },
    'llama.rn': {
      initLlama: async () => {
        throw new Error('mocked llama.rn in node test');
      },
    },
    'react-native-svg': {
      default: 'Svg',
      Circle: 'Circle',
      Defs: 'Defs',
      G: 'G',
      LinearGradient: 'LinearGradient',
      Path: 'Path',
      Rect: 'Rect',
      Stop: 'Stop',
      Text: 'Text',
    },
  };

  function customRequire(id) {
    if (Object.prototype.hasOwnProperty.call(mocks, id)) {
      return mocks[id];
    }
    return appRequire(id);
  }

  const fn = new Function('exports', 'require', 'module', '__filename', '__dirname', code);
  fn(mod.exports, customRequire, mod, fullPath, path.dirname(fullPath));
  moduleCache.set(fullPath, mod.exports);
  return mod.exports;
}

let passed = 0;
let failed = 0;
const asyncTests = [];

function test(name, fn) {
  try {
    fn();
    passed++;
  } catch (err) {
    failed++;
    console.error(`FAIL: ${name}`);
    console.error(err && err.stack ? err.stack : err);
  }
}

function testAsync(name, fn) {
  asyncTests.push({ name, fn });
}

// ---------- 加载被测模块 ----------
const ledger = loadTsModule('src/domain/ledger.ts');
const theme = loadTsModule('src/theme.ts');
const learn = loadTsModule('src/learn.ts');
const parser = loadTsModule('src/parser.ts');
const engine = loadTsModule('src/engine.ts');
const segment = loadTsModule('src/segment.ts');
const autoCore = loadTsModule('src/autoCore.ts');
const autoEntry = loadTsModule('src/autoEntry.ts');
const importers = loadTsModule('src/importers.ts');
const localImages = loadTsModule('src/localImages.ts');
const parseRules = loadTsModule('src/parseRules.ts');
const localLlm = loadTsModule('src/ai/localLlm.ts');

// ---------- 1. domain/ledger.ts ----------
test('ledger: roundMoney & sanitizePositiveAmount handle IEEE-754 precision and invalid input', () => {
  assert.strictEqual(ledger.roundMoney(0.1 + 0.2), 0.3);
  assert.strictEqual(ledger.roundMoney(19.995), 20);
  assert.strictEqual(ledger.roundMoney(-0.001), 0);
  assert.strictEqual(ledger.sanitizePositiveAmount(12.345), 12.35);
  assert.strictEqual(ledger.sanitizePositiveAmount(-5), null);
  assert.strictEqual(ledger.sanitizePositiveAmount(0), null);
  assert.strictEqual(ledger.sanitizePositiveAmount(NaN), null);
  assert.strictEqual(ledger.sanitizePositiveAmount(Infinity), null);
});

test('ledger: transferAccountDelta handles asset/liability combinations symmetrically', () => {
  // 资产 -> 负债（还款）：资产减少(-200)，负债减少(-200)
  assert.strictEqual(ledger.transferAccountDelta('asset', 'from', 200), -200);
  assert.strictEqual(ledger.transferAccountDelta('liability', 'to', 200), -200);
  // 负债 -> 资产（取现/借款）：负债增加(+200)，资产增加(+200)
  assert.strictEqual(ledger.transferAccountDelta('liability', 'from', 200), 200);
  assert.strictEqual(ledger.transferAccountDelta('asset', 'to', 200), 200);
  // 资产 -> 资产
  assert.strictEqual(ledger.transferAccountDelta('asset', 'from', 150), -150);
  assert.strictEqual(ledger.transferAccountDelta('asset', 'to', 150), 150);
  // 负债 -> 负债（倒卡代还）
  assert.strictEqual(ledger.transferAccountDelta('liability', 'from', 150), 150);
  assert.strictEqual(ledger.transferAccountDelta('liability', 'to', 150), -150);
});

test('ledger: applyTxnDelta and applyTxnsDeltaBatch preserve exact balances over add/remove', () => {
  const initial = [
    { id: 'cash', name: '现金', kind: 'asset', group: 'cash', icon: 'cash', sortIndex: 0, balance: 1000 },
    { id: 'cc', name: '招行信用卡', kind: 'liability', group: 'bank', icon: 'card', sortIndex: 1, balance: 500 },
  ];
  const txns = [
    { id: 't1', amount: 12.34, direction: 'expense', accountId: 'cash' },
    { id: 't2', amount: 88.66, direction: 'expense', accountId: 'cc' },
    { id: 't3', amount: 200, direction: 'transfer', accountId: 'cash', toAccountId: 'cc' },
    { id: 't4', amount: 50, direction: 'income', accountId: 'cash' },
  ];

  const afterAdd = ledger.applyTxnsDeltaBatch(initial, txns, 1);
  assert.strictEqual(afterAdd.find((a) => a.id === 'cash').balance, 837.66);
  assert.strictEqual(afterAdd.find((a) => a.id === 'cc').balance, 388.66);

  const afterRevert = ledger.applyTxnsDeltaBatch(afterAdd, txns, -1);
  assert.strictEqual(afterRevert.find((a) => a.id === 'cash').balance, 1000);
  assert.strictEqual(afterRevert.find((a) => a.id === 'cc').balance, 500);
});

// ---------- 2. theme.ts ----------
test('theme: moneySymbolSigned avoids -¥0.00 on near-zero negative floats', () => {
  assert.strictEqual(theme.moneySymbolSigned(-0.001), '¥0.00');
  assert.strictEqual(theme.moneySymbolSigned(NaN), '¥0.00');
  assert.strictEqual(theme.moneySymbolSigned(12.34), '¥12.34');
  assert.strictEqual(theme.moneySymbolSigned(-12.345), '-¥12.35');
});

// ---------- 3. learn.ts ----------
test('learn: proposeFromCorrection uses rawText/merchant and skips mismatched field rule kinds', () => {
  const txnAcc = {
    id: 't1',
    amount: 35,
    direction: 'expense',
    merchant: 'Starbucks',
    rawText: '付款方式 工银储蓄卡(1234)\nStarbucks -35.00',
    categoryId: 'c_food',
    accountId: 'a_icbc',
    matchedRuleId: 'r_cat',
    date: Date.now(),
    status: 'confirmed',
  };
  const txnCat = {
    id: 't2',
    amount: 28,
    direction: 'expense',
    merchant: 'Starbucks',
    rawText: '付款方式 招商银行\nStarbucks -28.00',
    categoryId: 'c_coffee',
    accountId: 'a_cmb',
    matchedRuleId: 'r_cat',
    date: Date.now(),
    status: 'confirmed',
  };
  const state = {
    rules: [
      { id: 'r_cat', kind: 'category', keyword: '星巴克', targetId: 'c_food', priority: 1, enabled: true, provenance: 'user' },
      { id: 'r_acc', kind: 'account', keyword: '招行', targetId: 'a_cmb', priority: 1, enabled: true, provenance: 'user' },
    ],
    proposals: [],
    categories: [
      { id: 'c_food', name: '餐饮', kind: 'expense', icon: 'cafe', color: '#000', keywords: ['星巴克'], sortIndex: 0, enabled: true },
      { id: 'c_coffee', name: '咖啡', kind: 'expense', icon: 'cafe', color: '#000', keywords: [], sortIndex: 1, enabled: true },
    ],
    accounts: [
      { id: 'a_cmb', name: '招商银行', kind: 'asset', group: 'bank', icon: 'card', sortIndex: 0, balance: 0 },
      { id: 'a_icbc', name: '工商银行', kind: 'asset', group: 'bank', icon: 'card', sortIndex: 1, balance: 0 },
    ],
    txns: [txnAcc, txnCat],
    budgets: {},
  };

  // 修改账户时不应受 category 规则 id 干扰，并能从 rawText 提取关键词
  const pAcc = learn.proposeFromCorrection(state, {
    txn: txnAcc,
    field: 'account',
    targetId: 'a_icbc',
    matchedRuleId: 'r_cat',
  });
  assert.strictEqual(pAcc.ok, true);
  assert.strictEqual(pAcc.proposal.kind, 'account');
  assert.strictEqual(pAcc.proposal.targetId, 'a_icbc');
  assert.strictEqual(pAcc.proposal.ruleId, undefined);
  assert.ok(pAcc.proposal.keyword, 'expected non-empty keyword');

  // 修改分类时可提取商户关键词
  const pCat = learn.proposeFromCorrection(state, {
    txn: txnCat,
    field: 'category',
    targetId: 'c_coffee',
    matchedRuleId: 'r_cat',
  });
  assert.strictEqual(pCat.ok, true);
  assert.strictEqual(pCat.proposal.kind, 'category');
  assert.strictEqual(pCat.proposal.targetId, 'c_coffee');
});

test('learn: reclassifyWithRule skips transfers, respects categoryKind, preserves pending on account-only', () => {
  const txns = [
    { id: 't1', amount: 50, direction: 'expense', merchant: '星巴克', rawText: '星巴克 招行', status: 'pending', date: 1000 },
    { id: 't2', amount: 100, direction: 'income', merchant: '星巴克退款', rawText: '星巴克退款', status: 'pending', date: 2000 },
    { id: 't3', amount: 300, direction: 'transfer', merchant: '星巴克储值卡转入', rawText: '星巴克 招行', accountId: 'a1', toAccountId: 'a2', status: 'confirmed', date: 3000 },
  ];

  // 支出分类规则不能改收入和转账
  const catRule = { id: 'r1', kind: 'category', keyword: '星巴克', targetId: 'c_coffee', priority: 1, enabled: true, provenance: 'user' };
  const resCat = learn.reclassifyWithRule(txns, catRule, { categoryKind: 'expense' });
  assert.strictEqual(resCat.changed, 1);
  assert.strictEqual(resCat.txns[0].categoryId, 'c_coffee');
  assert.strictEqual(resCat.txns[0].status, 'auto');
  assert.strictEqual(resCat.txns[1].categoryId, undefined);
  assert.strictEqual(resCat.txns[2].categoryId, undefined);

  // 仅命中账户规则且尚未分类时保留 pending 状态，并记录 account 变动
  const accRule = { id: 'r2', kind: 'account', keyword: '招行', targetId: 'a_cmb', priority: 1, enabled: true, provenance: 'user' };
  const resAcc = learn.reclassifyWithRule(txns, accRule);
  assert.strictEqual(resAcc.changed, 1);
  assert.strictEqual(resAcc.txns[0].accountId, 'a_cmb');
  assert.strictEqual(resAcc.txns[0].status, 'pending');
  assert.strictEqual(resAcc.movedAccountTxns.length, 1);
  assert.strictEqual(resAcc.movedAccountTxns[0].before.accountId, undefined);
  assert.strictEqual(resAcc.movedAccountTxns[0].after.accountId, 'a_cmb');
});

// ---------- 4. parser.ts / engine.ts / segment.ts ----------
const sampleCats = [
  { id: 'cat_food', name: '餐饮', kind: 'expense', icon: 'restaurant', color: '#FF9500', keywords: ['瑞幸', '星巴克', '外卖'], sortIndex: 0, enabled: true },
  { id: 'cat_comm', name: '交通', kind: 'expense', icon: 'car', color: '#007AFF', keywords: ['地铁', '打车'], sortIndex: 1, enabled: true },
  { id: 'cat_sal', name: '工资', kind: 'income', icon: 'wallet', color: '#34C759', keywords: ['工资', '薪资'], sortIndex: 2, enabled: true },
];
const sampleAccounts = [
  { id: 'acc_yeb', name: '余额宝', kind: 'asset', group: 'alipay', icon: 'logo-alipay', sortIndex: 0, balance: 1000 },
  { id: 'acc_ysf', name: '云闪付', kind: 'asset', group: 'bank', icon: 'card', sortIndex: 1, balance: 500 },
  { id: 'acc_mt', name: '美团月付', kind: 'liability', group: 'meituan', icon: 'card', sortIndex: 2, balance: 0 },
  { id: 'acc_cmb', name: '招商银行', cardTail: '8842', kind: 'asset', group: 'bank', icon: 'card', sortIndex: 3, balance: 2000 },
];

test('parser: thousands separators, ￥ width normalization, 余额宝 noise guard, pay-method accounts', () => {
  const r1 = parser.parseSentence('瑞幸咖啡\n￥1,234.56\n付款方式 余额宝', sampleCats, sampleAccounts);
  assert.strictEqual(r1.amount, 1234.56);
  assert.strictEqual(r1.account?.id, 'acc_yeb');

  const r2 = parser.parseSentence('账户余额 5000.00\n瑞幸咖啡 -18.50', sampleCats, sampleAccounts);
  assert.strictEqual(r2.amount, 18.5);

  const r3 = parser.parseSentence('永辉超市 -42.00\n付款方式 云闪付', sampleCats, sampleAccounts);
  assert.strictEqual(r3.account?.id, 'acc_ysf');

  const r4 = parser.parseSentence('美团外卖 -29.90\n付款方式 美团月付', sampleCats, sampleAccounts);
  assert.strictEqual(r4.account?.id, 'acc_mt');
});

test('parser: extractBillDate rejects invalid Feb 31, rolls back future Dec date, parses 今天下午', () => {
  const dInvalid = parser.parseSentence('账单 2026-02-31 -10.00', sampleCats, sampleAccounts);
  if (dInvalid.date) {
    const dt = new Date(dInvalid.date);
    assert.ok(!(dt.getFullYear() === 2026 && dt.getMonth() === 2 && dt.getDate() === 3));
  }

  const janNow = new Date(2026, 0, 5, 12, 0, 0).getTime();
  const resAuto = autoCore.analyzeAutoText('星巴克 -32.00\n12月28日 14:20', [], sampleCats, sampleAccounts, janNow);
  assert.strictEqual(resAuto.ok, true);
  const parsedDt = new Date(resAuto.date);
  assert.strictEqual(parsedDt.getFullYear(), 2025);
  assert.strictEqual(parsedDt.getMonth(), 11);
  assert.strictEqual(parsedDt.getDate(), 28);

  const rToday = parser.parseSentence('瑞幸咖啡 -16.00\n今天\n下午2:31', sampleCats, sampleAccounts);
  assert.ok(rToday.date, 'expected Today PM date parsed');
  assert.strictEqual(new Date(rToday.date).getHours(), 14);
  assert.strictEqual(new Date(rToday.date).getMinutes(), 31);
});

test('engine & segment: ASCII word boundary, fuzzy CJK length guard, mixed CJK+ASCII terms', () => {
  assert.strictEqual(engine.matchesKeyword('AirPods Pro', 'AI'), false);
  assert.strictEqual(engine.matchesKeyword('OpenAI API 账单', 'AI'), false);
  assert.strictEqual(engine.matchesKeyword('AI 会员续费', 'AI'), true);
  assert.strictEqual(engine.matchesKeyword('总价 1200 元', '120'), false);
  assert.strictEqual(engine.matchesKeyword('拨打 120 急救', '120'), true);

  // fuzzyIncludes 对不足 3 字或含非中文的短词不做模糊编辑距离误匹配
  assert.strictEqual(engine.fuzzyIncludes('瑞幸咖', '瑞幸'), false);
  assert.strictEqual(engine.fuzzyIncludes('永辉生鲜越市', '永辉生鲜超市'), true);

  // 分词保留混合词
  const tokens = segment.segmentText('在85度C和B站消费', ['85度C', 'B站']);
  assert.ok(tokens.includes('85度C'), `tokens=${tokens.join(',')}`);
  assert.ok(tokens.includes('B站'), `tokens=${tokens.join(',')}`);
});

// ---------- 5. autoCore / autoEntry / native generated auto-engine.js ----------
test('autoEntry & autoCore: parseAutoUrl preserves + and extracts clipboard/text URLs; analyzeAutoText populates matchedRuleId', () => {
  const parsed = autoEntry.parseAutoUrl('bukajizhang://auto/clipboard?text=85%E5%BA%A6C+Latte+-25');
  assert.strictEqual(parsed, '85度C+Latte+-25');

  const clipOnly = autoEntry.parseAutoUrl('bukajizhang://auto/clipboard');
  assert.strictEqual(clipOnly, undefined);

  const rules = [
    { id: 'r_coffee', kind: 'category', keyword: '瑞幸咖啡', targetId: 'cat_food', priority: 1, enabled: true, provenance: 'user' },
  ];
  const res = autoCore.analyzeAutoText('瑞幸咖啡 -19.90\n尾号8842', rules, sampleCats, sampleAccounts, Date.now());
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.amount, 19.9);
  assert.strictEqual(res.categoryId, 'cat_food');
  assert.strictEqual(res.accountId, 'acc_cmb');
  assert.strictEqual(res.matchedRuleId, 'r_coffee');
});

test('native/generated/auto-engine.js: executes inside clean JSCore-like vm sandbox', () => {
  const bundlePath = path.join(APP_ROOT, 'native', 'generated', 'auto-engine.js');
  const code = fs.readFileSync(bundlePath, 'utf8');
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);

  assert.strictEqual(typeof sandbox.classifyAutoText, 'function');
  const rules = [
    { id: 'r_luckin', kind: 'category', keyword: '瑞幸咖啡', targetId: 'cat_food', priority: 1, enabled: true, provenance: 'user' },
  ];
  const raw = sandbox.classifyAutoText(
    '瑞幸咖啡\n-15.80\n付款方式 余额宝',
    JSON.stringify(rules),
    JSON.stringify(sampleCats),
    JSON.stringify(sampleAccounts),
    Date.now()
  );
  const out = JSON.parse(raw);
  assert.strictEqual(out.ok, true, out.message ?? out.reason);
  assert.strictEqual(out.amount, 15.8);
  assert.strictEqual(out.categoryId, 'cat_food');
  assert.strictEqual(out.accountId, 'acc_yeb');
  assert.strictEqual(out.matchedRuleId, 'r_luckin');
});

// ---------- 6. importers.ts ----------
test('importers: BOM + RFC 4180 multiline CSV + status skip + 不计收支 transfer + escapeCsvCell', () => {
  const csv =
    '\uFEFF交易时间,交易类型,交易对方,商品说明,收/支,金额(元),支付方式,当前状态\n' +
    '2026-03-10 12:30:00,商户消费,瑞幸咖啡,"生椰拿铁\n加浓",支出,¥18.50,余额宝,支付成功\n' +
    '2026-03-10 13:00:00,商户消费,麦当劳,汉堡,支出,25.00,余额宝,已全额退款\n' +
    '2026-03-10 14:00:00,零钱通转入,余额宝,理财转入,不计收支,100.00,余额宝,支付成功\n';

  const rows = importers.parseCsv(csv);
  const txns = importers.toTxns(rows, sampleCats, sampleAccounts, []);
  assert.strictEqual(txns.length, 2);
  assert.strictEqual(txns[0].merchant, '瑞幸咖啡');
  assert.ok(txns[0].note.includes('生椰拿铁'), `note=${txns[0].note}`);
  assert.strictEqual(txns[0].amount, 18.5);
  assert.strictEqual(txns[0].accountId, 'acc_yeb');
  assert.strictEqual(txns[1].direction, 'transfer');
  assert.strictEqual(txns[1].amount, 100);
  assert.strictEqual(txns[1].accountId, undefined);

  // CSV 公式注入防护
  assert.strictEqual(importers.escapeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.strictEqual(importers.escapeCsvCell('a,b'), '"a,b"');
  assert.strictEqual(importers.escapeCsvCell('普通商户'), '普通商户');
});

test('importers: parseRuleBundle and remapRuleBundle validate and remap IDs by name', () => {
  const json = JSON.stringify({
    version: 1,
    rules: [
      { id: 'old_r1', kind: 'category', keyword: '咖啡', targetId: 'old_c1', priority: 1, enabled: true },
      { id: 'old_r2', kind: 'account', keyword: '宝', targetId: 'old_a1', targetName: '余额宝', priority: 1, enabled: true },
      { id: 'old_r3', kind: 'account', keyword: '余额宝', targetName: '余额宝', priority: 1, enabled: true },
    ],
    categories: [{ id: 'old_c1', name: '餐饮', kind: 'expense' }],
  });

  const bundle = importers.parseRuleBundle(json);
  assert.ok(bundle);
  const remapped = importers.remapRuleBundle(bundle, sampleCats, sampleAccounts);
  assert.strictEqual(remapped[0].targetId, 'cat_food');
  assert.strictEqual(remapped[1].targetId, 'acc_yeb');
  assert.strictEqual(remapped[2].targetId, 'acc_yeb');
  assert.strictEqual(importers.parseRuleBundle('{"version":1}'), null);
});

// ---------- 7. 跨模块健壮性回归 ----------
test('autoCore & parser: short phrases work, comma-decimal parses accurately, disabled categories skipped', () => {
  const shortRes = autoCore.analyzeAutoText('午饭 25', [], sampleCats, sampleAccounts, Date.now());
  assert.strictEqual(shortRes.ok, true);
  assert.strictEqual(shortRes.amount, 25);

  const catsWithDisabled = [
    ...sampleCats,
    { id: 'cat_off', name: '停用测试', kind: 'expense', icon: 'help', color: '#888', keywords: ['咖啡'], sortIndex: 9, enabled: false },
  ];
  const commaRes = parser.parseSentence('咖啡 -9,42', catsWithDisabled, sampleAccounts);
  assert.strictEqual(commaRes.amount, 9.42);
  assert.notStrictEqual(commaRes.category?.id, 'cat_off');
});

test('importers: parenthesized negatives parse and empty-category transfers get 转账 category without single-side balance corruption', () => {
  const catsWithTransfer = [
    ...sampleCats,
    { id: 'cat_tr', name: '转账', kind: 'expense', icon: 'swap', color: '#4D96FF', keywords: [], sortIndex: 10, enabled: true },
  ];
  const csv =
    '交易时间,交易对方,商品说明,收/支,金额(元),支付方式\n' +
    '2026-03-11 09:00:00,午餐便当,测试支出,, (50.00),余额宝\n' +
    '2026-03-11 10:00:00,理财助手,零钱通转入,不计收支,200.00,余额宝\n';
  const rows = importers.parseCsv(csv);
  assert.strictEqual(rows.length, 2);
  assert.strictEqual(rows[0].amount, 50);
  assert.strictEqual(rows[0].direction, 'expense');
  assert.strictEqual(rows[1].direction, 'transfer');

  const txns = importers.toTxns(rows, catsWithTransfer, sampleAccounts, []);
  assert.strictEqual(txns[1].categoryId, 'cat_tr');
  assert.strictEqual(txns[1].status, 'auto');
  assert.strictEqual(txns[1].accountId, undefined);
  assert.ok(txns[1].note.includes('余额宝'));
});

test('engine & learn: replay/statScore/reclassify isolate directions & ASCII boundaries; suppressedBy ignored', () => {
  const mixedTxns = [
    { id: 't1', amount: 30, direction: 'expense', merchant: '星巴克', status: 'confirmed', categoryId: 'cat_food', date: 1000 },
    { id: 't2', amount: 30, direction: 'income', merchant: '星巴克退款', status: 'confirmed', categoryId: 'cat_sal', date: 2000 },
    { id: 't3', amount: 50, direction: 'expense', merchant: 'AirPods Pro', status: 'pending', date: 3000 },
    { id: 't4', amount: 15, direction: 'expense', merchant: 'AI 助手', status: 'pending', date: 4000 },
  ];

  // 确认过的收入"星巴克退款"不应算作支出规则的 newlyWrong
  const rp = engine.replay('星巴克', 'cat_food', mixedTxns, 'expense');
  assert.strictEqual(rp.affected, 1);
  assert.strictEqual(rp.newlyCorrect, 1);
  assert.strictEqual(rp.newlyWrong, 0);

  const st = engine.statScore('星巴克', 'cat_food', mixedTxns, 'expense');
  assert.strictEqual(st.hits, 1);
  assert.strictEqual(st.precision, 1);

  // exactIncludesKeyword 边界 + matchedRuleId 传递
  const recls = learn.reclassifyWithRule(
    mixedTxns,
    { id: 'r_ai', kind: 'category', keyword: 'AI', targetId: 'cat_food' },
    { categoryKind: 'expense' }
  );
  assert.strictEqual(recls.changed, 1);
  assert.strictEqual(recls.txns[2].categoryId, undefined);
  assert.strictEqual(recls.txns[3].categoryId, 'cat_food');
  assert.strictEqual(recls.txns[3].matchedRuleId, 'r_ai');

  // suppressedBy 的种子停用规则不应压制同文本的启用短词或模糊匹配
  const cls = engine.classify(
    { merchant: '大学 周边', direction: 'expense' },
    [
      { id: 'r_seed_sup', kind: 'category', keyword: '大学', targetId: 'cat_comm', priority: 10, enabled: false, suppressedBy: 'r_user', provenance: 'seed' },
      { id: 'r_active', kind: 'category', keyword: '大学', targetId: 'cat_food', priority: 90, enabled: true, provenance: 'user' },
    ],
    sampleCats,
    sampleAccounts
  );
  assert.strictEqual(cls.categoryId, 'cat_food');
});

// ---------- 8. localImages.ts ----------
test('localImages: resolves local-image:// and rebases legacy iOS sandbox /Documents/ paths', () => {
  assert.strictEqual(
    localImages.resolveLocalImageUri('local-image://acc-123.jpg'),
    'file:///var/mobile/Containers/Data/Application/NEW-UUID/Documents/custom-images/acc-123.jpg'
  );
  assert.strictEqual(
    localImages.resolveLocalImageUri(
      'file:///var/mobile/Containers/Data/Application/OLD-UUID/Documents/custom-images/old.png'
    ),
    'file:///var/mobile/Containers/Data/Application/NEW-UUID/Documents/custom-images/old.png'
  );
  assert.strictEqual(localImages.resolveLocalImageUri('https://example.com/a.png'), 'https://example.com/a.png');
  assert.strictEqual(localImages.resolveLocalImageUri('data:image/png;base64,AAA'), 'data:image/png;base64,AAA');
  assert.strictEqual(localImages.resolveLocalImageUri(''), undefined);
});

// ---------- 9. parseRules.ts / autoEngine 6th param / localLlm.parseJsonFromLlmOutput ----------
test('parseRules: all 6 ParseRuleKinds, describeParseRule & maskSensitiveText work end-to-end', () => {
  assert.strictEqual(
    parseRules.maskSensitiveText('联系手机 13812345678 订单 2026120899887766 尾号8842 金额18.50'),
    '联系手机 [手机号] 订单 [长编号] 尾号8842 金额18.50'
  );

  const rules = [
    {
      id: 'pr_noise',
      kind: 'noise_line',
      origin: 'ai_new',
      pattern: '满减广告|推荐有奖',
      summary: '过滤满减广告行',
      enabled: true,
      hitCount: 0,
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: 'pr_amt_ex',
      kind: 'amount_extract',
      origin: 'ai_new',
      pattern: '优惠立减',
      replacement: 'exclude',
      summary: '排除优惠立减行金额',
      enabled: true,
      hitCount: 0,
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: 'pr_amt_pref',
      kind: 'amount_extract',
      origin: 'ai_evolved',
      pattern: '实付金额',
      replacement: 'prefer',
      summary: '优先识别实付金额',
      enabled: true,
      hitCount: 0,
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: 'pr_m_ext',
      kind: 'merchant_extract',
      origin: 'ai_new',
      pattern: '收款方全称',
      replacement: 'same_line',
      summary: '从收款方全称提取商户',
      enabled: true,
      hitCount: 0,
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: 'pr_m_norm',
      kind: 'merchant_normalize',
      origin: 'ai_evolved',
      pattern: '瑞幸自提店',
      replacement: '瑞幸咖啡',
      summary: '归一化瑞幸咖啡名称',
      enabled: true,
      hitCount: 0,
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: 'pr_acc',
      kind: 'account_alias',
      origin: 'ai_new',
      pattern: '招行一卡通',
      replacement: '招商银行',
      summary: '映射招行一卡通到招商银行',
      enabled: true,
      hitCount: 0,
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: 'pr_dir',
      kind: 'direction_hint',
      origin: 'ai_new',
      pattern: '现金返还',
      replacement: 'income',
      summary: '现金返还判定为收入',
      enabled: true,
      hitCount: 0,
      createdAt: 1,
      updatedAt: 1,
    },
  ];

  const billText = [
    '推荐有奖最高50.00元',
    '优惠立减 12.00',
    '实付金额 24.50',
    '收款方全称：瑞幸自提店(8801)',
    '付款账户：招行一卡通',
    '说明：现金返还活动',
  ].join('\n');

  const res = parser.parseSentence(billText, sampleCats, sampleAccounts, 'expense', Date.now(), rules);
  assert.strictEqual(res.merchant, '瑞幸咖啡');
  assert.strictEqual(res.amount, 24.5);
  assert.strictEqual(res.direction, 'income');
  assert.strictEqual(res.account?.id, 'acc_cmb');
  assert.ok(Array.isArray(res.matchedParseRuleIds) && res.matchedParseRuleIds.length >= 6);

  assert.ok(parseRules.describeParseRule({ kind: 'noise_line', pattern: '测试', summary: '' }).includes('屏蔽'));
  assert.ok(parseRules.describeParseRule({ kind: 'direction_hint', pattern: '报销', replacement: 'income', summary: '' }).includes('收入'));
});

test('parseRules: validateParseRuleInSandbox verifies fix and tracks historical regression', () => {
  const sampleRaw = '美团订单 50.00\n记账对象：星巴克臻选店\n实付 38.00';
  const hist = [
    {
      id: 'h1',
      amount: 18.5,
      direction: 'expense',
      merchant: '瑞幸咖啡',
      rawText: '瑞幸咖啡 18.50 余额宝',
      status: 'confirmed',
      date: 1000,
    },
  ];
  const runParse = (text, rules) => {
    const r = parser.parseSentence(text, sampleCats, sampleAccounts, 'expense', Date.now(), rules);
    return { merchant: r.merchant, amount: r.amount, direction: r.direction, accountName: r.account?.name };
  };

  const good = parseRules.validateParseRuleInSandbox({
    candidate: {
      kind: 'merchant_extract',
      origin: 'ai_new',
      trigger: '记账对象',
      pattern: '记账对象',
      replacement: 'same_line',
      summary: '从记账对象提取星巴克臻选店',
    },
    existingRules: [],
    rawText: sampleRaw,
    expected: { merchant: '星巴克臻选店' },
    historicalTxns: hist,
    runParse,
  });
  assert.strictEqual(good.ok, true);
  assert.strictEqual(good.after.merchant, '星巴克臻选店');
  assert.strictEqual(good.regressionChangedCount, 0);

  const ineffective = parseRules.validateParseRuleInSandbox({
    candidate: {
      kind: 'noise_line',
      origin: 'ai_new',
      trigger: '不存在的词',
      pattern: '不存在的词',
      summary: '无效测试',
    },
    existingRules: [],
    rawText: sampleRaw,
    expected: { merchant: '星巴克臻选店' },
    historicalTxns: hist,
    runParse,
  });
  assert.strictEqual(ineffective.ok, false);
});

test('autoCore & auto-engine.js: 6th parseRulesJson parameter transforms native classification output', () => {
  const pr = [
    {
      id: 'pr_vm_norm',
      kind: 'merchant_normalize',
      origin: 'ai_new',
      trigger: '瑞幸咖啡',
      pattern: '瑞幸咖啡',
      replacement: '瑞幸精品咖啡',
      summary: '统一瑞幸命名',
      enabled: true,
      hitCount: 0,
      createdAt: 1,
      updatedAt: 1,
    },
  ];
  const coreRes = autoCore.analyzeAutoText('瑞幸咖啡 -19.90 余额宝', [], sampleCats, sampleAccounts, Date.now(), pr);
  assert.strictEqual(coreRes.ok, true);
  assert.strictEqual(coreRes.merchant, '瑞幸精品咖啡');
  assert.deepStrictEqual(coreRes.matchedParseRuleIds, ['pr_vm_norm']);

  const bundlePath = path.join(APP_ROOT, 'native', 'generated', 'auto-engine.js');
  const code = fs.readFileSync(bundlePath, 'utf8');
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);

  const raw = sandbox.classifyAutoText(
    '瑞幸咖啡\n-15.80\n余额宝',
    '[]',
    JSON.stringify(sampleCats),
    JSON.stringify(sampleAccounts),
    Date.now(),
    JSON.stringify(pr)
  );
  const parsed = JSON.parse(raw);
  assert.strictEqual(parsed.ok, true);
  assert.strictEqual(parsed.merchant, '瑞幸精品咖啡');
  assert.deepStrictEqual(parsed.matchedParseRuleIds, ['pr_vm_norm']);
});

test('localLlm: parseJsonFromLlmOutput handles <think> tags, code fences, trailing commas and invalid strings', () => {
  const withThink = '<think>分析中...\n准备输出</think>\n```json\n{"kind":"noise_line","pattern":"广告",}\n```';
  const parsed = localLlm.parseJsonFromLlmOutput(withThink);
  assert.deepStrictEqual(parsed, { kind: 'noise_line', pattern: '广告' });

  const noisy = '前缀说明 {"candidates":[{"keyword":"瑞幸","reason":"高频",},]} 尾巴';
  assert.deepStrictEqual(localLlm.parseJsonFromLlmOutput(noisy), {
    candidates: [{ keyword: '瑞幸', reason: '高频' }],
  });

  assert.strictEqual(localLlm.parseJsonFromLlmOutput('完全不是JSON'), null);
  assert.strictEqual(localLlm.parseJsonFromLlmOutput(''), null);
});

// ---------- 10. 审查修复回归测试 ----------
test('learn & engine: auto/pending account correction works, rawText options kept, replayAccount counts conflicts', () => {
  const autoAccTxn = {
    id: 't_acc_auto',
    amount: 22,
    direction: 'expense',
    merchant: '美团外卖',
    rawText: '付款方式 云闪付消费\n美团外卖 -22.00',
    categoryId: 'cat_food',
    accountId: 'acc_ysf',
    date: Date.now(),
    status: 'auto',
  };
  const catRawTxn = {
    id: 't_cat_raw',
    amount: 45,
    direction: 'expense',
    merchant: '线上商城消费',
    rawText: '商品说明：真题国考资料 45.00 余额宝',
    categoryId: 'cat_food',
    accountId: 'acc_yeb',
    date: Date.now(),
    status: 'confirmed',
  };
  const conflictTxn = {
    id: 't_acc_other',
    amount: 12,
    direction: 'expense',
    merchant: '云闪付停车',
    rawText: '云闪付 -12.00',
    categoryId: 'cat_comm',
    accountId: 'acc_yeb',
    date: Date.now(),
    status: 'confirmed',
  };

  const accState = {
    rules: [],
    proposals: [],
    categories: sampleCats,
    accounts: sampleAccounts,
    txns: [autoAccTxn],
    budgets: {},
  };
  const pAcc = learn.proposeFromCorrection(accState, {
    txn: autoAccTxn,
    field: 'account',
    targetId: 'acc_ysf',
  });
  assert.strictEqual(pAcc.ok, true);
  assert.ok(pAcc.proposal.evidenceTxnIds.includes('t_acc_auto'));

  const rpAcc = engine.replayAccount('云闪付', 'acc_ysf', [
    { ...autoAccTxn, status: 'confirmed' },
    conflictTxn,
  ]);
  assert.strictEqual(rpAcc.affected, 2);
  assert.strictEqual(rpAcc.newlyCorrect, 1);
  assert.strictEqual(rpAcc.newlyWrong, 1);

  const catState = {
    rules: [],
    proposals: [],
    categories: sampleCats,
    accounts: sampleAccounts,
    txns: [catRawTxn],
    budgets: {},
  };
  const pCatRaw = learn.proposeFromCorrection(catState, {
    txn: catRawTxn,
    field: 'category',
    targetId: 'cat_food',
  });
  assert.strictEqual(pCatRaw.ok, true);
  assert.ok(
    Array.isArray(pCatRaw.proposal.options) &&
      pCatRaw.proposal.options.some((o) => o.keyword === pCatRaw.proposal.keyword)
  );
});

test('autoCore: merchant_normalize keeps parentheses, account_alias overrides tailMissing, transfer carries matchedParseRuleIds', () => {
  const rules = [
    {
      id: 'pr_paren',
      kind: 'merchant_normalize',
      origin: 'ai_new',
      pattern: '瑞幸咖啡',
      replacement: '瑞幸咖啡(统一)',
      summary: '保留括号归一化',
      enabled: true,
      hitCount: 0,
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: 'pr_alias_tail',
      kind: 'account_alias',
      origin: 'ai_new',
      pattern: '联名白金卡',
      replacement: '余额宝',
      summary: '联名白金卡关联余额宝',
      enabled: true,
      hitCount: 0,
      createdAt: 1,
      updatedAt: 1,
    },
  ];

  // 原文含未绑定尾号(9999) + 联名白金卡，account_alias 应覆盖 tailMissing 并保留 (统一)
  const res = autoCore.analyzeAutoText(
    '瑞幸咖啡 -19.90\n付款方式 联名白金卡(9999)',
    [],
    sampleCats,
    sampleAccounts,
    Date.now(),
    rules
  );
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.merchant, '瑞幸咖啡(统一)');
  assert.strictEqual(res.accountId, 'acc_yeb');
  assert.deepStrictEqual(res.matchedParseRuleIds, ['pr_paren', 'pr_alias_tail']);

  const trRule = [
    {
      id: 'pr_tr_noise',
      kind: 'noise_line',
      origin: 'ai_new',
      pattern: '活动弹窗',
      summary: '过滤活动弹窗',
      enabled: true,
      hitCount: 0,
      createdAt: 1,
      updatedAt: 1,
    },
  ];
  const trRes = autoCore.analyzeAutoText(
    '活动弹窗\n余额宝转入云闪付 200',
    [],
    sampleCats,
    sampleAccounts,
    Date.now(),
    trRule
  );
  assert.strictEqual(trRes.ok, true);
  assert.strictEqual(trRes.direction, 'transfer');
  assert.deepStrictEqual(trRes.matchedParseRuleIds, ['pr_tr_noise']);
});

test('parseRules: validateParseRuleInSandbox supports replacesRuleId and detects accountName historical regressions', () => {
  const oldRule = {
    id: 'pr_old_acc',
    kind: 'account_alias',
    origin: 'ai_new',
    trigger: '专属卡',
    pattern: '专属卡',
    replacement: '云闪付',
    summary: '旧规则',
    enabled: true,
    hitCount: 0,
    createdAt: 1,
    updatedAt: 1,
  };
  const sampleRaw = '星巴克 -30.00\n付款方式 专属卡';
  const hist = [
    {
      id: 'h_acc_1',
      amount: 15,
      direction: 'expense',
      merchant: '麦当劳',
      rawText: '麦当劳 -15.00\n付款方式 招行卡片',
      status: 'confirmed',
      date: 1000,
    },
  ];
  const runParse = (text, rules) => {
    const r = parser.parseSentence(text, sampleCats, sampleAccounts, 'expense', Date.now(), rules);
    return { merchant: r.merchant, amount: r.amount, direction: r.direction, accountName: r.account?.name };
  };

  // replacesRuleId 替换旧规则时可把 专属卡 从 云闪付 改成 余额宝
  const evolved = parseRules.validateParseRuleInSandbox({
    candidate: {
      kind: 'account_alias',
      origin: 'ai_evolved',
      trigger: '专属卡',
      pattern: '专属卡',
      replacement: '余额宝',
      summary: '升级规则：专属卡映射到余额宝',
      replacesRuleId: 'pr_old_acc',
    },
    existingRules: [oldRule],
    rawText: sampleRaw,
    expected: { accountName: '余额宝' },
    historicalTxns: hist,
    runParse,
  });
  assert.strictEqual(evolved.ok, true);
  assert.strictEqual(evolved.after.accountName, '余额宝');
  assert.strictEqual(evolved.regressionChangedCount, 0);

  // 宽泛规则导致历史账户识别变化，应计入 regressionChangedCount
  const broad = parseRules.validateParseRuleInSandbox({
    candidate: {
      kind: 'account_alias',
      origin: 'ai_new',
      pattern: '专属卡|招行卡片',
      replacement: '余额宝',
      summary: '宽泛映射测试',
    },
    existingRules: [],
    rawText: sampleRaw,
    expected: { accountName: '余额宝' },
    historicalTxns: hist,
    runParse,
  });
  assert.strictEqual(broad.ok, true);
  assert.strictEqual(broad.regressionChangedCount, 1);
});

test('learn: account correction respects ASCII word boundaries when counting historical conflicts', () => {
  const txns = [
    {
      id: 't_cmb_card',
      amount: 88,
      direction: 'expense',
      merchant: 'CMB 咖啡',
      rawText: '付款方式 CMB -88.00',
      accountId: 'acc_cmb',
      categoryId: 'cat_food',
      date: Date.now(),
      status: 'confirmed',
    },
    {
      id: 't_other_icbc',
      amount: 50,
      direction: 'expense',
      merchant: 'ICBCMB Store',
      rawText: '付款方式 ICBCMB -50.00',
      accountId: 'acc_yeb',
      categoryId: 'cat_food',
      date: Date.now(),
      status: 'confirmed',
    },
  ];
  const st = {
    rules: [],
    proposals: [],
    categories: sampleCats,
    accounts: sampleAccounts,
    txns,
    budgets: {},
  };
  const p = learn.proposeFromCorrection(st, {
    txn: txns[0],
    field: 'account',
    targetId: 'acc_cmb',
  });
  assert.strictEqual(p.ok, true);
  assert.strictEqual(p.proposal.keyword, 'CMB');
  assert.strictEqual(p.proposal.newlyWrong, 0);
});

// ---------- 11. 真实复杂账单（红果短剧/海南今日头条科技）前置 direction_hint + time_extract ----------
test('parseRules & autoCore: real Hongguo bill trace + pre-stage direction_hint + time_extract end-to-end', () => {
  const realBill = [
    '4:11',
    '海南今日头条科技有限公司',
    '+ ·1.00',
    '余额¥5,54',
    '交易卡号',
    '一卡通6214********8842',
    '交易时间',
    '2026-12-08 14:25:52',
    '付款账号',
    '61***********33',
    '付款银行',
    '中国银联成员机构',
    '交易摘要',
    '红果短剧，边看边赚钱',
    '银行交易类型',
    '银联代付',
    '分类',
    '国他人转入＞',
  ].join('\n');

  // ① 新版内置 5 步管线已原生兼容红果短剧（+ ·1.00 + 银联代付 + 国他人转入＞），无需规则即直接识为 income
  const nativeGood = parser.parseSentence(realBill, sampleCats, sampleAccounts, 'expense', Date.now(), []);
  assert.strictEqual(nativeGood.direction, 'income');
  assert.strictEqual(nativeGood.amount, 1);
  assert.strictEqual(nativeGood.account?.name, '招商银行');
  assert.ok(nativeGood.merchant.includes('海南今日头条'));

  // ② 对尚无内置豁免词、无符号金额的「转入」错单：验证前置 direction_hint + 诊断轨迹
  const fallbackBill = [
    '4:11',
    '星耀科技有限公司',
    '1.00',
    '余额¥5,54',
    '交易卡号',
    '一卡通6214********8842',
    '交易时间',
    '2026-12-08 14:25:52',
    '交易摘要',
    '创作激励转入银行卡',
    '银行交易类型',
    '渠道结算',
    '分类',
    '国他人转入＞',
  ].join('\n');

  const before = parser.parseSentence(fallbackBill, sampleCats, sampleAccounts, 'expense', Date.now(), []);
  assert.strictEqual(before.direction, 'transfer');
  assert.strictEqual(before.merchant, '转账');
  assert.ok(Array.isArray(before.trace) && before.trace.some((line) => line.includes('transfer')));

  // ③ 前置 direction_hint（渠道结算 -> income）阻止误进 transfer 分支
  const dirRule = {
    id: 'pr_hg_dir',
    kind: 'direction_hint',
    origin: 'ai_new',
    trigger: '渠道结算',
    pattern: '渠道结算',
    replacement: 'income',
    summary: '渠道结算入账判定为收入',
    enabled: true,
    hitCount: 0,
    createdAt: 1,
    updatedAt: 1,
  };

  const sandbox = parseRules.validateParseRuleInSandbox({
    candidate: dirRule,
    existingRules: [],
    rawText: fallbackBill,
    expected: {
      merchant: '星耀科技',
      amount: 1,
      direction: 'income',
      accountName: '招商银行',
    },
    historicalTxns: [
      {
        id: 'h_normal',
        amount: 25,
        direction: 'expense',
        merchant: '瑞幸咖啡',
        rawText: '瑞幸咖啡 -25.00 余额宝',
        status: 'confirmed',
        date: 1000,
      },
    ],
    runParse: (text, rules) => {
      const a = autoCore.analyzeAutoText(text, [], sampleCats, sampleAccounts, Date.now(), rules);
      return a.ok
        ? {
            merchant: a.merchant,
            amount: a.amount,
            direction: a.direction,
            accountName: a.accountName,
            date: a.date,
            matchedParseRuleIds: a.matchedParseRuleIds,
          }
        : { merchant: '', amount: 0, direction: 'expense' };
    },
  });
  assert.strictEqual(sandbox.ok, true, sandbox.reason);
  assert.strictEqual(sandbox.after.merchant, '星耀科技');
  assert.strictEqual(sandbox.after.direction, 'income');
  assert.strictEqual(sandbox.after.amount, 1);
  assert.strictEqual(sandbox.after.accountName, '招商银行');
  assert.strictEqual(sandbox.regressionChangedCount, 0);

  // ③ time_extract 规则在原生 auto-engine.js 沙盒内同步生效
  const timeBill = '滴滴出行 -18.00\n创建时间 2026-12-01 09:00:00\n乘车确认时间 2026-12-05 21:40:00';
  const timeRule = {
    id: 'pr_time_ext',
    kind: 'time_extract',
    origin: 'ai_new',
    trigger: '乘车确认时间',
    pattern: '乘车确认时间',
    replacement: 'same_line',
    summary: '优先从乘车确认时间提取日期',
    enabled: true,
    hitCount: 0,
    createdAt: 1,
    updatedAt: 1,
  };

  const bundlePath = path.join(APP_ROOT, 'native', 'generated', 'auto-engine.js');
  const code = fs.readFileSync(bundlePath, 'utf8');
  const vmSandbox = {};
  vm.createContext(vmSandbox);
  vm.runInContext(code, vmSandbox);

  const rawOut = vmSandbox.classifyAutoText(
    timeBill,
    '[]',
    JSON.stringify(sampleCats),
    JSON.stringify(sampleAccounts),
    Date.now(),
    JSON.stringify([timeRule])
  );
  const parsedOut = JSON.parse(rawOut);
  assert.strictEqual(parsedOut.ok, true);
  const d = new Date(parsedOut.date);
  assert.strictEqual(d.getFullYear(), 2026);
  assert.strictEqual(d.getMonth(), 11);
  assert.strictEqual(d.getDate(), 5);
  assert.strictEqual(d.getHours(), 21);
  assert.strictEqual(d.getMinutes(), 40);
  assert.deepStrictEqual(parsedOut.matchedParseRuleIds, ['pr_time_ext']);
});

test('localLlm & parseRules: thinking_forced_open JSON salvage + newest-first direction_hint precedence', () => {
  // 模板强制打开 <think> 时输出可能没有开标签，且思考内含伪JSON {foo:bar}
  const forcedOpen =
    '我先尝试分析：比如 {"bad": 123}\n但其实应该按银联代付识别。</think>\n{"rules":[{"kind":"direction_hint","pattern":"银联代付","replacement":"income"}]}';
  const extracted = localLlm.parseJsonFromLlmOutput(forcedOpen);
  assert.deepStrictEqual(extracted, {
    rules: [{ kind: 'direction_hint', pattern: '银联代付', replacement: 'income' }],
  });

  // 两条冲突的 direction_hint：数组越靠前（越新进化）的必须优先生效，不能被后面旧规则覆盖
  const newerRule = {
    id: 'pr_new_dir',
    kind: 'direction_hint',
    origin: 'ai_evolved',
    trigger: '银联代付',
    pattern: '银联代付',
    replacement: 'income',
    summary: '新规则：银联代付为收入',
    enabled: true,
    hitCount: 0,
    createdAt: 2,
    updatedAt: 2,
  };
  const olderRule = {
    id: 'pr_old_dir',
    kind: 'direction_hint',
    origin: 'ai_new',
    trigger: '银联代付',
    pattern: '银联代付',
    replacement: 'expense',
    summary: '旧规则：银联代付为支出',
    enabled: true,
    hitCount: 0,
    createdAt: 1,
    updatedAt: 1,
  };
  const parsed = parser.parseSentence(
    '海南今日头条科技 +1.00 银联代付',
    sampleCats,
    sampleAccounts,
    'expense',
    Date.now(),
    [newerRule, olderRule]
  );
  assert.strictEqual(parsed.direction, 'income');
  assert.deepStrictEqual(parsed.matchedParseRuleIds, ['pr_new_dir']);
});

test('parser & sandbox: structured Vision OCR layout + golden-truth bonusFixedCount vs true regressions', () => {
  // 1) BillOcrEngine 输出的结构化文本（[主标题]/[主金额] + 对齐后的标签：值）+ 前置 direction_hint
  const structuredBill = [
    '[主标题] 海南今日头条科技有限公司',
    '[主金额] + ·1.00',
    '海南今日头条科技有限公司',
    '+ ·1.00',
    '余额¥5,54',
    '交易卡号：一卡通6214********8842',
    '交易时间：2026-12-08 14:25:52',
    '付款银行：中国银联成员机构',
    '交易摘要：红果短剧，边看边赚钱',
    '银行交易类型：银联代付',
    '回他人转入＞',
  ].join('\n');

  const parsedNative = parser.parseSentence(structuredBill, sampleCats, sampleAccounts, 'expense');
  assert.strictEqual(parsedNative.amount, 1);
  assert.strictEqual(parsedNative.direction, 'income');
  assert.strictEqual(parsedNative.merchant, '海南今日头条科技有限公司');

  // 2) 沙盒黄金真值校验：顺带修好同类历史错单算 bonusFixedCount（不算误伤），改坏原本对的历史单才算 regressionChangedCount
  const runParse = (txt, pr) => {
    const s = parser.parseSentence(txt, sampleCats, sampleAccounts, 'expense', Date.now(), pr);
    return {
      merchant: s.merchant,
      amount: s.amount,
      direction: s.direction,
      accountName: s.account?.name,
      date: s.date,
      matchedParseRuleIds: s.matchedParseRuleIds,
    };
  };

  const trickyStructuredBill = [
    '[主标题] 星耀数字科技',
    '[主金额] 1.00',
    '星耀数字科技',
    '1.00',
    '余额¥5,54',
    '交易卡号：一卡通6214********8842',
    '交易时间：2026-12-08 14:25:52',
    '交易摘要：创作激励转入银行卡',
    '银行交易类型：渠道结算',
    '回他人转入＞',
  ].join('\n');

  const histTxns = [
    {
      id: 'h_fixed',
      amount: 2,
      merchant: '星耀数字科技',
      note: '',
      date: Date.now() - 86400_000,
      direction: 'income',
      status: 'confirmed',
      rawText: '[主标题] 星耀数字科技\n[主金额] 2.00\n交易摘要：创作激励转入银行卡\n银行交易类型：渠道结算\n回他人转入＞',
    },
    {
      id: 'h_normal',
      amount: 32,
      merchant: '星巴克',
      note: '',
      date: Date.now() - 3600_000,
      direction: 'expense',
      status: 'confirmed',
      rawText: '星巴克\n-32.00\n余额宝',
    },
  ];

  const narrowed = parseRules.validateParseRuleInSandbox({
    candidate: {
      kind: 'direction_hint',
      origin: 'ai_new',
      trigger: '创作激励|星耀数字',
      pattern: '渠道结算',
      replacement: 'income',
      summary: '星耀渠道结算记为收入',
    },
    existingRules: [],
    rawText: trickyStructuredBill,
    expected: { merchant: '星耀数字科技', amount: 1, direction: 'income' },
    historicalTxns: histTxns,
    accounts: sampleAccounts,
    runParse,
  });
  assert.strictEqual(narrowed.ok, true);
  assert.strictEqual(narrowed.regressionChangedCount, 0);
  assert.strictEqual(narrowed.bonusFixedCount, 1);

  const tooBroad = parseRules.validateParseRuleInSandbox({
    candidate: {
      kind: 'direction_hint',
      origin: 'ai_new',
      trigger: '',
      pattern: '余额宝|渠道结算',
      replacement: 'income',
      summary: '过宽规则导致误伤星巴克支出',
    },
    existingRules: [],
    rawText: trickyStructuredBill,
    expected: { merchant: '星耀数字科技', amount: 1, direction: 'income' },
    historicalTxns: histTxns,
    accounts: sampleAccounts,
    runParse,
  });
  assert.strictEqual(tooBroad.ok, true);
  assert.strictEqual(tooBroad.regressionChangedCount, 1);
  assert.strictEqual(tooBroad.bonusFixedCount, 1);
  assert.strictEqual(tooBroad.regressionSamples.length, 1);
  assert(tooBroad.regressionSamples[0].includes('星巴克'));
  assert.ok((tooBroad.goldenRegressionCount ?? 0) >= 1);

  // 3) 无符号 [主金额] 仍应利用邻近行“退款到账”推导出收入方向
  const unsignedRefund = [
    '[主标题] 瑞幸咖啡',
    '[主金额] 12.50',
    '瑞幸咖啡',
    '退款到账',
    '12.50',
    '余额宝',
  ].join('\n');
  const parsedRefund = parser.parseSentence(unsignedRefund, sampleCats, sampleAccounts, 'expense');
  assert.strictEqual(parsedRefund.amount, 12.5);
  assert.strictEqual(parsedRefund.direction, 'income');
  assert.strictEqual(parsedRefund.merchant, '瑞幸咖啡');

  // 4) matchedExpectedCount / totalExpectedCount 精确区分修对 2/2 vs 仅修对 1/2（避免子集裁剪误选残缺方案）
  assert.strictEqual(narrowed.matchedExpectedCount, 3);
  assert.strictEqual(narrowed.totalExpectedCount, 3);
  const partialRes = parseRules.validateParseRuleInSandbox({
    candidate: {
      kind: 'merchant_normalize',
      origin: 'ai_new',
      trigger: '瑞幸咖啡',
      pattern: '瑞幸咖啡',
      replacement: '瑞幸门店',
      summary: '只改商户名但未改金额',
    },
    existingRules: [],
    rawText: '瑞幸咖啡 -19.90 余额宝',
    expected: { merchant: '瑞幸门店', amount: 25 },
    historicalTxns: [],
    runParse,
  });
  assert.strictEqual(partialRes.ok, true);
  assert.strictEqual(partialRes.matchedExpectedCount, 1);
  assert.strictEqual(partialRes.totalExpectedCount, 2);
});

test('localLlm: parseJsonFromLlmOutput handles Hunyuan <answer> wrappers cleanly', () => {
  const hunyuanOut =
    '<think>分析银联代付记录</think>\n<answer>{"rules":[{"kind":"direction_hint","pattern":"银联代付","replacement":"income"}]}</answer>';
  assert.deepStrictEqual(localLlm.parseJsonFromLlmOutput(hunyuanOut), {
    rules: [{ kind: 'direction_hint', pattern: '银联代付', replacement: 'income' }],
  });
});

// ---------- 10. 支出种子规则体检 + 真实账单分类回归 + 升级迁移 ----------
const seedMod = loadTsModule('src/seed.ts');

test('seed.ts: 12+73 expense categories unchanged, 0 dead catSeeds, 0 dupes, 0 risky bare words', () => {
  assert.strictEqual(seedMod.SEED_VERSION, 98);
  const st = seedMod.buildSeedState();
  const expRoots = st.categories.filter((c) => c.kind === 'expense' && !c.parentId);
  const expMinors = st.categories.filter((c) => c.kind === 'expense' && !!c.parentId);

  assert.strictEqual(expRoots.length, 12, `expected 12 expense roots, got ${expRoots.length}`);
  assert.strictEqual(expMinors.length, 73, `expected 73 expense minors, got ${expMinors.length}`);

  const expectedRoots = [
    '餐饮', '购物', '交通', '住房', '休闲娱乐', '医疗健康',
    '教育', '宠物', '母婴', '资金往来', '保险理财', '其他支出',
  ];
  assert.deepStrictEqual(expRoots.map((c) => c.name), expectedRoots);

  // catSeeds 区块不得存在指向不存在分类名的死条目
  const rawSeed = fs.readFileSync(path.join(APP_ROOT, 'src/seed.ts'), 'utf8');
  const csStart = rawSeed.indexOf('const catSeeds');
  const csEnd = rawSeed.indexOf('for (const [keyword, catName', csStart);
  assert(csStart > 0 && csEnd > csStart);
  const csBlock = rawSeed.slice(csStart, csEnd);
  const allCatNames = new Set(st.categories.map((c) => c.name));
  const tupleRe = /\[\s*'([^']+)'\s*,\s*'([^']+)'\s*,\s*(\d+)\s*\]/g;
  let m;
  const deadTargets = [];
  while ((m = tupleRe.exec(csBlock))) {
    if (!allCatNames.has(m[2])) {
      deadTargets.push(`${m[1]}->${m[2]}`);
    }
  }
  assert.deepStrictEqual(deadTargets, [], `unexpected dead catSeeds: ${deadTargets.join(', ')}`);

  // 支出分类规则：0 跨类重名、0 黑名单高危裸词、priority 均在 [1, 99]
  const catById = new Map(st.categories.map((c) => [c.id, c]));
  const expCatIds = new Set(st.categories.filter((c) => c.kind === 'expense').map((c) => c.id));
  const expRules = st.rules.filter((r) => r.kind === 'category' && expCatIds.has(r.targetId));

  const seenKw = new Map();
  const dups = [];
  const blacklist = new Set([
    '充值', '缴费', '皮肤', '苹果', '洗澡', '洗护', '罐头', '冻干',
    '保养', '移动', '大学', '学院', '学校', '高校', '公园', '细小',
    '120', 'a2', 'bp',
  ]);
  const riskyHits = [];
  const badPrio = [];

  for (const r of expRules) {
    const kl = (r.keyword ?? '').toLowerCase();
    const cname = catById.get(r.targetId)?.name;
    if (seenKw.has(kl)) {
      dups.push(`${r.keyword}: ${seenKw.get(kl)} vs ${cname}`);
    } else {
      seenKw.set(kl, cname);
    }
    if (blacklist.has(kl)) {
      riskyHits.push(`${r.keyword}->${cname}`);
    }
    if (typeof r.priority !== 'number' || r.priority < 1 || r.priority > 99) {
      badPrio.push(`${r.keyword}:${r.priority}`);
    }
  }

  assert.deepStrictEqual(dups, [], `duplicate expense keywords: ${dups.join('; ')}`);
  assert.deepStrictEqual(riskyHits, [], `risky bare keywords still active: ${riskyHits.join('; ')}`);
  assert.deepStrictEqual(badPrio, [], `out-of-range priorities: ${badPrio.join('; ')}`);
});

test('seed.ts: 50+ real-bill expense classification regression cases', () => {
  const st = seedMod.buildSeedState();
  const catById = new Map(st.categories.map((c) => [c.id, c]));

  const cases = [
    // 易错陷阱防护
    ['红富士苹果5斤', undefined, '水果'],
    ['Apple Store官方旗舰店', undefined, '数码'],
    ['中国移动话费充值', undefined, '话费网费'],
    ['小区物业缴费', undefined, '物业'],
    ['皮肤管理中心', undefined, '个护服务'],
    ['王者荣耀游戏皮肤', undefined, '数字娱乐'],
    ['宠物洗澡美容', undefined, '宠物美容'],
    ['水汇洗浴中心', undefined, '线下娱乐'],
    ['泰式足疗按摩', undefined, '个护服务'],
    ['蓝山宠物冻干', undefined, '宠物食品'],
    ['汽车保养换机油', undefined, '养车'],
    ['日本旅游签证费', undefined, '旅游度假'],
    ['英国留学签证', undefined, '留学'],
    ['猫咪咖啡馆猫咖', undefined, '线下娱乐'],
    ['社区门诊输液', undefined, '门诊'],
    ['协和医院住院押金', undefined, '住院'],
    ['120急救车费用', undefined, '住院'],
    ['小区停车费', undefined, '停车'],
    ['物业停车费', undefined, '物业'],
    ['大学食堂午餐', undefined, '家常'],
    ['学校超市买纸巾', undefined, '生活用品'],
    ['图文快印打印费', undefined, '文具'],
    // 统一口径与新增高频品牌
    ['美团单车骑行', undefined, '公共交通'],
    ['哈啰单车', undefined, '公共交通'],
    ['青桔单车', undefined, '公共交通'],
    ['哈啰顺风车', undefined, '打车租车'],
    ['iCloud存储空间', undefined, '数字娱乐'],
    ['WPS超级会员', undefined, '数字娱乐'],
    ['百度网盘SVIP', undefined, '数字娱乐'],
    ['小宇宙播客会员', undefined, '数字娱乐'],
    ['GitHub Copilot月卡', undefined, 'AI'],
    ['小象超市生鲜', undefined, '生鲜'],
    ['胖东来超市', undefined, '生活用品'],
    ['MUJI无印良品', undefined, '生活用品'],
    ['迪卡侬运动', undefined, '服装鞋包'],
    ['爷爷不泡茶', undefined, '奶茶'],
    ['书亦烧仙草', undefined, '奶茶'],
    ['袁记云饺', undefined, '家常'],
    ['喜家德水饺', undefined, '家常'],
    ['绝味鸭脖', undefined, '快餐'],
    ['周黑鸭门店', undefined, '快餐'],
    ['好特卖零食', undefined, '零食'],
    ['詹记桃酥', undefined, '甜品'],
    ['野人先生冰淇淋', undefined, '冰激凌'],
    ['ETCP停车缴费', undefined, '停车'],
    ['蜜蜂停车', undefined, '停车'],
    ['蔚来换电站', undefined, '加油充电'],
    ['理想超充站', undefined, '加油充电'],
    ['特来电充电桩', undefined, '加油充电'],
    ['开迈斯充电', undefined, '加油充电'],
    ['货拉拉搬家', undefined, '运费'],
    ['京东快递寄件', undefined, '运费'],
    ['闪送同城急送', undefined, '运费'],
    ['爱尔眼科医院', undefined, '门诊'],
    ['孩子王母婴', undefined, '母婴用品'],
    ['好奇纸尿裤', undefined, '母婴用品'],
    ['万代高达模型', undefined, '收藏爱好'],
    ['贝壳找房租房', undefined, '房租'],
  ];

  const failures = [];
  for (const [merchant, note, expectedCat] of cases) {
    const res = engine.classify(
      { merchant, note, direction: 'expense' },
      st.rules,
      st.categories,
      st.accounts
    );
    const actualCat = res.categoryId ? catById.get(res.categoryId)?.name : '(none)';
    if (actualCat !== expectedCat) {
      failures.push(`${merchant}: expected "${expectedCat}", got "${actualCat}"`);
    }
  }
  assert.deepStrictEqual(failures, [], `classification mismatches:\n  ${failures.join('\n  ')}`);
});

test('store.tsx: syncSeedStateOnUpgrade cleans retired seed rules while keeping user/learned rules', () => {
  const storeMod = loadTsModule('src/store.tsx');
  const fresh = seedMod.buildSeedState();

  const findCat = (name, kind = 'expense') =>
    fresh.categories.find((c) => c.kind === kind && c.name === name);

  const digitalEnt = findCat('数字娱乐');
  const propertyCat = findCat('物业');
  const personalCare = findCat('个护服务');
  const studyAbroad = findCat('留学');
  const inpatient = findCat('住院');
  const coffee = findCat('咖啡');
  const customParent = findCat('家常');
  assert(digitalEnt && propertyCat && personalCare && studyAbroad && inpatient && coffee && customParent);

  // 模拟 v93 老用户：带已退役误伤种子规则、一条用户手动关闭的「瑞幸」种子规则、自定义规则和学习规则
  const oldCategories = fresh.categories.map((c) =>
    c.id === digitalEnt.id ? { ...c, keywords: [...c.keywords, '充值'] } : c
  );

  const oldRules = [
    ...fresh.rules.filter(
      (r) => !(r.kind === 'category' && r.targetId === coffee.id && r.keyword === '瑞幸')
    ),
    // 已退役/改迁的旧种子规则
    { id: 'old_seed_charge', kind: 'category', keyword: '充值', targetId: digitalEnt.id, priority: 70, enabled: true, provenance: 'seed', createdAt: 1 },
    { id: 'old_seed_parking', kind: 'category', keyword: '停车费', targetId: propertyCat.id, priority: 70, enabled: true, provenance: 'seed', createdAt: 1 },
    { id: 'old_seed_bath', kind: 'category', keyword: '洗浴', targetId: personalCare.id, priority: 70, enabled: true, provenance: 'seed', createdAt: 1 },
    { id: 'old_seed_visa', kind: 'category', keyword: '签证', targetId: studyAbroad.id, priority: 70, enabled: true, provenance: 'seed', createdAt: 1 },
    { id: 'old_seed_iv', kind: 'category', keyword: '输液', targetId: inpatient.id, priority: 70, enabled: true, provenance: 'seed', createdAt: 1 },
    // 用户手动关闭过的内置种子规则（无 suppressedBy）
    { id: 'old_seed_luckin_off', kind: 'category', keyword: '瑞幸', targetId: coffee.id, priority: 95, enabled: false, provenance: 'seed', createdAt: 1 },
    // 用户自定义规则 & 学习规则（即使用了「充值」也必须 100% 保留）
    { id: 'user_rule_1', kind: 'category', keyword: '充值', targetId: customParent.id, priority: 99, enabled: true, provenance: 'user', createdAt: 2 },
    { id: 'learned_rule_1', kind: 'category', keyword: '小区食堂测试', targetId: customParent.id, priority: 90, enabled: true, provenance: 'learned', createdAt: 3 },
  ];

  const oldState = {
    ...fresh,
    seedVersion: 93,
    version: 2,
    categories: oldCategories,
    rules: oldRules,
  };

  const upgraded = storeMod.syncSeedStateOnUpgrade(oldState, fresh);
  assert.strictEqual(upgraded.seedVersion, 98);

  const upCatById = new Map(upgraded.categories.map((c) => [c.id, c]));
  const hasSeedRule = (kw, targetName) =>
    upgraded.rules.some(
      (r) =>
        r.provenance === 'seed' &&
        r.kind === 'category' &&
        (r.keyword ?? '').toLowerCase() === kw.toLowerCase() &&
        upCatById.get(r.targetId)?.name === targetName
    );

  // 旧误伤/改迁种子规则已被清掉
  assert.strictEqual(hasSeedRule('充值', '数字娱乐'), false);
  assert.strictEqual(hasSeedRule('停车费', '物业'), false);
  assert.strictEqual(hasSeedRule('洗浴', '个护服务'), false);
  assert.strictEqual(hasSeedRule('签证', '留学'), false);
  assert.strictEqual(hasSeedRule('输液', '住院'), false);

  // 新/迁移后规则到位
  assert.strictEqual(hasSeedRule('洗浴', '线下娱乐'), true);
  assert.strictEqual(hasSeedRule('小象超市', '生鲜'), true);
  assert.strictEqual(hasSeedRule('ETCP', '停车'), true);
  assert.strictEqual(hasSeedRule('停车费', '停车'), true);

  // 数字娱乐的 keywords 不再残留已退役的「充值」
  const upDigital = upCatById.get(digitalEnt.id);
  assert.strictEqual(upDigital.keywords.includes('充值'), false);

  // 用户手动停用的瑞幸种子规则依然保持停用
  const luckinRules = upgraded.rules.filter(
    (r) => r.kind === 'category' && r.targetId === coffee.id && r.keyword === '瑞幸'
  );
  assert.strictEqual(luckinRules.length, 1);
  assert.strictEqual(luckinRules[0].enabled, false);

  // 用户自定义规则与学习规则 100% 保留
  assert(upgraded.rules.some((r) => r.id === 'user_rule_1' && r.enabled === true));
  assert(upgraded.rules.some((r) => r.id === 'learned_rule_1' && r.enabled === true));
});

// ---------- 11. 收入种子规则体检 + 真实账单分类回归 + 升级迁移 ----------
test('seed.ts: 7+23 income categories unchanged, 0 dupes, 0 single-char, 0 risky bare words', () => {
  const st = seedMod.buildSeedState();
  const incRoots = st.categories.filter((c) => c.kind === 'income' && !c.parentId);
  const incMinors = st.categories.filter((c) => c.kind === 'income' && !!c.parentId);

  assert.strictEqual(incRoots.length, 7, `expected 7 income roots, got ${incRoots.length}`);
  assert.strictEqual(incMinors.length, 23, `expected 23 income minors, got ${incMinors.length}`);

  const expectedIncRoots = [
    '职业收入', '经营收入', '保险理财', '资金往来', '好运收入', '生活费', '其他收入',
  ];
  assert.deepStrictEqual(incRoots.map((c) => c.name), expectedIncRoots);

  const catById = new Map(st.categories.map((c) => [c.id, c]));
  const incCatIds = new Set(st.categories.filter((c) => c.kind === 'income').map((c) => c.id));
  const incRules = st.rules.filter((r) => r.kind === 'category' && incCatIds.has(r.targetId));

  const seenKw = new Map();
  const dups = [];
  const oneChar = [];
  const blacklist = new Set([
    '到账', '转入', '收款', '收回', '还款', '入账', '进账', '商户',
    '店铺', '门店', '经营', '收益', '回报', '佣金', '变现', '转让',
    '出售', '押金', '返还', '退回', '售后', '打钱', '爸妈', '父母',
  ]);
  const riskyHits = [];
  const badPrio = [];

  for (const r of incRules) {
    const kl = (r.keyword ?? '').toLowerCase();
    const cname = catById.get(r.targetId)?.name;
    if (seenKw.has(kl)) {
      dups.push(`${r.keyword}: ${seenKw.get(kl)} vs ${cname}`);
    } else {
      seenKw.set(kl, cname);
    }
    if ([...kl].length <= 1) {
      oneChar.push(`${r.keyword}->${cname}`);
    }
    if (blacklist.has(kl)) {
      riskyHits.push(`${r.keyword}->${cname}`);
    }
    if (typeof r.priority !== 'number' || r.priority < 1 || r.priority > 99) {
      badPrio.push(`${r.keyword}:${r.priority}`);
    }
  }

  assert.deepStrictEqual(dups, [], `duplicate income keywords: ${dups.join('; ')}`);
  assert.deepStrictEqual(oneChar, [], `1-char income keywords: ${oneChar.join('; ')}`);
  assert.deepStrictEqual(riskyHits, [], `risky bare income keywords: ${riskyHits.join('; ')}`);
  assert.deepStrictEqual(badPrio, [], `out-of-range income priorities: ${badPrio.join('; ')}`);
});

test('seed.ts: 45+ real-bill income classification regression & false-positive guard cases', () => {
  const st = seedMod.buildSeedState();
  const catById = new Map(st.categories.map((c) => [c.id, c]));

  const cases = [
    // 短剧 / 极速版 / 零工提现
    ['海南今日头条科技有限公司', '红果短剧 边看边赚钱', '副业兼职'],
    ['抖音极速版提现', undefined, '副业兼职'],
    ['快手极速版提现', undefined, '副业兼职'],
    ['美团众包骑手提现', undefined, '副业兼职'],
    ['顺丰同城骑士提现', undefined, '副业兼职'],
    ['滴滴车主提现', undefined, '副业兼职'],
    // 自媒体 / 内容变现
    ['小红书蒲公英合作收入', undefined, '直播带货'],
    ['B站创作激励计划提现', undefined, '直播带货'],
    ['微信公众号流量主结算', undefined, '直播带货'],
    ['知乎好物推荐佣金', undefined, '直播带货'],
    ['淘宝客推广佣金结算', undefined, '直播带货'],
    // 职业与社保 / 校园
    ['招商银行代发工资', undefined, '基本工资'],
    ['实习工资发放', undefined, '基本工资'],
    ['某公司年终奖发放', undefined, '绩效奖金'],
    ['销售佣金结算', undefined, '绩效奖金'],
    ['住房公积金提取到账', undefined, '津贴补助'],
    ['社保养老金发放', undefined, '津贴补助'],
    ['国家奖学金发放', undefined, '津贴补助'],
    ['学校助学金发放', undefined, '津贴补助'],
    ['以旧换新国补', undefined, '津贴补助'],
    ['周末加班费', undefined, '加班费'],
    // 理财 / 保险 / 租金
    ['支付宝余额宝收益发放', undefined, '投资收入'],
    ['微信零钱通收益', undefined, '投资收入'],
    ['定期存款到期结息', undefined, '投资收入'],
    ['基金分红到账', undefined, '投资收入'],
    ['平安人寿理赔款', undefined, '保险理赔'],
    ['运费险理赔', undefined, '保险理赔'],
    ['租客转来本月房租', undefined, '租金收入'],
    ['停车位租金', undefined, '租金收入'],
    // 退款 / 报销 / 退税 / 还款边界
    ['公司差旅费报销款', undefined, '退款返现'],
    ['医保报销', undefined, '退款返现'],
    ['租房押金退回', undefined, '退款返现'],
    ['好评返现', undefined, '退款返现'],
    ['拼多多订单退款', undefined, '退款'],
    ['美团外卖退款到账', undefined, '退款'],
    ['淘宝极速退款', undefined, '退款'],
    ['退差价', undefined, '退款'],
    ['退运费', undefined, '退款'],
    ['个人所得税APP年度汇算退税', undefined, '退税收入'],
    ['国家税务总局个税退税', undefined, '退税收入'],
    ['微信转账收款', undefined, '他人还款'],
    ['朋友AA收款', undefined, '他人还款'],
    ['借款收回', undefined, '他人还款'],
    // 红包 / 人情 / 中奖 / 二手 / 资助边界
    ['微信红包-朋友', undefined, '红包收入'],
    ['群红包收入', undefined, '红包收入'],
    ['抢红包', undefined, '红包收入'],
    ['生日红包', undefined, '人情往来'],
    ['结婚红包', undefined, '人情往来'],
    ['收压岁钱', undefined, '人情往来'],
    ['满月酒礼金', undefined, '人情往来'],
    ['中国体育彩票中奖', undefined, '中奖'],
    ['中国福利彩票', undefined, '中奖'],
    ['爱回收旧手机打款', undefined, '旧物出售'],
    ['咸鱼卖出闲置', undefined, '旧物出售'],
    ['转转回收', undefined, '旧物出售'],
    ['妈妈转账生活费', undefined, '家人资助'],
    ['爸妈转账', undefined, '家人资助'],
    // 高误伤裸词防护（不应误归入他人还款/个体经营）
    ['股市银证转账转入', undefined, '(none)'],
    ['某商户门店普通入账', undefined, '(none)'],
  ];

  const failures = [];
  for (const [merchant, note, expectedCat] of cases) {
    const res = engine.classify(
      { merchant, note, direction: 'income' },
      st.rules,
      st.categories,
      st.accounts
    );
    const actualCat = res.categoryId ? catById.get(res.categoryId)?.name : '(none)';
    if (actualCat !== expectedCat) {
      failures.push(`${merchant}: expected "${expectedCat}", got "${actualCat}"`);
    }
  }
  assert.deepStrictEqual(failures, [], `income classification mismatches:\n  ${failures.join('\n  ')}`);
});

test('store.tsx: syncSeedStateOnUpgrade migrates income seeds & preserves user income rules', () => {
  const storeMod = loadTsModule('src/store.tsx');
  const fresh = seedMod.buildSeedState();

  const findInc = (name) => fresh.categories.find((c) => c.kind === 'income' && c.name === name);
  const repayment = findInc('他人还款');
  const biz = findInc('个体经营');
  const cashRefund = findInc('退款返现');
  const socialGift = findInc('人情往来');
  const partTime = findInc('副业兼职');
  assert(repayment && biz && cashRefund && socialGift && partTime);

  const oldCategories = fresh.categories.map((c) =>
    c.id === repayment.id ? { ...c, keywords: [...c.keywords, '到账', '转入'] } : c
  );

  const oldRules = [
    ...fresh.rules,
    { id: 'old_inc_arrive', kind: 'category', keyword: '到账', targetId: repayment.id, priority: 56, enabled: true, provenance: 'seed', createdAt: 1 },
    { id: 'old_inc_biz', kind: 'category', keyword: '入账', targetId: biz.id, priority: 70, enabled: true, provenance: 'seed', createdAt: 1 },
    { id: 'old_inc_refund', kind: 'category', keyword: '退款', targetId: cashRefund.id, priority: 70, enabled: true, provenance: 'seed', createdAt: 1 },
    { id: 'old_inc_hongbao', kind: 'category', keyword: '群红包', targetId: socialGift.id, priority: 70, enabled: true, provenance: 'seed', createdAt: 1 },
    { id: 'user_inc_1', kind: 'category', keyword: '到账', targetId: partTime.id, priority: 95, enabled: true, provenance: 'user', createdAt: 2 },
  ];

  const upgraded = storeMod.syncSeedStateOnUpgrade(
    { ...fresh, seedVersion: 94, version: 2, categories: oldCategories, rules: oldRules },
    fresh
  );
  assert.strictEqual(upgraded.seedVersion, 98);

  const upCatById = new Map(upgraded.categories.map((c) => [c.id, c]));
  const hasIncSeed = (kw, targetName) =>
    upgraded.rules.some(
      (r) =>
        r.provenance === 'seed' &&
        r.kind === 'category' &&
        (r.keyword ?? '').toLowerCase() === kw.toLowerCase() &&
        upCatById.get(r.targetId)?.kind === 'income' &&
        upCatById.get(r.targetId)?.name === targetName
    );

  // 已清理/改迁的收入旧种子已被删除
  assert.strictEqual(hasIncSeed('到账', '他人还款'), false);
  assert.strictEqual(hasIncSeed('入账', '个体经营'), false);
  assert.strictEqual(hasIncSeed('退款', '退款返现'), false);
  assert.strictEqual(hasIncSeed('群红包', '人情往来'), false);

  // 新/迁移后收入种子规则到位
  assert.strictEqual(hasIncSeed('红果短剧', '副业兼职'), true);
  assert.strictEqual(hasIncSeed('退款', '退款'), true);
  assert.strictEqual(hasIncSeed('群红包', '红包收入'), true);
  assert.strictEqual(hasIncSeed('压岁钱', '人情往来'), true);

  // 他人还款的 keywords 不再残留已退役的「到账」「转入」
  const upRepay = upCatById.get(repayment.id);
  assert.strictEqual(upRepay.keywords.includes('到账'), false);
  assert.strictEqual(upRepay.keywords.includes('转入'), false);

  // 用户自定义收入规则 100% 保留
  assert(upgraded.rules.some((r) => r.id === 'user_inc_1' && r.enabled === true));
});

// ---------- 12. 账户体系体检 + 真实账单账户识别回归 + 新建/升级自动补规则 ----------
const accountGroupsMod = loadTsModule('src/accountGroups.ts');
const accountIconsMod = loadTsModule('src/accountIcons.ts');

test('accounts: 13 groups (with QQ & Kuaishou), guessGroup, ACCOUNT_ICON_FIX & ACC_SEEDS integrity', () => {
  assert.strictEqual(accountGroupsMod.GROUP_META.length, 13);
  assert.deepStrictEqual(
    accountGroupsMod.GROUP_META.map((g) => g.key),
    ['wechat', 'alipay', 'bank', 'meituan', 'jd', 'douyin', 'qq', 'kuaishou', 'cash', 'prepaid', 'invest', 'loan', 'other']
  );

  // guessGroup 全覆盖
  const groupCases = [
    ['现金', 'cash'],
    ['微信分付', 'wechat'],
    ['微信理财通', 'wechat'],
    ['余利宝', 'alipay'],
    ['美团月付', 'meituan'],
    ['京东小金库', 'jd'],
    ['放心借', 'douyin'],
    ['招行', 'bank'],
    ['微众银行', 'bank'],
    ['农村信用社', 'bank'],
    ['预付卡', 'prepaid'],
    ['饭卡', 'prepaid'],
    ['QQ钱包', 'qq'],
    ['数字人民币', 'bank'],
    ['云闪付', 'bank'],
    ['朝朝宝', 'invest'],
    ['债券', 'invest'],
    ['借入款', 'loan'],
    ['借出款', 'other'],
  ];
  for (const [name, exp] of groupCases) {
    assert.strictEqual(accountGroupsMod.guessGroup(name), exp, `guessGroup(${name})`);
  }

  // normalizeBankKey 覆盖常见简称与全称
  assert.strictEqual(accountGroupsMod.normalizeBankKey('招行一卡通'), '招商');
  assert.strictEqual(accountGroupsMod.normalizeBankKey('招商银行信用卡'), '招商');
  assert.strictEqual(accountGroupsMod.normalizeBankKey('中国邮政储蓄银行'), '邮储');
  assert.strictEqual(accountGroupsMod.normalizeBankKey('微众银行储蓄卡'), '微众');
  assert.strictEqual(accountGroupsMod.normalizeBankKey('中行信用卡'), '中国');

  // ACCOUNT_ICON_FIX 不允许硬编码假 cardTail，且新老别名均有图标
  for (const [name, fix] of Object.entries(accountIconsMod.ACCOUNT_ICON_FIX)) {
    assert.strictEqual(fix.cardTail, undefined, `${name} must not hardcode cardTail`);
  }
  for (const reqName of ['微信理财通', '理财通', '股票账户', '股票', '微信分付', '放心借', '云闪付', '数字人民币', 'QQ钱包', '招商银行信用卡']) {
    assert(accountIconsMod.ACCOUNT_ICON_FIX[reqName], `missing ACCOUNT_ICON_FIX for ${reqName}`);
  }

  // ACC_SEEDS：0 重复关键词、0 危险裸词、放心借归放心借、priority 在 [1, 99]
  const seenAccKw = new Set();
  const forbiddenBare = new Set(['房贷', '车贷', '公积金', '借出款', '中国信用卡']);
  for (const [kw, targetName, prio] of seedMod.ACC_SEEDS) {
    const kl = kw.toLowerCase();
    assert(!seenAccKw.has(kl), `duplicate ACC_SEEDS keyword: ${kw}`);
    seenAccKw.add(kl);
    assert(!forbiddenBare.has(kw), `forbidden bare account seed: ${kw}`);
    assert(prio >= 1 && prio <= 99, `out-of-range account seed prio ${kw}: ${prio}`);
    if (kw === '放心借') {
      assert.strictEqual(targetName, '放心借');
    }
  }
});

test('accounts: 25+ real-bill account resolution & false-positive guard cases', () => {
  const accounts = [
    { id: 'acc_wx', name: '微信零钱', kind: 'asset', group: 'wechat', icon: 'cash', balance: 0, openingBalance: 0, sortIndex: 0 },
    { id: 'acc_lqt', name: '零钱通', kind: 'asset', group: 'wechat', icon: 'cash', balance: 0, openingBalance: 0, sortIndex: 1 },
    { id: 'acc_fenfu', name: '微信分付', kind: 'liability', group: 'wechat', icon: 'card', balance: 0, openingBalance: 0, sortIndex: 2 },
    { id: 'acc_ali', name: '支付宝余额', kind: 'asset', group: 'alipay', icon: 'wallet', balance: 0, openingBalance: 0, sortIndex: 3 },
    { id: 'acc_hb', name: '花呗', kind: 'liability', group: 'alipay', icon: 'flower', balance: 0, openingBalance: 0, sortIndex: 4 },
    { id: 'acc_mt', name: '美团月付', kind: 'liability', group: 'meituan', icon: 'card', balance: 0, openingBalance: 0, sortIndex: 5 },
    { id: 'acc_jd', name: '京东白条', kind: 'liability', group: 'jd', icon: 'card', balance: 0, openingBalance: 0, sortIndex: 6 },
    { id: 'acc_dy_yf', name: '抖音月付', kind: 'liability', group: 'douyin', icon: 'card', balance: 0, openingBalance: 0, sortIndex: 7 },
    { id: 'acc_fxj', name: '放心借', kind: 'liability', group: 'douyin', icon: 'cash', balance: 0, openingBalance: 0, sortIndex: 8 },
    { id: 'acc_cmb_d', name: '招商银行', kind: 'asset', group: 'bank', cardType: 'debit', cardTail: '8842', icon: 'card', balance: 0, openingBalance: 0, sortIndex: 9 },
    { id: 'acc_cmb_d2', name: '招行', kind: 'asset', group: 'bank', cardType: 'debit', cardTail: '8888', icon: 'card', balance: 0, openingBalance: 0, sortIndex: 10 },
    { id: 'acc_cmb_c', name: '招商银行', kind: 'liability', group: 'bank', cardType: 'credit', cardTail: '4417', icon: 'card', balance: 0, openingBalance: 0, sortIndex: 11 },
    { id: 'acc_boc_c', name: '中行信用卡', kind: 'liability', group: 'bank', cardType: 'credit', icon: 'card', balance: 0, openingBalance: 0, sortIndex: 12 },
    { id: 'acc_icbc_d', name: '工商银行', kind: 'asset', group: 'bank', cardType: 'debit', cardTail: '6618', icon: 'card', balance: 0, openingBalance: 0, sortIndex: 13 },
    { id: 'acc_webank', name: '微众银行', kind: 'asset', group: 'bank', cardType: 'debit', icon: 'card', balance: 0, openingBalance: 0, sortIndex: 14 },
    { id: 'acc_psbc', name: '邮储银行', kind: 'asset', group: 'bank', cardType: 'debit', icon: 'card', balance: 0, openingBalance: 0, sortIndex: 15 },
    { id: 'acc_up', name: '云闪付', kind: 'asset', group: 'prepaid', icon: 'card', balance: 0, openingBalance: 0, sortIndex: 16 },
    { id: 'acc_ecny', name: '数字人民币', kind: 'asset', group: 'prepaid', icon: 'cash', balance: 0, openingBalance: 0, sortIndex: 17 },
    { id: 'acc_mortgage', name: '房贷', kind: 'liability', group: 'loan', icon: 'home', balance: 0, openingBalance: 0, sortIndex: 18 },
    { id: 'acc_pf', name: '公积金', kind: 'asset', group: 'invest', icon: 'business', balance: 0, openingBalance: 0, sortIndex: 19 },
  ];

  const rules = seedMod.buildAccountSeedRulesForAccounts(accounts, true);
  const st = seedMod.buildSeedState();
  const accById = new Map(accounts.map((a) => [a.id, a]));

  // 1) parser.parseSentence 真实账单场景
  const parserCases = [
    [
      '招行一卡通交易卡号带尾号',
      ['海南今日头条科技有限公司', '+1.00', '交易卡号', '一卡通6214********8842', '交易时间', '2026-12-08 14:25:52'].join('\n'),
      'acc_cmb_d',
    ],
    [
      '招行多卡按尾号8888区分',
      ['瑞幸咖啡', '-9.90', '付款方式', '招商银行储蓄卡(8888)'].join('\n'),
      'acc_cmb_d2',
    ],
    [
      '招行信用卡全称识别',
      ['星巴克', '-38.00', '付款方式', '招商银行信用卡'].join('\n'),
      'acc_cmb_c',
    ],
    [
      '中国银行信用卡匹配简称账户中行信用卡',
      ['京东商城', '-199.00', '支付方式', '中国银行信用卡'].join('\n'),
      'acc_boc_c',
    ],
    [
      '工行借记卡尾号6618识别',
      ['外卖', '-25.00', '付款银行卡', '工商银行借记卡(6618)'].join('\n'),
      'acc_icbc_d',
    ],
    [
      '中国邮政储蓄银行匹配邮储银行',
      ['超市购物', '-45.00', '付款方式', '中国邮政储蓄银行'].join('\n'),
      'acc_psbc',
    ],
    [
      '微众银行活期+识别',
      ['拼多多', '-18.80', '付款账户', '活期+'].join('\n'),
      'acc_webank',
    ],
    [
      '微信分付识别',
      ['滴滴出行', '-22.00', '支付方式', '微信分付'].join('\n'),
      'acc_fenfu',
    ],
    [
      '抖音放心借独立识别（不误归抖音月付）',
      ['放心借还款', '-500.00', '付款方式', '放心借'].join('\n'),
      'acc_fxj',
    ],
    [
      '美团月付识别',
      ['美团外卖', '-32.00', '支付方式', '美团月付'].join('\n'),
      'acc_mt',
    ],
    [
      '数字人民币/数币识别',
      ['地铁乘车', '-4.00', '付款方式', '数字人民币'].join('\n'),
      'acc_ecny',
    ],
    [
      '银联云闪付识别',
      ['罗森便利店', '-12.00', '支付方式', '云闪付'].join('\n'),
      'acc_up',
    ],
    [
      '招行还房贷不被房贷误抢账户',
      ['还房贷月供', '-5000.00', '付款方式', '招商银行储蓄卡(8842)'].join('\n'),
      'acc_cmb_d',
    ],
  ];

  for (const [label, text, expectedAccId] of parserCases) {
    const parsed = parser.parseSentence(text, st.categories, accounts, 'expense');
    const ruleAcc = parsed.account ?? engine.resolveAccountRule(parsed.payText || text, rules, accounts);
    assert.strictEqual(ruleAcc?.id, expectedAccId, `${label}: expected ${expectedAccId}, got ${ruleAcc?.id}(${ruleAcc?.name})`);
  }

  // 2) engine.resolveAccountRule 账户规则直接匹配回归（含别名、卡类型与防裸词误伤）
  const ruleCases = [
    ['微信零钱通支付', 'acc_lqt'],
    ['微信零钱支付', 'acc_wx'],
    ['支付宝花呗分期', 'acc_hb'],
    ['京东白条支付', 'acc_jd'],
    ['抖音月付还款', 'acc_dy_yf'],
    ['抖音放心借', 'acc_fxj'],
    ['招商银行信用卡', 'acc_cmb_c'],
    ['中国银行信用卡', 'acc_boc_c'],
    ['招商银行一卡通', 'acc_cmb_d'],
    ['朝朝宝支付', 'acc_cmb_d'],
    ['微众银行活期+', 'acc_webank'],
    ['工商银行借记卡', 'acc_icbc_d'],
    ['邮储银行', 'acc_psbc'],
    ['银联云闪付', 'acc_up'],
    ['e-CNY数币支付', 'acc_ecny'],
    // 裸词「房贷」「公积金」不再误命中账户规则
    ['提前还房贷', undefined],
    ['住房公积金提取', undefined],
    // 账户别名显式指定「房贷账户」「公积金账户」仍可命中
    ['房贷账户扣款', 'acc_mortgage'],
    ['公积金账户余额', 'acc_pf'],
  ];

  for (const [text, expectedAccId] of ruleCases) {
    const hit = engine.resolveAccountRule(text, rules, accounts);
    assert.strictEqual(hit?.id, expectedAccId, `resolveAccountRule("${text}"): expected ${expectedAccId}, got ${hit?.id}(${hit?.name})`);
  }

  // 3) 多账户只有同名简称「招行」「工商」时的 resolveAccount 匹配（不依靠尾号）
  const shortAccounts = [
    { id: 's_cmb', name: '招行', kind: 'asset', group: 'bank', cardType: 'debit', icon: 'card', balance: 0, openingBalance: 0, sortIndex: 0 },
    { id: 's_icbc_c', name: '工行信用卡', kind: 'liability', group: 'bank', cardType: 'credit', icon: 'card', balance: 0, openingBalance: 0, sortIndex: 1 },
  ];
  const shortRules = seedMod.buildAccountSeedRulesForAccounts(shortAccounts, false);
  assert.strictEqual(engine.resolveAccountRule('招商银行储蓄卡', shortRules, shortAccounts)?.id, 's_cmb');
  assert.strictEqual(engine.resolveAccountRule('工商银行信用卡', shortRules, shortAccounts)?.id, 's_icbc_c');
  // 用户无工行借记卡时，「工商银行借记卡」不应误挂到工行信用卡上
  assert.strictEqual(
    engine.resolveAccountRule(
      '工商银行借记卡',
      [{ id: 'r_icbc_d', kind: 'account', keyword: '工商银行借记卡', targetName: '工商银行储蓄卡', priority: 92, enabled: true, provenance: 'seed', createdAt: 1 }],
      shortAccounts
    ),
    undefined
  );
  // 防止 accById 未使用警告
  assert(accById.size === accounts.length);
});

test('store.tsx: applyAddAccountState & syncSeedStateOnUpgrade auto-bind and upgrade account rules', () => {
  const storeMod = loadTsModule('src/store.tsx');
  const fresh = seedMod.buildSeedState();

  // 1) 新建「招商银行储蓄卡」「招商银行信用卡」「微信零钱」「放心借」，自动生成对应内置账户规则
  let s1 = storeMod.applyAddAccountState(fresh, {
    name: '招商银行',
    icon: 'card',
    kind: 'asset',
    group: 'bank',
    cardType: 'debit',
    cardTail: '8842',
    bankId: 'cmb',
    balance: 1000,
  });
  s1 = storeMod.applyAddAccountState(s1, {
    name: '招商银行',
    icon: 'card-outline',
    kind: 'liability',
    group: 'bank',
    cardType: 'credit',
    cardTail: '4417',
    bankId: 'cmb',
    balance: 0,
  });
  s1 = storeMod.applyAddAccountState(s1, {
    name: '微信零钱',
    icon: 'chatbubble-ellipses',
    kind: 'asset',
    group: 'wechat',
    brand: 'wechat',
    balance: 50,
  });
  s1 = storeMod.applyAddAccountState(s1, {
    name: '放心借',
    icon: 'arrow-up-circle',
    kind: 'liability',
    group: 'douyin',
    balance: 0,
  });

  const cmbDebitAcc = s1.accounts.find((a) => a.name === '招商银行' && a.cardType === 'debit');
  const cmbCreditAcc = s1.accounts.find((a) => a.name === '招商银行' && a.cardType === 'credit');
  const wxAcc = s1.accounts.find((a) => a.name === '微信零钱');
  const fxjAcc = s1.accounts.find((a) => a.name === '放心借');
  assert(cmbDebitAcc && cmbCreditAcc && wxAcc && fxjAcc);

  // 借记卡规则绑定到借记卡、信用卡规则绑定到信用卡，互不串台
  assert(s1.rules.some((r) => r.kind === 'account' && r.keyword === '招商银行一卡通' && r.targetId === cmbDebitAcc.id));
  assert(s1.rules.some((r) => r.kind === 'account' && r.keyword === '招商银行信用卡' && r.targetId === cmbCreditAcc.id));
  assert(s1.rules.some((r) => r.kind === 'account' && r.keyword === '微信零钱' && r.targetId === wxAcc.id));
  assert(s1.rules.some((r) => r.kind === 'account' && r.keyword === '放心借' && r.targetId === fxjAcc.id));

  // 2) 老用户升级（v95 -> v96）：清理旧坏种子（房贷裸词 / 放心借误挂抖音月付 / 中国信用卡），补齐新规则，保留关闭状态和用户规则
  const dyMonthlyAcc = { id: 'acc_dy_m', name: '抖音月付', kind: 'liability', group: 'douyin', icon: 'card', balance: 0, openingBalance: 0, sortIndex: 4 };
  const mortgageAcc = { id: 'acc_m', name: '房贷', kind: 'liability', group: 'loan', icon: 'home', balance: 0, openingBalance: 0, sortIndex: 5 };
  const bocCreditAcc = { id: 'acc_boc_c', name: '中国银行信用卡', kind: 'liability', group: 'bank', cardType: 'credit', bankId: 'boc', icon: 'card', balance: 0, openingBalance: 0, sortIndex: 6 };
  const oldAccs = [cmbDebitAcc, cmbCreditAcc, wxAcc, fxjAcc, dyMonthlyAcc, mortgageAcc, bocCreditAcc];

  const oldState = {
    ...s1,
    seedVersion: 95,
    version: 2,
    accounts: oldAccs,
    rules: [
      // 保留一份用户手动停用的「微信支付」种子规则
      ...s1.rules.map((r) =>
        r.kind === 'account' && r.keyword === '微信支付' && r.provenance === 'seed'
          ? { ...r, enabled: false }
          : r
      ),
      // 坏旧种子：放心借误挂抖音月付、房贷裸词、中国信用卡、已存在用户自定义规则
      { id: 'bad_fxj', kind: 'account', keyword: '放心借', targetId: dyMonthlyAcc.id, targetName: '抖音月付', priority: 80, enabled: true, provenance: 'seed', createdAt: 1 },
      { id: 'bad_mortgage', kind: 'account', keyword: '房贷', targetId: mortgageAcc.id, targetName: '房贷', priority: 78, enabled: true, provenance: 'seed', createdAt: 1 },
      { id: 'bad_boc', kind: 'account', keyword: '中国信用卡', targetId: bocCreditAcc.id, targetName: '中国银行信用卡', priority: 90, enabled: true, provenance: 'seed', createdAt: 1 },
      { id: 'user_acc_1', kind: 'account', keyword: '常用生活卡', targetId: cmbDebitAcc.id, targetName: '招商银行', priority: 95, enabled: true, provenance: 'user', createdAt: 2 },
    ],
  };

  const upgraded = storeMod.syncSeedStateOnUpgrade(oldState, fresh);
  assert.strictEqual(upgraded.seedVersion, 98);

  // 旧坏种子全部清理
  assert.strictEqual(upgraded.rules.some((r) => r.kind === 'account' && r.keyword === '放心借' && r.targetId === dyMonthlyAcc.id), false);
  assert.strictEqual(upgraded.rules.some((r) => r.kind === 'account' && r.keyword === '房贷' && r.provenance === 'seed'), false);
  assert.strictEqual(upgraded.rules.some((r) => r.kind === 'account' && r.keyword === '中国信用卡' && r.provenance === 'seed'), false);

  // 新规则补齐到已有账户上
  assert(upgraded.rules.some((r) => r.kind === 'account' && r.keyword === '中国银行信用卡' && r.targetId === bocCreditAcc.id));
  assert(upgraded.rules.some((r) => r.kind === 'account' && r.keyword === '房贷账户' && r.targetId === mortgageAcc.id));

  // 手动停用与用户自定义规则 100% 保留
  const wxPayRule = upgraded.rules.find((r) => r.kind === 'account' && r.keyword === '微信支付' && r.targetId === wxAcc.id);
  assert(wxPayRule && wxPayRule.enabled === false);
  assert(upgraded.rules.some((r) => r.id === 'user_acc_1' && r.enabled === true));
});

// ---------- 13. 解析规则与内置解析管线审计回归 ----------
test('parser audit: CMB UnionPay Hongguo bill + promo suppression + dot/no-year dates + short brands', () => {
  const fullCmbBill = [
    '4:11',
    '海南今日头条科技有限公司',
    '+ ·1.00',
    '余额¥5,54',
    '交易卡号',
    '一卡通6214********8842',
    '交易时间',
    '2026-12-08 14:25:52',
    '付款账号',
    '61***********33',
    '付款银行',
    '中国银联成员机构',
    '交易摘要',
    '红果短剧，边看边赚钱',
    '交易备注',
    '红果短剧，边看边赚钱',
    '银行交易类型',
    '银联代付',
    '达标领',
    '至高10元现金红包',
    '分类',
    '国他人转入＞',
    '所属账本',
    '请选择＞',
    '不计入本月收支',
    '备注',
    '记录点什么…',
  ].join('\n');

  const r = parser.parseSentence(fullCmbBill, sampleCats, sampleAccounts, 'expense', Date.now(), []);
  assert.strictEqual(r.amount, 1);
  assert.strictEqual(r.direction, 'income');
  assert.ok(r.merchant.includes('海南今日头条'), `unexpected merchant: ${r.merchant}`);
  assert.ok((r.goods ?? '').includes('红果短剧'), `unexpected goods: ${r.goods}`);
  assert.strictEqual(r.cardTail, '8842');
  assert.strictEqual(r.account?.name, '招商银行');
  const d = new Date(r.date);
  assert.strictEqual(d.getFullYear(), 2026);
  assert.strictEqual(d.getMonth(), 11);
  assert.strictEqual(d.getDate(), 8);
  assert.strictEqual(d.getHours(), 14);
  assert.strictEqual(d.getMinutes(), 25);

  // 点分隔日期与缺省年份日期
  const dotDateRes = parser.parseSentence('星巴克 -28.00\n交易时间 2026.12.08 14:25:52', sampleCats, sampleAccounts);
  const dd = new Date(dotDateRes.date);
  assert.strictEqual(dd.getFullYear(), 2026);
  assert.strictEqual(dd.getMonth(), 11);
  assert.strictEqual(dd.getDate(), 8);

  const refNow = new Date(2026, 11, 9, 10, 0, 0).getTime();
  const dashDateRes = parser.parseSentence('便利蜂 -8.50\n12-08 09:15', sampleCats, sampleAccounts, 'expense', refNow);
  const d2 = new Date(dashDateRes.date);
  assert.strictEqual(d2.getFullYear(), 2026);
  assert.strictEqual(d2.getMonth(), 11);
  assert.strictEqual(d2.getDate(), 8);
  assert.strictEqual(d2.getHours(), 9);
  assert.strictEqual(d2.getMinutes(), 15);

  // [主金额] 逗号小数点 & 带空格货币符号 + 短品牌保留
  const structuredComma = parser.parseSentence('[主标题] 7-11\n[主金额] 9,42\n7-11\n9,42\n交易成功', sampleCats, sampleAccounts);
  assert.strictEqual(structuredComma.amount, 9.42);
  assert.strictEqual(structuredComma.merchant, '7-11');

  const hmBrand = parser.parseSentence('[主标题] H&M\n[主金额] + ¥·1.00\nH&M\n退款到账', sampleCats, sampleAccounts);
  assert.strictEqual(hmBrand.amount, 1);
  assert.strictEqual(hmBrand.direction, 'income');
  assert.strictEqual(hmBrand.merchant, 'H&M');
});

test('parseRules audit: AND tokens, tail stripping, cardType account_alias, safety guardrails & free-rider rejection', () => {
  // 1) & 组合与 | 或匹配
  assert.strictEqual(parseRules.matchesTokens('招商银行 银联代付', '招商银行&银联代付'), true);
  assert.strictEqual(parseRules.matchesTokens('招商银行 消费', '招商银行&银联代付'), false);
  assert.strictEqual(parseRules.matchesTokens('红果短剧 收益', '招商银行&银联代付|红果短剧'), true);

  // 2) 安全护栏：无 trigger 单字 / 泛用词规则被拦截，规则引擎与沙盒都不放行
  assert.ok(parseRules.isUnsafeParseRule({ kind: 'noise_line', pattern: '元', trigger: '' }));
  assert.ok(parseRules.isUnsafeParseRule({ kind: 'direction_hint', pattern: '交易', trigger: '' }));
  assert.ok(parseRules.isUnsafeParseRule({ kind: 'merchant_normalize', pattern: '*', replacement: '瑞幸', trigger: '' }));
  assert.strictEqual(parseRules.isUnsafeParseRule({ kind: 'direction_hint', pattern: '银联代付', replacement: 'income', trigger: '' }), undefined);

  // 3) amount_extract 避开 (8842) 尾号，merchant_extract 不从“冒号右侧值”误抓下一行
  const multiCardAccounts = [
    { id: 'cmb_d', name: '招商银行', kind: 'asset', group: 'bank', cardType: 'debit', bankId: 'cmb', cardTail: '8842' },
    { id: 'cmb_c', name: '招商银行', kind: 'liability', group: 'bank', cardType: 'credit', bankId: 'cmb', cardTail: '4417' },
  ];
  const extRules = [
    {
      id: 'pr_amt_tail',
      kind: 'amount_extract',
      origin: 'ai_new',
      pattern: '实付',
      replacement: 'prefer',
      summary: '从实付行取金额',
      enabled: true,
      hitCount: 0,
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: 'pr_acc_credit',
      kind: 'account_alias',
      origin: 'ai_new',
      pattern: '招行信用卡片',
      replacement: '招商银行信用卡',
      summary: '招行信用卡片关联信用卡',
      enabled: true,
      hitCount: 0,
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: 'pr_bad_value_extract',
      kind: 'merchant_extract',
      origin: 'ai_new',
      pattern: '火苗提现',
      replacement: 'same_line',
      summary: '误把值当字段',
      enabled: true,
      hitCount: 0,
      createdAt: 1,
      updatedAt: 1,
    },
  ];
  const parsed = parser.parseSentence(
    '交易摘要：火苗提现\n0.20\n招商银行(8842) 实付 28.50\n付款方式 招行信用卡片',
    sampleCats,
    multiCardAccounts,
    'expense',
    Date.now(),
    extRules
  );
  assert.strictEqual(parsed.amount, 28.5);
  assert.strictEqual(parsed.account?.id, 'cmb_c');
  assert.ok(!parsed.matchedParseRuleIds.includes('pr_bad_value_extract'));

  // 4) 沙盒拒绝“搭便车”0 命中多规则，并在 historicalTxns 为空时仍由黄金基准拦截误伤规则
  const runParse = (txt, pr) => {
    const r = parser.parseSentence(txt, sampleCats, sampleAccounts, 'expense', Date.now(), pr);
    return {
      merchant: r.merchant,
      amount: r.amount,
      direction: r.direction,
      accountName: r.account?.name,
      date: r.date,
      matchedParseRuleIds: r.matchedParseRuleIds,
    };
  };

  const freeRiderRes = parseRules.validateParseRuleInSandbox({
    candidates: [
      {
        kind: 'direction_hint',
        origin: 'ai_new',
        trigger: '渠道结算',
        pattern: '渠道结算',
        replacement: 'income',
        summary: '渠道结算记为收入',
      },
      {
        kind: 'merchant_extract',
        origin: 'ai_new',
        trigger: '星耀数字',
        pattern: '根本不存在的字段',
        replacement: 'same_line',
        summary: '0命中冗余规则',
      },
    ],
    existingRules: [],
    rawText: '星耀数字\n1.00\n交易摘要：奖励转入\n银行交易类型：渠道结算',
    expected: { direction: 'income', amount: 1 },
    historicalTxns: [],
    accounts: sampleAccounts,
    runParse,
  });
  assert.strictEqual(freeRiderRes.ok, false);
  assert.ok(freeRiderRes.reason.includes('冗余'));

  const coldStartBroad = parseRules.validateParseRuleInSandbox({
    candidate: {
      kind: 'direction_hint',
      origin: 'ai_new',
      trigger: '',
      pattern: '地铁|余额宝|渠道结算',
      replacement: 'income',
      summary: '冷启动过宽规则',
    },
    existingRules: [],
    rawText: '星耀数字\n1.00\n交易摘要：奖励转入\n银行交易类型：渠道结算',
    expected: { direction: 'income' },
    historicalTxns: [],
    accounts: sampleAccounts,
    runParse,
  });
  assert.strictEqual(coldStartBroad.ok, true);
  assert.strictEqual(coldStartBroad.regressionChangedCount, 0);
  assert.ok((coldStartBroad.goldenRegressionCount ?? 0) >= 1);
});

test('store & parseRules lifecycle: deduplicate accept, toggleParseRule & deleteParseRule', () => {
  const storeMod = loadTsModule('src/store.tsx');
  const baseState = {
    version: 2,
    seedVersion: seedMod.SEED_VERSION,
    accounts: sampleAccounts,
    categories: sampleCats,
    rules: [],
    proposals: [],
    parseRules: [],
    parseProposals: [
      {
        id: 'pp_1',
        origin: 'ai_new',
        rule: {
          kind: 'direction_hint',
          origin: 'ai_new',
          trigger: '渠道结算',
          pattern: '渠道结算',
          replacement: 'income',
          summary: '渠道结算记为收入',
          beforeSample: 'a',
          afterSample: 'b',
        },
        diagnosticTrace: [],
        historicalCheckedCount: 1,
        beforePreview: { merchant: '转账', amount: 1, direction: 'transfer' },
        afterPreview: { merchant: '星耀', amount: 1, direction: 'income' },
        regressionChangedCount: 0,
        bonusFixedCount: 0,
        status: 'pending',
        createdAt: 1,
      },
      {
        id: 'pp_2',
        origin: 'ai_new',
        rule: {
          kind: 'direction_hint',
          origin: 'ai_new',
          trigger: '渠道结算',
          pattern: '渠道结算',
          replacement: 'income',
          summary: '渠道结算记为收入（更新摘要）',
          beforeSample: 'a',
          afterSample: 'b',
        },
        diagnosticTrace: [],
        historicalCheckedCount: 1,
        beforePreview: { merchant: '转账', amount: 1, direction: 'transfer' },
        afterPreview: { merchant: '星耀', amount: 1, direction: 'income' },
        regressionChangedCount: 0,
        bonusFixedCount: 0,
        status: 'pending',
        createdAt: 2,
      },
    ],
    txns: [],
    trash: [],
    budgets: {},
    profile: { vip: true, freeAutoDate: '', freeAutoCount: 0 },
    ai: { mode: 'off', apiKey: '', baseUrl: '', model: '', modelPath: '' },
    theme: { mode: 'system' },
  };

  let s = storeMod.applyAcceptParseProposal(baseState, 'pp_1', 100);
  assert.strictEqual(s.parseRules.length, 1);
  assert.strictEqual(s.parseRules[0].enabled, true);

  // 同 kind + trigger + pattern 再次确认应原位进化去重，不生成重复条
  s = storeMod.applyAcceptParseProposal(s, 'pp_2', 200);
  assert.strictEqual(s.parseRules.length, 1);
  assert.strictEqual(s.parseRules[0].origin, 'ai_evolved');
  assert.strictEqual(s.parseRules[0].summary, '渠道结算记为收入（更新摘要）');

  const rid = s.parseRules[0].id;
  s = storeMod.applyToggleParseRule(s, rid, false, 300);
  assert.strictEqual(s.parseRules[0].enabled, false);

  s = storeMod.applyDeleteParseRule(s, rid);
  assert.strictEqual(s.parseRules.length, 0);
});

test('self-check audit: zero orphan/shadow ACC_SEEDS, transferTo self-guard, dropPhrase newlines & AND extractors', () => {
  // 1) ACC_SEEDS 对 HomeSheets 全量模板 + 银行（含农商银行/农村信用社借记+信用卡）0 孤儿、0 遮蔽
  const hs = fs.readFileSync(path.join(APP_ROOT, 'src', 'screens', 'HomeSheets.tsx'), 'utf8');
  const tmpls = [...hs.matchAll(/\{\s*key:\s*'([^']+)',\s*name:\s*'([^']+)',\s*icon:\s*'([^']+)',\s*kind:\s*'([^']+)',\s*group:\s*'([^']+)'/g)];
  const banks = [...hs.matchAll(/\{\s*id:\s*'([^']+)',\s*name:\s*'([^']+)',\s*short:\s*'([^']+)',\s*color:\s*'([^']+)'/g)];
  const fullAccs = [];
  for (const [, key, name, icon, kind, group] of tmpls) {
    if (key === 'bank_debit' || key === 'bank_credit') continue;
    fullAccs.push({ id: `t_${key}`, name, icon, kind, group, balance: 0, openingBalance: 0, sortIndex: 0 });
  }
  for (const [, id, name] of banks) {
    if (id === 'other') continue;
    fullAccs.push({ id: `bd_${id}`, name, kind: 'asset', group: 'bank', cardType: 'debit', bankId: id, icon: 'card', balance: 0, openingBalance: 0, sortIndex: 0 });
    fullAccs.push({ id: `bc_${id}`, name, kind: 'liability', group: 'bank', cardType: 'credit', bankId: id, icon: 'card', balance: 0, openingBalance: 0, sortIndex: 0 });
  }
  for (const [kw, target] of seedMod.ACC_SEEDS) {
    assert(seedMod.matchAccountForSeedTarget(target, fullAccs), `orphan ACC_SEED: ${kw} -> ${target}`);
  }
  const builtRules = seedMod.buildAccountSeedRulesForAccounts(fullAccs);
  for (const r of builtRules) {
    const hit = engine.resolveAccountRule(r.keyword, builtRules, fullAccs);
    assert.strictEqual(hit?.id, r.targetId, `ACC_SEED shadowed: ${r.keyword} wanted ${r.targetId}, got ${hit?.id}`);
  }

  // 2) 同名储蓄/信用卡互转不产生 A → A（招商银行 → 招商银行）
  const sameBankCards = [
    { id: 'cmb_d', name: '招商银行', kind: 'asset', group: 'bank', cardType: 'debit', bankId: 'cmb', cardTail: '8842' },
    { id: 'cmb_c', name: '招商银行', kind: 'liability', group: 'bank', cardType: 'credit', bankId: 'cmb', cardTail: '4417' },
    { id: 'wx_0', name: '微信零钱', kind: 'asset', group: 'wechat' },
  ];
  const trGuard = parser.parseSentence(
    '招商银行 -25.00\n付款方式 招商银行储蓄卡(8842)\n备注 内部划拨',
    sampleCats,
    sameBankCards,
    'expense',
    Date.now(),
    [{
      id: 'pr_tr_guard',
      kind: 'direction_hint',
      origin: 'ai_new',
      trigger: '内部划拨',
      pattern: '内部划拨',
      replacement: 'transfer',
      summary: '内部划拨记为互转',
      enabled: true,
      hitCount: 0,
      createdAt: 1,
      updatedAt: 1,
    }]
  );
  assert.strictEqual(trGuard.direction, 'transfer');
  assert.strictEqual(trGuard.transferTo, undefined);
  assert.notStrictEqual(trGuard.merchant, '招商银行 → 招商银行');

  // 3) 微信发红包保持换行与正确商户名；工行支出行/招行分类行不污染 goods
  const redPkg = parser.parseSentence('发红包\n-8.88\n支付成功\n支付方式 微信零钱', sampleCats, sameBankCards);
  assert.strictEqual(redPkg.amount, 8.88);
  assert.strictEqual(redPkg.direction, 'expense');
  assert.strictEqual(redPkg.merchant, '发红包');

  const icbcBill = parser.parseSentence('中国工商银行\n支出 35.50元\n交易时间：2026.12.08 18:20:11\n交易对象：盒马鲜生', sampleCats, fullAccs);
  assert.strictEqual(icbcBill.amount, 35.5);
  assert.strictEqual(icbcBill.merchant, '盒马鲜生');
  assert.ok(!icbcBill.goods || !icbcBill.goods.includes('支出 35.50'));

  // 4) parseRules merchant_extract / time_extract 支持 & 且条件，amount_extract 支持 OCR +O.84
  const extAndRes = parser.parseSentence(
    '账单 10.00\n账单服务商：霸王茶姬\n银行到账时间：2026.12.08 19:05:10\n实付 +O.84',
    sampleCats,
    sampleAccounts,
    'expense',
    Date.now(),
    [
      {
        id: 'pr_me_and',
        kind: 'merchant_extract',
        origin: 'ai_new',
        pattern: '账单&服务商',
        replacement: 'same_line',
        summary: '从账单服务商提取商户',
        enabled: true,
        hitCount: 0,
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: 'pr_te_and',
        kind: 'time_extract',
        origin: 'ai_new',
        pattern: '银行&到账时间',
        replacement: 'same_line',
        summary: '从银行到账时间提取时间',
        enabled: true,
        hitCount: 0,
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: 'pr_ae_ocr',
        kind: 'amount_extract',
        origin: 'ai_new',
        pattern: '实付',
        replacement: 'prefer',
        summary: '识别实付金额',
        enabled: true,
        hitCount: 0,
        createdAt: 1,
        updatedAt: 1,
      },
    ]
  );
  assert.strictEqual(extAndRes.merchant, '霸王茶姬');
  assert.strictEqual(extAndRes.amount, 0.84);
  const td = new Date(extAndRes.date);
  assert.strictEqual(td.getFullYear(), 2026);
  assert.strictEqual(td.getMonth(), 11);
  assert.strictEqual(td.getDate(), 8);
  assert.strictEqual(td.getHours(), 19);
  assert.strictEqual(td.getMinutes(), 5);
});

// ---------- 14. 账户真实 PNG + 语音数字规整 + 分类与规则健壮性 + 回收站重记 ----------
test('accounts & logos: all 34 banks & 8 platform wallets have real PNGs and preserved brands', () => {
  const bankLogosFile = fs.readFileSync(path.join(APP_ROOT, 'src', 'bankLogos.ts'), 'utf8');
  const pngBankIds = new Set([...bankLogosFile.matchAll(/^\s*([a-z0-9_]+):\s*require\(/gm)].map((m) => m[1]));
  const brandLogosFile = fs.readFileSync(path.join(APP_ROOT, 'src', 'brandLogos.ts'), 'utf8');
  const pngBrandIds = new Set([...brandLogosFile.matchAll(/^\s*([a-z0-9_]+):\s*require\(/gm)].map((m) => m[1]));
  const accountIconsMod = loadTsModule('src/accountIcons.ts');

  const hs = fs.readFileSync(path.join(APP_ROOT, 'src', 'screens', 'HomeSheets.tsx'), 'utf8');
  const banks = [...hs.matchAll(/\{\s*id:\s*'([^']+)',\s*name:\s*'([^']+)',\s*short:\s*'([^']+)',\s*color:\s*'([^']+)'/g)];
  assert.ok(banks.length >= 34, `expected >= 34 banks, got ${banks.length}`);

  // 每一家 BANKS 银行都已在 bankLogos.ts 注册、磁盘上存在有效 PNG 文件，且 applyIconOnly 能为老用户账户补齐 bankId
  for (const [, bankId, name] of banks) {
    assert.ok(pngBankIds.has(bankId), `bank missing in bankLogos.ts: ${bankId} (${name})`);
    const pngPath = path.join(APP_ROOT, 'assets', 'banks', `${bankId}.png`);
    assert.ok(fs.existsSync(pngPath) && fs.statSync(pngPath).size > 500, `missing bank PNG: ${pngPath}`);
    const backfilled = accountIconsMod.applyIconOnly({ name, icon: 'card' });
    assert.strictEqual(backfilled.bankId, bankId, `applyIconOnly(${name}).bankId`);
  }

  // 7 大平台大类（微信/支付宝/美团/京东/抖音/快手/QQ）均使用真实官方 PNG
  const platformGroups = ['wechat', 'alipay', 'meituan', 'jd', 'douyin', 'kuaishou', 'qq'];
  for (const gk of platformGroups) {
    const meta = accountGroupsMod.GROUP_META.find((g) => g.key === gk);
    assert.strictEqual(meta?.brand, gk, `group ${gk} missing brand`);
    assert.ok(pngBrandIds.has(gk), `brand missing in brandLogos.ts: ${gk}`);
    const brandPath = path.join(APP_ROOT, 'assets', 'brands', `${gk}.png`);
    assert.ok(fs.existsSync(brandPath) && fs.statSync(brandPath).size > 500, `missing brand PNG: ${brandPath}`);
  }

  // 微信 8 个子账户使用各自的真实 PNG（不套用微信大类 brand）
  const wechatSubs = [
    ['微信零钱', 'wx_lingqian'],
    ['零钱通', 'wx_lingqiantong'],
    ['微信分付', 'wx_fenfu'],
    ['微信理财通', 'wx_licaitong'],
    ['理财通', 'wx_licaitong'],
    ['微粒贷', 'wx_weilidai'],
    ['微信亲属卡', 'wx_qinshuka'],
    ['微信小金罐', 'wx_xiaojinguan'],
    ['小金罐', 'wx_xiaojinguan'],
    ['微信零花钱', 'wx_linghuaqian'],
    ['零花钱', 'wx_linghuaqian'],
  ];
  for (const [accName, expBrand] of wechatSubs) {
    assert.ok(pngBrandIds.has(expBrand), `brand missing in brandLogos.ts: ${expBrand}`);
    const brandPath = path.join(APP_ROOT, 'assets', 'brands', `${expBrand}.png`);
    assert.ok(fs.existsSync(brandPath) && fs.statSync(brandPath).size > 500, `missing brand PNG: ${brandPath}`);
    const fixed1 = accountIconsMod.applyAccountIconFix({ name: accName, icon: 'wallet', brand: 'wechat' });
    const fixed2 = accountIconsMod.applyIconOnly({ name: accName, icon: 'wallet', brand: 'wechat' });
    assert.strictEqual(fixed1.brand, expBrand, `applyAccountIconFix(${accName}).brand`);
    assert.strictEqual(fixed2.brand, expBrand, `applyIconOnly(${accName}).brand`);
  }

  // 支付宝 7 个子账户使用各自的真实 PNG（不套用支付宝大类 brand）
  const alipaySubs = [
    ['支付宝余额', 'ali_yue'],
    ['余额宝', 'ali_yuebao'],
    ['花呗', 'ali_huabei'],
    ['借呗', 'ali_jiebei'],
    ['余利宝', 'ali_yulibao'],
    ['支付宝亲情卡', 'ali_qinqingka'],
    ['亲情卡', 'ali_qinqingka'],
    ['网商贷', 'ali_wangshangdai'],
  ];
  for (const [accName, expBrand] of alipaySubs) {
    assert.ok(pngBrandIds.has(expBrand), `brand missing in brandLogos.ts: ${expBrand}`);
    const brandPath = path.join(APP_ROOT, 'assets', 'brands', `${expBrand}.png`);
    assert.ok(fs.existsSync(brandPath) && fs.statSync(brandPath).size > 500, `missing brand PNG: ${brandPath}`);
    const fixed1 = accountIconsMod.applyAccountIconFix({ name: accName, icon: 'wallet', brand: 'alipay' });
    const fixed2 = accountIconsMod.applyIconOnly({ name: accName, icon: 'wallet', brand: 'alipay' });
    assert.strictEqual(fixed1.brand, expBrand, `applyAccountIconFix(${accName}).brand`);
    assert.strictEqual(fixed2.brand, expBrand, `applyIconOnly(${accName}).brand`);
  }

  // 美团 3 个子账户使用各自的真实 PNG（不套用美团大类 brand）
  const meituanSubs = [
    ['美团钱包', 'mt_qianbao'],
    ['美团余额', 'mt_qianbao'],
    ['美团月付', 'mt_yuefu'],
    ['美团借钱', 'mt_jieqian'],
  ];
  for (const [accName, expBrand] of meituanSubs) {
    assert.ok(pngBrandIds.has(expBrand), `brand missing in brandLogos.ts: ${expBrand}`);
    const brandPath = path.join(APP_ROOT, 'assets', 'brands', `${expBrand}.png`);
    assert.ok(fs.existsSync(brandPath) && fs.statSync(brandPath).size > 500, `missing brand PNG: ${brandPath}`);
    const fixed1 = accountIconsMod.applyAccountIconFix({ name: accName, icon: 'wallet', brand: 'meituan' });
    const fixed2 = accountIconsMod.applyIconOnly({ name: accName, icon: 'wallet', brand: 'meituan' });
    assert.strictEqual(fixed1.brand, expBrand, `applyAccountIconFix(${accName}).brand`);
    assert.strictEqual(fixed2.brand, expBrand, `applyIconOnly(${accName}).brand`);
  }

  // 京东 6 个子账户使用各自的真实 PNG（不套用京东大类 brand）
  const jdSubs = [
    ['京东白条', 'jd_baitiao'],
    ['京东钱包', 'jd_qianbao'],
    ['京东余额', 'jd_qianbao'],
    ['京东小金库', 'jd_xiaojinku'],
    ['小金库', 'jd_xiaojinku'],
    ['京东金条', 'jd_jintiao'],
    ['京东闪付', 'jd_shanfu'],
    ['京东亲密卡', 'jd_qinmika'],
    ['亲密卡', 'jd_qinmika'],
  ];
  for (const [accName, expBrand] of jdSubs) {
    assert.ok(pngBrandIds.has(expBrand), `brand missing in brandLogos.ts: ${expBrand}`);
    const brandPath = path.join(APP_ROOT, 'assets', 'brands', `${expBrand}.png`);
    assert.ok(fs.existsSync(brandPath) && fs.statSync(brandPath).size > 500, `missing brand PNG: ${brandPath}`);
    const fixed1 = accountIconsMod.applyAccountIconFix({ name: accName, icon: 'wallet', brand: 'jd' });
    const fixed2 = accountIconsMod.applyIconOnly({ name: accName, icon: 'wallet', brand: 'jd' });
    assert.strictEqual(fixed1.brand, expBrand, `applyAccountIconFix(${accName}).brand`);
    assert.strictEqual(fixed2.brand, expBrand, `applyIconOnly(${accName}).brand`);
  }

  // 抖音 5 个子账户使用各自的真实 PNG（不套用抖音大类 brand）
  const douyinSubs = [
    ['抖音钱包', 'dy_qianbao'],
    ['抖音支付', 'dy_qianbao'],
    ['抖音零钱', 'dy_qianbao'],
    ['抖音月付', 'dy_yuefu'],
    ['放心借', 'dy_fangxinjie'],
    ['抖音亲情卡', 'dy_qinqingka'],
    ['抖音理财', 'dy_licai'],
  ];
  for (const [accName, expBrand] of douyinSubs) {
    assert.ok(pngBrandIds.has(expBrand), `brand missing in brandLogos.ts: ${expBrand}`);
    const brandPath = path.join(APP_ROOT, 'assets', 'brands', `${expBrand}.png`);
    assert.ok(fs.existsSync(brandPath) && fs.statSync(brandPath).size > 500, `missing brand PNG: ${brandPath}`);
    const fixed1 = accountIconsMod.applyAccountIconFix({ name: accName, icon: 'wallet', brand: 'douyin' });
    const fixed2 = accountIconsMod.applyIconOnly({ name: accName, icon: 'wallet', brand: 'douyin' });
    assert.strictEqual(fixed1.brand, expBrand, `applyAccountIconFix(${accName}).brand`);
    assert.strictEqual(fixed2.brand, expBrand, `applyIconOnly(${accName}).brand`);
  }

  // 快手 3 个子账户使用各自的真实 PNG（不套用快手大类 brand）
  const kuaishouSubs = [
    ['快手钱包', 'ks_qianbao'],
    ['快手支付', 'ks_qianbao'],
    ['快手月付', 'ks_yuefu'],
    ['快手借钱', 'ks_jieqian'],
  ];
  for (const [accName, expBrand] of kuaishouSubs) {
    assert.ok(pngBrandIds.has(expBrand), `brand missing in brandLogos.ts: ${expBrand}`);
    const brandPath = path.join(APP_ROOT, 'assets', 'brands', `${expBrand}.png`);
    assert.ok(fs.existsSync(brandPath) && fs.statSync(brandPath).size > 500, `missing brand PNG: ${brandPath}`);
    const fixed1 = accountIconsMod.applyAccountIconFix({ name: accName, icon: 'wallet', brand: 'kuaishou' });
    const fixed2 = accountIconsMod.applyIconOnly({ name: accName, icon: 'wallet', brand: 'kuaishou' });
    assert.strictEqual(fixed1.brand, expBrand, `applyAccountIconFix(${accName}).brand`);
    assert.strictEqual(fixed2.brand, expBrand, `applyIconOnly(${accName}).brand`);
  }

  // QQ 3 个子账户使用各自的真实 PNG（不套用 QQ 大类 brand）
  const qqSubs = [
    ['QQ钱包', 'qq_qianbao'],
    ['Q币', 'qq_qbi'],
    ['QQ小金库', 'qq_xiaojinku'],
  ];
  for (const [accName, expBrand] of qqSubs) {
    assert.ok(pngBrandIds.has(expBrand), `brand missing in brandLogos.ts: ${expBrand}`);
    const brandPath = path.join(APP_ROOT, 'assets', 'brands', `${expBrand}.png`);
    assert.ok(fs.existsSync(brandPath) && fs.statSync(brandPath).size > 500, `missing brand PNG: ${brandPath}`);
    const fixed1 = accountIconsMod.applyAccountIconFix({ name: accName, icon: 'wallet', brand: 'qq' });
    const fixed2 = accountIconsMod.applyIconOnly({ name: accName, icon: 'wallet', brand: 'qq' });
    assert.strictEqual(fixed1.brand, expBrand, `applyAccountIconFix(${accName}).brand`);
    assert.strictEqual(fixed2.brand, expBrand, `applyIconOnly(${accName}).brand`);
  }

  // 云闪付/数字人民币保留统一风格白底 PNG，且归入银行分组
  for (const [accName, expBrand] of [['云闪付', 'unionpay'], ['数字人民币', 'ecny']]) {
    assert.ok(pngBrandIds.has(expBrand), `brand missing in brandLogos.ts: ${expBrand}`);
    const brandPath = path.join(APP_ROOT, 'assets', 'brands', `${expBrand}.png`);
    assert.ok(fs.existsSync(brandPath) && fs.statSync(brandPath).size > 500, `missing brand PNG: ${brandPath}`);
    assert.strictEqual(accountIconsMod.applyAccountIconFix({ name: accName, icon: 'wallet' }).brand, expBrand);
    assert.strictEqual(accountGroupsMod.guessGroup(accName), 'bank', `guessGroup(${accName})`);
  }

  // 投资理财模板中已移除朝朝宝
  assert.ok(!hs.includes("key: 'zhaozhaobao'"), 'zhaozhaobao should be removed from ALL_TEMPLATES');

  // 所有新增账户在 guessGroup 下分组正确
  const subAccounts = [
    ['微信亲属卡', 'wechat'],
    ['微信小金罐', 'wechat'],
    ['微信零花钱', 'wechat'],
    ['京东闪付', 'jd'],
    ['京东亲密卡', 'jd'],
    ['抖音亲情卡', 'douyin'],
    ['抖音理财', 'douyin'],
    ['快手钱包', 'kuaishou'],
    ['快手月付', 'kuaishou'],
    ['快手借钱', 'kuaishou'],
    ['QQ钱包', 'qq'],
    ['Q币', 'qq'],
    ['QQ小金库', 'qq'],
    ['支付宝亲情卡', 'alipay'],
    ['Apple Pay', 'prepaid'],
    ['校园卡', 'prepaid'],
    ['加油卡', 'prepaid'],
    ['朝朝宝', 'invest'],
    ['医保账户', 'invest'],
    ['消费贷', 'loan'],
    ['天津银行', 'bank'],
    ['长沙银行', 'bank'],
    ['郑州银行', 'bank'],
    ['徽商银行', 'bank'],
    ['重庆银行', 'bank'],
  ];
  for (const [name, expGroup] of subAccounts) {
    assert.strictEqual(accountGroupsMod.guessGroup(name), expGroup, `guessGroup(${name})`);
  }

  // 新账户识别：Apple Pay / 校园卡 / 医保账户 / 微信亲属卡
  const extraAccs = [
    { id: 'a_ap', name: 'Apple Pay', kind: 'asset', group: 'prepaid' },
    { id: 'a_cam', name: '校园卡', kind: 'asset', group: 'prepaid' },
    { id: 'a_med', name: '医保账户', kind: 'asset', group: 'invest' },
    { id: 'a_wxf', name: '微信亲属卡', kind: 'asset', group: 'wechat' },
    { id: 'a_zzb', name: '朝朝宝', kind: 'asset', group: 'invest' },
  ];
  assert.strictEqual(parser.parseSentence('星巴克 -32.00\n付款方式 Apple Pay', sampleCats, extraAccs).account?.id, 'a_ap');
  assert.strictEqual(parser.parseSentence('食堂午餐 -12.50\n付款方式 校园一卡通', sampleCats, extraAccs).account?.id, 'a_cam');
  assert.strictEqual(parser.parseSentence('益丰大药房 -48.00\n付款方式 医保个人账户', sampleCats, extraAccs).account?.id, 'a_med');
  assert.strictEqual(parser.parseSentence('超市买菜 -66.00\n支付方式 微信亲属卡', sampleCats, extraAccs).account?.id, 'a_wxf');
  assert.strictEqual(parser.parseSentence('朝朝宝买奶茶 15元', sampleCats, extraAccs).account?.id, 'a_zzb');
});

test('nativeAuto: deleted txn in trash blocks stale pre-delete queue item but allows newly recorded bill', () => {
  const nativeAutoMod = loadTsModule('src/nativeAuto.ts');
  const isDup = nativeAutoMod.isDuplicatePendingAutoEntry;
  const deletedAt = 1_700_000_100_000;
  const trashItem = {
    deletedAt,
    txn: {
      auto: true,
      amount: 1.34,
      merchant: '上海寻梦信息技术',
      rawText: '上海寻梦信息技术 +1.34',
      date: 1_700_000_000_000,
    },
  };

  // 1) 未删除流水存在同一笔：拦截重复
  assert.strictEqual(
    isDup({
      item: { amount: 1.34, createdAt: deletedAt + 5000 },
      raw: '上海寻梦信息技术 +1.34',
      txnDate: 1_700_000_000_000,
      merchantName: '上海寻梦信息技术',
      batchImported: [],
      txns: [trashItem.txn],
      trash: [],
    }),
    true
  );

  // 2) 记录在回收站里，但用户是删除后（createdAt > deletedAt）再次发起新记账：必须允许进入 App
  assert.strictEqual(
    isDup({
      item: { amount: 1.34, createdAt: deletedAt + 5000 },
      raw: '上海寻梦信息技术 +1.34',
      txnDate: 1_700_000_000_000,
      merchantName: '上海寻梦信息技术',
      batchImported: [],
      txns: [],
      trash: [trashItem],
    }),
    false
  );

  // 3) 记录在回收站里，且队列文件是删除前残留（createdAt <= deletedAt）：拦截，不复活已删账单
  assert.strictEqual(
    isDup({
      item: { amount: 1.34, createdAt: deletedAt - 5000 },
      raw: '上海寻梦信息技术 +1.34',
      txnDate: 1_700_000_000_000,
      merchantName: '上海寻梦信息技术',
      batchImported: [],
      txns: [],
      trash: [trashItem],
    }),
    true
  );
});

test('nativeSpeech: normalizeSpokenAccountingText converts colloquial Chinese money while protecting idioms', () => {
  const speechMod = loadTsModule('src/nativeSpeech.ts');
  const norm = speechMod.normalizeSpokenAccountingText;

  const cases = [
    ['今天中午吃面花了二十五块五。', '今天中午吃面花了25.5元', 25.5, 'expense'],
    ['星巴克三十八块！', '星巴克38元', 38, 'expense'],
    ['打车十二块八毛', '打车12.8元', 12.8, 'expense'],
    ['发工资八千五', '发工资8500', 8500, 'income'],
    ['余额宝买奶茶十五元', '余额宝买奶茶15元', 15, 'expense'],
    ['两百零五块', '205元', 205, 'expense'],
    ['一块五买冰棍', '1.5元买冰棍', 1.5, 'expense'],
    ['一卡通消费二十元', '一卡通消费20元', 20, 'expense'],
    ['万达广场三十八元', '万达广场38元', 38, 'expense'],
  ];

  for (const [spoken, expText, expAmt, expDir] of cases) {
    const out = norm(spoken);
    assert.strictEqual(out, expText, `spoken: ${spoken}`);
    const parsed = parser.parseSentence(out, sampleCats, sampleAccounts);
    assert.strictEqual(parsed.amount, expAmt, `amount for ${spoken} -> ${out}`);
    assert.strictEqual(parsed.direction ?? 'expense', expDir, `direction for ${spoken} -> ${out}`);
  }
  assert.strictEqual(norm('五毛'), '0.5元');
  assert.strictEqual(norm('一万二'), '12000');
});

test('store: CategoryManager & RuleEditor pure mutations validate nesting, duplicates, sortIndex & conflicts', () => {
  const storeMod = loadTsModule('src/store.tsx');
  const fresh = seedMod.buildSeedState();
  const rootExp = fresh.categories.find((c) => c.kind === 'expense' && !c.parentId);
  const leafExp = fresh.categories.find((c) => c.kind === 'expense' && !!c.parentId);
  assert(rootExp && leafExp);

  // 1) addCategory：拒空名、拒同级重名、拒挂在小类下形成三级分类、正确递增 sortIndex
  assert.ok(storeMod.applyAddCategory(fresh, { name: '   ', kind: 'expense', icon: 'tag', color: '#000' }).error);
  assert.ok(storeMod.applyAddCategory(fresh, { name: rootExp.name, kind: 'expense', icon: 'tag', color: '#000' }).error);
  assert.ok(storeMod.applyAddCategory(fresh, { name: '三级', kind: 'expense', parentId: leafExp.id, icon: 'tag', color: '#000' }).error);

  const addedChild = storeMod.applyAddCategory(fresh, {
    name: '自建小类',
    kind: 'expense',
    parentId: rootExp.id,
    icon: 'cafe',
    color: rootExp.color,
    keywords: ['手冲咖啡', '手冲咖啡', '  拿铁特调  '],
  });
  assert.strictEqual(addedChild.error, undefined);
  const created = addedChild.state.categories.find((c) => c.name === '自建小类');
  assert(created);
  assert.deepStrictEqual(created.keywords, ['自建小类', '手冲咖啡', '拿铁特调']);

  // 2) updateCategory：拒改名与同级撞名；启用小类时自动恢复被关闭的父级大类
  assert.ok(storeMod.applyUpdateCategory(addedChild.state, created.id, { name: leafExp.name }).error);
  let disabledRootState = storeMod.applyUpdateCategory(addedChild.state, rootExp.id, { enabled: false }).state;
  disabledRootState = storeMod.applyUpdateCategory(disabledRootState, created.id, { enabled: false }).state;
  const reEnabled = storeMod.applyUpdateCategory(disabledRootState, created.id, { enabled: true }).state;
  assert.strictEqual(reEnabled.categories.find((c) => c.id === rootExp.id)?.enabled, true);
  assert.strictEqual(reEnabled.categories.find((c) => c.id === created.id)?.enabled, true);

  // 3) removeCategory：拦截删除最后一个同类分类
  const onlyOneIncome = {
    ...fresh,
    categories: fresh.categories.filter((c) => c.kind === 'expense').concat([
      { id: 'only_inc', name: '唯一收入', kind: 'income', icon: 'cash', color: '#34C759', keywords: ['唯一收入'], sortIndex: 0, enabled: true },
    ]),
  };
  assert.ok(storeMod.applyRemoveCategory(onlyOneIncome, 'only_inc').error);

  // 4) applyUpdateRule & findRuleConflict：检测同目标/跨目标冲突，改名后去重并同步分类关键词
  const cat2 = fresh.categories.find((c) => c.kind === 'expense' && !!c.parentId && c.id !== leafExp.id);
  const ruleState = {
    ...fresh,
    rules: [
      { id: 'r1', kind: 'category', keyword: '蜜雪', targetId: leafExp.id, priority: 90, enabled: true, provenance: 'user', createdAt: 1 },
      { id: 'r2', kind: 'category', keyword: '茶百道', targetId: cat2.id, priority: 90, enabled: true, provenance: 'user', createdAt: 2 },
    ],
  };
  assert.strictEqual(
    storeMod.findRuleConflict(ruleState.rules, ruleState.categories, { kind: 'category', catKind: 'expense', keyword: '蜜雪', targetId: leafExp.id })?.type,
    'same'
  );
  assert.strictEqual(
    storeMod.findRuleConflict(ruleState.rules, ruleState.categories, { kind: 'category', catKind: 'expense', keyword: '蜜雪', targetId: cat2.id })?.type,
    'conflict'
  );
  const updatedRuleState = storeMod.applyUpdateRule(ruleState, 'r1', { keyword: '茶百道', targetId: leafExp.id });
  assert.strictEqual(updatedRuleState.rules.filter((r) => r.keyword === '茶百道').length, 1);
  assert.strictEqual(updatedRuleState.rules.find((r) => r.keyword === '茶百道')?.targetId, leafExp.id);
  assert(updatedRuleState.categories.find((c) => c.id === leafExp.id)?.keywords.includes('茶百道'));
});

test('withNativeSpeech: scopes bridging header & speech sources strictly to main app target', () => {
  const withNativeSpeech = require(path.join(__dirname, '..', 'plugins', 'withNativeSpeech.js'));
  const configs = {
    PROJ_DEBUG: { buildSettings: {} },
    PROJ_RELEASE: { buildSettings: {} },
    APP_DEBUG: { buildSettings: {} },
    APP_RELEASE: { buildSettings: {} },
    WIDGET_DEBUG: { buildSettings: {} },
    WIDGET_RELEASE: { buildSettings: {} },
  };
  const configLists = {
    PROJ_LIST: { buildConfigurations: [{ value: 'PROJ_DEBUG' }, { value: 'PROJ_RELEASE' }] },
    APP_LIST: { buildConfigurations: [{ value: 'APP_DEBUG' }, { value: 'APP_RELEASE' }] },
    WIDGET_LIST: { buildConfigurations: [{ value: 'WIDGET_DEBUG' }, { value: 'WIDGET_RELEASE' }] },
  };
  const nativeTargets = {
    WIDGET_TARGET: {
      name: 'BukajizhangWidget',
      productType: '"com.apple.product-type.app-extension"',
      buildConfigurationList: 'WIDGET_LIST',
    },
    APP_TARGET: {
      name: 'Bukajizhang',
      productType: '"com.apple.product-type.application"',
      buildConfigurationList: 'APP_LIST',
    },
  };
  const fileRefs = { 'REF_1_comment': 'comment' };
  const addedSources = [];
  const mockProject = {
    pbxNativeTargetSection: () => nativeTargets,
    pbxXCConfigurationList: () => configLists,
    pbxXCBuildConfigurationSection: () => configs,
    pbxFileReferenceSection: () => fileRefs,
    getFirstTarget: () => ({ uuid: 'WIDGET_TARGET' }),
    getFirstProject: () => ({ firstProject: { mainGroup: 'MAIN_GROUP' } }),
    findTargetKey: (name) => (name === 'Bukajizhang' ? 'APP_TARGET' : name === 'BukajizhangWidget' ? 'WIDGET_TARGET' : undefined),
    addSourceFile: (rel, opts, group) => {
      addedSources.push({ rel, target: opts?.target, group });
      fileRefs[`REF_${addedSources.length}`] = { path: `"${rel}"` };
    },
  };

  withNativeSpeech.applyXcodeSpeechConfig(mockProject, 'Bukajizhang');

  assert.deepStrictEqual(addedSources, [
    { rel: 'Bukajizhang/NativeSpeechModule.swift', target: 'APP_TARGET', group: 'MAIN_GROUP' },
    { rel: 'Bukajizhang/NativeSpeechModule.m', target: 'APP_TARGET', group: 'MAIN_GROUP' },
  ]);
  assert.strictEqual(configs.APP_DEBUG.buildSettings.SWIFT_OBJC_BRIDGING_HEADER, '"Bukajizhang/Bukajizhang-Bridging-Header.h"');
  assert.strictEqual(configs.APP_RELEASE.buildSettings.SWIFT_OBJC_BRIDGING_HEADER, '"Bukajizhang/Bukajizhang-Bridging-Header.h"');
  assert.strictEqual(configs.WIDGET_DEBUG.buildSettings.SWIFT_OBJC_BRIDGING_HEADER, undefined);
  assert.strictEqual(configs.WIDGET_RELEASE.buildSettings.SWIFT_OBJC_BRIDGING_HEADER, undefined);
  assert.strictEqual(configs.PROJ_DEBUG.buildSettings.SWIFT_OBJC_BRIDGING_HEADER, undefined);
  assert.strictEqual(configs.PROJ_RELEASE.buildSettings.SWIFT_OBJC_BRIDGING_HEADER, undefined);
});

test('localLlm: expanded Qwen/DeepSeek/Hunyuan catalog has valid GGUF URLs and sizes', () => {
  const localLlm = loadTsModule('src/ai/localLlm.ts');
  const models = localLlm.LLM_MODELS;
  const ids = new Set(models.map((m) => m.id));
  assert.strictEqual(ids.size, models.length, 'duplicate model IDs in LLM_MODELS');

  const qwen = models.filter((m) => m.family === 'qwen');
  const deepseek = models.filter((m) => m.family === 'deepseek');
  const hunyuan = models.filter((m) => m.family === 'hunyuan');
  assert.ok(qwen.length >= 4, `expected >= 4 qwen models, got ${qwen.length}`);
  assert.ok(deepseek.length >= 4, `expected >= 4 deepseek models, got ${deepseek.length}`);
  assert.ok(hunyuan.length >= 6, `expected >= 6 hunyuan models, got ${hunyuan.length}`);

  for (const m of models) {
    assert.ok(m.expectedBytes > 0 && m.minValidBytes > 0 && m.minValidBytes < m.expectedBytes, m.id);
    assert.ok(m.sources.length >= 2, `model ${m.id} needs >= 2 download sources`);
    for (const s of m.sources) {
      assert.ok(s.url.startsWith('https://') && s.url.endsWith('.gguf'), `bad URL for ${m.id}: ${s.url}`);
      if (s.url.includes('bartowski/tencent_Hunyuan')) {
        assert.ok(s.url.includes('/tencent_Hunyuan-'), `missing tencent_ filename prefix in ${s.url}`);
      }
    }
  }
});

test('store: applyResetRuleScope resets only the targeted scope while preserving all others & txns', () => {
  const storeMod = loadTsModule('src/store.tsx');
  const fresh = seedMod.buildSeedState();
  const expCat = fresh.categories.find((c) => c.kind === 'expense' && !!c.parentId);
  const incCat = fresh.categories.find((c) => c.kind === 'income' && !!c.parentId);
  const acc = fresh.accounts[0] ?? {
    id: 'acc_cmb',
    name: '招商银行',
    icon: 'card',
    kind: 'asset',
    group: 'bank',
    balance: 0,
    bankId: 'cmb',
  };
  assert(expCat && incCat && acc);

  const customExp = { id: 'u_exp', kind: 'category', keyword: '自定义支出店', targetId: expCat.id, priority: 95, enabled: true, provenance: 'user', createdAt: 1 };
  const customInc = { id: 'u_inc', kind: 'category', keyword: '自定义收入款', targetId: incCat.id, priority: 95, enabled: true, provenance: 'user', createdAt: 2 };
  const customAcc = { id: 'u_acc', kind: 'account', keyword: '自定义卡关键字', targetId: acc.id, priority: 95, enabled: true, provenance: 'user', createdAt: 3 };
  const parseRule = { id: 'p_1', kind: 'merchant_extract', pattern: '测试商户', enabled: true, createdAt: 4, hitCount: 0 };
  const parseProp = { id: 'pp_1', title: '测试建议', rule: parseRule, createdAt: 5 };
  const sampleTxn = { id: 't_1', amount: 18, merchant: '午饭', direction: 'expense', date: 1000, categoryId: expCat.id, accountId: acc.id, status: 'auto' };

  const seeded = {
    ...fresh,
    categories: fresh.categories.map((c) =>
      c.id === expCat.id ? { ...c, keywords: [...c.keywords, '自定义支出店'] } : c
    ),
    accounts: fresh.accounts.length > 0 ? fresh.accounts : [acc],
    txns: [sampleTxn],
    rules: [customExp, customInc, customAcc, ...fresh.rules],
    parseRules: [parseRule],
    parseProposals: [parseProp],
    proposals: [
      { id: 'pr_exp', kind: 'category', keyword: 'k1', targetId: expCat.id, createdAt: 1 },
      { id: 'pr_inc', kind: 'category', keyword: 'k2', targetId: incCat.id, createdAt: 2 },
      { id: 'pr_acc', kind: 'account', keyword: 'k3', targetId: acc.id, createdAt: 3 },
    ],
  };

  const afterExp = storeMod.applyResetRuleScope(seeded, 'expense', fresh);
  assert.strictEqual(afterExp.rules.some((r) => r.id === 'u_exp'), false);
  assert.strictEqual(
    afterExp.categories.find((c) => c.id === expCat.id)?.keywords.includes('自定义支出店'),
    false
  );
  assert.strictEqual(afterExp.rules.some((r) => r.id === 'u_inc'), true);
  assert.strictEqual(afterExp.rules.some((r) => r.id === 'u_acc'), true);
  assert.strictEqual(afterExp.parseRules.length, 1);
  assert.strictEqual(afterExp.txns.length, 1);

  const afterInc = storeMod.applyResetRuleScope(seeded, 'income', fresh);
  assert.strictEqual(afterInc.rules.some((r) => r.id === 'u_exp'), true);
  assert.strictEqual(afterInc.rules.some((r) => r.id === 'u_inc'), false);
  assert.strictEqual(afterInc.rules.some((r) => r.id === 'u_acc'), true);
  assert.strictEqual(afterInc.parseRules.length, 1);

  const afterAcc = storeMod.applyResetRuleScope(seeded, 'account', fresh);
  assert.strictEqual(afterAcc.rules.some((r) => r.id === 'u_exp'), true);
  assert.strictEqual(afterAcc.rules.some((r) => r.id === 'u_inc'), true);
  assert.strictEqual(afterAcc.rules.some((r) => r.id === 'u_acc'), false);
  assert.ok(afterAcc.rules.some((r) => r.kind === 'account' && r.provenance === 'seed'));

  const afterParse = storeMod.applyResetRuleScope(seeded, 'parse', fresh);
  assert.strictEqual(afterParse.parseRules.length, 0);
  assert.strictEqual(afterParse.parseProposals.length, 0);
  assert.strictEqual(afterParse.rules.some((r) => r.id === 'u_exp'), true);
  assert.strictEqual(afterParse.rules.some((r) => r.id === 'u_inc'), true);
  assert.strictEqual(afterParse.rules.some((r) => r.id === 'u_acc'), true);
  assert.strictEqual(afterParse.txns.length, 1);
});

test('self-audit: Q币充值 non-hijack, 借钱 PAY_STRONG, and renamed-template brand preservation', () => {
  const accs = [
    { id: 'a_wx', name: '微信零钱', kind: 'asset', group: 'wechat', icon: 'wallet', balance: 0, openingBalance: 0, sortIndex: 0 },
    { id: 'a_qbi', name: 'Q币', kind: 'asset', group: 'qq', icon: 'wallet', balance: 0, openingBalance: 0, sortIndex: 1 },
    { id: 'a_ksj', name: '快手借钱', kind: 'liability', group: 'kuaishou', icon: 'wallet', balance: 0, openingBalance: 0, sortIndex: 2 },
    { id: 'a_mtj', name: '美团借钱', kind: 'liability', group: 'meituan', icon: 'wallet', balance: 0, openingBalance: 0, sortIndex: 3 },
  ];
  const accRules = seedMod.buildAccountSeedRulesForAccounts(accs, true);

  // 1) 买 Q币 用微信支付，不应被 Q币账户规则误抢
  const buyQbi = engine.resolveAccountRule('腾讯充值 Q币充值 -30.00', accRules, accs);
  assert.strictEqual(buyQbi, undefined, 'bare Q币充值 should not falsely bind to Q币 account');
  const payQbi = engine.resolveAccountRule('Q币支付 -30.00', accRules, accs);
  assert.strictEqual(payQbi?.id, 'a_qbi', 'Q币支付 should bind to Q币 account');

  // 2) 付款方式含「快手借钱」「美团借钱」能被 PAY_STRONG 正确识别
  const ksBill = parser.parseSentence('快手小店 -50.00\n付款方式 快手借钱', sampleCats, accs, 'expense');
  assert.strictEqual(ksBill?.account?.id, 'a_ksj', '快手借钱 payment method should match');
  const mtBill = parser.parseSentence('美团外卖 -28.00\n付款方式 美团借钱', sampleCats, accs, 'expense');
  assert.strictEqual(mtBill?.account?.id, 'a_mtj', '美团借钱 payment method should match');

  // 3) 模板改名后（如 微信零钱(副号)）仍保留原模板 brand，不被 applyIconOnly 抹掉
  const renamed = accountIconsMod.applyIconOnly({
    name: '微信零钱(副号)',
    icon: 'wallet',
    brand: accountIconsMod.ACCOUNT_ICON_FIX['微信零钱'].brand,
  });
  assert.strictEqual(renamed.brand, 'wx_lingqian', 'renamed template account should retain wx_lingqian brand');

  // 4) store.tsx 中旧版 prepaid 云闪付/数字人民币迁移到 bank、旧默认分组顺序迁移到新版
  const storeSrc = fs.readFileSync(path.join(APP_ROOT, 'src', 'store.tsx'), 'utf8');
  assert.ok(storeSrc.includes("LEGACY_DEFAULT_GROUP_ORDERS"), 'store.tsx should migrate legacy default group order');
  assert.ok(storeSrc.includes("云闪付|数字人民币|数币"), 'store.tsx should migrate legacy prepaid unionpay/ecny to bank');
  assert.ok(storeSrc.includes("guessGroup(a.name"), 'store.tsx deriveGroup should delegate to guessGroup');
});

test('one-sentence accounting: buy/sell bidirectional direction & spoken time (早上/昨晚/八点半)', () => {
  const speechMod = loadTsModule('src/nativeSpeech.ts');
  const parseRulesMod = loadTsModule('src/parseRules.ts');
  const refNow = new Date(2026, 11, 9, 22, 0, 0).getTime(); // 2026-12-09 22:00:00
  const seedCats = seedMod.buildSeedState().categories;
  const accs = [
    { id: 'a_yeb', name: '余额宝', kind: 'asset', group: 'alipay', icon: 'wallet', balance: 0, openingBalance: 0, sortIndex: 0 },
    { id: 'a_wx', name: '微信零钱', kind: 'asset', group: 'wechat', icon: 'wallet', balance: 0, openingBalance: 0, sortIndex: 1 },
    { id: 'a_ali', name: '支付宝余额', kind: 'asset', group: 'alipay', icon: 'wallet', balance: 0, openingBalance: 0, sortIndex: 2 },
  ];

  // 1) 「早上吃了包子余额宝」与带金额版：识别时间为今天 08:00，方向支出，账户余额宝，商户干净为「包子」
  const r1 = parser.parseSentence('早上吃了包子余额宝', seedCats, accs, 'income', refNow);
  assert.strictEqual(r1.direction, 'expense', '早上吃了包子 should switch to expense');
  assert.strictEqual(r1.account?.id, 'a_yeb', '余额宝 account');
  assert.ok(r1.date, '早上 should parse a date');
  const d1 = new Date(r1.date);
  assert.strictEqual(d1.getFullYear(), 2026);
  assert.strictEqual(d1.getMonth(), 11);
  assert.strictEqual(d1.getDate(), 9);
  assert.strictEqual(d1.getHours(), 8);
  assert.strictEqual(d1.getMinutes(), 0);
  assert.strictEqual(r1.merchant, '包子', `merchant should be 包子, got ${r1.merchant}`);

  const r1Amt = parser.parseSentence('早上8点半吃了包子5元余额宝', seedCats, accs, 'expense', refNow);
  assert.strictEqual(r1Amt.amount, 5, 'clock hour 8点半 must not steal amount 5');
  assert.strictEqual(new Date(r1Amt.date).getHours(), 8);
  assert.strictEqual(new Date(r1Amt.date).getMinutes(), 30);

  // 语音听写保护钟点：早上八点半吃了包子五块余额宝
  const spk = speechMod.normalizeSpokenAccountingText('早上八点半吃了包子五块余额宝');
  assert.ok(spk.includes('八点半') && spk.includes('5元'), `spoken clock protected: ${spk}`);
  const rSpk = parser.parseSentence(spk, seedCats, accs, 'expense', refNow);
  assert.strictEqual(rSpk.amount, 5);
  assert.strictEqual(new Date(rSpk.date).getHours(), 8);
  assert.strictEqual(new Date(rSpk.date).getMinutes(), 30);

  // 2) 卖出 / 卖了 / 卖 → 自动切到收入（即便当前在支出页签），且命中收入分类
  for (const s of ['卖出二手耳机 120 微信零钱', '卖废品 35 微信零钱', '卖了本书 28 微信零钱']) {
    const r = parser.parseSentence(s, seedCats, accs, 'expense', refNow);
    assert.strictEqual(r.direction, 'income', `${s} should be income`);
    assert.strictEqual(r.account?.id, 'a_wx', `${s} account`);
  }
  const rSellNoAmt = parser.parseSentence('卖出旧手机', seedCats, accs, 'expense', refNow);
  assert.strictEqual(rSellNoAmt.direction, 'income', '卖出旧手机 without amount should still switch to income');

  // 3) 买入 / 买了 / 买 → 自动切到支出（即便当前在收入页签）
  for (const s of ['买入耳机 299 微信零钱', '买了杯奶茶 18 余额宝', '买菜 25 微信零钱']) {
    const r = parser.parseSentence(s, seedCats, accs, 'income', refNow);
    assert.strictEqual(r.direction, 'expense', `${s} should switch from income to expense`);
  }

  // 4) 含「卖」但实为支出的复合词绝不误判为收入
  for (const s of ['外卖 28 微信零钱', '小卖部 6 余额宝', '好特卖 19.9 余额宝']) {
    const r = parser.parseSentence(s, seedCats, accs, 'income', refNow);
    assert.strictEqual(r.direction, 'expense', `${s} must be expense`);
  }

  // 5) 复合动作冲突裁决：「外卖退款」→ 收入、「把买的耳机卖了」→ 收入
  assert.strictEqual(parser.detectSentenceDirection('外卖退款 28'), 'income');
  assert.strictEqual(parser.detectSentenceDirection('把买的耳机卖了 200'), 'income');
  assert.strictEqual(parser.detectSentenceDirection('卖书的钱买了奶茶 18'), 'expense');

  // 6) 昨晚 / 昨天下午三点 相对日期时间解析
  const rYest = parser.parseSentence('昨晚卖了旧书 30 微信零钱', seedCats, accs, 'expense', refNow);
  assert.strictEqual(rYest.direction, 'income');
  assert.strictEqual(rYest.amount, 30);
  const dYest = new Date(rYest.date);
  assert.strictEqual(dYest.getDate(), 8);
  assert.strictEqual(dYest.getHours(), 19);
  assert.strictEqual(dYest.getMinutes(), 30);

  const spkYest = speechMod.normalizeSpokenAccountingText('昨天下午三点打车二十五块支付宝余额');
  const rYestPm = parser.parseSentence(spkYest, seedCats, accs, 'income', refNow);
  assert.strictEqual(rYestPm.direction, 'expense');
  assert.strictEqual(rYestPm.amount, 25);
  assert.strictEqual(new Date(rYestPm.date).getDate(), 8);
  assert.strictEqual(new Date(rYestPm.date).getHours(), 15);
  assert.strictEqual(parseRulesMod.formatRelativeDateTimeLabel(rYestPm.date, refNow), '昨天 15:00');

  // 7) 红队边界：早上8点5块（不吞5块为08:05）、一大早一点半（clockSpan不误定位）、晚上12点、量词不抢金额
  const r8p5 = parser.parseSentence('早上8点5块余额宝', seedCats, accs, 'expense', refNow);
  assert.strictEqual(r8p5.amount, 5, '早上8点5块 amount must be 5, not swallowed as 08:05');
  assert.strictEqual(new Date(r8p5.date).getHours(), 8);
  assert.strictEqual(new Date(r8p5.date).getMinutes(), 0);

  const rEarly = parser.parseSentence('一大早一点半吃了面15元', seedCats, accs, 'expense', refNow);
  assert.strictEqual(rEarly.amount, 15, '一大早一点半吃了面15元 amount');
  assert.strictEqual(new Date(rEarly.date).getHours(), 1);
  assert.strictEqual(new Date(rEarly.date).getMinutes(), 30);

  const rMidn = parser.parseSentence('晚上12点点外卖38元', seedCats, accs, 'expense', refNow);
  assert.strictEqual(rMidn.direction, 'expense');
  assert.strictEqual(rMidn.amount, 38);
  assert.strictEqual(new Date(rMidn.date).getHours(), 23);
  assert.strictEqual(new Date(rMidn.date).getMinutes(), 59);

  const spkQty = speechMod.normalizeSpokenAccountingText('买了三个包子五块');
  assert.ok(spkQty.includes('三个') && spkQty.includes('5元'), `classifier protected: ${spkQty}`);
  const rQty = parser.parseSentence('买了2个包子 5', seedCats, accs, 'income', refNow);
  assert.strictEqual(rQty.direction, 'expense');
  assert.strictEqual(rQty.amount, 5, 'quantity 2个 must not beat amount 5');

  assert.strictEqual(parser.detectSentenceDirection('退票费 15'), 'expense');
  assert.strictEqual(parser.detectSentenceDirection('闲鱼出个键盘 200'), 'income');
  assert.strictEqual(parser.detectSentenceDirection('回血 150'), 'income');
  const rJustNow = parser.parseSentence('刚才吃了牛肉面 18', seedCats, accs, 'expense', refNow);
  assert.strictEqual(rJustNow.merchant, '牛肉面');
});

test('one-sentence accounting v2: 下午1.30 / 一点半 / 两点零五 / 月日星期 / 手打中文金额 / 信用卡与银行简称', () => {
  const parseRulesMod = loadTsModule('src/parseRules.ts');
  const refNow = new Date(2026, 11, 9, 22, 58, 0).getTime(); // 2026-12-09 22:58:00 (周三)
  const seedCats = seedMod.buildSeedState().categories;
  const accs = [
    { id: 'a_yeb', name: '余额宝', kind: 'asset', group: 'alipay', icon: 'wallet', balance: 0, openingBalance: 0, sortIndex: 0 },
    { id: 'a_wx', name: '微信零钱', kind: 'asset', group: 'wechat', icon: 'wallet', balance: 0, openingBalance: 0, sortIndex: 1 },
    { id: 'a_cmb', name: '招商银行储蓄卡', kind: 'asset', group: 'bank', icon: 'card', balance: 0, openingBalance: 0, sortIndex: 2 },
    { id: 'a_ccb_cc', name: '建设银行信用卡', kind: 'liability', cardType: 'credit', group: 'bank', icon: 'card', balance: 0, openingBalance: 0, sortIndex: 3 },
  ];

  // 1) 点号分隔时间（下午1.30）不被误识别为金额 1.3；反例「下午花了1.30」「下午1.30元」「买奶茶1.30」仍正确识别为金额 1.3
  const rDot1 = parser.parseSentence('下午1.30买咖啡25', seedCats, accs, 'expense', refNow);
  assert.strictEqual(rDot1.amount, 25);
  assert.strictEqual(parseRulesMod.formatRelativeDateTimeLabel(rDot1.date, refNow), '今天 13:30');
  assert.strictEqual(rDot1.merchant, '咖啡');

  const rDot2 = parser.parseSentence('下午1.30喝奶茶', seedCats, accs, 'income', refNow);
  assert.strictEqual(rDot2.amount, undefined);
  assert.strictEqual(rDot2.direction, 'expense');
  assert.strictEqual(parseRulesMod.formatRelativeDateTimeLabel(rDot2.date, refNow), '今天 13:30');
  assert.strictEqual(rDot2.merchant, '奶茶');

  const rDotMoney1 = parser.parseSentence('下午花了1.30', seedCats, accs, 'expense', refNow);
  assert.strictEqual(rDotMoney1.amount, 1.3);
  const rDotMoney2 = parser.parseSentence('下午1.30元', seedCats, accs, 'expense', refNow);
  assert.strictEqual(rDotMoney2.amount, 1.3);
  const rDotMoney3 = parser.parseSentence('买奶茶1.30', seedCats, accs, 'expense', refNow);
  assert.strictEqual(rDotMoney3.amount, 1.3);
  assert.strictEqual(rDotMoney3.date, undefined);

  const rBareDot = parser.parseSentence('1.30买奶茶15', seedCats, accs, 'expense', refNow);
  assert.strictEqual(rBareDot.amount, 15);
  assert.strictEqual(parseRulesMod.formatRelativeDateTimeLabel(rBareDot.date, refNow), '今天 13:30');
  assert.strictEqual(rBareDot.merchant, '奶茶');

  // 2) 裸「一点半」「三点一刻」「两点零五」在白天/晚间自动归为下午 13:30 / 15:15 / 14:05，且不破坏「下午茶」「一点点」
  const rHalf = parser.parseSentence('一点半买奶茶15', seedCats, accs, 'expense', refNow);
  assert.strictEqual(rHalf.amount, 15);
  assert.strictEqual(parseRulesMod.formatRelativeDateTimeLabel(rHalf.date, refNow), '今天 13:30');
  assert.strictEqual(rHalf.merchant, '奶茶');

  const rPmHalf = parser.parseSentence('下午一点半买奶茶15', seedCats, accs, 'expense', refNow);
  assert.strictEqual(rPmHalf.merchant, '奶茶', 'merchant must not keep 一点半');
  assert.strictEqual(parseRulesMod.formatRelativeDateTimeLabel(rPmHalf.date, refNow), '今天 13:30');

  const rDawnHalf = parser.parseSentence('凌晨一点半吃夜宵28', seedCats, accs, 'expense', refNow);
  assert.strictEqual(parseRulesMod.formatRelativeDateTimeLabel(rDawnHalf.date, refNow), '今天 01:30');

  const rTea = parser.parseSentence('三点一刻喝下午茶32', seedCats, accs, 'income', refNow);
  assert.strictEqual(rTea.amount, 32);
  assert.strictEqual(rTea.direction, 'expense');
  assert.strictEqual(parseRulesMod.formatRelativeDateTimeLabel(rTea.date, refNow), '今天 15:15');
  assert.strictEqual(rTea.merchant, '下午茶');

  const rZeroFive = parser.parseSentence('两点零五买水3块', seedCats, accs, 'expense', refNow);
  assert.strictEqual(rZeroFive.amount, 3);
  assert.strictEqual(parseRulesMod.formatRelativeDateTimeLabel(rZeroFive.date, refNow), '今天 14:05');

  const rYdd = parser.parseSentence('买了一杯一点点奶茶18', seedCats, accs, 'expense', refNow);
  assert.strictEqual(rYdd.amount, 18);
  assert.strictEqual(rYdd.date, undefined);
  assert.strictEqual(rYdd.merchant, '一点点奶茶');

  // 3) 月日与星期口语日期（12月8号 / 上周五）且不抢金额
  const rMd = parser.parseSentence('12月8号下午1.30买衣服299', seedCats, accs, 'expense', refNow);
  assert.strictEqual(rMd.amount, 299);
  assert.strictEqual(parseRulesMod.formatRelativeDateTimeLabel(rMd.date, refNow), '昨天 13:30');
  assert.strictEqual(rMd.merchant, '衣服');

  const rMdNoAmt = parser.parseSentence('12月8号买衣服', seedCats, accs, 'expense', refNow);
  assert.strictEqual(rMdNoAmt.amount, undefined);
  assert.strictEqual(parseRulesMod.formatRelativeDateTimeLabel(rMdNoAmt.date, refNow), '昨天 12:00');

  const rWeek = parser.parseSentence('上周五晚上吃饭120', seedCats, accs, 'income', refNow);
  assert.strictEqual(rWeek.amount, 120);
  assert.strictEqual(rWeek.direction, 'expense');
  assert.strictEqual(parseRulesMod.formatRelativeDateTimeLabel(rWeek.date, refNow), '12月4日 19:30');

  // 4) 键盘直接输入中文数字金额（五块 / 二十五块五 / 六十八）
  const rZh1 = parser.parseSentence('早上八点半吃包子五块', seedCats, accs, 'income', refNow);
  assert.strictEqual(rZh1.amount, 5);
  assert.strictEqual(rZh1.direction, 'expense');
  assert.strictEqual(parseRulesMod.formatRelativeDateTimeLabel(rZh1.date, refNow), '今天 08:30');
  assert.strictEqual(rZh1.merchant, '包子');

  const rZh2 = parser.parseSentence('前天中午买水果二十五块五', seedCats, accs, 'expense', refNow);
  assert.strictEqual(rZh2.amount, 25.5);
  assert.strictEqual(parseRulesMod.formatRelativeDateTimeLabel(rZh2.date, refNow), '前天 12:00');
  assert.strictEqual(rZh2.merchant, '水果');

  const rZh3 = parser.parseSentence('今天早上买了两个包子花了五块钱用余额宝', seedCats, accs, 'expense', refNow);
  assert.strictEqual(rZh3.amount, 5);
  assert.strictEqual(rZh3.account?.id, 'a_yeb');
  assert.strictEqual(rZh3.merchant, '包子');

  const rZh4 = parser.parseSentence('刚打车去机场花了六十八', seedCats, accs, 'income', refNow);
  assert.strictEqual(rZh4.amount, 68);
  assert.strictEqual(rZh4.direction, 'expense');
  assert.strictEqual(rZh4.merchant, '打车去机场');

  // 5) 银行简称 + 信用卡/交通卡行不误杀金额 + 给某人转账识别支出
  const rCard = parser.parseSentence('建行信用卡买电脑5999', seedCats, accs, 'expense', refNow);
  assert.strictEqual(rCard.amount, 5999);
  assert.strictEqual(rCard.account?.id, 'a_ccb_cc');
  assert.strictEqual(rCard.merchant, '电脑');

  const rSal = parser.parseSentence('工资到账8500招行', seedCats, accs, 'expense', refNow);
  assert.strictEqual(rSal.amount, 8500);
  assert.strictEqual(rSal.direction, 'income');
  assert.strictEqual(rSal.account?.id, 'a_cmb');
  assert.strictEqual(rSal.merchant, '工资到账');

  const rMetro = parser.parseSentence('买交通卡50', seedCats, accs, 'expense', refNow);
  assert.strictEqual(rMetro.amount, 50);
  assert.strictEqual(rMetro.account, undefined);

  const rMom = parser.parseSentence('微信给妈妈转了500', seedCats, accs, 'income', refNow);
  assert.strictEqual(rMom.amount, 500);
  assert.strictEqual(rMom.direction, 'expense');
  assert.strictEqual(rMom.account?.id, 'a_wx');
});

test('real-bill evolution: 36 sample bills across 10 platforms (CCB/CMB/Alipay/WeChat/Meituan/WeBank/JD/UnionPay/Huabei/Douyin)', () => {
  const seed = seedMod.buildSeedState();
  const seedCats = seed.categories;
  const userAccounts = [
    { id: 'u_yeb', name: '余额宝', kind: 'asset', group: 'alipay', icon: 'wallet', balance: 0, openingBalance: 0, sortIndex: 0 },
    { id: 'u_zfb', name: '支付宝余额', kind: 'asset', group: 'alipay', icon: 'wallet', balance: 0, openingBalance: 0, sortIndex: 1 },
    { id: 'u_hb', name: '花呗', kind: 'liability', group: 'alipay', icon: 'credit', balance: 0, openingBalance: 0, sortIndex: 2 },
    { id: 'u_wxlq', name: '微信零钱', kind: 'asset', group: 'wechat', icon: 'wallet', balance: 0, openingBalance: 0, sortIndex: 3 },
    { id: 'u_lqt', name: '零钱通', kind: 'asset', group: 'wechat', icon: 'wallet', balance: 0, openingBalance: 0, sortIndex: 4 },
    { id: 'u_cmb', name: '招商银行储蓄卡', kind: 'asset', group: 'bank', cardType: 'debit', cardTail: '8842', icon: 'card', balance: 0, openingBalance: 0, sortIndex: 5 },
    { id: 'u_ccb', name: '建设银行储蓄卡', kind: 'asset', group: 'bank', cardType: 'debit', cardTail: '6618', icon: 'card', balance: 0, openingBalance: 0, sortIndex: 6 },
    { id: 'u_wb', name: '微众银行储蓄卡', kind: 'asset', group: 'bank', cardType: 'debit', cardTail: '2048', icon: 'card', balance: 0, openingBalance: 0, sortIndex: 7 },
    { id: 'u_mtyf', name: '美团月付', kind: 'liability', group: 'meituan', icon: 'credit', balance: 0, openingBalance: 0, sortIndex: 8 },
    { id: 'u_jdbt', name: '京东白条', kind: 'liability', group: 'jd', icon: 'credit', balance: 0, openingBalance: 0, sortIndex: 9 },
    { id: 'u_jdqb', name: '京东钱包', kind: 'asset', group: 'jd', icon: 'wallet', balance: 0, openingBalance: 0, sortIndex: 10 },
    { id: 'u_dyyf', name: '抖音月付', kind: 'liability', group: 'douyin', icon: 'credit', balance: 0, openingBalance: 0, sortIndex: 11 },
    { id: 'u_fxj', name: '放心借', kind: 'liability', group: 'douyin', icon: 'credit', balance: 0, openingBalance: 0, sortIndex: 12 },
  ];

  const cases = [
    // 图二：建行折行居中「交易对象: 付）」
    {
      name: '图二·建行星河理工大学折行',
      text: '详情\n支出\n¥ -20.00\n您尾号为6618的储蓄账户最新交易提醒:\n交易币种: 人民币\n交易时间: 2026/12/10 09:05:53\n交易类型: 支出\n交易金额: 20.00\n星河理工大学（无感支\n交易对象: 付）\n交易摘要: 银联无卡支付\n可用余额: 16.49\n赚到钱再放心花!\n活钱管理就用龙钱宝1号',
      expect: { amount: 20, direction: 'expense', merchant: '星河理工大学', account: '建设银行储蓄卡' },
    },
    // 图三：招行「张**」脱敏主标题 + 6214********8842 掩码卡号
    {
      name: '图三·招行抖音极速版提现',
      text: '[主标题] 张**\n[主金额] + ¥ 0.30\n交易详情\n张**\n+ ¥ 0.30\n查看余额， 请登录\n交易卡号 6214********8842\n交易时间 2026-12-10 00:38:17\n付款账号 61***********38\n付款银行 中国银联成员机构\n交易摘要 抖音极速版提现\n交易备注 抖音极速版提现\n银行交易类型 银联代付',
      expect: { amount: 0.3, direction: 'income', merchant: '抖音极速版提现', account: '招商银行储蓄卡' },
    },
    // 支付宝普通消费（IMG_4231 / IMG_4232）
    {
      name: 'IMG_4231·支付宝餐饮',
      text: '[主标题] 土豆泥小牛饭\n[主金额] -16.90\n账单详情\n土豆泥小牛饭\n-16.90\n交易成功\n付款方式 余额宝\n商品说明 土豆泥小牛饭外卖订单\n支付时间 2026-12-09 18:15:20',
      expect: { amount: 16.9, direction: 'expense', merchant: '土豆泥小牛饭', account: '余额宝' },
    },
    {
      name: 'IMG_4232·支付宝成都天府通',
      text: '[主标题] 成都天府通\n[主金额] -2.00\n账单详情\n成都天府通\n-2.00\n交易成功\n付款方式 余额宝\n商品说明 成都地铁乘车\n支付时间 2026-12-08 08:42:11',
      expect: { amount: 2, direction: 'expense', merchant: '成都天府通', account: '余额宝' },
    },
    // 微信商家转账收入（IMG_4233，含无结构化主标题原生 OCR 版）
    {
      name: 'IMG_4233·微信商家转账来自拼多多',
      text: '[主标题] 商家转账-来自拼多多\n[主金额] +1.34\n全部账单\n商家转账-来自拼多多\n+1.34\n当前状态 已存入零钱\n收款方式 零钱\n转账时间 2026-12-10 00:02:15\n付款商家 拼多多',
      expect: { amount: 1.34, direction: 'income', merchant: '商家转账-来自拼多多', account: '微信零钱' },
    },
    {
      name: 'IMG_4233_raw·微信无结构化主标题商家转账',
      text: '全部账单\n商家转账-来自拼多多\n+1.34\n当前状态 已存入零钱\n收款方式 零钱\n转账时间 2026-12-10 00:02:15\n付款商家 拼多多',
      expect: { amount: 1.34, direction: 'income', merchant: '商家转账-来自拼多多', account: '微信零钱' },
    },
    // 微信美团先骑后付（IMG_4234）
    {
      name: 'IMG_4234·微信美团先骑后付',
      text: '[主标题] 美团\n[主金额] -2.00\n美团\n-2.00\n当前状态 支付成功\n支付时间 2026年12月07日 16:40:12\n商品 美团先骑后付\n商户全称 北京三快在线科技有限公司\n支付方式 零钱通',
      expect: { amount: 2, direction: 'expense', merchant: '美团骑行', account: '零钱通' },
    },
    {
      name: 'IMG_4234_raw·微信无结构化主标题美团先骑后付',
      text: '美团\n-2.00\n当前状态 支付成功\n商品 美团先骑后付\n商户全称 北京三快在线科技有限公司\n支付方式 零钱通\n支付时间 2026-12-07 16:40:12',
      expect: { amount: 2, direction: 'expense', merchant: '美团骑行', account: '零钱通' },
    },
    // 微信部分退款抑制（IMG_4235）
    {
      name: 'IMG_4235·微信部分退款不抢金额',
      text: '[主标题] 星河机电工程\n[主金额] -1.00\n星河机电工程\n-1.00\n当前状态 已退款¥0.85\n退款记录 已退款¥0.85\n支付方式 零钱通\n支付时间 2026-12-06 11:20:03',
      expect: { amount: 1, direction: 'expense', merchant: '星河机电工程', account: '零钱通' },
    },
    // 招行本人互转转出 & 转入（IMG_4236 / IMG_4237）
    {
      name: 'IMG_4236·招行转出至微众本人互转',
      text: '[主标题] 张**\n[主金额] - ¥ 520.00\n交易详情\n张**\n- ¥ 520.00\n交易卡号 6214********8842\n交易时间 2026-12-08 10:11:22\n收款账号 6236********2048\n收款银行 深圳前海微众银行\n交易摘要 转账给自己\n银行交易类型 招行转账',
      expect: { amount: 520, direction: 'transfer', from: '招商银行储蓄卡', to: '微众银行储蓄卡' },
    },
    {
      name: 'IMG_4237·招行收到微众本人互转',
      text: '[主标题] 张**\n[主金额] + ¥ 330.00\n交易详情\n张**\n+ ¥ 330.00\n交易卡号 6214********8842\n交易时间 2026-12-08 15:22:01\n付款账号 6236********2048\n付款银行 深圳前海微众银行\n交易摘要 转账给自己\n银行交易类型 他行转入',
      expect: { amount: 330, direction: 'transfer', from: '微众银行储蓄卡', to: '招商银行储蓄卡' },
    },
    // 招行普通消费（IMG_4238）
    {
      name: 'IMG_4238·招行星河理工大学消费',
      text: '[主标题] 星河理工大学\n[主金额] - ¥ 9.87\n交易详情\n星河理工大学\n- ¥ 9.87\n交易卡号 6214********8842\n交易时间 2026-12-09 12:10:05\n交易摘要 星河理工大学食堂\n银行交易类型 消费',
      expect: { amount: 9.87, direction: 'expense', merchant: '星河理工大学', account: '招商银行储蓄卡' },
    },
    // 建行外币英文商户（IMG_4239）
    {
      name: 'IMG_4239·建行GOOGLE Singapore',
      text: '详情\n支出\n¥ -75.07\n您尾号为6618的储蓄账户最新交易提醒:\n交易币种: 人民币\n交易时间: 2026/12/09 16:40:12\n交易类型: 支出\n交易金额: 75.07\n交易对象: GOOGLE Singapore\n交易摘要: 消费\n可用余额: 36.49',
      expect: { amount: 75.07, direction: 'expense', merchant: 'GOOGLE Singapore', account: '建设银行储蓄卡' },
    },
    // 美团月付还款（IMG_4240 / IMG_4241）与消费（IMG_4242–4245）
    {
      name: 'IMG_4240·美团月付还款建行',
      text: '[主标题] 美团月付还款\n[主金额] -53.67\n账单详情\n美团月付还款\n-53.67\n还款成功\n付款方式 建设银行储蓄卡(6618)\n还款到 美团月付\n还款时间 2026-12-08 09:00:11',
      expect: { amount: 53.67, direction: 'transfer', from: '建设银行储蓄卡', to: '美团月付' },
    },
    {
      name: 'IMG_4241·美团月付还款微信',
      text: '[主标题] 美团月付还款\n[主金额] 115.86\n还款详情\n美团月付还款\n115.86\n还款成功\n付款方式 微信\n还款到 美团月付\n还款时间 2026-12-05 14:22:00',
      expect: { amount: 115.86, direction: 'transfer', from: '微信零钱', to: '美团月付' },
    },
    {
      name: 'IMG_4242·美团月付餐饮',
      text: '[主标题] 西北滩羊宴\n[主金额] -40.00\n西北滩羊宴\n-40.00\n交易成功\n付款方式 美团月付\n支付优惠 -5.00\n计入2026年12月账单，还款日1月8日',
      expect: { amount: 40, direction: 'expense', merchant: '西北滩羊宴', account: '美团月付' },
    },
    {
      name: 'IMG_4243·美团骑行微信支付',
      text: '[主标题] 美团骑行\n[主金额] -4.50\n美团骑行\n-4.50\n支付成功\n付款方式 微信\n交易时间 2026-12-07 19:12:33',
      expect: { amount: 4.5, direction: 'expense', merchant: '美团骑行', account: '微信零钱' },
    },
    // 微众银行赎回消费（IMG_4246–4250）
    {
      name: 'IMG_4246·微众银行赎回拼多多',
      text: '[主标题] 赎回\n[主金额] -29.90\n动账详情\n赎回\n-29.90\n商户名称 拼多多平台商户\n付款账户 活期+\n创建时间 2026-12-06 20:15:00',
      expect: { amount: 29.9, direction: 'expense', merchant: '拼多多平台商户', account: '微众银行储蓄卡' },
    },
    {
      name: 'IMG_4248·微众银行赎回飞猪旅行',
      text: '[主标题] 赎回\n[主金额] -188.00\n动账详情\n赎回\n-188.00\n商户名称 飞猪旅行\n付款账户 活期+\n创建时间 2026-12-04 11:05:10',
      expect: { amount: 188, direction: 'expense', merchant: '飞猪旅行', account: '微众银行储蓄卡' },
    },
    // 京东白条主动还款 & 白条|信用购 & 京东余额提现（IMG_4251–4256）
    {
      name: 'IMG_4251·京东白条主动还款',
      text: '[主标题] 白条主动还款\n[主金额] 78.92\n还款成功\n白条主动还款\n78.92\n付款方式 建设银行储蓄卡(6618)\n恢复可用额度 78.92\n还款时间 2026-12-09 08:30:10',
      expect: { amount: 78.92, direction: 'transfer', from: '建设银行储蓄卡', to: '京东白条' },
    },
    {
      name: 'IMG_4252·京东外卖白条信用购',
      text: '[主标题] 京东外卖\n[主金额] -13.54\n账单详情\n京东外卖\n-13.54\n交易成功\n付款方式 白条|信用购\n服务详情 汉堡王双层皇堡套餐\n支付时间 2026-12-08 12:15:00',
      expect: { amount: 13.54, direction: 'expense', merchant: '京东外卖', account: '京东白条', goodsIncludes: '汉堡' },
    },
    {
      name: 'IMG_4253·京东平台商户服务详情回力男鞋',
      text: '[主标题] 京东平台商户\n[主金额] -70.37\n账单详情\n京东平台商户\n-70.37\n交易成功\n付款方式 白条|信用购\n服务详情 回力男鞋冬季加绒运动鞋\n支付时间 2026-12-07 21:05:44',
      expect: { amount: 70.37, direction: 'expense', merchant: '京东平台商户', account: '京东白条', goodsIncludes: '回力男鞋' },
    },
    {
      name: 'IMG_4254·京东余额提现互转',
      text: '[主标题] 京东余额提现\n[主金额] 53.49\n提现成功\n京东余额提现\n53.49\n提现至 招商银行储蓄卡(8842)\n到账时间 2026-12-06 16:00:00',
      expect: { amount: 53.49, direction: 'transfer', from: '京东钱包', to: '招商银行储蓄卡' },
    },
    // 云闪付 [6618]/[8842]/[2048]（IMG_4257–4259）
    {
      name: 'IMG_4257·云闪付消费方括号尾号',
      text: '[主标题] 星河理工大学\n[主金额] -12.50\n银联交易详情\n星河理工大学\n-12.50\n交易类别 消费\n卡号 [6618]\n交易时间 2026-12-09 11:45:00',
      expect: { amount: 12.5, direction: 'expense', merchant: '星河理工大学', account: '建设银行储蓄卡' },
    },
    {
      name: 'IMG_4259·云闪付入账方括号尾号',
      text: '[主标题] 抖音极速版提现\n[主金额] +0.50\n银联交易详情\n抖音极速版提现\n+0.50\n交易类别 入账\n卡号 [8842]\n交易时间 2026-12-09 02:14:00',
      expect: { amount: 0.5, direction: 'income', merchant: '抖音极速版提现', account: '招商银行储蓄卡' },
    },
    // 花呗主动还款（IMG_4260）
    {
      name: 'IMG_4260·花呗主动还款',
      text: '[主标题] 花呗2026年04月主动还款\n[主金额] -42.69\n账单详情\n花呗2026年04月主动还款\n-42.69\n还款成功\n付款方式 招商银行储蓄卡(8842)\n还款时间 2026-12-08 09:30:00',
      expect: { amount: 42.69, direction: 'transfer', from: '招商银行储蓄卡', to: '花呗' },
    },
    // 抖音放心借还款 / 音符提现 / 抖音月付红包抑制 / 抖音支付嵌套建行尾号（IMG_4261–4264）
    {
      name: 'IMG_4261·抖音放心借还款',
      text: '[主标题] 放心借\n[主金额] 174.59\n还款详情\n放心借\n174.59\n还款成功\n付款方式 建设银行储蓄卡(6618)\n还款时间 2026-12-08 10:00:00',
      expect: { amount: 174.59, direction: 'transfer', from: '建设银行储蓄卡', to: '放心借' },
    },
    {
      name: 'IMG_4262·抖音音符提现到银行卡',
      text: '[主标题] 音符提现到银行卡\n[主金额] 0.30\n提现详情\n音符提现到银行卡\n0.30\n提现成功\n到账方式 招商银行储蓄卡(8842)\n到账时间 2026-12-09 02:10:00',
      expect: { amount: 0.3, direction: 'income', merchant: '音符提现到银行卡', account: '招商银行储蓄卡' },
    },
    {
      name: 'IMG_4263·抖音月付16元支付红包不抢金额',
      text: '[主标题] 福州塔斯汀\n[主金额] -12.90\n福州塔斯汀\n-12.90\n交易成功\n付款方式 抖音月付\n商品订单 香辣鸡腿堡单人餐\n参与问卷有机会获得16元支付红包\n支付时间 2026-12-07 18:30:00',
      expect: { amount: 12.9, direction: 'expense', merchant: '福州塔斯汀', account: '抖音月付', goodsIncludes: '香辣鸡腿堡' },
    },
    {
      name: 'IMG_4264·抖音支付建行储蓄卡6618',
      text: '[主标题] 手机充值\n[主金额] -9.64\n手机充值\n-9.64\n极速支付成功\n付款方式 抖音支付(建行储蓄卡6618)\n支付时间 2026-12-06 14:15:22',
      expect: { amount: 9.64, direction: 'expense', merchant: '手机充值', account: '建设银行储蓄卡' },
    },
  ];

  for (const c of cases) {
    const r = parser.parseSentence(c.text, seedCats, userAccounts);
    assert.strictEqual(r.amount, c.expect.amount, `[${c.name}] amount`);
    assert.strictEqual(r.direction, c.expect.direction, `[${c.name}] direction`);
    if (c.expect.merchant !== undefined) {
      assert.strictEqual(r.merchant, c.expect.merchant, `[${c.name}] merchant`);
    }
    if (c.expect.account !== undefined) {
      assert.strictEqual(r.account?.name, c.expect.account, `[${c.name}] account`);
    }
    if (c.expect.from !== undefined) {
      assert.strictEqual(r.transferFrom?.name, c.expect.from, `[${c.name}] transferFrom`);
    }
    if (c.expect.to !== undefined) {
      assert.strictEqual(r.transferTo?.name, c.expect.to, `[${c.name}] transferTo`);
    }
    if (c.expect.goodsIncludes !== undefined) {
      assert.ok(
        (r.goods ?? '').includes(c.expect.goodsIncludes),
        `[${c.name}] goods "${r.goods}" should include "${c.expect.goodsIncludes}"`
      );
    }
  }

  // 边界自检：建行底部「零钱理财」在未绑定 6618 银行卡时不得误匹配为「微信零钱」
  const noCcbAccounts = userAccounts.filter((a) => a.id !== 'u_ccb');
  const ccbBottomBar = parser.parseSentence(
    '详情\n支出\n¥ -20.00\n您尾号为6618的储蓄账户最新交易提醒:\n交易时间: 2026/12/10 09:05:53\n交易类型: 支出\n交易金额: 20.00\n星河理工大学（无感支\n交易对象: 付）\n交易摘要: 银联无卡支付\n可用余额: 16.49\n账户查询\n明细查询\n信用卡申请\n零钱理财',
    seedCats,
    noCcbAccounts
  );
  assert.strictEqual(ccbBottomBar.merchant, '星河理工大学');
  assert.strictEqual(ccbBottomBar.account, undefined, 'CCB 零钱理财 must not match 微信零钱');
});

test('nativeAuto dedup: different bill timestamps allowed even with same merchant/amount/account; exact timestamp blocked', () => {
  const nativeAutoMod = loadTsModule('src/nativeAuto.ts');
  const isDup = nativeAutoMod.isDuplicatePendingAutoEntry;

  const t1 = new Date(2026, 11, 10, 2, 12, 0).getTime(); // 02:12:00
  const t2 = new Date(2026, 11, 10, 2, 14, 0).getTime(); // 02:14:00 (2 min later)
  const t3 = new Date(2026, 11, 10, 2, 12, 2).getTime(); // 02:12:02 (2 sec later, different bill)
  const existing = [
    {
      auto: true,
      amount: 0.5,
      direction: 'income',
      accountId: 'acc_cmb',
      merchant: '北京快手科技',
      rawText: '北京快手科技 +0.50 2026-12-10 02:12:00',
      date: t1,
    },
  ];

  // 1) 同商户、同金额、同账户，但账单时间不同（差 2 分钟）→ 必须允许入账！
  assert.strictEqual(
    isDup({
      item: { amount: 0.5, direction: 'income', accountId: 'acc_cmb', createdAt: t2 + 1000 },
      raw: '北京快手科技 +0.50 2026-12-10 02:14:00',
      txnDate: t2,
      merchantName: '北京快手科技',
      batchImported: [],
      txns: existing,
      trash: [],
    }),
    false,
    '2-minute-apart bill with same merchant/amount/account must NOT be treated as duplicate'
  );

  // 2) 同商户、同金额、同账户，但账单时间差 2 秒且原文不同 → 允许入账
  assert.strictEqual(
    isDup({
      item: { amount: 0.5, direction: 'income', accountId: 'acc_cmb', createdAt: t3 + 500 },
      raw: '北京快手科技 +0.50 2026-12-10 02:12:02',
      txnDate: t3,
      merchantName: '北京快手科技',
      batchImported: [],
      txns: existing,
      trash: [],
    }),
    false,
    '2-second-apart distinct bill must NOT be blocked'
  );

  // 3) 同一精确秒（< 1s）且同商户、同金额、同账户 → 拦截重复导入
  assert.strictEqual(
    isDup({
      item: { amount: 0.5, direction: 'income', accountId: 'acc_cmb', createdAt: t1 + 60_000 },
      raw: '北京快手科技 +0.50 2026-12-10 02:12:00',
      txnDate: t1,
      merchantName: '北京快手科技',
      batchImported: [],
      txns: existing,
      trash: [],
    }),
    true,
    'exact same bill timestamp + amount + merchant must be blocked'
  );

  // 4) 完全相同原文在 3 秒内误连点（如无时间戳短句）→ 拦截
  assert.strictEqual(
    isDup({
      item: { amount: 0.5, direction: 'income', accountId: 'acc_cmb', createdAt: t1 + 1500 },
      raw: '北京快手科技 +0.50 2026-12-10 02:12:00',
      txnDate: t1 + 1500,
      merchantName: '北京快手科技',
      batchImported: [],
      txns: existing,
      trash: [],
    }),
    true,
    'identical rawText double-tap within 3 seconds must be blocked'
  );

  // 5) 同一秒但不同账户且不同原文 → 允许入账
  assert.strictEqual(
    isDup({
      item: { amount: 0.5, direction: 'income', accountId: 'acc_ccb', createdAt: t1 + 500 },
      raw: '北京快手科技 +0.50 2026-12-10 02:12:00 建行',
      txnDate: t1,
      merchantName: '北京快手科技',
      batchImported: [],
      txns: existing,
      trash: [],
    }),
    false,
    'different account at same timestamp must NOT be blocked'
  );

  // 6) 用户事后手动改过该笔账单的账户/商户，再重复导入完全同一张截图（同 rawText + 同时间戳）→ 仍应拦截
  assert.strictEqual(
    isDup({
      item: { amount: 0.5, direction: 'income', accountId: 'acc_ccb', createdAt: t1 + 60_000 },
      raw: '北京快手科技 +0.50 2026-12-10 02:12:00',
      txnDate: t1,
      merchantName: '快手提现(已改名)',
      batchImported: [],
      txns: existing,
      trash: [],
    }),
    true,
    're-importing exact same screenshot after user edited account/merchant must still be blocked'
  );
});

test('parseRules v2: fixed post-stage order, prev_line + wrapped paren tail clean, and per-rule diagnostics', () => {
  // 1) 即使 merchant_normalize 排在 merchant_extract 前面，引擎仍固定先 extract 再 normalize，绝不互相覆盖
  const reversedOrderRules = [
    {
      id: 'r_norm_first',
      kind: 'merchant_normalize',
      origin: 'ai_new',
      trigger: '农商行通知',
      pattern: '大润发购物广场',
      replacement: '大润发',
      summary: '归一化大润发',
      enabled: true,
      hitCount: 0,
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: 'r_extract_second',
      kind: 'merchant_extract',
      origin: 'ai_new',
      trigger: '农商行通知',
      pattern: '受理商户',
      replacement: 'same_line',
      summary: '从受理商户提取',
      enabled: true,
      hitCount: 0,
      createdAt: 1,
      updatedAt: 1,
    },
  ];
  const rawOrder = '农商行通知\n-32.50\n受理商户：大润发购物广场（无感支付）\n付款方式 余额宝';
  const resOrder = parser.parseSentence(rawOrder, sampleCats, sampleAccounts, 'expense', Date.now(), reversedOrderRules);
  assert.strictEqual(resOrder.merchant, '大润发');

  // 2) merchant_extract prev_line 自动拼接折行括号并清理无感支付尾巴
  const prevLineRule = [
    {
      id: 'r_prev_line',
      kind: 'merchant_extract',
      origin: 'ai_new',
      trigger: '某行折行通知',
      pattern: '受理门店',
      replacement: 'prev_line',
      summary: '折行上一行提取',
      enabled: true,
      hitCount: 0,
      createdAt: 1,
      updatedAt: 1,
    },
  ];
  const rawWrapped = '某行折行通知\n-20.00\n星河书店（无感支\n受理门店：付）\n付款方式 余额宝';
  const resWrapped = parser.parseSentence(rawWrapped, sampleCats, sampleAccounts, 'expense', Date.now(), prevLineRule);
  assert.strictEqual(resWrapped.merchant, '星河书店');

  // 2b) 单字符闭括号「）」在 same_line 时也应向前拼接，不能掉到下一行干扰字段
  const sameLineParenRule = [
    {
      id: 'r_same_paren',
      kind: 'merchant_extract',
      origin: 'ai_new',
      trigger: '某行折行通知',
      pattern: '受理门店',
      replacement: 'same_line',
      summary: '同行拼接单闭括号',
      enabled: true,
      hitCount: 0,
      createdAt: 1,
      updatedAt: 1,
    },
  ];
  const rawSingleClose = '某行折行通知\n-20.00\n星河书店（无感支付\n受理门店：）\n交易摘要：银联无卡支付';
  const resSingleClose = parser.parseSentence(rawSingleClose, sampleCats, sampleAccounts, 'expense', Date.now(), sameLineParenRule);
  assert.strictEqual(resSingleClose.merchant, '星河书店');

  // 3) validateParseRuleInSandbox 返回精确逐条 ruleDiagnostics（区分 trigger 未命中 vs pattern 未命中）
  const runP = (t, prs) => {
    const s = parser.parseSentence(t, sampleCats, sampleAccounts, 'expense', Date.now(), prs);
    return {
      merchant: s.merchant,
      amount: s.amount,
      direction: s.direction,
      accountName: s.account?.name,
      date: s.date,
      matchedParseRuleIds: s.matchedParseRuleIds,
    };
  };
  const sbMissTrig = parseRules.validateParseRuleInSandbox({
    candidates: [
      {
        kind: 'merchant_extract',
        origin: 'ai_new',
        trigger: '不存在的触发词',
        pattern: '受理门店',
        replacement: 'same_line',
        summary: '测试trigger未命中',
      },
    ],
    existingRules: [],
    rawText: rawWrapped,
    expected: { merchant: '星河书店' },
    historicalTxns: [],
    accounts: sampleAccounts,
    runParse: runP,
  });
  assert.strictEqual(sbMissTrig.ok, false);
  assert.strictEqual(sbMissTrig.ruleDiagnostics[0].triggerMatched, false);
  assert.ok(sbMissTrig.ruleDiagnostics[0].detail.includes('trigger'));
});

testAsync('parseAdvisor v2: evidence locator, 0-regression synthesizer & multi-round AI loop (R1/R2/R3 convergence)', async () => {
  const parseAdvisor = loadTsModule('src/ai/parseAdvisor.ts');
  const seedCats = seedMod.buildSeedState().categories;
  const accs = [
    { id: 'a_yeb', name: '余额宝', kind: 'asset', group: 'alipay', icon: 'wallet', balance: 0, openingBalance: 0, sortIndex: 0 },
    { id: 'a_cmb', name: '招商银行储蓄卡', kind: 'asset', group: 'bank', cardType: 'debit', cardTail: '8842', icon: 'card', balance: 0, openingBalance: 0, sortIndex: 1 },
  ];

  // 场景1：AI 连续 3 轮都幻觉写错字段（复现真实截图痛点），靠本地证据+沙盒零误伤泛化候选稳妥收敛成功
  const wrappedBill =
    '北方城商行通知\n支出\n-20.00\n消费提示：请核对账单\n交易时间：2026-12-10 09:05:53\n星海便利店（无感支\n受理商户：付）\n交易摘要：银联无卡支付\n付款方式：余额宝';
  const promptsSeen = [];
  let callCount1 = 0;
  const resConverge = await parseAdvisor.diagnoseParseRuleWithAi({
    rawText: wrappedBill,
    expected: { merchant: '星海便利店' },
    existingParseRules: [],
    categories: seedCats,
    accounts: accs,
    historicalTxns: [],
    completer: async (opts) => {
      callCount1 += 1;
      promptsSeen.push(opts.user);
      return {
        ok: true,
        thinkingText: `第${callCount1}轮故意错误尝试交易摘要`,
        rawText: '{}',
        data: {
          rules: [
            {
              kind: 'merchant_extract',
              trigger: '北方城商行通知',
              pattern: '交易摘要',
              replacement: 'same_line',
              summary: '错误尝试摘要字段',
            },
          ],
        },
      };
    },
  });
  assert.strictEqual(callCount1, 3, 'should run 3 rounds before convergence');
  assert.ok(promptsSeen[0].includes('本地程序精准定位证据'), 'Round 1 prompt must include evidence anchor');
  assert.ok(promptsSeen[0].includes('沙盒已预验零误伤候选思路'), 'Round 1 prompt must include pre-verified hint');
  assert.ok(promptsSeen[1].includes('上轮提交参数'), 'Round 2 prompt must include exact previous JSON & diagnostics');
  assert.strictEqual(resConverge.ok, true, 'must converge to 0-regression synthesized plan');
  assert.strictEqual(resConverge.proposal.afterPreview.merchant, '星海便利店');
  assert.strictEqual(resConverge.proposal.regressionChangedCount, 0);

  // 场景2：第 1 轮写错，收到精确诊断后第 2 轮自主修正成功（未知支付渠道别名）
  const aliasBill =
    '城市联名支付单\n星巴克咖啡\n-32.00\n交易成功\n支付渠道：极速白金卡\n交易时间：2026-12-10 10:00:00';
  let callCount2 = 0;
  const resR2Fix = await parseAdvisor.diagnoseParseRuleWithAi({
    rawText: aliasBill,
    expected: { accountName: '招商银行储蓄卡' },
    existingParseRules: [],
    categories: seedCats,
    accounts: accs,
    historicalTxns: [],
    completer: async () => {
      callCount2 += 1;
      if (callCount2 === 1) {
        return {
          ok: true,
          thinkingText: '第1轮错写目标账户名',
          rawText: '{}',
          data: {
            rules: [
              {
                kind: 'account_alias',
                trigger: '城市联名支付单',
                pattern: '不存在的卡名',
                replacement: '招商银行储蓄卡',
              },
            ],
          },
        };
      }
      return {
        ok: true,
        thinkingText: '第2轮按诊断改用极速白金卡',
        rawText: '{}',
        data: {
          rules: [
            {
              kind: 'account_alias',
              trigger: '城市联名支付单',
              pattern: '极速白金卡',
              replacement: '招商银行储蓄卡',
              summary: '极速白金卡关联招行储蓄卡',
            },
          ],
        },
      };
    },
  });
  assert.strictEqual(callCount2, 2);
  assert.strictEqual(resR2Fix.ok, true);
  assert.strictEqual(resR2Fix.proposal.afterPreview.accountName, '招商银行储蓄卡');

  // 场景3：自定义收入方向提示（创作者激励结算）+ 自定义金额行（实扣款 vs 优惠券）
  const incomeBill =
    '创作者激励平台\n季度内容分成\n128.00\n结算类型：创作者激励结算\n到账账户：招商银行储蓄卡(8842)';
  const resDir = await parseAdvisor.diagnoseParseRuleWithAi({
    rawText: incomeBill,
    expected: { direction: 'income' },
    existingParseRules: [],
    categories: seedCats,
    accounts: accs,
    historicalTxns: [],
    completer: async () => ({
      ok: false,
      error: '模拟模型 JSON 格式失败',
      thinkingText: '模拟思考',
    }),
  });
  assert.strictEqual(resDir.ok, true, 'synthesizer must cover direction_hint with 0 regressions');
  assert.strictEqual(resDir.proposal.afterPreview.direction, 'income');

  // 场景4：自定义时间标签提取（扣费时刻 vs 创建时间）
  const targetTs = new Date(2026, 11, 9, 19, 20, 0).getTime();
  const timeBill =
    '停车缴费凭证\n万象城停车场\n-15.00\n支付成功\n创建时间：2026-12-01 08:00:00\n扣费时刻：2026-12-09 19:20:00\n付款方式：余额宝';
  const resTime = await parseAdvisor.diagnoseParseRuleWithAi({
    rawText: timeBill + '\n联系手机：13812345678\n交易单号：202612101234567890',
    expected: { date: targetTs },
    existingParseRules: [],
    categories: seedCats,
    accounts: accs,
    historicalTxns: [],
    completer: async () => ({
      ok: false,
      error: '模拟模型格式异常',
      thinkingText: '',
    }),
  });
  assert.strictEqual(resTime.ok, true, 'synthesizer must cover time_extract with 0 regressions');
  assert.ok(Math.abs(resTime.proposal.afterPreview.date - targetTs) < 60_000);
  assert.ok(
    !(resTime.proposal.rule.trigger ?? '').includes('[手机号]') &&
      !(resTime.proposal.rule.trigger ?? '').includes('[长编号]'),
    'mask placeholders must never leak into trigger'
  );
});

test('categoryIcons.ts & withChineseLocale.js: non-destructive icon migration + zh-Hans Xcode locale', () => {
  const catIconsMod = loadTsModule('src/categoryIcons.ts');
  const fresh = seedMod.buildSeedState();
  const diningRoot = fresh.categories.find((c) => c.kind === 'expense' && !c.parentId && c.name === '餐饮');
  const snackOld = fresh.categories.find((c) => c.parentId === diningRoot.id && c.name === '零食');
  const fruitCustom = fresh.categories.find((c) => c.parentId === diningRoot.id && c.name === '水果');
  const luckRoot = fresh.categories.find((c) => c.kind === 'income' && !c.parentId && c.name === '好运收入');

  const simulated = fresh.categories.map((c) => {
    if (c.id === snackOld.id) return { ...c, icon: 'ice-cream-outline' };
    if (c.id === fruitCustom.id) return { ...c, icon: 'star' }; // 用户自定义图标不应被覆盖
    if (c.id === luckRoot.id) return { ...c, icon: 'sparkles' };
    return c;
  });

  const res = catIconsMod.upgradeDefaultCategoryIcons(simulated);
  assert.strictEqual(res.changed, true);
  assert.strictEqual(res.categories.find((c) => c.id === snackOld.id).icon, 'mci:cookie');
  assert.strictEqual(res.categories.find((c) => c.id === fruitCustom.id).icon, 'star');
  assert.strictEqual(res.categories.find((c) => c.id === luckRoot.id).icon, 'mci:clover');

  const wcl = require(path.join(__dirname, '..', 'plugins', 'withChineseLocale.js'));
  const projObj = { developmentRegion: 'en', knownRegions: ['en', 'Base'] };
  wcl.applyXcodeChineseLocale({ getFirstProject: () => ({ firstProject: projObj }) });
  assert.strictEqual(projObj.developmentRegion, '"zh-Hans"');
  assert.strictEqual(projObj.knownRegions[0], '"zh-Hans"');
});

test('ledgerAssistant: time range, last week income, dining query, merchant query, net worth, budget, audit & dual-track compare', () => {
  const assistant = loadTsModule('src/ai/ledgerAssistant.ts');
  const fresh = seedMod.buildSeedState();
  // 固定基准时间：2026-12-16 14:00（周三），上周为 2026-12-07(周一) ~ 2026-12-13(周日)
  const now = new Date(2026, 11, 16, 14, 0, 0).getTime();

  const diningRoot = fresh.categories.find((c) => c.kind === 'expense' && !c.parentId && c.name.includes('餐饮'))
    || fresh.categories.find((c) => c.kind === 'expense' && !c.parentId);
  const diningChild = fresh.categories.find((c) => c.parentId === diningRoot.id && c.name === '家常')
    || fresh.categories.find((c) => c.parentId === diningRoot.id)
    || diningRoot;
  const coffeeChild = fresh.categories.find((c) => c.parentId === diningRoot.id && c.name.includes('奶茶'))
    || fresh.categories.find((c) => c.parentId === diningRoot.id && c.id !== diningChild.id)
    || diningRoot;
  const transportRoot = fresh.categories.find((c) => c.kind === 'expense' && !c.parentId && c.name.includes('交通'))
    || fresh.categories.find((c) => c.kind === 'expense' && !c.parentId && c.id !== diningRoot.id);
  const salaryRoot = fresh.categories.find((c) => c.kind === 'income' && !c.parentId && c.name.includes('工资'))
    || fresh.categories.find((c) => c.kind === 'income' && !c.parentId);
  const baseAccounts = fresh.accounts.length >= 2
    ? fresh.accounts
    : [
        { id: 'acc_wx', name: '微信零钱', kind: 'asset', balance: 0, icon: 'wallet', color: '#07C160' },
        { id: 'acc_yeb', name: '余额宝', kind: 'asset', balance: 0, icon: 'wallet', color: '#1677FF' },
      ];
  const wxAcc = baseAccounts.find((a) => a.name.includes('微信')) || baseAccounts[0];
  const yebAcc = baseAccounts.find((a) => a.name.includes('余额宝') && a.id !== wxAcc.id) || baseAccounts.find((a) => a.id !== wxAcc.id) || baseAccounts[0];

  const state = {
    ...fresh,
    accounts: baseAccounts.map((a) =>
      a.id === wxAcc.id ? { ...a, balance: 1500 } : a.id === yebAcc.id ? { ...a, balance: 8500 } : { ...a, balance: 0 }
    ),
    budgets: { '2026-12': 1000 },
    txns: [
      // 上周收入：2 笔（5000 + 200 = 5200）
      {
        id: 't_lw_inc1',
        amount: 5000,
        direction: 'income',
        merchant: '发工资',
        categoryId: salaryRoot.id,
        accountId: yebAcc.id,
        date: new Date(2026, 11, 8, 10, 0, 0).getTime(),
        status: 'confirmed',
      },
      {
        id: 't_lw_inc2',
        amount: 200,
        direction: 'income',
        merchant: '副业稿费',
        categoryId: salaryRoot.id,
        accountId: wxAcc.id,
        date: new Date(2026, 11, 13, 21, 30, 0).getTime(),
        status: 'confirmed',
      },
      // 本周收入（不应计入上周）
      {
        id: 't_tw_inc1',
        amount: 88,
        direction: 'income',
        merchant: '红包',
        categoryId: salaryRoot.id,
        accountId: wxAcc.id,
        date: new Date(2026, 11, 15, 11, 0, 0).getTime(),
        status: 'confirmed',
      },
      // 本月餐饮（大类 + 子类：26 + 19.9 = 45.9）
      {
        id: 't_food_1',
        amount: 26,
        direction: 'expense',
        merchant: '兰州拉面',
        categoryId: diningChild.id,
        accountId: wxAcc.id,
        date: new Date(2026, 11, 15, 12, 10, 0).getTime(),
        status: 'confirmed',
      },
      {
        id: 't_food_2',
        amount: 19.9,
        direction: 'expense',
        merchant: '瑞幸咖啡',
        categoryId: coffeeChild.id,
        accountId: yebAcc.id,
        date: new Date(2026, 11, 14, 9, 15, 0).getTime(),
        status: 'confirmed',
      },
      // 本月交通（不应计入吃饭）+ 2 分钟内重复疑似 + 未分类项
      {
        id: 't_trans_1',
        amount: 15,
        direction: 'expense',
        merchant: '星辰工坊',
        categoryId: transportRoot.id,
        accountId: wxAcc.id,
        date: new Date(2026, 11, 12, 18, 0, 0).getTime(),
        status: 'confirmed',
      },
      {
        id: 't_trans_dup',
        amount: 15,
        direction: 'expense',
        merchant: '星辰工坊',
        categoryId: transportRoot.id,
        accountId: wxAcc.id,
        date: new Date(2026, 11, 12, 18, 2, 0).getTime(),
        status: 'confirmed',
      },
      {
        id: 't_uncat_1',
        amount: 33,
        direction: 'expense',
        merchant: '星辰工坊',
        categoryId: undefined,
        accountId: wxAcc.id,
        date: new Date(2026, 11, 10, 18, 0, 0).getTime(),
        status: 'confirmed',
      },
    ],
  };

  // 1) 上周收入查询（精确周一至周日）
  const lwRange = assistant.parseQueryTimeRange('帮我算下我上周收入多少？', now);
  assert.strictEqual(lwRange.label, '上周');
  assert.strictEqual(new Date(lwRange.start).getDate(), 7);
  assert.strictEqual(new Date(lwRange.end).getDate(), 13);

  const q1 = assistant.planAssistantTurn('帮我算下我上周收入多少？', state, now);
  assert.strictEqual(q1.intent, 'ledger_query');
  assert.strictEqual(q1.card?.kind, 'stats');
  assert.strictEqual(q1.card.headlineValue, '¥5,200.00');
  assert.ok(q1.card.countText.includes('2'));

  // 2) 本月吃饭花了多少（同义词「吃饭」-> 餐饮大类 + 全部子类）
  const q2 = assistant.planAssistantTurn('这个月吃饭花了多少？', state, now);
  assert.strictEqual(q2.intent, 'ledger_query');
  assert.strictEqual(q2.card?.kind, 'stats');
  assert.strictEqual(q2.card.headlineValue, '¥45.90');
  assert.ok(q2.card.countText.includes('2'));

  // 3) 最近7天瑞幸花了多少（商户过滤 + 相对天数）
  const q3 = assistant.planAssistantTurn('最近7天在瑞幸花了多少？', state, now);
  assert.strictEqual(q3.intent, 'ledger_query');
  assert.strictEqual(q3.card?.kind, 'stats');
  assert.strictEqual(q3.card.headlineValue, '¥19.90');
  assert.ok(q3.card.countText.includes('1'));

  // 4) 净资产 & 本月预算
  const qNet = assistant.planAssistantTurn('现在净资产多少？', state, now);
  assert.strictEqual(qNet.intent, 'net_worth');
  assert.strictEqual(qNet.card?.kind, 'stats');
  assert.strictEqual(qNet.card.headlineValue, '¥10,000.00');

  const qBudget = assistant.planAssistantTurn('本月预算还剩多少？', state, now);
  assert.strictEqual(qBudget.intent, 'budget');
  assert.strictEqual(qBudget.card?.kind, 'stats');
  // 本月总支出 = 26 + 19.9 + 15 + 15 + 33 = 108.9，剩余 = 891.1
  assert.ok(
    qBudget.card.headlineValue === '¥891.10' ||
      qBudget.card.metrics?.some((m) => m.value.includes('891.10')),
    `unexpected budget card: ${JSON.stringify(qBudget.card)}`
  );

  // 5) 账本与规则体检（未分类 1 笔 + 疑似重复 1 组 + 高频未建规则商户「自定义小店A」）
  const qAudit = assistant.planAssistantTurn('帮我体检账本和规则', state, now);
  assert.strictEqual(qAudit.intent, 'audit');
  assert.strictEqual(qAudit.card?.kind, 'audit');
  assert.strictEqual(qAudit.card.uncategorizedCount, 1);
  assert.strictEqual(qAudit.card.duplicateCount, 1);
  assert.ok(qAudit.card.unruledMerchants.some((m) => m.merchant === '星辰工坊' && m.count === 3));

  // 6) AI 对比规则记账（双轨对比 + resolveAiCompareEntry 一致与分歧）
  const qCmp = assistant.planAssistantTurn('对比记账：中午吃牛肉面 26 块，微信零钱', state, now);
  assert.strictEqual(qCmp.intent, 'compare_entry');
  assert.strictEqual(qCmp.card?.kind, 'compare_entry');
  assert.strictEqual(qCmp.card.ruleEntry.amount, 26);
  assert.strictEqual(qCmp.card.ruleEntry.direction, 'expense');
  assert.ok(qCmp.comparePrompt && qCmp.comparePrompt.schema);

  const agreedRes = assistant.resolveAiCompareEntry(
    {
      direction: 'expense',
      amount: 26,
      merchant: qCmp.card.ruleEntry.merchant,
      categoryName: qCmp.card.ruleEntry.categoryName,
      accountName: qCmp.card.ruleEntry.accountName,
      reason: '日常午餐消费',
    },
    qCmp.card.ruleEntry,
    state.categories,
    state.accounts
  );
  assert.strictEqual(agreedRes.agreed, true);
  assert.strictEqual(agreedRes.diffs.length, 0);

  const diffRes = assistant.resolveAiCompareEntry(
    {
      direction: 'expense',
      amount: 26,
      merchant: '牛肉面',
      categoryName: transportRoot.name,
      accountName: yebAcc.name,
      reason: '测试分歧检测',
    },
    qCmp.card.ruleEntry,
    state.categories,
    state.accounts
  );
  assert.strictEqual(diffRes.agreed, false);
  assert.ok(diffRes.diffs.some((d) => d.includes('分类')));
  assert.ok(diffRes.diffs.some((d) => d.includes('账户')));
});

test('ledgerAssistant audit fixes: medical checkup vs ledger audit, exact 3-txn dup clustering, relative time ranges, merchant without 在, combined networth+budget & cross-dir safety', () => {
  const assistant = loadTsModule('src/ai/ledgerAssistant.ts');
  const fresh = seedMod.buildSeedState();
  const now = new Date(2026, 11, 16, 14, 0, 0).getTime();

  const medRoot = fresh.categories.find((c) => c.kind === 'expense' && !c.parentId && c.name === '医疗健康');
  const checkupCat = fresh.categories.find((c) => c.parentId === medRoot.id && c.name === '体检');
  const diningRoot = fresh.categories.find((c) => c.kind === 'expense' && !c.parentId && c.name === '餐饮');
  const coffeeCat = fresh.categories.find((c) => c.parentId === diningRoot.id && c.name === '咖啡');
  const wxAcc = { id: 'acc_wx', name: '微信零钱', kind: 'asset', balance: 4000, icon: 'wallet', color: '#07C160' };

  const state = {
    ...fresh,
    accounts: [wxAcc],
    budgets: { '2026-12': 2000 },
    txns: [
      // 医疗体检支出
      {
        id: 't_med_1',
        amount: 380,
        direction: 'expense',
        merchant: '美年大健康',
        categoryId: checkupCat.id,
        accountId: wxAcc.id,
        date: new Date(2026, 11, 10, 9, 0, 0).getTime(),
        status: 'confirmed',
      },
      // 瑞幸咖啡（测试不带「在」字查商户）
      {
        id: 't_lk_1',
        amount: 19.9,
        direction: 'expense',
        merchant: '瑞幸咖啡',
        categoryId: coffeeCat.id,
        accountId: wxAcc.id,
        date: new Date(2026, 11, 14, 10, 0, 0).getTime(),
        status: 'confirmed',
      },
      // 同一天 5 分钟内 3 笔重复（应聚为 1 组且 count === 3，而不是 4）
      {
        id: 't_dup3_1',
        amount: 12,
        direction: 'expense',
        merchant: '极光书屋',
        categoryId: diningRoot.id,
        accountId: wxAcc.id,
        date: new Date(2026, 11, 12, 12, 0, 0).getTime(),
        status: 'confirmed',
      },
      {
        id: 't_dup3_2',
        amount: 12,
        direction: 'expense',
        merchant: '极光书屋',
        categoryId: diningRoot.id,
        accountId: wxAcc.id,
        date: new Date(2026, 11, 12, 12, 1, 0).getTime(),
        status: 'confirmed',
      },
      {
        id: 't_dup3_3',
        amount: 12,
        direction: 'expense',
        merchant: '极光书屋',
        categoryId: diningRoot.id,
        accountId: wxAcc.id,
        date: new Date(2026, 11, 12, 12, 2, 0).getTime(),
        status: 'confirmed',
      },
      // 另一天 2 笔重复（应独立成为第 2 组，不与 12/12 合并）
      {
        id: 't_dup2_1',
        amount: 12,
        direction: 'expense',
        merchant: '极光书屋',
        categoryId: diningRoot.id,
        accountId: wxAcc.id,
        date: new Date(2026, 11, 15, 12, 0, 0).getTime(),
        status: 'confirmed',
      },
      {
        id: 't_dup2_2',
        amount: 12,
        direction: 'expense',
        merchant: '极光书屋',
        categoryId: diningRoot.id,
        accountId: wxAcc.id,
        date: new Date(2026, 11, 15, 12, 1, 0).getTime(),
        status: 'confirmed',
      },
    ],
  };

  // 1) 「这个月体检花了多少？」必须命中医疗健康·体检，而不是账本体检
  const qMed = assistant.planAssistantTurn('这个月体检花了多少？', state, now);
  assert.strictEqual(qMed.intent, 'ledger_query');
  assert.strictEqual(qMed.card?.kind, 'stats');
  assert.strictEqual(qMed.card.headlineValue, '¥380.00');

  // 2) 账本体检：精确 2 组重复（3 笔 + 2 笔）且带 suggestedCategoryId
  const qAud = assistant.planAssistantTurn('帮我体检一下账本和规则', state, now);
  assert.strictEqual(qAud.intent, 'audit');
  assert.strictEqual(qAud.card.duplicateCount, 2);
  assert.deepStrictEqual(
    qAud.card.duplicateSamples.map((d) => d.count).sort((a, b) => a - b),
    [2, 3]
  );
  const unruled = qAud.card.unruledMerchants.find((m) => m.merchant === '极光书屋');
  assert.ok(unruled && unruled.suggestedCategoryId === diningRoot.id);

  // 3) 时间解析：去年12月 / 近3个月 / 本季度
  const lastDec = assistant.parseQueryTimeRange('去年12月花了多少', now);
  assert.strictEqual(lastDec.label, '2025年12月');
  assert.strictEqual(new Date(lastDec.start).getFullYear(), 2025);
  assert.strictEqual(new Date(lastDec.start).getMonth(), 11);

  const r3m = assistant.parseQueryTimeRange('最近3个月消费统计', now);
  assert.strictEqual(r3m.label, '近 3 个月');
  assert.strictEqual(new Date(r3m.start).getMonth(), 9); // 10月1日

  const curQ = assistant.parseQueryTimeRange('本季度花了多少', now);
  assert.strictEqual(curQ.label, '本季度');
  assert.strictEqual(new Date(curQ.start).getMonth(), 9);

  // 4) 不带「在」字的商户查询（「瑞幸花了多少？」）
  const qLk = assistant.planAssistantTurn('瑞幸花了多少？', state, now);
  assert.strictEqual(qLk.intent, 'ledger_query');
  assert.strictEqual(qLk.card.headlineValue, '¥19.90');

  // 5) 净资产 + 预算组合问句同时返回预算剩余
  const qCombo = assistant.planAssistantTurn('看看我现在的净资产和本月预算情况', state, now);
  assert.strictEqual(qCombo.intent, 'net_worth');
  assert.strictEqual(qCombo.card.headlineValue, '¥4,000.00');
  assert.ok(qCombo.card.metrics.some((m) => m.label.includes('预算')));

  // 6) 跨方向防污染：规则为 expense，AI 判 income 且分类名未命中时，绝不能沿用支出 categoryId
  const crossRes = assistant.resolveAiCompareEntry(
    {
      direction: 'income',
      amount: 100,
      merchant: '二手转卖',
      categoryName: '不存在的收入名',
      accountName: '微信零钱',
      reason: '闲置卖出',
    },
    {
      amount: 100,
      direction: 'expense',
      merchant: '二手转卖',
      categoryId: coffeeCat.id,
      categoryName: '餐饮 · 咖啡',
      accountId: wxAcc.id,
      accountName: '微信零钱',
      date: now,
    },
    state.categories,
    state.accounts
  );
  assert.strictEqual(crossRes.aiEntry.direction, 'income');
  assert.strictEqual(crossRes.aiEntry.categoryId, undefined);

  // 7) 显式对比记账缺金额时给出明确提示
  const qNoAmt = assistant.planAssistantTurn('对比记账：中午吃面忘了多少钱', state, now);
  assert.strictEqual(qNoAmt.intent, 'general_chat');
  assert.ok(qNoAmt.fallbackReply.includes('金额'));
});

test('backup, recurring bills, excludeFromStats & categoryBudgets integration', () => {
  const backup = loadTsModule('src/domain/backup.ts');
  const recurring = loadTsModule('src/domain/recurring.ts');
  const ledgerDom = loadTsModule('src/domain/ledger.ts');
  const assistant = loadTsModule('src/ai/ledgerAssistant.ts');

  // 1) 周期账单：月底 31 号自动夹紧到 2 月 28 日 + 到期补录与幂等防重
  const jan31 = new Date(2026, 0, 31, 9, 0, 0).getTime();
  const nextFeb = recurring.computeNextRunAt({ frequency: 'monthly', dayOfMonth: 31 }, jan31);
  assert.strictEqual(new Date(nextFeb).getMonth(), 1);
  assert.strictEqual(new Date(nextFeb).getDate(), 28);

  const dueNow = new Date(2026, 2, 15, 10, 0, 0).getTime(); // 2026-03-15
  const bill = {
    id: 'rec_rent',
    name: '房租',
    amount: 2500,
    direction: 'expense',
    frequency: 'monthly',
    dayOfMonth: 1,
    nextRunAt: new Date(2026, 1, 1, 9, 0, 0).getTime(), // 2026-02-01
    enabled: true,
    createdAt: jan31,
  };
  const disabledBill = { ...bill, id: 'rec_off', enabled: false };
  const run1 = recurring.collectDueRecurringTxns([bill, disabledBill], dueNow);
  assert.strictEqual(run1.changed, true);
  assert.strictEqual(run1.generatedTxns.length, 2); // 2月1日 + 3月1日
  assert.strictEqual(new Date(run1.updatedBills[0].nextRunAt).getMonth(), 3); // 下次 4月1日
  // 同一时间再次调用必须幂等（不再生成）
  const run2 = recurring.collectDueRecurringTxns(run1.updatedBills, dueNow);
  assert.strictEqual(run2.changed, false);
  assert.strictEqual(run2.generatedTxns.length, 0);

  // 2) 全量账本快照导出与恢复校验
  const fresh = seedMod.buildSeedState();
  const diningRoot = fresh.categories.find((c) => c.kind === 'expense' && !c.parentId && c.name === '餐饮');
  const sampleState = {
    ...fresh,
    accounts: [{ id: 'a1', name: '微信零钱', kind: 'asset', group: 'wechat', icon: 'wallet', sortIndex: 0, balance: 1200 }],
    budgets: { '2026-12': 2000 },
    categoryBudgets: { '2026-12': { [diningRoot.id]: 500 } },
    recurringBills: [bill],
    privacyHideAmounts: true,
    txns: [
      {
        id: 'tx_count',
        amount: 420,
        merchant: '日常聚餐',
        note: '',
        date: new Date(2026, 11, 10, 12, 0, 0).getTime(),
        categoryId: diningRoot.id,
        accountId: 'a1',
        direction: 'expense',
        status: 'confirmed',
      },
      {
        id: 'tx_excl',
        amount: 999,
        merchant: '帮同事垫付机票',
        note: '待报销',
        date: new Date(2026, 11, 11, 12, 0, 0).getTime(),
        categoryId: diningRoot.id,
        accountId: 'a1',
        direction: 'expense',
        status: 'confirmed',
        excludeFromStats: true,
        reimburseStatus: 'pending',
      },
    ],
  };

  const jsonStr = backup.exportFullBackupJson(sampleState, 1797000000000);
  const parsed = backup.parseFullBackupJson(jsonStr);
  assert.strictEqual(parsed.ok, true);
  assert.strictEqual(parsed.summary.txnCount, 2);
  assert.strictEqual(parsed.summary.recurringCount, 1);
  assert.strictEqual(parsed.state.privacyHideAmounts, true);
  assert.strictEqual(parsed.state.categoryBudgets['2026-12'][diningRoot.id], 500);

  assert.strictEqual(backup.parseFullBackupJson('not json').ok, false);
  assert.strictEqual(backup.parseFullBackupJson('{"rules":[]}').ok, false);

  // 3) 不计入收支（excludeFromStats）+ 分大类预算在 AI 查账/预算进度中准确生效
  assert.strictEqual(ledgerDom.isTxnCountedInStats(sampleState.txns[0]), true);
  assert.strictEqual(ledgerDom.isTxnCountedInStats(sampleState.txns[1]), false);

  const decNow = new Date(2026, 11, 15, 14, 0, 0).getTime();
  const qEat = assistant.planAssistantTurn('这个月吃饭花了多少？', sampleState, decNow);
  assert.strictEqual(qEat.card.headlineValue, '¥420.00'); // 999 不计入被正确剔除

  const qBud = assistant.planAssistantTurn('本月预算还剩多少？', sampleState, decNow);
  assert.strictEqual(qBud.card.headlineValue, '¥1,580.00'); // 2000 - 420
  assert.ok(Array.isArray(qBud.card.bars) && qBud.card.bars.some((b) => b.label.includes('餐饮') && b.label.includes('84%')));
});

test('ledgerAssistant: recurring_action, budget_action, pending reimbursements & anti-hallucination', () => {
  const assistant = loadTsModule('src/ai/ledgerAssistant.ts');
  const fresh = seedMod.buildSeedState();
  const diningRoot = fresh.categories.find((c) => c.kind === 'expense' && !c.parentId && c.name === '餐饮');
  const phoneCat = fresh.categories.find((c) => c.kind === 'expense' && c.name === '话费网费');
  const now = new Date(2026, 11, 15, 14, 0, 0).getTime();

  const state = {
    ...fresh,
    accounts: [
      { id: 'acc_wx', name: '微信零钱', kind: 'asset', group: 'wechat', icon: 'wallet', sortIndex: 0, balance: 1500 },
      { id: 'acc_yeb', name: '余额宝', kind: 'asset', group: 'alipay', icon: 'wallet', sortIndex: 1, balance: 8000 },
    ],
    budgets: { '2026-12': 2500 },
    categoryBudgets: {},
    recurringBills: [
      {
        id: 'rec_exist_1',
        name: 'iCloud 存储',
        amount: 6,
        direction: 'expense',
        frequency: 'monthly',
        dayOfMonth: 15,
        nextRunAt: new Date(2027, 0, 15, 9, 0, 0).getTime(),
        enabled: true,
        createdAt: now - 86400_000,
      },
    ],
    txns: [
      {
        id: 'tx_reimb_1',
        amount: 268.5,
        merchant: '出差高铁票',
        note: '北京出差',
        date: new Date(2026, 11, 10, 10, 0, 0).getTime(),
        categoryId: diningRoot.id,
        accountId: 'acc_wx',
        direction: 'expense',
        status: 'confirmed',
        excludeFromStats: true,
        reimburseStatus: 'pending',
      },
      {
        id: 'tx_reimb_2',
        amount: 131.5,
        merchant: '团队打车费',
        note: '',
        date: new Date(2026, 11, 12, 18, 0, 0).getTime(),
        categoryId: diningRoot.id,
        accountId: 'acc_yeb',
        direction: 'expense',
        status: 'confirmed',
        excludeFromStats: false,
        reimburseStatus: 'pending',
      },
    ],
  };

  // 1) 「你能帮我启动周期记账吗」-> 返回 list 实操卡，绝不胡说/不走小模型自由发挥
  const qAskRec = assistant.planAssistantTurn('你能帮我启动周期记账吗', state, now);
  assert.strictEqual(qAskRec.intent, 'recurring_action');
  assert.strictEqual(qAskRec.skipLlmText, true);
  assert.strictEqual(qAskRec.card?.kind, 'recurring_action');
  assert.strictEqual(qAskRec.card.mode, 'list');
  assert.strictEqual(qAskRec.card.existingBills.length, 1);

  // 2) 「每个月一号支出 10 元话费」-> 精准解析为每月 1 日 ¥10 支出 + 匹配「话费网费」
  const qPhone = assistant.planAssistantTurn('每个月一号支出 10 元话费', state, now);
  assert.strictEqual(qPhone.intent, 'recurring_action');
  assert.strictEqual(qPhone.skipLlmText, true);
  assert.strictEqual(qPhone.card?.kind, 'recurring_action');
  assert.strictEqual(qPhone.card.mode, 'create');
  assert.strictEqual(qPhone.card.draft.frequency, 'monthly');
  assert.strictEqual(qPhone.card.draft.dayOfMonth, 1);
  assert.strictEqual(qPhone.card.draft.amount, 10);
  assert.strictEqual(qPhone.card.draft.direction, 'expense');
  assert.strictEqual(qPhone.card.draft.name, '话费');
  if (phoneCat) {
    assert.strictEqual(qPhone.card.draft.categoryId, phoneCat.id);
  }

  // 3) 「每周五支出 35 元外卖 微信零钱」-> 每周五 + 账户绑定
  const qWeekly = assistant.planAssistantTurn('每周五支出 35 元外卖 微信零钱', state, now);
  assert.strictEqual(qWeekly.intent, 'recurring_action');
  assert.strictEqual(qWeekly.card.mode, 'create');
  assert.strictEqual(qWeekly.card.draft.frequency, 'weekly');
  assert.strictEqual(new Date(qWeekly.card.draft.nextRunAt).getDay(), 5);
  assert.strictEqual(qWeekly.card.draft.amount, 35);
  assert.strictEqual(qWeekly.card.draft.accountId, 'acc_wx');

  // 4) 「每月15号发工资 8000」-> income 方向
  const qSalary = assistant.planAssistantTurn('每月15号发工资 8000', state, now);
  assert.strictEqual(qSalary.intent, 'recurring_action');
  assert.strictEqual(qSalary.card.mode, 'create');
  assert.strictEqual(qSalary.card.draft.direction, 'income');
  assert.strictEqual(qSalary.card.draft.dayOfMonth, 15);
  assert.strictEqual(qSalary.card.draft.amount, 8000);

  // 5) 防误触发：问句「每个月支出 10 元话费算多吗？」不应触发创建周期账单
  const qGuard = assistant.planAssistantTurn('每个月支出 10 元话费算多吗？', state, now);
  assert.notStrictEqual(qGuard.intent, 'recurring_action');

  // 6) 一键设置月度总预算 & 大类预算
  const qSetTotal = assistant.planAssistantTurn('把本月预算设为 3000', state, now);
  assert.strictEqual(qSetTotal.intent, 'budget_action');
  assert.strictEqual(qSetTotal.skipLlmText, true);
  assert.strictEqual(qSetTotal.card?.kind, 'budget_action');
  assert.strictEqual(qSetTotal.card.monthKey, '2026-12');
  assert.strictEqual(qSetTotal.card.amount, 3000);
  assert.strictEqual(qSetTotal.card.rootCategoryId, undefined);

  const qSetCat = assistant.planAssistantTurn('餐饮预算设 1200', state, now);
  assert.strictEqual(qSetCat.intent, 'budget_action');
  assert.strictEqual(qSetCat.skipLlmText, true);
  assert.strictEqual(qSetCat.card?.kind, 'budget_action');
  assert.strictEqual(qSetCat.card.amount, 1200);
  assert.strictEqual(qSetCat.card.rootCategoryId, diningRoot.id);
  assert.strictEqual(qSetCat.card.rootCategoryName, '餐饮');

  // 7) 待报销查询
  const qReimb = assistant.planAssistantTurn('我有哪些待报销？', state, now);
  assert.strictEqual(qReimb.intent, 'ledger_query');
  assert.strictEqual(qReimb.card?.kind, 'stats');
  assert.strictEqual(qReimb.card.headlineValue, '¥400.00');
  assert.strictEqual(qReimb.card.countText, '共 2 笔');
  assert.strictEqual(qReimb.card.topItems.length, 2);

  // 8) 自检回归：每月预算不误入周期账单、下月预算、中文大额、星期数字不抢金额、「交通卡/每月10元」不损名/不吃日
  const qMonthlyBudget = assistant.planAssistantTurn('每个月预算设为 3000', state, now);
  assert.strictEqual(qMonthlyBudget.intent, 'budget_action');
  assert.strictEqual(qMonthlyBudget.card.amount, 3000);

  const qNextMonthBudget = assistant.planAssistantTurn('下个月餐饮预算设一千五百元', state, now);
  assert.strictEqual(qNextMonthBudget.intent, 'budget_action');
  assert.strictEqual(qNextMonthBudget.card.monthKey, '2027-01');
  assert.strictEqual(qNextMonthBudget.card.amount, 1500);
  assert.strictEqual(qNextMonthBudget.card.rootCategoryName, '餐饮');

  const qNoDay = assistant.planAssistantTurn('每月 10 元话费', state, now);
  assert.strictEqual(qNoDay.intent, 'recurring_action');
  assert.strictEqual(qNoDay.card.draft.dayOfMonth, 15); // 当天 15 号，而非把 10 元误吃成 10 号
  assert.strictEqual(qNoDay.card.draft.amount, 10);

  const qWkNum = assistant.planAssistantTurn('每周5支出 35 元外卖', state, now);
  assert.strictEqual(qWkNum.intent, 'recurring_action');
  assert.strictEqual(qWkNum.card.draft.amount, 35);
  assert.strictEqual(new Date(qWkNum.card.draft.nextRunAt).getDay(), 5);

  const qZhCard = assistant.planAssistantTurn('每月1号交通卡充值 两百元', state, now);
  assert.strictEqual(qZhCard.intent, 'recurring_action');
  assert.strictEqual(qZhCard.card.draft.amount, 200);
  assert.strictEqual(qZhCard.card.draft.name, '交通卡充值');
});

test('ledgerAssistant: full-app actions (txn_modify, reimburse_settle, recurring_manage, month_compare, dual-layer router, dup txnIds)', () => {
  const assistant = loadTsModule('src/ai/ledgerAssistant.ts');
  const fresh = seedMod.buildSeedState();
  const diningRoot = fresh.categories.find((c) => c.kind === 'expense' && !c.parentId && c.name === '餐饮');
  const coffeeCat = fresh.categories.find((c) => c.kind === 'expense' && c.parentId && /咖啡|饮品|奶茶/.test(c.name));
  const trafficRoot = fresh.categories.find((c) => c.kind === 'expense' && !c.parentId && c.name === '交通');
  const now = new Date(2026, 11, 15, 14, 0, 0).getTime();

  const state = {
    ...fresh,
    accounts: [
      { id: 'acc_wx', name: '微信零钱', kind: 'asset', group: 'wechat', icon: 'wallet', sortIndex: 0, balance: 1500 },
      { id: 'acc_cmb', name: '招商银行', kind: 'asset', group: 'bank', icon: 'card', sortIndex: 1, balance: 9000 },
    ],
    budgets: { '2026-12': 3000 },
    categoryBudgets: {},
    recurringBills: [
      {
        id: 'rec_rent',
        name: '房租',
        amount: 2800,
        direction: 'expense',
        frequency: 'monthly',
        dayOfMonth: 1,
        nextRunAt: new Date(2027, 0, 1, 9, 0, 0).getTime(),
        enabled: true,
        createdAt: now - 86400_000,
      },
    ],
    txns: [
      // 最近一笔：瑞幸咖啡
      {
        id: 'tx_last_luckin',
        amount: 16.8,
        merchant: '瑞幸咖啡',
        note: '',
        date: now - 60_000,
        createdAt: now - 60_000,
        categoryId: trafficRoot.id,
        accountId: 'acc_wx',
        direction: 'expense',
        status: 'confirmed',
      },
      // 5 分钟内疑似重复的另一笔瑞幸
      {
        id: 'tx_dup_luckin',
        amount: 16.8,
        merchant: '瑞幸咖啡',
        note: '',
        date: now - 120_000,
        createdAt: now - 120_000,
        categoryId: trafficRoot.id,
        accountId: 'acc_wx',
        direction: 'expense',
        status: 'confirmed',
      },
      // 待报销账单
      {
        id: 'tx_reimb_didi',
        amount: 42.5,
        merchant: '滴滴出行',
        note: '',
        date: new Date(2026, 11, 12, 10, 0, 0).getTime(),
        categoryId: trafficRoot.id,
        accountId: 'acc_cmb',
        direction: 'expense',
        status: 'confirmed',
        reimburseStatus: 'pending',
      },
      // 连续 2 个月隐形固定扣费（每月 10 日左右 Spotify 18 元）
      {
        id: 'tx_sub_12',
        amount: 18,
        merchant: 'Spotify会员',
        note: '',
        date: new Date(2026, 11, 10, 9, 0, 0).getTime(),
        categoryId: diningRoot.id,
        accountId: 'acc_wx',
        direction: 'expense',
        status: 'confirmed',
      },
      {
        id: 'tx_sub_11',
        amount: 18,
        merchant: 'Spotify会员',
        note: '',
        date: new Date(2026, 10, 11, 9, 0, 0).getTime(),
        categoryId: diningRoot.id,
        accountId: 'acc_wx',
        direction: 'expense',
        status: 'confirmed',
      },
    ],
  };

  // 1) 修改最近账单（分类 + 金额 + 账户）
  const editRes = assistant.planAssistantTurn(
    `把刚才那笔瑞幸改成${coffeeCat ? coffeeCat.name : '餐饮'} 22元 招商银行`,
    state,
    now
  );
  assert.strictEqual(editRes.intent, 'txn_modify_action');
  assert.strictEqual(editRes.skipLlmText, true);
  assert.strictEqual(editRes.card.op, 'edit');
  assert.strictEqual(editRes.card.txnId, 'tx_last_luckin');
  assert.strictEqual(editRes.card.patch.amount, 22);
  assert.strictEqual(editRes.card.patch.accountId, 'acc_cmb');
  assert.ok(editRes.card.patch.categoryId);

  // 2) 删除刚才那笔账单
  const delRes = assistant.planAssistantTurn('删掉刚才记错的那笔瑞幸', state, now);
  assert.strictEqual(delRes.intent, 'txn_modify_action');
  assert.strictEqual(delRes.card.op, 'delete');
  assert.strictEqual(delRes.card.txnId, 'tx_last_luckin');

  // 3) 一键核销待报销
  const reimbSettle = assistant.planAssistantTurn('把滴滴报销核销了', state, now);
  assert.strictEqual(reimbSettle.intent, 'reimburse_action');
  assert.strictEqual(reimbSettle.skipLlmText, true);
  assert.strictEqual(reimbSettle.card.items.length, 1);
  assert.strictEqual(reimbSettle.card.items[0].txnId, 'tx_reimb_didi');

  // 4) 暂停 / 删除周期账单
  const pauseRec = assistant.planAssistantTurn('暂停房租周期账单', state, now);
  assert.strictEqual(pauseRec.intent, 'recurring_manage_action');
  assert.strictEqual(pauseRec.card.op, 'pause');
  assert.strictEqual(pauseRec.card.billId, 'rec_rent');

  const delRec = assistant.planAssistantTurn('删除房租周期账单', state, now);
  assert.strictEqual(delRec.intent, 'recurring_manage_action');
  assert.strictEqual(delRec.card.op, 'delete');

  // 5) 跨月对比 + 隐形订阅发现
  const cmpRes = assistant.planAssistantTurn('这月比上月多花在哪了？顺便看看有哪些隐形订阅', state, now);
  assert.strictEqual(cmpRes.intent, 'month_compare');
  assert.strictEqual(cmpRes.card.kind, 'month_compare');
  assert.ok(cmpRes.card.suspectedRecurring.some((s) => s.merchant === 'Spotify会员'));

  // 6) 自然口语预算设置（控制在...以内）
  const ctrlBudget = assistant.planAssistantTurn('把这月餐饮控制在 1500 以内', state, now);
  assert.strictEqual(ctrlBudget.intent, 'budget_action');
  assert.strictEqual(ctrlBudget.card.amount, 1500);
  assert.strictEqual(ctrlBudget.card.rootCategoryName, '餐饮');

  // 7) 体检卡片重复组带真实 txnIds（支持一键保留 1 笔）
  const auditRes = assistant.planAssistantTurn('帮我体检一下账本', state, now);
  assert.strictEqual(auditRes.intent, 'audit');
  assert.strictEqual(auditRes.card.duplicateSamples.length, 1);
  assert.deepStrictEqual(auditRes.card.duplicateSamples[0].txnIds, [
    'tx_last_luckin',
    'tx_dup_luckin',
  ]);

  // 8) 双层语义路由：一般口语附带 routerPrompt，经 executeRoutedToolCall 精准出卡且不无限递归
  const openChat = assistant.planAssistantTurn('我最近是不是被啥自动扣费背刺了', state, now);
  assert.strictEqual(openChat.intent, 'general_chat');
  assert.ok(openChat.routerPrompt && openChat.routerPrompt.schema);

  const routed = assistant.executeRoutedToolCall(
    { tool: 'month_compare', normalizedQuery: '这月比上月多花在哪了' },
    '我最近是不是被啥自动扣费背刺了',
    state,
    now
  );
  assert.ok(routed && routed.intent === 'month_compare' && routed.card?.kind === 'month_compare');
  assert.strictEqual(
    assistant.executeRoutedToolCall({ tool: 'none', normalizedQuery: '' }, '你好', state, now),
    null
  );

  // 9) 自检回归：多待报销按简称精准定位、非首条长商户名精准修改、高频日常消费不误报隐形订阅
  const state2 = {
    ...state,
    txns: [
      {
        id: 'tx_newest_other',
        amount: 5,
        merchant: '地铁出行',
        note: '',
        date: now - 10_000,
        createdAt: now - 10_000,
        categoryId: trafficRoot.id,
        accountId: 'acc_wx',
        direction: 'expense',
        status: 'confirmed',
      },
      {
        id: 'tx_long_luckin',
        amount: 16.8,
        merchant: '瑞幸咖啡(软件园店)',
        note: '',
        date: now - 60_000,
        createdAt: now - 60_000,
        categoryId: trafficRoot.id,
        accountId: 'acc_wx',
        direction: 'expense',
        status: 'confirmed',
      },
      {
        id: 'tx_reimb_train',
        amount: 320,
        merchant: '出差高铁票',
        note: '',
        date: new Date(2026, 11, 11, 10, 0, 0).getTime(),
        categoryId: trafficRoot.id,
        accountId: 'acc_cmb',
        direction: 'expense',
        status: 'confirmed',
        reimburseStatus: 'pending',
      },
      {
        id: 'tx_reimb_didi',
        amount: 42.5,
        merchant: '滴滴出行',
        note: '',
        date: new Date(2026, 11, 12, 10, 0, 0).getTime(),
        categoryId: trafficRoot.id,
        accountId: 'acc_cmb',
        direction: 'expense',
        status: 'confirmed',
        reimburseStatus: 'pending',
      },
      // 高频日常店（11 月 3 次 + 12 月 3 次）：绝不能被误判为按月固定订阅
      ...[1, 5, 10].map((d, idx) => ({
        id: `tx_freq_11_${idx}`,
        amount: 15,
        merchant: '楼下便利店',
        note: '',
        date: new Date(2026, 10, d, 9, 0, 0).getTime(),
        categoryId: diningRoot.id,
        accountId: 'acc_wx',
        direction: 'expense',
        status: 'confirmed',
      })),
      ...[2, 6, 10].map((d, idx) => ({
        id: `tx_freq_12_${idx}`,
        amount: 15,
        merchant: '楼下便利店',
        note: '',
        date: new Date(2026, 11, d, 9, 0, 0).getTime(),
        categoryId: diningRoot.id,
        accountId: 'acc_wx',
        direction: 'expense',
        status: 'confirmed',
      })),
    ],
  };

  const narrowReimb = assistant.planAssistantTurn('把滴滴报销核销了', state2, now);
  assert.strictEqual(narrowReimb.intent, 'reimburse_action');
  assert.strictEqual(narrowReimb.card.items.length, 1);
  assert.strictEqual(narrowReimb.card.items[0].txnId, 'tx_reimb_didi');

  const fuzzyEdit = assistant.planAssistantTurn('把刚才那笔瑞幸改成餐饮', state2, now);
  assert.strictEqual(fuzzyEdit.intent, 'txn_modify_action');
  assert.strictEqual(fuzzyEdit.card.txnId, 'tx_long_luckin');

  const cmpNoFalseSub = assistant.planAssistantTurn('这月比上月多花在哪了', state2, now);
  assert.strictEqual(
    cmpNoFalseSub.card.suspectedRecurring.some((s) => s.merchant === '楼下便利店'),
    false
  );
});

test('smartClassify: resolveCategoryByName direction-safe, inferCategoryLocally history/keyword, findRuleConflicts', () => {
  const smart = loadTsModule('src/ai/smartClassify.ts');
  const fresh = seedMod.buildSeedState();
  const expChild = fresh.categories.find((c) => c.kind === 'expense' && !!c.parentId && c.enabled);
  const incChild = fresh.categories.find((c) => c.kind === 'income' && !!c.parentId && c.enabled);
  assert.ok(expChild && incChild);

  // 绝不跨收支方向错配分类
  assert.strictEqual(smart.resolveCategoryByName(incChild.name, 'expense', fresh.categories)?.id !== incChild.id, true);
  assert.strictEqual(smart.resolveCategoryByName(expChild.name, 'expense', fresh.categories)?.id, expChild.id);

  // 历史同类高频投票推断
  const hist = [
    { id: 'h1', amount: 30, merchant: '概念图文', date: 1000, direction: 'expense', categoryId: expChild.id, status: 'confirmed' },
    { id: 'h2', amount: 25, merchant: '概念图文', date: 2000, direction: 'expense', categoryId: expChild.id, status: 'confirmed' },
  ];
  const hint = smart.inferCategoryLocally({
    merchant: '概念图文',
    direction: 'expense',
    categories: fresh.categories,
    historyTxns: hist,
  });
  assert.ok(hint && hint.categoryId === expChild.id && hint.source === 'history');

  // 冲突与重复规则检测
  const rules = [
    { id: 'r1', kind: 'category', keyword: '瑞幸', targetId: expChild.id, priority: 100, enabled: true, provenance: 'synthesized' },
    { id: 'r2', kind: 'category', keyword: '瑞幸', targetId: 'other_cat', priority: 90, enabled: true, provenance: 'user' },
    { id: 'r3', kind: 'account', keyword: '招行', targetId: 'a1', priority: 100, enabled: true, provenance: 'synthesized' },
    { id: 'r4', kind: 'account', keyword: '招行', targetId: 'a1', priority: 80, enabled: true, provenance: 'seed' },
  ];
  const conflicts = smart.findRuleConflicts(rules, fresh.categories, [{ id: 'a1', name: '招商银行' }]);
  assert.strictEqual(conflicts.length, 2);
  assert.strictEqual(conflicts[0].type, 'conflict');
  assert.strictEqual(conflicts[0].keyword, '瑞幸');
  assert.strictEqual(conflicts[1].type, 'duplicate');
});

test('parser upgrade: OCR 28·50/Y28.50 fix, independent refund vs refund-button anti-FP, FX RMB, multi-discount & combo pay', () => {
  const richAccounts = [
    { id: 'a_cmb_d', name: '招商银行', kind: 'asset', group: 'bank', cardType: 'debit', cardTail: '8842' },
    { id: 'a_cmb_c', name: '招商银行', kind: 'liability', group: 'bank', cardType: 'credit', cardTail: '4417' },
    { id: 'a_ccb_d', name: '建设银行储蓄卡', kind: 'asset', group: 'bank', cardType: 'debit', cardTail: '6618' },
    { id: 'a_wx', name: '微信零钱', kind: 'asset', group: 'wechat' },
    { id: 'a_yeb', name: '余额宝', kind: 'asset', group: 'alipay' },
    { id: 'a_hb', name: '花呗', kind: 'liability', group: 'alipay' },
    { id: 'a_bt', name: '京东白条', kind: 'liability', group: 'jd' },
    { id: 'a_ecny', name: '数字人民币', kind: 'asset', group: 'other' },
  ];

  // 1) OCR 中圆点小数 28·50 → 28.5（绝不再放大为 2850 或截断为 50），且 + ·1.00 零退化
  const rDot = parser.parseSentence(
    '账单详情\n瑞幸咖啡\n-28·50\n交易成功\n支付时间\n2026-12-16 09:15:22\n付款方式\n微信零钱',
    sampleCats,
    richAccounts
  );
  assert.strictEqual(rDot.amount, 28.5);
  assert.strictEqual(rDot.direction, 'expense');
  assert.strictEqual(rDot.merchant, '瑞幸咖啡');
  assert.strictEqual(rDot.account?.name, '微信零钱');

  // [主金额] 中的 28·50 同样精准修复
  const rStructDot = parser.parseSentence('[主标题] 瑞幸咖啡\n[主金额] -28·50\n交易成功', sampleCats, richAccounts);
  assert.strictEqual(rStructDot.amount, 28.5);
  assert.strictEqual(rStructDot.direction, 'expense');

  // OCR Y28.50 → ¥28.50（且不误伤 Y12 机型）
  const rYenOcr = parser.parseSentence('账单详情\n星巴克\nY28.50\n交易成功', sampleCats, richAccounts);
  assert.strictEqual(rYenOcr.amount, 28.5);
  assert.strictEqual(rYenOcr.merchant, '星巴克');

  // 2) 独立退款详情页 → income + 卡尾号 8842
  const rRefund = parser.parseSentence(
    '退款详情\n山姆会员商店\n退款金额 ¥69.90\n退款成功\n原路退回至 招商银行储蓄卡(8842)\n到账时间 2026-12-16 14:20:10',
    sampleCats,
    richAccounts
  );
  assert.strictEqual(rRefund.amount, 69.9);
  assert.strictEqual(rRefund.direction, 'income');
  assert.strictEqual(rRefund.merchant, '山姆会员商店');
  assert.strictEqual(rRefund.cardTail, '8842');
  assert.strictEqual(rRefund.account?.id, 'a_cmb_d');

  // 3) 反例防误伤：正常消费账单底部带「退款记录 / 申请售后」按钮，绝不能判为收入
  const rNormalWithRefundBtn = parser.parseSentence(
    '账单详情\n海底捞火锅\n-188.00\n交易成功\n支付时间 2026-12-15 19:20:00\n付款方式 余额宝\n退款记录\n申请售后',
    sampleCats,
    richAccounts
  );
  assert.strictEqual(rNormalWithRefundBtn.amount, 188);
  assert.strictEqual(rNormalWithRefundBtn.direction, 'expense');
  assert.strictEqual(rNormalWithRefundBtn.merchant, '海底捞火锅');

  // 4) 外币消费 + 人民币折算（Apple Services USD 9.99 / 折合人民币 ¥72.30）
  const rFx = parser.parseSentence(
    '交易详情\nApple Services\nUSD 9.99\n折合人民币 ¥72.30\n交易成功\n交易时间 2026-12-16 10:02:11\n交易卡号 招商银行信用卡(4417)',
    sampleCats,
    richAccounts
  );
  assert.strictEqual(rFx.amount, 72.3);
  assert.strictEqual(rFx.merchant, 'Apple Services');
  assert.strictEqual(rFx.account?.id, 'a_cmb_c');

  // 5) 国补 + 多重满减 + 实付款并存
  const rSubsidy = parser.parseSentence(
    '订单详情\n京东自营数码旗舰店\n商品金额 ¥1,299.00\n政府补贴 -¥194.85\n店铺满减 -¥50.00\n淘金币抵扣 -¥4.15\n实付款 ¥1,050.00\n付款方式 京东白条',
    sampleCats,
    richAccounts
  );
  assert.strictEqual(rSubsidy.amount, 1050);
  assert.strictEqual(rSubsidy.merchant, '京东自营数码旗舰店');
  assert.strictEqual(rSubsidy.account?.id, 'a_bt');

  // 无实付行时多项优惠累加扣除
  const rMultiOff = parser.parseSentence(
    '订单详情\n盒马鲜生\n订单金额 100.00\n店铺立减 -12.00\n平台红包 -5.50\n付款方式 余额宝',
    sampleCats,
    richAccounts
  );
  assert.strictEqual(rMultiOff.amount, 82.5);

  // 6) 组合支付：不抢子通道小额，主账户锁定实扣额更大的通道（招行 74.00 > 零钱 12.40）
  const rCombo = parser.parseSentence(
    '账单详情\n盒马鲜生\n-86.40\n支付成功\n支付时间 2026-12-16 18:45:00\n支付方式 微信零钱(12.40)+招商银行储蓄卡(8842)(74.00)',
    sampleCats,
    richAccounts
  );
  assert.strictEqual(rCombo.amount, 86.4);
  assert.strictEqual(rCombo.merchant, '盒马鲜生');
  assert.strictEqual(rCombo.cardTail, '8842');
  assert.strictEqual(rCombo.account?.id, 'a_cmb_d');
});

test('parser upgrade: Apple Pay, 12306 rail, credit card repay transfer, PengYiXia, ride-hailing & Digital RMB', () => {
  const richAccounts = [
    { id: 'a_cmb_d', name: '招商银行', kind: 'asset', group: 'bank', cardType: 'debit', cardTail: '8842' },
    { id: 'a_cmb_c', name: '招商银行', kind: 'liability', group: 'bank', cardType: 'credit', cardTail: '4417' },
    { id: 'a_ccb_d', name: '建设银行储蓄卡', kind: 'asset', group: 'bank', cardType: 'debit', cardTail: '6618' },
    { id: 'a_wx', name: '微信零钱', kind: 'asset', group: 'wechat' },
    { id: 'a_yeb', name: '余额宝', kind: 'asset', group: 'alipay' },
    { id: 'a_ecny', name: '数字人民币', kind: 'asset', group: 'other' },
  ];

  // 1) Apple Pay 钱包刷卡通知
  const rApple = parser.parseSentence(
    '通过 Apple Pay 在 麦当劳 消费 ¥35.00\n招商银行储蓄卡 ****8842\n2026-12-16 12:18',
    sampleCats,
    richAccounts
  );
  assert.strictEqual(rApple.amount, 35);
  assert.strictEqual(rApple.direction, 'expense');
  assert.strictEqual(rApple.merchant, '麦当劳');
  assert.strictEqual(rApple.account?.id, 'a_cmb_d');

  // 2) 铁路 12306：不抢车次 G1234、车厢 08车、未来发车时间 12月20日
  const rRail = parser.parseSentence(
    '订单详情\n铁路12306\nG1234次 08车05A号\n2026年12月20日 09:30开\n实付金额 ¥243.50\n支付时间 2026-12-16 11:05:12\n付款方式 余额宝',
    sampleCats,
    richAccounts
  );
  assert.strictEqual(rRail.amount, 243.5);
  assert.strictEqual(rRail.merchant, '铁路12306');
  assert.strictEqual(rRail.account?.id, 'a_yeb');
  const railDate = new Date(rRail.date);
  assert.strictEqual(railDate.getDate(), 16);

  // 3) 信用卡还款：不抢本期应还/最低还款，自动配对 建行储蓄卡(6618) → 招行信用卡(4417)
  const rCcRepay = parser.parseSentence(
    '信用卡还款通知\n招商银行信用卡(4417)\n本期应还 3,240.50\n最低还款 324.05\n本次已还金额 1,500.00\n还款成功\n扣款账户 建设银行储蓄卡(6618)',
    sampleCats,
    richAccounts
  );
  assert.strictEqual(rCcRepay.amount, 1500);
  assert.strictEqual(rCcRepay.direction, 'transfer');
  assert.strictEqual(rCcRepay.transferFrom?.id, 'a_ccb_d');
  assert.strictEqual(rCcRepay.transferTo?.id, 'a_cmb_c');
  assert.strictEqual(rCcRepay.merchant, '建设银行储蓄卡 → 招商银行');

  // 4) 支付宝碰一下 + 立减
  const rPeng = parser.parseSentence(
    '账单详情\n碰一下支付-7-11便利店\n-12.80\n交易成功\n订单金额 14.00\n碰一下立减 -1.20\n付款方式 余额宝',
    sampleCats,
    richAccounts
  );
  assert.strictEqual(rPeng.amount, 12.8);
  assert.strictEqual(rPeng.merchant, '7-11便利店');

  // 5) 网约车：排除 8.5公里 / 18分钟 / 优惠券
  const rTaxi = parser.parseSentence(
    '订单详情\n高德打车\n里程 8.5公里\n时长 18分钟\n优惠券 -5.00\n实付 23.40元\n支付成功\n支付方式 微信零钱',
    sampleCats,
    richAccounts
  );
  assert.strictEqual(rTaxi.amount, 23.4);
  assert.strictEqual(rTaxi.merchant, '高德打车');
  assert.strictEqual(rTaxi.account?.id, 'a_wx');

  // 6) 数字人民币 充钱包 & 存银行 双向互转
  const rEcnyIn = parser.parseSentence(
    '数字人民币\n充钱包\n100.00\n交易成功\n付款方式 招商银行储蓄卡(8842)\n2026-12-16 15:10:00',
    sampleCats,
    richAccounts
  );
  assert.strictEqual(rEcnyIn.amount, 100);
  assert.strictEqual(rEcnyIn.direction, 'transfer');
  assert.strictEqual(rEcnyIn.transferFrom?.id, 'a_cmb_d');
  assert.strictEqual(rEcnyIn.transferTo?.id, 'a_ecny');

  const rEcnyOut = parser.parseSentence(
    '数字人民币\n存银行\n80.00\n交易成功\n到账方式 招商银行储蓄卡(8842)\n2026-12-16 16:00:00',
    sampleCats,
    richAccounts
  );
  assert.strictEqual(rEcnyOut.amount, 80);
  assert.strictEqual(rEcnyOut.direction, 'transfer');
  assert.strictEqual(rEcnyOut.transferFrom?.id, 'a_ecny');
  assert.strictEqual(rEcnyOut.transferTo?.id, 'a_cmb_d');
});

test('parser upgrade: spoken single-line transfer, AA per-person, k/w scale money, anti-FP & relative weekday/last-month', () => {
  const richAccounts = [
    { id: 'a_cmb_d', name: '招商银行', kind: 'asset', group: 'bank', cardType: 'debit', cardTail: '8842' },
    { id: 'a_wx', name: '微信零钱', kind: 'asset', group: 'wechat' },
    { id: 'a_yeb', name: '余额宝', kind: 'asset', group: 'alipay' },
    { id: 'a_hb', name: '花呗', kind: 'liability', group: 'alipay' },
  ];
  const refNow = new Date(2026, 11, 16, 17, 0, 0).getTime(); // 2026-12-16 周三

  // 1) 单行口语互转 & 负债还款
  const rTr1 = parser.parseSentence('从招行转余额宝 500', sampleCats, richAccounts, 'expense', refNow);
  assert.strictEqual(rTr1.direction, 'transfer');
  assert.strictEqual(rTr1.amount, 500);
  assert.strictEqual(rTr1.transferFrom?.id, 'a_cmb_d');
  assert.strictEqual(rTr1.transferTo?.id, 'a_yeb');

  const rTr2 = parser.parseSentence('招行还花呗 800', sampleCats, richAccounts, 'expense', refNow);
  assert.strictEqual(rTr2.direction, 'transfer');
  assert.strictEqual(rTr2.amount, 800);
  assert.strictEqual(rTr2.transferFrom?.id, 'a_cmb_d');
  assert.strictEqual(rTr2.transferTo?.id, 'a_hb');

  const rTr3 = parser.parseSentence('零钱提现到招行 300', sampleCats, richAccounts, 'expense', refNow);
  assert.strictEqual(rTr3.direction, 'transfer');
  assert.strictEqual(rTr3.amount, 300);
  assert.strictEqual(rTr3.transferFrom?.id, 'a_wx');
  assert.strictEqual(rTr3.transferTo?.id, 'a_cmb_d');

  // 反例：对外转账给个人绝不误判为互转
  const rOutPerson = parser.parseSentence('转给张三 200', sampleCats, richAccounts, 'expense', refNow);
  assert.strictEqual(rOutPerson.direction, 'expense');
  assert.strictEqual(rOutPerson.amount, 200);

  // 2) AA 人均优先个人实付，不抢总价
  const rAa = parser.parseSentence('跟朋友吃饭一共300 AA每人75', sampleCats, richAccounts, 'expense', refNow);
  assert.strictEqual(rAa.amount, 75);
  assert.strictEqual(rAa.direction, 'expense');

  // 3) 千/万缩写金额 + 65W/4K 科技词反例防误伤
  const rK1 = parser.parseSentence('发奖金 1.5k 招行', sampleCats, richAccounts, 'expense', refNow);
  assert.strictEqual(rK1.amount, 1500);
  assert.strictEqual(rK1.direction, 'income');
  assert.strictEqual(rK1.account?.id, 'a_cmb_d');

  assert.strictEqual(parser.parseSentence('收到项目款 1k2', sampleCats, richAccounts, 'expense', refNow).amount, 1200);
  assert.strictEqual(parser.parseSentence('发工资 2.5w', sampleCats, richAccounts, 'expense', refNow).amount, 25000);
  assert.strictEqual(parser.parseSentence('卖二手电脑 3千5', sampleCats, richAccounts, 'expense', refNow).amount, 3500);

  // 反例：65W 快充 / 4K 显示器（含带「的」）绝不能把功率/分辨率当成钱；KFC35/ChatGPT140 不被车次正则误伤
  assert.strictEqual(parser.parseSentence('买了个65W快充花了129', sampleCats, richAccounts, 'expense', refNow).amount, 129);
  assert.strictEqual(parser.parseSentence('买了个65W的充电头129', sampleCats, richAccounts, 'expense', refNow).amount, 129);
  assert.strictEqual(parser.parseSentence('买4K显示器花了1899', sampleCats, richAccounts, 'expense', refNow).amount, 1899);
  assert.strictEqual(parser.parseSentence('买2K的显示器899', sampleCats, richAccounts, 'expense', refNow).amount, 899);
  assert.strictEqual(parser.parseSentence('KFC35', sampleCats, richAccounts, 'expense', refNow).amount, 35);
  assert.strictEqual(parser.parseSentence('ChatGPT140', sampleCats, richAccounts, 'expense', refNow).amount, 140);

  // 反例：带「转」字的日常消费（「用微信买回转寿司支付宝 50」）绝不能误判为互转；「招行还了花呗 800」可正常互转
  const rNoFalseTr = parser.parseSentence('用微信买回转寿司支付宝 50', sampleCats, richAccounts, 'expense', refNow);
  assert.strictEqual(rNoFalseTr.direction, 'expense');
  assert.strictEqual(rNoFalseTr.amount, 50);

  const rRepayLe = parser.parseSentence('招行还了花呗 800', sampleCats, richAccounts, 'expense', refNow);
  assert.strictEqual(rRepayLe.direction, 'transfer');
  assert.strictEqual(rRepayLe.amount, 800);

  // 反例：含负号主金额且无「支付成功」行、同时附带「退款记录：退款成功」的部分退款消费单，仍应保持支出与原金额
  const rPartialRefundNoOk = parser.parseSentence(
    '某奶茶店\n-50.00\n退款记录：退款成功 ¥10.00\n付款方式 微信零钱',
    sampleCats,
    richAccounts,
    'expense',
    refNow
  );
  assert.strictEqual(rPartialRefundNoOk.direction, 'expense');
  assert.strictEqual(rPartialRefundNoOk.amount, 50);

  // 4) 人数/折扣防误抢 & 清洗
  const rPeopleDisc = parser.parseSentence('3个人吃烧烤8折花了198', sampleCats, richAccounts, 'expense', refNow);
  assert.strictEqual(rPeopleDisc.amount, 198);
  assert.strictEqual(rPeopleDisc.merchant, '烧烤');

  // 5) 相对日期：上个月15号 & 孤立周二（防误伤「每周三」）
  const rLastMo = parser.parseSentence('上个月15号买菜 36', sampleCats, richAccounts, 'expense', refNow);
  assert.strictEqual(rLastMo.amount, 36);
  const dLastMo = new Date(rLastMo.date);
  assert.strictEqual(dLastMo.getMonth(), 10); // 11月
  assert.strictEqual(dLastMo.getDate(), 15);

  const rBareWeekday = parser.parseSentence('周二中午吃面 22', sampleCats, richAccounts, 'expense', refNow);
  assert.strictEqual(rBareWeekday.amount, 22);
  assert.strictEqual(new Date(rBareWeekday.date).getDate(), 15); // 2026-12-15 周二

  assert.strictEqual(parseRules.parseSpokenDateTime('每周三定投 500', refNow), undefined);
});

test('parseRules specificity, 26 golden cases & native auto-engine.js JSCore bundle parity', () => {
  const vm = require('vm');
  const richAccounts = [
    { id: 'a_cmb_d', name: '招商银行', kind: 'asset', group: 'bank', cardType: 'debit', cardTail: '8842' },
    { id: 'a_cmb_c', name: '招商银行', kind: 'liability', group: 'bank', cardType: 'credit', cardTail: '4417' },
    { id: 'a_ccb_d', name: '建设银行储蓄卡', kind: 'asset', group: 'bank', cardType: 'debit', cardTail: '6618' },
    { id: 'a_wx', name: '微信零钱', kind: 'asset', group: 'wechat' },
    { id: 'a_yeb', name: '余额宝', kind: 'asset', group: 'alipay' },
    { id: 'a_hb', name: '花呗', kind: 'liability', group: 'alipay' },
    { id: 'a_bt', name: '京东白条', kind: 'liability', group: 'jd' },
    { id: 'a_ecny', name: '数字人民币', kind: 'asset', group: 'other' },
  ];

  // 1) 规则特异性排序：带 trigger & 多条件(&) 的精准规则必须胜过无 trigger 的泛规则，无论添加顺序如何
  const genericRule = {
    id: 'r_gen',
    kind: 'merchant_normalize',
    origin: 'ai_new',
    pattern: '星巴克',
    replacement: '星巴克泛名',
    summary: '泛规则',
    enabled: true,
    hitCount: 0,
    createdAt: 2,
    updatedAt: 2,
  };
  const specificRule = {
    id: 'r_spec',
    kind: 'merchant_normalize',
    origin: 'ai_new',
    trigger: '支付宝&星巴克',
    pattern: '星巴克',
    replacement: '星巴克臻选',
    summary: '精准规则',
    enabled: true,
    hitCount: 0,
    createdAt: 1,
    updatedAt: 1,
  };
  const rSpecOrder1 = parser.parseSentence('支付宝账单\n星巴克\n-38.00\n交易成功', sampleCats, richAccounts, 'expense', Date.now(), [specificRule, genericRule]);
  const rSpecOrder2 = parser.parseSentence('支付宝账单\n星巴克\n-38.00\n交易成功', sampleCats, richAccounts, 'expense', Date.now(), [genericRule, specificRule]);
  assert.strictEqual(rSpecOrder1.merchant, '星巴克臻选');
  assert.strictEqual(rSpecOrder2.merchant, '星巴克臻选');

  // 2) 内置沙盒黄金基准库已扩容至 26 条且全部 100% 原生通过
  assert.ok(parseRules.DEFAULT_SANDBOX_GOLDEN_CASES.length >= 26, `expected >= 26 golden cases, got ${parseRules.DEFAULT_SANDBOX_GOLDEN_CASES.length}`);
  for (const g of parseRules.DEFAULT_SANDBOX_GOLDEN_CASES) {
    const r = parser.parseSentence(g.rawText, sampleCats, richAccounts, 'expense');
    assert.strictEqual(r.amount, g.expect.amount, `golden "${g.label}" amount mismatch: got ${r.amount}`);
    assert.strictEqual(r.direction ?? 'expense', g.expect.direction, `golden "${g.label}" direction mismatch: got ${r.direction}`);
    if (g.expect.merchant) {
      assert.strictEqual(r.merchant, g.expect.merchant, `golden "${g.label}" merchant mismatch: got "${r.merchant}"`);
    }
  }

  // 3) 直接装载编译后的原生 iOS JSCore 产物 auto-engine.js 验证同源一致性
  const bundlePath = path.join(__dirname, '..', 'native', 'generated', 'auto-engine.js');
  const bundleCode = fs.readFileSync(bundlePath, 'utf8');
  const sandbox = { console, Date, Math, JSON, RegExp, Array, Object, String, Number, Boolean, Set, Map, WeakMap };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(bundleCode, sandbox);
  assert.strictEqual(typeof sandbox.classifyAutoText, 'function');

  const callNative = (rawText) =>
    JSON.parse(
      sandbox.classifyAutoText(
        rawText,
        JSON.stringify([]),
        JSON.stringify(sampleCats),
        JSON.stringify(richAccounts),
        Date.now(),
        JSON.stringify([])
      )
    );

  const nDot = callNative('账单详情\n瑞幸咖啡\n-28·50\n交易成功\n付款方式 微信零钱');
  assert.strictEqual(nDot.ok, true);
  assert.strictEqual(nDot.amount, 28.5);
  assert.strictEqual(nDot.merchant, '瑞幸咖啡');

  const nRefund = callNative('退款详情\n山姆会员商店\n退款金额 ¥69.90\n退款成功\n原路退回至 招商银行储蓄卡(8842)');
  assert.strictEqual(nRefund.ok, true);
  assert.strictEqual(nRefund.amount, 69.9);
  assert.strictEqual(nRefund.direction, 'income');

  const nFx = callNative('交易详情\nApple Services\nUSD 9.99\n折合人民币 ¥72.30\n交易成功\n交易卡号 招商银行信用卡(4417)');
  assert.strictEqual(nFx.ok, true);
  assert.strictEqual(nFx.amount, 72.3);
  assert.strictEqual(nFx.accountId, 'a_cmb_c');

  const nSpokenTr = callNative('从招行转余额宝 500');
  assert.strictEqual(nSpokenTr.ok, true);
  assert.strictEqual(nSpokenTr.direction, 'transfer');
  assert.strictEqual(nSpokenTr.amount, 500);
  assert.strictEqual(nSpokenTr.transfer?.fromId, 'a_cmb_d');
  assert.strictEqual(nSpokenTr.transfer?.toId, 'a_yeb');

  const nCcRepay = callNative(
    '信用卡还款通知\n招商银行信用卡(4417)\n本期应还 3,240.50\n最低还款 324.05\n本次已还金额 1,500.00\n还款成功\n扣款账户 建设银行储蓄卡(6618)'
  );
  assert.strictEqual(nCcRepay.ok, true);
  assert.strictEqual(nCcRepay.direction, 'transfer');
  assert.strictEqual(nCcRepay.amount, 1500);
  assert.strictEqual(nCcRepay.transfer?.fromId, 'a_ccb_d');
  assert.strictEqual(nCcRepay.transfer?.toId, 'a_cmb_c');

  // 4) 34张真实示例账单实测暴露问题永久回归（不误改「机电→来电」、不因 Lead Fair 误分 AI、建行广告不误分「存款」、折行括号保留「成都地铁」）
  assert.strictEqual(engine.fuzzyIncludes('星河机电工程', '特来电'), false);
  assert.strictEqual(engine.correctOcrText('星河机电工程', '特来电'), '星河机电工程');

  const seedState = seedMod.buildSeedState();
  const leadFairBill = JSON.parse(
    sandbox.classifyAutoText(
      '[主标题] 星河机电工程\n[主金额] -1.00\n全部账单\nLead Fair\n星河机电工程\n-1.00\n退款记录：已退款¥0.85 >\n当前状态：已退款(¥0.85)\n支付时间：2026年12月5日 12:44:41\n支付方式：零钱通',
      JSON.stringify(seedState.rules),
      JSON.stringify(seedState.categories),
      JSON.stringify(richAccounts),
      Date.now(),
      JSON.stringify([])
    )
  );
  assert.strictEqual(leadFairBill.amount, 1);
  assert.strictEqual(leadFairBill.direction, 'expense');
  assert.strictEqual(leadFairBill.merchant, '星河机电工程');
  assert.ok(!(leadFairBill.categoryPath || '').includes('AI'), `Lead Fair must not match AI: ${leadFairBill.categoryPath}`);
  const ccbGoogle = JSON.parse(
    sandbox.classifyAutoText(
      '[主金额] ¥-75.07\n详情\n支出\n¥ -75.07\n您尾号为6618的储蓄账户最新交易提醒：\n交易时间：2026/12/08 16:40:28\n交易类型：支出\n交易金额：75.07\n交易对象：GOOGLE Singapore\n交易摘要：银联无卡支付\n可用余额：36.49\n理财非存款，产品有风险，投资须谨慎（中国建设银行代销）\n账户查询 明细查询 信用卡申请 稳健投资',
      JSON.stringify(seedState.rules),
      JSON.stringify(seedState.categories),
      JSON.stringify(richAccounts),
      Date.now(),
      JSON.stringify([])
    )
  );
  assert.strictEqual(ccbGoogle.amount, 75.07);
  assert.strictEqual(ccbGoogle.merchant, 'GOOGLE Singapore');
  assert.ok(!(ccbGoogle.categoryPath || '').includes('存款'), `should not classify CCB ad as 存款: ${ccbGoogle.categoryPath}`);

  const cdMetro = JSON.parse(
    sandbox.classifyAutoText(
      '[主标题] 成都天府通数字科技有限公司\n[主金额] -11.00\n账单详情\n成都天府通数字科技有限公司\n-11.00\n交易成功\n支付时间：2026-12-06 19:26:56\n付款方式：余额宝 >\n商品说明：成都地铁(幸福大道2026-12-06 18:11:57\n--双流机场2航站楼东2026-12-06 19:2\n6:48)',
      JSON.stringify(seedState.rules),
      JSON.stringify(seedState.categories),
      JSON.stringify(richAccounts),
      Date.now(),
      JSON.stringify([])
    )
  );
  assert.strictEqual(cdMetro.merchant, '成都地铁');
});

// ---------- 4 大原生升级：还款日轻提醒 / 桌面小组件快照 / 完整备份 / 原生配置与 AI 联动 ----------
test('repayment: normalization, short-month & leap-year clamping, 5-day window & zero-balance gate', () => {
  const repay = loadTsModule('src/domain/repayment.ts');

  assert.strictEqual(repay.normalizeRepaymentDay(undefined), undefined);
  assert.strictEqual(repay.normalizeRepaymentDay(0), undefined);
  assert.strictEqual(repay.normalizeRepaymentDay(32), undefined);
  assert.strictEqual(repay.normalizeRepaymentDay('15'), 15);
  assert.strictEqual(repay.normalizeRepaymentDay(31), 31);

  // 平年 2 月 26 日，还款日设为 31 日 → 贴合为 2 月 28 日（2 天后）
  const feb2025 = new Date(2025, 1, 26, 10, 0, 0).getTime();
  const due2025 = repay.computeNextRepaymentDue(31, feb2025);
  assert.strictEqual(due2025.dueMonth, 2);
  assert.strictEqual(due2025.dueDay, 28);
  assert.strictEqual(due2025.daysLeft, 2);

  // 闰年 2 月 27 日，还款日设为 31 日 → 贴合为 2 月 29 日（2 天后）
  const feb2028 = new Date(2028, 1, 27, 10, 0, 0).getTime();
  const due2028 = repay.computeNextRepaymentDue(31, feb2028);
  assert.strictEqual(due2028.dueMonth, 2);
  assert.strictEqual(due2028.dueDay, 29);
  assert.strictEqual(due2028.daysLeft, 2);

  // 跨年：12 月 30 日，还款日设为 2 日 → 次年 1 月 2 日（3 天后）
  const dec30 = new Date(2026, 11, 30, 9, 0, 0).getTime();
  const dueJan = repay.computeNextRepaymentDue(2, dec30);
  assert.strictEqual(dueJan.dueYear, 2027);
  assert.strictEqual(dueJan.dueMonth, 1);
  assert.strictEqual(dueJan.dueDay, 2);
  assert.strictEqual(dueJan.daysLeft, 3);

  const now = new Date(2026, 11, 16, 12, 0, 0).getTime();
  const accs = [
    { id: 'a1', name: '招商信用卡', kind: 'liability', group: 'bank', balance: 2450, repaymentDay: 16, sortIndex: 0, icon: 'card' },
    { id: 'a2', name: '花呗', kind: 'liability', group: 'alipay', balance: 680, repaymentDay: 17, sortIndex: 1, icon: 'flower' },
    { id: 'a3', name: '京东白条', kind: 'liability', group: 'jd', balance: 1200, repaymentDay: 20, sortIndex: 2, icon: 'card' },
    { id: 'a4', name: '已还清卡', kind: 'liability', group: 'bank', balance: 0, repaymentDay: 16, sortIndex: 3, icon: 'card' },
    { id: 'a5', name: '远期卡', kind: 'liability', group: 'bank', balance: 500, repaymentDay: 28, sortIndex: 4, icon: 'card' },
    { id: 'a6', name: '储蓄卡', kind: 'asset', group: 'bank', balance: 9999, repaymentDay: 16, sortIndex: 5, icon: 'card' },
  ];

  // 零余额 / 超过 5 天 / 资产账户均不打扰
  assert.strictEqual(repay.getLiabilityRepaymentReminder(accs[3], now), undefined);
  assert.strictEqual(repay.getLiabilityRepaymentReminder(accs[4], now), undefined);
  assert.strictEqual(repay.getLiabilityRepaymentReminder(accs[5], now), undefined);

  const list = repay.getUpcomingLiabilityReminders(accs, now);
  assert.strictEqual(list.length, 3);
  assert.strictEqual(list[0].accountId, 'a1');
  assert.strictEqual(list[0].label, '今天还款');
  assert.strictEqual(list[0].urgent, true);
  assert.strictEqual(list[1].accountId, 'a2');
  assert.strictEqual(list[1].label, '明天还款');
  assert.strictEqual(list[1].urgent, true);
  assert.strictEqual(list[2].accountId, 'a3');
  assert.strictEqual(list[2].label, '4天后还款');
  assert.strictEqual(list[2].urgent, false);
});

test('widgetSnapshot: builds accurate multi-widget JSON snapshot respecting excludeFromStats & privacy', () => {
  const widgetSnap = loadTsModule('src/domain/widgetSnapshot.ts');
  const now = new Date(2026, 11, 16, 14, 30, 0).getTime();
  const state = {
    seedVersion: 1,
    profile: { name: '测试账本', vip: true, firstOpenAt: now },
    theme: { accent: '#5B6CFF', background: '#F5F5F7', mode: 'system' },
    privacyHidden: false,
    privacyLock: { enabled: true, timeoutSec: 60 },
    autoNotify: { style: 'banner', sound: true },
    categories: [
      { id: 'c_food', name: '餐饮', icon: 'restaurant', color: '#FF9500', kind: 'expense', enabled: true, sortIndex: 0 },
      { id: 'c_coffee', name: '咖啡', icon: 'cafe', color: '#FF9500', kind: 'expense', parentId: 'c_food', enabled: true, sortIndex: 1 },
      { id: 'c_trans', name: '交通', icon: 'car', color: '#4D96FF', kind: 'expense', enabled: true, sortIndex: 2 },
      { id: 'c_sal', name: '工资', icon: 'cash', color: '#34C759', kind: 'income', enabled: true, sortIndex: 0 },
    ],
    accounts: [
      { id: 'acc_1', name: '微信零钱', icon: 'wallet', kind: 'asset', group: 'wechat', balance: 3200, sortIndex: 0 },
      { id: 'acc_2', name: '招商银行', icon: 'card', kind: 'asset', group: 'bank', balance: 15000, sortIndex: 1 },
      { id: 'acc_3', name: '花呗', icon: 'flower', kind: 'liability', group: 'alipay', balance: 800, repaymentDay: 18, sortIndex: 2 },
    ],
    rules: [],
    parseRules: [],
    proposals: [],
    txns: [
      { id: 't1', amount: 18.5, direction: 'expense', merchant: '瑞幸咖啡', categoryId: 'c_coffee', accountId: 'acc_1', date: now - 3600_000, status: 'confirmed' },
      { id: 't2', amount: 35, direction: 'expense', merchant: '滴滴出行', categoryId: 'c_trans', accountId: 'acc_1', date: now - 2 * 86_400_000, status: 'confirmed' },
      { id: 't3', amount: 1000, direction: 'expense', merchant: '不计入支出', categoryId: 'c_food', accountId: 'acc_1', date: now - 1000, status: 'confirmed', excludeFromStats: true },
      { id: 't4', amount: 8000, direction: 'income', merchant: '公司发薪', categoryId: 'c_sal', accountId: 'acc_2', date: now - 5 * 86_400_000, status: 'confirmed' },
    ],
    trash: [],
    budgets: { '2026-12': 2000 },
    categoryBudgets: {},
    recurringBills: [],
    accountGroupOrder: ['wechat', 'bank', 'alipay'],
  };

  const snap = widgetSnap.buildWidgetSummarySnapshot(state, now);
  assert.strictEqual(snap.monthKey, '2026-12');
  assert.strictEqual(snap.monthExpense, 53.5);
  assert.strictEqual(snap.monthIncome, 8000);
  assert.strictEqual(snap.monthBalance, 7946.5);
  assert.strictEqual(snap.todayExpense, 18.5);
  assert.strictEqual(snap.todayCount, 1);
  assert.strictEqual(snap.monthlyBudget, 2000);
  assert.strictEqual(snap.budgetRemaining, 1946.5);
  assert.strictEqual(snap.totalAssets, 18200);
  assert.strictEqual(snap.totalLiabilities, 800);
  assert.strictEqual(snap.netWorth, 17400);
  assert.strictEqual(snap.topCategories[0].name, '交通');
  assert.strictEqual(snap.topCategories[0].amount, 35);
  assert.strictEqual(snap.topCategories[1].name, '餐饮');
  assert.strictEqual(snap.topCategories[1].amount, 18.5);
  assert.strictEqual(snap.upcomingRepays.length, 1);
  assert.strictEqual(snap.upcomingRepays[0].name, '花呗');
  assert.strictEqual(snap.upcomingRepays[0].label, '2天后还款');
  assert.strictEqual(snap.recentTxns.length, 4);
  assert.strictEqual(snap.privacyHidden, false);
  assert.strictEqual(widgetSnap.buildWidgetSummarySnapshot({ ...state, privacyHideAmounts: true }, now).privacyHidden, true);
});

test('backup & assistant & native config: preserves repaymentDay/privacyLock/autoNotify and wires widgets/biometry', () => {
  const backupMod = loadTsModule('src/domain/backup.ts');
  const assistantMod = loadTsModule('src/ai/ledgerAssistant.ts');
  const now = new Date(2026, 11, 16, 12, 0, 0).getTime();

  const sampleState = {
    seedVersion: 1,
    profile: { name: '备份测试', vip: true, firstOpenAt: now },
    theme: { accent: '#4D96FF', background: '#F5F5F7', mode: 'system' },
    privacyHidden: false,
    privacyLock: { enabled: true, timeoutSec: 300 },
    autoNotify: { style: 'both', sound: false },
    categories: sampleCats,
    accounts: [
      { id: 'a_asset', name: '招商银行', icon: 'card', kind: 'asset', group: 'bank', balance: 12000, sortIndex: 0 },
      { id: 'a_liab', name: '招行信用卡', icon: 'card', kind: 'liability', group: 'bank', balance: 1500, repaymentDay: 18, sortIndex: 1 },
    ],
    rules: [],
    parseRules: [],
    proposals: [],
    txns: [],
    trash: [],
    budgets: {},
    categoryBudgets: {},
    recurringBills: [],
    accountGroupOrder: ['bank'],
  };

  const json = backupMod.exportFullBackupJson(sampleState);
  const parsed = backupMod.parseFullBackupJson(json);
  assert.strictEqual(parsed.ok, true);
  assert.deepStrictEqual(parsed.state.privacyLock, { enabled: true, timeoutSec: 300 });
  assert.deepStrictEqual(parsed.state.autoNotify, { style: 'both', sound: false });
  assert.strictEqual(parsed.state.accounts[1].repaymentDay, 18);

  // AI 助手查询近期还款能准确提及临近负债还款日
  const plan = assistantMod.planAssistantTurn('最近有什么要还的？', sampleState, now);
  assert.strictEqual(plan.intent, 'net_worth');
  assert.ok(plan.fallbackReply.includes('招行信用卡'), `expected repayment mention, got: ${plan.fallbackReply}`);
  assert.ok(plan.fallbackReply.includes('2天后还款'));

  // 原生 iOS 配置与插件完备性校验
  const appJson = JSON.parse(fs.readFileSync(path.join(APP_ROOT, 'app.json'), 'utf8'));
  assert.ok(appJson.expo.ios.infoPlist.NSFaceIDUsageDescription, 'NSFaceIDUsageDescription missing');
  assert.ok(appJson.expo.plugins.includes('./plugins/withNativeSystem'), 'withNativeSystem plugin missing');

  const widgetTargetCfg = require(path.join(APP_ROOT, 'targets', 'widget', 'expo-target.config.js'));
  const groups = widgetTargetCfg.entitlements && widgetTargetCfg.entitlements['com.apple.security.application-groups'];
  assert.ok(Array.isArray(groups) && groups.includes('group.com.bukajizhang.ledger'), 'widget App Group missing');

  const widgetSwift = fs.readFileSync(path.join(APP_ROOT, 'targets', 'widget', 'index.swift'), 'utf8');
  assert.ok(widgetSwift.includes('struct LedgerSummaryWidget: Widget'));
  assert.ok(widgetSwift.includes('struct NetWorthWidget: Widget'));
  assert.ok(widgetSwift.includes('struct QuickEntryWidget: Widget'));
  assert.ok(widgetSwift.includes('struct LedgerOverviewWidget: Widget'));
  assert.ok(widgetSwift.includes('AutoEntryLiveActivity()'));
});

test('parser & autoCore: CMB +¥0.50 bill never mis-extracts 42 from masked 付款账号 10*******42', () => {
  const variants = [
    [
      '北京快手科技有限公司',
      '+ ¥ 0.50 ?',
      '余额 ¥ 19.74',
      '交易卡号：一卡通 6214********8842',
      '交易时间：2026-12-16 18:04:25',
      '付款账号：10*******42',
      '付款银行：中国银联成员机构',
      '银行交易类型：银联代付',
      '达标领：至高10元现金红包',
    ].join('\n'),
    [
      '北京快手科技有限公司',
      '+ Y 0.50 (?)',
      '余额 ¥ 19.74',
      '交易卡号：一卡通 6214********8842',
      '付款账号：10*******42',
      '付款银行：中国银联成员机构',
    ].join('\n'),
  ];

  for (const raw of variants) {
    const res = autoCore.analyzeAutoText(raw, [], sampleCats, sampleAccounts, Date.now(), []);
    assert.strictEqual(res.ok, true);
    assert.strictEqual(res.amount, 0.5, `expected 0.5, got ${res.amount}`);
    assert.strictEqual(res.direction, 'income');
    assert.strictEqual(res.accountId, 'acc_cmb');
  }

  // 即使极端情况下主金额行完全丢失，付款账号 10*******42 也绝不可被当作 42 元入账
  const missingMain = [
    '北京快手科技有限公司',
    '余额 ¥ 19.74',
    '交易卡号：一卡通 6214********8842',
    '付款账号：10*******42',
    '付款银行：中国银联成员机构',
  ].join('\n');
  const resNoAmt = autoCore.analyzeAutoText(missingMain, [], sampleCats, sampleAccounts, Date.now(), []);
  assert.notStrictEqual(resNoAmt.amount, 42);

  // 招行右侧圆圈 ? 图标粘连误读为 0 / 逗号小数 / 漏点：0.500 / 0,500 / 0500 / 0.300 / 0,300 / 0300 绝不放大 1000 倍
  const gluedCases = [
    { amtLine: '+ ¥ 0.500', expected: 0.5 },
    { amtLine: '+ ¥ 0,500', expected: 0.5 },
    { amtLine: '+ ¥ 0500', expected: 0.5 },
    { amtLine: '[主金额] +¥0.500', expected: 0.5 },
    { amtLine: '+ ¥ 0.300', expected: 0.3 },
    { amtLine: '+ ¥ 0,300', expected: 0.3 },
    { amtLine: '+ ¥ 0300', expected: 0.3 },
    { amtLine: '[主金额] +¥0·300', expected: 0.3 },
  ];
  for (const c of gluedCases) {
    const raw = [
      '张**',
      c.amtLine,
      '交易卡号：6214********8842',
      '交易时间：2026-12-15 14:55:40',
      '付款账号：61**********38',
      '交易摘要：抖音极速版提现',
      '银行交易类型：银联代付',
    ].join('\n');
    const r = autoCore.analyzeAutoText(raw, [], sampleCats, sampleAccounts, Date.now(), []);
    assert.strictEqual(r.ok, true, `case ${c.amtLine} failed`);
    assert.strictEqual(r.amount, c.expected, `case ${c.amtLine}: expected ${c.expected}, got ${r.amount}`);
    assert.strictEqual(r.direction, 'income');
    assert.strictEqual(r.accountId, 'acc_cmb');
  }
  // 真实千分位金额（1,500 / 12,345.67）保持原样零回归
  assert.strictEqual(parseRules.parseMoneyToken('1,500'), 1500);
  assert.strictEqual(parseRules.parseMoneyToken('12,345.67'), 12345.67);
});

test('ledgerAssistant: prefix-free bookkeeping, compound balance preview, single-account balance, and merchant guard', () => {
  const assistantMod = loadTsModule('src/ai/ledgerAssistant.ts');
  const now = new Date(2026, 11, 16, 21, 16, 0).getTime();
  const richCats = [
    ...sampleCats,
    { id: 'cat_inc_root', name: '经营收入', kind: 'income', icon: 'briefcase', color: '#2FBF71', enabled: true, sortIndex: 10 },
    { id: 'cat_inc_side', name: '副业兼职', parentId: 'cat_inc_root', kind: 'income', icon: 'briefcase', color: '#2FBF71', enabled: true, sortIndex: 11, keywords: ['副业', '兼职', '副业兼职'] },
  ];
  const st = {
    txns: [],
    categories: richCats,
    accounts: [
      { id: 'acc_cmb', name: '招商银行', cardTail: '8842', icon: 'card', kind: 'asset', group: 'bank', balance: 19.74, sortIndex: 0 },
      { id: 'acc_wz', name: '微众银行', cardTail: '2048', icon: 'card', kind: 'asset', group: 'bank', balance: 12840.00, sortIndex: 1 },
    ],
    rules: [],
    budgets: { '2026-12': 3000 },
    categoryBudgets: {},
    parseRules: [],
    recurringBills: [],
  };

  // 1) 复合指令：记一笔 + 追问记完后该账户余额
  const pCompound = assistantMod.planAssistantTurn('招商银行副业兼职 2 元，之后招商银行有多少钱了', st, now);
  assert.strictEqual(pCompound.intent, 'compare_entry');
  assert.strictEqual(pCompound.card.kind, 'compare_entry');
  assert.strictEqual(pCompound.card.ruleEntry.amount, 2);
  assert.strictEqual(pCompound.card.ruleEntry.direction, 'income');
  assert.strictEqual(pCompound.card.ruleEntry.accountId, 'acc_cmb');
  assert.ok(pCompound.card.balancePreview, 'expected balancePreview on compound query');
  assert.strictEqual(pCompound.card.balancePreview.currentBalance, 19.74);
  assert.strictEqual(pCompound.card.balancePreview.afterBalance, 21.74);
  assert.ok(pCompound.fallbackReply.includes('¥21.74'));

  // 2) 免前缀自然口语记账：「招商银行副业兼职 2」「余额宝买咖啡 18」
  const pNatural = assistantMod.planAssistantTurn('招商银行副业兼职 2', st, now);
  assert.strictEqual(pNatural.intent, 'compare_entry');
  assert.strictEqual(pNatural.card.ruleEntry.amount, 2);
  assert.strictEqual(pNatural.card.ruleEntry.direction, 'income');
  const pYebEntry = assistantMod.planAssistantTurn(
    '余额宝买咖啡 18',
    {
      ...st,
      accounts: [
        ...st.accounts,
        { id: 'acc_yeb', name: '余额宝', icon: 'wallet', kind: 'asset', group: 'alipay', balance: 500, sortIndex: 2 },
      ],
    },
    now
  );
  assert.strictEqual(pYebEntry.intent, 'compare_entry');
  assert.strictEqual(pYebEntry.card.ruleEntry.amount, 18);

  // 3) 点名单个账户查余额：「招商银行有多少钱」返回专属余额卡而非全局净资产
  const pSingleAcc = assistantMod.planAssistantTurn('招商银行有多少钱', st, now);
  assert.strictEqual(pSingleAcc.intent, 'net_worth');
  assert.strictEqual(pSingleAcc.card.headlineValue, '¥19.74');
  assert.ok(pSingleAcc.card.title.includes('招商银行'));

  // 4) 原有净资产+预算与纯预算查询零回归
  const pNetBudget = assistantMod.planAssistantTurn('看看我现在的净资产和本月预算剩余情况', st, now);
  assert.strictEqual(pNetBudget.intent, 'net_worth');
  assert.ok(pNetBudget.card.title.includes('资产'));
  const pBudgetOnly = assistantMod.planAssistantTurn('本月预算还剩多少', st, now);
  assert.strictEqual(pBudgetOnly.intent, 'budget');

  // 5) AI 对比轨道若误把账户名填入 merchant，应自动回退为非账户事项名
  const resolved = assistantMod.resolveAiCompareEntry(
    {
      direction: 'income',
      amount: 2,
      merchant: '招商银行',
      categoryName: '副业兼职',
      accountName: '招商银行',
      reason: '副业收入',
    },
    {
      direction: 'income',
      amount: 2,
      merchant: '副业兼职收入',
      categoryId: 'cat_inc_side',
      categoryName: '经营收入 · 副业兼职',
      accountId: 'acc_cmb',
      accountName: '招商银行',
      date: now,
    },
    richCats,
    st.accounts
  );
  assert.strictEqual(resolved.aiEntry.merchant, '副业兼职收入');
});

test('learn: CMB rawText noise (其他收入/现金红包/代付) never enters options or triggers modify on generic seed rule', () => {
  const incCats = [
    ...sampleCats,
    { id: 'cat_inc_other', name: '其他款项', kind: 'income', icon: 'cash', color: '#8E8E93', enabled: true, sortIndex: 10 },
    { id: 'cat_inc_side', name: '副业兼职', kind: 'income', icon: 'briefcase', color: '#2FBF71', enabled: true, sortIndex: 11 },
  ];
  const seedOtherRule = {
    id: 'seed_other_inc',
    kind: 'category',
    keyword: '其他收入',
    targetId: 'cat_inc_other',
    priority: 60,
    enabled: true,
    provenance: 'seed',
    createdAt: 1,
  };
  const seedRedPacketRule = {
    id: 'seed_red_pkt',
    kind: 'category',
    keyword: '现金红包',
    targetId: 'cat_inc_other',
    priority: 60,
    enabled: true,
    provenance: 'seed',
    createdAt: 1,
  };
  const cmbRaw = [
    '北京快手科技有限公司',
    '+ ¥ 0.50 ?',
    '交易卡号：6214********8842',
    '交易时间：2026-12-16 18:04:25',
    '付款账号：10*******42',
    '付款银行：中国银联成员机构',
    '银行交易类型：银联代付',
    '达标领：至高10元现金红包',
    '分类：其他收入',
    '所属账本：请选择',
  ].join('\n');

  const cleaned = learn.cleanRawTextForLearning(cmbRaw);
  assert.ok(!cleaned.includes('现金红包'), `expected ad line stripped, got: ${cleaned}`);
  assert.ok(!cleaned.includes('其他收入'), `expected UI category line stripped, got: ${cleaned}`);
  assert.ok(!cleaned.includes('银联代付'), `expected channel line stripped, got: ${cleaned}`);

  const txn = {
    id: 't_ks_1',
    amount: 0.5,
    direction: 'income',
    merchant: '北京快手科技',
    rawText: cmbRaw,
    categoryId: 'cat_inc_side',
    accountId: 'acc_cmb',
    date: Date.now(),
    status: 'confirmed',
    matchedRuleId: 'seed_other_inc',
  };
  const st = {
    rules: [seedOtherRule, seedRedPacketRule],
    proposals: [],
    categories: incCats,
    accounts: sampleAccounts,
    txns: [txn],
    budgets: {},
  };

  const out = learn.proposeFromCorrection(st, {
    txn,
    field: 'category',
    targetId: 'cat_inc_side',
    matchedRuleId: 'seed_other_inc',
  });
  assert.strictEqual(out.ok, true);
  assert.strictEqual(out.proposal.op, 'new', 'must not propose migrating generic seed rule 其他收入');
  assert.strictEqual(out.proposal.keyword, '北京快手科技');
  const optKws = (out.proposal.options || []).map((o) => o.keyword);
  assert.strictEqual(optKws[0], '北京快手科技');
  for (const bad of ['其他收入', '现金红包', '代付', '银联代付']) {
    assert.ok(!optKws.includes(bad), `noise keyword ${bad} leaked into options: ${optKws.join(',')}`);
  }
});

test('parser: 图一 抖音极速版提现 + 招行「转账给自己」应判为收入·副业兼职，且正常招行互转不退化', () => {
  const st = seedMod.buildSeedState();
  const cmbAcc = {
    id: 'acc_cmb_8842',
    name: '招商银行',
    cardType: 'debit',
    kind: 'asset',
    cardTail: '8842',
    balance: 1000,
    icon: 'bank',
    color: '#D9383A',
    enabled: true,
    sortIndex: 1,
  };
  const dyAcc = {
    id: 'acc_dy_pay',
    name: '抖音支付',
    kind: 'asset',
    balance: 0,
    icon: 'wallet',
    color: '#111111',
    enabled: true,
    sortIndex: 2,
  };
  const ccbAcc = {
    id: 'acc_ccb',
    name: '建设银行',
    cardType: 'debit',
    kind: 'asset',
    balance: 2000,
    icon: 'bank',
    color: '#0066B3',
    enabled: true,
    sortIndex: 3,
  };
  const accounts = [cmbAcc, dyAcc, ccbAcc];

  const dyBill = [
    '[主标题] 抖***科***公*',
    '[主金额] +¥0.30',
    '交易详情',
    '抖***科***公*',
    '+ ¥ 0.30 ?',
    '查看余额，请登录',
    '交易卡号：6214********8842',
    '交易时间：2026-12-16 18:11:10',
    '付款账号：21*****24',
    '付款银行：抖音支付',
    '交易摘要：抖音极速版提现',
    '银行交易类型：网联付款交易',
    '分类：转账给自己 >',
    '所属账本：请选择 >',
  ].join('\n');

  const p1 = parser.parseSentence(dyBill, st.categories, accounts, 'expense');
  assert.strictEqual(p1.direction, 'income', `expected income, got ${p1.direction}`);
  assert.strictEqual(p1.amount, 0.3);
  assert.strictEqual(p1.merchant, '抖音极速版提现');
  assert.strictEqual(p1.account?.id, 'acc_cmb_8842');
  const cls1 = engine.classify(
    { merchant: p1.merchant, note: p1.note, rawText: dyBill, direction: p1.direction },
    st.rules,
    st.categories,
    accounts
  );
  const catName = st.categories.find((c) => c.id === cls1.categoryId)?.name;
  assert.strictEqual(catName, '副业兼职', `expected 副业兼职, got ${catName}`);

  // 回归：招行真正的本人跨行「转账给自己」依然必须识别为 transfer
  const realTransferBill = [
    '交易详情',
    '+ ¥ 500.00',
    '交易卡号：6214********8842',
    '付款银行：建设银行',
    '交易摘要：手机银行转账',
    '分类：转账给自己 >',
  ].join('\n');
  const p2 = parser.parseSentence(realTransferBill, st.categories, accounts, 'expense');
  assert.strictEqual(p2.direction, 'transfer', `real self-transfer must stay transfer, got ${p2.direction}`);

  // 回归：招行「微信提现 / 零钱提现 + 脱敏财付通 + 转账给自己」属于自有钱包提现，必须保持 transfer
  const wxWalletWithdraw = [
    '交易详情',
    '财***科***公*',
    '+ ¥ 200.00',
    '交易卡号：6214********8842',
    '付款银行：财付通',
    '交易摘要：微信零钱提现',
    '分类：转账给自己 >',
  ].join('\n');
  const p3 = parser.parseSentence(wxWalletWithdraw, st.categories, accounts, 'expense');
  assert.strictEqual(p3.direction, 'transfer', `own WeChat wallet withdraw must stay transfer, got ${p3.direction}`);
});

test('parser: 图二「是糕拼多多」图标乱码前缀清洗 + 图三微信商户页「小程序拼着买才便宜」不抢主标题', () => {
  const st = seedMod.buildSeedState();
  const lqtAcc = {
    id: 'acc_lqt',
    name: '零钱通',
    kind: 'asset',
    balance: 500,
    icon: 'wallet',
    color: '#07C160',
    enabled: true,
    sortIndex: 1,
  };

  // 图二：微信账单红心图标误读为「是糕拼多多」
  const pic2 = [
    '[主标题] 是糕拼多多',
    '[主金额] -7.23',
    '是糕拼多多',
    '-7.23',
    '先用后付',
    '当前状态：支付成功',
    '支付方式：零钱通',
  ].join('\n');
  const r2 = parser.parseSentence(pic2, st.categories, [lqtAcc], 'expense');
  assert.strictEqual(r2.merchant, '拼多多', `expected 拼多多, got ${r2.merchant}`);
  assert.strictEqual(r2.amount, 7.23);
  assert.strictEqual(r2.direction, 'expense');
  assert.strictEqual(r2.account?.name, '零钱通');

  // 回归：单行口语「吃麦当劳35」不能被误伤成奇怪结果（保持正确识别）
  const spoken = parser.parseSentence('今天吃麦当劳35', st.categories, [lqtAcc], 'expense');
  assert.strictEqual(spoken.amount, 35);

  // 图三（无主标题标签，模拟旧 OCR 或主标题被拒后回退）：不能识别为「小程序拼着买才便宜」或「先用后付」
  const pic3NoTag = [
    '拼多多 ♡ 喜欢',
    '等547万+人喜欢',
    '小程序 拼着买才便宜 >',
    '服务 交易详情',
    '-7.23',
    '先用后付',
    '当前状态：支付成功',
    '支付方式：零钱通',
  ].join('\n');
  const r3a = parser.parseSentence(pic3NoTag, st.categories, [lqtAcc], 'expense');
  assert.strictEqual(r3a.merchant, '拼多多', `expected 拼多多 (no tag), got ${r3a.merchant}`);
  assert.strictEqual(r3a.amount, 7.23);

  // 图三（即使带了错误主标题 [主标题] 小程序 拼着买才便宜，也能拦截回退到拼多多）
  const pic3BadTag = `[主标题] 小程序 拼着买才便宜\n[主金额] -7.23\n${pic3NoTag}`;
  const r3b = parser.parseSentence(pic3BadTag, st.categories, [lqtAcc], 'expense');
  assert.strictEqual(r3b.merchant, '拼多多', `expected 拼多多 (bad tag), got ${r3b.merchant}`);

  // 图三（BillOcrEngine.formatRow 因「拼多多」与「♡ 喜欢」水平留白较大拼出「拼多多：♡ 喜欢」）
  const pic3ColonHeader = [
    '拼多多：♡ 喜欢',
    '等547万+人喜欢',
    '小程序：拼着买才便宜 >',
    '服务：交易详情',
    '-7.23',
    '先用后付',
    '当前状态：支付成功',
    '支付方式：零钱通',
  ].join('\n');
  const r3c = parser.parseSentence(pic3ColonHeader, st.categories, [lqtAcc], 'expense');
  assert.strictEqual(r3c.merchant, '拼多多', `expected 拼多多 (colon header), got ${r3c.merchant}`);
});

test('parseAdvisor: AI 解析自进化在方向误判、图标前缀乱码、副栏抢主标题三类未硬编码场景均产出零误伤方案', () => {
  const advisor = loadTsModule('src/ai/parseAdvisor.ts');
  const st = seedMod.buildSeedState();
  const accounts = [
    { id: 'a_cmb', name: '招商银行', cardType: 'debit', kind: 'asset', cardTail: '8842', balance: 1000, icon: 'bank', color: '#D9383A', enabled: true, sortIndex: 1 },
    { id: 'a_ccb', name: '建设银行', cardType: 'debit', kind: 'asset', balance: 1000, icon: 'bank', color: '#0066B3', enabled: true, sortIndex: 2 },
    { id: 'a_lqt', name: '零钱通', kind: 'asset', balance: 1000, icon: 'wallet', color: '#07C160', enabled: true, sortIndex: 3 },
  ];
  const runParse = (text, rules) => {
    const p = parser.parseSentence(text, st.categories, accounts, 'expense', Date.now(), rules);
    return {
      merchant: p.merchant,
      amount: p.amount,
      direction: p.direction,
      accountName: p.account?.name,
      date: p.date,
      matchedParseRuleIds: p.matchedParseRuleIds,
    };
  };

  // 构造历史正常招行支出/互转与正常商户单，验证 0 误伤
  const histTxns = [
    {
      id: 'h_cmb_transfer',
      amount: 500,
      direction: 'transfer',
      merchant: '建设银行 → 招商银行',
      rawText: '交易详情\n+ ¥ 500.00\n交易卡号：6214********8842\n付款银行：建设银行\n交易摘要：手机银行转账\n银行交易类型：网联付款交易\n分类：转账给自己 >',
      date: Date.now() - 86400000,
      status: 'confirmed',
    },
    {
      id: 'h_sams_flagship',
      amount: 99,
      direction: 'expense',
      merchant: '山姆会员店旗舰店',
      rawText: '[主标题] 山姆会员店旗舰店\n[主金额] -99.00\n当前状态：支付成功\n支付方式：零钱通',
      date: Date.now() - 86400000,
      status: 'confirmed',
    },
  ];

  // 场景 A：未知平台活动发放，被招行「转账给自己」误判为 transfer，期望纠偏为 income
  const rawA = [
    '交易详情',
    '+ ¥ 1.20',
    '交易卡号：6214********8842',
    '付款银行：星河钱包',
    '交易摘要：星光短剧活动发放',
    '银行交易类型：网联付款交易',
    '分类：转账给自己 >',
  ].join('\n');
  const beforeA = runParse(rawA, []);
  assert.strictEqual(beforeA.direction, 'transfer');
  const evA = advisor.locateBillEvidence(rawA, beforeA, { direction: 'income', merchant: '星光短剧活动发放' }, Date.now());
  const plansA = advisor.synthesizeVerifiedCandidates({
    rawText: rawA,
    beforeParsed: beforeA,
    expected: { direction: 'income', merchant: '星光短剧活动发放' },
    evidence: evA,
    distinctiveTokens: ['星光短剧活动发放', '星河钱包'],
    existingParseRules: [],
    accounts,
    historicalTxns: histTxns,
    runParse,
  });
  assert.ok(plansA.length > 0, 'Scenario A (direction_hint) should synthesize at least one 0-regression plan');
  assert.strictEqual(plansA[0].sandbox.after.direction, 'income');
  assert.strictEqual(plansA[0].sandbox.regressionChangedCount, 0);

  // 场景 B：未硬编码品牌被 Logo 误读加 2 字乱码前缀（「是糕山姆会员店」→「山姆会员店」），且不误伤「山姆会员店旗舰店」
  const rawB = [
    '[主标题] 是糕山姆会员店',
    '[主金额] -68.50',
    '是糕山姆会员店',
    '-68.50',
    '先用后付',
    '当前状态：支付成功',
    '支付方式：零钱通',
  ].join('\n');
  const beforeB = runParse(rawB, []);
  assert.strictEqual(beforeB.merchant, '是糕山姆会员店');
  const evB = advisor.locateBillEvidence(rawB, beforeB, { merchant: '山姆会员店' }, Date.now());
  const plansB = advisor.synthesizeVerifiedCandidates({
    rawText: rawB,
    beforeParsed: beforeB,
    expected: { merchant: '山姆会员店' },
    evidence: evB,
    distinctiveTokens: ['是糕山姆会员店', '零钱通'],
    existingParseRules: [],
    accounts,
    historicalTxns: histTxns,
    runParse,
  });
  assert.ok(plansB.length > 0, 'Scenario B (logo OCR prefix strip) should synthesize at least one 0-regression plan');
  assert.strictEqual(plansB[0].sandbox.after.merchant, '山姆会员店');
  assert.strictEqual(plansB[0].sandbox.regressionChangedCount, 0);

  // 场景 C：微信商户主页未硬编码副栏「精选 买菜天天省」抢走主标题，期望恢复为「叮咚小站」
  const rawC = [
    '[主标题] 精选 买菜天天省',
    '[主金额] -19.90',
    '叮咚小站 ♡ 喜欢',
    '等88万+人喜欢',
    '精选 买菜天天省',
    '-19.90',
    '先用后付',
    '当前状态：支付成功',
    '支付方式：零钱通',
  ].join('\n');
  const beforeC = runParse(rawC, []);
  assert.strictEqual(beforeC.merchant, '精选 买菜天天省');
  const evC = advisor.locateBillEvidence(rawC, beforeC, { merchant: '叮咚小站' }, Date.now());
  const plansC = advisor.synthesizeVerifiedCandidates({
    rawText: rawC,
    beforeParsed: beforeC,
    expected: { merchant: '叮咚小站' },
    evidence: evC,
    distinctiveTokens: ['叮咚小站', '买菜天天省'],
    existingParseRules: [],
    accounts,
    historicalTxns: histTxns,
    runParse,
  });
  assert.ok(plansC.length > 0, 'Scenario C (sub-banner steals title) should synthesize at least one 0-regression plan');
  assert.strictEqual(plansC[0].sandbox.after.merchant, '叮咚小站');
  assert.strictEqual(plansC[0].sandbox.regressionChangedCount, 0);
});

test('parser & autoCore: 微众银行账户首页应精准识别「昨日收益 +2.74」（不被总资产/累计收益抢走）', () => {
  const autoCore = loadTsModule('src/autoCore.ts');
  const st = seedMod.buildSeedState();
  const wbAcc = {
    id: 'acc_wb',
    name: '微众银行',
    cardType: 'debit',
    kind: 'asset',
    group: 'bank',
    balance: 26101.78,
    icon: 'bank',
    color: '#2B6CE6',
    enabled: true,
    sortIndex: 1,
  };

  // 完整首页 OCR（含同行「累计收益 +367.87 昨日收益 +2.74」与大额「总资产 ¥26,101.78」）
  const webankHome = [
    '11:34',
    '用户A 新勋章',
    '交易记录 银行卡 领福利 计划 邀朋友',
    '总资产：¥26,101.78',
    '累计收益 +367.87 昨日收益 +2.74',
    '待领取：最高价值超千元积分资格',
    '微众卡：0.00',
    '转出 转入',
    '固收 +：4.06%',
    '固定资产收益筑底，少量配置股票等 成立以来年化',
    '活期 +：25,471.76',
    '升级！最高可实时转出超100万 昨日 +2.74',
    '稳健理财：630.02',
    '昨日 --',
    '账户 理财 基金 权益 我的',
  ].join('\n');

  const res = autoCore.analyzeAutoText(webankHome, st.rules, st.categories, [wbAcc]);
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.amount, 2.74, `expected 2.74, got ${res.amount}`);
  assert.strictEqual(res.direction, 'income');
  assert.strictEqual(res.merchant, '昨日收益');
  assert.strictEqual(res.accountId, 'acc_wb');
  assert.strictEqual(res.categoryName, '投资收入');

  // 竖排卡片（余额宝 / 零钱通常见：昨日收益 在上一行，+2.74 在下一行）
  const verticalYield = [
    '总资产(元)',
    '26,101.78',
    '昨日收益',
    '+2.74',
    '累计收益',
    '+367.87',
    '活期+',
  ].join('\n');
  const p2 = parser.parseSentence(verticalYield, st.categories, [wbAcc], 'expense');
  assert.strictEqual(p2.amount, 2.74);
  assert.strictEqual(p2.direction, 'income');
  assert.strictEqual(p2.merchant, '昨日收益');
  assert.strictEqual(p2.account?.id, 'acc_wb');

  // 局部裁剪（仅下半屏「活期 + 25,471.76 / 昨日 +2.74」）
  const croppedCard = [
    '活期 + 25,471.76',
    '升级！最高可实时转出超100万 昨日 +2.74',
    '稳健理财 630.02',
    '昨日 --',
  ].join('\n');
  const p3 = parser.parseSentence(croppedCard, st.categories, [wbAcc], 'expense');
  assert.strictEqual(p3.amount, 2.74);
  assert.strictEqual(p3.direction, 'income');
  assert.strictEqual(p3.merchant, '昨日收益');
  assert.strictEqual(p3.account?.id, 'acc_wb');

  // 双列并排卡片（余额宝/银行理财：一行两标签「累计收益 昨日收益」，下一行两数值「+367.87 +2.74」）+ 带单位「昨日收益(元)」
  const twoColYield = [
    '总资产 ¥26,101.78',
    '累计收益：昨日收益',
    '+367.87 +2.74',
    '活期+',
  ].join('\n');
  const p4 = parser.parseSentence(twoColYield, st.categories, [wbAcc], 'expense');
  assert.strictEqual(p4.amount, 2.74);
  assert.strictEqual(p4.direction, 'income');
  assert.strictEqual(p4.merchant, '昨日收益');

  const unitYield = '总资产 ¥10,000.00\n昨日收益(元)：+1.88\n活期+';
  const p5 = parser.parseSentence(unitYield, st.categories, [wbAcc], 'expense');
  assert.strictEqual(p5.amount, 1.88);
  assert.strictEqual(p5.merchant, '昨日收益');

  // 节假日零收益（昨日收益 0.00 / 昨日 --）：不得把总资产 26,101.78 或累计收益 367.87 误当成交易金额入账
  const holidayZero = [
    '总资产：¥26,101.78',
    '累计收益 +367.87',
    '昨日收益 0.00',
    '昨日 --',
  ].join('\n');
  const pZero = parser.parseSentence(holidayZero, st.categories, [wbAcc], 'expense');
  assert.strictEqual(pZero.amount, undefined, `holiday zero yield must not pick total assets, got ${pZero.amount}`);
});

test('router: +native-intent redirectSystemPath 将灵动岛/小组件/快捷指令深链全部映射到合法路由', () => {
  const nativeIntent = loadTsModule('src/app/+native-intent.tsx');
  assert.strictEqual(nativeIntent.redirectSystemPath({ path: 'bukajizhang://home', initial: true }), '/');
  assert.strictEqual(nativeIntent.redirectSystemPath({ path: 'bukajizhang:///home', initial: false }), '/');
  assert.strictEqual(nativeIntent.redirectSystemPath({ path: 'bukaijizhang:///home', initial: false }), '/');
  assert.strictEqual(nativeIntent.redirectSystemPath({ path: '/home', initial: false }), '/');
  assert.strictEqual(nativeIntent.redirectSystemPath({ path: 'bukajizhang://add?dir=expense', initial: false }), '/');
  assert.strictEqual(nativeIntent.redirectSystemPath({ path: 'bukajizhang://auto?text=abc', initial: true }), '/');
  assert.strictEqual(nativeIntent.redirectSystemPath({ path: 'bukajizhang://ai', initial: false }), '/ai');
  assert.strictEqual(nativeIntent.redirectSystemPath({ path: '/(tabs)/rules', initial: false }), '/rules');
  assert.strictEqual(nativeIntent.redirectSystemPath({ path: 'bukajizhang://unknown/foo', initial: false }), '/');
});

test('ledgerAssistant: 余额自动转入余额宝不被误判成查余额，正确返回联动互转动作卡 + 自然语言建规则 + 严格查余额防回归', () => {
  const assistant = loadTsModule('src/ai/ledgerAssistant.ts');
  const st = seedMod.buildSeedState();
  const accounts = [
    {
      id: 'acc_alipay_bal',
      name: '支付宝余额',
      kind: 'asset',
      group: 'alipay',
      balance: 0,
      icon: 'wallet',
      color: '#1677FF',
      enabled: true,
      sortIndex: 1,
    },
    {
      id: 'acc_yeb',
      name: '余额宝',
      kind: 'asset',
      group: 'alipay',
      balance: 114.15,
      icon: 'wallet',
      color: '#FF6B35',
      enabled: true,
      sortIndex: 2,
    },
    {
      id: 'acc_wb',
      name: '微众银行',
      kind: 'asset',
      group: 'bank',
      balance: 26101.78,
      icon: 'bank',
      color: '#2B6CE6',
      enabled: true,
      sortIndex: 3,
    },
  ];
  const snap = {
    txns: [],
    categories: st.categories,
    accounts,
    rules: st.rules,
    parseRules: [],
    autoSweepRules: [],
    budgets: {},
    recurringBills: [],
    proposals: [],
  };

  // ① 用户截图原句 1：不得劫持成余额宝实时余额卡，必须识别为 支付宝余额 → 余额宝 联动互转动作卡
  const q1 = '我在支付宝开通了余额自动转入余额宝的功能，能不能之后的账单里看到放到余额的自动再互转到余额宝';
  const p1 = assistant.planAssistantTurn(q1, snap);
  assert.strictEqual(p1.intent, 'auto_sweep_action', `expected auto_sweep_action, got ${p1.intent}`);
  assert.strictEqual(p1.card?.kind, 'auto_sweep_action');
  assert.strictEqual(p1.card.fromAccountId, 'acc_alipay_bal');
  assert.strictEqual(p1.card.toAccountId, 'acc_yeb');
  assert.strictEqual(p1.card.fromAccountName, '支付宝余额');
  assert.strictEqual(p1.card.toAccountName, '余额宝');
  assert.strictEqual(p1.card.aliasPattern, '支付宝余额');

  // ② 用户截图原句 2（带「解析规则：」前缀与换行尾词）：同样精准命中联动互转动作卡
  const q2 = '解析规则：我在支付宝开通了余额自动转入余额宝的功能，能不能之后的账单里看到放到余额的自动再互转到余额宝\n余额宝';
  const p2 = assistant.planAssistantTurn(q2, snap);
  assert.strictEqual(p2.intent, 'auto_sweep_action', `expected auto_sweep_action, got ${p2.intent}`);
  assert.strictEqual(p2.card?.kind, 'auto_sweep_action');
  assert.strictEqual(p2.card.fromAccountId, 'acc_alipay_bal');
  assert.strictEqual(p2.card.toAccountId, 'acc_yeb');

  // ③ 自然语言建规则：分类规则 / 收支方向规则 / 商户名纠正 / 账户归属映射
  const pCat = assistant.planAssistantTurn('以后买瑞幸都归到咖啡', snap);
  assert.strictEqual(pCat.intent, 'rule_action', `expected rule_action for cat, got ${pCat.intent}`);
  assert.strictEqual(pCat.card?.ruleScope, 'category');
  assert.strictEqual(pCat.card?.keywordRule?.keyword, '瑞幸');
  assert.ok(pCat.card?.keywordRule?.targetName?.includes('咖啡'));

  const pDir = assistant.planAssistantTurn('解析规则：看到星光短剧识别为收入', snap);
  assert.strictEqual(pDir.intent, 'rule_action', `expected rule_action for dir, got ${pDir.intent}`);
  assert.strictEqual(pDir.card?.ruleScope, 'parse');
  assert.strictEqual(pDir.card?.parseRule?.kind, 'direction_hint');
  assert.strictEqual(pDir.card?.parseRule?.pattern, '星光短剧');
  assert.strictEqual(pDir.card?.parseRule?.replacement, 'income');

  const pNorm = assistant.planAssistantTurn('解析规则：把是糕拼多多改成拼多多', snap);
  assert.strictEqual(pNorm.intent, 'rule_action', `expected rule_action for norm, got ${pNorm.intent}`);
  assert.strictEqual(pNorm.card?.ruleScope, 'parse');
  assert.strictEqual(pNorm.card?.parseRule?.kind, 'merchant_normalize');
  assert.strictEqual(pNorm.card?.parseRule?.pattern, '是糕拼多多');
  assert.strictEqual(pNorm.card?.parseRule?.replacement, '拼多多');

  const pAcc = assistant.planAssistantTurn('解析规则：看到活期+归到微众银行', snap);
  assert.strictEqual(pAcc.intent, 'rule_action', `expected rule_action for acc, got ${pAcc.intent}`);
  assert.strictEqual(pAcc.card?.ruleScope, 'parse');
  assert.strictEqual(pAcc.card?.parseRule?.kind, 'account_alias');
  assert.strictEqual(pAcc.card?.parseRule?.pattern, '活期+');
  assert.strictEqual(pAcc.card?.parseRule?.replacement, '微众银行');

  // ④ 真正的查余额问题必须保留 net_worth 卡片，不得退化
  const pBal1 = assistant.planAssistantTurn('余额宝有多少钱', snap);
  assert.strictEqual(pBal1.intent, 'net_worth');
  assert.strictEqual(pBal1.card?.kind, 'stats');
  assert.strictEqual(pBal1.card?.periodLabel, '实时余额');

  const pBal2 = assistant.planAssistantTurn('查一下支付宝余额', snap);
  assert.strictEqual(pBal2.intent, 'net_worth');
  assert.strictEqual(pBal2.card?.kind, 'stats');
  assert.strictEqual(pBal2.card?.periodLabel, '实时余额');

  // ⑤ 询问功能/自动化但账户不存在时：必须放行到 general_chat + routerPrompt，不得劫持为查余额或统计
  const pMeta = assistant.planAssistantTurn('能不能开通自动互转功能，以后自动转入理财', snap);
  assert.strictEqual(pMeta.intent, 'general_chat', `meta question must reach general_chat, got ${pMeta.intent}`);
  assert.ok(Boolean(pMeta.routerPrompt && pMeta.routerPrompt.system.includes('auto_sweep')));

  // ⑥ Qwen3-4B 大脑路由 auto_sweep 工具执行验证
  const routedSweep = assistant.executeRoutedToolCall(
    { tool: 'auto_sweep', normalizedQuery: '以后入账到支付宝余额的自动互转到余额宝' },
    '自动转入',
    snap
  );
  assert.strictEqual(routedSweep?.intent, 'auto_sweep_action');
  assert.strictEqual(routedSweep?.card?.fromAccountId, 'acc_alipay_bal');
  assert.strictEqual(routedSweep?.card?.toAccountId, 'acc_yeb');

  // ⑦ 自检加固：同时存在「支付宝」与「支付宝余额」时优先选中「支付宝余额」；省略平台名「放到余额自动转入余额宝」也能推断
  const snapDual = {
    ...snap,
    accounts: [
      {
        id: 'acc_alipay_generic',
        name: '支付宝',
        kind: 'asset',
        group: 'alipay',
        balance: 50,
        icon: 'wallet',
        color: '#1677FF',
        enabled: true,
        sortIndex: 0,
      },
      ...accounts,
    ],
  };
  const pDual = assistant.planAssistantTurn(q1, snapDual);
  assert.strictEqual(pDual.intent, 'auto_sweep_action');
  assert.strictEqual(pDual.card?.fromAccountId, 'acc_alipay_bal');
  assert.strictEqual(pDual.card?.toAccountId, 'acc_yeb');

  const pShortSweep = assistant.planAssistantTurn('以后放到余额的自动再互转到余额宝', snap);
  assert.strictEqual(pShortSweep.intent, 'auto_sweep_action');
  assert.strictEqual(pShortSweep.card?.fromAccountId, 'acc_alipay_bal');
  assert.strictEqual(pShortSweep.card?.toAccountId, 'acc_yeb');

  // ⑧ 无动词句式「以后星巴克都归到咖啡」可建分类规则；危险泛用词「解析规则：看到支付识别为收入」被 isUnsafeParseRule 拦截
  const pNoVerb = assistant.planAssistantTurn('以后星巴克都归到咖啡', snap);
  assert.strictEqual(pNoVerb.intent, 'rule_action');
  assert.strictEqual(pNoVerb.card?.keywordRule?.keyword, '星巴克');

  const pUnsafe = assistant.planAssistantTurn('解析规则：看到支付识别为收入', snap);
  assert.notStrictEqual(pUnsafe.intent, 'rule_action', 'unsafe global word must not produce rule_action');
});

test('backup: 完整账本导出/恢复兼容新旧格式(bukajizhang/bukaijizhang)并保留联动互转规则', () => {
  const backup = loadTsModule('src/domain/backup.ts');
  const st = seedMod.buildSeedState();
  const sample = {
    ...st,
    accounts: [
      { id: 'acc_1', name: '支付宝余额', kind: 'asset', group: 'alipay', balance: 0, icon: 'wallet', color: '#1677FF', enabled: true, sortIndex: 1 },
      { id: 'acc_2', name: '余额宝', kind: 'asset', group: 'alipay', balance: 100, icon: 'wallet', color: '#FF6B35', enabled: true, sortIndex: 2 },
    ],
    autoSweepRules: [
      {
        id: 'sw_1',
        fromAccountId: 'acc_1',
        toAccountId: 'acc_2',
        triggerDirection: 'income',
        enabled: true,
        summary: '收入自动联动互转',
        hitCount: 3,
        createdAt: 1000,
      },
      {
        // 非法自环规则，恢复时应自动过滤
        id: 'sw_bad',
        fromAccountId: 'acc_1',
        toAccountId: 'acc_1',
        triggerDirection: 'income',
        enabled: true,
        summary: '非法自环',
        hitCount: 0,
        createdAt: 1000,
      },
      {
        // 指向不存在账户的孤儿规则，恢复时应自动过滤
        id: 'sw_orphan',
        fromAccountId: 'acc_1',
        toAccountId: 'acc_deleted',
        triggerDirection: 'income',
        enabled: true,
        summary: '孤儿规则',
        hitCount: 0,
        createdAt: 1000,
      },
    ],
  };

  const json = backup.exportFullBackupJson(sample, 1766500000000);
  assert.strictEqual(json.includes('\n'), false, 'full backup JSON should be compact without pretty-print bloat');
  // 验证带 UTF-8 BOM 的备份文件也能正常恢复
  const parsed = backup.parseFullBackupJson('\uFEFF' + json);
  assert.strictEqual(parsed.ok, true);
  assert.strictEqual(parsed.summary.autoSweepCount, 1);
  assert.strictEqual(parsed.state.autoSweepRules.length, 1);
  assert.strictEqual(parsed.state.autoSweepRules[0].id, 'sw_1');

  // 向后兼容旧版 bukaijizhang.full_backup.v1 导出文件
  const legacyJson = json.replace('bukajizhang.full_backup.v1', 'bukaijizhang.full_backup.v1');
  const parsedLegacy = backup.parseFullBackupJson(legacyJson);
  assert.strictEqual(parsedLegacy.ok, true, 'legacy bukaijizhang backup format must still import cleanly');
  assert.strictEqual(parsedLegacy.summary.categoryCount, st.categories.length);
});

test('AI 对话：闲聊/身份问答不误触发资产卡片，且路由器拒绝幻觉工具调用', () => {
  const assistant = loadTsModule('src/ai/ledgerAssistant.ts');
  const seedMod = loadTsModule('src/seed.ts');
  const st = seedMod.buildSeedState();
  const snap = {
    txns: [],
    categories: st.categories,
    accounts: [
      { id: 'acc_wb', name: '微众银行', kind: 'asset', group: 'bank', icon: 'card', balance: 12800, openingBalance: 12800, sortIndex: 0 },
    ],
    rules: st.rules,
    budgets: {},
    categoryBudgets: {},
    parseRules: [],
    autoSweepRules: [],
    recurringBills: [],
  };

  for (const q of ['你是谁', '你好', '你能做什么？', '谢谢']) {
    const plan = assistant.planAssistantTurn(q, snap, Date.now());
    assert.strictEqual(plan.intent, 'general_chat', `"${q}" should stay in general_chat`);
    assert.strictEqual(plan.card, undefined, `"${q}" should not attach asset/stats card`);
    assert.strictEqual(plan.routerPrompt, undefined, `"${q}" must skip LLM tool router`);
    assert.strictEqual(
      plan.llmUserPrompt.includes('12,800'),
      false,
      `"${q}" prompt should not inject user account balances`
    );
  }

  // 即使小模型路由强行幻觉出 net_worth，护栏也必须拦截
  const blocked = assistant.executeRoutedToolCall(
    { tool: 'net_worth', normalizedQuery: '看看我现在的净资产' },
    '你是谁',
    snap,
    Date.now()
  );
  assert.strictEqual(blocked, null, 'hallucinated net_worth on "你是谁" must be rejected');

  // 真正询问余额的口语请求仍应正常通过
  const allowed = assistant.executeRoutedToolCall(
    { tool: 'net_worth', normalizedQuery: '看看我现在还有多少余额' },
    '帮我瞄一眼卡里还剩多少余额',
    snap,
    Date.now()
  );
  assert.ok(allowed && allowed.intent === 'net_worth', 'genuine balance query should route to net_worth');
});

test('DeepSeek-R1 / Qwen3 思考链分离：绝不把未闭合或无开标签的思考独白泄露为正文', () => {
  const localLlm = loadTsModule('src/ai/localLlm.ts');

  // 1) DeepSeek-R1 模板自动带 <think>，尚未输出 </think> 前全部属于 thinking
  const r1 = localLlm.splitChatOutput('好，我现在需要帮用户点评他的资产情况...', true);
  assert.strictEqual(r1.content, '');
  assert.ok(r1.thinking.includes('好，我现在需要帮用户点评'));

  // 2) DeepSeek-R1 输出了 </think> 后，仅取 </think> 之后为正文
  const r2 = localLlm.splitChatOutput('用户问我是谁，我应该介绍自己是咘咔AI。\n</think>\n你好！我是咘咔 AI。', true);
  assert.strictEqual(r2.content, '你好！我是咘咔 AI。');
  assert.ok(r2.thinking.includes('用户问我是谁'));

  // 3) Qwen3 标准 <think>...</think> 分离
  const r3 = localLlm.splitChatOutput('<think>先确认本月总额</think>\n本月共支出 ¥120.00。', false);
  assert.strictEqual(r3.content, '本月共支出 ¥120.00。');
  assert.strictEqual(r3.thinking, '先确认本月总额');

  // 4) 普通非思考模型纯文本原样保留
  const r4 = localLlm.splitChatOutput('你好！我是咘咔 AI。', false);
  assert.strictEqual(r4.content, '你好！我是咘咔 AI。');
  assert.strictEqual(r4.thinking, '');
});

test('版本一致性：app.json / package.json / version.ts 严格同步', () => {
  const versionMod = loadTsModule('src/version.ts');
  const appJson = JSON.parse(fs.readFileSync(path.join(APP_ROOT, 'app.json'), 'utf8'));
  const pkgJson = JSON.parse(fs.readFileSync(path.join(APP_ROOT, 'package.json'), 'utf8'));
  assert.strictEqual(versionMod.APP_VERSION, appJson.expo.version);
  assert.strictEqual(versionMod.APP_VERSION, pkgJson.version);
  assert.strictEqual(versionMod.CURRENT_RELEASE_NOTES.version, versionMod.APP_VERSION);
  assert.ok(versionMod.CURRENT_RELEASE_NOTES.items.length >= 3);
});

// ---------- 汇总 ----------
(async () => {
  for (const item of asyncTests) {
    try {
      await item.fn();
      passed++;
    } catch (err) {
      failed++;
      console.error(`FAIL: ${item.name}`);
      console.error(err && err.stack ? err.stack : err);
    }
  }
  console.log(`test-core: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
})();
