const fs = require('fs');
const path = require('path');
const { withXcodeProject, withDangerousMod } = require('expo/config-plugins');

const MODEL_FILENAME = 'Qwen3-4B-Q4_K_M.gguf';

function findProjectDir(projectRoot) {
  const entries = fs.readdirSync(projectRoot, { withFileTypes: true });
  const project = entries.find(
    (entry) => entry.isDirectory() && entry.name.endsWith('.xcodeproj')
  );
  return project ? project.name.replace(/\.xcodeproj$/, '') : undefined;
}

/**
 * 将本地构建好的 Qwen3-4B-Q4_K_M.gguf 直接打进主 App 的 Bundle Resources。
 * 这样 App 安装即自带离线模型，用户无需二次下载。
 */
module.exports = function withBundledLlm(config) {
  config = withDangerousMod(config, [
    'ios',
    async (cfg) => {
      const iosRoot = cfg.modRequest.platformProjectRoot;
      const projectDir = findProjectDir(iosRoot);
      if (!projectDir) {
        throw new Error('withBundledLlm: 找不到主工程的 .xcodeproj');
      }

      const src = path.join(cfg.modRequest.projectRoot, 'native', 'models', MODEL_FILENAME);
      if (!fs.existsSync(src)) {
        if (process.env.REQUIRE_BUNDLED_LLM === '1') {
          throw new Error(`withBundledLlm: 缺少内置模型文件 ${src}`);
        }
        console.warn(`[withBundledLlm] 未找到 ${src}，跳过打入内置模型（本地非发包模式）`);
        return cfg;
      }

      const targetDir = path.join(iosRoot, projectDir);
      fs.mkdirSync(targetDir, { recursive: true });
      const dest = path.join(targetDir, MODEL_FILENAME);
      fs.copyFileSync(src, dest);
      return cfg;
    },
  ]);

  config = withXcodeProject(config, (cfg) => {
    const project = cfg.modResults;
    const iosRoot = cfg.modRequest.platformProjectRoot;
    const projectDir = findProjectDir(iosRoot) || cfg.modRequest.projectName;
    const srcModel = path.join(cfg.modRequest.projectRoot, 'native', 'models', MODEL_FILENAME);
    if (!fs.existsSync(srcModel)) {
      return cfg;
    }

    const first = project.getFirstTarget();
    const targetUuid =
      (typeof project.findTargetKey === 'function' &&
        (project.findTargetKey(projectDir) || project.findTargetKey('Bukajizhang'))) ||
      first?.uuid;

    if (!targetUuid) {
      throw new Error('withBundledLlm: 找不到主 App target');
    }

    const mainGroup = project.getFirstProject().firstProject.mainGroup;
    const stripQuotes = (p) => String(p || '').replace(/^"|"$/g, '');
    const relativePath = `${projectDir}/${MODEL_FILENAME}`;
    const hasFile = Object.values(project.pbxFileReferenceSection()).some(
      (ref) => ref && stripQuotes(ref.path) === relativePath
    );
    if (!hasFile) {
      project.addResourceFile(relativePath, { target: targetUuid }, mainGroup);
    }

    return cfg;
  });

  return config;
};
