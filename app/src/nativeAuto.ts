import { useEffect, useMemo, useRef } from 'react';
import { AppState as RNAppState, Platform } from 'react-native';
import { useStore } from './store';
import type { AppState } from './types';
import { buildWidgetSummarySnapshot } from './domain/widgetSnapshot';
import { syncWidgetSnapshotNative } from './nativeSystem';

/**
 * iOS 原生自动记账桥接。
 *
 * 流程：
 * 1. App 就绪后及规则/分类/账户结构变化时，串行原子写入 JSON 到 Documents/native/
 * 2. 快捷指令的 LiveActivityIntent 读取这些 JSON，解析一句话
 * 3. Intent 把结果写到 Documents/pending-auto/<id>.json，并启动灵动岛
 * 4. App 再次打开时读取目录，导入账本后立即删除对应待入账文件，避免修改/删账后重复导入
 */

type FsCompat = {
  documentDirectory?: string;
  makeDirectoryAsync: (uri: string, opts?: { intermediates?: boolean }) => Promise<void>;
  writeAsStringAsync: (uri: string, content: string, opts?: any) => Promise<void>;
  moveAsync?: (opts: { from: string; to: string }) => Promise<void>;
  readAsStringAsync: (uri: string, opts?: any) => Promise<string>;
  readDirectoryAsync?: (uri: string) => Promise<string[]>;
  deleteAsync: (uri: string, opts?: { idempotent?: boolean }) => Promise<void>;
  getInfoAsync: (uri: string) => Promise<{ exists: boolean }>;
  EncodingType?: { UTF8?: string };
};

function getFs(): FsCompat | undefined {
  try {
    const legacy = require('expo-file-system/legacy');
    if (legacy?.documentDirectory && typeof legacy.writeAsStringAsync === 'function') {
      return legacy as FsCompat;
    }
    const fs = require('expo-file-system');
    if (fs?.documentDirectory && typeof fs.writeAsStringAsync === 'function') {
      return fs as FsCompat;
    }
  } catch {
    // ignore
  }
  return undefined;
}

export type AutoDedupCandidate = {
  auto?: boolean;
  amount: number;
  rawText?: string;
  merchant: string;
  date: number;
  accountId?: string;
  direction?: string;
};

/**
 * 判断待入账记录是否重复：
 * - 核心按「账单交易时间（date）」判重：只要时间不同（差值 >= 1 秒），
 *   即使名称、金额、账户完全一致也判定为不同账单（如两分钟内连领两笔 0.50 元提现、或不同天同金额消费）。
 * - 只有同金额 + 同商户（或同原文）+ 同账户/方向 + 同交易时间（< 1 秒）才拦截；
 *   无账单时间戳的极短重复文本仅做 3 秒防连点保护。
 * - 命中回收站（trash）：仅当待入账产生时间早于/等于删除时间（<= deletedAt）时视为旧队列残留拦截；
 *   若用户删除旧账后再次新记账（createdAt > deletedAt），允许正常入账。
 */
export function isDuplicatePendingAutoEntry({
  item,
  raw,
  txnDate,
  merchantName,
  batchImported,
  txns,
  trash,
}: {
  item: { amount: number; createdAt?: number; accountId?: string; direction?: string };
  raw: string;
  txnDate: number;
  merchantName: string;
  batchImported: AutoDedupCandidate[];
  txns: AutoDedupCandidate[];
  trash: Array<{ txn: AutoDedupCandidate; deletedAt: number }>;
}): boolean {
  const isDupEntry = (t: AutoDedupCandidate) => {
    if (!t.auto || Math.abs(t.amount - item.amount) >= 0.005) return false;
    const dateDiff = Math.abs(t.date - txnDate);
    const prevRaw = (t.rawText ?? '').trim().slice(0, 1200);
    // 1) 完全相同原文且同时间/3 秒内防连点：即便用户事后修改过账户或方向，重复导入同一张截图仍需拦截
    if (raw.length > 0 && prevRaw === raw && dateDiff < 3000) {
      return true;
    }
    if (item.direction && t.direction && item.direction !== t.direction) return false;
    if (item.accountId && t.accountId && item.accountId !== t.accountId) return false;
    // 2) 同精确账单时间（误差 < 1 秒）+ 同金额 + 同商户/账户/方向：同一张账单被重复导入
    if (dateDiff < 1000) {
      return t.merchant === merchantName;
    }
    return false;
  };

  if (batchImported.some(isDupEntry) || txns.some(isDupEntry)) {
    return true;
  }

  return trash.some((x) => {
    if (!isDupEntry(x.txn)) return false;
    // 只有早于或等于删除时刻的旧待入账文件才拦截，防止重启后复活；
    // 删除后重新触发的新记账（createdAt > deletedAt）正常放行。
    return (item.createdAt ?? 0) <= (x.deletedAt ?? 0);
  });
}

type PendingAutoEntry = {
  id: string;
  text: string;
  amount: number;
  merchant: string;
  direction: 'expense' | 'income' | 'transfer';
  categoryId?: string;
  categoryName?: string;
  accountId?: string;
  accountName?: string;
  matchedRuleId?: string;
  matchedParseRuleIds?: string[];
  createdAt?: number;
  date?: number;
  status?: 'auto' | 'pending';
  transferFromId?: string;
  transferFromName?: string;
  transferToId?: string;
  transferToName?: string;
  /** 这条记录来自哪个待入账文件；导入成功后删除 */
  fileUri?: string;
};

function snapshotPayload(state: AppState) {
  return {
    rules: state.rules.map((r) => ({
      id: r.id,
      keyword: r.keyword,
      targetId: r.targetId,
      targetName: r.targetName,
      kind: r.kind,
      priority: r.priority,
      enabled: r.enabled,
      provenance: r.provenance,
      edited: r.edited,
      createdAt: r.createdAt,
    })),
    categories: state.categories.map((c) => ({
      id: c.id,
      name: c.name,
      parentId: c.parentId,
      kind: c.kind,
      enabled: c.enabled,
      color: c.color,
      icon: c.icon,
      keywords: c.keywords,
      sortIndex: c.sortIndex,
    })),
    accounts: state.accounts.map((a) => ({
      id: a.id,
      name: a.name,
      icon: a.icon,
      kind: a.kind,
      group: a.group,
      sortIndex: a.sortIndex,
      cardTail: a.cardTail,
      cardType: a.cardType,
      bankId: a.bankId,
      note: a.note,
    })),
    parseRules: (state.parseRules ?? []).filter((r) => r.enabled),
  };
}

let snapshotChain: Promise<void> = Promise.resolve();

async function atomicWrite(fs: FsCompat, targetUri: string, content: string, enc: string) {
  if (typeof fs.moveAsync === 'function') {
    const tmpUri = `${targetUri}.tmp`;
    await fs.writeAsStringAsync(tmpUri, content, { encoding: enc });
    await fs.deleteAsync(targetUri, { idempotent: true }).catch(() => {});
    await fs.moveAsync({ from: tmpUri, to: targetUri });
  } else {
    await fs.writeAsStringAsync(targetUri, content, { encoding: enc });
  }
}

export async function syncNativeSettings(state: AppState): Promise<void> {
  if (Platform.OS !== 'ios') return;
  const fs = getFs();
  if (!fs?.documentDirectory) return;

  const dir = `${fs.documentDirectory}native/`;
  const enc = fs.EncodingType?.UTF8 ?? 'utf8';
  const payload = {
    autoNotifyStyle: state.autoNotify?.style ?? 'island',
    autoNotifySound: state.autoNotify?.sound !== false,
  };

  snapshotChain = snapshotChain.then(async () => {
    try {
      await fs.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
      await atomicWrite(fs, `${dir}settings.json`, JSON.stringify(payload), enc);
    } catch (e) {
      console.warn('[native-auto] syncNativeSettings failed', e);
    }
  });
  await snapshotChain;
}

export async function syncNativeSnapshot(state: AppState): Promise<void> {
  if (Platform.OS !== 'ios') return;
  const fs = getFs();
  if (!fs?.documentDirectory) return;

  const dir = `${fs.documentDirectory}native/`;
  const payload = snapshotPayload(state);
  const enc = fs.EncodingType?.UTF8 ?? 'utf8';

  snapshotChain = snapshotChain.then(async () => {
    try {
      await fs.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
      await atomicWrite(fs, `${dir}rules.json`, JSON.stringify(payload.rules), enc);
      await atomicWrite(fs, `${dir}categories.json`, JSON.stringify(payload.categories), enc);
      await atomicWrite(fs, `${dir}accounts.json`, JSON.stringify(payload.accounts), enc);
      await atomicWrite(fs, `${dir}parse-rules.json`, JSON.stringify(payload.parseRules), enc);
    } catch (e) {
      console.warn('[native-auto] syncNativeSnapshot failed', e);
    }
  });
  await snapshotChain;
}

export async function drainPendingAutoEntries(): Promise<PendingAutoEntry[]> {
  if (Platform.OS !== 'ios') return [];
  const fs = getFs();
  if (!fs?.documentDirectory) return [];

  const enc = fs.EncodingType?.UTF8 ?? 'utf8';
  const dir = `${fs.documentDirectory}pending-auto/`;
  const legacy = `${fs.documentDirectory}pending-auto.json`;
  const byId = new Map<string, PendingAutoEntry>();

  const isEntry = (item: any): item is PendingAutoEntry =>
    !!item &&
    typeof item === 'object' &&
    typeof item.amount === 'number' &&
    Number.isFinite(item.amount) &&
    item.amount > 0 &&
    typeof item.id === 'string';

  const push = (item: PendingAutoEntry, fileUri: string) => {
    if (byId.has(item.id)) return;
    byId.set(item.id, { ...item, fileUri });
  };

  if (typeof fs.readDirectoryAsync === 'function') {
    try {
      const info = await fs.getInfoAsync(dir);
      if (info.exists) {
        const names = await fs.readDirectoryAsync(dir);
        for (const name of names) {
          if (!name.endsWith('.json')) continue;
          const fileUri = `${dir}${name}`;
          try {
            const raw = await fs.readAsStringAsync(fileUri, { encoding: enc });
            const parsed = JSON.parse(raw);
            const item = Array.isArray(parsed) ? parsed[0] : parsed;
            if (isEntry(item)) push(item, fileUri);
          } catch {
            // 单条坏文件不阻塞其它记录
          }
        }
      }
    } catch {
      // 目录读取失败时继续尝试旧格式
    }
  }

  try {
    const info = await fs.getInfoAsync(legacy);
    if (info.exists) {
      const raw = await fs.readAsStringAsync(legacy, { encoding: enc });
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (isEntry(item)) push(item, legacy);
        }
      }
    }
  } catch {
    // 旧文件坏了就跳过，不删除，保留现场
  }

  return [...byId.values()].sort(
    (a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0)
  );
}

export function useNativeAutoBridge(): void {
  const { state, addTxn, transfer, ready, flushPersist, recordParseRuleHits } = useStore();
  const busy = useRef(false);
  const stateRef = useRef(state);
  stateRef.current = state;
  const importedIdsRef = useRef(new Set<string>());
  const pendingDeleteUrisRef = useRef<string[]>([]);

  // 账户结构签名（排除余额变化，避免每记一笔就重写 3,400 条规则快照）
  const accountStructureKey = useMemo(
    () =>
      state.accounts
        .map((a) => `${a.id}|${a.name}|${a.kind}|${a.cardTail ?? ''}|${a.cardType ?? ''}|${a.bankId ?? ''}|${a.icon}`)
        .join(';'),
    [state.accounts]
  );

  // 就绪后且规则/分类/账户结构变化时，防抖刷新原生快照
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => {
      syncNativeSnapshot(stateRef.current).catch(() => {});
    }, 300);
    return () => clearTimeout(timer);
  }, [ready, state.rules, state.categories, state.parseRules, accountStructureKey]);

  // 通知样式设置变化时写入轻量 settings.json，供快捷指令实时读取
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => {
      syncNativeSettings(stateRef.current).catch(() => {});
    }, 120);
    return () => clearTimeout(timer);
  }, [ready, state.autoNotify?.style, state.autoNotify?.sound]);

  // 账目/账户/预算/主题/隐私打码变化及切回前台时防抖同步 iOS 桌面小组件共享快照
  useEffect(() => {
    if (!ready || Platform.OS !== 'ios') return;
    const pushNow = () => {
      try {
        const snap = buildWidgetSummarySnapshot(stateRef.current);
        void syncWidgetSnapshotNative(JSON.stringify(snap));
      } catch (e) {
        console.warn('[native-auto] widget sync failed', e);
      }
    };
    const timer = setTimeout(pushNow, 250);
    const sub = RNAppState.addEventListener('change', (next) => {
      if (next === 'active') pushNow();
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, [
    ready,
    state.txns,
    state.accounts,
    state.categories,
    state.budgets,
    state.theme?.accent,
    state.privacyHideAmounts,
  ]);

  // 只有确认新导入的流水已经渲染到 state.txns 并安全落盘到 AsyncStorage 后，才删除对应的 pending-auto 文件
  useEffect(() => {
    if (!ready || pendingDeleteUrisRef.current.length === 0) return;
    const uris = [...new Set(pendingDeleteUrisRef.current)];
    pendingDeleteUrisRef.current = [];
    const fs = getFs();
    if (!fs) return;
    void (async () => {
      try {
        await flushPersist();
        for (const uri of uris) {
          await fs.deleteAsync(uri, { idempotent: true }).catch(() => {});
        }
      } catch (e) {
        console.warn('[native-auto] deferred delete failed', e);
      }
    })();
  }, [state.txns, ready, flushPersist]);

  // 导入原生 Intent 写下的待入账记录（仅在前台 active 时导入，防止后台冷启动抢先消费队列）
  useEffect(() => {
    const importPending = async () => {
      if (busy.current || !ready || RNAppState.currentState !== 'active') return;
      busy.current = true;
      try {
        const items = await drainPendingAutoEntries();
        const fs = getFs();
        const legacyFiles = new Set<string>();
        const legacyNew = new Set<string>();
        const removeEntryFile = async (uri?: string) => {
          if (!uri || !fs || uri.endsWith('/pending-auto.json')) return;
          await fs.deleteAsync(uri, { idempotent: true }).catch(() => {});
        };
        const queueDeleteAfterPersist = (uri?: string) => {
          if (!uri) return;
          pendingDeleteUrisRef.current.push(uri);
        };
        const seenKeys = new Set<string>();
        const batchImported: Array<{
          auto: true;
          amount: number;
          rawText: string;
          merchant: string;
          date: number;
          accountId?: string;
          direction?: 'expense' | 'income' | 'transfer';
        }> = [];
        for (const item of items) {
          if (item.fileUri && item.fileUri.endsWith('/pending-auto.json')) {
            legacyFiles.add(item.fileUri);
          }
          if (importedIdsRef.current.has(item.id)) {
            await removeEntryFile(item.fileUri);
            continue;
          }

          const live = stateRef.current;
          const direction: 'expense' | 'income' | 'transfer' =
            item.direction === 'income'
              ? 'income'
              : item.direction === 'transfer'
                ? 'transfer'
                : 'expense';
          const category = item.categoryId
            ? live.categories.find((c) => c.id === item.categoryId)
            : undefined;
          const account = item.accountId
            ? live.accounts.find((a) => a.id === item.accountId)
            : undefined;

          const raw = (item.text ?? '').trim().slice(0, 1200);
          const txnDate =
            item.date && item.date > 0
              ? item.date
              : item.createdAt && item.createdAt > 0
                ? item.createdAt
                : Date.now();
          const merchantName = item.merchant || item.categoryName || '一笔记录';

          const key = [
            item.direction ?? 'expense',
            item.amount.toFixed(2),
            merchantName.trim(),
            item.transferFromId ?? item.accountId ?? '',
            item.transferToId ?? '',
            Math.floor(txnDate / 1000),
          ].join('|');
          if (seenKeys.has(key)) {
            await removeEntryFile(item.fileUri);
            continue;
          }
          seenKeys.add(key);

          const duplicate = isDuplicatePendingAutoEntry({
            item,
            raw,
            txnDate,
            merchantName,
            batchImported,
            txns: live.txns,
            trash: live.trash,
          });
          if (duplicate) {
            importedIdsRef.current.add(item.id);
            await removeEntryFile(item.fileUri);
            continue;
          }

          if (
            item.transferFromId &&
            item.transferToId &&
            live.accounts.some((a) => a.id === item.transferFromId) &&
            live.accounts.some((a) => a.id === item.transferToId)
          ) {
            transfer(item.transferFromId, item.transferToId, item.amount, {
              date: txnDate,
              createdAt: item.createdAt ?? Date.now(),
              rawText: raw,
              auto: true,
            });
            if (item.matchedParseRuleIds?.length) {
              recordParseRuleHits(item.matchedParseRuleIds);
            }
            batchImported.push({
              auto: true,
              amount: item.amount,
              rawText: raw,
              merchant: merchantName,
              date: txnDate,
              accountId: item.transferFromId,
              direction: 'transfer',
            });
            importedIdsRef.current.add(item.id);
            if (item.fileUri?.endsWith('/pending-auto.json')) {
              legacyNew.add(item.fileUri);
            }
            queueDeleteAfterPersist(item.fileUri);
            continue;
          }

          addTxn({
            amount: item.amount,
            merchant: merchantName,
            note: '',
            date: txnDate,
            categoryId: category?.id,
            accountId: direction === 'transfer' ? undefined : account?.id,
            direction,
            matchedRuleId: item.matchedRuleId,
            status: category ? 'auto' : 'pending',
            rawText: raw,
            auto: true,
            createdAt: item.createdAt ?? Date.now(),
          });
          if (item.matchedParseRuleIds?.length) {
            recordParseRuleHits(item.matchedParseRuleIds);
          }
          batchImported.push({
            auto: true,
            amount: item.amount,
            rawText: raw,
            merchant: merchantName,
            date: txnDate,
            accountId: direction === 'transfer' ? undefined : account?.id,
            direction,
          });
          importedIdsRef.current.add(item.id);
          if (item.fileUri?.endsWith('/pending-auto.json')) {
            legacyNew.add(item.fileUri);
          }
          queueDeleteAfterPersist(item.fileUri);
        }

        for (const uri of legacyFiles) {
          if (legacyNew.has(uri)) continue;
          await fs?.deleteAsync(uri, { idempotent: true }).catch(() => {});
        }
      } finally {
        busy.current = false;
      }
    };

    if (!ready) return;
    void importPending();
    const sub = RNAppState.addEventListener('change', (next) => {
      if (next === 'active') void importPending();
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);
}
