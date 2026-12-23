const fs = require('fs');
const path = require('path');
const { withXcodeProject, withDangerousMod } = require('expo/config-plugins');

const SOURCE_FILES = ['AppIconModule.swift', 'AppIconModule.m'];

const ALTERNATE_ICONS = [
  { iosName: 'AppIconBuka3D', file: 'buka_3d.png' },
  { iosName: 'AppIconBukaStarry', file: 'buka_starry.png' },
  { iosName: 'AppIconMintWallet', file: 'mint_wallet.png' },
  { iosName: 'AppIconBukaClay', file: 'buka_clay.png' },
  { iosName: 'AppIconBukaGeo', file: 'buka_geo.png' },
  { iosName: 'AppIconBukaGlassPig', file: 'buka_glass_pig.png' },
  { iosName: 'AppIconBukaNotebook', file: 'buka_notebook.png' },
];

function findProjectDir(projectRoot) {
  const entries = fs.readdirSync(projectRoot, { withFileTypes: true });
  const project = entries.find(
    (entry) => entry.isDirectory() && entry.name.endsWith('.xcodeproj')
  );
  return project ? project.name.replace(/\.xcodeproj$/, '') : undefined;
}

function stripQuotes(p) {
  return String(p || '').replace(/^"|"$/g, '');
}

function resolveMainAppTargetUuid(project, projectDir) {
  const nativeTargets = project.pbxNativeTargetSection ? project.pbxNativeTargetSection() : {};
  const isAppTarget = (uuid) => {
    const t = uuid ? nativeTargets[uuid] : undefined;
    return Boolean(
      t &&
        typeof t === 'object' &&
        stripQuotes(t.productType) === 'com.apple.product-type.application'
    );
  };

  const candidates = [];
  if (typeof project.findTargetKey === 'function') {
    if (projectDir) candidates.push(project.findTargetKey(projectDir));
    candidates.push(project.findTargetKey('Bukajizhang'));
  }
  const first = project.getFirstTarget ? project.getFirstTarget() : undefined;
  if (first && first.uuid) candidates.push(first.uuid);

  for (const uuid of candidates) {
    if (isAppTarget(uuid)) return uuid;
  }

  for (const [uuid, target] of Object.entries(nativeTargets)) {
    if (uuid.endsWith('_comment') || !target || typeof target !== 'object') continue;
    if (stripQuotes(target.productType) === 'com.apple.product-type.application') {
      return uuid;
    }
  }
  return undefined;
}

function applyXcodeAppIconConfig(project, projectDir) {
  const targetUuid = resolveMainAppTargetUuid(project, projectDir);
  if (!targetUuid) {
    throw new Error('withAlternateAppIcons: 找不到主 App target');
  }

  const nativeTargets = project.pbxNativeTargetSection();
  const mainTarget = nativeTargets[targetUuid];
  const mainGroup = project.getFirstProject().firstProject.mainGroup;

  for (const file of SOURCE_FILES) {
    const relativePath = `${projectDir}/${file}`;
    const hasFile = Object.values(project.pbxFileReferenceSection()).some(
      (ref) => ref && typeof ref === 'object' && stripQuotes(ref.path) === relativePath
    );
    if (!hasFile) {
      project.addSourceFile(relativePath, { target: targetUuid }, mainGroup);
    }
  }

  const bridgingRel = `${projectDir}/${projectDir}-Bridging-Header.h`;
  const configListId = mainTarget && mainTarget.buildConfigurationList;
  const configLists = (project.pbxXCConfigurationList && project.pbxXCConfigurationList()) || {};
  const configList = configListId ? configLists[configListId] : undefined;
  const mainConfigIds = Array.isArray(configList && configList.buildConfigurations)
    ? configList.buildConfigurations.map((entry) => entry && entry.value).filter(Boolean)
    : [];

  const configs = project.pbxXCBuildConfigurationSection();
  for (const key of mainConfigIds) {
    const item = configs[key];
    if (!item || typeof item !== 'object' || !item.buildSettings) continue;
    if (!item.buildSettings.SWIFT_OBJC_BRIDGING_HEADER) {
      item.buildSettings.SWIFT_OBJC_BRIDGING_HEADER = `"${bridgingRel}"`;
    }
    // 让 Xcode Asset Catalog 自动编译全部 .appiconset 并注入 CFBundleAlternateIcons
    item.buildSettings.ASSETCATALOG_COMPILER_INCLUDE_ALL_APPICON_ASSETS = 'YES';
  }
}

/**
 * 打包 6 款备选应用图标（.appiconset）并注入原生 AppIconModule，
 * 支持用户随时在「我的 → 外观 → 应用图标」内切换 iOS 主屏幕图标。
 */
function withAlternateAppIcons(config) {
  config = withDangerousMod(config, [
    'ios',
    async (cfg) => {
      const iosRoot = cfg.modRequest.platformProjectRoot;
      const projectDir = findProjectDir(iosRoot);
      if (!projectDir) {
        throw new Error('withAlternateAppIcons: 找不到主工程的 .xcodeproj');
      }

      const sourceDir = path.join(cfg.modRequest.projectRoot, 'native', 'ios');
      const targetDir = path.join(iosRoot, projectDir);
      fs.mkdirSync(targetDir, { recursive: true });

      // 1) 复制 Swift / Obj-C 原生切换模块
      for (const file of SOURCE_FILES) {
        const from = path.join(sourceDir, file);
        const to = path.join(targetDir, file);
        if (!fs.existsSync(from)) {
          throw new Error(`withAlternateAppIcons: 缺少 ${from}`);
        }
        fs.copyFileSync(from, to);
      }

      // 2) 确保 Bridging Header 引入 RCTBridgeModule.h
      const bridgingName = `${projectDir}-Bridging-Header.h`;
      const bridgingPath = path.join(targetDir, bridgingName);
      const existingHeader = fs.existsSync(bridgingPath)
        ? fs.readFileSync(bridgingPath, 'utf8')
        : '';
      if (!existingHeader.includes('React/RCTBridgeModule.h')) {
        const block =
          '#if __has_include(<React/RCTBridgeModule.h>)\n#import <React/RCTBridgeModule.h>\n#endif\n';
        const nextHeader = existingHeader
          ? `${existingHeader.trimEnd()}\n${block}`
          : block;
        fs.writeFileSync(bridgingPath, nextHeader, 'utf8');
      }

      // 3) 清理已移除的旧备选 .appiconset 并写入当前备选图标到 Images.xcassets
      const assetsDir = path.join(targetDir, 'Images.xcassets');
      fs.mkdirSync(assetsDir, { recursive: true });
      const validSetNames = new Set([
        'AppIcon.appiconset',
        ...ALTERNATE_ICONS.map((icon) => `${icon.iosName}.appiconset`),
      ]);
      for (const entry of fs.readdirSync(assetsDir, { withFileTypes: true })) {
        if (
          entry.isDirectory() &&
          entry.name.startsWith('AppIcon') &&
          entry.name.endsWith('.appiconset') &&
          !validSetNames.has(entry.name)
        ) {
          fs.rmSync(path.join(assetsDir, entry.name), { recursive: true, force: true });
        }
      }
      const iconSourceDir = path.join(cfg.modRequest.projectRoot, 'assets', 'app-icons');

      for (const icon of ALTERNATE_ICONS) {
        const srcPng = path.join(iconSourceDir, icon.file);
        if (!fs.existsSync(srcPng)) {
          throw new Error(`withAlternateAppIcons: 缺少图标资源 ${srcPng}`);
        }
        const setDir = path.join(assetsDir, `${icon.iosName}.appiconset`);
        fs.mkdirSync(setDir, { recursive: true });
        fs.copyFileSync(srcPng, path.join(setDir, 'icon-1024.png'));
        const contents = {
          images: [
            {
              filename: 'icon-1024.png',
              idiom: 'universal',
              platform: 'ios',
              size: '1024x1024',
            },
          ],
          info: {
            author: 'xcode',
            version: 1,
          },
        };
        fs.writeFileSync(
          path.join(setDir, 'Contents.json'),
          JSON.stringify(contents, null, 2) + '\n',
          'utf8'
        );
      }

      return cfg;
    },
  ]);

  config = withXcodeProject(config, (cfg) => {
    const project = cfg.modResults;
    const iosRoot = cfg.modRequest.platformProjectRoot;
    const projectDir = findProjectDir(iosRoot) || cfg.modRequest.projectName;
    applyXcodeAppIconConfig(project, projectDir);
    return cfg;
  });

  return config;
}

withAlternateAppIcons.ALTERNATE_ICONS = ALTERNATE_ICONS;
withAlternateAppIcons.applyXcodeAppIconConfig = applyXcodeAppIconConfig;
module.exports = withAlternateAppIcons;
