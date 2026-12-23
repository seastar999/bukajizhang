import { Category, CategoryKind } from './types';

export type CategoryIconUpgrade = {
  kind: CategoryKind;
  /** undefined 表示大类，string 表示该大类下的小类 */
  parentName?: string;
  name: string;
  oldIcons: string[];
  icon: string;
};

/**
 * 分类默认矢量图标形象化升级映射表：
 * 仅当用户的分类仍停留在旧版默认图标（oldIcons）时自动升级；
 * 若用户曾在「分类管理」手动改过自定义图标，则完整保留不覆盖。
 */
export const CATEGORY_ICON_UPGRADES: CategoryIconUpgrade[] = [
  // ---------- 支出 · 餐饮 ----------
  { kind: 'expense', parentName: '餐饮', name: '快餐', oldIcons: ['pizza'], icon: 'mci:hamburger' },
  { kind: 'expense', parentName: '餐饮', name: '零食', oldIcons: ['ice-cream-outline'], icon: 'mci:cookie' },
  { kind: 'expense', parentName: '餐饮', name: '水果', oldIcons: ['nutrition'], icon: 'mci:food-apple' },
  { kind: 'expense', parentName: '餐饮', name: '生鲜', oldIcons: ['mci:basket'], icon: 'mci:fish' },
  { kind: 'expense', parentName: '餐饮', name: '饮品', oldIcons: ['water'], icon: 'mci:bottle-soda-classic' },
  { kind: 'expense', parentName: '餐饮', name: '奶茶', oldIcons: ['cafe'], icon: 'mci:cup' },
  { kind: 'expense', parentName: '餐饮', name: '咖啡', oldIcons: ['cafe-outline'], icon: 'mci:coffee' },
  { kind: 'expense', parentName: '餐饮', name: '甜品', oldIcons: ['ice-cream'], icon: 'mci:cake-variant' },
  { kind: 'expense', parentName: '餐饮', name: '冰激凌', oldIcons: ['snow'], icon: 'mci:ice-cream' },

  // ---------- 支出 · 购物 ----------
  { kind: 'expense', parentName: '购物', name: '电器', oldIcons: ['tv'], icon: 'mci:washing-machine' },
  { kind: 'expense', parentName: '购物', name: '服装鞋包', oldIcons: ['shirt'], icon: 'mci:tshirt-crew' },
  { kind: 'expense', parentName: '购物', name: '美妆护肤', oldIcons: ['rose'], icon: 'mci:lipstick' },
  { kind: 'expense', parentName: '购物', name: '运费', oldIcons: ['send'], icon: 'mci:truck-delivery' },

  // ---------- 支出 · 交通 ----------
  { kind: 'expense', parentName: '交通', name: '打车租车', oldIcons: ['car-sport'], icon: 'mci:taxi' },
  { kind: 'expense', parentName: '交通', name: '停车', oldIcons: ['car'], icon: 'mci:parking' },
  { kind: 'expense', parentName: '交通', name: '养车', oldIcons: ['construct'], icon: 'mci:car-wrench' },

  // ---------- 支出 · 住房 ----------
  { kind: 'expense', parentName: '住房', name: '房贷', oldIcons: ['home'], icon: 'mci:home-percent' },
  { kind: 'expense', parentName: '住房', name: '物业', oldIcons: ['home-outline'], icon: 'mci:office-building' },
  { kind: 'expense', parentName: '住房', name: '水电燃气', oldIcons: ['bulb'], icon: 'mci:lightning-bolt' },

  // ---------- 支出 · 休闲娱乐 ----------
  { kind: 'expense', parentName: '休闲娱乐', name: '数字娱乐', oldIcons: ['mci:gamepad-variant'], icon: 'mci:play-box-multiple' },
  { kind: 'expense', parentName: '休闲娱乐', name: '运动健身', oldIcons: ['barbell'], icon: 'mci:dumbbell' },
  { kind: 'expense', parentName: '休闲娱乐', name: '收藏爱好', oldIcons: ['mci:cards-outline'], icon: 'mci:toy-brick' },

  // ---------- 支出 · 医疗健康 ----------
  { kind: 'expense', parentName: '医疗健康', name: '体检', oldIcons: ['clipboard-outline'], icon: 'mci:heart-pulse' },
  { kind: 'expense', parentName: '医疗健康', name: '住院', oldIcons: ['bed'], icon: 'mci:hospital-box' },
  { kind: 'expense', parentName: '医疗健康', name: '牙科', oldIcons: ['mci:tooth-outline'], icon: 'mci:tooth' },
  { kind: 'expense', parentName: '医疗健康', name: '保健', oldIcons: ['mci:leaf'], icon: 'mci:bottle-tonic-plus' },

  // ---------- 支出 · 教育 ----------
  { kind: 'expense', parentName: '教育', name: '学费', oldIcons: ['mci:school-outline'], icon: 'mci:certificate' },
  { kind: 'expense', parentName: '教育', name: '培训', oldIcons: ['mci:book-open-variant'], icon: 'mci:human-male-board' },
  { kind: 'expense', parentName: '教育', name: '书籍', oldIcons: ['library'], icon: 'mci:book-open-page-variant' },
  { kind: 'expense', parentName: '教育', name: '文具', oldIcons: ['pencil'], icon: 'mci:pencil-ruler' },
  { kind: 'expense', parentName: '教育', name: 'AI', oldIcons: ['sparkles'], icon: 'mci:robot-excited' },
  { kind: 'expense', parentName: '教育', name: '考试报名', oldIcons: ['document-text'], icon: 'mci:file-document-edit' },
  { kind: 'expense', parentName: '教育', name: '留学', oldIcons: ['mci:earth'], icon: 'mci:passport' },

  // ---------- 支出 · 宠物 ----------
  { kind: 'expense', parentName: '宠物', name: '宠物食品', oldIcons: ['mci:dog'], icon: 'mci:food-drumstick' },
  { kind: 'expense', parentName: '宠物', name: '宠物医疗', oldIcons: ['mci:needle'], icon: 'mci:medical-bag' },
  { kind: 'expense', parentName: '宠物', name: '宠物美容', oldIcons: ['cut'], icon: 'mci:content-cut' },

  // ---------- 支出 · 母婴 ----------
  { kind: 'expense', name: '母婴', oldIcons: ['happy'], icon: 'mci:baby-face' },
  { kind: 'expense', parentName: '母婴', name: '婴儿食品', oldIcons: ['mci:baby-bottle-outline'], icon: 'mci:baby-bottle' },

  // ---------- 支出 · 资金往来 ----------
  { kind: 'expense', parentName: '资金往来', name: '转账', oldIcons: ['swap-horizontal'], icon: 'mci:bank-transfer' },
  { kind: 'expense', parentName: '资金往来', name: '借出', oldIcons: ['arrow-up-circle'], icon: 'mci:hand-coin' },
  { kind: 'expense', parentName: '资金往来', name: '还入', oldIcons: ['arrow-down-circle'], icon: 'mci:cash-plus' },

  // ---------- 支出 · 保险理财 ----------
  { kind: 'expense', name: '保险理财', oldIcons: ['shield-checkmark'], icon: 'mci:finance' },
  { kind: 'expense', parentName: '保险理财', name: '基金', oldIcons: ['stats-chart'], icon: 'mci:chart-donut' },
  { kind: 'expense', parentName: '保险理财', name: '股票', oldIcons: ['trending-up'], icon: 'mci:chart-line' },
  { kind: 'expense', parentName: '保险理财', name: '存款', oldIcons: ['lock-closed'], icon: 'mci:piggy-bank' },

  // ---------- 支出 · 其他 ----------
  { kind: 'expense', parentName: '其他支出', name: '杂项', oldIcons: ['ellipsis-horizontal'], icon: 'mci:shape' },

  // ---------- 收入 · 职业收入 ----------
  { kind: 'income', parentName: '职业收入', name: '基本工资', oldIcons: ['cash-outline'], icon: 'mci:cash-multiple' },
  { kind: 'income', parentName: '职业收入', name: '加班费', oldIcons: ['time'], icon: 'mci:clock-fast' },

  // ---------- 收入 · 经营收入 ----------
  { kind: 'income', parentName: '经营收入', name: '个体经营', oldIcons: ['storefront-outline'], icon: 'mci:cash-register' },
  { kind: 'income', parentName: '经营收入', name: '副业兼职', oldIcons: ['briefcase'], icon: 'mci:briefcase-plus' },
  { kind: 'income', parentName: '经营收入', name: '直播带货', oldIcons: ['videocam'], icon: 'mci:broadcast' },
  { kind: 'income', parentName: '经营收入', name: '旧物出售', oldIcons: ['pricetags'], icon: 'mci:recycle' },

  // ---------- 收入 · 保险理财 ----------
  { kind: 'income', parentName: '保险理财', name: '投资收入', oldIcons: ['stats-chart'], icon: 'mci:chart-areaspline' },
  { kind: 'income', parentName: '保险理财', name: '保险理赔', oldIcons: ['shield-checkmark-outline'], icon: 'mci:shield-plus' },
  { kind: 'income', parentName: '保险理财', name: '租金收入', oldIcons: ['home'], icon: 'mci:key-chain' },

  // ---------- 收入 · 资金往来 ----------
  { kind: 'income', parentName: '资金往来', name: '他人还款', oldIcons: ['arrow-down-circle'], icon: 'mci:cash-check' },
  { kind: 'income', parentName: '资金往来', name: '退税收入', oldIcons: ['receipt'], icon: 'mci:file-percent' },

  // ---------- 收入 · 好运收入 ----------
  { kind: 'income', name: '好运收入', oldIcons: ['sparkles'], icon: 'mci:clover' },
  { kind: 'income', parentName: '好运收入', name: '中奖', oldIcons: ['trophy'], icon: 'mci:party-popper' },
  { kind: 'income', parentName: '好运收入', name: '退款', oldIcons: ['refresh-circle'], icon: 'mci:undo-variant' },
  { kind: 'income', parentName: '好运收入', name: '捡漏', oldIcons: ['happy'], icon: 'mci:sale' },

  // ---------- 收入 · 生活费 ----------
  { kind: 'income', name: '生活费', oldIcons: ['home-outline'], icon: 'mci:wallet-giftcard' },

  // ---------- 收入 · 其他 ----------
  { kind: 'income', parentName: '其他收入', name: '其他款项', oldIcons: ['ellipsis-horizontal'], icon: 'mci:shape' },
];

/**
 * 温和升级分类默认图标：仅当旧图标命中 oldIcons 时替换，不覆盖用户自定义修改。
 */
export function upgradeDefaultCategoryIcons(categories: Category[]): {
  categories: Category[];
  changed: boolean;
} {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const ruleMap = new Map<string, CategoryIconUpgrade>();
  for (const item of CATEGORY_ICON_UPGRADES) {
    const key = `${item.kind}|${item.parentName ?? ''}|${item.name}`;
    ruleMap.set(key, item);
  }

  let changed = false;
  const next = categories.map((c) => {
    const parentName = c.parentId ? byId.get(c.parentId)?.name ?? '' : '';
    const rule = ruleMap.get(`${c.kind}|${parentName}|${c.name}`);
    if (!rule) return c;
    if (c.icon === rule.icon) return c;
    if (!rule.oldIcons.includes(c.icon)) return c;
    changed = true;
    return { ...c, icon: rule.icon };
  });

  return { categories: changed ? next : categories, changed };
}
