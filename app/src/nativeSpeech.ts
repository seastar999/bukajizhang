import { NativeEventEmitter, NativeModules, Platform } from 'react-native';

const CN_DIGITS: Record<string, number> = {
  零: 0,
  〇: 0,
  一: 1,
  壹: 1,
  二: 2,
  两: 2,
  贰: 2,
  三: 3,
  叁: 3,
  四: 4,
  肆: 4,
  五: 5,
  伍: 5,
  六: 6,
  陆: 6,
  七: 7,
  柒: 7,
  八: 8,
  捌: 8,
  九: 9,
  玖: 9,
};

const CN_UNITS: Record<string, number> = {
  十: 10,
  拾: 10,
  百: 100,
  佰: 100,
  千: 1000,
  仟: 1000,
};

function parseChineseInt(token: string): number | undefined {
  const s = (token ?? '').trim();
  if (!s) return undefined;
  if (/^\d+$/.test(s)) return Number(s);

  if (s.includes('万')) {
    const [hi, lo = ''] = s.split('万');
    const hiVal = hi ? parseChineseInt(hi) : 1;
    if (hiVal === undefined) return undefined;
    if (!lo) return hiVal * 10_000;
    // 「一万二」 -> 12000（口语省略“千”）
    if (lo.length === 1 && CN_DIGITS[lo] !== undefined && CN_DIGITS[lo] > 0) {
      return hiVal * 10_000 + CN_DIGITS[lo] * 1000;
    }
    const loClean = lo.replace(/^零/, '');
    const loVal = loClean ? parseChineseInt(loClean) : 0;
    if (loVal === undefined) return undefined;
    return hiVal * 10_000 + loVal;
  }

  // 口语简称：「两百五」= 250，「八千五」= 8500
  const abbr = s.match(/^([一壹二两贰三叁四肆五伍六陆七柒八捌九玖])([百佰千仟])([一壹二两三四五六七八九])$/);
  if (abbr) {
    const head = CN_DIGITS[abbr[1]];
    const unit = CN_UNITS[abbr[2]];
    const tail = CN_DIGITS[abbr[3]];
    if (head !== undefined && unit && tail !== undefined) {
      return head * unit + tail * (unit / 10);
    }
  }

  let total = 0;
  let num = 0;
  let hasAny = false;
  for (const ch of s) {
    if (CN_DIGITS[ch] !== undefined) {
      num = CN_DIGITS[ch];
      hasAny = true;
    } else if (CN_UNITS[ch] !== undefined) {
      const u = CN_UNITS[ch];
      if (num === 0 && u === 10 && total === 0) num = 1;
      total += num * u;
      num = 0;
      hasAny = true;
    } else {
      return undefined;
    }
  }
  if (!hasAny) return undefined;
  return total + num;
}

function parseChineseFloat(token: string): number | undefined {
  const s = (token ?? '').trim();
  if (!s) return undefined;
  if (/^\d+(?:\.\d{1,2})?$/.test(s)) return Number(s);
  if (s.includes('点')) {
    const [intPart, decPart = ''] = s.split('点');
    const intVal = intPart ? parseChineseInt(intPart) : 0;
    if (intVal === undefined) return undefined;
    const decDigits = [...decPart]
      .slice(0, 2)
      .map((c) => (CN_DIGITS[c] !== undefined ? String(CN_DIGITS[c]) : /\d/.test(c) ? c : ''))
      .join('');
    if (!decDigits) return intVal;
    return Number(`${intVal}.${decDigits}`);
  }
  return parseChineseInt(s);
}

function fmtMoneyValue(v: number): string {
  const rounded = Math.round(v * 100) / 100;
  if (Number.isInteger(rounded)) return String(rounded);
  return String(rounded);
}

const PROTECTED_TERMS = [
  '一卡通',
  '万达广场',
  '万达',
  '万象城',
  '百盛',
  '百果园',
  '全家',
  '全季',
  '千问',
  '七天',
  '七十一',
  '零钱通',
  '零钱',
  '十里',
  '一点点',
];

/**
 * 将语音听写中的口语数字与钱数转为标准阿拉伯数字金额，方便 parseSentence 精准解析：
 * - "二十五块五" -> "25.5元"
 * - "十二块八毛" -> "12.8元"
 * - "五毛" -> "0.5元"
 * - "八千五" -> "8500"
 * - 自动保护 "一卡通"、"万达"、"零钱通"、"一点点" 等专有名词不被误改。
 */
export function normalizeSpokenAccountingText(raw: string): string {
  let text = (raw ?? '')
    .trim()
    .replace(/[，,]+/g, ' ')
    .replace(/[。！？!?]+$/g, '')
    .replace(/\s+/g, ' ');
  if (!text) return '';

  const slots: string[] = [];
  for (const term of PROTECTED_TERMS) {
    if (text.includes(term)) {
      const idx = slots.length;
      slots.push(term);
      text = text.split(term).join(`__SPK_${idx}__`);
    }
  }
  // 保护口语日期与钟点（如「12月8号」「下午1.30」「早上八点半」「两点零五」「晚上八点二十」「七点一刻」），避免被当成小数/金额转坏
  text = text.replace(
    /(?:\d{1,2}月\d{1,2}[日号]|(?:大前天|前天|前晚|昨天|昨日|昨晚|昨早|昨夜|今天|今日|今早|今晨|今午|今晚|凌晨|半夜|深夜|清晨|一大早|早上|早晨|上午|中午|晌午|下午|傍晚|黄昏|晚上|晚间|夜里)\s*\d{1,2}[.:][0-5]\d(?![\d块元毛角万千百])|(?:大前天|前天|前晚|昨天|昨日|昨晚|昨早|昨夜|今天|今日|今早|今晨|今午|今晚|凌晨|半夜|深夜|清晨|一大早|早上|早晨|上午|中午|晌午|下午|傍晚|黄昏|晚上|晚间|夜里)\s*[零〇一二两三四五六七八九十\d]{1,3}点(?:半|一刻|三刻|整|[零〇一二三四五六七八九十\d]{1,3}分?)?|[零〇一二两三四五六七八九十\d]{1,3}点(?:半|一刻|三刻|整|[零〇一二三四五六七八九十\d]{1,3}分|(?:[0-5]\d|零[一二三四五六七八九]|十[一二三四五六七八九]?|[二三四五]十[一二三四五六七八九]?)(?![零〇一二三四五六七八九十\d块元毛角])))/g,
    (m) => {
      const idx = slots.length;
      slots.push(m);
      return `__SPK_${idx}__`;
    }
  );

  const CN_NUM = '[零〇一壹二两贰三叁四肆五伍六陆七柒八捌九玖十拾百佰千仟万\\d\\.]+';

  // 1) 口语「X块/元 Y毛/角 Z分」或「X块Y」（如 二十五块五、三块零五、一块五毛）
  text = text.replace(
    new RegExp(
      `(${CN_NUM})(?:块|块钱|元)(?:([零〇]?[一二三四五六七八九\\d])(?:[毛角])?|([一二三四五六七八九\\d])分)(?:([零〇一二三四五六七八九\\d])分?)?`,
      'g'
    ),
    (full, yuanRaw, jiaoRaw, fenOnly, fenRaw) => {
      const yuan = parseChineseFloat(yuanRaw);
      if (yuan === undefined) return full;
      let cents = 0;
      if (jiaoRaw) {
        const clean = jiaoRaw.replace(/^[零〇]/, '');
        const d = CN_DIGITS[clean] ?? (/^\d$/.test(clean) ? Number(clean) : 0);
        cents += jiaoRaw.startsWith('零') || jiaoRaw.startsWith('〇') ? d : d * 10;
      }
      if (fenOnly) {
        const d = CN_DIGITS[fenOnly] ?? (/^\d$/.test(fenOnly) ? Number(fenOnly) : 0);
        cents += d;
      }
      if (fenRaw) {
        const clean = fenRaw.replace(/^[零〇]/, '');
        const d = CN_DIGITS[clean] ?? (/^\d$/.test(clean) ? Number(clean) : 0);
        cents += d;
      }
      return `${fmtMoneyValue(yuan + cents / 100)}元`;
    }
  );

  // 2) 零钱单位：「五毛」「八角」「五角钱」
  text = text.replace(/([一二三四五六七八九\d])(?:毛|角)(?:钱)?/g, (full, dRaw) => {
    const d = CN_DIGITS[dRaw] ?? (/^\d$/.test(dRaw) ? Number(dRaw) : undefined);
    if (d === undefined) return full;
    return `${fmtMoneyValue(d / 10)}元`;
  });

  // 3) 明确带货币单位：「三十八块」「一百二十三点四五元」
  text = text.replace(new RegExp(`(${CN_NUM})(?:块钱|块|元)`, 'g'), (full, nRaw) => {
    const v = parseChineseFloat(nRaw);
    if (v === undefined) return full;
    return `${fmtMoneyValue(v)}元`;
  });

  // 4) 无货币单位但在记账动词后的数字（排除紧跟量词的「买了三个包子」「卖了两本书」），或明确含十/百/千/万/点的组合数字
  text = text.replace(
    /(花了|花|付了|付|消费|支出|收入|赚了|赚到|赚|挣了|挣到|发了|工资|收到|收了|收|卖出|卖了|卖掉|卖给|卖|买入|买进|买了|买|出掉|出了|退了|退回|报销|打车|转了|转账|给了|给|共|一共)\s*([零〇一壹二两贰三叁四肆五伍六陆七柒八捌九玖十拾百佰千仟万点]+)(?![个杯瓶碗份张本件只斤包盒条根双套台辆次趟天岁号楼层排座])/g,
    (full, verb, nRaw) => {
      const v = parseChineseFloat(nRaw);
      if (v === undefined) return full;
      return `${verb}${fmtMoneyValue(v)}`;
    }
  );

  text = text.replace(
    /([零〇一壹二两贰三叁四肆五伍六陆七柒八捌九玖]*[十拾百佰千仟万点][零〇一壹二两贰三叁四肆五伍六陆七柒八捌九玖十拾百佰千仟万点]*)/g,
    (full, nRaw) => {
      if ([...nRaw].length < 2 && !/十/.test(nRaw)) return full;
      const v = parseChineseFloat(nRaw);
      if (v === undefined) return full;
      return fmtMoneyValue(v);
    }
  );

  for (let i = 0; i < slots.length; i++) {
    text = text.split(`__SPK_${i}__`).join(slots[i]);
  }
  return text.trim();
}

export type VoiceStartCallbacks = {
  locale?: string;
  onPartial?: (text: string) => void;
  onFinal?: (text: string) => void;
  onVolume?: (level: number) => void;
  onError?: (code: string, message: string) => void;
  onEnd?: () => void;
};

const nativeSpeech = (NativeModules as any)?.NativeSpeechModule;
let activeCleanup: (() => void) | null = null;
let webRecognition: any = null;

function getWebSpeechCtor(): any {
  const g = globalThis as any;
  return g?.SpeechRecognition ?? g?.webkitSpeechRecognition;
}

export function isSpeechSupported(): boolean {
  if (Platform.OS === 'ios') return Boolean(nativeSpeech);
  if (Platform.OS === 'web') return Boolean(getWebSpeechCtor());
  return false;
}

export async function getSpeechAvailability(): Promise<{
  available: boolean;
  onDeviceSupported: boolean;
}> {
  if (Platform.OS === 'ios' && nativeSpeech?.isAvailable) {
    try {
      return await nativeSpeech.isAvailable();
    } catch {
      return { available: false, onDeviceSupported: false };
    }
  }
  if (Platform.OS === 'web' && getWebSpeechCtor()) {
    return { available: true, onDeviceSupported: false };
  }
  return { available: false, onDeviceSupported: false };
}

export async function startVoiceRecognition(
  callbacks: VoiceStartCallbacks
): Promise<{ ok: true } | { ok: false; code: string; message: string }> {
  cancelVoiceRecognition();

  if (Platform.OS === 'ios' && nativeSpeech?.start) {
    const emitter = new NativeEventEmitter(nativeSpeech);
    const subs = [
      emitter.addListener('onSpeechPartial', (e: any) => {
        if (typeof e?.text === 'string') callbacks.onPartial?.(e.text);
      }),
      emitter.addListener('onSpeechFinal', (e: any) => {
        if (typeof e?.text === 'string') callbacks.onFinal?.(e.text);
      }),
      emitter.addListener('onSpeechVolume', (e: any) => {
        if (typeof e?.level === 'number') callbacks.onVolume?.(e.level);
      }),
      emitter.addListener('onSpeechError', (e: any) => {
        callbacks.onError?.(e?.code ?? 'ERROR', e?.message ?? '语音识别失败');
      }),
      emitter.addListener('onSpeechEnd', () => {
        cleanupListeners();
        callbacks.onEnd?.();
      }),
    ];
    const cleanupListeners = () => {
      for (const s of subs) s.remove();
      if (activeCleanup === cleanupListeners) activeCleanup = null;
    };
    activeCleanup = cleanupListeners;

    try {
      await nativeSpeech.start(callbacks.locale ?? 'zh-CN');
      return { ok: true };
    } catch (e: any) {
      cleanupListeners();
      return {
        ok: false,
        code: e?.code ?? 'START_FAILED',
        message: e?.message ?? '无法启动语音识别',
      };
    }
  }

  const WebCtor = Platform.OS === 'web' ? getWebSpeechCtor() : undefined;
  if (WebCtor) {
    try {
      const rec = new WebCtor();
      rec.lang = callbacks.locale ?? 'zh-CN';
      rec.interimResults = true;
      rec.continuous = false;
      rec.onresult = (ev: any) => {
        let combined = '';
        let hasFinal = false;
        for (let i = 0; i < ev.results.length; i++) {
          const item = ev.results[i];
          combined += item[0]?.transcript ?? '';
          if (item.isFinal) hasFinal = true;
        }
        if (hasFinal) callbacks.onFinal?.(combined);
        else callbacks.onPartial?.(combined);
      };
      rec.onerror = (ev: any) => {
        callbacks.onError?.(ev?.error ?? 'WEB_SPEECH_ERROR', '浏览器语音识别失败');
      };
      rec.onend = () => {
        webRecognition = null;
        callbacks.onEnd?.();
      };
      webRecognition = rec;
      rec.start();
      return { ok: true };
    } catch (e: any) {
      return {
        ok: false,
        code: 'WEB_SPEECH_ERROR',
        message: e?.message ?? '无法启动语音识别',
      };
    }
  }

  return {
    ok: false,
    code: 'UNAVAILABLE',
    message:
      '当前运行环境未包含原生语音模块（如 Expo Go）。打包安装正式 iOS App 后即可使用离线/系统语音输入，也可先点击键盘右下角听写图标。',
  };
}

export async function stopVoiceRecognition(): Promise<void> {
  if (Platform.OS === 'ios' && nativeSpeech?.stop) {
    try {
      await nativeSpeech.stop();
    } catch {
      // ignore
    }
  } else if (webRecognition) {
    try {
      webRecognition.stop();
    } catch {
      // ignore
    }
  }
}

export function cancelVoiceRecognition(): void {
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
  if (Platform.OS === 'ios' && nativeSpeech?.cancel) {
    try {
      nativeSpeech.cancel();
    } catch {
      // ignore
    }
  }
  if (webRecognition) {
    try {
      webRecognition.abort();
    } catch {
      // ignore
    }
    webRecognition = null;
  }
}
