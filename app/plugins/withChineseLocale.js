const { withInfoPlist, withXcodeProject } = require('expo/config-plugins');

function stripQuotes(v) {
  return String(v || '').replace(/^"|"$/g, '');
}

/**
 * 将 iOS 工程与 Info.plist 的默认开发语言与支持语言显式声明为简体中文（zh-Hans / zh_CN），
 * 使系统原生弹窗与菜单（输入框双击粘贴/选择、分享与“存储到文件”、文件/相册选择器等）
 * 默认以简体中文展示。
 */
function applyXcodeChineseLocale(project) {
  const firstProject = project.getFirstProject && project.getFirstProject().firstProject;
  if (!firstProject) return;

  firstProject.developmentRegion = '"zh-Hans"';

  const existing = Array.isArray(firstProject.knownRegions)
    ? firstProject.knownRegions
    : [];
  const normalized = new Set(existing.map((item) => stripQuotes(item)));
  const nextRegions = [...existing];
  if (!normalized.has('zh-Hans')) {
    nextRegions.unshift('"zh-Hans"');
  }
  if (!normalized.has('Base')) {
    nextRegions.push('Base');
  }
  firstProject.knownRegions = nextRegions;
}

function withChineseLocale(config) {
  config = withInfoPlist(config, (cfg) => {
    cfg.modResults.CFBundleDevelopmentRegion = 'zh-Hans';
    const cur = Array.isArray(cfg.modResults.CFBundleLocalizations)
      ? cfg.modResults.CFBundleLocalizations
      : [];
    const merged = Array.from(new Set(['zh-Hans', 'zh_CN', ...cur]));
    cfg.modResults.CFBundleLocalizations = merged;
    return cfg;
  });

  config = withXcodeProject(config, (cfg) => {
    applyXcodeChineseLocale(cfg.modResults);
    return cfg;
  });

  return config;
}

withChineseLocale.applyXcodeChineseLocale = applyXcodeChineseLocale;
module.exports = withChineseLocale;
