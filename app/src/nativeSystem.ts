import { NativeModules, Platform } from 'react-native';

export type BiometryKind = 'faceid' | 'touchid' | 'passcode' | 'none';
export type NotificationPermStatus = 'authorized' | 'denied' | 'notDetermined' | 'provisional';

type NativeSystemBridge = {
  getBiometryType?: () => Promise<BiometryKind>;
  authenticate?: (reason: string) => Promise<{ ok: boolean; cancelled?: boolean; error?: string }>;
  getNotificationPermission?: () => Promise<NotificationPermStatus>;
  requestNotificationPermission?: () => Promise<boolean>;
  openSystemSettings?: () => Promise<boolean>;
  sendTestBanner?: (
    title: string,
    body: string,
    playSound: boolean
  ) => Promise<{ ok: boolean; denied?: boolean; error?: string }>;
  syncWidgetSnapshot?: (json: string) => Promise<boolean>;
  saveImageToPhotos?: (
    uri: string
  ) => Promise<{ ok: boolean; denied?: boolean; error?: string }>;
};

function getNative(): NativeSystemBridge | undefined {
  if (Platform.OS !== 'ios') return undefined;
  return NativeModules?.NativeSystemModule as NativeSystemBridge | undefined;
}

export function isNativeSystemAvailable(): boolean {
  return Boolean(getNative());
}

export async function getBiometryType(): Promise<BiometryKind> {
  try {
    const mod = getNative();
    if (!mod?.getBiometryType) return 'none';
    const res = await mod.getBiometryType();
    if (res === 'faceid' || res === 'touchid' || res === 'passcode') return res;
    return 'none';
  } catch {
    return 'none';
  }
}

export function biometryDisplayName(kind: BiometryKind): string {
  if (kind === 'faceid') return '面容 ID';
  if (kind === 'touchid') return '触控 ID';
  if (kind === 'passcode') return '设备密码';
  return '隐私锁';
}

export async function authenticatePrivacyLock(
  reason = '解锁咘咔记账'
): Promise<{ ok: boolean; cancelled?: boolean; error?: string }> {
  try {
    const mod = getNative();
    if (!mod?.authenticate) {
      return { ok: false, error: '当前运行环境不支持面容 ID，请安装 iOS 真机包后使用' };
    }
    return await mod.authenticate(reason);
  } catch (e: any) {
    return { ok: false, error: String(e?.message ?? '验证失败') };
  }
}

export async function getNotificationPermission(): Promise<NotificationPermStatus> {
  try {
    const mod = getNative();
    if (!mod?.getNotificationPermission) return 'notDetermined';
    return await mod.getNotificationPermission();
  } catch {
    return 'notDetermined';
  }
}

export async function requestNotificationPermission(): Promise<boolean> {
  try {
    const mod = getNative();
    if (!mod?.requestNotificationPermission) return false;
    return Boolean(await mod.requestNotificationPermission());
  } catch {
    return false;
  }
}

export async function openSystemSettings(): Promise<boolean> {
  try {
    const mod = getNative();
    if (!mod?.openSystemSettings) return false;
    return Boolean(await mod.openSystemSettings());
  } catch {
    return false;
  }
}

export async function sendTestAutoBanner(
  title: string,
  body: string,
  playSound: boolean
): Promise<{ ok: boolean; denied?: boolean; error?: string }> {
  try {
    const mod = getNative();
    if (!mod?.sendTestBanner) {
      return { ok: false, error: '仅 iOS 真机支持原生系统横幅通知' };
    }
    return await mod.sendTestBanner(title, body, playSound);
  } catch (e: any) {
    return { ok: false, error: String(e?.message ?? '发送测试横幅失败') };
  }
}

export async function syncWidgetSnapshotNative(json: string): Promise<boolean> {
  try {
    const mod = getNative();
    if (!mod?.syncWidgetSnapshot) return false;
    return Boolean(await mod.syncWidgetSnapshot(json));
  } catch {
    return false;
  }
}

export async function saveImageToPhotosNative(
  uri: string
): Promise<{ ok: boolean; denied?: boolean; error?: string }> {
  try {
    const mod = getNative();
    if (!mod?.saveImageToPhotos) {
      return { ok: false, error: '当前运行环境不支持直接保存相册' };
    }
    return await mod.saveImageToPhotos(uri);
  } catch (e: any) {
    return { ok: false, error: String(e?.message ?? '保存失败') };
  }
}
