/**
 * 中文切词（确定性，不联网）
 *
 * 两个来源结合：
 *   1. 系统 ICU 词库（Intl.Segmenter）—— 通用词，切出「公务员 / 考试 / 报名」
 *   2. 领域词典（规则关键词 + 分类词典）—— 保证「考试报名」「买书」这种
 *      你库里的词一定不会被切碎
 *
 * 如果运行时不支持 Intl.Segmenter（Hermes 可能没有），自动退回
 * 双向最大匹配（正向 + 逆向取更优），只用领域词典。
 */

let cachedSegmenter: any = null;
let segmenterChecked = false;

function getSegmenter(): any {
  if (segmenterChecked) return cachedSegmenter;
  segmenterChecked = true;
  try {
    const Seg = (Intl as any)?.Segmenter;
    if (!Seg) return null;
    const inst = new Seg('zh-CN', { granularity: 'word' });
    const probe = [...inst.segment('测试文本')];
    if (!probe || probe.length === 0) return null;
    cachedSegmenter = inst;
    return inst;
  } catch {
    return null;
  }
}

/** 运行时是否用上了系统词库（给调试用） */
export function usingSystemSegmenter(): boolean {
  return !!getSegmenter();
}

const CJK = /[\u4e00-\u9fa5]/;

/** 正向最大匹配 */
function forwardMax(text: string, dict: Set<string>, maxLen: number): string[] {
  const chars = [...text];
  const out: string[] = [];
  let i = 0;
  while (i < chars.length) {
    let matched = '';
    const upper = Math.min(maxLen, chars.length - i);
    for (let len = upper; len >= 2; len--) {
      const cand = chars.slice(i, i + len).join('');
      if (dict.has(cand.toLowerCase())) {
        matched = cand;
        break;
      }
    }
    if (matched) {
      out.push(matched);
      i += [...matched].length;
    } else {
      out.push(chars[i]);
      i += 1;
    }
  }
  return out;
}

/** 逆向最大匹配 */
function backwardMax(text: string, dict: Set<string>, maxLen: number): string[] {
  const chars = [...text];
  const out: string[] = [];
  let end = chars.length;
  while (end > 0) {
    let matched = '';
    const upper = Math.min(maxLen, end);
    for (let len = upper; len >= 2; len--) {
      const cand = chars.slice(end - len, end).join('');
      if (dict.has(cand.toLowerCase())) {
        matched = cand;
        break;
      }
    }
    if (matched) {
      out.unshift(matched);
      end -= [...matched].length;
    } else {
      out.unshift(chars[end - 1]);
      end -= 1;
    }
  }
  return out;
}

/** 评价切分质量：词数少、单字少更好 */
function scoreSeg(tokens: string[]): number {
  let singles = 0;
  for (const tk of tokens) if ([...tk].length === 1) singles += 1;
  return tokens.length * 2 + singles * 3;
}

/** 把一段纯中文按词典切（双向最大匹配） */
function dictSegment(text: string, dict: Set<string>, maxLen: number): string[] {
  const f = forwardMax(text, dict, maxLen);
  const b = backwardMax(text, dict, maxLen);
  return scoreSeg(b) < scoreSeg(f) ? b : f;
}

/** 用系统词库切，再用领域词典「粘合」被切碎的专业词 */
function icuSegment(text: string, dict: Set<string>, maxLen: number): string[] {
  const seg = getSegmenter();
  if (!seg) return dictSegment(text, dict, maxLen);

  let pieces: string[] = [];
  try {
    for (const part of seg.segment(text)) {
      const w = String(part.segment ?? '');
      if (w) pieces.push(w);
    }
  } catch {
    return dictSegment(text, dict, maxLen);
  }

  // 相邻片段拼起来如果能命中更长的词典词，就合并（最多看 3 片）
  const merged: string[] = [];
  let i = 0;
  while (i < pieces.length) {
    let best = '';
    let bestCount = 1;
    for (let n = Math.min(3, pieces.length - i); n >= 2; n--) {
      const cand = pieces.slice(i, i + n).join('');
      if ([...cand].length > maxLen) continue;
      if (dict.has(cand.toLowerCase())) {
        best = cand;
        bestCount = n;
        break;
      }
    }
    if (best) {
      merged.push(best);
      i += bestCount;
    } else {
      merged.push(pieces[i]);
      i += 1;
    }
  }
  return merged;
}

const dictCache = new WeakMap<string[], { dict: Set<string>; maxLen: number }>();

function getDict(known: string[]): { dict: Set<string>; maxLen: number } {
  const cached = dictCache.get(known);
  if (cached) return cached;

  const dict = new Set(
    known
      .map((k) => (k ?? '').trim().toLowerCase())
      .filter((k) => k.length >= 2)
  );
  let maxLen = 4;
  for (const k of dict) {
    const n = [...k].length;
    if (n > maxLen) maxLen = Math.min(n, 10);
  }
  const entry = { dict, maxLen };
  dictCache.set(known, entry);
  return entry;
}

/**
 * 对外：把文本切成词序列。
 * 保留词典中的中英数混合品牌/术语（如 85度C / B站 / 12306 / 活期+），其余中文按词典切分。
 */
export function segmentText(input: string, known: string[]): string[] {
  const { dict, maxLen } = getDict(known);

  const text = (input ?? '').trim();
  if (!text) return [];

  // 如果整段或空格分块就是词典里的词（含中英数混合词），直接整块保留，不再按非中文拆碎
  if (dict.has(text.toLowerCase())) return [text];

  const out: string[] = [];
  const spaceChunks = text.split(/\s+/).filter(Boolean);
  for (const chunk of spaceChunks) {
    if (dict.has(chunk.toLowerCase())) {
      out.push(chunk);
      continue;
    }
    // 尝试提取被词典收录的混合词段，避免 85度C / B站 / 活期+ 被拆开
    const chars = [...chunk];
    let i = 0;
    let buf = '';
    const flushBuf = () => {
      if (!buf) return;
      const runs = buf.split(/([^\u4e00-\u9fa5]+)/).filter((s) => s !== '');
      for (const run of runs) {
        if (!CJK.test(run)) {
          const t = run.trim();
          if (t) out.push(t);
          continue;
        }
        const parts = getSegmenter()
          ? icuSegment(run, dict, maxLen)
          : dictSegment(run, dict, maxLen);
        for (const p of parts) if (p.trim()) out.push(p.trim());
      }
      buf = '';
    };

    while (i < chars.length) {
      let mixedHit = '';
      const upper = Math.min(maxLen, chars.length - i);
      for (let len = upper; len >= 2; len--) {
        const sub = chars.slice(i, i + len).join('');
        // 混合词（同时含中文与非中文）若命中词典，则整体保留
        if (CJK.test(sub) && /[^\u4e00-\u9fa5]/.test(sub) && dict.has(sub.toLowerCase())) {
          mixedHit = sub;
          break;
        }
      }
      if (mixedHit) {
        flushBuf();
        out.push(mixedHit);
        i += [...mixedHit].length;
      } else {
        buf += chars[i];
        i += 1;
      }
    }
    flushBuf();
  }
  return out;
}
