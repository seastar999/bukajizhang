import { Account } from './types';

type Nameish = Pick<Account, 'name' | 'cardType' | 'cardTail'>;

/**
 * 银行卡显示名：招商银行储蓄卡 → 招商银行
 * 非银行卡原样返回。
 */
export function accountDisplayName(account: Nameish): string {
  const hasSuffix = /(储蓄卡|借记卡|信用卡)$/.test(account.name);
  // 没标卡类型、名字也没后缀（余额宝、花呗…）→ 原样
  if (!account.cardType && !hasSuffix) return account.name;

  const base = account.name.replace(/储蓄卡$|借记卡$|信用卡$/g, '').trim();
  if (!base) return account.name;
  return base.endsWith('银行') ? base : base + '银行';
}

/**
 * 账户标签：银行卡带上尾号后四位。
 *   招商银行储蓄卡（尾号 8842）→ 招商银行 8842
 *   余额宝                    → 余额宝
 */
export function accountLabel(account: Nameish): string {
  const name = accountDisplayName(account);
  return account.cardTail ? `${name} ${account.cardTail}` : name;
}
