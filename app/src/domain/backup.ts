import { AppState } from '../types';

export const FULL_BACKUP_FORMAT = 'bukajizhang.full_backup.v1';
const ACCEPTED_BACKUP_FORMATS = new Set([
  FULL_BACKUP_FORMAT,
  'bukaijizhang.full_backup.v1',
]);

export type FullBackupPayload = {
  format: typeof FULL_BACKUP_FORMAT;
  exportedAt: number;
  summary: {
    txnCount: number;
    accountCount: number;
    categoryCount: number;
    ruleCount: number;
    parseRuleCount: number;
    autoSweepCount: number;
    recurringCount: number;
  };
  state: AppState;
};

export type ParsedFullBackup =
  | {
      ok: true;
      exportedAt: number;
      summary: FullBackupPayload['summary'];
      state: AppState;
    }
  | {
      ok: false;
      error: string;
    };

export function exportFullBackupJson(state: AppState, now = Date.now()): string {
  const payload: FullBackupPayload = {
    format: FULL_BACKUP_FORMAT,
    exportedAt: now,
    summary: {
      txnCount: state.txns.length,
      accountCount: state.accounts.length,
      categoryCount: state.categories.length,
      ruleCount: state.rules.length,
      parseRuleCount: state.parseRules?.length ?? 0,
      autoSweepCount: state.autoSweepRules?.length ?? 0,
      recurringCount: state.recurringBills?.length ?? 0,
    },
    state: {
      ...state,
      // 提案是临时交互队列，备份保留规则/流水/账户/预算/周期账单/联动互转与外观设置
      proposals: state.proposals ?? [],
      parseProposals: state.parseProposals ?? [],
      parseRules: state.parseRules ?? [],
      autoSweepRules: state.autoSweepRules ?? [],
      recurringBills: state.recurringBills ?? [],
      categoryBudgets: state.categoryBudgets ?? {},
    },
  };
  // 使用紧凑 JSON 导出，4000+ 条规则时体积缩减一半以上且 iOS 分享/读写更快
  return JSON.stringify(payload);
}

/**
 * 解析并严格校验完整账本快照 JSON。
 * 同时兼容未来版本或直接粘贴的 AppState 根对象（只要包含合法 categories/accounts/txns）。
 */
export function parseFullBackupJson(rawText: string): ParsedFullBackup {
  // 去掉部分编辑器保存 JSON 时附带的 UTF-8 BOM
  const trimmed = (rawText || '').replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    return { ok: false, error: '备份内容为空' };
  }
  let parsed: any;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: '文件不是有效的 JSON 格式，请确认选择的是「完整账本备份」文件' };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: '备份数据结构无效' };
  }

  let candidate: any = null;
  let exportedAt = Date.now();

  if (ACCEPTED_BACKUP_FORMATS.has(parsed.format) && parsed.state && typeof parsed.state === 'object') {
    candidate = parsed.state;
    if (typeof parsed.exportedAt === 'number' && Number.isFinite(parsed.exportedAt)) {
      exportedAt = parsed.exportedAt;
    }
  } else if (
    Array.isArray(parsed.categories) &&
    Array.isArray(parsed.accounts) &&
    Array.isArray(parsed.txns)
  ) {
    candidate = parsed;
  } else {
    return {
      ok: false,
      error: '未识别到完整的账本快照结构（如果你要导入规则库，请使用「规则库导入」）',
    };
  }

  if (!Array.isArray(candidate.categories) || candidate.categories.length === 0) {
    return { ok: false, error: '备份中缺少有效的分类数据，已阻止恢复以保护现有账本' };
  }
  if (!Array.isArray(candidate.accounts) || !Array.isArray(candidate.txns)) {
    return { ok: false, error: '备份中的账户或流水数组损坏' };
  }

  const cleanAccounts = candidate.accounts.filter(
    (a: any) => a && typeof a.id === 'string' && typeof a.name === 'string'
  );
  const accIdSet = new Set(cleanAccounts.map((a: any) => a.id));

  const sanitized: AppState = {
    ...candidate,
    categories: candidate.categories.filter(
      (c: any) => c && typeof c.id === 'string' && typeof c.name === 'string'
    ),
    accounts: cleanAccounts,
    rules: Array.isArray(candidate.rules)
      ? candidate.rules.filter((r: any) => r && typeof r.id === 'string' && typeof r.keyword === 'string')
      : [],
    txns: candidate.txns.filter(
      (t: any) =>
        t &&
        typeof t.id === 'string' &&
        typeof t.amount === 'number' &&
        Number.isFinite(t.amount) &&
        t.amount > 0 &&
        typeof t.date === 'number' &&
        (t.direction === 'expense' || t.direction === 'income' || t.direction === 'transfer')
    ),
    trash: Array.isArray(candidate.trash) ? candidate.trash : [],
    budgets:
      candidate.budgets && typeof candidate.budgets === 'object' ? candidate.budgets : {},
    categoryBudgets:
      candidate.categoryBudgets && typeof candidate.categoryBudgets === 'object'
        ? candidate.categoryBudgets
        : {},
    recurringBills: Array.isArray(candidate.recurringBills)
      ? candidate.recurringBills.filter(
          (b: any) =>
            b &&
            typeof b.id === 'string' &&
            typeof b.name === 'string' &&
            typeof b.amount === 'number' &&
            b.amount > 0
        )
      : [],
    proposals: Array.isArray(candidate.proposals) ? candidate.proposals : [],
    parseRules: Array.isArray(candidate.parseRules)
      ? candidate.parseRules.filter(
          (pr: any) =>
            pr &&
            typeof pr.id === 'string' &&
            typeof pr.kind === 'string' &&
            typeof pr.pattern === 'string'
        )
      : [],
    parseProposals: Array.isArray(candidate.parseProposals) ? candidate.parseProposals : [],
    autoSweepRules: Array.isArray(candidate.autoSweepRules)
      ? candidate.autoSweepRules.filter(
          (sr: any) =>
            sr &&
            typeof sr.id === 'string' &&
            typeof sr.fromAccountId === 'string' &&
            typeof sr.toAccountId === 'string' &&
            sr.fromAccountId !== sr.toAccountId &&
            accIdSet.has(sr.fromAccountId) &&
            accIdSet.has(sr.toAccountId)
        )
      : [],
    privacyHideAmounts: Boolean(candidate.privacyHideAmounts),
    privacyLock:
      candidate.privacyLock && typeof candidate.privacyLock === 'object'
        ? {
            enabled: Boolean(candidate.privacyLock.enabled),
            timeoutSec:
              candidate.privacyLock.timeoutSec === 0 ||
              candidate.privacyLock.timeoutSec === 60 ||
              candidate.privacyLock.timeoutSec === 300
                ? candidate.privacyLock.timeoutSec
                : 60,
          }
        : undefined,
    autoNotify:
      candidate.autoNotify && typeof candidate.autoNotify === 'object'
        ? {
            style:
              candidate.autoNotify.style === 'island' ||
              candidate.autoNotify.style === 'banner' ||
              candidate.autoNotify.style === 'both' ||
              candidate.autoNotify.style === 'silent'
                ? candidate.autoNotify.style
                : 'island',
            sound: candidate.autoNotify.sound !== false,
          }
        : undefined,
  };

  if (sanitized.categories.length === 0) {
    return { ok: false, error: '备份中没有可恢复的分类记录' };
  }

  return {
    ok: true,
    exportedAt,
    summary: {
      txnCount: sanitized.txns.length,
      accountCount: sanitized.accounts.length,
      categoryCount: sanitized.categories.length,
      ruleCount: sanitized.rules.length,
      parseRuleCount: sanitized.parseRules?.length ?? 0,
      autoSweepCount: sanitized.autoSweepRules?.length ?? 0,
      recurringCount: sanitized.recurringBills?.length ?? 0,
    },
    state: sanitized,
  };
}
