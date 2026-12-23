import { Txn } from './types';

const catUsageCache = new WeakMap<Txn[], Map<string, number>>();
const accUsageCache = new WeakMap<Txn[], Map<string, number>>();

/** 每个分类被用过多少次（按 txns 数组引用 WeakMap 缓存，重复打开记一笔/编辑 O(1) 命中） */
export function categoryUsage(txns: Txn[]): Map<string, number> {
  const cached = catUsageCache.get(txns);
  if (cached) return cached;
  const map = new Map<string, number>();
  for (const t of txns) {
    if (!t.categoryId) continue;
    map.set(t.categoryId, (map.get(t.categoryId) ?? 0) + 1);
  }
  catUsageCache.set(txns, map);
  return map;
}

/** 每个账户被用过多少次（转账两边都算；按 txns 数组引用 WeakMap 缓存） */
export function accountUsage(txns: Txn[]): Map<string, number> {
  const cached = accUsageCache.get(txns);
  if (cached) return cached;
  const map = new Map<string, number>();
  for (const t of txns) {
    if (t.accountId) map.set(t.accountId, (map.get(t.accountId) ?? 0) + 1);
    if (t.toAccountId) map.set(t.toAccountId, (map.get(t.toAccountId) ?? 0) + 1);
  }
  accUsageCache.set(txns, map);
  return map;
}
