/** VIP 只有一套价格模型：首购优惠价 / 标准价，都是一次买断、永久有效。 */
export const VIP_PRICE_FULL = 19.9;
export const VIP_PRICE_PROMO = 9.9;
export const VIP_PROMO_DAYS = 30;

const DAY = 24 * 60 * 60 * 1000;

/** 首购优惠剩余天数：首次打开 App 起 30 天内有效 */
export function vipPromoDaysLeft(firstOpenAt?: number): number {
  if (!firstOpenAt) return VIP_PROMO_DAYS;
  const elapsed = Math.floor((Date.now() - firstOpenAt) / DAY);
  return Math.max(0, Math.min(VIP_PROMO_DAYS, VIP_PROMO_DAYS - elapsed));
}

export function isVipPromoActive(firstOpenAt?: number): boolean {
  return vipPromoDaysLeft(firstOpenAt) > 0;
}
