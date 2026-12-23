import { useEffect, useRef } from 'react';
import { Alert, AppState, Linking } from 'react-native';
import Constants from 'expo-constants';
import { useStore } from './store';
import { analyzeAutoText, normalizeAutoText } from './autoCore';
import { parseSentence } from './parser';

/** 免费版每天自动识别次数 */
export const FREE_AUTO_DAILY = 5;

/** 今天 0 点的时间戳 */
function startOfToday(): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** 校验是否为本 App 的自动记账入口 URL，避免任意链接误触发 */
function isAutoEntryUrl(url: string): boolean {
  const s = (url ?? '').trim();
  if (!s) return false;
  return /^(?:[a-z][a-z0-9+.-]*:\/\/(?:--\/)?|\/)?auto(?:\/|\?|$)/i.test(s) ||
    /\/--\/auto(?:\/|\?|$)/i.test(s) ||
    s.includes('://auto?') ||
    s.includes('://auto/');
}

/** 判断是否为剪贴板模式路由（仅匹配路径部分，不被正文里的 "clipboard" 劫持） */
function isAutoClipboardUrl(url: string): boolean {
  const pathPart = (url ?? '').split('?')[0].split('#')[0];
  return /(?:^|\/|--)auto\/clipboard\/?$/i.test(pathPart);
}

/**
 * 宽容地从 URL 里取文字：支持 ?text= / ?q= / ?body= / /auto/<文字>。
 * 保留合法 `+`（如 `活期+`、`+3.00`），避免被当成表单空格破坏金额符号与账户名。
 */
export function parseAutoUrl(url: string): string | undefined {
  if (!url) return undefined;

  const safeDecode = (v: string) => {
    let out = v;
    for (let pass = 0; pass < 3; pass++) {
      if (!/%[0-9A-Fa-f]{2}/.test(out)) break;
      const next = out.replace(/(?:%[0-9A-Fa-f]{2})+/g, (m) => {
        try {
          return decodeURIComponent(m);
        } catch {
          return m;
        }
      });
      if (next === out) break;
      out = next;
    }
    return out;
  };

  // ① 路径形式：/auto/<文字>
  const pathHit = url.match(/\/auto\/([^?#]+)/i);
  if (pathHit && pathHit[1].toLowerCase() !== 'clipboard') {
    const t = safeDecode(pathHit[1]).trim();
    if (t) return t;
  }

  // ② 查询串：直接用正则找，不怕它被别的 App 重排参数
  // 先按常规取，再试「text= 之后整段」（文字里可能带 &）
  const qHit = url.match(/[?&](?:text|q|body)=([^&]*)/i);
  const idxText = url.search(/[?&](?:text|q|body)=/i);
  if (idxText >= 0) {
    const startAt = url.indexOf('=', idxText) + 1;
    let rest = url.slice(startAt);
    rest = rest.replace(/[?&](?:t|ts|source)=[^&]*$/i, '');
    const wide = safeDecode(rest).trim();
    const narrow = qHit ? safeDecode(qHit[1]).trim() : '';
    const t = wide.length >= narrow.length ? wide : narrow;
    if (t) return t;
  }

  // ③ 兜底：部分快捷指令拼成了 ?text=... 或 /auto?text...
  const after = url.match(/[?&](?:text|q|body)=?(.+)$/i);
  if (after) {
    const t = safeDecode(after[1]).trim();
    if (t && !t.startsWith('exp://') && t.length >= 2) return t;
  }

  return undefined;
}

/** 剪贴板模式地址：不带任何文字，App 自己去读剪贴板 */
export function autoClipboardUrl(): string {
  const hostUri: string | undefined =
    (Constants.expoConfig as any)?.hostUri ??
    (Constants as any)?.expoGoConfig?.debuggerHost ??
    (Constants as any)?.manifest2?.extra?.expoGo?.debuggerHost;
  if (hostUri) return `exp://${hostUri.split('/')[0]}/--/auto/clipboard`;
  const rawScheme = (Constants.expoConfig as any)?.scheme;
  const scheme = (Array.isArray(rawScheme) ? rawScheme[0] : rawScheme) ?? 'bukajizhang';
  return `${scheme}://auto/clipboard`;
}

/** 当前 App 的自动记账入口地址（给快捷指令用） */
export function autoEntryUrl(): string {
  const hostUri: string | undefined =
    (Constants.expoConfig as any)?.hostUri ??
    (Constants as any)?.expoGoConfig?.debuggerHost ??
    (Constants as any)?.manifest2?.extra?.expoGo?.debuggerHost;

  if (hostUri) {
    return `exp://${hostUri.split('/')[0]}/--/auto?text=`;
  }
  const rawScheme = (Constants.expoConfig as any)?.scheme;
  const scheme = (Array.isArray(rawScheme) ? rawScheme[0] : rawScheme) ?? 'bukajizhang';
  return `${scheme}://auto?text=`;
}

/**
 * 自动记账入口：
 *   · iOS 快捷指令把识别出来的文字拼到 URL 上打开 App
 *   · 这里接住文字 → 统一交给 analyzeAutoText 解析 → 入账
 */
export function useAutoEntry() {
  const { ready, state, addTxn, transfer, recordParseRuleHits } = useStore();
  const stateRef = useRef(state);
  stateRef.current = state;

  const last = useRef<{ url: string; at: number }>({ url: '', at: 0 });
  const initialHandled = useRef(false);

  const addTxnRef = useRef(addTxn);
  addTxnRef.current = addTxn;
  const transferRef = useRef(transfer);
  transferRef.current = transfer;
  const recordHitsRef = useRef(recordParseRuleHits);
  recordHitsRef.current = recordParseRuleHits;

  const handleRef = useRef<(url: string | null) => void>(() => {});
  handleRef.current = (url: string | null) => {
    if (!url || !isAutoEntryUrl(url)) return;

    const now = Date.now();
    if (last.current.url === url && now - last.current.at < 1500) return;
    last.current = { url, at: now };

    if (isAutoClipboardUrl(url)) {
      void (async () => {
        let text = '';
        try {
          const Clipboard = require('expo-clipboard');
          text = (await Clipboard.getStringAsync()) ?? '';
        } catch {
          Alert.alert(
            '还需要一个剪贴板库',
            '在电脑上执行：\n\nnpx expo install expo-clipboard\n\n装好后重启 App。'
          );
          return;
        }
        if (!text?.trim()) {
          Alert.alert('剪贴板是空的', '快捷指令里要先加一步「拷贝到剪贴板」。');
          return;
        }
        try {
          runAutoEntry(
        text,
        stateRef.current,
        addTxnRef.current,
        transferRef.current,
        'auto',
        recordHitsRef.current
      );
        } catch (e: any) {
          Alert.alert('自动记账出错', String(e?.message ?? e));
        }
      })();
      return;
    }

    let text = parseAutoUrl(url);
    if (text && /%[0-9A-Fa-f]{2}/.test(text)) {
      text = text.replace(/%[0-9A-Fa-f]{2}/g, '').trim();
    }
    if (!text) {
      Alert.alert(
        '没收到文字',
        [
          '链接里没带 text= 参数，检查快捷指令是否拼对了。',
          '',
          '收到的链接：',
          url.length > 120 ? url.slice(0, 120) + '…' : url,
        ].join('\n')
      );
      return;
    }

    try {
      runAutoEntry(
        text,
        stateRef.current,
        addTxnRef.current,
        transferRef.current,
        'auto',
        recordHitsRef.current
      );
    } catch (e: any) {
      Alert.alert('自动记账出错', String(e?.message ?? e));
    }
  };

  useEffect(() => {
    if (!ready) return;
    const sub = Linking.addEventListener('url', ({ url }) => handleRef.current(url));
    if (!initialHandled.current) {
      initialHandled.current = true;
      Linking.getInitialURL()
        .then((u) => handleRef.current(u ?? null))
        .catch(() => undefined);
    }
    return () => sub.remove();
  }, [ready]);
}

const CLIP_KEY = 'ledger.clip.last';

function hashText(t: string): string {
  let h = 5381;
  for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0;
  return String(h);
}

/** 内存级短时去重缓存，防同一笔账单 3 秒内误连点（不同账单时间绝不误拦） */
const recentAutoCache: Array<{
  amount: number;
  merchant: string;
  direction: string;
  accountId?: string;
  billDate: number;
  rawClip: string;
  at: number;
}> = [];

function runAutoEntry(
  text: string,
  state: ReturnType<typeof useStore>['state'],
  addTxn: ReturnType<typeof useStore>['addTxn'],
  transfer: ReturnType<typeof useStore>['transfer'],
  mode: 'auto' | 'manual' = 'auto',
  recordParseRuleHits?: (ids: string[]) => void
) {
  const now = Date.now();
  const clippedText = (text ?? '').slice(0, 20_000);
  const analysis = analyzeAutoText(
    clippedText,
    state.rules,
    state.categories,
    state.accounts,
    now,
    state.parseRules ?? []
  );

  if (!analysis.ok) {
    if (mode === 'manual') {
      if (analysis.reason === 'tooShort') {
        Alert.alert('文字太短', '先用快捷指令把完整账单文字拷到剪贴板。', [{ text: '知道了' }]);
      } else {
        const preview = normalizeAutoText(clippedText).slice(0, 60);
        Alert.alert(
          '没认出金额',
          `原文：${preview}\n\n自动记账需要句子里带金额（比如「午饭 25」）。`,
          [{ text: '知道了' }]
        );
      }
    }
    return;
  }

  const { amount, merchant, direction } = analysis;
  const billDate = analysis.date;
  const rawClip = (analysis.rawText ?? '').trim().slice(0, 1200);

  // 重复过滤：以账单交易时间（date）为核心判重依据——
  // 时间不同（差值 >= 1 秒）的账单即使名称、金额、账户完全一致也允许入账；
  // 仅拦同一账单时间（< 1 秒）的重复导入，或完全同原文/无时间戳文本 3 秒内的误连点。
  const isDup =
    recentAutoCache.some(
      (x) =>
        Math.abs(x.amount - amount) < 0.005 &&
        x.merchant === merchant &&
        x.direction === direction &&
        (!x.accountId || !analysis.accountId || x.accountId === analysis.accountId) &&
        Math.abs(now - x.at) < 3 * 1000 &&
        (Math.abs(x.billDate - billDate) < 1000 ||
          (rawClip.length > 0 && x.rawClip === rawClip && Math.abs(x.billDate - billDate) < 3 * 1000))
    ) ||
    state.txns.some((t) => {
      if (!t.auto || Math.abs(t.amount - amount) >= 0.005) return false;
      const dateDiff = Math.abs(t.date - billDate);
      const prevRaw = (t.rawText ?? '').trim().slice(0, 1200);
      if (rawClip.length > 0 && prevRaw === rawClip && dateDiff < 3 * 1000) {
        return true;
      }
      if (t.direction && direction && t.direction !== direction) return false;
      if (t.accountId && analysis.accountId && t.accountId !== analysis.accountId) return false;
      if (dateDiff < 1000) {
        return t.merchant === merchant;
      }
      return false;
    });

  if (isDup) {
    if (mode === 'manual') {
      Alert.alert(
        '这笔刚记过了',
        `¥${amount.toFixed(2)} · ${merchant}\n已存在同时间、同金额的重复账单，已自动忽略。`,
        [{ text: '知道了' }]
      );
    }
    return;
  }

  recentAutoCache.push({
    amount,
    merchant,
    direction,
    accountId: analysis.accountId,
    billDate,
    rawClip,
    at: now,
  });
  if (recentAutoCache.length > 30) recentAutoCache.shift();

  if (direction === 'transfer' && analysis.transfer) {
    const tr = analysis.transfer;
    transfer(tr.fromId, tr.toId, amount, {
      date: analysis.date,
      rawText: analysis.rawText,
      auto: true,
    });
    if (analysis.matchedParseRuleIds?.length && recordParseRuleHits) {
      recordParseRuleHits(analysis.matchedParseRuleIds);
    }
    if (mode === 'manual') {
      Alert.alert(
        '已记一笔互转',
        [`金额：¥${amount.toFixed(2)}`, `${tr.fromName} → ${tr.toName}`, '互转不计入收支'].join('\n'),
        [{ text: '好' }]
      );
    }
    return;
  }

  addTxn({
    merchant,
    amount,
    direction,
    categoryId: analysis.categoryId,
    accountId: analysis.accountId,
    date: analysis.date,
    note: '',
    status: analysis.status,
    rawText: analysis.rawText,
    auto: true,
    createdAt: now,
    matchedRuleId: analysis.matchedRuleId,
  });

  if (analysis.matchedParseRuleIds?.length && recordParseRuleHits) {
    recordParseRuleHits(analysis.matchedParseRuleIds);
  }

  const parsed = parseSentence(
    normalizeAutoText(clippedText),
    state.categories,
    state.accounts,
    'expense',
    now,
    state.parseRules ?? []
  );
  const tailMissing =
    !!parsed.cardTail && !state.accounts.some((a) => a.cardTail === parsed.cardTail);
  const suspicious =
    !parsed.merchant || parsed.merchant.length < 2 || /^[\d\s]+$/.test(parsed.merchant);

  const PAY_WORDS = ['花呗', '白条', '信用卡', '微信零钱', '余额宝', '零钱通', '支付宝余额'];
  const ocr = normalizeAutoText(clippedText);
  const missingPay = analysis.accountName
    ? undefined
    : PAY_WORDS.find((w) => ocr.includes(w) && !state.accounts.some((a) => a.name.includes(w)));

  if (mode === 'auto' && !suspicious && !missingPay && !tailMissing) return;

  Alert.alert(
    mode === 'manual' ? '已记账' : '已自动记账（识别可疑）',
    [
      `金额：¥${amount.toFixed(2)}`,
      `商户：${merchant}`,
      `分类：${analysis.categoryName ?? '待分类'}`,
      `账户：${analysis.accountName ?? '未指定'}`,
      ...(missingPay ? [`提示：文字里有「${missingPay}」，但资产里没有这个账户`] : []),
      ...(tailMissing ? [`提示：账单是尾号 ${parsed.cardTail} 的卡，资产里没有这张卡`] : []),
      ...(suspicious
        ? ['', '原文前 60 字：', ocr.slice(0, 60).replace(/\n/g, ' ⏎ ')]
        : []),
    ].join('\n'),
    [{ text: '好' }]
  );
}

/**
 * 剪贴板监听：App 回到前台/冷启动时读一次剪贴板。
 * 严格校验账单信号，避免版本号/IP/普通日期误入账。
 */
export function useClipboardWatcher() {
  const { ready, state, addTxn, transfer, recordParseRuleHits } = useStore();
  const stateRef = useRef(state);
  stateRef.current = state;
  const addTxnRef = useRef(addTxn);
  addTxnRef.current = addTxn;
  const transferRef = useRef(transfer);
  transferRef.current = transfer;
  const recordHitsRef = useRef(recordParseRuleHits);
  recordHitsRef.current = recordParseRuleHits;

  const handledRef = useRef<string>('');
  const clipReadyRef = useRef(false);

  useEffect(() => {
    if (!ready) return;
    let alive = true;

    const boot = async () => {
      try {
        const AsyncStorage = require('@react-native-async-storage/async-storage').default;
        handledRef.current = (await AsyncStorage.getItem(CLIP_KEY)) ?? '';
      } catch {
        handledRef.current = '';
      }
      clipReadyRef.current = true;
    };

    const check = async () => {
      let text = '';
      try {
        const Clipboard = require('expo-clipboard');
        text = (await Clipboard.getStringAsync()) ?? '';
      } catch {
        return;
      }
      if (!alive) return;

      const t = text.trim();
      if (t.length < 8 || t.length > 2000) return;
      if (!/[0-9]/.test(t)) return;

      // 拒绝明显非账单内容（URL、IPv4、版本号如 1.2.3）
      if (/^https?:\/\//i.test(t)) return;
      if (/^\d{1,3}(?:\.\d{1,3}){2,}$/.test(t)) return;

      const looksLikeReceipt =
        /(?:交易成功|支付成功|订单金额|实付|付款成功|付款方式|商户名称|交易时间|账单详情|扣款|入账|到账|还款|转账成功)/.test(t) ||
        /[¥￥]\s*\d/.test(t) ||
        /\d+(?:\.\d{1,2})?\s*元/.test(t);
      if (!looksLikeReceipt) return;

      const sig = `${t.length}:${hashText(t)}`;
      if (sig === handledRef.current) return;

      handledRef.current = sig;
      try {
        const AsyncStorage = require('@react-native-async-storage/async-storage').default;
        await AsyncStorage.setItem(CLIP_KEY, sig);
      } catch {
        // 存不下也不影响本次处理
      }

      runAutoEntry(
        t,
        stateRef.current,
        addTxnRef.current,
        transferRef.current,
        'auto',
        recordHitsRef.current
      );
    };

    void boot().then(() => {
      if (!alive) return;
      setTimeout(check, 600);
    });

    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active' && clipReadyRef.current) setTimeout(check, 400);
    });

    return () => {
      alive = false;
      sub.remove();
    };
  }, [ready]);
}

/** 手动：读剪贴板直接记，记完给个结果 */
export async function pullFromClipboard(
  state: ReturnType<typeof useStore>['state'],
  addTxn: ReturnType<typeof useStore>['addTxn'],
  transfer: ReturnType<typeof useStore>['transfer'],
  recordParseRuleHits?: (ids: string[]) => void
) {
  let text = '';
  try {
    const Clipboard = require('expo-clipboard');
    text = (await Clipboard.getStringAsync()) ?? '';
  } catch {
    Alert.alert(
      '还需要一个剪贴板库',
      '在电脑上执行：\n\nnpx expo install expo-clipboard\n\n装好后重启 App。'
    );
    return;
  }

  const t = text.trim();
  if (t.length < 4) {
    Alert.alert('剪贴板是空的', '先用快捷指令把账单文字拷到剪贴板。');
    return;
  }

  runAutoEntry(t, state, addTxn, transfer, 'manual', recordParseRuleHits);
}
