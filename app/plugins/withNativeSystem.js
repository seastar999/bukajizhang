const fs = require('fs');
const path = require('path');
const {
  withXcodeProject,
  withDangerousMod,
  withInfoPlist,
  withEntitlementsPlist,
} = require('expo/config-plugins');

const SOURCE_FILES = ['NativeSystemModule.swift', 'NativeSystemModule.m'];
const APP_GROUP_ID = 'group.com.bukajizhang.ledger';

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

/**
 * 注入原生系统模块（Face ID 隐私锁 / 本地通知横幅 / Widget App Group 同步），
 * 配置 NSFaceIDUsageDescription 与主 App App Groups entitlements。
 */
module.exports = function withNativeSystem(config) {
  config = withInfoPlist(config, (cfg) => {
    cfg.modResults.NSFaceIDUsageDescription =
      cfg.modResults.NSFaceIDUsageDescription || '用于解锁咘咔记账，保护你的账目与资产隐私';
    cfg.modResults.NSPhotoLibraryAddUsageDescription =
      cfg.modResults.NSPhotoLibraryAddUsageDescription || '用于将赞赏二维码保存到你的系统相册';
    return cfg;
  });

  config = withEntitlementsPlist(config, (cfg) => {
    const cur = Array.isArray(cfg.modResults['com.apple.security.application-groups'])
      ? cfg.modResults['com.apple.security.application-groups']
      : [];
    if (!cur.includes(APP_GROUP_ID)) {
      cfg.modResults['com.apple.security.application-groups'] = [...cur, APP_GROUP_ID];
    }
    return cfg;
  });

  config = withDangerousMod(config, [
    'ios',
    async (cfg) => {
      const iosRoot = cfg.modRequest.platformProjectRoot;
      const projectDir = findProjectDir(iosRoot);
      if (!projectDir) {
        throw new Error('withNativeSystem: 找不到主工程的 .xcodeproj');
      }

      const sourceDir = path.join(cfg.modRequest.projectRoot, 'native', 'ios');
      const targetDir = path.join(iosRoot, projectDir);
      fs.mkdirSync(targetDir, { recursive: true });

      for (const file of SOURCE_FILES) {
        const from = path.join(sourceDir, file);
        const to = path.join(targetDir, file);
        if (!fs.existsSync(from)) {
          throw new Error(`withNativeSystem: 缺少 ${from}`);
        }
        fs.copyFileSync(from, to);
      }

      // 确保 Bridging Header 包含 React/RCTBridgeModule.h（独立于插件顺序）
      const bridgingPath = path.join(targetDir, `${projectDir}-Bridging-Header.h`);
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

      return cfg;
    },
  ]);

  config = withXcodeProject(config, (cfg) => {
    const project = cfg.modResults;
    const iosRoot = cfg.modRequest.platformProjectRoot;
    const projectDir = findProjectDir(iosRoot) || cfg.modRequest.projectName;

    const targetUuid = resolveMainAppTargetUuid(project, projectDir);
    if (!targetUuid) {
      throw new Error('withNativeSystem: 找不到主 App target');
    }

    const mainTarget = project.pbxNativeTargetSection()[targetUuid];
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
    }

    return cfg;
  });

  return config;
};
