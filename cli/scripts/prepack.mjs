import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const packageRoot = path.resolve(scriptDir, '..');
const repoRoot = path.resolve(packageRoot, '..');
const assetsDir = path.join(packageRoot, 'assets');

const cliPkg = JSON.parse(fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8'));
const appPkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
if (cliPkg.version !== appPkg.version) {
  throw new Error(
    `synova-cli (${cliPkg.version}) 与 App (${appPkg.version}) 版本不一致；` +
      '发布前请同步版本，CLI 默认按自身版本下载运行时。'
  );
}

fs.rmSync(assetsDir, { recursive: true, force: true });
fs.mkdirSync(assetsDir, { recursive: true });

for (const name of ['kb-template', 'kb-skills']) {
  const source = path.join(repoRoot, name);
  if (!fs.existsSync(source)) {
    throw new Error(`找不到要打包的资产目录：${source}`);
  }
  fs.cpSync(source, path.join(assetsDir, name), {
    recursive: true,
    filter: (src) => !/[\\/](?:\.DS_Store|\.git)(?:[\\/]|$)/.test(src),
  });
}

// npm-packlist always excludes `.gitignore`, even when `files` whitelists it.
// Ship it under a packable name; `synova init` maps it back to `.gitignore`.
const gitignore = path.join(assetsDir, 'kb-template', '.gitignore');
if (fs.existsSync(gitignore)) {
  fs.renameSync(gitignore, path.join(assetsDir, 'kb-template', 'gitignore.template'));
}

const manifest = JSON.parse(
  fs.readFileSync(path.join(assetsDir, 'kb-skills', 'manifest.json'), 'utf8')
);
if (!fs.existsSync(path.join(assetsDir, 'kb-template', 'AGENTS.md'))) {
  throw new Error('assets/kb-template 缺少 AGENTS.md');
}

console.error(
  `[prepack] assets 已生成：kb-template + ${manifest.skills.length} 个 skill（synova-cli@${cliPkg.version}）`
);
