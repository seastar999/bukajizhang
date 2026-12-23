/**
 * 把纯 JS 的自动记账引擎打包成原生可加载的单文件。
 *
 * 产物：native/generated/auto-engine.js
 * Swift 的 Intent 用 JavaScriptCore 加载它，避免 Swift / JS 两套分类规则。
 */
const fs = require('fs');
const path = require('path');

async function main() {
  const esbuild = require('esbuild');
  const root = path.join(__dirname, '..');
  const outDir = path.join(root, 'native', 'generated');
  fs.mkdirSync(outDir, { recursive: true });

  const result = await esbuild.build({
    entryPoints: [path.join(root, 'src', 'headless', 'autoEngine.ts')],
    bundle: true,
    format: 'iife',
    platform: 'neutral',
    target: 'es2018',
    write: false,
    legalComments: 'none',
    logLevel: 'silent',
  });

  const code = result.outputFiles[0].text;
  const outFile = path.join(outDir, 'auto-engine.js');
  fs.writeFileSync(outFile, code);
  console.log(
    `[auto-engine] ${path.relative(root, outFile)} ${(code.length / 1024).toFixed(1)} KB`
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
