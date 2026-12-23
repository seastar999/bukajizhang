export const LOCAL_IMAGE_PREFIX = 'local-image://';

type FsCompat = {
  documentDirectory?: string | null;
  makeDirectoryAsync: (uri: string, opts?: { intermediates?: boolean }) => Promise<void>;
  copyAsync?: (opts: { from: string; to: string }) => Promise<void>;
  readAsStringAsync: (uri: string, opts?: any) => Promise<string>;
  writeAsStringAsync: (uri: string, content: string, opts?: any) => Promise<void>;
  getInfoAsync: (uri: string) => Promise<{ exists: boolean }>;
  EncodingType?: { Base64?: string };
};

function getFs(): FsCompat | undefined {
  try {
    const legacy = require('expo-file-system/legacy');
    if (legacy?.documentDirectory && typeof legacy.writeAsStringAsync === 'function') {
      return legacy as FsCompat;
    }
    const fs = require('expo-file-system');
    if (fs?.documentDirectory && typeof fs.writeAsStringAsync === 'function') {
      return fs as FsCompat;
    }
  } catch {
    // 非原生环境或测试环境忽略
  }
  return undefined;
}

function customImagesDir(fs: FsCompat): string {
  const base = fs.documentDirectory ?? '';
  return base.endsWith('/') ? `${base}custom-images/` : `${base}/custom-images/`;
}

function safeExtension(uri: string): string {
  const clean = uri.split('?')[0].split('#')[0];
  const m = clean.match(/\.([a-zA-Z0-9]{2,5})$/);
  const ext = (m?.[1] ?? 'jpg').toLowerCase();
  if (ext === 'jpeg' || ext === 'jpg' || ext === 'png' || ext === 'webp' || ext === 'heic') {
    return ext;
  }
  return 'jpg';
}

/**
 * 将持久化的自定义图片标识（`local-image://xxx` 或含旧沙盒 UUID 的 `/Documents/...` 路径）
 * 动态解析为当前安装周期内可用的真实沙盒文件 URI。
 */
export function resolveLocalImageUri(uri?: string): string | undefined {
  if (!uri) return undefined;
  const trimmed = uri.trim();
  if (!trimmed) return undefined;

  if (trimmed.startsWith(LOCAL_IMAGE_PREFIX)) {
    const filename = trimmed.slice(LOCAL_IMAGE_PREFIX.length);
    if (!filename) return undefined;
    const fs = getFs();
    if (!fs?.documentDirectory) return trimmed;
    return `${customImagesDir(fs)}${filename}`;
  }

  // 兼容升级前保存在异步存储中的 iOS 绝对路径（覆盖安装后沙盒 UUID 会变化）
  const docMarker = '/Documents/';
  const idx = trimmed.indexOf(docMarker);
  if (idx >= 0 && trimmed.startsWith('file://')) {
    const rel = trimmed.slice(idx + docMarker.length);
    const fs = getFs();
    if (fs?.documentDirectory && rel) {
      const base = fs.documentDirectory.endsWith('/')
        ? fs.documentDirectory
        : `${fs.documentDirectory}/`;
      return `${base}${rel}`;
    }
  }

  return trimmed;
}

/**
 * 将相册选出的临时缓存图片复制进 Documents/custom-images/，
 * 并返回与沙盒 UUID 无关的稳定引用 `local-image://<filename>`。
 */
export async function persistPickedImage(
  tempUri: string,
  prefix = 'img'
): Promise<string> {
  if (
    !tempUri ||
    tempUri.startsWith(LOCAL_IMAGE_PREFIX) ||
    tempUri.startsWith('data:')
  ) {
    return tempUri;
  }

  const fs = getFs();
  if (!fs?.documentDirectory) return tempUri;

  const dir = customImagesDir(fs);
  const ext = safeExtension(tempUri);
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '') || 'img';
  const filename = `${safePrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const destUri = `${dir}${filename}`;

  try {
    await fs.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
    if (typeof fs.copyAsync === 'function') {
      await fs.copyAsync({ from: tempUri, to: destUri });
    } else {
      const base64Enc = fs.EncodingType?.Base64 ?? 'base64';
      const content = await fs.readAsStringAsync(tempUri, { encoding: base64Enc });
      await fs.writeAsStringAsync(destUri, content, { encoding: base64Enc });
    }
    return `${LOCAL_IMAGE_PREFIX}${filename}`;
  } catch (e) {
    console.warn('[localImages] persistPickedImage failed', e);
    return tempUri;
  }
}

/**
 * 若旧状态里存着临时/旧容器文件 URI，尝试把尚存的图片迁移到持久化 custom-images 目录。
 */
export async function migrateLegacyImageUri(
  uri?: string,
  prefix = 'img'
): Promise<string | undefined> {
  if (
    !uri ||
    uri.startsWith(LOCAL_IMAGE_PREFIX) ||
    uri.startsWith('data:') ||
    /^https?:\/\//i.test(uri)
  ) {
    return uri;
  }

  const fs = getFs();
  if (!fs?.documentDirectory) return uri;

  try {
    const candidate = resolveLocalImageUri(uri) ?? uri;
    const info = await fs.getInfoAsync(candidate);
    if (!info.exists) return uri;
    return await persistPickedImage(candidate, prefix);
  } catch {
    return uri;
  }
}
