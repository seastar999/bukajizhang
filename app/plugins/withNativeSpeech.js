const fs = require('fs');
const path = require('path');
const { withXcodeProject, withDangerousMod, withInfoPlist } = require('expo/config-plugins');

const SOURCE_FILES = ['NativeSpeechModule.swift', 'NativeSpeechModule.m'];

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
 * 仅在主 App target 上注册 NativeSpeechModule 文件与 Bridging Header，
 * 避免污染 Project 级配置或 Widget Extension（例如 BukajizhangWidget）。
 */
function applyXcodeSpeechConfig(project, projectDir) {
  const targetUuid = resolveMainAppTargetUuid(project, projectDir);
  if (!targetUuid) {
    throw new Error('withNativeSpeech: 找不到主 App target');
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
  }
}

/**
 * 注入原生 iOS 语音识别模块（SFSpeechRecognizer + AVAudioEngine），
 * 并自动配置麦克风/语音权限描述及 Bridging Header。
 */
function withNativeSpeech(config) {
  config = withInfoPlist(config, (cfg) => {
    cfg.modResults.NSMicrophoneUsageDescription =
      cfg.modResults.NSMicrophoneUsageDescription || '用于记一笔时的语音输入识别';
    cfg.modResults.NSSpeechRecognitionUsageDescription =
      cfg.modResults.NSSpeechRecognitionUsageDescription || '用于将你的语音实时转为记账文字';
    return cfg;
  });

  config = withDangerousMod(config, [
    'ios',
    async (cfg) => {
      const iosRoot = cfg.modRequest.platformProjectRoot;
      const projectDir = findProjectDir(iosRoot);
      if (!projectDir) {
        throw new Error('withNativeSpeech: 找不到主工程的 .xcodeproj');
      }

      const sourceDir = path.join(cfg.modRequest.projectRoot, 'native', 'ios');
      const targetDir = path.join(iosRoot, projectDir);
      fs.mkdirSync(targetDir, { recursive: true });

      for (const file of SOURCE_FILES) {
        const from = path.join(sourceDir, file);
        const to = path.join(targetDir, file);
        if (!fs.existsSync(from)) {
          throw new Error(`withNativeSpeech: 缺少 ${from}`);
        }
        fs.copyFileSync(from, to);
      }

      const bridgingName = `${projectDir}-Bridging-Header.h`;
      const bridgingPath = path.join(targetDir, bridgingName);
      const existingHeader = fs.existsSync(bridgingPath)
        ? fs.readFileSync(bridgingPath, 'utf8')
        : '';
      const requiredHeaders = [
        {
          check: 'React/RCTBridgeModule.h',
          block: '#if __has_include(<React/RCTBridgeModule.h>)\n#import <React/RCTBridgeModule.h>\n#endif',
        },
        {
          check: 'React/RCTEventEmitter.h',
          block: '#if __has_include(<React/RCTEventEmitter.h>)\n#import <React/RCTEventEmitter.h>\n#endif',
        },
      ];
      const missing = requiredHeaders
        .filter((item) => !existingHeader.includes(item.check))
        .map((item) => item.block);
      if (missing.length > 0) {
        const nextHeader = [existingHeader.trimEnd(), ...missing, '']
          .filter((x, i, a) => x || i === a.length - 1)
          .join('\n');
        fs.writeFileSync(bridgingPath, nextHeader, 'utf8');
      }

      return cfg;
    },
  ]);

  config = withXcodeProject(config, (cfg) => {
    const project = cfg.modResults;
    const iosRoot = cfg.modRequest.platformProjectRoot;
    const projectDir = findProjectDir(iosRoot) || cfg.modRequest.projectName;
    applyXcodeSpeechConfig(project, projectDir);
    return cfg;
  });

  return config;
}

withNativeSpeech.applyXcodeSpeechConfig = applyXcodeSpeechConfig;
module.exports = withNativeSpeech;
