import type { Account } from '../types';

export interface RepaymentReminder {
  accountId: string;
  accountName: string;
  cardTail?: string;
  balance: number;
  repaymentDay: number;
  daysLeft: number;
  /** 今天 / 明天 / N天后还款 */
  label: string;
  /** 如「12月20日」 */
  dueDateLabel: string;
  /** 0~1 天标记为紧迫（柔和红），2~5 天为温和提醒（柔和琥珀） */
  urgent: boolean;
}

/** 校验并规范化每月还款日（仅允许 1~31 整数，其余返回 undefined） */
export function normalizeRepaymentDay(raw?: number | string | null): number | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const n = typeof raw === 'number' ? raw : Number(String(raw).replace(/[^\d]/g, ''));
  if (!Number.isInteger(n) || n < 1 || n > 31) return undefined;
  return n;
}

function daysInMonth(year: number, monthIndex0: number): number {
  return new Date(year, monthIndex0 + 1, 0).getDate();
}

/**
 * 计算距离下一个每月还款日的天数（0 = 今天，1 = 明天…）。
 * 自动贴合小月（如设为 31 日，2 月按 28/29 日，4 月按 30 日计算）。
 */
export function computeNextRepaymentDue(
  repaymentDay: number,
  now = Date.now()
): { daysLeft: number; dueYear: number; dueMonth: number; dueDay: number } {
  const cur = new Date(now);
  const y = cur.getFullYear();
  const m = cur.getMonth();
  const todayStart = new Date(y, m, cur.getDate()).getTime();

  const thisMonthDay = Math.min(repaymentDay, daysInMonth(y, m));
  const thisMonthDue = new Date(y, m, thisMonthDay).getTime();

  if (thisMonthDue >= todayStart) {
    const daysLeft = Math.round((thisMonthDue - todayStart) / 86_400_000);
    return { daysLeft, dueYear: y, dueMonth: m + 1, dueDay: thisMonthDay };
  }

  const nextY = m === 11 ? y + 1 : y;
  const nextM = (m + 1) % 12;
  const nextMonthDay = Math.min(repaymentDay, daysInMonth(nextY, nextM));
  const nextMonthDue = new Date(nextY, nextM, nextMonthDay).getTime();
  const daysLeft = Math.round((nextMonthDue - todayStart) / 86_400_000);
  return { daysLeft, dueYear: nextY, dueMonth: nextM + 1, dueDay: nextMonthDay };
}

/**
 * 获取单个负债账户的还款日轻提醒。
 * 严格克制：仅当「负债账户 + 待还 > 0 + 已设还款日 + 距还款日 ≤ maxWindowDays（默认 5 天）」时才返回。
 */
export function getLiabilityRepaymentReminder(
  account: Account,
  now = Date.now(),
  maxWindowDays = 5
): RepaymentReminder | undefined {
  if (account.kind !== 'liability') return undefined;
  if (!(account.balance > 0.004)) return undefined;
  const day = normalizeRepaymentDay(account.repaymentDay);
  if (!day) return undefined;

  const { daysLeft, dueMonth, dueDay } = computeNextRepaymentDue(day, now);
  if (daysLeft < 0 || daysLeft > maxWindowDays) return undefined;

  const label =
    daysLeft === 0
      ? '今天还款'
      : daysLeft === 1
        ? '明天还款'
        : `${daysLeft}天后还款`;

  return {
    accountId: account.id,
    accountName: account.name,
    cardTail: account.cardTail,
    balance: Math.round(account.balance * 100) / 100,
    repaymentDay: day,
    daysLeft,
    label,
    dueDateLabel: `${dueMonth}月${dueDay}日`,
    urgent: daysLeft <= 1,
  };
}

/** 返回全部临近还款的负债账户（按紧迫度升序、待还金额降序） */
export function getUpcomingLiabilityReminders(
  accounts: Account[],
  now = Date.now(),
  maxWindowDays = 5
): RepaymentReminder[] {
  const out: RepaymentReminder[] = [];
  for (const acc of accounts) {
    const rem = getLiabilityRepaymentReminder(acc, now, maxWindowDays);
    if (rem) out.push(rem);
  }
  return out.sort((a, b) => a.daysLeft - b.daysLeft || b.balance - a.balance);
}
