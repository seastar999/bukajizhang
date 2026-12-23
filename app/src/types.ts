// 这四个类型对应设计文档里 §1「基础模型」。
// 注意 status 的三态：pending / auto / confirmed —— 这是学习闭环的地基，
// confirmed 才是"人确认过"的数据，回放验证只能用它。

export type Direction = 'expense' | 'income' | 'transfer';
export type TxnStatus = 'pending' | 'auto' | 'confirmed';
export type ReimburseStatus = 'pending' | 'done';
export type RecurringFrequency = 'daily' | 'weekly' | 'monthly' | 'yearly';
export type AccountKind = 'asset' | 'liability';
export type RuleKind = 'category' | 'account';
export type Provenance = 'seed' | 'user' | 'synthesized';
/** 分类属于支出还是收入 */
export type CategoryKind = 'expense' | 'income';

/** 账户归属的组：高频支付与银行在前，日常通用与资产负债在后 */
export type AccountGroup =
  | 'wechat'
  | 'alipay'
  | 'bank'
  | 'meituan'
  | 'jd'
  | 'douyin'
  | 'qq'
  | 'kuaishou'
  | 'cash'
  | 'prepaid'
  | 'invest'
  | 'loan'
  | 'other';

export interface Category {
  id: string;
  name: string;
  /** Ionicons 图标名 */
  icon: string;
  color: string;
  parentId?: string;
  /** 分类自带的识别关键词 —— 分类树本身就是词典 */
  keywords: string[];
  sortIndex: number;
  /** 停用后不出现在选择器里 */
  enabled: boolean;
  kind: CategoryKind;
}

export interface Account {
  id: string;
  name: string;
  icon: string;
  kind: AccountKind;
  /** 归属组，资产页按它分块展示 */
  group: AccountGroup;
  sortIndex: number;
  /** 当前余额。负债账户用正数表示"欠多少" */
  balance: number;
  /** 初始余额：清空账目时回到这里 */
  openingBalance?: number;
  /** 卡号后四位（银行卡用） */
  cardTail?: string;
  /** 银行卡类型：储蓄卡 / 信用卡 */
  cardType?: 'debit' | 'credit';
  /** 负债账户每月还款日（1～31，选填；不设则完全隐藏） */
  repaymentDay?: number;
  /** 备注（暂未使用） */
  note?: string;
  /** 用户手动新建的账户：图标完全以用户选的为准，不再被种子修正表覆盖 */
  custom?: boolean;
  /** 自定义图标（相册图片 URI），有则优先显示 */
  imageUri?: string;
  /** 银行 id（对应 assets/banks 里的 logo）*/
  bankId?: string;
  /** 平台 App 图标（微信/支付宝等，对应 assets/brands）*/
  brand?: string;
  /** 单独指定图标颜色（不填则用分组色）*/
  iconColor?: string;
  /** 银行缩写（自定义银行时兜底显示）*/
  bankShort?: string;
  /** 银行品牌色 */
  bankColor?: string;
}

export interface Rule {
  id: string;
  keyword: string;
  targetId?: string;
  /** 目标名称：账户规则用，账户还没建时也能记住目标 */
  targetName?: string;
  kind: RuleKind;
  priority: number;
  enabled: boolean;
  provenance: Provenance;
  /** 种子规则被用户改过（改关键词 / 换目标） */
  edited?: boolean;
  /** 种子规则被用户规则压制时，记录压制它的用户规则 id；删除用户规则时据此恢复 */
  suppressedBy?: string;
  createdAt: number;
}

export interface Txn {
  id: string;
  amount: number;
  merchant: string;
  note: string;
  date: number;
  categoryId?: string;
  accountId?: string;
  /** 转账的去向账户 */
  toAccountId?: string;
  direction: Direction;
  status: TxnStatus;
  matchedRuleId?: string;
  /** 自动识别时的原始文字（只留 30 天，用于学习上下文，不展示给用户） */
  rawText?: string;
  /** 是否由自动记账产生 */
  auto?: boolean;
  /** 实际入账时间戳（用于每日额度统计与短时去重，与账单发生时间 date 分离） */
  createdAt?: number;
  /** 不计入收支统计与预算（如垫付、退款对冲、代付） */
  excludeFromStats?: boolean;
  /** 报销标记：pending = 待报销，done = 已报销核销 */
  reimburseStatus?: ReimburseStatus;
  /** 由哪条周期账单自动生成 */
  recurringId?: string;
}

/** 周期/固定账单模板（房租、工资、会员订阅等自动入账） */
export interface RecurringBill {
  id: string;
  name: string;
  amount: number;
  direction: 'expense' | 'income';
  categoryId?: string;
  accountId?: string;
  note?: string;
  frequency: RecurringFrequency;
  /** 仅 daily 时生效：每隔 N 天，默认 1 */
  intervalDays?: number;
  /** 仅 monthly 时生效：每月几号（1~31），默认取起始日 */
  dayOfMonth?: number;
  /** 下一次触发时间戳（本地日期 09:00） */
  nextRunAt: number;
  enabled: boolean;
  /** 最近一次已执行的周期键（防重复生成） */
  lastRunKey?: string;
  createdAt: number;
}

/** 规则提案：系统只能提案，不能直接改规则库 */
export interface Proposal {
  id: string;
  op: 'new' | 'modify' | 'widen';
  kind: RuleKind;
  keyword: string;
  targetId: string;
  targetName: string;
  /** 如果这次是迁移/修改，要改哪一条已有规则 */
  ruleId?: string;
  /** 迁移旧规则时的原关键词/原目标名，供卡片直观对比 */
  fromKeyword?: string;
  fromTargetName?: string;
  affected: number;
  newlyCorrect: number;
  newlyWrong: number;
  evidenceTxnIds: string[];
  confidence: 'high' | 'medium' | 'low';
  reasonText: string;
  /** 判断依据（几行要点的形式） */
  thinking?: string[];
  /** 可选的切词方案：第一个是最佳，用户可以换一个启用 */
  options?: Array<{
    keyword: string;
    hits: number;
    affected: number;
    newlyCorrect: number;
    newlyWrong: number;
    source?: 'local' | 'ai';
    note?: string;
  }>;
  aiEnriched?: boolean;
  createdAt: number;
  status: 'pending' | 'accepted' | 'rejected';
}

export type ParseRuleKind =
  | 'noise_line'
  | 'merchant_extract'
  | 'merchant_normalize'
  | 'amount_extract'
  | 'account_alias'
  | 'direction_hint'
  | 'time_extract';

export type ParseRuleOrigin = 'ai_new' | 'ai_evolved';

/** 声明式解析规则：在文字解析前/后修正商户、金额、账户、方向与噪声行 */
export interface ParseRule {
  id: string;
  kind: ParseRuleKind;
  origin: ParseRuleOrigin;
  /** 原文需包含的触发词（多个用 | 分隔，留空表示全局匹配） */
  trigger?: string;
  /** 算子参数：取决于 kind */
  pattern: string;
  /** 目标替换值 / 归一化名 / 映射账户名 / 方向 ('expense' | 'income' | 'transfer') / 金额模式 ('prefer' | 'exclude') */
  replacement?: string;
  /** 人类可读的自然语言规则说明 */
  summary: string;
  /** AI 归纳理由 */
  reason?: string;
  /** 触发该次进化的样本对比 */
  beforeSample?: string;
  afterSample?: string;
  /** 若本次规则演化升级自旧规则，记录旧规则 id */
  replacesRuleId?: string;
  enabled: boolean;
  hitCount: number;
  createdAt: number;
  updatedAt: number;
}

/** 本地 AI 解析进化待审批提案 */
export interface ParseProposal {
  id: string;
  origin: ParseRuleOrigin;
  rule: Omit<ParseRule, 'id' | 'enabled' | 'hitCount' | 'createdAt' | 'updatedAt'>;
  extraRules?: Array<Omit<ParseRule, 'id' | 'enabled' | 'hitCount' | 'createdAt' | 'updatedAt'>>;
  thinkingText?: string;
  diagnosticTrace?: string[];
  historicalCheckedCount?: number;
  beforePreview: {
    merchant: string;
    amount?: number;
    direction?: Direction;
    accountName?: string;
    date?: number;
  };
  afterPreview: {
    merchant: string;
    amount?: number;
    direction?: Direction;
    accountName?: string;
    date?: number;
  };
  regressionChangedCount: number;
  bonusFixedCount?: number;
  status: 'pending' | 'accepted' | 'rejected';
  createdAt: number;
}

export interface ParseEvolutionJob {
  id: string;
  txnId: string;
  merchantLabel: string;
  status: 'running' | 'done' | 'failed' | 'cancelled';
  stage: string;
  round: number;
  maxRounds: number;
  diagnosticTrace: string[];
  consultedRulesCount: number;
  thinkingStream: string;
  attemptLogs: string[];
  error?: string;
  proposalId?: string;
  startedAt: number;
}

export type AutoNotifyStyle = 'island' | 'banner' | 'both' | 'silent';

export interface AutoNotifySettings {
  /** 快捷指令自动记账后的提醒样式：灵动岛 / 顶部横幅 / 灵动岛+横幅 / 静默 */
  style: AutoNotifyStyle;
  /** 顶部横幅是否播放轻提示音 */
  sound: boolean;
}

export type PrivacyLockTimeout = 0 | 60 | 300;

export interface PrivacyLockSettings {
  enabled: boolean;
  /** 切到后台超过多少秒后重新锁定：0=立即 / 60=1分钟 / 300=5分钟 */
  timeoutSec: PrivacyLockTimeout;
}

export interface AiSettings {
  autoEnrichKeywords: boolean;
  selectedModelId?: string;
  customModelFilename?: string;
  downloadRegion?: 'cn' | 'global';
}

/** 账户入账自动联动互转规则（例如：收入入账到「支付宝余额」后，自动互转同金额到「余额宝」） */
export interface AutoSweepRule {
  id: string;
  fromAccountId: string;
  toAccountId: string;
  triggerDirection: 'income';
  enabled: boolean;
  summary: string;
  hitCount?: number;
  createdAt: number;
}

/** 回收站里的一条：账目 + 删除时间（保留 7 天） */
export interface TrashItem {
  txn: Txn;
  deletedAt: number;
}

export interface AppState {
  categories: Category[];
  accounts: Account[];
  /** 资产页分组顺序（现金 / 微信 / 支付宝…） */
  accountGroupOrder?: AccountGroup[];
  rules: Rule[];
  txns: Txn[];
  /** 回收站：误删的账目先放这里，7 天后自动清掉 */
  trash: TrashItem[];
  /** 每月预算："2026-12" -> 5000 */
  budgets: Record<string, number>;
  /** 每月分大类预算："2026-12" -> { [rootCategoryId]: 1500 } */
  categoryBudgets?: Record<string, Record<string, number>>;
  /** 周期/固定账单模板 */
  recurringBills?: RecurringBill[];
  /** 首页与资产金额隐私打码（****） */
  privacyHideAmounts?: boolean;
  /** Face ID / 触控 ID 隐私锁配置 */
  privacyLock?: PrivacyLockSettings;
  /** 自动记账提醒样式（灵动岛 / 顶部横幅 / 同时 / 静默） */
  autoNotify?: AutoNotifySettings;
  /** 待审批的规则提案 */
  proposals: Proposal[];
  /** AI 自主进化产出的解析规则与待审解析提案 */
  parseRules?: ParseRule[];
  parseProposals?: ParseProposal[];
  /** 账户入账自动联动互转规则（如：支付宝余额入账后自动互转到余额宝） */
  autoSweepRules?: AutoSweepRule[];
  aiSettings?: AiSettings;
  /** 个人资料 */
  profile: {
    name: string;
    avatarUri?: string;
    /** 是否已购买 VIP（永久） */
    vip?: boolean;
    vipSince?: number;
    /** 是否用了首购优惠价 */
    vipPromo?: boolean;
    /** 首次打开 App 的时间：优惠倒计时从这里算 */
    firstOpenAt?: number;
  };
  /** 外观设置 */
  theme: ThemeSettings;
  /** 种子数据版本：和代码里的 SEED_VERSION 对不上就重新播种 */
  seedVersion: number;
  /** 已经按预算走完的月份标记（预留） */
  version: number;
}

export type ThemeMode = 'system' | 'light' | 'dark';

export interface ThemeSettings {
  /** 主题色：加号、主按钮、选中态 */
  accent: string;
  /** 浅色模式下的页面背景 */
  background: string;
  /** 显示模式：跟随系统 / 浅色 / 深色（默认跟随系统） */
  mode?: ThemeMode;
}

let seq = 0;
export function uid(): string {
  seq += 1;
  return `${Date.now().toString(36)}-${seq.toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}
