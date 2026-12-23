import type { AppState, Category } from '../types';
import { isTxnCountedInStats } from './ledger';
import { getUpcomingLiabilityReminders } from './repayment';

export interface WidgetRecentTxn {
  id: string;
  merchant: string;
  amount: number;
  direction: 'expense' | 'income' | 'transfer';
  categoryName: string;
  colorHex: string;
  timeLabel: string;
}

export interface WidgetTopCategory {
  name: string;
  amount: number;
  ratio: number;
  colorHex: string;
}

export interface WidgetAccountItem {
  name: string;
  balance: number;
  kind: 'asset' | 'liability';
  repayLabel?: string;
}

export interface WidgetRepayItem {
  name: string;
  amount: number;
  daysLeft: number;
  label: string;
  urgent: boolean;
}

export interface WidgetSummarySnapshot {
  version: 1;
  monthKey: string;
  monthLabel: string;
  monthExpense: number;
  monthIncome: number;
  monthBalance: number;
  todayExpense: number;
  todayIncome: number;
  todayCount: number;
  monthlyBudget: number;
  budgetRemaining: number;
  budgetRatio: number;
  netWorth: number;
  totalAssets: number;
  totalLiabilities: number;
  accentHex: string;
  privacyHidden: boolean;
  topCategories: WidgetTopCategory[];
  recentTxns: WidgetRecentTxn[];
  topAccounts: WidgetAccountItem[];
  upcomingRepays: WidgetRepayItem[];
  updatedAt: number;
}

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

function formatShortTime(ts: number, todayStart: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (ts >= todayStart) return `${hh}:${mm}`;
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export function buildWidgetSummarySnapshot(
  state: AppState,
  now = Date.now()
): WidgetSummarySnapshot {
  const cur = new Date(now);
  const y = cur.getFullYear();
  const m = cur.getMonth();
  const mKey = `${y}-${String(m + 1).padStart(2, '0')}`;
  const monthStart = new Date(y, m, 1).getTime();
  const nextMonthStart = new Date(y, m + 1, 1).getTime();
  const todayStart = new Date(y, m, cur.getDate()).getTime();
  const tomorrowStart = new Date(y, m, cur.getDate() + 1).getTime();

  const catMap = new Map<string, Category>(state.categories.map((c) => [c.id, c]));
  const rootCatOf = (catId?: string): Category | undefined => {
    if (!catId) return undefined;
    let c = catMap.get(catId);
    let guard = 0;
    while (c?.parentId && guard < 8) {
      const parent = catMap.get(c.parentId);
      if (!parent) break;
      c = parent;
      guard += 1;
    }
    return c;
  };

  let monthExpense = 0;
  let monthIncome = 0;
  let todayExpense = 0;
  let todayIncome = 0;
  let todayCount = 0;
  const catTotals = new Map<string, { name: string; amount: number; colorHex: string }>();

  for (const t of state.txns) {
    if (!isTxnCountedInStats(t)) continue;
    if (t.date >= monthStart && t.date < nextMonthStart) {
      if (t.direction === 'expense') {
        monthExpense += t.amount;
        const root = rootCatOf(t.categoryId);
        const key = root?.id ?? '__uncat__';
        const prev = catTotals.get(key) ?? {
          name: root?.name ?? '待分类',
          amount: 0,
          colorHex: root?.color ?? '#8E8E93',
        };
        prev.amount += t.amount;
        catTotals.set(key, prev);
      } else if (t.direction === 'income') {
        monthIncome += t.amount;
      }
    }
    if (t.date >= todayStart && t.date < tomorrowStart) {
      todayCount += 1;
      if (t.direction === 'expense') todayExpense += t.amount;
      else if (t.direction === 'income') todayIncome += t.amount;
    }
  }

  monthExpense = round2(monthExpense);
  monthIncome = round2(monthIncome);
  todayExpense = round2(todayExpense);
  todayIncome = round2(todayIncome);

  const monthlyBudget = round2(state.budgets?.[mKey] ?? 0);
  const budgetRemaining = monthlyBudget > 0 ? round2(monthlyBudget - monthExpense) : 0;
  const budgetRatio =
    monthlyBudget > 0 ? Math.max(0, Math.round((monthExpense / monthlyBudget) * 1000) / 1000) : 0;

  let totalAssets = 0;
  let totalLiabilities = 0;
  for (const a of state.accounts) {
    if (a.kind === 'liability') totalLiabilities += Math.max(0, a.balance);
    else totalAssets += a.balance;
  }
  totalAssets = round2(totalAssets);
  totalLiabilities = round2(totalLiabilities);
  const netWorth = round2(totalAssets - totalLiabilities);

  const topCategories: WidgetTopCategory[] = [...catTotals.values()]
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 3)
    .map((c) => ({
      name: c.name,
      amount: round2(c.amount),
      ratio: monthExpense > 0 ? Math.round((c.amount / monthExpense) * 100) / 100 : 0,
      colorHex: c.colorHex,
    }));

  const recentTxns: WidgetRecentTxn[] = [...state.txns]
    .sort((a, b) => b.date - a.date)
    .slice(0, 4)
    .map((t) => {
      const leaf = t.categoryId ? catMap.get(t.categoryId) : undefined;
      const root = rootCatOf(t.categoryId);
      const colorHex =
        t.direction === 'transfer'
          ? '#4D96FF'
          : (leaf?.color ?? root?.color ?? '#8E8E93');
      const categoryName =
        t.direction === 'transfer'
          ? '互转'
          : (leaf?.name ?? root?.name ?? '待分类');
      return {
        id: t.id,
        merchant: (t.merchant || categoryName).slice(0, 18),
        amount: round2(t.amount),
        direction: t.direction,
        categoryName,
        colorHex,
        timeLabel: formatShortTime(t.date, todayStart),
      };
    });

  const upcomingList = getUpcomingLiabilityReminders(state.accounts, now, 5);
  const repayMap = new Map(upcomingList.map((r) => [r.accountId, r.label]));

  const topAccounts: WidgetAccountItem[] = [...state.accounts]
    .filter((a) => Math.abs(a.balance) >= 0.01 || repayMap.has(a.id))
    .sort((a, b) => {
      const aRep = repayMap.has(a.id) ? 1 : 0;
      const bRep = repayMap.has(b.id) ? 1 : 0;
      if (aRep !== bRep) return bRep - aRep;
      return Math.abs(b.balance) - Math.abs(a.balance);
    })
    .slice(0, 3)
    .map((a) => ({
      name: a.name.slice(0, 12),
      balance: round2(a.balance),
      kind: a.kind,
      repayLabel: repayMap.get(a.id),
    }));

  const upcomingRepays: WidgetRepayItem[] = upcomingList.slice(0, 3).map((r) => ({
    name: r.accountName.slice(0, 12),
    amount: r.balance,
    daysLeft: r.daysLeft,
    label: r.label,
    urgent: r.urgent,
  }));

  return {
    version: 1,
    monthKey: mKey,
    monthLabel: `${m + 1}月`,
    monthExpense,
    monthIncome,
    monthBalance: round2(monthIncome - monthExpense),
    todayExpense,
    todayIncome,
    todayCount,
    monthlyBudget,
    budgetRemaining,
    budgetRatio,
    netWorth,
    totalAssets,
    totalLiabilities,
    accentHex: state.theme?.accent || '#3B82F6',
    privacyHidden: Boolean(state.privacyHideAmounts),
    topCategories,
    recentTxns,
    topAccounts,
    upcomingRepays,
    updatedAt: now,
  };
}
