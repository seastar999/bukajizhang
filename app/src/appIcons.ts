import { ImageSourcePropType, NativeModules, Platform } from 'react-native';

export type AppIconId =
  | 'classic'
  | 'buka_3d'
  | 'buka_starry'
  | 'mint_wallet'
  | 'buka_clay'
  | 'buka_geo'
  | 'buka_glass_pig'
  | 'buka_notebook';

export type AppIconOption = {
  id: AppIconId;
  /** iOS Asset Catalog 中的 .appiconset 名称；null 表示默认经典图标 */
  iosName: string | null;
  name: string;
  subtitle: string;
  thumb: ImageSourcePropType;
};

/** 全部可选应用图标：经典萌宠为默认固定首位，其余按精致度与辨识度排序 */
export const APP_ICON_OPTIONS: AppIconOption[] = [
  {
    id: 'classic',
    iosName: null,
    name: '经典萌宠',
    subtitle: '默认',
    thumb: require('../assets/app-icons/thumbs/classic.png'),
  },
  {
    id: 'buka_starry',
    iosName: 'AppIconBukaStarry',
    name: '星夜招财',
    subtitle: '深色绝配',
    thumb: require('../assets/app-icons/thumbs/buka_starry.png'),
  },
  {
    id: 'mint_wallet',
    iosName: 'AppIconMintWallet',
    name: '薄荷钱包',
    subtitle: '极简皮质',
    thumb: require('../assets/app-icons/thumbs/mint_wallet.png'),
  },
  {
    id: 'buka_3d',
    iosName: 'AppIconBuka3D',
    name: '3D 软萌',
    subtitle: '毛绒质感',
    thumb: require('../assets/app-icons/thumbs/buka_3d.png'),
  },
  {
    id: 'buka_clay',
    iosName: 'AppIconBukaClay',
    name: '萌趣黏土',
    subtitle: '暖心治愈',
    thumb: require('../assets/app-icons/thumbs/buka_clay.png'),
  },
  {
    id: 'buka_glass_pig',
    iosName: 'AppIconBukaGlassPig',
    name: '玻璃存钱罐',
    subtitle: '轻奢光影',
    thumb: require('../assets/app-icons/thumbs/buka_glass_pig.png'),
  },
  {
    id: 'buka_notebook',
    iosName: 'AppIconBukaNotebook',
    name: '治愈手账',
    subtitle: '手绘插画',
    thumb: require('../assets/app-icons/thumbs/buka_notebook.png'),
  },
  {
    id: 'buka_geo',
    iosName: 'AppIconBukaGeo',
    name: '极简几何',
    subtitle: '现代美学',
    thumb: require('../assets/app-icons/thumbs/buka_geo.png'),
  },
];

/** 展示顺序：选中的图标自动置顶到首位，其余保持默认精致度排序 */
export function getOrderedAppIconOptions(activeId: AppIconId): AppIconOption[] {
  if (!activeId) return APP_ICON_OPTIONS;
  const selectedOpt = APP_ICON_OPTIONS.find((item) => item.id === activeId);
  if (!selectedOpt) return APP_ICON_OPTIONS;
  return [
    selectedOpt,
    ...APP_ICON_OPTIONS.filter((item) => item.id !== selectedOpt.id),
  ];
}

type NativeAppIconBridge = {
  isSupported?: () => Promise<boolean>;
  getCurrentIcon?: () => Promise<string>;
  setIcon?: (iconName: string | null) => Promise<string>;
};

function getNativeModule(): NativeAppIconBridge | undefined {
  if (Platform.OS !== 'ios') return undefined;
  return NativeModules.AppIconModule as NativeAppIconBridge | undefined;
}

export function isAppIconSwitchSupported(): boolean {
  return Boolean(getNativeModule()?.setIcon);
}

export async function getCurrentAppIconId(): Promise<AppIconId> {
  const mod = getNativeModule();
  if (!mod?.getCurrentIcon) return 'classic';
  try {
    const raw = await mod.getCurrentIcon();
    if (!raw || raw === 'classic') return 'classic';
    const hit = APP_ICON_OPTIONS.find((opt) => opt.iosName === raw || opt.id === raw);
    return hit ? hit.id : 'classic';
  } catch {
    return 'classic';
  }
}

export async function switchAppIcon(
  id: AppIconId
): Promise<{ ok: boolean; error?: string }> {
  const option = APP_ICON_OPTIONS.find((x) => x.id === id);
  if (!option) return { ok: false, error: '未找到对应的应用图标' };

  const mod = getNativeModule();
  if (!mod?.setIcon) {
    return { ok: false, error: '仅 iOS 正式安装包支持切换主屏幕应用图标' };
  }

  try {
    await mod.setIcon(option.iosName);
    return { ok: true };
  } catch (err: any) {
    const msg =
      typeof err?.message === 'string' && err.message.trim()
        ? err.message.trim()
        : '切换应用图标失败，请稍后重试';
    return { ok: false, error: msg };
  }
}
