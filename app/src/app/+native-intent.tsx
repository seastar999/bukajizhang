/**
 * Expo Router 原生深链重写入口：
 * 拦截所有来自灵动岛、锁屏实时活动、桌面小组件、快捷指令的 `bukajizhang://...` URL，
 * 避免 Expo Router 把 `bukajizhang://home`、`bukajizhang://auto?...` 等非页面路径判为
 * `Unmatched Route`，也避免 `bukajizhang://add` 误切到已禁用的 add Tab 造成重复弹出。
 *
 * 注意：React Native 的 `Linking` 仍会收到原始完整 URL，供 `WidgetDeepLinkBridge` 与
 * `useAutoEntry` 照常读取 `dir` / `text` 等查询参数。
 */
export function redirectSystemPath({
  path,
}: {
  path: string;
  initial: boolean;
}): string {
  const raw = (path ?? '').trim();
  if (!raw) return '/';

  // 去掉 scheme（bukajizhang:// / bukajizhang:/// / exp://host/--/）、前导斜杠与 (tabs)/ 前缀，只看首段路由名
  const withoutScheme = raw
    .replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/(?:[^/?#]*\/--\/|--\/)?/, '')
    .replace(/^\/+/, '')
    .replace(/^(?:\(tabs\)\/)+/i, '');
  const segment = withoutScheme.split(/[/?#]/)[0]?.toLowerCase() ?? '';

  switch (segment) {
    case 'ai':
      return '/ai';
    case 'rules':
      return '/rules';
    case 'mine':
      return '/mine';
    case '':
    case 'home':
    case 'index':
    case 'add':
    case 'auto':
    default:
      return '/';
  }
}
