import { analyzeAutoText } from '../autoCore';
import type { Account, Category, ParseRule, Rule } from '../types';

/**
 * 原生 JavaScriptCore 调用的入口。
 *
 * Swift 传进来：
 *   text, rules JSON, categories JSON, accounts JSON, now, parseRules JSON
 *
 * 返回 JSON 字符串，避免 JSCore 对象桥接的兼容问题。
 */
(globalThis as any).classifyAutoText = (
  text: string,
  rulesJson: string,
  categoriesJson: string,
  accountsJson: string,
  now?: number,
  parseRulesJson?: string
): string => {
  try {
    const rules = JSON.parse(rulesJson) as Rule[];
    const categories = JSON.parse(categoriesJson) as Category[];
    const accounts = JSON.parse(accountsJson) as Account[];
    const parseRules = parseRulesJson ? (JSON.parse(parseRulesJson) as ParseRule[]) : [];
    const result = analyzeAutoText(
      text,
      rules,
      categories,
      accounts,
      typeof now === 'number' ? now : Date.now(),
      Array.isArray(parseRules) ? parseRules : []
    );
    return JSON.stringify(result);
  } catch (e: any) {
    return JSON.stringify({
      ok: false,
      reason: 'error',
      message: String(e?.message ?? e),
    });
  }
};
