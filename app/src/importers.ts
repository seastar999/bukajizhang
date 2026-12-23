import { Account, Category, Rule, Txn, uid } from './types';
import { classify, resolveAccountRule } from './engine';

/**
 * 导入解析：纯字符串处理（兼容微信 / 支付宝 / 随手记 / 钱迹 / 本 App CSV 及规则 JSON）。
 */

export type ImportedTxn = {
  amount: number;
  merchant: string;
  note: string;
  date: number;
  direction: 'expense' | 'income' | 'transfer';
  categoryName?: string;
  accountName?: string;
  toAccountName?: string;
  raw: string;
};

const CATEGORY_ALIASES: Record<string, string[]> = {
  餐饮美食: ['餐饮', '家常', '外卖'],
  日用百货: ['日用', '生活用品'],
  交通出行: ['交通', '通勤', '打车'],
  服饰装扮: ['服饰', '服装'],
  美容美发: ['个护', '美容'],
  文化休闲: ['休闲娱乐', '娱乐'],
  生活服务: ['日用', '家政'],
  数码电器: ['数码', '家电'],
  母婴亲子: ['母婴'],
  运动户外: ['运动'],
  医疗健康: ['医疗健康', '门诊', '药品'],
  爱车养车: ['养车', '加油', '停车'],
  转账红包: ['转账', '红包'],
  投资理财: ['理财', '基金'],
};

function parseAmount(s: string): { amount?: number; sign?: 'expense' | 'income' } {
  let raw = (s ?? '').trim();
  if (!raw) return {};
  const wrappedNeg = /^\(\s*[¥￥]?\s*[\d,]+(?:\.\d+)?\s*\)$/.test(raw);
  if (wrappedNeg) {
    raw = raw.slice(1, -1).trim();
  }
  const hasNeg = wrappedNeg || /^-|^－/.test(raw);
  const hasPos = /^\+|^\＋/.test(raw);
  const cleaned = raw
    .replace(/[¥￥,，\s元]/g, '')
    .replace(/\(.*?\)/g, '')
    .replace(/[+\-＋－]/g, '');
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n <= 0) return {};
  const rounded = Math.round(n * 100) / 100;
  if (!(rounded > 0)) return {};
  return {
    amount: rounded,
    sign: hasNeg ? 'expense' : hasPos ? 'income' : undefined,
  };
}

function excelSerialToMs(serial: number): number | undefined {
  if (!Number.isFinite(serial) || serial < 20000 || serial > 80000) return undefined;
  // Excel 1900 date system (25569 = 1970-01-01)
  const utcMs = (serial - 25569) * 86400 * 1000;
  const d = new Date(utcMs);
  // 转成本地日历时间以抵消 UTC 偏移
  return new Date(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate(),
    d.getUTCHours(),
    d.getUTCMinutes(),
    d.getUTCSeconds()
  ).getTime();
}

function parseDate(s: string): number | undefined {
  const t = (s ?? '').trim();
  if (!t) return undefined;

  if (/^\d{5}(?:\.\d+)?$/.test(t)) {
    const ms = excelSerialToMs(Number(t));
    if (ms) return ms;
  }

  // 2026-12-03 12:30:45 / 2026/12/03 12:30 / 2026-12-03T12:30:45
  const m = t.match(
    /(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})[日]?(?:[\sT]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/
  );
  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    const hour = Number(m[4] ?? 0);
    const minute = Number(m[5] ?? 0);
    const second = Number(m[6] ?? 0);
    const d = new Date(year, month - 1, day, hour, minute, second);
    if (
      d.getFullYear() === year &&
      d.getMonth() === month - 1 &&
      d.getDate() === day &&
      Number.isFinite(d.getTime())
    ) {
      return d.getTime();
    }
  }
  const ts = Date.parse(t);
  return Number.isFinite(ts) ? ts : undefined;
}

/** RFC 4180 CSV 解析：支持跨行引号字段与双引号转义 */
function splitCsvRecords(rawText: string): string[][] {
  const text = (rawText ?? '').replace(/^\uFEFF/, '');
  const records: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let inQuote = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (inQuote && text[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuote = !inQuote;
      }
    } else if (ch === ',' && !inQuote) {
      row.push(cur.trim());
      cur = '';
    } else if ((ch === '\n' || ch === '\r') && !inQuote) {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cur.trim());
      cur = '';
      if (row.some((c) => c.length > 0)) {
        records.push(row);
      }
      row = [];
    } else {
      cur += ch;
    }
  }
  row.push(cur.trim());
  if (row.some((c) => c.length > 0)) {
    records.push(row);
  }
  return records;
}

/** 按关键词优先级猜测表头索引，避免「交易类型」抢先匹配「收/支」 */
function buildHeaderMap(header: string[]): Record<string, number> {
  const map: Record<string, number> = {};
  const lowerHeader = header.map((h) => h.trim().toLowerCase());
  const usedCols = new Set<number>();

  const hit = (keys: string[], field: string, allowReuse = false) => {
    for (const k of keys) {
      const idx = lowerHeader.findIndex(
        (h, col) => (allowReuse || !usedCols.has(col)) && h.includes(k)
      );
      if (idx >= 0) {
        map[field] = idx;
        usedCols.add(idx);
        return;
      }
    }
  };

  hit(['交易时间', '支付时间', '付款时间', '记账时间', '时间', '日期', 'date', 'time'], 'date');
  hit(['金额(元)', '金额', 'amount', 'money'], 'amount');
  hit(['收/支', '收支', '资金流向', '方向', '类型', 'type'], 'direction');
  hit(['交易对方', '商户名称', '商户', '商家', '对方账户', '对方', 'merchant', '名称', '摘要'], 'merchant');
  hit(['交易分类', '分类', 'category'], 'category');
  hit(['收/付款方式', '支付方式', '付款方式', '账户', 'account'], 'account');
  hit(['转入账户', '目标账户', '收款账户'], 'toAccount');
  hit(['交易状态', '当前状态', '状态', 'status'], 'status');
  hit(['商品说明', '商品', '说明', '备注', 'note'], 'note', true);
  return map;
}

const HEADER_SIGNAL_RE =
  /时间|日期|金额|商户|交易对方|收\/支|收支|交易类型|交易分类|支付方式|付款方式|账户|状态|date|amount|merchant/i;

function findHeaderRowIndex(records: string[][]): number {
  const limit = Math.min(records.length, 40);
  let bestIdx = 0;
  let bestHits = 0;

  for (let i = 0; i < limit; i++) {
    const cells = records[i];
    if (cells.length < 3) continue;
    let hits = 0;
    for (const cell of cells) {
      if (cell.length <= 24 && HEADER_SIGNAL_RE.test(cell)) hits += 1;
    }
    if (hits >= 3) return i;
    if (hits > bestHits) {
      bestHits = hits;
      bestIdx = i;
    }
  }
  return bestIdx;
}

const SKIP_STATUS_RE = /交易关闭|已全额退款|全额退款|已撤销|支付失败|交易失败|已取消/;

function resolveDirection(
  dirRaw: string,
  sign?: 'expense' | 'income',
  rawRow?: string
): 'expense' | 'income' | 'transfer' {
  const d = dirRaw.trim();
  if (/不计收支|中性交易|互转|内部转账/.test(d)) return 'transfer';
  if (/^转账$|^转帐$/.test(d)) return 'transfer';
  if (/支出|消费|扣款|付款|转出|支取/.test(d)) return 'expense';
  if (/^(?:收入|入账|收款)$|收入|入账|收款/.test(d) && !/不计/.test(d)) {
    return 'income';
  }
  if (sign) return sign;
  if (rawRow && /信用卡还款|转入余额宝|转入零钱通|基金申购|基金赎回/.test(rawRow)) {
    return 'transfer';
  }
  return 'expense';
}

export function parseCsv(text: string): ImportedTxn[] {
  const records = splitCsvRecords(text);
  if (records.length < 2) return [];

  const headerIdx = findHeaderRowIndex(records);
  const header = records[headerIdx];
  const map = buildHeaderMap(header);
  if (map.amount === undefined && map.date === undefined) return [];

  const out: ImportedTxn[] = [];

  for (let i = headerIdx + 1; i < records.length; i++) {
    const cells = records[i];
    if (cells.length < 2) continue;

    const statusStr = map.status !== undefined ? (cells[map.status] ?? '') : '';
    if (statusStr && SKIP_STATUS_RE.test(statusStr)) continue;

    const rawAmount = cells[map.amount ?? -1] ?? '';
    const { amount, sign } = parseAmount(rawAmount);
    if (!amount) continue;

    const dateStr = cells[map.date ?? -1] ?? '';
    const date = parseDate(dateStr);
    if (!date) continue;

    const merchant =
      (map.merchant !== undefined ? cells[map.merchant] : '') ||
      cells.find((c) => c && !/^[\d\s\-:/.¥￥,]+$/.test(c)) ||
      '一笔导入';

    const dirRaw = (map.direction !== undefined ? cells[map.direction] : '') ?? '';
    const rawLine = cells.join(',');
    const direction = resolveDirection(dirRaw, sign, rawLine);

    const catRaw = map.category !== undefined ? cells[map.category] : undefined;
    const accRaw = map.account !== undefined ? cells[map.account] : undefined;
    const toAccRaw = map.toAccount !== undefined ? cells[map.toAccount] : undefined;

    out.push({
      amount,
      merchant: merchant.slice(0, 40),
      note: (map.note !== undefined ? cells[map.note] : '') ?? '',
      date,
      direction,
      categoryName: catRaw && catRaw !== '/' ? catRaw : undefined,
      accountName: accRaw && accRaw !== '/' ? accRaw : undefined,
      toAccountName: toAccRaw && toAccRaw !== '/' ? toAccRaw : undefined,
      raw: rawLine,
    });
  }

  return out;
}

function matchCategoryByName(
  name: string | undefined,
  direction: 'expense' | 'income' | 'transfer',
  categories: Category[]
): Category | undefined {
  if (direction === 'transfer') {
    return (
      categories.find((c) => c.enabled && c.name === '转账' && !!c.parentId) ??
      categories.find((c) => c.enabled && c.name === '转账')
    );
  }

  if (!name) return undefined;
  const clean = name.trim();
  if (!clean) return undefined;

  const pool = categories.filter((c) => c.enabled && c.kind === direction);
  const candidates = [clean, ...(CATEGORY_ALIASES[clean] ?? [])];

  for (const cand of candidates) {
    const exactLeaf = pool.find((c) => !!c.parentId && c.name === cand);
    if (exactLeaf) return exactLeaf;
    const exactAny = pool.find((c) => c.name === cand);
    if (exactAny) return exactAny;
  }

  for (const cand of candidates) {
    const fuzzy = pool.find(
      (c) =>
        (c.name.length >= 2 && cand.includes(c.name)) ||
        (cand.length >= 2 && c.name.includes(cand))
    );
    if (fuzzy) return fuzzy;
  }
  return undefined;
}

function matchAccountByName(
  name: string | undefined,
  accounts: Account[]
): Account | undefined {
  if (!name) return undefined;
  const clean = name.trim();
  if (!clean) return undefined;

  const exact = accounts.find((a) => a.name === clean);
  if (exact) return exact;

  const tailMatch = clean.match(/[（(](\d{4})[)）]/) ?? clean.match(/(\d{4})$/);
  if (tailMatch) {
    const byTail = accounts.find((a) => a.cardTail === tailMatch[1]);
    if (byTail) return byTail;
  }

  return accounts.find(
    (a) =>
      (a.name.length >= 2 && clean.includes(a.name)) ||
      (clean.length >= 2 && a.name.includes(clean))
  );
}

/** 把导入的账目映射成真正的 Txn（支持互转、收支同方向分类与规则引擎兜底） */
export function toTxns(
  rows: ImportedTxn[],
  categories: Category[],
  accounts: Account[],
  rules: Rule[] = []
): Omit<Txn, 'id'>[] {
  return rows.map((r) => {
    let cat = matchCategoryByName(r.categoryName, r.direction, categories);
    let acc = matchAccountByName(r.accountName, accounts);
    const toAcc =
      r.direction === 'transfer'
        ? matchAccountByName(r.toAccountName, accounts)
        : undefined;

    let matchedRuleId: string | undefined;
    if (rules.length > 0 && (!cat || !acc)) {
      const cls = classify(
        {
          merchant: r.merchant,
          note: `${r.note} ${r.accountName ?? ''}`.trim(),
          direction: r.direction,
          accountId: acc?.id,
        },
        rules,
        categories,
        accounts
      );
      if (!cat && cls.categoryId) {
        cat = categories.find((c) => c.id === cls.categoryId);
        matchedRuleId = cls.matchedRuleId;
      }
      if (!acc) {
        const accId =
          cls.accountId ??
          resolveAccountRule(`${r.accountName ?? ''} ${r.merchant}`, rules, accounts)?.id;
        if (accId) acc = accounts.find((a) => a.id === accId);
      }
    }

    const pairedTransfer = r.direction === 'transfer' && !!acc && !!toAcc && toAcc.id !== acc.id;
    const transferNote =
      r.direction === 'transfer' && !pairedTransfer && r.accountName && !r.note.includes(r.accountName)
        ? [r.note, r.accountName].filter(Boolean).join(' · ')
        : r.note;

    return {
      amount: r.amount,
      merchant: r.merchant,
      note: transferNote,
      date: r.date,
      categoryId: cat?.id,
      // 单边互转（缺少转入账户，常见于微信/支付宝「不计收支」）不挂 accountId，避免单边扣减账户余额
      accountId: r.direction === 'transfer' && !pairedTransfer ? undefined : acc?.id,
      ...(pairedTransfer ? { toAccountId: toAcc.id } : {}),
      direction: r.direction,
      matchedRuleId,
      status: cat ? ('auto' as const) : ('pending' as const),
    };
  });
}

export type RuleBundle = {
  rules: Rule[];
  categories?: Category[];
};

export function parseRuleBundle(text: string): RuleBundle | null {
  try {
    const j = JSON.parse(text);
    if (!j || typeof j !== 'object' || !Array.isArray(j.rules)) return null;
    const validRules: Rule[] = [];
    for (const item of j.rules) {
      if (!item || typeof item !== 'object') continue;
      if (typeof item.keyword !== 'string' || !item.keyword.trim()) continue;
      if (item.kind !== 'category' && item.kind !== 'account') continue;
      validRules.push({
        id: typeof item.id === 'string' && item.id ? item.id : uid(),
        keyword: item.keyword.trim(),
        targetId: typeof item.targetId === 'string' ? item.targetId : undefined,
        targetName: typeof item.targetName === 'string' ? item.targetName : undefined,
        kind: item.kind,
        priority: typeof item.priority === 'number' && Number.isFinite(item.priority) ? item.priority : 80,
        enabled: typeof item.enabled === 'boolean' ? item.enabled : true,
        provenance:
          item.provenance === 'seed' || item.provenance === 'user' || item.provenance === 'synthesized'
            ? item.provenance
            : 'user',
        edited: typeof item.edited === 'boolean' ? item.edited : undefined,
        createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
      });
    }
    if (validRules.length === 0 && j.rules.length > 0) return null;
    const validCategories = Array.isArray(j.categories)
      ? (j.categories.filter(
          (c: any) => c && typeof c.id === 'string' && typeof c.name === 'string'
        ) as Category[])
      : undefined;
    return { rules: validRules, categories: validCategories };
  } catch {
    return null;
  }
}

/** 跨设备导入规则时按源分类 (name, kind) 和账户名称重映射 targetId */
export function remapRuleBundle(
  bundle: RuleBundle,
  currentCategories: Category[],
  currentAccounts: Account[]
): Rule[] {
  const srcCatById = new Map((bundle.categories ?? []).map((c) => [c.id, c]));
  const curCatSet = new Set(currentCategories.map((c) => c.id));
  const curAccSet = new Set(currentAccounts.map((a) => a.id));

  const out: Rule[] = [];
  for (const r of bundle.rules) {
    let targetId = r.targetId;
    let targetName = r.targetName;

    if (r.kind === 'category') {
      if (targetId && !curCatSet.has(targetId)) {
        const srcCat = srcCatById.get(targetId);
        if (srcCat) {
          const srcParent = srcCat.parentId ? srcCatById.get(srcCat.parentId) : undefined;
          const candidates = currentCategories.filter(
            (c) => c.name === srcCat.name && c.kind === srcCat.kind
          );
          const curById = new Map(currentCategories.map((c) => [c.id, c]));
          const exact = srcParent
            ? candidates.find((c) => {
                const p = c.parentId ? curById.get(c.parentId) : undefined;
                return p?.name === srcParent.name;
              })
            : candidates.find((c) => !c.parentId);
          targetId = (exact ?? candidates[0])?.id;
        } else {
          targetId = undefined;
        }
      }
      if (!targetId) continue;
    } else if (r.kind === 'account') {
      if (!targetId || !curAccSet.has(targetId)) {
        const acc = targetName
          ? currentAccounts.find((a) => a.name === targetName)
          : undefined;
        targetId = acc?.id;
      } else {
        targetName = currentAccounts.find((a) => a.id === targetId)?.name ?? targetName;
      }
    }

    out.push({
      ...r,
      id: uid(),
      targetId,
      targetName,
      createdAt: Date.now(),
      suppressedBy: undefined,
    });
  }
  return out;
}

/** 导入规则：保留原有 id 会冲突，重新生成 */
export function reIdRules(rules: Rule[]): Rule[] {
  return rules.map((r) => ({
    ...r,
    id: uid(),
    createdAt: Date.now(),
    suppressedBy: undefined,
  }));
}

/** CSV 单元格安全转义：防逗号/换行破坏列结构，并中和表格公式注入 */
export function escapeCsvCell(raw: string): string {
  let s = String(raw ?? '');
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}
