const fs = require('fs');
const path = require('path');
const { withXcodeProject, withDangerousMod, withInfoPlist } = require('expo/config-plugins');

const SWIFT_FILES = ['AutoEntryIntent.swift', 'NativeAutoEngine.swift', 'BillOcrEngine.swift'];
const RESOURCE_FILES = ['auto-engine.js'];

function findProjectDir(projectRoot) {
  const entries = fs.readdirSync(projectRoot, { withFileTypes: true });
  const project = entries.find(
    (entry) => entry.isDirectory() && entry.name.endsWith('.xcodeproj')
  );
  return project ? project.name.replace(/\.xcodeproj$/, '') : undefined;
}

/**
 * 把 App Intent 的 Swift 文件只加到主 App target。
 * Widget Extension 由 @bacons/apple-targets 生成。
 */
module.exports = function withAutoEntryIntent(config) {
  config = withInfoPlist(config, (cfg) => {
    cfg.modResults.NSSupportsLiveActivities = true;
    return cfg;
  });

  config = withDangerousMod(config, [
    'ios',
    async (cfg) => {
      const iosRoot = cfg.modRequest.platformProjectRoot;
      const projectDir = findProjectDir(iosRoot);
      if (!projectDir) {
        throw new Error('withAutoEntryIntent: 找不到主工程的 .xcodeproj');
      }

      const sourceDir = path.join(cfg.modRequest.projectRoot, 'native', 'ios');
      const targetDir = path.join(iosRoot, projectDir);
      fs.mkdirSync(targetDir, { recursive: true });

      for (const file of SWIFT_FILES) {
        const from = path.join(sourceDir, file);
        const to = path.join(targetDir, file);
        if (!fs.existsSync(from)) {
          throw new Error(`withAutoEntryIntent: 缺少 ${from}`);
        }
        fs.copyFileSync(from, to);
      }

      const generatedDir = path.join(cfg.modRequest.projectRoot, 'native', 'generated');
      for (const file of RESOURCE_FILES) {
        const from = path.join(generatedDir, file);
        const to = path.join(targetDir, file);
        if (!fs.existsSync(from)) {
          throw new Error(`withAutoEntryIntent: 缺少 ${from}，先运行 node scripts/build-auto-engine.js`);
        }
        fs.copyFileSync(from, to);
      }

      return cfg;
    },
  ]);

  config = withXcodeProject(config, (cfg) => {
    const project = cfg.modResults;
    const iosRoot = cfg.modRequest.platformProjectRoot;
    const projectDir = findProjectDir(iosRoot) || cfg.modRequest.projectName;

    const first = project.getFirstTarget();
    const targetUuid =
      (typeof project.findTargetKey === 'function' &&
        (project.findTargetKey(projectDir) || project.findTargetKey('Bukajizhang'))) ||
      first?.uuid;

    if (!targetUuid) {
      throw new Error('withAutoEntryIntent: 找不到主 App target');
    }

    const mainGroup = project.getFirstProject().firstProject.mainGroup;
    const stripQuotes = (p) => String(p || '').replace(/^"|"$/g, '');

    for (const file of SWIFT_FILES) {
      const relativePath = `${projectDir}/${file}`;
      const hasFile = Object.values(project.pbxFileReferenceSection()).some(
        (ref) => ref && stripQuotes(ref.path) === relativePath
      );
      if (!hasFile) {
        project.addSourceFile(relativePath, { target: targetUuid }, mainGroup);
      }
    }

    for (const file of RESOURCE_FILES) {
      const relativePath = `${projectDir}/${file}`;
      const hasFile = Object.values(project.pbxFileReferenceSection()).some(
        (ref) => ref && stripQuotes(ref.path) === relativePath
      );
      if (!hasFile) {
        project.addResourceFile(relativePath, { target: targetUuid }, mainGroup);
      }
    }

    return cfg;
  });

  return config;
};
