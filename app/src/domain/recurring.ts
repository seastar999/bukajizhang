import { RecurringBill, Txn, uid } from '../types';

const DAY_MS = 86_400_000;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function recurringRunKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** 将任意时间戳归一到本地当天的 09:00，保证周期账单时间整齐且不因夏令时/午夜漂移 */
export function normalizeRecurringTime(ts: number): number {
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 9, 0, 0, 0).getTime();
}

/**
 * 计算下一次周期触发时间：
 * - daily: +intervalDays（默认 1 天）
 * - weekly: +7 天
 * - monthly: 下个月的 dayOfMonth（自动夹紧到该月最后一天，如 1月31日 → 2月28/29日）
 * - yearly: 下一年同月同日（闰年 2月29日 自动夹紧到 2月28日）
 */
export function computeNextRunAt(
  bill: Pick<RecurringBill, 'frequency' | 'intervalDays' | 'dayOfMonth'>,
  fromTs: number
): number {
  const d = new Date(fromTs);
  if (bill.frequency === 'daily') {
    const step = Math.max(1, Math.min(365, Math.round(bill.intervalDays ?? 1)));
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + step, 9, 0, 0, 0).getTime();
  }
  if (bill.frequency === 'weekly') {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7, 9, 0, 0, 0).getTime();
  }
  if (bill.frequency === 'monthly') {
    const desiredDay = Math.max(1, Math.min(31, Math.round(bill.dayOfMonth ?? d.getDate())));
    const targetYear = d.getFullYear();
    const targetMonth = d.getMonth() + 1; // JS Date 自动进位跨年
    const lastDayOfTargetMonth = new Date(targetYear, targetMonth + 1, 0).getDate();
    const clampedDay = Math.min(desiredDay, lastDayOfTargetMonth);
    return new Date(targetYear, targetMonth, clampedDay, 9, 0, 0, 0).getTime();
  }
  // yearly
  const nextYear = d.getFullYear() + 1;
  const month = d.getMonth();
  const desiredDay = d.getDate();
  const lastDay = new Date(nextYear, month + 1, 0).getDate();
  return new Date(nextYear, month, Math.min(desiredDay, lastDay), 9, 0, 0, 0).getTime();
}

/**
 * 扫描全部已启用的周期账单，生成截止到 `now` 已经到期的流水（含单次补录上限防死循环，且按 runKey 幂等防重复）。
 */
export function collectDueRecurringTxns(
  bills: RecurringBill[],
  now = Date.now(),
  maxCatchUpPerBill = 12
): {
  updatedBills: RecurringBill[];
  generatedTxns: Txn[];
  changed: boolean;
} {
  if (!bills || bills.length === 0) {
    return { updatedBills: bills ?? [], generatedTxns: [], changed: false };
  }

  const generatedTxns: Txn[] = [];
  let changed = false;

  const updatedBills = bills.map((bill) => {
    if (!bill.enabled || !Number.isFinite(bill.amount) || bill.amount <= 0) {
      return bill;
    }
    if (!Number.isFinite(bill.nextRunAt) || bill.nextRunAt > now) {
      return bill;
    }

    let cursor = bill.nextRunAt;
    let lastKey = bill.lastRunKey;
    let guard = 0;

    while (cursor <= now && guard < maxCatchUpPerBill) {
      guard += 1;
      const key = recurringRunKey(cursor);
      if (key !== lastKey) {
        generatedTxns.push({
          id: uid(),
          amount: Math.round(bill.amount * 100) / 100,
          merchant: bill.name.trim() || '周期账单',
          note: bill.note?.trim() || '周期账单自动入账',
          date: cursor,
          categoryId: bill.categoryId,
          accountId: bill.accountId,
          direction: bill.direction,
          status: 'confirmed',
          auto: true,
          createdAt: now,
          recurringId: bill.id,
        });
        lastKey = key;
      }
      const next = computeNextRunAt(bill, cursor);
      if (next <= cursor) {
        cursor = cursor + DAY_MS;
      } else {
        cursor = next;
      }
    }

    // 若设备时间曾跳跃太久超出上限，直接快进到未来最近一次，避免每次启动反复补录
    while (cursor <= now) {
      const next = computeNextRunAt(bill, cursor);
      cursor = next > cursor ? next : cursor + DAY_MS;
    }

    changed = true;
    return {
      ...bill,
      nextRunAt: cursor,
      lastRunKey: lastKey,
    };
  });

  return { updatedBills, generatedTxns, changed };
}

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export function describeRecurringSchedule(bill: RecurringBill): string {
  const d = new Date(bill.nextRunAt);
  if (bill.frequency === 'daily') {
    const step = Math.max(1, Math.round(bill.intervalDays ?? 1));
    return step === 1 ? '每天' : `每 ${step} 天`;
  }
  if (bill.frequency === 'weekly') {
    return `每${WEEKDAYS[d.getDay()] ?? '周'}`;
  }
  if (bill.frequency === 'monthly') {
    const day = bill.dayOfMonth ?? d.getDate();
    return `每月 ${day} 日`;
  }
  return `每年 ${d.getMonth() + 1} 月 ${d.getDate()} 日`;
}

export function formatRecurringNextDate(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
