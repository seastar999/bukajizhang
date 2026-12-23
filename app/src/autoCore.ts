import { Account, Category, ParseRule, Rule } from './types';
import {
  classify,
  correctOcrText,
  resolveAccountRule,
} from './engine';
import { parseSentence } from './parser';
import { sfSymbolForAccountIcon, sfSymbolForIcon } from './sfSymbols';

/**
 * 自动记账的统一分析入口。
 *
 * 这个文件必须保持「纯 JS」：
 * - 不 import react-native
 * - 不弹 Alert
 * - 不读写 App 状态
 *
 * 这样它既能在 App 内使用，也能被 esbuild 打包进 auto-engine.js，
 * 交给原生 Intent 的 JavaScriptCore 执行，避免原生和 JS 两套分类规则。
 */

export type AutoAnalysis =
  | {
      ok: true;
      amount: number;
      merchant: string;
      direction: 'expense' | 'income' | 'transfer';
      date: number;
      rawText: string;
      categoryId?: string;
      categoryName?: string;
      /** 大类 · 小类，例如「教育 · AI」 */
      categoryPath?: string;
      categoryRootName?: string;
      categorySymbol?: string;
      categoryRootSymbol?: string;
      categoryColor?: string;
      accountId?: string;
      accountName?: string;
      accountTail?: string;
      accountSymbol?: string;
      matchedRuleId?: string;
      matchedParseRuleIds?: string[];
      status: 'auto' | 'pending';
      transfer?: {
        fromId: string;
        fromName: string;
        toId: string;
        toName: string;
      };
    }
  | {
      ok: false;
      reason: 'tooShort' | 'noAmount' | 'error';
      text?: string;
      message?: string;
    };

export function normalizeAutoText(t: string): string {
  return t
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/%0A/gi, '\n')
    .replace(/\r\n?/g, '\n')
    .replace(/\s*[|｜~～]\s*/g, '\n');
}

function stripLegalSuffix(name: string): string {
  return name
    .replace(/[（(][^）)]*[）)]/g, ' ')
    .replace(/(股份)?有限(责任)?公司/g, ' ')
    .replace(/个体工商户/g, ' ')
    .replace(/(商贸|贸易|实业|科技|文化|传媒|网络|信息|服务|管理|连锁)+$/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function prettifyMerchant(
  merchant: string,
  hitRule: { keyword?: string; targetId?: string; provenance?: string } | undefined,
  goods: string,
  categories: Array<{ id: string; name: string }>
): string {
  const kw = (hitRule?.keyword ?? '').trim();
  const catName = categories.find((c) => c.id === hitRule?.targetId)?.name;

  const GENERIC_TAIL =
    /(超市|便利店|餐饮店|餐厅|饭店|商店|店铺|商场|广场|店|馆|城|公司|中心|服务)$/;

  // 仅当关键词像独立品牌（或商户含法律后缀需要提纯）时才简化商户名，避免将「老王羊肉面馆」截成「羊肉」
  const hasLegalOrLong =
    /公司|个体|有限|责任/.test(merchant) || merchant.length > 10;
  if (
    kw.length >= 2 &&
    kw !== catName &&
    !GENERIC_TAIL.test(kw) &&
    hasLegalOrLong
  ) {
    if (goods.includes(kw)) {
      const brand = goods
        .replace(/(^|[^A-Za-z\u4e00-\u9fa5])\d{4,}/g, '$1 ')
        .replace(/[（(][^）)]*[）)]/g, ' ')
        // OCR 折行导致的未闭合括号尾段（如「成都地铁(幸福大道2026-12-06...」）一并清掉，保留「成都地铁」
        .replace(/[（(][^）)]*$/g, ' ')
        .replace(/(门店|店号|号店|店)$/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (brand.length >= 2 && brand.length <= 12) return brand;
      return kw;
    }
    if (merchant.includes(kw) && /公司|个体|有限|责任/.test(merchant)) return kw;
  }

  const stripped = stripLegalSuffix(merchant);
  if (stripped && stripped.length >= 2 && stripped.length <= merchant.length) {
    // 只剥离「XX省/市 + XX区/县/镇」行政区划前缀，不误切「城市英雄电玩城」/「市井火锅」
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

export function analyzeAutoText(
  text: string,
  rules: Rule[],
  categories: Category[],
  accounts: Account[],
  now = Date.now(),
  parseRules: ParseRule[] = []
): AutoAnalysis {
  try {
    const ocr = normalizeAutoText(text ?? '');
    if (ocr.trim().length < 2 || !/\d/.test(ocr)) {
      return { ok: false, reason: 'tooShort', text: ocr };
    }

    const parsed = parseSentence(ocr, categories, accounts, 'expense', now, parseRules);
    const amount = parsed.amount ?? 0;
    if (!(amount > 0)) {
      return { ok: false, reason: 'noAmount', text: ocr };
    }

    const direction: 'expense' | 'income' | 'transfer' =
      parsed.direction ?? 'expense';

    const catMap = new Map(categories.map((c) => [c.id, c]));
    const wantedKind = direction === 'income' ? 'income' : 'expense';
    const disabledCategoryHit =
      direction !== 'transfer' &&
      rules.some((r) => {
        if (r.kind !== 'category' || r.enabled || r.suppressedBy || !r.keyword) return false;
        if (r.targetId) {
          const targetCat = catMap.get(r.targetId);
          if (targetCat && targetCat.kind !== wantedKind) return false;
        }
        const kw = r.keyword.toLowerCase();
        return (
          parsed.merchant.toLowerCase().includes(kw) ||
          (parsed.goods ?? '').toLowerCase().includes(kw)
        );
      });

    const auto = classify(
      {
        merchant: parsed.merchant || ocr.slice(0, 30),
        note: parsed.goods ?? '',
        direction,
        accountId: parsed.account?.id,
      },
      rules,
      categories,
      accounts
    );

    if (direction === 'transfer' && parsed.transferFrom && parsed.transferTo) {
      const transferCategory = categories.find((c) => c.name === '转账');
      return {
        ok: true,
        amount,
        merchant: parsed.merchant || '账户互转',
        direction,
        date: parsed.date ?? now,
        rawText: ocr.slice(0, 1200),
        // Live Activity 也要显示「互转」，不能落到「待分类」
        categoryId: transferCategory?.id,
        categoryName: '互转',
        categoryPath: '互转',
        categoryRootName: '互转',
        categorySymbol: 'arrow.left.arrow.right',
        categoryRootSymbol: 'arrow.left.arrow.right',
        categoryColor: transferCategory?.color ?? '#4D96FF',
        matchedRuleId: undefined,
        matchedParseRuleIds: parsed.matchedParseRuleIds,
        status: 'auto',
        transfer: {
          fromId: parsed.transferFrom.id,
          fromName: parsed.transferFrom.name,
          toId: parsed.transferTo.id,
          toName: parsed.transferTo.name,
        },
      };
    }

    const transferCatId =
      direction === 'transfer'
        ? categories.find((c) => c.name === '转账')?.id
        : undefined;

    const fallbackCategoryId = disabledCategoryHit ? undefined : parsed.category?.id;
    const categoryId =
      direction === 'transfer'
        ? (transferCatId ?? auto.categoryId ?? fallbackCategoryId)
        : (auto.categoryId ?? fallbackCategoryId);

    const matchedParseSet = new Set(parsed.matchedParseRuleIds ?? []);
    const hasMatchedAccountAlias = parseRules.some(
      (r) => matchedParseSet.has(r.id) && r.kind === 'account_alias'
    );
    const hasMatchedMerchantRule = parseRules.some(
      (r) =>
        matchedParseSet.has(r.id) &&
        (r.kind === 'merchant_extract' || r.kind === 'merchant_normalize')
    );

    // 账单上有卡号尾号，但资产里没有这张卡：留空，避免挂错；若 AI 账户别名解析规则已显式命中，以解析规则为准
    const tailMissing =
      !hasMatchedAccountAlias &&
      !!parsed.cardTail &&
      !accounts.some((a) => a.cardTail === parsed.cardTail);

    const accountContext = [
      parsed.merchant ?? '',
      parsed.goods ?? '',
      parsed.payText ?? '',
    ].join(' ');
    const ruleAccount =
      hasMatchedAccountAlias || parsed.cardTail
        ? undefined
        : resolveAccountRule(accountContext, rules, accounts);

    const accountId =
      direction === 'transfer'
        ? undefined
        : tailMissing
          ? undefined
          : hasMatchedAccountAlias && parsed.account
            ? parsed.account.id
            : parsed.cardTail && parsed.account
              ? parsed.account.id
              : (ruleAccount?.id ?? parsed.account?.id ?? auto.accountId);

    let merchant = parsed.merchant || '自动识别';
    const hitRule = auto.matchedRuleId
      ? rules.find((r) => r.id === auto.matchedRuleId)
      : undefined;
    if (!hasMatchedMerchantRule) {
      if (hitRule?.kind === 'category' && hitRule.keyword) {
        merchant = correctOcrText(merchant, hitRule.keyword);
      }
      merchant = prettifyMerchant(merchant, hitRule, parsed.goods ?? '', categories);
    }

    const category = categoryId
      ? categories.find((c) => c.id === categoryId)
      : undefined;
    const account = accountId
      ? accounts.find((a) => a.id === accountId)
      : undefined;

    const categoryInfo = (() => {
      if (!category) return undefined;
      const map = new Map(categories.map((c) => [c.id, c]));
      const chain: Category[] = [];
      let current: Category | undefined = category;
      let guardCount = 0;
      while (current && guardCount < 12) {
        chain.unshift(current);
        current = current.parentId ? map.get(current.parentId) : undefined;
        guardCount += 1;
      }
      const root = chain[0] ?? category;
      return {
        path: chain.map((c) => c.name).join(' · '),
        rootName: root.name,
        symbol: sfSymbolForIcon(category.icon),
        rootSymbol: sfSymbolForIcon(root.icon),
      };
    })();

    return {
      ok: true,
      amount,
      merchant,
      direction,
      date: parsed.date ?? now,
      rawText: ocr.slice(0, 1200),
      categoryId: category?.id,
      categoryName: category?.name,
      categoryPath: categoryInfo?.path,
      categoryRootName: categoryInfo?.rootName,
      categorySymbol: categoryInfo?.symbol,
      categoryRootSymbol: categoryInfo?.rootSymbol,
      categoryColor: category?.color,
      accountId: account?.id,
      accountName: account?.name,
      accountTail: account?.cardTail ?? parsed.cardTail,
      accountSymbol: account
        ? sfSymbolForAccountIcon(account.icon, account.cardType)
        : undefined,
      matchedRuleId: auto.matchedRuleId,
      matchedParseRuleIds: parsed.matchedParseRuleIds,
      status: category ? 'auto' : 'pending',
    };
  } catch (e: any) {
    return { ok: false, reason: 'error', message: String(e?.message ?? e) };
  }
}
