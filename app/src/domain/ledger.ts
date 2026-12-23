import { Account, AccountKind, Txn } from '../types';

/**
 * 统一金钱舍入：按“分”做整数舍入，避免 IEEE-754 浮点误差（以及 -0）。
 */
export function roundMoney(v: number): number {
  if (!Number.isFinite(v)) return 0;
  const rounded = Math.sign(v) * Math.round(Math.abs(v) * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

/**
 * 校验并规范化正数金额。非法、NaN、Infinity 或 <= 0 返回 null。
 */
export function sanitizePositiveAmount(v: number): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return null;
  const rounded = roundMoney(v);
  return rounded > 0 ? rounded : null;
}

/**
 * 普通收支对单个账户余额的净影响：
 * - 资产账户：收入增加余额（+amount），支出减少余额（-amount）
 * - 负债账户（正数表示欠款）：收入/还款减少欠款（-amount），支出增加欠款（+amount）
 */
export function txnAccountDelta(
  kind: AccountKind,
  direction: 'expense' | 'income',
  amount: number
): number {
  if (direction === 'income') {
    return kind === 'liability' ? -amount : amount;
  }
  return kind === 'liability' ? amount : -amount;
}

/**
 * 互转/还款对账户余额的净影响：
 * - from（资金流出方）：资产账户减少（-amount）；负债账户借出/透支使欠款增加（+amount）
 * - to（资金流入方）：资产账户增加（+amount）；负债账户还款使欠款减少（-amount）
 */
export function transferAccountDelta(
  kind: AccountKind,
  role: 'from' | 'to',
  amount: number
): number {
  if (role === 'from') {
    return kind === 'liability' ? amount : -amount;
  }
  return kind === 'liability' ? -amount : amount;
}

/**
 * 将一笔账目的余额影响统一应用到账户列表。
 * multiplier = 1 表示记账/恢复；multiplier = -1 表示撤回/删除。
 */
export function applyTxnDelta(
  accounts: Account[],
  txn: Pick<Txn, 'direction' | 'amount' | 'accountId' | 'toAccountId'>,
  multiplier: 1 | -1 = 1
): Account[] {
  const amt = sanitizePositiveAmount(txn.amount);
  if (!amt) return accounts;

  if (txn.direction === 'transfer') {
    if (!txn.accountId && !txn.toAccountId) return accounts;
    let changed = false;
    const next = accounts.map((a) => {
      let delta = 0;
      if (txn.accountId && a.id === txn.accountId) {
        delta += transferAccountDelta(a.kind, 'from', amt);
      }
      if (txn.toAccountId && a.id === txn.toAccountId) {
        delta += transferAccountDelta(a.kind, 'to', amt);
      }
      if (delta === 0) return a;
      changed = true;
      return { ...a, balance: roundMoney(a.balance + delta * multiplier) };
    });
    return changed ? next : accounts;
  }

  if (!txn.accountId) return accounts;
  const dir: 'expense' | 'income' = txn.direction === 'income' ? 'income' : 'expense';
  let changed = false;
  const next = accounts.map((a) => {
    if (a.id !== txn.accountId) return a;
    const delta = txnAccountDelta(a.kind, dir, amt) * multiplier;
    if (delta === 0) return a;
    changed = true;
    return { ...a, balance: roundMoney(a.balance + delta) };
  });
  return changed ? next : accounts;
}

/**
 * 批量对多笔非互转/互转账目累加余额变动（O(T + A)）。
 */
export function applyTxnsDeltaBatch(
  accounts: Account[],
  txns: ReadonlyArray<Pick<Txn, 'direction' | 'amount' | 'accountId' | 'toAccountId'>>,
  multiplier: 1 | -1 = 1
): Account[] {
  if (txns.length === 0) return accounts;
  const accById = new Map(accounts.map((a) => [a.id, a]));
  const deltaById = new Map<string, number>();

  const addDelta = (id: string | undefined, d: number) => {
    if (!id || d === 0) return;
    deltaById.set(id, (deltaById.get(id) ?? 0) + d * multiplier);
  };

  for (const t of txns) {
    const amt = sanitizePositiveAmount(t.amount);
    if (!amt) continue;
    if (t.direction === 'transfer') {
      const fromAcc = t.accountId ? accById.get(t.accountId) : undefined;
      const toAcc = t.toAccountId ? accById.get(t.toAccountId) : undefined;
      if (fromAcc) addDelta(fromAcc.id, transferAccountDelta(fromAcc.kind, 'from', amt));
      if (toAcc) addDelta(toAcc.id, transferAccountDelta(toAcc.kind, 'to', amt));
    } else if (t.accountId) {
      const acc = accById.get(t.accountId);
      if (acc) {
        const dir: 'expense' | 'income' = t.direction === 'income' ? 'income' : 'expense';
        addDelta(acc.id, txnAccountDelta(acc.kind, dir, amt));
      }
    }
  }

  if (deltaById.size === 0) return accounts;
  return accounts.map((a) => {
    const d = deltaById.get(a.id);
    return d ? { ...a, balance: roundMoney(a.balance + d) } : a;
  });
}

/**
 * 该笔账单是否计入收支统计与预算（排除标记为「不计入收支」的垫付/对冲流水）。
 */
export function isTxnCountedInStats(t: Pick<Txn, 'excludeFromStats'>): boolean {
  return !t.excludeFromStats;
}
