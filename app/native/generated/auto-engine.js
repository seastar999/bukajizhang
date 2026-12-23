"use strict";
(() => {
  // src/accountGroups.ts
  var BANK_KEY_ALIASES = {
    \u62DB\u884C: "\u62DB\u5546",
    \u4E2D\u56FD\u62DB\u5546: "\u62DB\u5546",
    \u5DE5\u884C: "\u5DE5\u5546",
    \u4E2D\u56FD\u5DE5\u5546: "\u5DE5\u5546",
    \u5EFA\u884C: "\u5EFA\u8BBE",
    \u4E2D\u56FD\u5EFA\u8BBE: "\u5EFA\u8BBE",
    \u519C\u884C: "\u519C\u4E1A",
    \u4E2D\u56FD\u519C\u4E1A: "\u519C\u4E1A",
    \u4E2D\u884C: "\u4E2D\u56FD",
    \u4EA4\u884C: "\u4EA4\u901A",
    \u4E2D\u56FD\u4EA4\u901A: "\u4EA4\u901A",
    \u90AE\u50A8: "\u90AE\u50A8",
    \u4E2D\u56FD\u90AE\u50A8: "\u90AE\u50A8",
    \u90AE\u653F: "\u90AE\u50A8",
    \u90AE\u653F\u50A8\u84C4: "\u90AE\u50A8",
    \u4E2D\u56FD\u90AE\u653F\u50A8\u84C4: "\u90AE\u50A8",
    \u6D66\u53D1: "\u6D66\u53D1",
    \u4E0A\u6D77\u6D66\u4E1C\u53D1\u5C55: "\u6D66\u53D1",
    \u4E2D\u4FE1: "\u4E2D\u4FE1",
    \u6C11\u751F: "\u6C11\u751F",
    \u4E2D\u56FD\u6C11\u751F: "\u6C11\u751F",
    \u5174\u4E1A: "\u5174\u4E1A",
    \u5149\u5927: "\u5149\u5927",
    \u4E2D\u56FD\u5149\u5927: "\u5149\u5927",
    \u5E73\u5B89: "\u5E73\u5B89",
    \u4E2D\u56FD\u5E73\u5B89: "\u5E73\u5B89",
    \u534E\u590F: "\u534E\u590F",
    \u5E7F\u53D1: "\u5E7F\u53D1",
    \u5FAE\u4F17: "\u5FAE\u4F17",
    \u6DF1\u5733\u524D\u6D77\u5FAE\u4F17: "\u5FAE\u4F17",
    \u7F51\u5546: "\u7F51\u5546",
    \u6D59\u6C5F\u7F51\u5546: "\u7F51\u5546",
    \u5317\u4EAC: "\u5317\u4EAC",
    \u4E0A\u6D77: "\u4E0A\u6D77",
    \u6C5F\u82CF: "\u6C5F\u82CF",
    \u5B81\u6CE2: "\u5B81\u6CE2",
    \u5357\u4EAC: "\u5357\u4EAC",
    \u676D\u5DDE: "\u676D\u5DDE",
    \u6210\u90FD: "\u6210\u90FD",
    \u5929\u6D25: "\u5929\u6D25",
    \u957F\u6C99: "\u957F\u6C99",
    \u90D1\u5DDE: "\u90D1\u5DDE",
    \u5FBD\u5546: "\u5FBD\u5546",
    \u91CD\u5E86: "\u91CD\u5E86",
    \u519C\u4FE1: "\u519C\u6751\u4FE1\u7528\u793E",
    \u519C\u6751\u4FE1\u7528: "\u519C\u6751\u4FE1\u7528\u793E",
    \u519C\u4FE1\u793E: "\u519C\u6751\u4FE1\u7528\u793E",
    \u519C\u5546\u884C: "\u519C\u5546",
    \u519C\u6751\u5546\u4E1A: "\u519C\u5546"
  };
  function normalizeBankKey(name) {
    var _a;
    let s = (name != null ? name : "").replace(/\s+/g, "");
    s = s.replace(/(储蓄卡|借记卡|信用卡|一卡通|储蓄|信用)$/g, "");
    s = s.replace(/银行$/g, "");
    return (_a = BANK_KEY_ALIASES[s]) != null ? _a : s;
  }

  // src/parseRules.ts
  function normalizeMatchText(s) {
    return (s != null ? s : "").replace(/\u3000/g, " ").replace(/：/g, ":").replace(/\s+/g, " ").trim().toLowerCase();
  }
  function matchesTokens(haystack, spec) {
    if (!spec || !spec.trim()) return true;
    const orBranches = spec.split("|").map((p) => p.trim()).filter(Boolean);
    if (orBranches.length === 0) return true;
    const hay = normalizeMatchText(haystack);
    return orBranches.some((branch) => {
      const andTerms = branch.split("&").map((t) => normalizeMatchText(t)).filter(Boolean);
      return andTerms.length > 0 && andTerms.every((term) => hay.includes(term));
    });
  }
  var GENERIC_GLOBAL_WORDS = /* @__PURE__ */ new Set([
    "\u5143",
    "\u91D1\u989D",
    "\u5B9E\u4ED8",
    "\u652F\u4ED8",
    "\u4ED8\u6B3E",
    "\u6536\u6B3E",
    "\u4EA4\u6613",
    "\u6210\u529F",
    "\u65F6\u95F4",
    "\u65E5\u671F",
    "\u5546\u6237",
    "\u94F6\u884C",
    "\u8D26\u5355",
    "\u4F59\u989D",
    "\u8BA2\u5355",
    "\u8F6C\u5165",
    "\u8F6C\u51FA",
    "\u8F6C\u8D26",
    "\u5907\u6CE8",
    "\u5206\u7C7B"
  ]);
  function isUnsafeParseRule(rule) {
    var _a, _b;
    const pat = ((_a = rule.pattern) != null ? _a : "").trim();
    if (!pat || !/[\u4e00-\u9fa5A-Za-z0-9*]/.test(pat)) {
      return "\u89C4\u5219\u5339\u914D\u6A21\u5F0F\u4E3A\u7A7A\u6216\u4EC5\u5305\u542B\u7B26\u53F7";
    }
    const hasTrigger = !!(rule.trigger && rule.trigger.trim());
    if (!hasTrigger && pat === "*" && rule.kind === "merchant_normalize") {
      return "\u901A\u914D\u7B26 * \u5F52\u4E00\u5316\u5FC5\u987B\u8BBE\u7F6E\u89E6\u53D1\u8BCD trigger";
    }
    if (!hasTrigger && (rule.kind === "noise_line" || rule.kind === "direction_hint")) {
      if (pat === "*") {
        return "\u566A\u58F0\u5C4F\u853D\u6216\u65B9\u5411\u89C4\u5219\u4E0D\u80FD\u5728\u65E0\u89E6\u53D1\u8BCD\u65F6\u4F7F\u7528\u901A\u914D\u7B26 *";
      }
      const branches = pat.split("|").map((b) => b.trim()).filter(Boolean);
      for (const br of branches) {
        const andTerms = br.split("&").map((t) => t.trim()).filter(Boolean);
        const allTooShort = andTerms.length > 0 && andTerms.every((t) => [...t].length < 2);
        if (allTooShort) {
          return `\u65E0\u89E6\u53D1\u8BCD\u65F6\u7981\u6B62\u4F7F\u7528\u8FC7\u77ED\u5339\u914D\u8BCD\u300C${br}\u300D`;
        }
        if (andTerms.length === 1 && GENERIC_GLOBAL_WORDS.has(andTerms[0].toLowerCase())) {
          return `\u65E0\u89E6\u53D1\u8BCD\u65F6\u7981\u6B62\u4F7F\u7528\u6CDB\u7528\u8BCD\u300C${andTerms[0]}\u300D\uFF0C\u8BF7\u8865\u5145 trigger \u6216 & \u7EC4\u5408\u6761\u4EF6`;
        }
      }
    }
    if (rule.kind === "merchant_extract" && pat === "*") {
      return "merchant_extract \u5FC5\u987B\u6307\u5B9A\u539F\u6587\u5B57\u6BB5\u6807\u7B7E\uFF0C\u4E0D\u80FD\u4F7F\u7528\u901A\u914D\u7B26 *";
    }
    if (rule.kind === "account_alias" && !((_b = rule.replacement) != null ? _b : "").trim()) {
      return "account_alias \u7F3A\u5C11\u76EE\u6807\u8D26\u6237\u540D\u79F0";
    }
    return void 0;
  }
  function parseMoneyToken(raw) {
    const s = (raw != null ? raw : "").trim();
    if (!s) return void 0;
    let normalized = s;
    if (/^0,(\d{2})0?$/.test(s)) {
      normalized = s.replace(/^0,(\d{2})0?$/, "0.$1");
    } else if (/^(\d+)\.(\d{2})0$/.test(s)) {
      normalized = s.slice(0, -1);
    } else if (/^0(\d{2})0?$/.test(s)) {
      normalized = s.replace(/^0(\d{2})0?$/, "0.$1");
    } else if (/^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d{1,2})?$/.test(s)) {
      normalized = s.replace(/,/g, "");
    } else if (/^\d{1,7},\d{1,2}$/.test(s)) {
      normalized = s.replace(",", ".");
    } else {
      normalized = s.replace(/,/g, "");
    }
    const v = Number(normalized);
    return Number.isFinite(v) && v > 0 ? v : void 0;
  }
  function parseMoneyFromLine(line) {
    const s = (line != null ? line : "").replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 65248)).replace(/(\d)[·•](\d{2})0(?!\d)/g, "$1.$2").replace(/(\d)[·•](\d{1,2})(?!\d)/g, "$1.$2").replace(/[·•]/g, "").replace(/(?<=[+\-¥￥])\s*[Oo](?=[.,]?\d)/g, "0").replace(/(?<=[+\-¥￥])\s*[lI](?=[.,]?\d)/g, "1").replace(/(\d)[Oo](?=[.,]?\d)/g, "$10").replace(/(\d)[lI](?=[.,]?\d)/g, "$11").replace(/\*{2,}\s*\d{4}\b/g, " ").replace(/[（(]\s*\d{4}\s*[)）]/g, " ").replace(/(?:尾号|卡号|后四位|末四位)[为是:：\s]*\d{4}/g, " ");
    const rmbM = s.match(
      /(?:折合人民币|约合人民币|人民币|RMB|CNY|[¥￥])\s*[-−+]?\s*(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{1,7}(?:[.,]\d{1,2})?)/i
    );
    if (rmbM) {
      const rv = parseMoneyToken(rmbM[1]);
      if (rv && rv <= 1e7) return rv;
    }
    const m = s.match(/(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{1,7}(?:[.,]\d{1,2})?)/);
    if (!m) return void 0;
    const v = parseMoneyToken(m[1]);
    return v && v <= 1e7 ? v : void 0;
  }
  function buildValidatedDate(year, month, day, hour = 0, minute = 0, second = 0) {
    if (month < 1 || month > 12 || day < 1 || day > 31 || hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) {
      return void 0;
    }
    const d = new Date(year, month - 1, day, hour, minute, second);
    if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day || d.getHours() !== hour || d.getMinutes() !== minute || d.getSeconds() !== second) {
      return void 0;
    }
    const ts = d.getTime();
    return Number.isFinite(ts) ? ts : void 0;
  }
  function normalizeHourByPeriod(hour, period) {
    if ((period === "\u4E0B\u5348" || period === "\u665A\u4E0A") && hour < 12) return hour + 12;
    if (period === "\u4E2D\u5348" && hour < 11) return hour + 12;
    if (period === "\u51CC\u6668" && hour === 12) return 0;
    return hour;
  }
  function parseDateTimeText(text, refNow = Date.now(), opts) {
    var _a, _b, _c, _d, _e, _f, _g, _h, _i, _j;
    const s = (text != null ? text : "").replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 65248)).replace(/：/g, ":");
    const full = s.match(
      /(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?[\sT]*(?:(\d{1,2}):(\d{2})(?::(\d{2}))?)?/
    );
    if (full && (!(opts == null ? void 0 : opts.requireTime) || full[4] !== void 0)) {
      const ts = buildValidatedDate(
        Number(full[1]),
        Number(full[2]),
        Number(full[3]),
        Number((_a = full[4]) != null ? _a : 0),
        Number((_b = full[5]) != null ? _b : 0),
        Number((_c = full[6]) != null ? _c : 0)
      );
      if (ts) return ts;
    }
    if (opts == null ? void 0 : opts.requireTime) return void 0;
    const now = new Date(refNow);
    const noYearZh = s.match(
      /(\d{1,2})月(\d{1,2})日?\s*(?:(上午|中午|下午|晚上|凌晨)\s*)?(\d{1,2})\s*:\s*(\d{2})(?::(\d{2}))?/
    );
    if (noYearZh) {
      const hour = normalizeHourByPeriod(Number(noYearZh[4]), noYearZh[3]);
      const year = now.getFullYear();
      let ts = buildValidatedDate(
        year,
        Number(noYearZh[1]),
        Number(noYearZh[2]),
        hour,
        Number(noYearZh[5]),
        Number((_d = noYearZh[6]) != null ? _d : 0)
      );
      if (ts && ts - now.getTime() > 7 * 24 * 60 * 60 * 1e3) {
        ts = (_f = buildValidatedDate(
          year - 1,
          Number(noYearZh[1]),
          Number(noYearZh[2]),
          hour,
          Number(noYearZh[5]),
          Number((_e = noYearZh[6]) != null ? _e : 0)
        )) != null ? _f : ts;
      }
      if (ts) return ts;
    }
    const noYearDash = s.match(
      /(?:^|[^\d.])(\d{1,2})[-/](\d{1,2})\s+(?:(上午|中午|下午|晚上|凌晨)\s*)?(\d{1,2})\s*:\s*(\d{2})(?::(\d{2}))?/
    );
    if (noYearDash) {
      const hour = normalizeHourByPeriod(Number(noYearDash[4]), noYearDash[3]);
      const year = now.getFullYear();
      let ts = buildValidatedDate(
        year,
        Number(noYearDash[1]),
        Number(noYearDash[2]),
        hour,
        Number(noYearDash[5]),
        Number((_g = noYearDash[6]) != null ? _g : 0)
      );
      if (ts && ts - now.getTime() > 7 * 24 * 60 * 60 * 1e3) {
        ts = (_i = buildValidatedDate(
          year - 1,
          Number(noYearDash[1]),
          Number(noYearDash[2]),
          hour,
          Number(noYearDash[5]),
          Number((_h = noYearDash[6]) != null ? _h : 0)
        )) != null ? _i : ts;
      }
      if (ts) return ts;
    }
    const rel = s.match(
      /(今天|昨天|前天)[\s\n]*(上午|中午|下午|晚上|凌晨)?[\s\n]*(\d{1,2})\s*:\s*(\d{2})(?::(\d{2}))?/
    );
    if (rel) {
      const back = rel[1] === "\u6628\u5929" ? 1 : rel[1] === "\u524D\u5929" ? 2 : 0;
      const hour = normalizeHourByPeriod(Number(rel[3]), rel[2]);
      const base = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
      const ts = buildValidatedDate(
        base.getFullYear(),
        base.getMonth() + 1,
        base.getDate(),
        hour,
        Number(rel[4]),
        Number((_j = rel[5]) != null ? _j : 0)
      );
      if (ts) return ts;
    }
    return void 0;
  }
  var SPOKEN_CN_DIGITS = {
    \u96F6: 0,
    "\u3007": 0,
    \u4E00: 1,
    \u4E8C: 2,
    \u4E24: 2,
    \u4E09: 3,
    \u56DB: 4,
    \u4E94: 5,
    \u516D: 6,
    \u4E03: 7,
    \u516B: 8,
    \u4E5D: 9
  };
  function parseSpokenSmallInt(raw) {
    if (!raw) return void 0;
    const s = raw.trim();
    if (/^\d{1,2}$/.test(s)) return Number(s);
    if (s === "\u5341") return 10;
    if (s.includes("\u5341")) {
      const [a, b] = s.split("\u5341");
      const tens = a ? SPOKEN_CN_DIGITS[a] : 1;
      const ones = b ? SPOKEN_CN_DIGITS[b] : 0;
      if (tens === void 0 || ones === void 0) return void 0;
      return tens * 10 + ones;
    }
    if (s.length === 1 && SPOKEN_CN_DIGITS[s] !== void 0) return SPOKEN_CN_DIGITS[s];
    if (s.length === 2 && SPOKEN_CN_DIGITS[s[0]] !== void 0 && SPOKEN_CN_DIGITS[s[1]] !== void 0) {
      return SPOKEN_CN_DIGITS[s[0]] * 10 + SPOKEN_CN_DIGITS[s[1]];
    }
    return void 0;
  }
  function formatRelativeDateTimeLabel(ts, refNow = Date.now()) {
    const d = new Date(ts);
    const now = new Date(refNow);
    const dDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const nDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const diffDays = Math.round((nDay - dDay) / (24 * 60 * 60 * 1e3));
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    if (diffDays === 0) return `\u4ECA\u5929 ${hh}:${mm}`;
    if (diffDays === 1) return `\u6628\u5929 ${hh}:${mm}`;
    if (diffDays === 2) return `\u524D\u5929 ${hh}:${mm}`;
    return `${d.getMonth() + 1}\u6708${d.getDate()}\u65E5 ${hh}:${mm}`;
  }
  function parseSpokenDateTime(text, refNow = Date.now()) {
    var _a, _b, _c, _d, _e, _f, _g;
    const s = (text != null ? text : "").replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 65248)).replace(/：/g, ":").replace(/．/g, ".").replace(/一点点/g, "___");
    if (!s.trim()) return void 0;
    const now = new Date(refNow);
    const PERIOD_DEFAULT = {
      \u51CC\u6668: [1, 0],
      \u534A\u591C: [0, 30],
      \u6DF1\u591C: [23, 0],
      \u6E05\u6668: [7, 0],
      \u4E00\u5927\u65E9: [7, 30],
      \u65E9\u4E0A: [8, 0],
      \u65E9\u6668: [8, 0],
      \u4ECA\u65E9: [8, 0],
      \u4ECA\u6668: [8, 0],
      \u6628\u65E9: [8, 0],
      \u65E9\u996D: [8, 0],
      \u65E9\u9910: [8, 0],
      \u4E0A\u5348: [10, 0],
      \u4E2D\u5348: [12, 0],
      \u664C\u5348: [12, 0],
      \u4ECA\u5348: [12, 0],
      \u5348\u996D: [12, 0],
      \u5348\u9910: [12, 0],
      \u4E0B\u5348: [15, 0],
      \u508D\u665A: [18, 0],
      \u9EC4\u660F: [18, 0],
      \u665A\u4E0A: [19, 30],
      \u665A\u95F4: [19, 30],
      \u591C\u91CC: [21, 0],
      \u4ECA\u665A: [19, 30],
      \u6628\u665A: [19, 30],
      \u6628\u591C: [21, 0],
      \u524D\u665A: [19, 30],
      \u665A\u996D: [19, 0],
      \u665A\u9910: [19, 0],
      \u591C\u5BB5: [22, 0],
      \u5BB5\u591C: [22, 0]
    };
    const WEEKDAY_MAP = {
      \u65E5: 0,
      \u5929: 0,
      \u4E00: 1,
      \u4E8C: 2,
      \u4E09: 3,
      \u56DB: 4,
      \u4E94: 5,
      \u516D: 6
    };
    const re = /(?:(上个?月|\d{1,2}月)(\d{1,2})[日号]|(上周|上个周|上礼拜|上个礼拜|这周|本周|这礼拜|本礼拜|周|星期|礼拜)([一二三四五六日天])|(大前天|前天|前晚|昨天|昨日|昨晚|昨早|昨夜|今天|今日|今早|今晨|今午|今晚))?\s*(凌晨|半夜|深夜|清晨|一大早|早上|早晨|上午|中午|晌午|下午|傍晚|黄昏|晚上|晚间|夜里)?\s*(?:(\d{1,2}|[零〇一二两三四五六七八九十]{1,3})\s*(?:点(?:(半|一刻|三刻|整)|([零〇一二三四五六七八九十\d]{1,3})分|((?:[0-5]\d|零[一二三四五六七八九]|十[一二三四五六七八九]?|[二三四五]十[一二三四五六七八九]?))(?![零〇一二三四五六七八九十\d块元毛角]))?|:([0-5]\d)|\.([0-5]\d)(?![\d块元毛角万千百])))?/;
    const scanRe = new RegExp(re.source, "g");
    let bestMatch;
    let bestScore = -1;
    let m;
    while ((m = scanRe.exec(s)) !== null) {
      if (!m[0]) {
        scanRe.lastIndex += 1;
        continue;
      }
      const monthTok = m[1];
      const mdayTok = m[2];
      const weekPrefix = m[3];
      const weekDayChar = m[4];
      const dayTok = m[5];
      const perTok = m[6];
      const hourTok = m[7];
      const minWord = m[8];
      const minZhExplicit = m[9];
      const minZhBare = m[10];
      const minColon = m[11];
      const minDot = m[12];
      const beforeChar = m.index > 0 ? s[m.index - 1] : "";
      const afterChar = (_a = s[m.index + m[0].length]) != null ? _a : "";
      if (weekPrefix && (weekPrefix === "\u5468" || weekPrefix === "\u661F\u671F" || weekPrefix === "\u793C\u62DC") && /[每下]/.test(beforeChar)) {
        continue;
      }
      const hasDatePrefix = !!(monthTok || weekPrefix || dayTok);
      const hasDayOrPeriod = hasDatePrefix || !!perTok;
      if (!hasDayOrPeriod && /[块元毛角]/.test(afterChar)) continue;
      let hasValidClock = false;
      if (hourTok !== void 0) {
        const parsedH = parseSpokenSmallInt(hourTok);
        const hourOk = parsedH !== void 0 && parsedH >= 0 && parsedH <= 23;
        if (!hourOk) {
          if (!hasDayOrPeriod) continue;
        } else if (minDot !== void 0) {
          const prefixBeforeHour = s.slice(
            Math.max(0, m.index),
            m.index + m[0].lastIndexOf(hourTok)
          );
          const charBeforeHour = prefixBeforeHour.trim().slice(-1) || beforeChar;
          const looksMoneyPrefix = /[¥￥+\-*/=花付买卖赚收转共]/.test(charBeforeHour);
          if (!looksMoneyPrefix && !/[块元毛角万千百]/.test(afterChar)) {
            if (hasDayOrPeriod) {
              hasValidClock = true;
            } else {
              const restOutside = s.slice(0, m.index) + " " + s.slice(m.index + m[0].length);
              const hasOtherAmount = /\d+(?:\.\d{1,2})?/.test(restOutside) || /[零〇一壹二两三四五六七八九十百千万]+[块元毛角]/.test(restOutside);
              if (hasOtherAmount && /[\u4e00-\u9fa5]/.test(afterChar) && !/[块元毛角万千百]/.test(afterChar)) {
                hasValidClock = true;
              }
            }
          }
        } else if (minWord !== void 0 || minColon !== void 0 || minZhExplicit !== void 0 || minZhBare !== void 0) {
          hasValidClock = true;
        } else if (hasDayOrPeriod && m[0].includes("\u70B9")) {
          hasValidClock = true;
        }
      }
      if (!hasDayOrPeriod && !hasValidClock) continue;
      const isAfternoonTeaOnly = m[0].trim() === "\u4E0B\u5348" && s.slice(m.index, m.index + 3) === "\u4E0B\u5348\u8336";
      const score = (hasValidClock ? 100 : 0) + (hasDatePrefix ? 40 : 0) + (perTok ? 20 : 0) + m[0].trim().length - (isAfternoonTeaOnly ? 50 : 0);
      if (score > bestScore) {
        bestScore = score;
        bestMatch = m;
      }
    }
    if (bestMatch) {
      const full = bestMatch[0];
      const monthTok = bestMatch[1];
      const mdayTok = bestMatch[2];
      const weekPrefix = bestMatch[3];
      const weekDayChar = bestMatch[4];
      const dayTok = bestMatch[5];
      const perTok = bestMatch[6];
      const hourTok = bestMatch[7];
      const minWord = bestMatch[8];
      const minZh = (_b = bestMatch[9]) != null ? _b : bestMatch[10];
      const minColon = bestMatch[11];
      const minDot = bestMatch[12];
      let targetYear = now.getFullYear();
      let targetMonth = now.getMonth() + 1;
      let targetDay = now.getDate();
      let isPastDay = false;
      let hasNumericDate = false;
      if (monthTok && mdayTok) {
        let mo;
        if (monthTok === "\u4E0A\u4E2A\u6708" || monthTok === "\u4E0A\u6708") {
          mo = targetMonth - 1;
          if (mo < 1) {
            mo = 12;
            targetYear -= 1;
          }
        } else {
          mo = Number(monthTok.replace("\u6708", ""));
        }
        const da = Number(mdayTok);
        let candidate = buildValidatedDate(targetYear, mo, da, 12, 0, 0);
        if (monthTok !== "\u4E0A\u4E2A\u6708" && monthTok !== "\u4E0A\u6708" && candidate && candidate - now.getTime() > 7 * 24 * 60 * 60 * 1e3) {
          candidate = (_c = buildValidatedDate(targetYear - 1, mo, da, 12, 0, 0)) != null ? _c : candidate;
          targetYear -= 1;
        }
        if (!candidate) return void 0;
        targetMonth = mo;
        targetDay = da;
        hasNumericDate = true;
        const candDay = new Date(targetYear, targetMonth - 1, targetDay).getTime();
        const todayDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        isPastDay = candDay < todayDay;
      } else if (weekPrefix && weekDayChar && WEEKDAY_MAP[weekDayChar] !== void 0) {
        const targetDow = WEEKDAY_MAP[weekDayChar];
        const todayDow = now.getDay();
        const todayMonIdx = (todayDow + 6) % 7;
        const targetMonIdx = (targetDow + 6) % 7;
        let deltaDays = targetMonIdx - todayMonIdx;
        if (weekPrefix.startsWith("\u4E0A")) {
          deltaDays -= 7;
        } else if (deltaDays > 0) {
          deltaDays -= 7;
        }
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + deltaDays);
        targetYear = d.getFullYear();
        targetMonth = d.getMonth() + 1;
        targetDay = d.getDate();
        isPastDay = deltaDays < 0;
      } else {
        let backDays = 0;
        if (dayTok === "\u5927\u524D\u5929") backDays = 3;
        else if (dayTok === "\u524D\u5929" || dayTok === "\u524D\u665A") backDays = 2;
        else if (dayTok === "\u6628\u5929" || dayTok === "\u6628\u65E5" || dayTok === "\u6628\u665A" || dayTok === "\u6628\u65E9" || dayTok === "\u6628\u591C") {
          backDays = 1;
        }
        if (backDays > 0) {
          const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - backDays);
          targetYear = d.getFullYear();
          targetMonth = d.getMonth() + 1;
          targetDay = d.getDate();
          isPastDay = true;
        }
      }
      const effectivePeriod = perTok != null ? perTok : dayTok === "\u4ECA\u65E9" || dayTok === "\u4ECA\u6668" || dayTok === "\u6628\u65E9" ? "\u65E9\u4E0A" : dayTok === "\u4ECA\u5348" ? "\u4E2D\u5348" : dayTok === "\u4ECA\u665A" || dayTok === "\u6628\u665A" || dayTok === "\u524D\u665A" ? "\u665A\u4E0A" : dayTok === "\u6628\u591C" ? "\u591C\u91CC" : void 0;
      let hour;
      let minute = 0;
      let hasExplicitClock = false;
      let clockSpan;
      const hasClockSep = full.includes("\u70B9") || full.includes(":") || minDot !== void 0;
      if (hourTok !== void 0 && hasClockSep) {
        const parsedH = parseSpokenSmallInt(hourTok);
        if (parsedH !== void 0 && parsedH >= 0 && parsedH <= 23) {
          hour = parsedH;
          hasExplicitClock = true;
          if (minColon !== void 0) minute = Number(minColon);
          else if (minDot !== void 0) minute = Number(minDot);
          else if (minWord === "\u534A") minute = 30;
          else if (minWord === "\u4E00\u523B") minute = 15;
          else if (minWord === "\u4E09\u523B") minute = 45;
          else if (minZh !== void 0) {
            const pm = parseSpokenSmallInt(minZh);
            if (pm !== void 0 && pm >= 0 && pm <= 59) minute = pm;
          }
          if ((effectivePeriod === "\u4E0B\u5348" || effectivePeriod === "\u508D\u665A" || effectivePeriod === "\u9EC4\u660F" || effectivePeriod === "\u665A\u4E0A" || effectivePeriod === "\u665A\u95F4" || effectivePeriod === "\u591C\u91CC") && hour < 12) {
            hour += 12;
          } else if ((effectivePeriod === "\u665A\u4E0A" || effectivePeriod === "\u665A\u95F4" || effectivePeriod === "\u591C\u91CC") && hour === 12 && minute === 0) {
            hour = 23;
            minute = 59;
          } else if (effectivePeriod === "\u4E2D\u5348" && hour >= 1 && hour <= 4) {
            hour += 12;
          } else if ((effectivePeriod === "\u51CC\u6668" || effectivePeriod === "\u534A\u591C") && hour === 12) {
            hour = 0;
          } else if (!effectivePeriod && minColon === void 0 && hour >= 1 && hour <= 6 && (isPastDay || now.getHours() >= 7)) {
            hour += 12;
          }
          const datePrefixLen = (monthTok && mdayTok ? monthTok.length + mdayTok.length + 1 : 0) + ((_d = weekPrefix == null ? void 0 : weekPrefix.length) != null ? _d : 0) + ((_e = weekDayChar == null ? void 0 : weekDayChar.length) != null ? _e : 0) + ((_f = dayTok == null ? void 0 : dayTok.length) != null ? _f : 0) + ((_g = perTok == null ? void 0 : perTok.length) != null ? _g : 0);
          const hIdx = full.indexOf(hourTok, datePrefixLen);
          if (hIdx >= 0) {
            clockSpan = [bestMatch.index + (hasNumericDate ? 0 : hIdx), bestMatch.index + full.length];
          }
        }
      }
      if (!clockSpan && hasNumericDate) {
        clockSpan = [bestMatch.index, bestMatch.index + full.length];
      }
      if (hour === void 0) {
        if (effectivePeriod && PERIOD_DEFAULT[effectivePeriod]) {
          [hour, minute] = PERIOD_DEFAULT[effectivePeriod];
        } else {
          if (!isPastDay && !hasNumericDate && !weekPrefix) return void 0;
          hour = 12;
          minute = 0;
        }
      }
      let ts = buildValidatedDate(targetYear, targetMonth, targetDay, hour, minute, 0);
      if (!ts) return void 0;
      if (!isPastDay && !hasExplicitClock && ts > refNow) {
        ts = refNow;
      }
      const isAfternoonTea = full.trim() === "\u4E0B\u5348" && s.slice(bestMatch.index, bestMatch.index + 3) === "\u4E0B\u5348\u8336";
      return {
        date: ts,
        matched: full.trim(),
        stripSpan: isAfternoonTea ? void 0 : [bestMatch.index, bestMatch.index + full.length],
        clockSpan,
        label: formatRelativeDateTimeLabel(ts, refNow)
      };
    }
    const mealM = s.match(/(早饭|早餐|午饭|午餐|晚饭|晚餐|夜宵|宵夜)/);
    if (mealM) {
      const [mh, mm] = PERIOD_DEFAULT[mealM[1]];
      let ts = buildValidatedDate(now.getFullYear(), now.getMonth() + 1, now.getDate(), mh, mm, 0);
      if (!ts) return void 0;
      if (ts > refNow) ts = refNow;
      return {
        date: ts,
        matched: mealM[1],
        label: formatRelativeDateTimeLabel(ts, refNow)
      };
    }
    return void 0;
  }
  var MONEY_CN_DIGITS = {
    \u96F6: 0,
    "\u3007": 0,
    \u4E00: 1,
    \u58F9: 1,
    \u4E8C: 2,
    \u4E24: 2,
    \u8D30: 2,
    \u4E09: 3,
    \u53C1: 3,
    \u56DB: 4,
    \u8086: 4,
    \u4E94: 5,
    \u4F0D: 5,
    \u516D: 6,
    \u9646: 6,
    \u4E03: 7,
    \u67D2: 7,
    \u516B: 8,
    \u634C: 8,
    \u4E5D: 9,
    \u7396: 9
  };
  var MONEY_CN_UNITS = {
    \u5341: 10,
    \u62FE: 10,
    \u767E: 100,
    \u4F70: 100,
    \u5343: 1e3,
    \u4EDF: 1e3
  };
  function parseChineseMoneyInt(token) {
    const s = (token != null ? token : "").trim();
    if (!s) return void 0;
    if (/^\d+$/.test(s)) return Number(s);
    if (s.includes("\u4E07")) {
      const [hi, lo = ""] = s.split("\u4E07");
      const hiVal = hi ? parseChineseMoneyInt(hi) : 1;
      if (hiVal === void 0) return void 0;
      if (!lo) return hiVal * 1e4;
      if (lo.length === 1 && MONEY_CN_DIGITS[lo] !== void 0 && MONEY_CN_DIGITS[lo] > 0) {
        return hiVal * 1e4 + MONEY_CN_DIGITS[lo] * 1e3;
      }
      const loClean = lo.replace(/^[零〇]/, "");
      const loVal = loClean ? parseChineseMoneyInt(loClean) : 0;
      if (loVal === void 0) return void 0;
      return hiVal * 1e4 + loVal;
    }
    const abbr = s.match(
      /^([一壹二两贰三叁四肆五伍六陆七柒八捌九玖])([百佰千仟])([一壹二两三四五六七八九])$/
    );
    if (abbr) {
      const head = MONEY_CN_DIGITS[abbr[1]];
      const unit = MONEY_CN_UNITS[abbr[2]];
      const tail = MONEY_CN_DIGITS[abbr[3]];
      if (head !== void 0 && unit && tail !== void 0) {
        return head * unit + tail * (unit / 10);
      }
    }
    let total = 0;
    let num = 0;
    let hasAny = false;
    for (const ch of s) {
      if (MONEY_CN_DIGITS[ch] !== void 0) {
        num = MONEY_CN_DIGITS[ch];
        hasAny = true;
      } else if (MONEY_CN_UNITS[ch] !== void 0) {
        const u = MONEY_CN_UNITS[ch];
        if (num === 0 && u === 10 && total === 0) num = 1;
        total += num * u;
        num = 0;
        hasAny = true;
      } else {
        return void 0;
      }
    }
    return hasAny ? total + num : void 0;
  }
  function parseChineseMoneyFloat(token) {
    const s = (token != null ? token : "").trim();
    if (!s) return void 0;
    if (/^\d+(?:\.\d{1,2})?$/.test(s)) return Number(s);
    if (s.includes("\u70B9")) {
      const [intPart, decPart = ""] = s.split("\u70B9");
      const intVal = intPart ? parseChineseMoneyInt(intPart) : 0;
      if (intVal === void 0) return void 0;
      const decDigits = [...decPart].slice(0, 2).map((c) => MONEY_CN_DIGITS[c] !== void 0 ? String(MONEY_CN_DIGITS[c]) : /\d/.test(c) ? c : "").join("");
      if (!decDigits) return intVal;
      return Number(`${intVal}.${decDigits}`);
    }
    return parseChineseMoneyInt(s);
  }
  function extractSpokenChineseMoney(text) {
    var _a, _b, _c, _d;
    if (!text) return void 0;
    let masked = text;
    const PROTECTED = [
      "\u4E00\u5361\u901A",
      "\u4E07\u8FBE\u5E7F\u573A",
      "\u4E07\u8FBE",
      "\u4E07\u8C61\u57CE",
      "\u767E\u76DB",
      "\u767E\u679C\u56ED",
      "\u5168\u5BB6",
      "\u5168\u5B63",
      "\u5343\u95EE",
      "\u4E03\u5929",
      "\u4E03\u5341\u4E00",
      "\u96F6\u94B1\u901A",
      "\u96F6\u94B1",
      "\u5341\u91CC",
      "\u4E00\u70B9\u70B9",
      "\u4E00\u9E23",
      "\u4E09\u53EA\u677E\u9F20",
      "\u4E94\u82B3\u658B",
      "\u516B\u5408\u91CC",
      "\u4E5D\u6BDB\u4E5D",
      "\u5341\u5206",
      "\u4E00\u534A",
      "\u4E00\u4E0B",
      "\u4E00\u8D77",
      "\u4E00\u76F4",
      "\u4E00\u822C",
      "\u4E00\u5171"
    ];
    for (const w of PROTECTED) {
      if (masked.includes(w)) {
        masked = masked.split(w).join(" ".repeat(w.length));
      }
    }
    const CN_NUM = "[\u96F6\u3007\u4E00\u58F9\u4E8C\u4E24\u8D30\u4E09\u53C1\u56DB\u8086\u4E94\u4F0D\u516D\u9646\u4E03\u67D2\u516B\u634C\u4E5D\u7396\u5341\u62FE\u767E\u4F70\u5343\u4EDF\u4E07\u70B9\\d]+";
    const yuanJiaoRe = new RegExp(
      `(${CN_NUM})(?:\u5757\u94B1|\u5757|\u5143)(?:([\u96F6\u3007]?[\u4E00\u4E8C\u4E09\u56DB\u4E94\u516D\u4E03\u516B\u4E5D\\d])(?:[\u6BDB\u89D2])?|([\u4E00\u4E8C\u4E09\u56DB\u4E94\u516D\u4E03\u516B\u4E5D\\d])\u5206)(?:([\u96F6\u3007\u4E00\u4E8C\u4E09\u56DB\u4E94\u516D\u4E03\u516B\u4E5D\\d])\u5206?)?`,
      "g"
    );
    const m1 = yuanJiaoRe.exec(masked);
    if (m1) {
      const yuan = parseChineseMoneyFloat(m1[1]);
      if (yuan !== void 0) {
        let cents = 0;
        if (m1[2]) {
          const clean = m1[2].replace(/^[零〇]/, "");
          const d = (_a = MONEY_CN_DIGITS[clean]) != null ? _a : /^\d$/.test(clean) ? Number(clean) : 0;
          cents += m1[2].startsWith("\u96F6") || m1[2].startsWith("\u3007") ? d : d * 10;
        }
        if (m1[3]) {
          cents += (_b = MONEY_CN_DIGITS[m1[3]]) != null ? _b : /^\d$/.test(m1[3]) ? Number(m1[3]) : 0;
        }
        if (m1[4]) {
          const clean = m1[4].replace(/^[零〇]/, "");
          cents += (_c = MONEY_CN_DIGITS[clean]) != null ? _c : /^\d$/.test(clean) ? Number(clean) : 0;
        }
        const val = Math.round((yuan + cents / 100) * 100) / 100;
        if (val > 0 && val <= 1e7) {
          return { amount: val, range: [m1.index, m1.index + m1[0].length] };
        }
      }
    }
    const yuanRe = new RegExp(`(${CN_NUM})(?:\u5757\u94B1|\u5757|\u5143)`, "g");
    const m2 = yuanRe.exec(masked);
    if (m2) {
      const val = parseChineseMoneyFloat(m2[1]);
      if (val !== void 0 && val > 0 && val <= 1e7) {
        return { amount: Math.round(val * 100) / 100, range: [m2.index, m2.index + m2[0].length] };
      }
    }
    const jiaoRe = /([一二三四五六七八九\d])(?:毛|角)(?:钱)?/g;
    const m3 = jiaoRe.exec(masked);
    if (m3) {
      const d = (_d = MONEY_CN_DIGITS[m3[1]]) != null ? _d : /^\d$/.test(m3[1]) ? Number(m3[1]) : void 0;
      if (d !== void 0 && d > 0) {
        return { amount: Math.round(d * 10) / 100, range: [m3.index, m3.index + m3[0].length] };
      }
    }
    const verbRe = /(?:花了|花|付了|付|消费|支出|收入|赚了|赚到|赚|挣了|挣到|发了|工资|收到|收了|收|卖出|卖了|卖掉|卖给|卖|买入|买进|买了|买|出掉|出了|退了|退回|报销|打车|转了|转账|给了|给|共|一共)\s*([零〇一壹二两贰三叁四肆五伍六陆七柒八捌九玖十拾百佰千仟万点]+)(?![个杯瓶碗份张本件只斤包盒条根双套台辆次趟天岁号楼层排座])/g;
    let m4;
    while ((m4 = verbRe.exec(masked)) !== null) {
      const nRaw = m4[1];
      if ([...nRaw].length < 2 && !/十/.test(nRaw)) continue;
      const val = parseChineseMoneyFloat(nRaw);
      if (val !== void 0 && val > 0 && val <= 1e7) {
        const start = m4.index + m4[0].lastIndexOf(nRaw);
        return { amount: Math.round(val * 100) / 100, range: [start, start + nRaw.length] };
      }
    }
    const bareRe = /([零〇一壹二两贰三叁四肆五伍六陆七柒八捌九玖]*[十拾百佰千仟万][零〇一壹二两贰三叁四肆五伍六陆七柒八捌九玖十拾百佰千仟万点]*)(?![个杯瓶碗份张本件只斤包盒条根双套台辆次趟天岁号楼层排座])/g;
    let lastBare;
    let m5;
    while ((m5 = bareRe.exec(masked)) !== null) {
      const val = parseChineseMoneyFloat(m5[1]);
      if (val !== void 0 && val > 0 && val <= 1e7) {
        lastBare = { amount: Math.round(val * 100) / 100, range: [m5.index, m5.index + m5[0].length] };
      }
    }
    return lastBare;
  }
  function extractSpokenScaleMoney(text) {
    if (!text) return void 0;
    let masked = text;
    const PROTECTED = [
      "\u4E07\u8FBE\u5E7F\u573A",
      "\u4E07\u8FBE",
      "\u4E07\u8C61\u57CE",
      "\u767E\u76DB",
      "\u767E\u679C\u56ED",
      "\u5343\u95EE",
      "\u4E07\u79D1",
      "\u767E\u8349\u5473",
      "\u767E\u4E8B"
    ];
    for (const w of PROTECTED) {
      if (masked.includes(w)) {
        masked = masked.split(w).join(" ".repeat(w.length));
      }
    }
    const TECH_AFTER = /^\s*(?:的\s*)?(?:屏|电视|显示器|画质|像素|视频|电影|快充|充电|充|瓦|功率|灯泡|电源|适配器|镜头|风扇|音箱|空调|米|公里|步|字)/;
    const kwRe = /(?<![A-Za-z0-9.])(\d{1,3}(?:\.\d{1,2})?)([kKwW])(\d)?(?![A-Za-z0-9])/g;
    let mk;
    while ((mk = kwRe.exec(masked)) !== null) {
      const after = masked.slice(mk.index + mk[0].length);
      if (TECH_AFTER.test(after)) continue;
      const base = Number(mk[1]);
      const unit = mk[2].toLowerCase();
      const tail = mk[3] ? Number(mk[3]) : void 0;
      if (!Number.isFinite(base) || base <= 0) continue;
      if (tail !== void 0 && mk[1].includes(".")) continue;
      if (unit === "w" && base >= 20 && !mk[1].includes(".") && tail === void 0) {
        if (!/工资|奖金|年终奖|收入|存款|首付|买房|买车|赚|挣|转|发|收|还|花|付|卖|进账|到账/.test(masked)) {
          continue;
        }
      }
      const mult = unit === "w" ? 1e4 : 1e3;
      const val = tail !== void 0 ? base * mult + tail * (mult / 10) : Math.round(base * mult * 100) / 100;
      if (val > 0 && val <= 1e7) {
        return { amount: val, range: [mk.index, mk.index + mk[0].length] };
      }
    }
    const zhUnitRe = /(?<![\d.])(\d{1,4}(?:\.\d{1,2})?)(万|千|百)(\d)?(?![\d个杯瓶碗份张本件只斤包盒条根双套台辆次趟天岁号楼层排座人折米])/g;
    let mz;
    while ((mz = zhUnitRe.exec(masked)) !== null) {
      const base = Number(mz[1]);
      const unit = mz[2];
      const tail = mz[3] ? Number(mz[3]) : void 0;
      if (!Number.isFinite(base) || base <= 0) continue;
      if (tail !== void 0 && mz[1].includes(".")) continue;
      const mult = unit === "\u4E07" ? 1e4 : unit === "\u5343" ? 1e3 : 100;
      const val = tail !== void 0 ? base * mult + tail * (mult / 10) : Math.round(base * mult * 100) / 100;
      if (val > 0 && val <= 1e7) {
        return { amount: val, range: [mz.index, mz.index + mz[0].length] };
      }
    }
    return void 0;
  }
  function getParseRuleSpecificity(r) {
    var _a, _b;
    const trig = ((_a = r.trigger) != null ? _a : "").trim();
    const pat = ((_b = r.pattern) != null ? _b : "").trim();
    let score = 0;
    if (trig) {
      score += 100;
      const trigAnds = trig.split("|").reduce((max, b) => Math.max(max, b.split("&").filter((x) => x.trim()).length), 0);
      score += trigAnds * 20 + Math.min(trig.length, 24);
    }
    if (pat && pat !== "*") {
      const patAnds = pat.split("|").reduce((max, b) => Math.max(max, b.split("&").filter((x) => x.trim()).length), 0);
      score += patAnds * 10 + Math.min(pat.length, 20);
    }
    return score;
  }
  function applyPreParseRules(input, parseRules = []) {
    var _a, _b, _c, _d;
    const active = parseRules.filter((r) => r.enabled && !isUnsafeParseRule(r)).sort((a, b) => getParseRuleSpecificity(b) - getParseRuleSpecificity(a));
    if (active.length === 0 || !input) {
      return { cleanedInput: input, matchedIds: [], hitCountById: {} };
    }
    let lines = input.split("\n");
    const matchedSet = /* @__PURE__ */ new Set();
    const hitCountById = {};
    let directionOverride;
    for (const r of active) {
      if (!matchesTokens(input, r.trigger)) continue;
      if (r.kind === "noise_line" && r.pattern.trim()) {
        const nextLines = lines.filter((l) => !matchesTokens(l, r.pattern));
        if (nextLines.length < lines.length && nextLines.some((l) => l.trim().length > 0)) {
          lines = nextLines;
          matchedSet.add(r.id);
          hitCountById[r.id] = ((_a = hitCountById[r.id]) != null ? _a : 0) + 1;
        }
      } else if (r.kind === "amount_extract" && r.replacement === "exclude" && r.pattern.trim()) {
        let changed = false;
        lines = lines.map((l) => {
          if (!matchesTokens(l, r.pattern)) return l;
          const stripped = l.replace(/\d[\d,]*(?:[.,]\d{1,2})?/g, "").trim();
          changed = true;
          return stripped;
        });
        if (changed) {
          matchedSet.add(r.id);
          hitCountById[r.id] = ((_b = hitCountById[r.id]) != null ? _b : 0) + 1;
        }
      } else if (!directionOverride && r.kind === "direction_hint" && r.pattern.trim() && matchesTokens(input, r.pattern)) {
        const dir = (_c = r.replacement) == null ? void 0 : _c.trim();
        if (dir === "expense" || dir === "income" || dir === "transfer") {
          directionOverride = dir;
          matchedSet.add(r.id);
          hitCountById[r.id] = ((_d = hitCountById[r.id]) != null ? _d : 0) + 1;
        }
      }
    }
    return {
      cleanedInput: lines.join("\n"),
      matchedIds: [...matchedSet],
      hitCountById,
      directionOverride
    };
  }
  var POST_STAGE_ORDER = {
    direction_hint: 0,
    amount_extract: 1,
    account_alias: 2,
    time_extract: 3,
    merchant_extract: 4,
    merchant_normalize: 5,
    noise_line: 99
  };
  function hasUnclosedOpenParen(s) {
    var _a, _b, _c, _d;
    return ((_b = (_a = s.match(/[（(]/g)) == null ? void 0 : _a.length) != null ? _b : 0) > ((_d = (_c = s.match(/[）)]/g)) == null ? void 0 : _c.length) != null ? _d : 0);
  }
  function isShortClosingParenFrag(s) {
    return s.length <= 8 && /[）)]/.test(s) && !/[（(]/.test(s);
  }
  function cleanExtractedMerchantValue(raw) {
    return (raw != null ? raw : "").replace(/^[：:\s]+/, "").replace(/[>＞\s]+$/, "").replace(/\s*[（(][^）)]*(?:无感支付|免密支付|扫码支付|在线支付|自动扣款|快捷支付)[）)]\s*$/, "").replace(/\s*[（(](?:无感支|免密支|扫码支|在线支)\s*$/, "").replace(/\s*[-—·]\s*(?:免密扣款|免密支付|自动扣款|自动扣费|快捷支付)\s*$/, "").trim();
  }
  function applyPostParseRules(result, originalText, accounts, parseRules = [], preMatchedIds = []) {
    var _a, _b, _c, _d, _e, _f, _g;
    const active = parseRules.filter((r) => r.enabled && !isUnsafeParseRule(r)).sort(
      (a, b) => {
        var _a2, _b2;
        return ((_a2 = POST_STAGE_ORDER[a.kind]) != null ? _a2 : 50) - ((_b2 = POST_STAGE_ORDER[b.kind]) != null ? _b2 : 50) || getParseRuleSpecificity(a) - getParseRuleSpecificity(b);
      }
    );
    const matched = new Set(preMatchedIds);
    if (active.length === 0) return [...matched];
    const lines = originalText.split("\n").map((l) => l.trim()).filter(Boolean);
    const preMatchedDirection = active.some(
      (r) => r.kind === "direction_hint" && matched.has(r.id)
    );
    for (const r of active) {
      if (!matchesTokens(originalText, r.trigger)) continue;
      if (r.kind === "direction_hint" && matchesTokens(originalText, r.pattern)) {
        if (preMatchedDirection) continue;
        const dir = (_a = r.replacement) == null ? void 0 : _a.trim();
        if (dir === "expense" || dir === "income" || dir === "transfer") {
          result.direction = dir;
          matched.add(r.id);
        }
      } else if (r.kind === "amount_extract" && r.replacement !== "exclude" && r.pattern.trim()) {
        let picked;
        for (let i = 0; i < lines.length; i++) {
          if (!matchesTokens(lines[i], r.pattern)) continue;
          picked = parseMoneyFromLine(lines[i]);
          if (!picked && i + 1 < lines.length) {
            picked = parseMoneyFromLine(lines[i + 1]);
          }
          if (picked) break;
        }
        if (picked && picked > 0) {
          result.amount = picked;
          matched.add(r.id);
        }
      } else if (r.kind === "merchant_extract" && r.pattern.trim()) {
        const orBranches = r.pattern.split("|").map((p) => p.trim()).filter(Boolean);
        let extracted;
        for (let i = 0; i < lines.length && !extracted; i++) {
          const line = lines[i];
          const lowerLine = line.toLowerCase();
          const colonIdx = line.search(/[:：]/);
          for (const branch of orBranches) {
            if (!matchesTokens(line, branch)) continue;
            const andTerms = branch.split("&").map((t) => t.trim()).filter(Boolean);
            const anchor = (_b = andTerms[andTerms.length - 1]) != null ? _b : branch;
            const idx = lowerLine.indexOf(anchor.toLowerCase());
            if (idx < 0) continue;
            const after = line.slice(idx + anchor.length).replace(/^[\s:：]+/, "").replace(/[>＞\s]+$/, "").trim();
            const inValueSide = colonIdx >= 0 && idx > colonIdx;
            if (r.replacement === "next_line") {
              if (!inValueSide && i + 1 < lines.length) {
                let v = lines[i + 1];
                if (hasUnclosedOpenParen(v) && i + 2 < lines.length && isShortClosingParenFrag(lines[i + 2])) {
                  v = v + lines[i + 2];
                }
                extracted = cleanExtractedMerchantValue(v);
              }
            } else if (r.replacement === "prev_line") {
              if (!inValueSide && i > 0) {
                let v = lines[i - 1];
                if (hasUnclosedOpenParen(v) && after && isShortClosingParenFrag(after)) {
                  v = v + after;
                }
                extracted = cleanExtractedMerchantValue(v);
              }
            } else if (after.length >= 2 || after.length >= 1 && isShortClosingParenFrag(after) && i > 0 && hasUnclosedOpenParen(lines[i - 1])) {
              let v = after;
              if (isShortClosingParenFrag(v) && i > 0 && hasUnclosedOpenParen(lines[i - 1])) {
                v = lines[i - 1] + v;
              } else if (hasUnclosedOpenParen(v) && i + 1 < lines.length && isShortClosingParenFrag(lines[i + 1])) {
                v = v + lines[i + 1];
              }
              extracted = cleanExtractedMerchantValue(v);
            } else if (!inValueSide && idx === 0 && i + 1 < lines.length) {
              let v = lines[i + 1];
              if (isShortClosingParenFrag(v) && i > 0 && hasUnclosedOpenParen(lines[i - 1])) {
                v = lines[i - 1] + v;
              } else if (hasUnclosedOpenParen(v) && i + 2 < lines.length && isShortClosingParenFrag(lines[i + 2])) {
                v = v + lines[i + 2];
              }
              extracted = cleanExtractedMerchantValue(v);
            }
            if (extracted && extracted.length >= 2) break;
          }
        }
        if (extracted && extracted.length >= 2) {
          result.merchant = extracted.slice(0, 32).trim();
          matched.add(r.id);
        }
      } else if (r.kind === "merchant_normalize" && r.pattern.trim()) {
        const repRaw = ((_c = r.replacement) != null ? _c : "").trim();
        const rep = repRaw === "strip" ? "" : repRaw;
        if (r.pattern.trim() === "*") {
          if (rep && result.merchant) {
            result.merchant = rep;
            matched.add(r.id);
          }
        } else if (matchesTokens(result.merchant, r.pattern) || !!r.trigger && matchesTokens(originalText, r.pattern)) {
          if (rep) {
            result.merchant = rep;
            matched.add(r.id);
          } else {
            const parts = r.pattern.split("|").map((x) => x.trim()).filter(Boolean);
            let nextName = result.merchant;
            for (const p of parts) {
              if (nextName.includes(p)) nextName = nextName.split(p).join(" ");
            }
            nextName = nextName.replace(/\s+/g, " ").trim();
            if (nextName.length >= 2 && nextName !== result.merchant) {
              result.merchant = nextName;
              matched.add(r.id);
            }
          }
        }
      } else if (r.kind === "account_alias" && r.pattern.trim() && ((_d = r.replacement) == null ? void 0 : _d.trim())) {
        const ctx = `${originalText} ${(_e = result.payText) != null ? _e : ""}`;
        if (matchesTokens(ctx, r.pattern)) {
          const targetName = r.replacement.trim();
          const isCredit = (a) => a.cardType === "credit" || a.kind === "liability" || /信用卡/.test(a.name);
          const wantCredit = /信用卡/.test(targetName) || /信用卡/.test(r.pattern);
          const wantDebit = /储蓄卡|借记卡/.test(targetName) || /储蓄卡|借记卡/.test(r.pattern);
          const targetBankKey = normalizeBankKey(targetName);
          const matchesTarget = (a) => {
            if (a.name === targetName) return true;
            if (a.name.includes(targetName) || targetName.includes(a.name)) return true;
            if (targetBankKey && (a.group === "bank" || !!a.bankId || /银行|储蓄卡|借记卡|信用卡/.test(a.name)) && normalizeBankKey(a.name) === targetBankKey) {
              return true;
            }
            return false;
          };
          const found = (_g = (_f = accounts.find(
            (a) => a.name === targetName && (!wantCredit || isCredit(a)) && (!wantDebit || !isCredit(a))
          )) != null ? _f : accounts.find(
            (a) => matchesTarget(a) && (!wantCredit || isCredit(a)) && (!wantDebit || !isCredit(a))
          )) != null ? _g : accounts.find(matchesTarget);
          if (found) {
            result.account = found;
            matched.add(r.id);
          }
        }
      } else if (r.kind === "time_extract" && r.pattern.trim()) {
        let pickedDate;
        for (let i = 0; i < lines.length && !pickedDate; i++) {
          const line = lines[i];
          if (!matchesTokens(line, r.pattern)) continue;
          if (r.replacement === "next_line") {
            if (i + 1 < lines.length) pickedDate = parseDateTimeText(lines[i + 1]);
          } else {
            pickedDate = parseDateTimeText(line);
            if (!pickedDate && i + 1 < lines.length) {
              pickedDate = parseDateTimeText(lines[i + 1]);
            }
          }
        }
        if (pickedDate) {
          result.date = pickedDate;
          matched.add(r.id);
        }
      }
    }
    const preSet = new Set(preMatchedIds);
    const orderedMatched = [
      ...preMatchedIds,
      ...parseRules.filter((r) => !preSet.has(r.id) && matched.has(r.id)).map((r) => r.id)
    ];
    return orderedMatched;
  }

  // src/parser.ts
  var STOP_WORDS = [
    "\u4E70\u4E86",
    "\u4E70",
    "\u82B1\u4E86",
    "\u82B1",
    "\u4ED8\u4E86",
    "\u4ED8",
    "\u652F\u4ED8",
    "\u6D88\u8D39",
    "\u7528\u4E86",
    "\u7528",
    "\u7684",
    "\u4E86",
    "\u5728",
    "\u7ED9",
    "\u548C",
    "\u5143",
    "\u5757",
    "\u94B1",
    "\xA5",
    "\uFFE5",
    "rmb",
    "RMB",
    "\u652F\u51FA",
    "\u82B1\u8D39",
    "\u4E00\u5171",
    "\u603B\u5171",
    "\u4ECA\u5929",
    "\u6628\u5929",
    "\u4E0A\u5348",
    "\u4E0B\u5348",
    "\u665A\u4E0A",
    "\u4E2D\u5348"
  ];
  var ACCOUNT_ALIASES = [
    ["\u5FAE\u4FE1\u96F6\u94B1\u901A", "\u96F6\u94B1\u901A"],
    ["\u96F6\u94B1\u901A", "\u96F6\u94B1\u901A"],
    ["\u5FAE\u4FE1\u96F6\u94B1\u652F\u4ED8", "\u5FAE\u4FE1\u96F6\u94B1"],
    ["\u5FAE\u4FE1\u96F6\u94B1", "\u5FAE\u4FE1\u96F6\u94B1"],
    ["\u5FAE\u4FE1\u7406\u8D22\u901A", "\u5FAE\u4FE1\u7406\u8D22\u901A"],
    ["\u7406\u8D22\u901A", "\u5FAE\u4FE1\u7406\u8D22\u901A"],
    ["\u5FAE\u4FE1\u5206\u4ED8", "\u5FAE\u4FE1\u5206\u4ED8"],
    ["\u5FAE\u4FE1\u4EB2\u5C5E\u5361", "\u5FAE\u4FE1\u4EB2\u5C5E\u5361"],
    ["\u4EB2\u5C5E\u5361", "\u5FAE\u4FE1\u4EB2\u5C5E\u5361"],
    ["\u5FAE\u4FE1\u5C0F\u91D1\u7F50", "\u5FAE\u4FE1\u5C0F\u91D1\u7F50"],
    ["\u5C0F\u91D1\u7F50", "\u5FAE\u4FE1\u5C0F\u91D1\u7F50"],
    ["\u5FAE\u4FE1\u96F6\u82B1\u94B1", "\u5FAE\u4FE1\u96F6\u82B1\u94B1"],
    ["\u5FAE\u7C92\u8D37", "\u5FAE\u7C92\u8D37"],
    // 微众银行的活期理财与银行卡
    ["\u5FAE\u4F17\u94F6\u884C\u6D3B\u671F+", "\u5FAE\u4F17\u94F6\u884C\u50A8\u84C4\u5361"],
    ["\u5FAE\u4F17\u5361", "\u5FAE\u4F17\u94F6\u884C\u50A8\u84C4\u5361"],
    ["\u6D3B\u671Fplus", "\u5FAE\u4F17\u94F6\u884C\u50A8\u84C4\u5361"],
    ["\u6D3B\u671F+", "\u5FAE\u4F17\u94F6\u884C\u50A8\u84C4\u5361"],
    ["\u6D3B\u671F +", "\u5FAE\u4F17\u94F6\u884C\u50A8\u84C4\u5361"],
    ["\u6D3B\u94B1+", "\u5FAE\u4F17\u94F6\u884C\u50A8\u84C4\u5361"],
    ["\u6D3B\u94B1 +", "\u5FAE\u4F17\u94F6\u884C\u50A8\u84C4\u5361"],
    ["\u6D3B\u671F\u76C8", "\u5FAE\u4F17\u94F6\u884C\u50A8\u84C4\u5361"],
    ["\u62DB\u5546\u94F6\u884C\u4E00\u5361\u901A", "\u62DB\u5546\u94F6\u884C\u50A8\u84C4\u5361"],
    ["\u62DB\u884C\u4E00\u5361\u901A", "\u62DB\u5546\u94F6\u884C\u50A8\u84C4\u5361"],
    ["\u4E00\u5361\u901A", "\u62DB\u5546\u94F6\u884C\u50A8\u84C4\u5361"],
    ["\u671D\u671D\u5B9D", "\u671D\u671D\u5B9D"],
    ["\u652F\u4ED8\u5B9D\u4F59\u989D", "\u652F\u4ED8\u5B9D\u4F59\u989D"],
    ["\u652F\u4ED8\u5B9D\u4EB2\u60C5\u5361", "\u652F\u4ED8\u5B9D\u4EB2\u60C5\u5361"],
    ["\u6296\u97F3\u4EB2\u60C5\u5361", "\u6296\u97F3\u4EB2\u60C5\u5361"],
    ["\u4EB2\u60C5\u5361", "\u652F\u4ED8\u5B9D\u4EB2\u60C5\u5361"],
    ["\u4F59\u989D\u5B9D", "\u4F59\u989D\u5B9D"],
    ["\u4F59\u5229\u5B9D", "\u4F59\u5229\u5B9D"],
    ["\u82B1\u5457\u5206\u671F", "\u82B1\u5457"],
    ["\u82B1\u5457", "\u82B1\u5457"],
    ["\u501F\u5457", "\u501F\u5457"],
    ["\u7F51\u5546\u8D37", "\u7F51\u5546\u8D37"],
    ["\u7F8E\u56E2\u6708\u4ED8", "\u7F8E\u56E2\u6708\u4ED8"],
    ["\u7F8E\u56E2\u501F\u94B1", "\u7F8E\u56E2\u501F\u94B1"],
    ["\u7F8E\u56E2\u94B1\u5305", "\u7F8E\u56E2\u94B1\u5305"],
    ["\u7F8E\u56E2\u4F59\u989D", "\u7F8E\u56E2\u94B1\u5305"],
    ["\u4EAC\u4E1C\u5C0F\u91D1\u5E93", "\u4EAC\u4E1C\u5C0F\u91D1\u5E93"],
    ["\u4EAC\u4E1C\u767D\u6761", "\u4EAC\u4E1C\u767D\u6761"],
    ["\u767D\u6761|\u4FE1\u7528\u8D2D", "\u4EAC\u4E1C\u767D\u6761"],
    ["\u767D\u6761\u4FE1\u7528\u8D2D", "\u4EAC\u4E1C\u767D\u6761"],
    ["\u4FE1\u7528\u8D2D", "\u4EAC\u4E1C\u767D\u6761"],
    ["\u4EAC\u4E1C\u91D1\u6761", "\u4EAC\u4E1C\u91D1\u6761"],
    ["\u4EAC\u4E1C\u94B1\u5305", "\u4EAC\u4E1C\u94B1\u5305"],
    ["\u4EAC\u4E1C\u4F59\u989D", "\u4EAC\u4E1C\u94B1\u5305"],
    ["\u4EAC\u4E1C\u95EA\u4ED8", "\u4EAC\u4E1C\u95EA\u4ED8"],
    ["\u4EAC\u4E1C\u4EB2\u5BC6\u5361", "\u4EAC\u4E1C\u4EB2\u5BC6\u5361"],
    ["\u4EB2\u5BC6\u5361", "\u4EAC\u4E1C\u4EB2\u5BC6\u5361"],
    ["\u767D\u6761", "\u4EAC\u4E1C\u767D\u6761"],
    ["\u6296\u97F3\u6708\u4ED8", "\u6296\u97F3\u6708\u4ED8"],
    ["\u6296\u97F3\u94B1\u5305", "\u6296\u97F3\u94B1\u5305"],
    ["\u6296\u97F3\u652F\u4ED8", "\u6296\u97F3\u94B1\u5305"],
    ["\u6296\u97F3\u96F6\u94B1", "\u6296\u97F3\u94B1\u5305"],
    ["\u6296\u97F3\u7406\u8D22", "\u6296\u97F3\u7406\u8D22"],
    ["\u653E\u5FC3\u501F", "\u653E\u5FC3\u501F"],
    ["\u5FEB\u624B\u6708\u4ED8", "\u5FEB\u624B\u6708\u4ED8"],
    ["\u5FEB\u624B\u501F\u94B1", "\u5FEB\u624B\u501F\u94B1"],
    ["\u5FEB\u624B\u94B1\u5305", "\u5FEB\u624B\u94B1\u5305"],
    ["\u5FEB\u624B\u652F\u4ED8", "\u5FEB\u624B\u94B1\u5305"],
    ["\u5FEB\u624B\u4F59\u989D", "\u5FEB\u624B\u94B1\u5305"],
    ["QQ\u5C0F\u91D1\u5E93", "QQ\u5C0F\u91D1\u5E93"],
    ["QQ\u94B1\u5305", "QQ\u94B1\u5305"],
    ["Q\u5E01\u652F\u4ED8", "Q\u5E01"],
    ["Q\u5E01\u4F59\u989D", "Q\u5E01"],
    ["Q\u5E01", "Q\u5E01"],
    ["\u94F6\u8054\u4E91\u95EA\u4ED8", "\u4E91\u95EA\u4ED8"],
    ["\u4E91\u95EA\u4ED8", "\u4E91\u95EA\u4ED8"],
    ["Apple Pay", "Apple Pay"],
    ["apple pay", "Apple Pay"],
    ["applepay", "Apple Pay"],
    ["\u6821\u56ED\u4E00\u5361\u901A", "\u6821\u56ED\u5361"],
    ["\u6821\u56ED\u5361", "\u6821\u56ED\u5361"],
    ["\u52A0\u6CB9\u5361", "\u52A0\u6CB9\u5361"],
    ["\u533B\u4FDD\u4E2A\u4EBA\u8D26\u6237", "\u533B\u4FDD\u8D26\u6237"],
    ["\u533B\u4FDD\u8D26\u6237", "\u533B\u4FDD\u8D26\u6237"],
    ["\u6570\u5B57\u4EBA\u6C11\u5E01\u94B1\u5305", "\u6570\u5B57\u4EBA\u6C11\u5E01"],
    ["\u6570\u5B57\u4EBA\u6C11\u5E01", "\u6570\u5B57\u4EBA\u6C11\u5E01"],
    ["\u6570\u5E01", "\u6570\u5B57\u4EBA\u6C11\u5E01"],
    ["\u5FAE\u4FE1\u94B1\u5305", "\u5FAE\u4FE1\u96F6\u94B1"],
    ["\u5FAE\u4FE1\u652F\u4ED8", "\u5FAE\u4FE1\u96F6\u94B1"],
    ["\u5FAE\u4FE1", "\u5FAE\u4FE1\u96F6\u94B1"],
    ["\u652F\u4ED8\u5B9D", "\u652F\u4ED8\u5B9D\u4F59\u989D"],
    ["\u96F6\u94B1", "\u5FAE\u4FE1\u96F6\u94B1"]
  ];
  var MERCHANT_FIELDS = [
    "\u5546\u6237\u540D\u79F0",
    "\u5546\u6237\u5168\u79F0",
    "\u5546\u6237",
    "\u6536\u6B3E\u65B9\u5168\u79F0",
    "\u6536\u6B3E\u65B9",
    "\u4EA4\u6613\u5BF9\u65B9",
    "\u5BF9\u65B9\u8D26\u6237",
    "\u5BF9\u65B9\u6237\u540D",
    "\u5BF9\u65B9",
    "\u4EA4\u6613\u5BF9\u8C61",
    "\u4EA4\u6613\u5BF9\u624B",
    "\u5BF9\u624B\u65B9",
    "\u5BF9\u65B9\u59D3\u540D",
    "\u5BF9\u65B9\u540D\u79F0",
    "\u6536\u6B3E\u65B9\u540D\u79F0",
    "\u5546\u5BB6\u540D\u79F0",
    "\u5E97\u94FA\u540D\u79F0",
    "\u6237\u540D"
  ];
  var COUNTERPARTY_FIELDS = [
    "\u6536\u6B3E\u8D26\u6237",
    "\u6536\u6B3E\u8D26\u53F7",
    "\u6536\u6B3E\u4EBA",
    "\u6536\u6B3E\u65B9\u5F00\u6237\u884C",
    "\u6536\u6B3E\u94F6\u884C",
    "\u5BF9\u65B9\u8D26\u53F7",
    "\u5BF9\u65B9\u94F6\u884C\u5361"
  ];
  var PAY_FIELDS = [
    "\u4ED8\u6B3E\u8D26\u6237",
    "\u4ED8\u6B3E\u65B9\u5F0F",
    "\u652F\u4ED8\u65B9\u5F0F",
    "\u652F\u4ED8\u8D26\u6237",
    "\u4ED8\u6B3E\u5361",
    "\u4ED8\u6B3E\u94F6\u884C\u5361",
    "\u4EA4\u6613\u5361\u53F7",
    "\u4EA4\u6613\u8D26\u6237",
    "\u5165\u8D26\u8D26\u6237",
    "\u6536\u6B3E\u65B9\u5F0F",
    "\u5230\u8D26\u65B9\u5F0F",
    "\u5361\u53F7",
    "\u94F6\u884C\u5361",
    "\u4ED8\u6B3E\u65B9",
    "\u6263\u6B3E\u8D26\u6237",
    "\u6263\u6B3E\u5361",
    "\u652F\u4ED8\u5361",
    "\u4ED8\u6B3E\u8D26\u53F7",
    "\u51FA\u8D26\u8D26\u6237",
    "\u4ED8\u6B3E\u6237\u540D"
  ];
  var OPERATION_WORDS = [
    "\u8D4E\u56DE",
    "\u7533\u8D2D",
    "\u8F6C\u5165",
    "\u8F6C\u51FA",
    "\u8FD8\u6B3E",
    "\u6D88\u8D39",
    "\u652F\u4ED8",
    "\u6536\u6B3E",
    "\u8F6C\u8D26",
    "\u5145\u503C",
    "\u9000\u6B3E",
    "\u63D0\u73B0",
    "\u8FD8\u6B3E\u6210\u529F",
    "\u8F6C\u8D26\u6210\u529F"
  ];
  function isLabelLine(line) {
    const t = line.trim();
    return [...MERCHANT_FIELDS, ...PAY_FIELDS, ...COUNTERPARTY_FIELDS, ...NON_MERCHANT_LINES].some(
      (l) => t === l || t === l + "\uFF1A" || t === l + ":"
    );
  }
  var KEY_FIELDS = [
    ...MERCHANT_FIELDS,
    ...PAY_FIELDS,
    ...COUNTERPARTY_FIELDS,
    // 账单里常见的其它字段：不取值，但要让「标签块 ↔ 值块」对齐不被打断
    "\u521B\u5EFA\u65F6\u95F4",
    "\u6D41\u6C34\u7F16\u53F7",
    "\u4EA4\u6613\u5355\u53F7",
    "\u7ECF\u8425\u5355\u53F7",
    "\u5546\u5BB6\u8BA2\u5355\u53F7",
    "\u8BA2\u5355\u53F7",
    "\u5F53\u524D\u72B6\u6001",
    "\u8BA2\u5355\u91D1\u989D",
    "\u652F\u4ED8\u65F6\u95F4",
    "\u4EA4\u6613\u65F6\u95F4",
    "\u4ED8\u6B3E\u65F6\u95F4",
    "\u5546\u54C1\u8BF4\u660E",
    "\u5546\u54C1\u540D\u79F0",
    "\u652F\u4ED8\u5956\u52B1",
    "\u6536\u5355\u673A\u6784",
    "\u6E05\u7B97\u673A\u6784",
    "\u53D7\u7406\u670D\u52A1\u673A\u6784",
    "\u670D\u52A1\u8BE6\u60C5",
    "\u4EA4\u6613\u8BE6\u60C5",
    "\u4EA4\u6613\u8BF4\u660E",
    "\u8D26\u5355\u8BF4\u660E",
    "\u5546\u54C1\u8BA2\u5355",
    "\u4EA4\u6613\u7C7B\u522B",
    "\u53D7\u7406\u7F51\u7EDC",
    "\u5165\u8D26\u60C5\u51B5",
    "\u670D\u52A1\u7C7B\u578B",
    "\u9000\u6B3E\u8BB0\u5F55",
    "\u514D\u5355\u5956\u52B1",
    "\u8F6C\u8D26\u65F6\u95F4",
    "\u8FD8\u6B3E\u65F6\u95F4",
    "\u5230\u8D26\u65F6\u95F4",
    "\u8FD8\u6B3E\u5230",
    "\u63D0\u73B0\u81F3",
    "\u4ED8\u6B3E\u5546\u5BB6",
    "\u4ED8\u6B3E\u5907\u6CE8",
    "\u8F6C\u8D26\u9644\u8A00",
    "\u9644\u8A00",
    "\u652F\u4ED8\u4F18\u60E0",
    "\u652F\u4ED8\u7ACB\u51CF",
    "\u78B0\u4E00\u4E0B\u7ACB\u51CF",
    "\u6296\u97F3\u652F\u4ED8\u4F18\u60E0\u5238",
    "\u603B\u8BA2\u5355\u7F16\u53F7",
    "\u8BA2\u5355\u7F16\u53F7",
    "\u4E0B\u5355\u5E73\u53F0",
    "\u6D88\u8D39\u573A\u666F",
    "\u4F18\u60E0\u63A8\u8350",
    "\u5907\u6CE8"
  ];
  var JUNK_VALUE = {
    time: /^(凌晨|早上|上午|中午|下午|晚上|傍晚)?\s*\d{1,2}[:：]\d{2}$/,
    money: /^[-−+]?\s*[¥￥]?\s*(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}\s*元?$/,
    status: /4G|5G|WiFi|WIFI|信号|电量|%/,
    header: /^(动账详情|交易详情|账单详情|银联交易详情|还款详情|全部账单|交易明细|主页|今天|昨天|前天|更多|返回|复制|查看原订单|常见问题|客服|帮助|首页|查看余额|请登录|点击展开|点击展开更多|收起|删除)$/
  };
  function isMaskedPersonName(s) {
    var _a, _b;
    const t = (s != null ? s : "").trim();
    if (/^(?:[*＊]+\s*[\u4e00-\u9fa5]{1,2}|[\u4e00-\u9fa5]{1,2}\s*[*＊]+)$/.test(t)) return true;
    if (/[*＊]{2,}/.test(t) && ((_b = (_a = t.match(/[*＊]/g)) == null ? void 0 : _a.length) != null ? _b : 0) >= 3 && !/\d{4}/.test(t)) {
      return true;
    }
    return false;
  }
  function isJunkValue(line) {
    const t = line.trim();
    if (t.length < 2) return true;
    if (isMaskedPersonName(t)) return true;
    if (!/[\u4e00-\u9fa5A-Za-z]/.test(t) && t.length <= 12) return true;
    if (JUNK_VALUE.time.test(t)) return true;
    if (JUNK_VALUE.money.test(t)) return true;
    if (JUNK_VALUE.status.test(t)) return true;
    if (JUNK_VALUE.header.test(t)) return true;
    if (NON_MERCHANT_LINES.includes(t)) return true;
    if (/您尾号为?\d{4}的.*交易提醒|储蓄账户最新交易提醒/.test(t)) return true;
    if (/^余额(?!宝)/.test(t)) return true;
    if (/^\d{4}[-/年]\d{1,2}[-/月]\d{1,2}/.test(t)) return true;
    if (/^(?:支付成功|极速支付成功|交易成功|付款成功|交易完成|还款成功|提现成功|已还清|无)$/.test(t)) return true;
    if (/^\d{8,}$/.test(t)) return true;
    if (OPERATION_WORDS.includes(t)) return true;
    return false;
  }
  var isKeyLabel = (line) => {
    const t = line.trim();
    return KEY_FIELDS.some((l) => t === l || t === l + "\uFF1A" || t === l + ":");
  };
  function pairLabelValues(lines) {
    const out = {};
    let i = 0;
    while (i < lines.length) {
      if (!isKeyLabel(lines[i])) {
        i += 1;
        continue;
      }
      const labels = [];
      let j = i;
      while (j < lines.length && isKeyLabel(lines[j])) {
        labels.push(lines[j].trim());
        j += 1;
      }
      const values = [];
      let k = j;
      while (k < lines.length && values.length < labels.length && k < j + 16) {
        const v = lines[k].trim();
        if (!v) {
          k += 1;
          continue;
        }
        if (isKeyLabel(v) || isJunkValue(v)) {
          k += 1;
          continue;
        }
        values.push(v);
        k += 1;
      }
      labels.forEach((lb, idx) => {
        if (values[idx]) out[lb] = values[idx];
      });
      i = k > i ? k : i + 1;
    }
    return out;
  }
  function fieldValues(lines, labels) {
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];
      const t = ln.trim();
      const hit = labels.find((l) => {
        if (t === l) return true;
        if (!t.startsWith(l)) return false;
        return /^[\s:：]+/.test(t.slice(l.length));
      });
      if (!hit) continue;
      const same = t.replace(hit, "").replace(/^[:：\s]+/, "").trim();
      const hasUnclosedOpen = (s) => {
        var _a, _b, _c, _d;
        return ((_b = (_a = s.match(/[（(]/g)) == null ? void 0 : _a.length) != null ? _b : 0) > ((_d = (_c = s.match(/[）)]/g)) == null ? void 0 : _c.length) != null ? _d : 0);
      };
      const isClosingFrag = (s) => s.length <= 6 && /[）)]/.test(s) && !/[（(]/.test(s);
      if (same && !isLabelLine(same)) {
        if (isClosingFrag(same) && i > 0 && hasUnclosedOpen(lines[i - 1].trim())) {
          out.push(lines[i - 1].trim() + same);
        } else if (hasUnclosedOpen(same) && i + 1 < lines.length && isClosingFrag(lines[i + 1].trim())) {
          out.push(same + lines[i + 1].trim());
        } else {
          out.push(same);
        }
        continue;
      }
      for (let j = i + 1; j < Math.min(lines.length, i + 4); j++) {
        const v = lines[j].trim();
        if (!v || isLabelLine(v)) continue;
        if (NON_MERCHANT_LINES.some((h) => v === h)) continue;
        if (isClosingFrag(v) && i > 0 && hasUnclosedOpen(lines[i - 1].trim())) {
          out.push(lines[i - 1].trim() + v);
        } else if (hasUnclosedOpen(v) && j + 1 < lines.length && isClosingFrag(lines[j + 1].trim())) {
          out.push(v + lines[j + 1].trim());
        } else {
          out.push(v);
        }
        break;
      }
    }
    return out;
  }
  function leafCategories(categories) {
    const parentIds = new Set(categories.filter((c) => c.parentId).map((c) => c.parentId));
    return categories.filter((c) => !parentIds.has(c.id)).sort((a, b) => a.sortIndex - b.sortIndex);
  }
  function lineAround(text, index) {
    const start = text.lastIndexOf("\n", index) + 1;
    const nl = text.indexOf("\n", index);
    const end = nl < 0 ? text.length : nl;
    return text.slice(start, end);
  }
  var AMOUNT_HINTS = [
    "\u8FD8\u6B3E",
    "\u8FD8\u6B3E\u91D1\u989D",
    "\u4E3B\u52A8\u8FD8\u6B3E",
    "\u5B9E\u4ED8",
    "\u5B9E\u4ED8\u6B3E",
    "\u5408\u8BA1",
    "\u603B\u8BA1",
    "\u5E94\u4ED8",
    "\u652F\u4ED8\u91D1\u989D",
    "\u8BA2\u5355\u91D1\u989D",
    "\u4EA4\u6613\u91D1\u989D",
    "\u6263\u6B3E",
    "\u91D1\u989D",
    "\u5C0F\u8BA1",
    "\u6D88\u8D39"
  ];
  var NOISE_HINTS = ["\u4F59\u989D", "\u79EF\u5206", "\u8BA2\u5355\u53F7", "\u5355\u53F7", "\u7F16\u53F7", "\u6D41\u6C34\u53F7", "\u9A8C\u8BC1\u7801", "\u5C3E\u53F7", "\u8D26\u53F7"];
  var SUCCESS_HINTS = ["\u4EA4\u6613\u6210\u529F", "\u652F\u4ED8\u6210\u529F", "\u4ED8\u6B3E\u6210\u529F", "\u4EA4\u6613\u5B8C\u6210", "\u5DF2\u652F\u4ED8"];
  var HARD_NOISE_HINTS = /订单号|流水号|交易单号|商家订单号|经营单号|验证码|尾号|卡号|后四位|末四位|付款账号|收款账号|对方账号|转出账号|转入账号|扣款账号|入账账号|付款银行|收款银行|开户行|账号\s*[:：]|可用余额|账户余额|当前余额|卡内余额|活期余额|余额\s*[:：]?\s*[¥￥]?\s*\d|总资产|累计收益|持有金额|持仓金额|参考市值|成立以来年化|七日年化|万份收益|最高可实时转出|积分|手机号|联系电话|达标领|至高\s*\d|最高可?领|满\s*\d+\s*减|立减\s*\d|抵扣\s*\d|领.*现金红包|优惠券|返现券|政府补贴|国补|店铺优惠|店铺满减|满减优惠|淘金币抵扣|集分宝抵扣|积分抵扣|红包抵扣|已省|划线价|信用额度|可用额度|固定额度|临时额度|刷掌立减|随机立减|笔笔返现|运费险|退款记录/;
  var HARD_MONEY_HINTS = /实付|实付款|实际支付|实际扣款|支付金额|付款金额|扣款金额|交易金额|订单金额|合计|总计|应付|消费|付款(?!账号|账户|方式|银行|机构|时间|人|方)|还款|支出|收入|转入|转出|取现|扣费|入账|折合人民币|约合人民币|退款金额|昨日收益|最新收益|日收益|当日收益/;
  var MAX_REASONABLE_AMOUNT = 1e7;
  function isPlausibleAmount(raw, line) {
    const value = parseMoneyToken(raw);
    if (!value || value > MAX_REASONABLE_AMOUNT) {
      return false;
    }
    const digits = raw.replace(/[^\d]/g, "");
    if (digits.length >= 7 && !raw.includes(".") && !raw.includes(",")) return false;
    if (digits.length === 4 && !raw.includes(".") && !raw.includes(",") && /[（(]\s*\d{4}\s*[)）]/.test(line) && /卡|付款|支付|尾号/.test(line)) {
      return false;
    }
    return /[¥￥]|元|块/.test(line) || /\.\d{1,2}/.test(raw) || AMOUNT_HINTS.some((h) => line.includes(h)) || /工资|收入|到账|收款|退款|红包|转账|入账|还款/.test(line) || SUCCESS_HINTS.some((h) => line.includes(h));
  }
  var NOMINAL_HINTS = [
    "\u8BA2\u5355\u91D1\u989D",
    "\u539F\u4EF7",
    "\u603B\u989D",
    "\u5546\u54C1\u91D1\u989D",
    "\u6807\u4EF7",
    "\u672C\u671F\u5E94\u8FD8",
    "\u6700\u4F4E\u8FD8\u6B3E",
    "\u5269\u4F59\u5E94\u8FD8",
    "\u8D26\u5355\u603B\u989D",
    "\u4FE1\u7528\u989D\u5EA6",
    "\u53EF\u7528\u989D\u5EA6",
    "\u9884\u4F30\u4EF7",
    "\u5DF2\u7701",
    "\u5212\u7EBF\u4EF7"
  ];
  var PAID_HINTS = [
    "\u5B9E\u4ED8",
    "\u5B9E\u4ED8\u6B3E",
    "\u5B9E\u9645\u652F\u4ED8",
    "\u5B9E\u9645\u6263\u6B3E",
    "\u5408\u8BA1\u5B9E\u4ED8",
    "\u4F18\u60E0\u540E\u91D1\u989D",
    "\u652F\u4ED8\u91D1\u989D",
    "\u4ED8\u6B3E\u91D1\u989D",
    "\u6263\u6B3E\u91D1\u989D",
    "\u4EA4\u6613\u91D1\u989D",
    "\u672C\u6B21\u8FD8\u6B3E",
    "\u5DF2\u8FD8\u91D1\u989D",
    "\u672C\u6B21\u5DF2\u8FD8",
    "\u5B9E\u9645\u8FD8\u6B3E",
    "\u6298\u5408\u4EBA\u6C11\u5E01",
    "\u7EA6\u5408\u4EBA\u6C11\u5E01",
    "\u4EBA\u6C11\u5E01\u5165\u8D26",
    "\u9000\u6B3E\u91D1\u989D",
    "\u5B9E\u9645\u9000\u6B3E"
  ];
  function extractAmount(text) {
    var _a, _b, _c, _d, _e;
    const re = /(?<![.\d])\d[\d,]*(?:\.\d{1,2}0?)?(?![.\d])/g;
    const matches = [...text.matchAll(re)];
    if (matches.length === 0) return {};
    const cands = [];
    const hasRmbSettlement = /折合人民币|约合人民币|人民币入账|记账金额/.test(text) || /(?:USD|HKD|JPY|EUR|GBP|KRW|SGD|AUD|CAD|TWD|US\$|HK\$|€|\$)\s*\d/i.test(text) && /[¥￥]\s*\d|人民币\s*\d/.test(text);
    const hasAaSplit = /(?:AA|aa|人均|每人|平摊|均摊|我出了?|自己付)/.test(text);
    for (const m of matches) {
      const raw = m[0];
      const start = (_a = m.index) != null ? _a : 0;
      const end = start + raw.length;
      const prev1 = text.slice(Math.max(0, start - 1), start);
      const prev2 = text.slice(Math.max(0, start - 2), start);
      const prev12 = text.slice(Math.max(0, start - 12), start);
      const next1 = text.slice(end, end + 1);
      const ahead = text.slice(end, end + 6);
      const line = lineAround(text, start);
      const digits = raw.replace(/[^\d]/g, "");
      if (HARD_NOISE_HINTS.test(line) && !HARD_MONEY_HINTS.test(line)) continue;
      if (/^[\*＊]{2,}/.test(ahead) || /[\*＊]{2,}$/.test(text.slice(Math.max(0, start - 6), start))) {
        continue;
      }
      if (raw.length === 4 && /[（(]\s*\d{4}\s*[)）]/.test(line) && /卡|付款|支付|尾号/.test(line)) {
        continue;
      }
      let score = 0;
      if (prev1 === "\xA5" || prev1 === "\uFFE5") score += 120;
      else if (prev2.includes("\xA5") || prev2.includes("\uFFE5")) score += 100;
      else if (/[+\-−]\s*Y\s*$/.test(prev12) && /\.\d{1,2}$/.test(raw)) score += 90;
      if (/^\s*元/.test(ahead)) score += 90;
      if (/^\s*块/.test(ahead)) score += 80;
      const isForeignCand = /(?:USD|HKD|JPY|EUR|GBP|KRW|SGD|AUD|CAD|TWD|US\$|HK\$|€|\$)\s*[-−+]?\s*$/i.test(
        prev12
      );
      if (isForeignCand && hasRmbSettlement) {
        score -= 180;
      }
      if (/折合人民币|约合人民币|人民币入账/.test(line) && !isForeignCand) {
        score += 130;
      }
      if ((prev1 === "(" || prev1 === "\uFF08") && (next1 === ")" || next1 === "\uFF09") && /\.\d{1,2}$/.test(raw) && /支付方式|付款方式|扣款账户|零钱|余额|银行|卡|花呗|白条|红包|优惠|\+/.test(line)) {
        score -= 135;
      }
      if (hasAaSplit) {
        if (/(?:AA|aa|人均|每人|平摊|均摊|我出了?|自己付)\s*[¥￥]?\s*$/.test(prev12)) {
          score += 140;
        } else if (/(?:一共|总共|总计|共计|共)\s*[¥￥]?\s*$/.test(prev12)) {
          score -= 130;
        }
      }
      if (AMOUNT_HINTS.some((h) => line.includes(h)) || /付款(?!账号|账户|方式|银行|机构|时间|人|方)/.test(line)) {
        score += 70;
      }
      {
        const before = text.slice(0, start).trimEnd();
        const prevLine = (_b = before.split("\n").pop()) != null ? _b : "";
        if (/（元）|\(元\)|金额|还款/.test(prevLine)) score += 60;
      }
      const isPaidLine = PAID_HINTS.some((h) => line.includes(h));
      if (isPaidLine) score += 110;
      if (NOMINAL_HINTS.some((h) => line.includes(h)) && !isPaidLine) {
        score -= /本期应还|最低还款|剩余应还|信用额度|可用额度/.test(line) ? 140 : 80;
      }
      {
        const beforeAmt = text.slice(Math.max(0, start - 6), start);
        if (/(?:^|[^\d])\+\s*[¥￥Y]?\s*$/.test(beforeAmt)) score += 55;
      }
      {
        const p1 = text.slice(Math.max(0, start - 1), start);
        const n1 = text.slice(end, end + 1);
        if ((p1 === "(" || p1 === "\uFF08") && (n1 === ")" || n1 === "\uFF09") && raw.length === 4) {
          score -= 80;
        }
        if (n1 === "%") score -= 120;
        const beforeForCard = text.slice(Math.max(0, start - 10), start);
        const isCardTailCand = digits.length === 4 && !raw.includes(".") && /(?:尾号|卡号|后四位|末四位|银行卡|储蓄卡|信用卡|借记卡|一卡通|银行|卡)[为是:：\s（(\*]*$/.test(
          beforeForCard
        );
        if (isCardTailCand) score -= 120;
        else if (/尾号|卡号/.test(line) && digits.length === 4 && !raw.includes(".")) score -= 60;
        if (/达标领|至高\s*\d|最高可?领|满\s*\d+\s*减|领.*现金红包|有机会获得\s*\d+元|支付红包|碰一下立减|刷掌立减|随机立减|笔笔返现|支付立减|支付优惠|店铺满减|店铺优惠|政府补贴|国补|淘金币抵扣|集分宝抵扣|积分抵扣|红包抵扣|优惠券|已退款|退款记录|恢复可用额度/.test(line)) {
          score -= 140;
        }
      }
      {
        const beforeAmt = text.slice(Math.max(0, start - 6), start);
        if (/(?:^|[^\d])[-−]\s*[¥￥Y]?\s*$/.test(beforeAmt)) score += 55;
      }
      if (/\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(line)) score -= 140;
      const restAfter = text.slice(end);
      const nextLine = (_c = restAfter.split("\n").map((x) => x.trim()).filter(Boolean)[0]) != null ? _c : "";
      if (SUCCESS_HINTS.some((h) => nextLine.includes(h))) score += 100;
      const beforeLine = text.slice(Math.max(0, start - 60), start);
      if (SUCCESS_HINTS.some((h) => beforeLine.includes(h))) score += 40;
      const lineForNoise = line.replace(/余额宝/g, "");
      if (NOISE_HINTS.some((h) => lineForNoise.includes(h))) score -= 90;
      if (/\.\d{2}0?$/.test(raw) || /^\d{1,7},\d{2}$/.test(raw) || /^0,\d{2}0$/.test(raw)) score += 45;
      else if (/\.\d{1}$/.test(raw) || /^\d{1,7},\d{1}$/.test(raw)) score += 25;
      if (next1 === ":" || prev1 === ":") score -= 140;
      if (/^\d{4}$/.test(digits) && /[年/-]/.test(next1)) score -= 120;
      if (/[年月日]/.test(next1)) score -= 80;
      if (digits.length >= 6 && !raw.includes(",") && !/\.\d{2}$/.test(raw)) {
        score -= 110;
      }
      if (/^\d{11}$/.test(digits)) score -= 120;
      if (/第$/.test(prev2) || prev1 === "\u7B2C") score -= 100;
      const prev2Char = start >= 2 ? text[start - 2] : "";
      if (/[GDCZTK]/.test(prev1) && !/[A-Za-z]/.test(prev2Char) && !raw.includes(".") && digits.length <= 4) {
        score -= 140;
      }
      if (/^(?:公里|千米|厘米|毫米|分钟|小时|个人|km|cm|mm|ml|[个杯瓶碗份张本件只斤包盒条根双套台辆次趟天岁号楼层排座车人折升度])/i.test(ahead)) {
        score -= 110;
      }
      if (next1 === "\u70B9" && !/^\d/.test(ahead.slice(1, 2))) {
        score -= 110;
      }
      if (!raw.includes(".") && digits.length <= 4) score += 10;
      cands.push({ m, score, line });
    }
    if (cands.length === 0) return {};
    cands.sort((a, b) => {
      var _a2, _b2;
      return b.score - a.score || ((_a2 = b.m.index) != null ? _a2 : 0) - ((_b2 = a.m.index) != null ? _b2 : 0);
    });
    const best = cands[0];
    if (best.score > 0) {
      const value2 = parseMoneyToken(best.m[0]);
      if (value2 && value2 <= MAX_REASONABLE_AMOUNT) {
        const s2 = (_d = best.m.index) != null ? _d : 0;
        return { amount: value2, range: [s2, s2 + best.m[0].length] };
      }
    }
    const fallback = cands.find((c) => isPlausibleAmount(c.m[0], c.line));
    if (!fallback) return {};
    const value = parseMoneyToken(fallback.m[0]);
    if (!value) return {};
    const s = (_e = fallback.m.index) != null ? _e : 0;
    return { amount: value, range: [s, s + fallback.m[0].length] };
  }
  function dropPhrase(text, phrase) {
    if (!phrase) return text;
    const dropLine = (line) => {
      const tokens = line.split(/[ \t]+/).filter(Boolean);
      if (tokens.includes(phrase)) {
        return tokens.filter((x) => x !== phrase).join(" ");
      }
      if (line.trim() === phrase) return "";
      return line;
    };
    return text.split("\n").map(dropLine).join("\n");
  }
  var NON_MERCHANT_LINES = [
    "\u8BE6\u60C5",
    "\u8D26\u5355\u8BE6\u60C5",
    "\u4EA4\u6613\u5E01\u79CD",
    "\u4EA4\u6613\u7C7B\u578B",
    "\u4EA4\u6613\u6458\u8981",
    "\u53EF\u7528\u4F59\u989D",
    "\u8D26\u6237\u67E5\u8BE2",
    "\u660E\u7EC6\u67E5\u8BE2",
    "\u4FE1\u7528\u5361\u7533\u8BF7",
    "\u96F6\u94B1\u7406\u8D22",
    "\u7406\u8D22\u975E\u5B58\u6B3E",
    "\u4EA7\u54C1\u6709\u98CE\u9669",
    "\u8D5A\u5230\u94B1",
    "\u6D3B\u94B1\u7BA1\u7406",
    "\u5168\u90E8\u8D26\u5355",
    "\u4EA4\u6613\u6210\u529F",
    "\u652F\u4ED8\u6210\u529F",
    "\u4EA4\u6613\u5931\u8D25",
    "\u8BA2\u5355\u91D1\u989D",
    "\u82B1\u5457\u7ACB\u51CF",
    "\u652F\u4ED8\u65F6\u95F4",
    "\u4ED8\u6B3E\u65B9\u5F0F",
    "\u5546\u54C1\u8BF4\u660E",
    "\u67E5\u770B\u8D2D\u7269\u8BE6\u60C5",
    "\u652F\u4ED8\u5956\u52B1",
    "\u6536\u5355\u673A\u6784",
    "\u6E05\u7B97\u673A\u6784",
    "\u6536\u6B3E\u65B9\u5168\u79F0",
    "\u8D26\u5355\u7BA1\u7406",
    "\u6211\u7684\u6D88\u8D39\u56FE\u9274",
    "\u8D26\u5355\u5206\u7C7B",
    "\u6807\u7B7E",
    "\u5546\u4E1A\u670D\u52A1",
    "\u4E70\u8F6F\u4EF6",
    "\u6708\u652F\u51FA",
    "\u6708\u6536\u5165",
    "\u6708\u7ED3\u4F59",
    "\u51C0\u8D44\u4EA7",
    "\u8BF7\u9009\u62E9",
    "\u67E5\u770B\u66F4\u591A",
    "\u7ACB\u5373\u9886\u53D6",
    "\u4EA4\u6613\u8BE6\u60C5",
    "\u52A8\u8D26\u8BE6\u60C5",
    "\u8FD8\u6B3E\u8BE6\u60C5",
    "\u8BA2\u5355\u8BE6\u60C5",
    "\u8BA2\u5355\u4FE1\u606F",
    "\u4EA4\u6613\u4FE1\u606F",
    "\u652F\u4ED8\u4FE1\u606F",
    "\u8D26\u5355\u4FE1\u606F",
    "\u5546\u6237\u4FE1\u606F",
    "\u5546\u54C1\u4FE1\u606F",
    "\u6536\u6B3E\u65B9\u4FE1\u606F",
    "\u4ED8\u6B3E\u4FE1\u606F",
    "\u5907\u6CE8",
    "\u590D\u5236",
    "\u5E38\u89C1\u95EE\u9898",
    "\u67E5\u770B\u539F\u8BA2\u5355",
    "\u7ACB\u5373\u67E5\u770B",
    "\u67E5\u770B\u5168\u90E8",
    "\u5BA2\u670D",
    "\u5E2E\u52A9",
    "\u9996\u9875",
    "\u8FD8\u6B3E\u53BB\u5411",
    "\u8FD8\u6B3E\u65F6\u95F4",
    "\u8FD8\u6B3E\u6210\u529F",
    "\u53BB\u67E5\u770B",
    "\u5546\u6237\u540D\u79F0",
    "\u4ED8\u6B3E\u8D26\u6237",
    "\u521B\u5EFA\u65F6\u95F4",
    "\u6D41\u6C34\u7F16\u53F7",
    "\u4F59\u989D",
    "\u4EA4\u6613\u670D\u52A1",
    "\u5F53\u524D\u72B6\u6001",
    "\u4EA4\u6613\u5355\u53F7",
    "\u7ECF\u8425\u5355\u53F7",
    "\u4E3B\u9875",
    "\u7559\u8A00",
    "\u53D1\u8D77\u7FA4\u6536\u6B3E",
    "\u5BF9\u8BA2\u5355\u6709\u7591\u95EE",
    "\u5BF9\u8BA2\u5355\u6709\u7591\u60D1",
    "\u7533\u8BF7\u7535\u5B50\u51ED\u8BC1",
    "\u7535\u5B50\u51ED\u8BC1",
    "\u8D26\u5355\u670D\u52A1",
    "\u6536\u6B3E\u65B9\u670D\u52A1",
    "\u5C0F\u7968",
    "\u672C\u670D\u52A1\u7531",
    "\u9875\u9762",
    "\u8FD4\u56DE",
    "\u4E3A\u60A8\u63A8\u8350",
    "\u63A8\u8350",
    "\u731C\u4F60\u559C\u6B22",
    "\u70ED\u9500",
    "\u5E7F\u544A",
    "\u6D3B\u52A8",
    "\u9886\u5238",
    "\u4F18\u60E0\u5238",
    "\u5546\u6237\u5355\u53F7",
    "\u5546\u5BB6\u5355\u53F7",
    "\u66F4\u591A",
    "\u8F6C\u8D26\u91D1\u989D",
    "\u8F6C\u8D26\u6210\u529F",
    "\u6536\u6B3E\u8D26\u6237",
    "\u6536\u6B3E\u4EBA",
    "\u6211\u7684\u8D26\u6237",
    "\u7EE7\u7EED\u8F6C\u8D26",
    "\u901A\u77E5\u6536\u6B3E\u4EBA",
    "\u5B8C\u6210",
    "\u6DFB\u52A0",
    "\u8BA1\u5165\u6536\u652F",
    "\u6263\u8D39\u89E3\u8BFB",
    "\u5DF2\u89E3\u9501",
    "\u53BB\u5151\u6362",
    "\u8D34\u7EB8",
    "\u4EA4\u901A\u51FA\u884C",
    "\u901A\u52E4",
    "\u65C5\u884C\u516C\u4EA4\u5730\u94C1",
    "\u4ED6\u4EBA\u8F6C\u5165",
    "\u6240\u5C5E\u8D26\u672C",
    "\u4E0D\u8BA1\u5165\u672C\u6708\u6536\u652F",
    "\u94F6\u884C\u4EA4\u6613\u7C7B\u578B",
    "\u4EA4\u6613\u5361\u53F7",
    "\u4EA4\u6613\u65F6\u95F4",
    "\u4ED8\u6B3E\u8D26\u53F7",
    "\u4ED8\u6B3E\u94F6\u884C",
    "\u4EA4\u6613\u5907\u6CE8",
    "\u8FBE\u6807\u9886",
    "\u8BB0\u5F55\u70B9\u4EC0\u4E48",
    "\u94F6\u8054\u4EE3\u4ED8",
    "\u4E2D\u56FD\u94F6\u8054\u6210\u5458\u673A\u6784",
    "\u652F\u4ED8\u65B9\u5F0F",
    "\u94F6\u8054\u4EA4\u6613\u8BE6\u60C5",
    "\u53D7\u7406\u670D\u52A1\u673A\u6784",
    "\u8C03\u7814\u95EE\u5377",
    "\u67E5\u770B\u4F59\u989D",
    "\u8BF7\u767B\u5F55",
    "\u70B9\u51FB\u5C55\u5F00\u66F4\u591A",
    "\u70B9\u51FB\u5C55\u5F00",
    "\u7BA1\u7406\u94B1\u5305\u5FEB\u4ED8",
    "\u5728\u6B64\u5546\u6237\u7684\u4EA4\u6613",
    "\u67E5\u770B\u5E38\u89C1\u95EE\u9898",
    "\u5BF9\u6B64\u8D26\u5355\u6709\u7591\u95EE",
    "\u67E5\u770B\u53D1\u7968",
    "\u7533\u8BF7\u7535\u5B50\u4EA4\u6613\u51ED\u8BC1",
    "\u67E5\u770B\u6708\u4ED8\u8D26\u5355",
    "\u5BF9\u8D26\u5355\u6709\u7591\u95EE",
    "\u8054\u7CFB\u5BA2\u670D",
    "\u5FEB\u6377\u7BA1\u7406",
    "\u4E91\u95EA\u4ED8\u94F6\u884C\u5361\u4E00\u952E\u67E5",
    "\u7ED9TA\u8F6C\u8D26",
    "\u67E5\u770B\u5F80\u6765\u8BB0\u5F55",
    "\u6781\u901F\u652F\u4ED8\u6210\u529F",
    "\u5148\u7528\u540E\u4ED8\u81EA\u52A8\u6263\u6B3E\u6210\u529F",
    "\u63D0\u73B0\u6210\u529F",
    "\u514D\u5355\u5956\u52B1",
    "\u4E0B\u5355\u540E\u62BD\u514D\u5355",
    "\u51711\u7B14\u8BA2\u5355",
    "\u5176\u4ED6\u670D\u52A1",
    "\u5904\u7406\u8FDB\u5EA6",
    "\u63D0\u73B0\u7533\u8BF7",
    "\u5904\u7406\u4E2D",
    "\u63D0\u73B0\u5DF2\u5230\u8D26",
    "\u5165\u8D26\u60C5\u51B5",
    "\u670D\u52A1\u7C7B\u578B",
    "\u6D88\u8D39\u573A\u666F",
    "\u4E0B\u5355\u5E73\u53F0",
    "\u4EA4\u6613\u7C7B\u522B",
    "\u53D7\u7406\u7F51\u7EDC",
    "\u8F6C\u8D26\u7ED9\u81EA\u5DF1",
    "\u67E5\u770B\u522E\u73B0\u91D1\u673A\u4F1A",
    "\u5373\u5C06\u5931\u6548",
    "\u6062\u590D\u53EF\u7528\u989D\u5EA6",
    "\u6536\u8D77",
    "\u4EBA\u559C\u6B22",
    "\u7279\u4EF7\u5916\u5356\u56E2\u8D2D",
    "\u670D\u52A1 \u4EA4\u6613\u8BE6\u60C5",
    "\u6253\u5F00\u7F8E\u56E2App\u9996\u9875",
    "\u4ECE\u6211\u7684\u9875\u8FDB\u5165\u94B1\u5305",
    "\u4F7F\u7528\u8BB0\u8D26\u672C",
    "\u4F59\u989D\u67E5\u8BE2",
    "\u4EA4\u6613\u6E20\u9053",
    "\u8F6C\u8D26\u9644\u8A00",
    "\u4EA4\u6613\u8BF4\u660E",
    "\u5230\u8D26\u65B9\u5F0F",
    "\u6536\u6B3E\u65B9\u5F0F",
    "\u4ED8\u6B3E\u5546\u5BB6",
    "\u8F6C\u8D26\u65F6\u95F4",
    "\u5230\u8D26\u65F6\u95F4",
    "\u4ED8\u6B3E\u5907\u6CE8",
    "\u8D26\u5355\u8BF4\u660E",
    "\u5546\u54C1\u8BA2\u5355",
    "\u6708\u4ED8\u8D26\u5355\u4FE1\u606F",
    "\u8D26\u6237\u67E5\u8BE2",
    "\u660E\u7EC6\u67E5\u8BE2",
    "\u4FE1\u7528\u5361\u7533\u8BF7",
    "\u96F6\u94B1\u7406\u8D22",
    "\u7A33\u5065\u6295\u8D44",
    "\u518D\u6765\u4E00\u5355",
    "\u53BB\u8BC4\u4EF7",
    "\u67E5\u770B\u7269\u6D41",
    "\u7533\u8BF7\u552E\u540E",
    "\u5EF6\u957F\u6536\u8D27",
    "\u8054\u7CFB\u5546\u5BB6",
    "\u5F00\u53D1\u7968",
    "\u7533\u8BF7\u5F00\u7968",
    "\u9000\u6B3E\u8BE6\u60C5",
    "\u9000\u6B3E\u6210\u529F",
    "\u9000\u6B3E\u5DF2\u5230\u8D26",
    "\u4FE1\u7528\u5361\u8FD8\u6B3E\u901A\u77E5",
    "\u5237\u638C\u7ACB\u51CF",
    "\u653F\u5E9C\u8865\u8D34",
    "\u5E97\u94FA\u6EE1\u51CF",
    "\u6DD8\u91D1\u5E01\u62B5\u6263",
    "\u5C0F\u7A0B\u5E8F",
    "\u62FC\u7740\u4E70\u624D\u4FBF\u5B9C",
    "\u67E5\u770B\u5546\u5BB6\u8BA2\u5355",
    "\u7BA1\u7406\u6263\u8D39\u670D\u52A1",
    "\u672C\u670D\u52A1\u7531\u8D22\u4ED8\u901A\u63D0\u4F9B",
    "\u4EA4\u6613\u670D\u52A1",
    "\u53BB\u901B\u901B",
    "\u5FAE\u4FE1\u652F\u4ED8\u5546\u6237",
    "\u5148\u7528\u540E\u4ED8",
    "\u5148\u4EAB\u540E\u4ED8",
    "\u514D\u5BC6\u652F\u4ED8",
    "\u81EA\u52A8\u6263\u6B3E"
  ];
  function isNoiseLine(ln) {
    if (!ln) return true;
    if (OPERATION_WORDS.includes(ln.trim())) return true;
    if (isMaskedPersonName(ln)) return true;
    if (ln.trim() === "\u5206\u7C7B" || ln.trim() === "\u5220\u9664") return true;
    if (ln.length < 2 || ln.length > 24) return true;
    if (/^(?:支付方式|付款方式|付款账户|支付账户|收款方式|到账方式|原路退回至|退回账户|卡号|分类|所属账本|交易摘要|交易备注|银行交易类型|交易卡号|付款账号|付款银行|收款账号|收款银行|付款时间|交易时间|入账时间|到账时间|转账时间|记账时间|查看详情|交易类别|受理网络|受理服务机构|交易说明|账单说明|交易渠道|转账附言|附言|付款备注|退款记录|入账情况|服务类型|免单奖励|手机号|本期应还|最低还款|本次已还|已还金额|退款金额|实付金额|实付款|商品金额|里程|时长|折合人民币|约合人民币)(?:\s*[:：]|\s+)/.test(ln)) {
      return true;
    }
    if (/您尾号为?\d{4}的.*交易提醒|储蓄账户最新交易提醒|计入\d{4}年\d{1,2}月账单|还款日\d{1,2}月\d{1,2}日|已退款|有机会获得\s*\d+元|活钱管理就用|理财非存款|^小程序|^[GDCZTK]\d{1,4}次|\d{1,2}车\d{1,3}[A-F]?号|(?:USD|HKD|JPY|EUR|GBP)\s*\d/i.test(ln)) {
      return true;
    }
    if (/[>＞]\s*$/.test(ln)) return true;
    if (NON_MERCHANT_LINES.some((h) => ln.includes(h))) return true;
    if (/¥|￥/.test(ln)) return true;
    if (/^\d{1,2}[:：]\d{2}/.test(ln)) return true;
    if (/\d{6,}/.test(ln)) return true;
    if (!/^7[\-\s]?11$/.test(ln.trim()) && /^[\d\s.,:：\-−+/%¥￥]+$/.test(ln)) return true;
    if (/（元）|\(元\)/.test(ln)) return true;
    if (/已还至|月账单|还款去向|还款详情|去查看/.test(ln)) return true;
    if (/^\s*[-−+]?\s*\d+(?:[.,]\d{1,2})?\s*$/.test(ln)) return true;
    return false;
  }
  var OCR_JUNK = /[＞＜<>‹›«»⟨⟩❮❯➤➢▶◀▲▼►◄「」『』【】〔〕《》〈〉•·▪▫■□◆◇○●◎☆★※→←↑↓↗↘⇢➜➝~～`|]/g;
  function normalizeWidths(text) {
    return text.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 65248)).replace(/￥/g, "\xA5").replace(/(\d)[·•](\d{1,2})(?!\d)/g, "$1.$2").replace(/(^|[\s:：+\-])Y(?=\s*\d{1,7}\.\d{1,2}(?:\s|$|[^\dA-Za-z]))/g, "$1\xA5").replace(/[．。](?=\d)/g, ".").replace(/(?<=\d)[，、](?=\d{3}\b)/g, ",").replace(/：/g, ":").replace(/[－–—−]/g, "-").replace(/([+\-¥])\s*[Oo](?=[.,]?\d)/g, "$10").replace(/([+\-¥])\s*[lI](?=[.,]?\d)/g, "$11").replace(/(\d)[Oo](?=[.,]?\d)/g, "$10").replace(/(\d)[lI](?=[.,]?\d)/g, "$11");
  }
  function stripOcrNoise(text) {
    return normalizeWidths(text).replace(OCR_JUNK, " ").replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n");
  }
  function extractBillDate(text, refNow = Date.now()) {
    const lines = text.split("\n").map((l) => l.trim());
    const LABEL_ORDER = [
      "\u652F\u4ED8\u65F6\u95F4",
      "\u4EA4\u6613\u65F6\u95F4",
      "\u8F6C\u8D26\u65F6\u95F4",
      "\u4ED8\u6B3E\u65F6\u95F4",
      "\u6263\u6B3E\u65F6\u95F4",
      "\u5165\u8D26\u65F6\u95F4",
      "\u5230\u8D26\u65F6\u95F4",
      "\u8BB0\u8D26\u65F6\u95F4",
      "\u8FD8\u6B3E\u65F6\u95F4",
      "\u8D26\u5355\u65F6\u95F4",
      "\u4E58\u8F66\u65F6\u95F4",
      "\u521B\u5EFA\u65F6\u95F4",
      "\u4E0B\u5355\u65F6\u95F4"
    ];
    for (const requireTime of [true, false]) {
      for (const label of LABEL_ORDER) {
        for (let i = 0; i < lines.length; i++) {
          if (!lines[i].includes(label)) continue;
          const same = parseDateTimeText(lines[i], refNow, { requireTime });
          if (same) return same;
          for (let j = i + 1; j < Math.min(lines.length, i + 4); j++) {
            const v = parseDateTimeText(lines[j], refNow, { requireTime });
            if (v) return v;
          }
        }
      }
    }
    const NON_TXN_DATE_LINE = /(?:开$|出发|到达|截止|有效期|还款日\d|免息期)/;
    for (const requireTime of [true, false]) {
      for (const l of lines) {
        if (NON_TXN_DATE_LINE.test(l)) continue;
        const v = parseDateTimeText(l, refNow, { requireTime });
        if (v) return v;
      }
    }
    return parseDateTimeText(text, refNow);
  }
  function goodsValue(lines) {
    var _a;
    const LABELS = [
      "\u5546\u54C1\u8BF4\u660E",
      "\u4EA4\u6613\u6458\u8981",
      "\u4EA4\u6613\u5907\u6CE8",
      "\u5546\u54C1\u540D\u79F0",
      "\u9644\u8A00",
      "\u5546\u54C1",
      "\u8D26\u5355\u8BF4\u660E",
      "\u4EA4\u6613\u8BF4\u660E",
      "\u4ED8\u6B3E\u5907\u6CE8",
      "\u670D\u52A1\u8BE6\u60C5",
      "\u5546\u54C1\u8BA2\u5355",
      "\u8BA2\u5355\u8BE6\u60C5"
    ];
    for (const label of LABELS) {
      const at = lines.findIndex((l) => {
        const t = l.trim();
        return t === label || t.startsWith(label + "\uFF1A") || t.startsWith(label + ":") || t.startsWith(label + " ");
      });
      if (at < 0) continue;
      const same = lines[at].replace(label, "").replace(/^[:：\s]+/, "").trim();
      if (same && !isLabelLine(same) && !/^共\d+笔订单$|^查看原订单/.test(same)) return same;
      for (let k = at + 1; k < Math.min(lines.length, at + 4); k++) {
        const next = ((_a = lines[k]) != null ? _a : "").trim();
        if (!next) continue;
        if (/^共\d+笔订单$|^查看原订单/.test(next)) continue;
        if (NON_MERCHANT_LINES.some((h) => next === h) || isLabelLine(next)) continue;
        return next;
      }
    }
    return void 0;
  }
  function pickGoodsLine(text) {
    const allLines = text.split("\n").map((l) => l.trim());
    const byField = goodsValue(allLines);
    if (byField) return byField;
    const lines = allLines.filter((l) => l.length >= 6);
    let best;
    for (const ln of lines) {
      if (!/[\u4e00-\u9fa5]/.test(ln)) continue;
      if (isNoiseLine(ln) || isJunkValue(ln)) continue;
      if (/有限责任公司|股份有限公司|集团有限公司/.test(ln)) continue;
      if (/订单号|流水号|验证码/.test(ln)) continue;
      if (/尾号|储蓄账户|交易提醒|账户余额|可用余额/.test(ln)) continue;
      if (/^(?:支出|收入|付款|扣款|消费|收款)\s*[-−+]?\s*[¥￥]?\s*\d[\d,]*(?:\.\d{1,2})?\s*元?$/.test(ln)) continue;
      if (/储蓄卡|信用卡|银行卡|一卡通|余额宝|零钱|银联|\*{2,}\s*\d{4}|\(\d{4}\)|（\d{4}）/.test(ln)) continue;
      if (!best || ln.length > best.length) best = ln;
    }
    return best;
  }
  function stripLabelLines(text) {
    return text.split("\n").map((l) => l.trim().replace(/[>＞\s]+$/, "")).filter((l) => {
      if (!l) return false;
      return !NON_MERCHANT_LINES.some((h) => l === h);
    }).join("\n");
  }
  function labelValue(lines, label) {
    var _a;
    const idx = lines.findIndex((l) => l.includes(label));
    if (idx < 0) return void 0;
    const rest = lines[idx].replace(label, "").replace(/^[:：\s]+/, "").replace(/[>＞\s]+$/, "").trim();
    if (rest) return rest;
    const next = (_a = lines[idx + 1]) == null ? void 0 : _a.trim();
    if (!next || isNoiseLine(next)) return void 0;
    return next.replace(/[>＞\s]+$/, "").trim() || void 0;
  }
  var MONEY_TOKEN_RE = "(\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?|\\d{1,7}(?:[.,]\\d{1,2})?)";
  var MONEY_LINE = new RegExp(`^[-\u2212+]?\\s*[\xA5\uFFE5]?\\s*${MONEY_TOKEN_RE}\\s*\u5143?$`);
  var MONEY_SAME_LINE = new RegExp(MONEY_TOKEN_RE);
  function parseReceipt(text) {
    var _a, _b, _c, _d, _e, _f, _g, _h, _i, _j, _k, _l, _m, _n, _o, _p, _q, _r, _s, _t;
    if (!text.includes("\n")) return void 0;
    const lines = text.split(/\n+/).map((x) => x.trim()).filter((x) => x.length > 0);
    if (lines.length < 3) return void 0;
    const okIdx = lines.findIndex(
      (l) => /交易成功|支付成功|付款成功|交易完成|已支付|还款成功|提现成功/.test(l)
    );
    if (okIdx < 1) {
      const numAfter = (label) => {
        const idx = lines.findIndex((l) => l.includes(label));
        if (idx < 0) return void 0;
        const same = lines[idx].match(MONEY_SAME_LINE);
        if (same && !/^\d+$/.test(label)) {
          const v = parseMoneyToken(same[1]);
          if (v !== void 0) return v;
        }
        for (let k = idx + 1; k <= Math.min(lines.length - 1, idx + 3); k++) {
          const m = lines[k].match(MONEY_LINE);
          if (m) {
            const v = parseMoneyToken(m[1]);
            if (v !== void 0) return v;
          }
        }
        return void 0;
      };
      const hasNegativeMainAmount = lines.some((l) => /^[-−]\s*[¥￥]?\s*\d/.test(l));
      const refundOkIdx = hasNegativeMainAmount ? -1 : lines.findIndex(
        (l) => !/^退款记录/.test(l) && (/^(?:退款成功|退款已到账|全额退款|部分退款成功|原路退回成功|退款到账)$/.test(l) || /(?:退款成功|退款已到账|原路退回至)/.test(l))
      );
      if (refundOkIdx >= 0) {
        const refundAmt = (_b = (_a = numAfter("\u9000\u6B3E\u91D1\u989D")) != null ? _a : numAfter("\u5B9E\u9645\u9000\u6B3E")) != null ? _b : (() => {
          for (let i = refundOkIdx - 1; i >= Math.max(0, refundOkIdx - 3); i--) {
            const rawLine = lines[i].trim();
            if (rawLine.startsWith("-") || rawLine.startsWith("\u2212")) continue;
            const m = rawLine.match(MONEY_LINE);
            if (m) {
              const v = parseMoneyToken(m[1]);
              if (v !== void 0 && v > 0) return v;
            }
          }
          return void 0;
        })();
        if (refundAmt && refundAmt > 0) {
          const merchantCand = lines.find(
            (l) => !isNoiseLine(l) && /[\u4e00-\u9fa5A-Za-z]{2}/.test(l)
          );
          return {
            amount: refundAmt,
            direction: "income",
            merchant: merchantCand,
            goods: goodsValue(lines),
            payMethod: (_f = (_e = (_d = (_c = labelValue(lines, "\u539F\u8DEF\u9000\u56DE\u81F3")) != null ? _c : labelValue(lines, "\u9000\u56DE\u8D26\u6237")) != null ? _d : labelValue(lines, "\u5230\u8D26\u65B9\u5F0F")) != null ? _e : labelValue(lines, "\u4ED8\u6B3E\u65B9\u5F0F")) != null ? _f : labelValue(lines, "\u652F\u4ED8\u65B9\u5F0F")
          };
        }
      }
      const explicitPaid = (_j = (_i = (_h = (_g = numAfter("\u5B9E\u4ED8\u6B3E")) != null ? _g : numAfter("\u5B9E\u4ED8\u91D1\u989D")) != null ? _h : numAfter("\u5B9E\u9645\u652F\u4ED8")) != null ? _i : numAfter("\u5B9E\u9645\u6263\u6B3E")) != null ? _j : numAfter("\u5B9E\u4ED8");
      if (explicitPaid && explicitPaid > 0) {
        const merchantCand = lines.find(
          (l) => !isNoiseLine(l) && /[\u4e00-\u9fa5A-Za-z]{2}/.test(l)
        );
        return {
          amount: explicitPaid,
          merchant: merchantCand,
          goods: goodsValue(lines),
          payMethod: (_l = (_k = labelValue(lines, "\u4ED8\u6B3E\u65B9\u5F0F")) != null ? _k : labelValue(lines, "\u652F\u4ED8\u65B9\u5F0F")) != null ? _l : labelValue(lines, "\u4ED8\u6B3E\u8D26\u6237")
        };
      }
      const order = (_m = numAfter("\u8BA2\u5355\u91D1\u989D")) != null ? _m : numAfter("\u5546\u54C1\u91D1\u989D");
      if (order && order > 0) {
        let totalOff = 0;
        const seenDiscountIdx = /* @__PURE__ */ new Set();
        for (let i = 0; i < lines.length; i++) {
          if (!/立减|优惠|红包|补贴|满减|抵扣/.test(lines[i])) continue;
          if (/优惠推荐|优惠券领/.test(lines[i])) continue;
          if (seenDiscountIdx.has(i)) continue;
          const mSame = lines[i].match(MONEY_SAME_LINE);
          let dVal;
          if (mSame) {
            dVal = parseMoneyToken(mSame[1]);
          } else if (i + 1 < lines.length) {
            const mNext = lines[i + 1].match(MONEY_LINE);
            if (mNext) dVal = parseMoneyToken(mNext[1]);
          }
          if (dVal && dVal > 0 && dVal < order) {
            seenDiscountIdx.add(i);
            totalOff += Math.abs(dVal);
          }
        }
        const paid = Math.round((order - totalOff) * 100) / 100;
        return {
          amount: paid > 0 ? paid : order,
          goods: goodsValue(lines),
          payMethod: (_n = labelValue(lines, "\u4ED8\u6B3E\u65B9\u5F0F")) != null ? _n : labelValue(lines, "\u652F\u4ED8\u65B9\u5F0F")
        };
      }
      return void 0;
    }
    let amount;
    let direction;
    let amountIdx = -1;
    for (let i = okIdx - 1; i >= Math.max(0, okIdx - 4); i--) {
      const m = lines[i].match(MONEY_LINE);
      if (!m) continue;
      const v = parseMoneyToken(m[1]);
      if (v !== void 0 && v > 0) {
        amount = v;
        amountIdx = i;
        const rawLine = lines[i].trim();
        if (rawLine.startsWith("+")) direction = "income";
        else if (rawLine.startsWith("-") || rawLine.startsWith("\u2212")) direction = "expense";
        break;
      }
    }
    if (amount === void 0) return void 0;
    const COMPANY_HINT = /公司|店|行|馆|商|超市|餐厅|饭店|中心|银行|地铁|公交|医院|学校/;
    const STATUS_BAR = /4G|5G|WiFi|WIFI|%|信号|电量|定位|蓝牙/;
    let merchant;
    let bestScore = -1;
    for (let i = amountIdx - 5; i <= amountIdx + 2; i++) {
      if (i < 0 || i >= lines.length || i === amountIdx) continue;
      const ln = lines[i];
      if (isNoiseLine(ln)) continue;
      let score = ln.length;
      if (COMPANY_HINT.test(ln)) score += 30;
      if (/[\u4e00-\u9fa5]/.test(ln)) score += 20;
      if (!/\d/.test(ln)) score += 10;
      if (STATUS_BAR.test(ln)) score -= 60;
      score += Math.max(0, 5 - Math.abs(i - amountIdx));
      if (score > bestScore) {
        bestScore = score;
        merchant = ln;
      }
    }
    return {
      amount,
      direction,
      merchant,
      goods: goodsValue(lines),
      payMethod: (_t = (_s = (_r = (_q = (_p = (_o = labelValue(lines, "\u4ED8\u6B3E\u65B9\u5F0F")) != null ? _o : labelValue(lines, "\u652F\u4ED8\u65B9\u5F0F")) != null ? _p : labelValue(lines, "\u6536\u6B3E\u65B9\u5F0F")) != null ? _q : labelValue(lines, "\u5230\u8D26\u65B9\u5F0F")) != null ? _r : labelValue(lines, "\u4EA4\u6613\u5361\u53F7")) != null ? _s : labelValue(lines, "\u5361\u53F7")) != null ? _t : labelValue(lines, "\u4ED8\u6B3E\u8D26\u6237")
    };
  }
  function pickMerchantLine(text) {
    var _a;
    if (!text.includes("\n")) return void 0;
    const lines = text.split(/\n+/).map((x) => x.trim()).filter((x) => x.length >= 2);
    if (lines.length === 0) return void 0;
    const isNoise = (ln) => isNoiseLine(ln) || /\d{6,}/.test(ln) || ln.length > 24;
    const moneyLine = (ln) => /^[-−+]?\s*[¥￥]?\s*\d+[.,]\d{1,2}$/.test(ln);
    const BIZ_SUFFIX = /店|超市|商场|餐厅|饭店|馆|中心|公司|集团|药房|药店|书店|咖啡|奶茶|餐饮|食品|商贸|market|store|shop/;
    const NOT_BIZ = /单号|编号|流水|时间|账单|还款|退款|优惠|活动|推荐|余额|卡号|尾号|实付|合计|订单|状态|备注/;
    let best;
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];
      if (isNoise(ln)) continue;
      let score = 0;
      if (/[\u4e00-\u9fa5]/.test(ln)) score += 30;
      if (ln.length >= 3 && ln.length <= 14) score += 15;
      if (!/\d/.test(ln)) score += 10;
      if (BIZ_SUFFIX.test(ln)) score += 25;
      if (NOT_BIZ.test(ln)) score -= 45;
      if (ln.length <= 2) score -= 30;
      score += Math.max(0, 20 - i * 3);
      const next = (_a = lines[i + 1]) != null ? _a : "";
      if (moneyLine(next)) score += 60;
      if (!best || score > best.score) best = { ln, score };
    }
    return best && best.score >= 30 ? best.ln : void 0;
  }
  var SINGLE_STOP_RES = STOP_WORDS.filter((w) => [...w].length === 1).map(
    (w) => new RegExp(`(^|[\\s\\d])${w}(?=[\\s\\d]|$)`, "g")
  );
  var MULTI_STOP_WORDS = STOP_WORDS.filter((w) => [...w].length > 1);
  function cleanMerchant(text) {
    let out = text;
    for (const re of SINGLE_STOP_RES) {
      re.lastIndex = 0;
      out = out.replace(re, " ");
    }
    for (const w of MULTI_STOP_WORDS) {
      if (w === "\u652F\u4ED8") {
        out = out.replace(/支付(?!宝)/g, " ");
      } else if (w === "\u4E0B\u5348") {
        out = out.replace(/下午(?!茶)/g, " ");
      } else {
        out = out.split(w).join(" ");
      }
    }
    out = out.replace(/[^\u4e00-\u9fa5A-Za-z0-9\s&'\-.]/g, " ");
    return out.replace(/\s+/g, " ").trim();
  }
  function detectSentenceDirection(input) {
    const raw = (input != null ? input : "").trim();
    if (!raw) return void 0;
    if (/退卡费|退票费|手续费|违约金|滞纳金|罚金/.test(raw)) {
      return "expense";
    }
    if (/外卖退款|退款成功|退款|退货|退回|退了|退押金|退费|退钱/.test(raw)) {
      return "income";
    }
    if (/发红包|给红包|红包支出|转账给|转给|给[\u4e00-\u9fa5A-Za-z]{1,6}转了/.test(raw)) {
      return "expense";
    }
    const maskedForSell = raw.replace(
      /外卖|小卖部|专卖店|专卖|热卖|特卖|好特卖|自动售卖|售卖机|贩卖机|贩卖|义卖|买卖|拍卖行/g,
      (m2) => " ".repeat(m2.length)
    );
    const maskedForBuy = raw.replace(
      /买卖|买家|吃亏|吃惊|吃醋|吃苦|吃香|吃紧|吃力/g,
      (m2) => " ".repeat(m2.length)
    );
    const INCOME_RE = /卖出|卖掉|卖了|卖给|卖出去|卖货|转卖|倒卖|变卖|售出|出售|卖闲置|卖旧|卖废品|卖书|二手出|出闲置|出掉了|出掉|出了个|出个|回血|卖|收到|收了|收款|收房租|收租金|入账|进账|到账|赚了|赚到|赚|挣了|挣到|挣|领了|领到|捡了|捡到|中奖|回款|返现|返利|返还|佣金|分红|利息|收益|报销|补贴|津贴|发津贴|发绩效|生活费|发工资|工资|发薪|奖金|年终奖|提现|跑单|兼职|副业|抢红包|收红包|领红包|红包|收入/g;
    const EXPENSE_RE = /买入|买进|买了|买个|买瓶|买杯|买点|买菜|买饭|买书|买药|买衣服|买东西|购买|采购|下单|买单|买|花了|花掉|花费|付了|付款|支付|消费|扣款|扣费|支出|给了|交了|缴了|交房租|交水电|交物业|交话费|充了|充话费|充流量|充值|续费|订阅|外卖|点外卖|点餐|点单|点了|小卖部|好特卖|吃了|吃早饭|吃午饭|吃晚饭|吃饭|吃夜宵|吃|喝了|喝|打车|坐地铁|坐公交|加油|停车费|停车|过路费|洗车|修车|保养|理发|剪头|看电影|看病|挂号|体检|寄快递|发快递|租房|逛超市|请客|随礼|还花呗|还白条|还借呗|还信用卡/g;
    let lastIncomeIdx = -1;
    let m;
    while ((m = INCOME_RE.exec(maskedForSell)) !== null) {
      lastIncomeIdx = m.index + m[0].length;
    }
    let lastExpenseIdx = -1;
    while ((m = EXPENSE_RE.exec(maskedForBuy)) !== null) {
      lastExpenseIdx = m.index + m[0].length;
    }
    if (lastIncomeIdx < 0 && lastExpenseIdx < 0) return void 0;
    if (lastIncomeIdx >= 0 && lastExpenseIdx < 0) return "income";
    if (lastExpenseIdx >= 0 && lastIncomeIdx < 0) return "expense";
    return lastIncomeIdx > lastExpenseIdx ? "income" : "expense";
  }
  function matchesCategoryKeyword(lowerText, lowerKw) {
    if (!lowerKw) return false;
    if (!/^[a-z0-9]+$/i.test(lowerKw)) return lowerText.includes(lowerKw);
    let idx = lowerText.indexOf(lowerKw);
    while (idx >= 0) {
      const prev = idx > 0 ? lowerText[idx - 1] : "";
      const next = idx + lowerKw.length < lowerText.length ? lowerText[idx + lowerKw.length] : "";
      if (!/[a-z0-9]/i.test(prev) && !/[a-z0-9]/i.test(next)) return true;
      idx = lowerText.indexOf(lowerKw, idx + 1);
    }
    return false;
  }
  function extractDailyYieldSummary(text) {
    var _a, _b;
    if (/交易卡号|交易摘要|银行交易类型|商户名称|商品说明|付款方式|支付方式|交易单号|流水编号|收单机构/.test(text)) {
      return void 0;
    }
    const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
    const INLINE_RE = /(昨日收益|最新收益|日收益|当日收益|昨日盈亏)\s*(?:[（(][^）)\n]{1,6}[）)])?\s*[:：]?\s*([+\-−]?)\s*[¥￥]?\s*(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d{1,6}(?:[.,]\d{1,2})?)(?!\s*[%万亿])/;
    for (const ln of lines) {
      const m = ln.match(INLINE_RE);
      if (!m) continue;
      const val = parseMoneyToken(m[3]);
      if (val !== void 0 && val > 0 && val <= 1e6) {
        const sign = m[2];
        return {
          amount: val,
          direction: sign === "-" || sign === "\u2212" ? "expense" : "income",
          merchant: m[1] === "\u6628\u65E5\u76C8\u4E8F" ? "\u6628\u65E5\u6536\u76CA" : m[1]
        };
      }
    }
    const STANDALONE_MONEY_RE = /^([+\-−]?)\s*[¥￥]?\s*(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d{1,6}(?:[.,]\d{1,2})?)$/;
    const MULTI_MONEY_RE = /([+\-−]?)\s*[¥￥]?\s*(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d{1,6}(?:[.,]\d{1,2})?)/g;
    for (let i = 0; i < lines.length; i++) {
      const singleLabelM = lines[i].match(
        /^(昨日收益|最新收益|日收益|当日收益|昨日盈亏)\s*(?:[（(][^）)]{1,6}[）)])?\s*[:：]?$/
      );
      if (singleLabelM) {
        for (let j = i + 1; j <= Math.min(lines.length - 1, i + 2); j++) {
          const mm = lines[j].match(STANDALONE_MONEY_RE);
          if (!mm) continue;
          const val = parseMoneyToken(mm[2]);
          if (val !== void 0 && val > 0 && val <= 1e6) {
            const sign = mm[1];
            return {
              amount: val,
              direction: sign === "-" || sign === "\u2212" ? "expense" : "income",
              merchant: singleLabelM[1] === "\u6628\u65E5\u76C8\u4E8F" ? "\u6628\u65E5\u6536\u76CA" : singleLabelM[1]
            };
          }
        }
        continue;
      }
      const pairM = lines[i].match(
        /(累计收益|持有收益|总收益)(?:[（(][^）)]{1,6}[）)])?[\s:：/|]+(昨日收益|最新收益|当日收益|日收益|昨日盈亏)|(昨日收益|最新收益|当日收益|日收益|昨日盈亏)(?:[（(][^）)]{1,6}[）)])?[\s:：/|]+(累计收益|持有收益|总收益)/
      );
      if (pairM && i + 1 < lines.length) {
        const targetCol = pairM[2] ? 1 : 0;
        const labelText = (_b = (_a = pairM[2]) != null ? _a : pairM[3]) != null ? _b : "\u6628\u65E5\u6536\u76CA";
        const nums = [...lines[i + 1].matchAll(MULTI_MONEY_RE)];
        const picked = nums[targetCol];
        if (picked) {
          const val = parseMoneyToken(picked[2]);
          if (val !== void 0 && val > 0 && val <= 1e6) {
            const sign = picked[1];
            return {
              amount: val,
              direction: sign === "-" || sign === "\u2212" ? "expense" : "income",
              merchant: labelText === "\u6628\u65E5\u76C8\u4E8F" ? "\u6628\u65E5\u6536\u76CA" : labelText
            };
          }
        }
      }
    }
    if (/总资产|累计收益|活期\s*\+|稳健理财|固收\s*\+|余额宝|零钱通|朝朝宝|理财通|余利宝|小金库/.test(text)) {
      const SHORT_YIELD_RE = /昨日\s*[:：]?\s*([+\-−])\s*[¥￥]?\s*(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d{1,6}(?:[.,]\d{1,2})?)(?!\s*[%万亿])/;
      for (const ln of lines) {
        const m = ln.match(SHORT_YIELD_RE);
        if (!m) continue;
        const val = parseMoneyToken(m[2]);
        if (val !== void 0 && val > 0 && val <= 1e6) {
          return {
            amount: val,
            direction: m[1] === "-" || m[1] === "\u2212" ? "expense" : "income",
            merchant: "\u6628\u65E5\u6536\u76CA"
          };
        }
      }
    }
    return void 0;
  }
  function parseSentence(input, categories, accounts, kind = "expense", now = Date.now(), parseRules = []) {
    var _a, _b, _c, _d, _e, _f, _g, _h, _i, _j, _k, _l, _m, _n, _o, _p, _q, _r, _s, _t, _u, _v, _w, _x, _y, _z, _A, _B, _C, _D, _E, _F, _G, _H, _I, _J, _K, _L, _M, _N, _O, _P, _Q, _R, _S, _T, _U;
    const pre = applyPreParseRules((input != null ? input : "").trim(), parseRules);
    let text = stripOcrNoise(pre.cleanedInput);
    let structuredTitle;
    let structuredAmount;
    let structuredDir;
    {
      const strippedLines = [];
      for (const rawLine of text.split("\n")) {
        const trimmedLine = rawLine.trim();
        if (trimmedLine.startsWith("[\u4E3B\u6807\u9898]")) {
          const val = trimmedLine.slice("[\u4E3B\u6807\u9898]".length).replace(/[:：\s]*[♡♥❤🤍🩷○◯]?\s*(?:已?喜欢|已?关注|去逛逛)\s*[>＞›]*\s*$/, "").trim();
          if (val) structuredTitle = val;
          continue;
        }
        if (trimmedLine.startsWith("[\u4E3B\u91D1\u989D]")) {
          const aRaw = trimmedLine.slice("[\u4E3B\u91D1\u989D]".length).trim();
          const normAmt = aRaw.replace(/(\d)[·•](\d{2})0(?!\d)/g, "$1.$2").replace(/(\d)[·•](\d{1,2})(?!\d)/g, "$1.$2").replace(/[·•\s]/g, "").replace(/(?<=[+\-¥￥])[Oo](?=[.,]?\d)/g, "0").replace(/(?<=[+\-¥￥])[lI](?=[.,]?\d)/g, "1").replace(/\bO\./g, "0.").replace(/(?<=\d\.\d{2})[0OoQq@]+$/g, "").replace(/＋/g, "+").replace(/[－–—−]/g, "-").trim();
          if (/^[+]|^[¥￥][+]/.test(normAmt)) structuredDir = "income";
          else if (/^[-−]|^[¥￥][-−]/.test(normAmt)) structuredDir = "expense";
          const numM = normAmt.match(/([1-9]\d{0,2}(?:,\d{3})+(?:\.\d{1,2})?|\d{1,7}(?:[.,]\d{1,2}0?)?)/);
          if (numM) {
            const v = parseMoneyToken(numM[1]);
            if (v !== void 0 && v > 0 && v <= MAX_REASONABLE_AMOUNT) {
              structuredAmount = v;
            }
          }
          continue;
        }
        strippedLines.push(rawLine);
      }
      if (structuredTitle !== void 0 || structuredAmount !== void 0) {
        text = strippedLines.join("\n").trim();
      }
    }
    const original = text;
    const trace = [];
    const result = { merchant: "", hits: [] };
    if (!text && !structuredTitle && structuredAmount === void 0) return result;
    if (pre.matchedIds.length > 0) {
      trace.push(`\u524D\u7F6E\u89E3\u6790\u89C4\u5219\u547D\u4E2D ${pre.matchedIds.length} \u6761`);
    }
    if (pre.directionOverride) {
      result.direction = pre.directionOverride;
      trace.push(`\u524D\u7F6E\u65B9\u5411\u89C4\u5219\u9501\u5B9A\u65B9\u5411 \u2192 ${pre.directionOverride}`);
    }
    const receipt = parseReceipt(text);
    const dailyYield = !receipt ? extractDailyYieldSummary(original) : void 0;
    const nonEmptyLines = original.split("\n").map((l) => l.trim()).filter(Boolean);
    const isShortSentence = !receipt && !dailyYield && nonEmptyLines.length <= 2 && original.length <= 80;
    let spokenTime;
    const exactBillDate = extractBillDate(original, now);
    if (!exactBillDate && isShortSentence) {
      spokenTime = parseSpokenDateTime(original, now);
    }
    const applePayMatch = !receipt && !dailyYield ? original.match(
      /通过\s*Apple\s*Pay\s*在\s*([^\n¥￥]{1,28}?)\s*(?:消费|支付|付款)\s*[¥￥]?\s*(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{1,7}(?:[.,]\d{1,2})?)/i
    ) : null;
    const applePayMerchant = (_a = applePayMatch == null ? void 0 : applePayMatch[1]) == null ? void 0 : _a.trim();
    const applePayAmount = applePayMatch ? parseMoneyToken(applePayMatch[2]) : void 0;
    let amountRange;
    let receiptMerchant;
    let matchText = text;
    if (dailyYield) {
      result.amount = dailyYield.amount;
      if (!pre.directionOverride) result.direction = dailyYield.direction;
      receiptMerchant = dailyYield.merchant;
      matchText = `${dailyYield.merchant} ${original}`;
      trace.push(`\u7406\u8D22\u603B\u89C8\u6536\u76CA\u8BC6\u522B: \u300C${dailyYield.merchant}\u300D \u91D1\u989D ${dailyYield.amount} \u65B9\u5411 ${(_b = result.direction) != null ? _b : dailyYield.direction}`);
    } else if (structuredAmount !== void 0) {
      result.amount = structuredAmount;
      if (receipt) {
        receiptMerchant = receipt.merchant;
        matchText = [receipt.merchant, receipt.goods, receipt.payMethod].filter(Boolean).join(" ");
      } else if (!structuredDir && !pre.directionOverride) {
        const { range } = extractAmount(text);
        if (range) amountRange = range;
      }
      trace.push(`\u7ED3\u6784\u5316\u4E3B\u91D1\u989D\u63D0\u53D6: ${structuredAmount}`);
    } else if (receipt) {
      result.amount = receipt.amount;
      if (!pre.directionOverride && receipt.direction) result.direction = receipt.direction;
      receiptMerchant = receipt.merchant;
      matchText = [receipt.merchant, receipt.goods, receipt.payMethod].filter(Boolean).join(" ");
      trace.push(
        `\u6536\u636E\u7ED3\u6784\u89E3\u6790: \u5546\u6237\u300C${receipt.merchant || "\u7A7A"}\u300D \u91D1\u989D ${(_c = receipt.amount) != null ? _c : "\u7A7A"} \u65B9\u5411 ${(_d = receipt.direction) != null ? _d : "\u672A\u5B9A"}`
      );
    } else if (applePayAmount !== void 0 && applePayMerchant) {
      result.amount = applePayAmount;
      if (!pre.directionOverride) result.direction = "expense";
      receiptMerchant = applePayMerchant;
      matchText = applePayMerchant;
      trace.push(`Apple Pay \u901A\u77E5\u6A21\u677F\u547D\u4E2D: \u5546\u6237\u300C${applePayMerchant}\u300D \u91D1\u989D ${applePayAmount}`);
    } else {
      const amountSource = (spokenTime == null ? void 0 : spokenTime.clockSpan) ? text.slice(0, spokenTime.clockSpan[0]) + " ".repeat(Math.max(0, spokenTime.clockSpan[1] - spokenTime.clockSpan[0])) + text.slice(spokenTime.clockSpan[1]) : text;
      const scaleMoney = isShortSentence ? extractSpokenScaleMoney(amountSource) : void 0;
      if (scaleMoney) {
        result.amount = scaleMoney.amount;
        amountRange = scaleMoney.range;
        text = text.slice(0, scaleMoney.range[0]) + " " + text.slice(scaleMoney.range[1]);
        trace.push(`\u53E3\u8BED\u7F29\u5199\u91D1\u989D\u63D0\u53D6: ${result.amount}`);
      } else {
        const { amount, range } = extractAmount(amountSource);
        if (amount !== void 0) {
          result.amount = amount;
          if (range) {
            amountRange = range;
            text = text.slice(0, range[0]) + " " + text.slice(range[1]);
          }
        } else if (isShortSentence) {
          const zhMoney = extractSpokenChineseMoney(amountSource);
          if (zhMoney) {
            result.amount = zhMoney.amount;
            amountRange = zhMoney.range;
            text = text.slice(0, zhMoney.range[0]) + " " + text.slice(zhMoney.range[1]);
          }
        }
        trace.push(`\u6587\u672C\u91D1\u989D\u63D0\u53D6: ${(_e = result.amount) != null ? _e : "\u672A\u8BC6\u522B"}`);
      }
    }
    if (!result.direction) {
      const typeLine = original.match(/(?:交易类型|交易类别)\s*[:：]?\s*(支出|消费|收入|入账|转入|转出|存入|支取)/);
      if (typeLine) {
        result.direction = typeLine[1] === "\u652F\u51FA" || typeLine[1] === "\u6D88\u8D39" || typeLine[1] === "\u8F6C\u51FA" || typeLine[1] === "\u652F\u53D6" ? "expense" : "income";
        trace.push(`\u65B9\u5411: \u5339\u914D\u300C\u4EA4\u6613\u7C7B\u578B/\u7C7B\u522B:${typeLine[1]}\u300D \u2192 ${result.direction}`);
      }
    }
    const isOwnWalletWithdraw = /零钱提现|余额提现|微信提现|支付宝提现|京东余额提现|提现至|到账银行卡/.test(original);
    const isPlatformRewardWithdraw = !isOwnWalletWithdraw && (/极速版提现|(?:抖音|快手|番茄|头条|今日头条|小红书|百度|拼多多|趣头条|红果)(?:极速版|小说|短剧|任务|活动|金币|红包|收益|创作|激励|众包|推广)?(?:提现|返现|赏金)|(?:支付宝|微信)(?:任务|活动|金币|红包|收益|赏金)(?:提现|返现|赏金)|(?:任务|收益|奖励|金币|佣金|返现|红包|签到|活动|赏金|零工|众包)提现/.test(
      original
    ) || /提现/.test(original) && /[\u4e00-\u9fa5][*＊]{2,}.*公[*＊]/.test(original));
    if (!pre.directionOverride && (/转账给自己/.test(original) && !isPlatformRewardWithdraw || /京东余额提现|零钱提现|余额提现/.test(original) && /提现至|到账银行卡|到账方式/.test(original))) {
      result.direction = "transfer";
      trace.push("\u65B9\u5411: \u547D\u4E2D\u300C\u8F6C\u8D26\u7ED9\u81EA\u5DF1 / \u81EA\u6709\u94B1\u5305\u63D0\u73B0\u81F3\u94F6\u884C\u5361\u300D \u2192 transfer");
    }
    if (!pre.directionOverride && /基金申购|基金赎回|基金转换|单次转入|单次转出|自动转入|自动转出|转入余额宝|转入零钱通|零钱通转出|余额宝转出|转出至|转出到/.test(
      original
    ) && !/退款|退货|还款|商家转账|他人转入/.test(original)) {
      result.direction = "transfer";
      trace.push("\u65B9\u5411: \u547D\u4E2D\u5168\u6587\u5F3A\u4E92\u8F6C\u8BCD\uFF08\u7533\u8D2D/\u8F6C\u5165\u96F6\u94B1\u901A/\u8F6C\u5165\u4F59\u989D\u5B9D\u7B49\uFF09 \u2192 transfer");
    }
    if (!pre.directionOverride && result.direction !== "transfer" && /主动还款|白条主动还款|还款成功|还款到\s*[:：]?\s*(?:放心借|花呗|借呗|美团月付|京东白条|抖音月付|微粒贷)|消费场景\s*[:：]?\s*还款/.test(
      original
    ) && !/计入\d{4}年\d{1,2}月账单[，,]?\s*还款日/.test(original)) {
      const REPAY_LIABILITY_NAMES = ["\u7F8E\u56E2\u6708\u4ED8", "\u4EAC\u4E1C\u767D\u6761", "\u6296\u97F3\u6708\u4ED8", "\u5FEB\u624B\u6708\u4ED8", "\u653E\u5FC3\u501F", "\u82B1\u5457", "\u501F\u5457", "\u5FAE\u7C92\u8D37", "\u7F8E\u56E2\u501F\u94B1", "\u4EAC\u4E1C\u91D1\u6761", "\u7F51\u5546\u8D37"];
      const hasNamedLiability = REPAY_LIABILITY_NAMES.some(
        (n) => (original.includes(n) || n === "\u4EAC\u4E1C\u767D\u6761" && original.includes("\u767D\u6761")) && accounts.some((a) => a.name === n || a.name.includes(n))
      );
      if (hasNamedLiability) {
        result.direction = "transfer";
        trace.push("\u65B9\u5411: \u547D\u4E2D\u6307\u540D\u4FE1\u8D37/\u6708\u4ED8\u4E3B\u52A8\u8FD8\u6B3E \u2192 transfer");
      }
    }
    if (!pre.directionOverride && result.direction !== "transfer" && /信用卡/.test(original) && /信用卡还款|还信用卡|还款成功|本次已还|已还金额|自动还款/.test(original) && !/计入\d{4}年\d{1,2}月账单[，,]?\s*还款日/.test(original) && !/消费|买|购物/.test((_f = original.split("\n")[0]) != null ? _f : "")) {
      result.direction = "transfer";
      trace.push("\u65B9\u5411: \u547D\u4E2D\u4FE1\u7528\u5361\u8FD8\u6B3E\u901A\u77E5/\u56DE\u5355 \u2192 transfer");
    }
    if (!pre.directionOverride && result.direction !== "transfer" && /数字人民币|数币/.test(original) && /充钱包|存银行|兑出|兑回/.test(original)) {
      result.direction = "transfer";
      trace.push("\u65B9\u5411: \u547D\u4E2D\u6570\u5B57\u4EBA\u6C11\u5E01\u5145\u94B1\u5305/\u5B58\u94F6\u884C \u2192 transfer");
    }
    let spokenTransferPair;
    if (isShortSentence && !pre.directionOverride && !result.direction) {
      const SELF_ACC_EXACT_RE = /^(?:余额宝|零钱通|微信零钱|微信钱包|微信|支付宝余额|支付宝|零钱|花呗|借呗|白条|京东白条|京东钱包|美团月付|美团钱包|抖音月付|抖音钱包|快手月付|放心借|微粒贷|数字人民币|数币|云闪付|活期\+|朝朝宝|(?:中国)?(?:招商|招行|建设|建行|工商|工行|农业|农行|中国|中行|交通|交行|微众|邮储|邮政|浦发|中信|兴业|广发|平安|光大|民生|华夏|北京|上海|江苏|宁波|南京|杭州|成都|大连)(?:银行)?(?:储蓄卡|信用卡|借记卡|银行卡|一卡通)?|信用卡|储蓄卡|借记卡)$/;
      const LIABILITY_EXACT_RE = /^(?:花呗|借呗|白条|京东白条|美团月付|抖音月付|快手月付|放心借|微粒贷|美团借钱|京东金条|网商贷|(?:中国)?(?:招商|招行|建设|建行|工商|工行|农业|农行|中国|中行|交通|交行|微众|邮储|邮政|浦发|中信|兴业|广发|平安|光大|民生|华夏)?(?:银行)?信用卡|信用卡)$/;
      const matchesKnownOrUserAcc = (s) => {
        const t = s.trim();
        if (t.length < 2 || t.length > 16) return false;
        return SELF_ACC_EXACT_RE.test(t) || accounts.some((a) => a.name === t);
      };
      const matchesLiabilityAcc = (s) => {
        const t = s.trim();
        if (t.length < 2 || t.length > 16) return false;
        return LIABILITY_EXACT_RE.test(t) || accounts.some((a) => (a.kind === "liability" || a.cardType === "credit") && a.name === t);
      };
      const cleanSide = (s) => s.replace(/^(?:从|用|把|将)\s*/, "").replace(/\s*[-−+]?\s*[¥￥]?\s*\d[\d,]*(?:\.\d{1,2})?\s*[kKwW万千百元块钱]*\s*$/, "").trim();
      const firstLine = original.trim();
      const mSpokenTr = (_g = firstLine.match(
        /^(?:从|把|用)?\s*([^\s\d,，。]{2,14}?)\s*(?:转入|转到|转至|转账到|转账至|提现到|提现至|转)\s*([^\s\d,，。]{2,14})/
      )) != null ? _g : firstLine.match(
        /^(?:用|从)?\s*([^\s\d,，。]{2,14}?)\s*(?:还了?|还款到|还款至)\s*([^\s\d,，。]{2,14})/
      );
      if (mSpokenTr) {
        const isRepayVerb = /还/.test(mSpokenTr[0]);
        const fromCand = cleanSide(mSpokenTr[1]);
        const toCand = cleanSide(mSpokenTr[2]);
        const valid = isRepayVerb ? matchesKnownOrUserAcc(fromCand) && matchesLiabilityAcc(toCand) : matchesKnownOrUserAcc(fromCand) && matchesKnownOrUserAcc(toCand);
        if (valid && fromCand !== toCand) {
          spokenTransferPair = { fromText: fromCand, toText: toCand };
          result.direction = "transfer";
          trace.push(`\u65B9\u5411: \u5355\u884C\u53E3\u8BED\u4E92\u8F6C\u300C${fromCand} \u2192 ${toCand}\u300D \u2192 transfer`);
        }
      }
    }
    if (!result.direction && /先用后付|自动扣款|免密扣款|自动扣费/.test(original)) {
      result.direction = "expense";
      trace.push("\u65B9\u5411: \u547D\u4E2D\u514D\u5BC6/\u5148\u7528\u540E\u4ED8 \u2192 expense");
    }
    if (!result.direction && !pre.directionOverride && (/银联代付|跨行代付|代发工资|薪资代发|提现到账|快捷代付|音符提现|极速版提现|商家转账/.test(original) || /提现成功/.test(original) && !/京东余额提现|零钱提现|余额提现/.test(original)) && !/基金申购|基金赎回|单次转入|自动转入|转账给自己/.test(original)) {
      result.direction = "income";
      trace.push("\u65B9\u5411: \u547D\u4E2D\u5546\u5BB6\u8F6C\u8D26/\u94F6\u884C\u4EE3\u4ED8/\u63D0\u73B0\u6536\u5165 \u2192 income");
    }
    if (!result.direction && structuredDir) {
      result.direction = structuredDir;
      trace.push(`\u65B9\u5411: \u7ED3\u6784\u5316\u4E3B\u91D1\u989D\u7B26\u53F7 \u2192 ${structuredDir}`);
    }
    if (!result.direction && !pre.directionOverride) {
      const head = original.slice(0, 500).replace(/他人转入/g, "");
      const hasMerchantField = /商户名称/.test(head);
      const transferHeadMatch = head.match(/转入|转出|自动转|单次转入|申购|赎回|基金转换|转存/);
      if (!hasMerchantField && transferHeadMatch) {
        const hitLine = (_h = head.split("\n").map((l) => l.trim()).find((l) => l.includes(transferHeadMatch[0]))) != null ? _h : transferHeadMatch[0];
        result.direction = "transfer";
        trace.push(
          `\u65B9\u5411: \u524D500\u5B57\u672A\u89C1\u300C\u5546\u6237\u540D\u79F0\u300D\u4E14\u542B\u300C${transferHeadMatch[0]}\u300D(\u884C: ${hitLine.slice(0, 24)}) \u2192 transfer`
        );
      }
    }
    if (!result.direction && !pre.directionOverride) {
      const transferStrong = /单次转入|单次转出|自动转入|自动转出|转入余额宝|转入零钱通|转出至|转出到|转账成功/.test(original) || /转账金额/.test(original) && /收款账户|收款人/.test(original);
      if (transferStrong) {
        result.direction = "transfer";
        trace.push("\u65B9\u5411: \u547D\u4E2D\u5168\u6587\u8F6C\u8D26\u5F3A\u7EBF\u7D22 \u2192 transfer");
      }
    }
    if (!result.direction && isShortSentence) {
      const signMatch = original.trim().match(/^([+\-−])\s*[¥￥]?\s*\d/);
      if (signMatch) {
        result.direction = signMatch[1] === "+" ? "income" : "expense";
      } else {
        const spokenDir = detectSentenceDirection(original);
        if (spokenDir) {
          result.direction = spokenDir;
          trace.push(`\u65B9\u5411: \u4E00\u53E5\u8BDD\u52A8\u8BCD\u8BC6\u522B \u2192 ${spokenDir}`);
        }
      }
    }
    if (!result.direction && amountRange) {
      const [a0] = amountRange;
      const lineStart = original.lastIndexOf("\n", a0) + 1;
      const nl = original.indexOf("\n", a0);
      const thisLine = original.slice(lineStart, nl < 0 ? void 0 : nl);
      const prevNl = original.lastIndexOf("\n", lineStart - 2);
      const prevLine = original.slice(prevNl + 1, lineStart).trim();
      const line = `${prevLine} ${thisLine}`;
      const signMatch = thisLine.trim().match(/^([+\-−])\s*[¥￥]?\s*\d/);
      if (signMatch) {
        result.direction = signMatch[1] === "+" ? "income" : "expense";
      } else {
        const lineDir = detectSentenceDirection(line);
        if (lineDir) result.direction = lineDir;
      }
    }
    {
      const tail = extractBillCardTail(original);
      if (tail) result.cardTail = tail;
    }
    const payValues = (() => {
      const ls = original.split("\n").map((l) => l.trim());
      const PAY_LABEL = /^(付款方式|支付方式|付款账户|支付账户|付款卡|付款银行卡|交易卡号|交易账户|收款方式|到账方式|原路退回至|退回账户|卡号|银行卡|扣款账户|扣款卡|支付卡|出账账户)\s*[:：]?/;
      const PAY_STRONG = /余额|零钱|一卡通|卡|银行|宝|活期|花呗|借呗|白条|信用购|金条|分付|微粒贷|月付|放心借|借钱|小金库|小金罐|零花钱|Q币|q币|闪付|云闪付|数币|数字人民币|钱包|储蓄|信用|借记|亲属卡|亲情卡|亲密卡|Apple Pay|apple pay|applepay|医保|朝朝宝/;
      const PAY_WEAK = /支付|微信|支付宝|pay|Pay/;
      const out = [];
      for (let i = 0; i < ls.length; i++) {
        if (!PAY_LABEL.test(ls[i])) continue;
        const same = ls[i].replace(PAY_LABEL, "").replace(/^[:：\s]+/, "").trim();
        if (same && !isLabelLine(same)) {
          out.push(same);
          continue;
        }
        let weak;
        for (let j = i + 1; j < Math.min(ls.length, i + 20); j++) {
          const v = ls[j];
          if (!v || isLabelLine(v) || isJunkValue(v)) continue;
          if (/有限公司|支付机构|股份有限公司|科技有限/.test(v)) continue;
          if (PAY_STRONG.test(v)) {
            out.push(v);
            break;
          }
          if (!weak && PAY_WEAK.test(v) && v.length <= 8 && !/大学|学院|公司|店|商户|无感/.test(v)) {
            weak = v;
          }
        }
        if (weak && !out.includes(weak)) out.push(weak);
      }
      if (out.length > 0) return out;
      const paired = pairLabelValues(ls);
      const fromPair = PAY_FIELDS.map((f) => paired[f]).filter(Boolean);
      return fromPair.length > 0 ? fromPair : fieldValues(ls, PAY_FIELDS);
    })();
    const primaryPayValues = payValues.map((pv) => {
      const subAmtMatches = pv.match(/[（(]\s*\d+\.\d{1,2}\s*元?\s*[)）]/g);
      if (!subAmtMatches || subAmtMatches.length < 2) return pv;
      const parts = pv.split(/(?<!活期|活钱)\s*\+\s*/).map((s) => s.trim()).filter(Boolean);
      if (parts.length < 2) return pv;
      let bestPart = pv;
      let bestAmt = -1;
      for (const part of parts) {
        if (/^(?:红包|优惠券|立减金|积分|淘金币|集分宝)/.test(part)) continue;
        const amtM = part.match(/[（(]\s*(\d+\.\d{1,2})\s*元?\s*[)）]/);
        const amt = amtM ? Number(amtM[1]) : 0;
        if (amt > bestAmt) {
          bestAmt = amt;
          bestPart = part.replace(/[（(]\s*\d+\.\d{1,2}\s*元?\s*[)）]\s*$/, "").trim();
        }
      }
      if (bestPart !== pv) {
        trace.push(`\u7EC4\u5408\u652F\u4ED8\u9501\u5B9A\u4E3B\u6263\u6B3E\u901A\u9053: \u300C${bestPart}\u300D(\xA5${bestAmt.toFixed(2)})`);
      }
      return bestPart;
    });
    if (primaryPayValues.length > 0 && primaryPayValues[0] !== payValues[0]) {
      const primaryTail = extractBillCardTail(`\u4ED8\u6B3E\u65B9\u5F0F ${primaryPayValues[0]}`);
      if (primaryTail) result.cardTail = primaryTail;
    }
    result.payText = primaryPayValues.join(" ");
    const accSource = `${text} ${primaryPayValues.join(" ")}`;
    const byTail = result.cardTail && accounts.find((a) => a.cardTail === result.cardTail);
    const paySource = primaryPayValues.join(" ");
    const isCreditAcc = (a) => a.cardType === "credit" || a.kind === "liability" || /信用卡/.test(a.name);
    const rankAccounts = (list, sourceText) => {
      const wantCredit = /信用卡/.test(sourceText);
      const wantDebit = /储蓄卡|借记卡/.test(sourceText);
      return [...list].sort((a, b) => {
        const lenDiff = b.name.length - a.name.length;
        if (lenDiff !== 0) return lenDiff;
        if (wantCredit) return Number(isCreditAcc(b)) - Number(isCreditAcc(a));
        if (wantDebit) return Number(!isCreditAcc(b)) - Number(!isCreditAcc(a));
        return 0;
      });
    };
    const inPay = rankAccounts(
      accounts.filter((a) => paySource.includes(a.name)),
      paySource
    );
    const inAll = rankAccounts(
      accounts.filter((a) => accSource.includes(a.name)),
      accSource
    );
    const matched = byTail ? [byTail] : inPay.length > 0 ? inPay : payValues.length > 0 ? [] : inAll;
    const matchedAccountTokens = [];
    if (matched.length > 0) {
      result.account = matched[0];
      result.hits.push(matched[0].name);
      matchedAccountTokens.push(matched[0].name);
      text = dropPhrase(text, matched[0].name);
    } else {
      const BANK_WORDS = [
        "\u4E2D\u56FD\u90AE\u653F\u50A8\u84C4\u94F6\u884C",
        "\u90AE\u653F\u50A8\u84C4\u94F6\u884C",
        "\u5FAE\u4F17\u94F6\u884C",
        "\u7F51\u5546\u94F6\u884C",
        "\u62DB\u5546\u94F6\u884C",
        "\u5DE5\u5546\u94F6\u884C",
        "\u5EFA\u8BBE\u94F6\u884C",
        "\u519C\u4E1A\u94F6\u884C",
        "\u4E2D\u56FD\u94F6\u884C",
        "\u4EA4\u901A\u94F6\u884C",
        "\u90AE\u50A8\u94F6\u884C",
        "\u6D66\u53D1\u94F6\u884C",
        "\u4E2D\u4FE1\u94F6\u884C",
        "\u6C11\u751F\u94F6\u884C",
        "\u5174\u4E1A\u94F6\u884C",
        "\u5149\u5927\u94F6\u884C",
        "\u5E73\u5B89\u94F6\u884C",
        "\u534E\u590F\u94F6\u884C",
        "\u5E7F\u53D1\u94F6\u884C",
        "\u5317\u4EAC\u94F6\u884C",
        "\u4E0A\u6D77\u94F6\u884C",
        "\u6C5F\u82CF\u94F6\u884C",
        "\u5B81\u6CE2\u94F6\u884C",
        "\u5357\u4EAC\u94F6\u884C",
        "\u676D\u5DDE\u94F6\u884C",
        "\u6210\u90FD\u94F6\u884C",
        "\u957F\u6C99\u94F6\u884C",
        "\u90D1\u5DDE\u94F6\u884C",
        "\u897F\u5B89\u94F6\u884C",
        "\u9752\u5C9B\u94F6\u884C",
        "\u5927\u8FDE\u94F6\u884C",
        "\u76DB\u4EAC\u94F6\u884C",
        "\u54C8\u5C14\u6EE8\u94F6\u884C",
        "\u5929\u6D25\u94F6\u884C",
        "\u9F50\u9C81\u94F6\u884C",
        "\u4E2D\u539F\u94F6\u884C",
        "\u6E56\u5317\u94F6\u884C",
        "\u5E7F\u5DDE\u94F6\u884C",
        "\u4E5D\u6C5F\u94F6\u884C",
        "\u6842\u6797\u94F6\u884C",
        "\u5317\u90E8\u6E7E\u94F6\u884C",
        "\u91CD\u5E86\u94F6\u884C",
        "\u5FBD\u5546\u94F6\u884C",
        "\u6D59\u5546\u94F6\u884C",
        "\u6E24\u6D77\u94F6\u884C",
        "\u6052\u4E30\u94F6\u884C",
        "\u65B0\u7F51\u94F6\u884C",
        "\u767E\u4FE1\u94F6\u884C",
        "\u4F17\u90A6\u94F6\u884C",
        "\u82CF\u5B81\u94F6\u884C",
        "\u519C\u5546\u94F6\u884C",
        "\u519C\u6751\u4FE1\u7528\u793E",
        "\u90AE\u653F\u50A8\u84C4",
        "\u5FAE\u4F17",
        "\u7F51\u5546",
        "\u62DB\u5546",
        "\u62DB\u884C",
        "\u5DE5\u5546",
        "\u5DE5\u884C",
        "\u5EFA\u8BBE",
        "\u5EFA\u884C",
        "\u519C\u4E1A",
        "\u519C\u884C",
        "\u4E2D\u884C",
        "\u4EA4\u901A",
        "\u4EA4\u884C",
        "\u90AE\u50A8",
        "\u6D66\u53D1",
        "\u4E2D\u4FE1",
        "\u6C11\u751F",
        "\u5174\u4E1A",
        "\u5149\u5927",
        "\u5E73\u5B89",
        "\u534E\u590F",
        "\u5E7F\u53D1"
      ];
      const SHORT_SENTENCE_SAFE_BANKS = BANK_WORDS.filter(
        (w) => w.endsWith("\u94F6\u884C") || w === "\u519C\u6751\u4FE1\u7528\u793E" || w === "\u90AE\u653F\u50A8\u84C4" || ["\u5FAE\u4F17", "\u7F51\u5546", "\u62DB\u884C", "\u5DE5\u884C", "\u5EFA\u884C", "\u519C\u884C", "\u4E2D\u884C", "\u4EA4\u884C", "\u90AE\u50A8", "\u6D66\u53D1", "\u4E2D\u4FE1", "\u5174\u4E1A", "\u5E7F\u53D1"].includes(w)
      );
      const bankSearchText = payValues.length > 0 ? payValues.join(" ") : isShortSentence ? text : "";
      const bankDict = payValues.length > 0 ? BANK_WORDS : SHORT_SENTENCE_SAFE_BANKS;
      const wantCredit = /信用卡/.test(bankSearchText);
      const wantDebit = /储蓄卡|借记卡/.test(bankSearchText);
      const bankHit = bankSearchText ? bankDict.find((w) => bankSearchText.includes(w)) : void 0;
      if (bankHit) {
        const bankHitKey = normalizeBankKey(bankHit);
        const matchesBank = (a) => a.name.includes(bankHit) || !!bankHitKey && (a.group === "bank" || !!a.bankId || /银行|储蓄卡|借记卡|信用卡/.test(a.name)) && normalizeBankKey(a.name) === bankHitKey;
        const acc = (_i = accounts.find(
          (a) => matchesBank(a) && (!wantCredit || isCreditAcc(a)) && (!wantDebit || !isCreditAcc(a))
        )) != null ? _i : accounts.find(matchesBank);
        if (acc) {
          result.account = acc;
          result.hits.push(bankHit);
          matchedAccountTokens.push(bankHit);
          for (const suf of ["\u4FE1\u7528\u5361", "\u50A8\u84C4\u5361", "\u501F\u8BB0\u5361", "\u94F6\u884C\u5361"]) {
            if (bankSearchText.includes(bankHit + suf)) {
              matchedAccountTokens.push(bankHit + suf);
            }
          }
        }
      }
    }
    if (!result.account) {
      const findAccount = (name) => {
        var _a2, _b2, _c2;
        return (_c2 = (_b2 = (_a2 = accounts.find((a) => a.name === name)) != null ? _a2 : accounts.find((a) => a.name === name.replace(/储蓄卡$|信用卡$/, ""))) != null ? _b2 : accounts.find((a) => name.startsWith(a.name) && a.name.length >= 2)) != null ? _c2 : name === "\u671D\u671D\u5B9D" ? findAccount("\u62DB\u5546\u94F6\u884C\u50A8\u84C4\u5361") : void 0;
      };
      const aliasSource = (payValues.length > 0 ? paySource : accSource).replace(/零钱理财|找零钱/g, "");
      for (const [alias, realName] of ACCOUNT_ALIASES) {
        if (aliasSource.includes(alias)) {
          const acc = findAccount(realName);
          if (acc) {
            result.account = acc;
            result.hits.push(alias);
            matchedAccountTokens.push(alias);
            text = dropPhrase(text, alias);
            break;
          }
        }
      }
    }
    const billDate = exactBillDate != null ? exactBillDate : spokenTime == null ? void 0 : spokenTime.date;
    if (billDate) {
      result.date = billDate;
      trace.push(
        exactBillDate ? "\u65F6\u95F4: \u5DF2\u63D0\u53D6\u8D26\u5355\u65F6\u95F4\u6233" : `\u65F6\u95F4: \u53E3\u8BED\u65F6\u95F4\u300C${spokenTime == null ? void 0 : spokenTime.matched}\u300D\u2192 ${spokenTime == null ? void 0 : spokenTime.label}`
      );
    } else {
      trace.push("\u65F6\u95F4: \u672A\u5339\u914D\u5230\u65F6\u95F4\u884C\uFF0C\u56DE\u9000\u5F53\u524D\u65F6\u95F4");
    }
    if (spokenTime == null ? void 0 : spokenTime.stripSpan) {
      const phrase = original.slice(spokenTime.stripSpan[0], spokenTime.stripSpan[1]).trim();
      if (phrase) {
        text = isShortSentence ? text.split(phrase).join(" ") : dropPhrase(text, phrase);
      }
    }
    const goodsLine = (_j = receipt == null ? void 0 : receipt.goods) != null ? _j : pickGoodsLine(original);
    if (goodsLine) result.goods = goodsLine;
    const merchantFallback = text;
    if (result.direction === "transfer") {
      const lines = original.split("\n").map((l) => l.trim());
      const findLabeledText = (re) => {
        var _a2;
        const idx = lines.findIndex((l) => re.test(l));
        if (idx < 0) return "";
        const same = lines[idx].replace(re, "").trim();
        if (same) return same;
        return ((_a2 = lines[idx + 1]) != null ? _a2 : "").trim();
      };
      const matchAccountInText = (src, excludeId) => {
        var _a2, _b2;
        if (!src) return void 0;
        const tailM = (_a2 = src.match(/\*{2,}\s*(\d{4})\b/)) != null ? _a2 : src.match(/[（(\[]\s*(?:[\u4e00-\u9fa5A-Za-z]{0,12})?(\d{4})\s*[)）\]]/);
        if (tailM) {
          const byT = accounts.find((a) => a.id !== excludeId && a.cardTail === tailM[1]);
          if (byT) return byT;
        }
        const wantCredit = /信用卡/.test(src);
        const wantDebit = /储蓄卡|借记卡/.test(src);
        const direct = accounts.filter((a) => a.id !== excludeId && src.includes(a.name)).sort((a, b) => {
          const aMatch = wantCredit && isCreditAcc(a) || wantDebit && !isCreditAcc(a) ? 1 : 0;
          const bMatch = wantCredit && isCreditAcc(b) || wantDebit && !isCreditAcc(b) ? 1 : 0;
          return bMatch - aMatch || b.name.length - a.name.length;
        })[0];
        if (direct) return direct;
        for (const [alias, realName] of ACCOUNT_ALIASES) {
          if (src.includes(alias)) {
            const acc = (_b2 = accounts.find((a) => a.id !== excludeId && a.name === realName)) != null ? _b2 : accounts.find(
              (a) => a.id !== excludeId && a.name === realName.replace(/储蓄卡$|信用卡$/, "")
            );
            if (acc) return acc;
          }
        }
        const strippedZero = src.replace(/零钱通余额|零钱通/g, "");
        if (/零钱/.test(strippedZero)) {
          const wxCash = accounts.find((a) => a.id !== excludeId && a.name === "\u5FAE\u4FE1\u96F6\u94B1");
          if (wxCash) return wxCash;
        }
        const strippedBal = src.replace(/零钱通余额|余额宝|可用余额|账户余额|当前余额|卡内余额|活期余额/g, "");
        if (/(?:^|[^\u4e00-\u9fa5])余额(?:[^\u4e00-\u9fa5]|$)/.test(strippedBal)) {
          const aliBal = accounts.find((a) => a.id !== excludeId && a.name === "\u652F\u4ED8\u5B9D\u4F59\u989D");
          if (aliBal) return aliBal;
        }
        const key = normalizeBankKey(src);
        if (key) {
          const byBank = accounts.find(
            (a) => a.id !== excludeId && (a.group === "bank" || !!a.bankId || /银行|储蓄卡|借记卡|信用卡/.test(a.name)) && normalizeBankKey(a.name) === key
          );
          if (byBank) return byBank;
        }
        return void 0;
      };
      const payText = findLabeledText(
        /^(?:付款方式|支付方式|转入方式|转出账户|转出方式|资金来源|扣款方式|扣款账户)\s*[:：]?/
      );
      const cardText = findLabeledText(/^交易卡号\s*[:：]?/);
      const recvBankText = `${findLabeledText(/^收款银行\s*[:：]?/)} ${findLabeledText(/^收款账号\s*[:：]?/)}`.trim();
      const payBankText = `${findLabeledText(/^付款银行\s*[:：]?/)} ${findLabeledText(/^付款账号\s*[:：]?/)}`.trim();
      const withdrawToText = findLabeledText(
        /^(?:提现至|到账方式|到账银行卡|转出至|转出到|转入账户|转入至|存入至)\s*[:：]?/
      );
      const repayToText = findLabeledText(/^还款到\s*[:：]?/);
      const descLine = (_k = lines.find(
        (l) => /单次转入|单次转出|自动转入|自动转出|转入|转出/.test(l) && !/付款方式|支付方式|转入方式|转账金额|转账成功|商品说明|收款账户/.test(l)
      )) != null ? _k : "";
      let titleFromText = (_l = spokenTransferPair == null ? void 0 : spokenTransferPair.fromText) != null ? _l : "";
      let titleToText = (_m = spokenTransferPair == null ? void 0 : spokenTransferPair.toText) != null ? _m : "";
      if (!titleFromText && !titleToText) {
        for (const line of lines) {
          const mInFrom = line.match(/转入\s*([^\s\-—–－:：]{2,18})\s*[-—–－:：]?\s*来自\s*(.{1,28})$/);
          if (mInFrom) {
            titleToText = mInFrom[1].trim();
            titleFromText = mInFrom[2].trim();
            break;
          }
          const mFromTo = line.match(/^从?\s*([^\s\-—–－]{2,20})\s*转入\s*([^\s\-—–－]{2,20})$/);
          if (mFromTo && !/单次|自动|他人/.test(mFromTo[1])) {
            titleFromText = mFromTo[1].trim();
            titleToText = mFromTo[2].trim();
            break;
          }
          const mOutTo = line.match(/^从?\s*([^\s\-—–－]{2,20})\s*转出\s*[-—–－]?\s*[到至]\s*(.{1,28})$/);
          if (mOutTo && !/单次|自动/.test(mOutTo[1])) {
            titleFromText = mOutTo[1].trim();
            titleToText = mOutTo[2].trim();
            break;
          }
          const mFromOnly = line.match(/^从\s*([^\s\-—–－]{2,20})\s*转出$/);
          if (mFromOnly && !titleFromText) {
            titleFromText = mFromOnly[1].trim();
          }
        }
      }
      const creditCardLine = /信用卡/.test(original) && /还款/.test(original) ? (_n = lines.find(
        (l) => /信用卡/.test(l) && !/信用卡还款通知|扣款账户|付款方式|支付方式|付款账户/.test(l)
      )) != null ? _n : "" : "";
      const isEcnyTopUp = /数字人民币|数币/.test(original) && /充钱包|兑出/.test(original);
      const isEcnyWithdraw = /数字人民币|数币/.test(original) && /存银行|兑回/.test(original);
      const isPositiveSelfTransfer = /转账给自己/.test(original) && (structuredDir === "income" || /(?:^|\n)\s*\+\s*[¥￥]?\s*\d/.test(original));
      const isNegativeSelfTransfer = /转账给自己/.test(original) && !isPositiveSelfTransfer;
      if (isPositiveSelfTransfer) {
        result.transferFrom = matchAccountInText(payBankText);
        result.transferTo = (_p = matchAccountInText(cardText, (_o = result.transferFrom) == null ? void 0 : _o.id)) != null ? _p : result.account;
      } else if (isNegativeSelfTransfer) {
        result.transferFrom = (_q = matchAccountInText(cardText)) != null ? _q : result.account;
        result.transferTo = matchAccountInText(recvBankText, (_r = result.transferFrom) == null ? void 0 : _r.id);
      } else if (/京东余额提现/.test(original) && withdrawToText) {
        result.transferFrom = matchAccountInText("\u4EAC\u4E1C\u94B1\u5305");
        result.transferTo = matchAccountInText(withdrawToText, (_s = result.transferFrom) == null ? void 0 : _s.id);
      } else if (isEcnyTopUp) {
        result.transferFrom = (_t = matchAccountInText(payText)) != null ? _t : result.account;
        result.transferTo = matchAccountInText("\u6570\u5B57\u4EBA\u6C11\u5E01", (_u = result.transferFrom) == null ? void 0 : _u.id);
      } else if (isEcnyWithdraw) {
        result.transferFrom = matchAccountInText("\u6570\u5B57\u4EBA\u6C11\u5E01");
        result.transferTo = (_y = (_x = matchAccountInText(withdrawToText, (_v = result.transferFrom) == null ? void 0 : _v.id)) != null ? _x : matchAccountInText(payText, (_w = result.transferFrom) == null ? void 0 : _w.id)) != null ? _y : result.account;
      } else {
        const explicitTo = (_B = (_A = (_z = matchAccountInText(titleToText)) != null ? _z : matchAccountInText(repayToText)) != null ? _A : matchAccountInText(withdrawToText)) != null ? _B : matchAccountInText(creditCardLine);
        result.transferFrom = (_C = matchAccountInText(titleFromText, explicitTo == null ? void 0 : explicitTo.id)) != null ? _C : matchAccountInText(payText, explicitTo == null ? void 0 : explicitTo.id);
        if (!result.transferFrom && result.cardTail) {
          const byTail2 = accounts.find((a) => a.cardTail === result.cardTail && a.id !== (explicitTo == null ? void 0 : explicitTo.id));
          if (byTail2) result.transferFrom = byTail2;
        }
        if (!result.transferFrom && result.account && result.account.id !== (explicitTo == null ? void 0 : explicitTo.id)) {
          result.transferFrom = result.account;
        }
        if (!result.transferFrom && descLine) {
          result.transferFrom = accounts.filter(
            (a) => a.id !== (explicitTo == null ? void 0 : explicitTo.id) && /银行|储蓄卡|信用卡/.test(a.name) && descLine.includes(a.name.replace(/储蓄卡|信用卡|借记卡$/, ""))
          ).sort((a, b) => b.name.length - a.name.length)[0];
        }
        const destText = `${titleToText} ${repayToText} ${withdrawToText} ${(_D = result.goods) != null ? _D : ""} ${descLine} ${original}`;
        const isCardRepay = /还信用卡|信用卡还款/.test(original);
        result.transferTo = (_L = (_K = (_I = (_G = explicitTo && explicitTo.id !== ((_E = result.transferFrom) == null ? void 0 : _E.id) ? explicitTo : void 0) != null ? _G : matchAccountInText(titleToText, (_F = result.transferFrom) == null ? void 0 : _F.id)) != null ? _I : matchAccountInText(repayToText, (_H = result.transferFrom) == null ? void 0 : _H.id)) != null ? _K : matchAccountInText(withdrawToText, (_J = result.transferFrom) == null ? void 0 : _J.id)) != null ? _L : accounts.filter((a) => {
          var _a2;
          if (a.id === ((_a2 = result.transferFrom) == null ? void 0 : _a2.id)) return false;
          if (result.transferFrom && a.name === result.transferFrom.name) {
            const hasDistinctTail = !!a.cardTail && a.cardTail !== result.transferFrom.cardTail && original.includes(a.cardTail);
            const isRepayPair = isCardRepay && isCreditAcc(a) !== isCreditAcc(result.transferFrom);
            if (!hasDistinctTail && !isRepayPair) return false;
          }
          return destText.includes(a.name) || a.name === "\u4EAC\u4E1C\u767D\u6761" && /白条主动还款/.test(destText) || a.name === "\u5FAE\u4FE1\u96F6\u94B1" && /零钱/.test(destText.replace(/零钱通余额|零钱通/g, ""));
        }).sort((a, b) => b.name.length - a.name.length)[0];
      }
    }
    if (result.direction !== "transfer") {
      const targetKind = result.direction === "income" ? "income" : result.direction === "expense" ? "expense" : kind;
      let best;
      const catSource = dailyYield ? dailyYield.merchant : receipt ? matchText || stripLabelLines(text) : isShortSentence ? text : text.split("\n").map((l) => l.trim()).filter(
        (l) => l && !isNoiseLine(l) && !/理财非存款|活钱管理|赚到钱|稳健投资|账户查询|明细查询|信用卡申请|达标领|现金红包|已解锁.*贴纸|去兑换好礼/.test(
          l
        )
      ).join("\n") || text;
      const catSourceLower = catSource.toLowerCase();
      for (const category of leafCategories(categories)) {
        if (!category.enabled || category.kind !== targetKind) continue;
        for (const keyword of category.keywords) {
          if (!keyword) continue;
          if (!matchesCategoryKeyword(catSourceLower, keyword.toLowerCase())) continue;
          if (!best || keyword.length > best.keyword.length) {
            best = { category, keyword };
          }
        }
      }
      if (best) {
        result.category = best.category;
        result.hits.push(best.keyword);
        text = dropPhrase(text, best.keyword);
      } else if (dailyYield && targetKind === "income") {
        const enabledIncome = leafCategories(categories).filter(
          (c) => c.enabled && c.kind === "income"
        );
        const investCat = (_M = enabledIncome.find((c) => c.name === "\u6295\u8D44\u6536\u5165")) != null ? _M : enabledIncome.find((c) => /投资|理财|利息/.test(c.name));
        if (investCat) {
          result.category = investCat;
          result.hits.push(dailyYield.merchant);
        }
      }
    }
    const validStructuredTitle = !dailyYield && structuredTitle && !OPERATION_WORDS.includes(structuredTitle.trim()) && !isMaskedPersonName(structuredTitle) && !isNoiseLine(structuredTitle) ? structuredTitle : void 0;
    let picked = (_P = (_O = (_N = dailyYield == null ? void 0 : dailyYield.merchant) != null ? _N : validStructuredTitle) != null ? _O : receiptMerchant) != null ? _P : pickMerchantLine(original);
    if (validStructuredTitle) {
      trace.push(`\u7ED3\u6784\u5316\u4E3B\u6807\u9898\u63D0\u53D6: \u300C${validStructuredTitle}\u300D`);
    }
    if (!dailyYield) {
      const ls = original.split("\n").map((l) => l.trim());
      const paired = pairLabelValues(ls);
      const hasMerchantField = MERCHANT_FIELDS.some(
        (f) => ls.some((l) => {
          const t = l.trim();
          if (t === f) return true;
          if (!t.startsWith(f)) return false;
          return /^[\s:：]+/.test(t.slice(f.length));
        })
      );
      const PAYMENT_INSTITUTION_RE = /财付通|网联清算|中国银联|银联成员机构|支付宝\(中国\)|支付科技|清算有限|支付机构/;
      const NOT_MERCHANT = new RegExp(
        `\u5361|\u4F59\u989D|\u96F6\u94B1|\u6D3B\u671F|\u5B9D$|\u94F6\u884C|\\d{4}\\s?\\d{4}|^\\d+$|${PAYMENT_INSTITUTION_RE.source}`
      );
      const byPair = MERCHANT_FIELDS.map((f) => paired[f]).find(
        (v) => v && v.length >= 2 && !isLabelLine(v) && !NOT_MERCHANT.test(v)
      );
      const byScan = fieldValues(ls, MERCHANT_FIELDS).find(
        (v) => v.length >= 2 && !isLabelLine(v) && !NOT_MERCHANT.test(v)
      );
      const lastLabelIdx = ls.reduce(
        (last, l, i) => isKeyLabel(l) ? i : last,
        -1
      );
      const afterLabels = ls.slice(lastLabelIdx + 1).map((l) => l.trim()).find(
        (v) => v.length >= 2 && /[\u4e00-\u9fa5A-Za-z]/.test(v) && !isLabelLine(v) && !isJunkValue(v) && !NOT_MERCHANT.test(v)
      );
      const value = hasMerchantField ? (_Q = byPair != null ? byPair : byScan) != null ? _Q : afterLabels : void 0;
      const preferShortPicked = !!picked && !!value && (value.startsWith(picked) && value.length > picked.length && /有限公司$/.test(value) || picked === "\u7F8E\u56E2" && /三快在线/.test(value));
      if (value && !isNoiseLine(value) && !isJunkValue(value) && !preferShortPicked) {
        picked = value;
      }
    }
    if (!picked || isMaskedPersonName(picked)) {
      const ls = original.split("\n").map((l) => l.trim());
      const SUMMARY_LABELS = ["\u8F6C\u8D26\u5907\u6CE8", "\u4EA4\u6613\u6458\u8981", "\u4EA4\u6613\u5907\u6CE8", "\u9644\u8A00", "\u4ED8\u6B3E\u5907\u6CE8"];
      const GENERIC_SUMMARY = /^(?:银联无卡支付|银联在线支付|银联代付|转账|转账汇款|汇入汇款|消费|无)$/;
      for (const lb of SUMMARY_LABELS) {
        const vals = fieldValues(ls, [lb]);
        const found = vals.find((v) => v.length >= 2 && !GENERIC_SUMMARY.test(v));
        if (found) {
          const remark = found.replace(/关联订单号.*$/, "").replace(/[\s\-—]+$/, "").trim();
          if (remark.length >= 2) {
            picked = remark;
            trace.push(`\u5546\u6237: \u8131\u654F/\u7F3A\u7701\u6807\u9898\u56DE\u9000\u300C${lb}\u300D\u2192\u300C${picked}\u300D`);
            break;
          }
        }
      }
    }
    if (picked && (/北京三快在线科技/.test(picked) || picked === "\u7F8E\u56E2") && /先骑后付|美团骑行/.test(original)) {
      picked = "\u7F8E\u56E2\u9A91\u884C";
    }
    result.merchant = picked ? cleanMerchant(picked) : cleanMerchant(text);
    if (/银行|储蓄卡|信用卡|账户|余额|零钱|尾号|活期|活钱/.test(result.merchant) && !/提现/.test(result.merchant)) {
      const isRepay = /还款/.test(original);
      const goods = (_R = result.goods) != null ? _R : "";
      const goodsUsable = !isRepay && !/账单|还款|时间|编号|流水|单号/.test(goods) && goods.length > 0;
      if (goodsUsable) {
        const goodsBrand = goods.replace(/\d+/g, " ").replace(/[（(][^）)]*[）)]/g, " ").replace(/\s+/g, "").slice(0, 12);
        const isBrandLike = goodsBrand.length >= 2 && goodsBrand.length <= 12 && /^[\u4e00-\u9fa5A-Za-z·\s&-]+$/.test(goodsBrand) && !/余额|元|账户|银行|卡/.test(goodsBrand);
        result.merchant = isBrandLike ? goodsBrand : "";
      } else {
        result.merchant = "";
      }
    }
    if (result.direction === "transfer") {
      const lines = original.split("\n").map((l) => l.trim());
      const at = lines.findIndex((l) => /收款账户|收款人/.test(l));
      let recipient = "";
      if (at >= 0) {
        for (let j = at + 1; j < Math.min(lines.length, at + 4); j++) {
          const line = lines[j];
          if (!line || /^[-−+]?\s*\d/.test(line)) continue;
          const m = line.match(/^([\u4e00-\u9fa5·]{2,12})/);
          if (m) {
            recipient = m[1];
            break;
          }
        }
      }
      if (result.transferFrom && result.transferTo) {
        result.merchant = `${result.transferFrom.name} \u2192 ${result.transferTo.name}`;
      } else if (recipient) {
        result.merchant = `\u8F6C\u8D26\u7ED9 ${recipient}`;
      } else {
        result.merchant = "\u8F6C\u8D26";
      }
      trace.push(`\u5546\u6237: \u56E0\u5224\u5B9A\u4E3A transfer\uFF0C\u5546\u6237\u540D\u88AB\u8986\u76D6\u4E3A\u300C${result.merchant}\u300D`);
    }
    if (result.merchant) {
      const open = ((_S = result.merchant.match(/[（(]/g)) != null ? _S : []).length;
      const close = ((_T = result.merchant.match(/[）)]/g)) != null ? _T : []).length;
      if (open > close) {
        const ls = original.split("\n").map((l) => l.trim());
        const idx = ls.findIndex((l) => l.includes(result.merchant.slice(0, 4)));
        if (idx >= 0) {
          for (let j = idx + 1; j < Math.min(ls.length, idx + 4); j++) {
            const next = ls[j];
            if (!next || isNoiseLine(next)) continue;
            if (!/[）)]/.test(next)) continue;
            result.merchant = result.merchant + next;
            break;
          }
        }
      }
    }
    if (result.merchant && result.merchant.length <= 5) {
      const idx = original.split("\n").findIndex((l) => l.trim() === result.merchant);
      const next = idx >= 0 ? ((_U = original.split("\n")[idx + 1]) != null ? _U : "").trim() : "";
      if (/^[（(].+[）)]$/.test(next)) {
        result.merchant = result.merchant + next;
      }
    }
    if (result.merchant && !/[\u4e00-\u9fa5A-Za-z]{2}|^[A-Za-z]&[A-Za-z]$|^7[\-\s]?11$/i.test(result.merchant)) {
      result.merchant = "";
    }
    if (result.merchant) {
      result.merchant = result.merchant.replace(
        /^\s*(?:支付宝|微信(?:支付)?|财付通|银联|抖音(?:支付)?|碰一下(?:支付)?|刷掌(?:支付)?|乘车码|ETC通行费|先用后付|退款)\s*[-—·:：]\s*/,
        ""
      ).replace(/\s*[-—·]\s*(免密扣款|免密支付|消费付款|自动扣款|自动扣费|代扣|快捷支付)\s*$/, "").replace(/\s*[（(][^）)]*(无感支付|免密支付|扫码支付)[）)]\s*$/, "").replace(/\s*[（(]\s*\d{3,6}\s*[)）]\s*$/, "").replace(/\s*(商户订单|订单卡片|订单信息|订单)$/, "").replace(/\s*(?:无感支|免密支|扫码支|在线支|支付)$/, "").replace(/\s*(无感|免密|扫码|在线)$/, "").replace(/[:：\s]*[♡♥❤🤍🩷○◯]?\s*(?:已?喜欢|已?关注|去逛逛)\s*$/, "").trim();
      if (original.includes("\n")) {
        const iconPrefM = result.merchant.match(
          /^(?![新老大好爱超专官直旗真买去逛吃喝点坐打充看刷])([\u4e00-\u9fa5A-Za-z0-9]{1,2})\s*(拼多多|淘宝网?|天猫|京东|美团|饿了么|滴滴出行|星巴克|瑞幸咖啡|蜜雪冰城|霸王茶姬|麦当劳|肯德基|喜茶|奈雪的茶|盒马|山姆|哔哩哔哩|抖音|快手|小红书|中国移动|中国联通|中国电信)$/
        );
        if (iconPrefM && !/^(?:北京|上海|广州|深圳|杭州|成都|南京|武汉|西安|苏州|重庆|天津|大连|校园|企业|商家|官方|会员|精选|我的)$/.test(
          iconPrefM[1]
        )) {
          result.merchant = iconPrefM[2];
        }
      }
    }
    if (!result.merchant && /收益|利息|分红|到账/.test(original)) {
      result.merchant = "\u6536\u76CA";
    }
    if (result.direction !== "transfer" && /还款/.test(original) && (!result.merchant || /银行|储蓄卡|信用卡|账户|余额|零钱|卡$|\d{4}/.test(result.merchant))) {
      result.merchant = "\u8FD8\u6B3E";
    }
    if (!result.merchant) {
      const lines = merchantFallback.split("\n").map((l) => l.trim()).filter((l) => l && !isNoiseLine(l));
      const longest = lines.sort((a, b) => b.length - a.length)[0];
      result.merchant = cleanMerchant(longest != null ? longest : merchantFallback.split("\n")[0]);
    }
    if (result.goods && result.merchant) {
      const m = result.merchant.replace(/\s/g, "");
      const g = result.goods.replace(/\s/g, "");
      if (g.includes(m.slice(0, 4)) || m.includes(g.slice(0, 4))) {
        result.goods = void 0;
      }
    }
    if (result.direction !== "transfer") {
      result.merchant = stripAccountFromMerchant(
        result.merchant,
        result.account,
        original,
        matchedAccountTokens
      );
      if (isShortSentence && !result.merchant && merchantFallback.trim()) {
        result.merchant = stripAccountFromMerchant(
          cleanMerchant(merchantFallback),
          result.account,
          original,
          matchedAccountTokens
        );
      }
      if (isShortSentence && result.merchant) {
        let mClean = result.merchant;
        if (spokenTime == null ? void 0 : spokenTime.stripSpan) {
          const phrase = original.slice(spokenTime.stripSpan[0], spokenTime.stripSpan[1]).trim();
          if (phrase && mClean.includes(phrase)) {
            mClean = mClean.split(phrase).join(" ").trim();
          }
        }
        mClean = mClean.replace(/^(?:块钱|块|元|毛|角)\s*/, "").replace(/\s*(?:块钱|块|元)$/, "").replace(/\s*(?:AA|aa)?\s*(?:人均|每人|平摊|均摊|我出了?|自己付)\s*$/g, "").replace(/(?:一共|总共|总计)?\s*\d+(?:\.\d{1,2})?\s*(?:元|块)?\s*(?=(?:AA|aa|人均|每人))/g, " ").replace(/\d+(?:\.\d)?\s*折/g, " ").trim();
        const stripLeadingOnce = (str) => str.replace(/^\s*(?:刚才|刚刚|刚|跟)\s*/, "").replace(/^\s*(?:[一二两三四五六七八九十\d]+(?:个人|人|位))\s*/, "").replace(
          /^\s*(?:去吃了|去买了|去喝了|买了|买入|买进|买(?!菜$|书$|药$|单$)|吃了|吃(?!饭$|夜宵$|早饭$|午饭$|晚饭$)|喝了|喝|花了|花|付了|付|点了|卖了|卖掉|卖出|发了|发(?!工资$))\s*/,
          ""
        ).replace(/^\s*(?:[一二两三四五六七八九十\d]+[个杯瓶碗份张本件只斤包盒条根双套台辆])\s*/, "").trim();
        let candidate = mClean;
        for (let step = 0; step < 3; step++) {
          const next = stripLeadingOnce(candidate);
          if (!next || next === candidate || next.length < 2) break;
          candidate = next;
        }
        mClean = candidate;
        result.merchant = cleanMerchant(mClean) || result.merchant;
      }
    }
    if (parseRules.length > 0) {
      const matchedIds = applyPostParseRules(
        result,
        original,
        accounts,
        parseRules,
        pre.matchedIds
      );
      if (matchedIds.length > 0) result.matchedParseRuleIds = matchedIds;
    }
    if (trace.length > 0) result.trace = trace;
    return result;
  }
  function stripAccountFromMerchant(merchant, account, original, extraTokens = []) {
    if (!account || !merchant) return merchant;
    let out = merchant;
    const tokens = Array.from(new Set([account.name, ...extraTokens].filter(Boolean))).sort(
      (a, b) => b.length - a.length
    );
    let removedAny = false;
    for (const tok of tokens) {
      if (tok && out.includes(tok)) {
        out = out.split(tok).join(" ");
        removedAny = true;
      }
    }
    if (removedAny || account.name && original.includes(account.name)) {
      let prev = "";
      while (out !== prev) {
        prev = out;
        out = out.replace(/^\s*(?:用|使用|通过|从|在|花|化|刷|扫码|付款|支付|扣款|扣|走)\s*/, "").replace(/\s*(?:用|使用|通过|从|在|花|化|刷|扫码|付款|支付|扣款|扣|走)\s*$/, "");
      }
    }
    return cleanMerchant(out);
  }
  function extractBillCardTail(text) {
    var _a, _b;
    const original = (text != null ? text : "").toString();
    if (!original) return void 0;
    const lines = original.split("\n").map((l) => l.trim());
    const payContextLines = [];
    const PAY_CTX_RE = /付款|支付|银行卡|卡号|尾号|扣款|交易卡号|交易账户|入账账户|到账方式|收款方式|原路退回|退回账户|交易提醒|一卡通/;
    const PURE_PAY_LABEL_RE = /^(付款方式|支付方式|付款账户|支付账户|付款卡|付款银行卡|交易卡号|交易账户|到账方式|收款方式|原路退回至|退回账户|卡号|银行卡|扣款账户)[:：]?$/;
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (PAY_CTX_RE.test(l)) {
        payContextLines.push(l);
        if (PURE_PAY_LABEL_RE.test(l) && lines[i + 1]) {
          payContextLines.push(lines[i + 1]);
        }
      }
    }
    const payLineText = payContextLines.join(" ");
    const explicit = original.match(/(?:尾号|卡号|后四位|末四位)[为是:：\s]*(\d{4})(?!\d|\s*\*)/);
    const maskedInPay = payLineText.match(/\*{2,}\s*(\d{4})\b/);
    const masked = maskedInPay != null ? maskedInPay : original.match(/\*{2,}\s*(\d{4})\b/);
    const inPayText = payLineText.match(/[（(\[]\s*(?:[\u4e00-\u9fa5A-Za-z]{0,12})?(\d{4})\s*[)）\]]/);
    return (_b = (_a = explicit == null ? void 0 : explicit[1]) != null ? _a : masked == null ? void 0 : masked[1]) != null ? _b : inPayText == null ? void 0 : inPayText[1];
  }

  // src/engine.ts
  function norm(s) {
    return (s != null ? s : "").toLowerCase().trim();
  }
  function isAsciiKeyword(k) {
    return /^[a-z0-9]+$/i.test(k);
  }
  function isAsciiAlnumChar(ch) {
    if (!ch) return false;
    const c = ch.charCodeAt(0);
    return c >= 48 && c <= 57 || c >= 65 && c <= 90 || c >= 97 && c <= 122;
  }
  function exactIncludesKeyword(lowerText, lowerKeyword) {
    if (!lowerKeyword) return false;
    if (!isAsciiKeyword(lowerKeyword)) return lowerText.includes(lowerKeyword);
    let idx = lowerText.indexOf(lowerKeyword);
    while (idx >= 0) {
      const prev = idx > 0 ? lowerText[idx - 1] : "";
      const next = idx + lowerKeyword.length < lowerText.length ? lowerText[idx + lowerKeyword.length] : "";
      if (!isAsciiAlnumChar(prev) && !isAsciiAlnumChar(next)) return true;
      idx = lowerText.indexOf(lowerKeyword, idx + 1);
    }
    return false;
  }
  function fuzzyIncludes(lower, keyword) {
    if (/[a-z0-9]/i.test(keyword)) return false;
    const n = keyword.length;
    if (n < 4) return false;
    for (let i = 0; i + n <= lower.length; i++) {
      let diff = 0;
      for (let j = 0; j < n; j++) {
        if (lower[i + j] !== keyword[j]) {
          diff += 1;
          if (diff > 1) break;
        }
      }
      if (diff === 1) return true;
    }
    return false;
  }
  function correctOcrText(text, keyword) {
    const k = norm(keyword);
    const raw = text != null ? text : "";
    if (!k || /[a-z0-9]/i.test(k)) return raw;
    if (norm(raw).includes(k)) return raw;
    const kChars = [...k];
    const n = kChars.length;
    if (n < 4) return raw;
    const chars = [...raw];
    for (let i = 0; i + n <= chars.length; i++) {
      let diff = 0;
      let badAt = -1;
      for (let j = 0; j < n; j++) {
        if (norm(chars[i + j]) !== kChars[j]) {
          diff += 1;
          badAt = i + j;
          if (diff > 1) break;
        }
      }
      if (diff === 1 && badAt >= 0) {
        return [...chars.slice(0, i), keyword, ...chars.slice(i + n)].join("");
      }
    }
    return raw;
  }
  var ACCOUNT_LABEL_STOP = /* @__PURE__ */ new Set([
    "\u4ED8\u6B3E\u8D26\u6237",
    "\u4ED8\u6B3E\u65B9\u5F0F",
    "\u652F\u4ED8\u65B9\u5F0F",
    "\u652F\u4ED8\u8D26\u6237",
    "\u6536\u6B3E\u65B9",
    "\u5546\u6237\u540D\u79F0",
    "\u5BF9\u65B9\u8D26\u6237",
    "\u94F6\u884C\u5361",
    "\u5361\u53F7",
    "\u5C3E\u53F7",
    "\u4F59\u989D",
    "\u8D26\u6237",
    "\u4ED8\u6B3E"
  ]);
  function resolveAccountRule(text, rules, accounts) {
    const r = pickRule(text, rules, "account");
    if (!r) return void 0;
    return resolveAccount(r, accounts, extractCardTail(text));
  }
  var ruleIndexCache = /* @__PURE__ */ new WeakMap();
  function getIndexedRules(rules) {
    const cached = ruleIndexCache.get(rules);
    if (cached) return cached;
    const categoryEnabled = [];
    const categoryDisabledRules = [];
    const accountEnabled = [];
    const accountDisabledKeys = [];
    for (const r of rules) {
      const k = norm(r.keyword);
      if (!k) continue;
      if (r.kind === "category") {
        if (r.enabled) {
          if (r.targetId) categoryEnabled.push({ rule: r, key: k });
        } else if (!r.suppressedBy && k.length >= 2) {
          categoryDisabledRules.push({ key: k, targetId: r.targetId });
        }
      } else if (r.kind === "account") {
        if (r.enabled) {
          if ((r.targetId || r.targetName) && !ACCOUNT_LABEL_STOP.has(k)) {
            accountEnabled.push({ rule: r, key: k });
          }
        } else if (!r.suppressedBy && k.length >= 2) {
          accountDisabledKeys.push(k);
        }
      }
    }
    const indexed = {
      categoryEnabled,
      categoryDisabledRules,
      accountEnabled,
      accountDisabledKeys
    };
    ruleIndexCache.set(rules, indexed);
    return indexed;
  }
  function pickRule(text, rules, kind, allowed, sameKindCatIds) {
    var _a, _b;
    const lower = norm(text);
    if (!lower) return void 0;
    const idx = getIndexedRules(rules);
    const enabledList = kind === "category" ? idx.categoryEnabled : idx.accountEnabled;
    const disabledKeywords = kind === "category" ? idx.categoryDisabledRules.filter((d) => !sameKindCatIds || !d.targetId || sameKindCatIds.has(d.targetId)).map((d) => d.key) : idx.accountDisabledKeys;
    const disabledMatches = disabledKeywords.filter((k) => exactIncludesKeyword(lower, k));
    const textHasDisabled = disabledMatches.length > 0;
    const maskedByDisabled = (keyword) => disabledMatches.some((d) => d.length > keyword.length && d.includes(keyword));
    let best;
    let bestScore = -1;
    for (const { rule: r, key: k } of enabledList) {
      if (allowed && r.targetId && !allowed.has(r.targetId)) continue;
      if (!exactIncludesKeyword(lower, k)) continue;
      if (maskedByDisabled(k)) continue;
      const score = [...k].length * 100 + ((_a = r.priority) != null ? _a : 0);
      if (score > bestScore) {
        bestScore = score;
        best = r;
      }
    }
    if (best || kind !== "category" || textHasDisabled) return best;
    for (const { rule: r, key: k } of enabledList) {
      if (allowed && r.targetId && !allowed.has(r.targetId)) continue;
      if ([...k].length < 4 || /[a-z0-9]/i.test(k)) continue;
      if (maskedByDisabled(k)) continue;
      if (!fuzzyIncludes(lower, k)) continue;
      const score = [...k].length * 100 + ((_b = r.priority) != null ? _b : 0);
      if (score > bestScore) {
        bestScore = score;
        best = r;
      }
    }
    return best;
  }
  function classify(input, rules, categories, accounts) {
    var _a;
    const text = `${input.merchant} ${(_a = input.note) != null ? _a : ""}`;
    const accRule = pickRule(text, rules, "account");
    let accountId = input.accountId;
    if (!accountId && accRule) {
      const hit = resolveAccount(accRule, accounts, extractCardTail(text));
      if (hit) accountId = hit.id;
    }
    if (input.direction === "transfer") {
      return {
        categoryId: void 0,
        accountId,
        matchedRuleId: void 0,
        confidence: accRule ? 0.5 : 0,
        reason: accRule ? "rule" : "none"
      };
    }
    const catMap = new Map(categories.map((c) => [c.id, c]));
    const wantedKind = input.direction === "income" ? "income" : "expense";
    const sameKindCats = new Set(
      categories.filter((c) => c.kind === wantedKind).map((c) => c.id)
    );
    const allowedCats = new Set(
      categories.filter((c) => c.enabled && c.kind === wantedKind).map((c) => c.id)
    );
    const catRule = pickRule(text, rules, "category", allowedCats, sameKindCats);
    let categoryId;
    let matchedRuleId;
    if (catRule == null ? void 0 : catRule.targetId) {
      const cat = catMap.get(catRule.targetId);
      if (cat && cat.enabled && cat.kind === wantedKind) {
        categoryId = cat.id;
        matchedRuleId = catRule.id;
      }
    }
    if (categoryId) {
      return {
        categoryId,
        accountId,
        matchedRuleId,
        confidence: 0.9,
        reason: "rule"
      };
    }
    return {
      categoryId: void 0,
      accountId,
      matchedRuleId,
      confidence: accRule ? 0.5 : 0,
      reason: accRule ? "rule" : "none"
    };
  }
  function extractCardTail(text) {
    return extractBillCardTail(text);
  }
  function resolveAccount(rule, accounts, tail) {
    var _a;
    if (tail) {
      const byTail = accounts.find((a) => a.cardTail === tail);
      if (byTail) return byTail;
    }
    if (rule.targetId) {
      const byId = accounts.find((a) => a.id === rule.targetId);
      if (byId) return byId;
    }
    const tn = rule.targetName;
    if (!tn) return void 0;
    const exact = accounts.find((a) => a.name === tn);
    if (exact) return exact;
    const kw = (_a = rule.keyword) != null ? _a : "";
    const wantCredit = tn.endsWith("\u4FE1\u7528\u5361") || /信用卡/.test(kw);
    const wantDebit = /储蓄卡|借记卡/.test(tn) || /储蓄卡|借记卡/.test(kw);
    const base = tn.replace(/储蓄卡$|信用卡$/, "");
    if (!base) return void 0;
    const isCreditAccount = (a) => a.cardType === "credit" || a.kind === "liability" || /信用卡/.test(a.name);
    const targetKey = normalizeBankKey(tn);
    const cands = accounts.filter(
      (a) => a.name === base || a.name.startsWith(base) || a.name.length >= 2 && base.startsWith(a.name) || !!targetKey && (a.group === "bank" || !!a.bankId || /银行|储蓄卡|借记卡|信用卡/.test(a.name)) && normalizeBankKey(a.name) === targetKey
    );
    if (cands.length === 0) return void 0;
    if (wantCredit) return cands.find(isCreditAccount);
    if (wantDebit) return cands.find((a) => !isCreditAccount(a));
    return cands[0];
  }

  // src/sfSymbols.ts
  var ICON_TO_SF = {
    restaurant: "fork.knife",
    "mci:rice": "fork.knife",
    pizza: "fork.knife",
    "mci:hamburger": "fork.knife",
    "mci:cookie": "birthday.cake.fill",
    "mci:food-apple": "leaf.fill",
    "mci:fish": "fish.fill",
    "mci:bottle-soda-classic": "cup.and.saucer.fill",
    "mci:cup": "cup.and.saucer.fill",
    "mci:coffee": "cup.and.saucer.fill",
    "mci:cake-variant": "birthday.cake.fill",
    "mci:ice-cream": "birthday.cake.fill",
    cafe: "cup.and.saucer.fill",
    "cafe-outline": "cup.and.saucer.fill",
    "ice-cream": "birthday.cake.fill",
    "ice-cream-outline": "birthday.cake.fill",
    snow: "snowflake",
    nutrition: "carrot.fill",
    "mci:carrot": "carrot.fill",
    "mci:basket": "basket.fill",
    "mci:pot-steam": "flame.fill",
    "mci:grill": "flame.fill",
    water: "drop.fill",
    car: "car.fill",
    "car-sport": "car.fill",
    "mci:taxi": "car.fill",
    "mci:parking": "parkingsign.circle.fill",
    "mci:car-wrench": "wrench.and.screwdriver.fill",
    bus: "bus.fill",
    "mci:gas-station": "fuelpump.fill",
    construct: "wrench.and.screwdriver.fill",
    airplane: "airplane",
    school: "graduationcap.fill",
    "mci:school-outline": "graduationcap.fill",
    "mci:certificate": "graduationcap.fill",
    "mci:human-male-board": "book.closed.fill",
    "mci:book-open-variant": "book.fill",
    "mci:book-open-page-variant": "book.fill",
    library: "books.vertical.fill",
    pencil: "pencil",
    "mci:pencil-ruler": "pencil.and.ruler.fill",
    "mci:tablet": "ipad",
    sparkles: "sparkles",
    "mci:robot-excited": "cpu.fill",
    "document-text": "doc.text.fill",
    "mci:file-document-edit": "doc.text.fill",
    "mci:earth": "globe",
    "mci:passport": "globe",
    paw: "pawprint.fill",
    "mci:dog": "dog.fill",
    "mci:food-drumstick": "pawprint.fill",
    "mci:bone": "pawprint.fill",
    "mci:medical-bag": "cross.case.fill",
    "mci:needle": "syringe.fill",
    cut: "scissors",
    "mci:content-cut": "scissors",
    "mci:broom": "sparkles",
    "mci:hammer-screwdriver": "hammer.fill",
    key: "key.fill",
    "mci:key-chain": "key.fill",
    home: "house.fill",
    "home-outline": "house.fill",
    "mci:home-percent": "house.fill",
    "mci:office-building": "building.2.fill",
    bulb: "lightbulb.fill",
    "mci:lightning-bolt": "bolt.fill",
    wifi: "wifi",
    "bag-handle": "bag.fill",
    "phone-portrait": "iphone",
    tv: "tv.fill",
    "mci:washing-machine": "washer.fill",
    cart: "cart.fill",
    shirt: "tshirt.fill",
    "mci:tshirt-crew": "tshirt.fill",
    rose: "sparkles",
    "mci:lipstick": "sparkles",
    "mci:hair-dryer": "scissors",
    send: "shippingbox.fill",
    "mci:truck-delivery": "shippingbox.fill",
    "game-controller": "gamecontroller.fill",
    "mci:gamepad-variant": "gamecontroller.fill",
    "mci:play-box-multiple": "play.rectangle.fill",
    ticket: "ticket.fill",
    "mci:beach": "beach.umbrella.fill",
    barbell: "figure.run",
    "mci:dumbbell": "dumbbell.fill",
    "mci:toy-brick": "puzzlepiece.fill",
    "mci:cards-outline": "suit.club.fill",
    "mci:cards-playing": "suit.club.fill",
    medkit: "cross.case.fill",
    "mci:stethoscope": "stethoscope",
    "mci:pill": "pills.fill",
    "clipboard-outline": "checklist",
    "mci:heart-pulse": "waveform.path.ecg",
    bed: "bed.double.fill",
    "mci:hospital-box": "cross.case.fill",
    "mci:tooth-outline": "mouth.fill",
    "mci:tooth": "mouth.fill",
    "mci:face-woman-shimmer": "sparkles",
    "mci:leaf": "leaf.fill",
    "mci:bottle-tonic-plus": "pills.fill",
    "mci:account-heart": "heart.fill",
    "mci:finance": "chart.line.uptrend.xyaxis",
    "shield-checkmark": "shield.lefthalf.filled",
    "shield-checkmark-outline": "shield.lefthalf.filled",
    "mci:shield-plus": "shield.lefthalf.filled",
    "stats-chart": "chart.line.uptrend.xyaxis",
    "mci:chart-donut": "chart.pie.fill",
    "mci:chart-line": "chart.line.uptrend.xyaxis",
    "mci:chart-areaspline": "chart.line.uptrend.xyaxis",
    "trending-up": "chart.line.uptrend.xyaxis",
    "lock-closed": "lock.fill",
    "mci:piggy-bank": "banknote.fill",
    "cash-outline": "banknote.fill",
    "mci:cash-multiple": "banknote.fill",
    "mci:cash-register": "storefront.fill",
    "mci:cash-plus": "arrow.down.circle.fill",
    "mci:cash-check": "arrow.down.circle.fill",
    "mci:hand-coin": "banknote.fill",
    "mci:bank-transfer": "arrow.left.arrow.right",
    "mci:wallet-giftcard": "giftcard.fill",
    briefcase: "briefcase.fill",
    "mci:briefcase-plus": "briefcase.fill",
    storefront: "storefront.fill",
    "storefront-outline": "storefront.fill",
    time: "clock.fill",
    "mci:clock-fast": "clock.fill",
    trophy: "trophy.fill",
    "mci:party-popper": "party.popper.fill",
    "mci:clover": "leaf.fill",
    "mci:sale": "tag.fill",
    "mci:undo-variant": "arrow.uturn.backward.circle.fill",
    ribbon: "seal.fill",
    videocam: "video.fill",
    "mci:broadcast": "dot.radiowaves.left.and.right",
    laptop: "laptopcomputer",
    pricetags: "tag.fill",
    "mci:recycle": "arrow.3.trianglepath",
    gift: "gift.fill",
    "arrow-up-circle": "arrow.up.circle.fill",
    "arrow-down-circle": "arrow.down.circle.fill",
    "swap-horizontal": "arrow.left.arrow.right",
    "mci:credit-card-sync": "creditcard.fill",
    "refresh-circle": "arrow.uturn.backward.circle.fill",
    "mci:cash-refund": "arrow.uturn.backward.circle.fill",
    receipt: "doc.text.fill",
    "mci:file-percent": "doc.text.fill",
    "ellipsis-horizontal": "ellipsis.circle",
    "mci:shape": "square.grid.2x2.fill",
    happy: "face.smiling.fill",
    "mci:baby-face": "figure.and.child.holdinghands",
    "mci:human-pregnant": "heart.fill",
    "mci:baby-bottle-outline": "cup.and.saucer.fill",
    "mci:baby-bottle": "cup.and.saucer.fill",
    "mci:baby-carriage": "cart.fill",
    "mci:hand-heart": "hand.raised.fill"
  };
  function sfSymbolForIcon(icon) {
    var _a;
    if (!icon) return "tag.fill";
    return (_a = ICON_TO_SF[icon]) != null ? _a : "tag.fill";
  }
  var ACCOUNT_ICON_TO_SF = {
    "mci:cash-multiple": "banknote.fill",
    "mci:currency-cny": "yensign.circle.fill",
    "mci:diamond-stone": "diamond.fill",
    "mci:fish": "fish.fill",
    "mci:fishbowl": "drop.circle.fill",
    "mci:piggy-bank": "banknote.fill",
    "mci:alpha-w-box": "w.square.fill",
    "mci:store-outline": "storefront.fill",
    "mci:wallet-bifold": "wallet.pass.fill",
    "mci:wallet-membership": "creditcard.fill",
    "mci:wallet-travel": "wallet.pass.fill",
    "mci:hand-coin": "banknote.fill",
    "mci:calendar-month-outline": "calendar",
    "mci:calendar-clock": "calendar.badge.clock",
    "mci:home-variant": "house.fill",
    "mci:file-certificate": "doc.text.fill",
    "mci:shield-account": "shield.lefthalf.filled",
    "mci:currency-btc": "bitcoinsign.circle.fill",
    "mci:card-account-details": "creditcard.fill",
    "mci:car": "car.fill",
    "mci:cash-plus": "arrow.down.left.circle.fill",
    business: "building.columns.fill",
    "mci:finance": "chart.line.uptrend.xyaxis",
    "mci:chart-donut": "chart.pie.fill",
    "mci:safe": "lock.shield.fill",
    "mci:gold": "seal.fill",
    "mci:home-city": "building.2.fill",
    "mci:cash-minus": "arrow.up.right.circle.fill",
    "mci:flower": "sparkle",
    "mci:bird": "creditcard.fill",
    "card-outline": "creditcard.fill",
    "mci:home-heart": "house.fill"
  };
  function sfSymbolForAccountIcon(icon, cardType) {
    var _a;
    if (cardType === "credit") return "creditcard.fill";
    if (!icon) return "creditcard.fill";
    return (_a = ACCOUNT_ICON_TO_SF[icon]) != null ? _a : "creditcard.fill";
  }

  // src/autoCore.ts
  function normalizeAutoText(t) {
    return t.replace(/\\r\\n/g, "\n").replace(/\\n/g, "\n").replace(/%0A/gi, "\n").replace(/\r\n?/g, "\n").replace(/\s*[|｜~～]\s*/g, "\n");
  }
  function stripLegalSuffix(name) {
    return name.replace(/[（(][^）)]*[）)]/g, " ").replace(/(股份)?有限(责任)?公司/g, " ").replace(/个体工商户/g, " ").replace(/(商贸|贸易|实业|科技|文化|传媒|网络|信息|服务|管理|连锁)+$/g, " ").replace(/\s+/g, " ").trim();
  }
  function prettifyMerchant(merchant, hitRule, goods, categories) {
    var _a, _b;
    const kw = ((_a = hitRule == null ? void 0 : hitRule.keyword) != null ? _a : "").trim();
    const catName = (_b = categories.find((c) => c.id === (hitRule == null ? void 0 : hitRule.targetId))) == null ? void 0 : _b.name;
    const GENERIC_TAIL = /(超市|便利店|餐饮店|餐厅|饭店|商店|店铺|商场|广场|店|馆|城|公司|中心|服务)$/;
    const hasLegalOrLong = /公司|个体|有限|责任/.test(merchant) || merchant.length > 10;
    if (kw.length >= 2 && kw !== catName && !GENERIC_TAIL.test(kw) && hasLegalOrLong) {
      if (goods.includes(kw)) {
        const brand = goods.replace(/(^|[^A-Za-z\u4e00-\u9fa5])\d{4,}/g, "$1 ").replace(/[（(][^）)]*[）)]/g, " ").replace(/[（(][^）)]*$/g, " ").replace(/(门店|店号|号店|店)$/g, "").replace(/\s+/g, " ").trim();
        if (brand.length >= 2 && brand.length <= 12) return brand;
        return kw;
      }
      if (merchant.includes(kw) && /公司|个体|有限|责任/.test(merchant)) return kw;
    }
    const stripped = stripLegalSuffix(merchant);
    if (stripped && stripped.length >= 2 && stripped.length <= merchant.length) {
      if (stripped.length > 8) {
        const adminPrefix = stripped.match(
          /^(?:[\u4e00-\u9fa5]{2,4}省)?(?:[\u4e00-\u9fa5]{2,4}市)?(?:[\u4e00-\u9fa5]{2,5}(?:区|县|镇|新区|园区))(.{2,16})$/
        );
        if (adminPrefix) return adminPrefix[1].trim();
      }
      return stripped;
    }
    return merchant;
  }
  function analyzeAutoText(text, rules, categories, accounts, now = Date.now(), parseRules = []) {
    var _a, _b, _c, _d, _e, _f, _g, _h, _i, _j, _k, _l, _m, _n, _o, _p, _q, _r, _s, _t, _u;
    try {
      const ocr = normalizeAutoText(text != null ? text : "");
      if (ocr.trim().length < 2 || !/\d/.test(ocr)) {
        return { ok: false, reason: "tooShort", text: ocr };
      }
      const parsed = parseSentence(ocr, categories, accounts, "expense", now, parseRules);
      const amount = (_a = parsed.amount) != null ? _a : 0;
      if (!(amount > 0)) {
        return { ok: false, reason: "noAmount", text: ocr };
      }
      const direction = (_b = parsed.direction) != null ? _b : "expense";
      const catMap = new Map(categories.map((c) => [c.id, c]));
      const wantedKind = direction === "income" ? "income" : "expense";
      const disabledCategoryHit = direction !== "transfer" && rules.some((r) => {
        var _a2;
        if (r.kind !== "category" || r.enabled || r.suppressedBy || !r.keyword) return false;
        if (r.targetId) {
          const targetCat = catMap.get(r.targetId);
          if (targetCat && targetCat.kind !== wantedKind) return false;
        }
        const kw = r.keyword.toLowerCase();
        return parsed.merchant.toLowerCase().includes(kw) || ((_a2 = parsed.goods) != null ? _a2 : "").toLowerCase().includes(kw);
      });
      const auto = classify(
        {
          merchant: parsed.merchant || ocr.slice(0, 30),
          note: (_c = parsed.goods) != null ? _c : "",
          direction,
          accountId: (_d = parsed.account) == null ? void 0 : _d.id
        },
        rules,
        categories,
        accounts
      );
      if (direction === "transfer" && parsed.transferFrom && parsed.transferTo) {
        const transferCategory = categories.find((c) => c.name === "\u8F6C\u8D26");
        return {
          ok: true,
          amount,
          merchant: parsed.merchant || "\u8D26\u6237\u4E92\u8F6C",
          direction,
          date: (_e = parsed.date) != null ? _e : now,
          rawText: ocr.slice(0, 1200),
          // Live Activity 也要显示「互转」，不能落到「待分类」
          categoryId: transferCategory == null ? void 0 : transferCategory.id,
          categoryName: "\u4E92\u8F6C",
          categoryPath: "\u4E92\u8F6C",
          categoryRootName: "\u4E92\u8F6C",
          categorySymbol: "arrow.left.arrow.right",
          categoryRootSymbol: "arrow.left.arrow.right",
          categoryColor: (_f = transferCategory == null ? void 0 : transferCategory.color) != null ? _f : "#4D96FF",
          matchedRuleId: void 0,
          matchedParseRuleIds: parsed.matchedParseRuleIds,
          status: "auto",
          transfer: {
            fromId: parsed.transferFrom.id,
            fromName: parsed.transferFrom.name,
            toId: parsed.transferTo.id,
            toName: parsed.transferTo.name
          }
        };
      }
      const transferCatId = direction === "transfer" ? (_g = categories.find((c) => c.name === "\u8F6C\u8D26")) == null ? void 0 : _g.id : void 0;
      const fallbackCategoryId = disabledCategoryHit ? void 0 : (_h = parsed.category) == null ? void 0 : _h.id;
      const categoryId = direction === "transfer" ? (_i = transferCatId != null ? transferCatId : auto.categoryId) != null ? _i : fallbackCategoryId : (_j = auto.categoryId) != null ? _j : fallbackCategoryId;
      const matchedParseSet = new Set((_k = parsed.matchedParseRuleIds) != null ? _k : []);
      const hasMatchedAccountAlias = parseRules.some(
        (r) => matchedParseSet.has(r.id) && r.kind === "account_alias"
      );
      const hasMatchedMerchantRule = parseRules.some(
        (r) => matchedParseSet.has(r.id) && (r.kind === "merchant_extract" || r.kind === "merchant_normalize")
      );
      const tailMissing = !hasMatchedAccountAlias && !!parsed.cardTail && !accounts.some((a) => a.cardTail === parsed.cardTail);
      const accountContext = [
        (_l = parsed.merchant) != null ? _l : "",
        (_m = parsed.goods) != null ? _m : "",
        (_n = parsed.payText) != null ? _n : ""
      ].join(" ");
      const ruleAccount = hasMatchedAccountAlias || parsed.cardTail ? void 0 : resolveAccountRule(accountContext, rules, accounts);
      const accountId = direction === "transfer" ? void 0 : tailMissing ? void 0 : hasMatchedAccountAlias && parsed.account ? parsed.account.id : parsed.cardTail && parsed.account ? parsed.account.id : (_q = (_p = ruleAccount == null ? void 0 : ruleAccount.id) != null ? _p : (_o = parsed.account) == null ? void 0 : _o.id) != null ? _q : auto.accountId;
      let merchant = parsed.merchant || "\u81EA\u52A8\u8BC6\u522B";
      const hitRule = auto.matchedRuleId ? rules.find((r) => r.id === auto.matchedRuleId) : void 0;
      if (!hasMatchedMerchantRule) {
        if ((hitRule == null ? void 0 : hitRule.kind) === "category" && hitRule.keyword) {
          merchant = correctOcrText(merchant, hitRule.keyword);
        }
        merchant = prettifyMerchant(merchant, hitRule, (_r = parsed.goods) != null ? _r : "", categories);
      }
      const category = categoryId ? categories.find((c) => c.id === categoryId) : void 0;
      const account = accountId ? accounts.find((a) => a.id === accountId) : void 0;
      const categoryInfo = (() => {
        var _a2;
        if (!category) return void 0;
        const map = new Map(categories.map((c) => [c.id, c]));
        const chain = [];
        let current = category;
        let guardCount = 0;
        while (current && guardCount < 12) {
          chain.unshift(current);
          current = current.parentId ? map.get(current.parentId) : void 0;
          guardCount += 1;
        }
        const root = (_a2 = chain[0]) != null ? _a2 : category;
        return {
          path: chain.map((c) => c.name).join(" \xB7 "),
          rootName: root.name,
          symbol: sfSymbolForIcon(category.icon),
          rootSymbol: sfSymbolForIcon(root.icon)
        };
      })();
      return {
        ok: true,
        amount,
        merchant,
        direction,
        date: (_s = parsed.date) != null ? _s : now,
        rawText: ocr.slice(0, 1200),
        categoryId: category == null ? void 0 : category.id,
        categoryName: category == null ? void 0 : category.name,
        categoryPath: categoryInfo == null ? void 0 : categoryInfo.path,
        categoryRootName: categoryInfo == null ? void 0 : categoryInfo.rootName,
        categorySymbol: categoryInfo == null ? void 0 : categoryInfo.symbol,
        categoryRootSymbol: categoryInfo == null ? void 0 : categoryInfo.rootSymbol,
        categoryColor: category == null ? void 0 : category.color,
        accountId: account == null ? void 0 : account.id,
        accountName: account == null ? void 0 : account.name,
        accountTail: (_t = account == null ? void 0 : account.cardTail) != null ? _t : parsed.cardTail,
        accountSymbol: account ? sfSymbolForAccountIcon(account.icon, account.cardType) : void 0,
        matchedRuleId: auto.matchedRuleId,
        matchedParseRuleIds: parsed.matchedParseRuleIds,
        status: category ? "auto" : "pending"
      };
    } catch (e) {
      return { ok: false, reason: "error", message: String((_u = e == null ? void 0 : e.message) != null ? _u : e) };
    }
  }

  // src/headless/autoEngine.ts
  globalThis.classifyAutoText = (text, rulesJson, categoriesJson, accountsJson, now, parseRulesJson) => {
    var _a;
    try {
      const rules = JSON.parse(rulesJson);
      const categories = JSON.parse(categoriesJson);
      const accounts = JSON.parse(accountsJson);
      const parseRules = parseRulesJson ? JSON.parse(parseRulesJson) : [];
      const result = analyzeAutoText(
        text,
        rules,
        categories,
        accounts,
        typeof now === "number" ? now : Date.now(),
        Array.isArray(parseRules) ? parseRules : []
      );
      return JSON.stringify(result);
    } catch (e) {
      return JSON.stringify({
        ok: false,
        reason: "error",
        message: String((_a = e == null ? void 0 : e.message) != null ? _a : e)
      });
    }
  };
})();
