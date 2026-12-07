#!/usr/bin/env node
// 组装 Synova 运行时 tarball：Next.js standalone + static + public + 包元数据。
// 用法：node scripts/build-runtime.mjs [--skip-build] [--out dist] [--version 0.1.0]
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { c as createTar } from 'tar';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');
const nextBin = path.join(repoRoot, 'node_modules', 'next', 'dist', 'bin', 'next');

const args = process.argv.slice(2);
function flag(name) {
  return args.includes(name);
}
function option(name, fallback) {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}

const skipBuild = flag('--skip-build');
const outDir = path.resolve(repoRoot, option('--out', 'dist'));
const appPkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
const version = option('--version', process.env.SYNOVA_RUNTIME_VERSION || appPkg.version);
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error(`[build-runtime] 版本号非法：${version}`);
  process.exit(1);
}

if (!skipBuild) {
  if (!fs.existsSync(nextBin)) {
    console.error('[build-runtime] 找不到 Next.js，请先执行 npm ci');
    process.exit(1);
  }
  console.log('[build-runtime] next build ...');
  const build = spawnSync(process.execPath, [nextBin, 'build'], {
    cwd: repoRoot,
    stdio: 'inherit',
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' },
  });
  if (build.status !== 0) {
    console.error(`[build-runtime] next build 失败，退出码 ${build.status ?? 'unknown'}`);
    process.exit(build.status ?? 1);
  }
}

const standaloneDir = path.join(repoRoot, '.next', 'standalone');
const staticDir = path.join(repoRoot, '.next', 'static');
const publicDir = path.join(repoRoot, 'public');
if (!fs.existsSync(path.join(standaloneDir, 'server.js'))) {
  console.error(
    `[build-runtime] 缺少 ${path.join(standaloneDir, 'server.js')}；` +
      '请确认 next.config.ts 设置了 output: "standalone" 并先构建。'
  );
  process.exit(1);
}
if (!fs.existsSync(staticDir)) {
  console.error(`[build-runtime] 缺少 ${staticDir}`);
  process.exit(1);
}

fs.mkdirSync(outDir, { recursive: true });
const stageRoot = fs.mkdtempSync(path.join(outDir, '.runtime-stage-'));
const packageDir = path.join(stageRoot, 'package');

const PRUNE_ENTRIES = [
  '.agents',
  '.env',
  '.env.example',
  '.env.local',
  '.github',
  '.kb',
  'AGENTS.md',
  'GLOSSARY.md',
  'README.md',
  'cli',
  'dist',
  'doc-templates',
  'docs',
  'kb-skills',
  'next.config.ts',
  'package-lock.json',
  'postcss.config.mjs',
  'scripts',
  'skills-lock.json',
  'src',
  'tests',
  'tsconfig.json',
  'tsconfig.tsbuildinfo',
  'node_modules/@emnapi',
  'node_modules/@img',
  'node_modules/detect-libc',
  'node_modules/sharp',
];

const TEXT_EXTENSIONS = new Set([
  '.js',
  '.mjs',
  '.cjs',
  '.json',
  '.map',
  '.txt',
  '.md',
  '.html',
  '.css',
]);

function materializeSymlinks(root) {
  let materialized = 0;
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) {
        const target = fs.realpathSync(abs);
        const stat = fs.statSync(target);
        try {
          // unlink works for file and directory symlinks (Node 25 rejects
          // rmSync on a directory symlink with ERR_FS_EISDIR).
          fs.unlinkSync(abs);
        } catch (err) {
          if (process.platform !== 'win32') throw err;
          fs.rmdirSync(abs);
        }
        if (stat.isDirectory()) {
          fs.cpSync(target, abs, { recursive: true, dereference: true });
        } else {
          fs.copyFileSync(target, abs);
        }
        materialized += 1;
      } else if (entry.isDirectory()) {
        walk(abs);
      }
    }
  };
  walk(root);
  return materialized;
}

function removeSourceMaps(root) {
  let removed = 0;
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        walk(abs);
        continue;
      }
      if (entry.name.endsWith('.map')) {
        fs.rmSync(abs, { force: true });
        removed += 1;
      }
    }
  };
  walk(root);
  return removed;
}

function sanitizeMachinePaths(root, needle) {
  const escapedNeedle = JSON.stringify(needle).slice(1, -1);
  let replacements = 0;
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        walk(abs);
        continue;
      }
      if (!TEXT_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) continue;
      let content;
      try {
        content = fs.readFileSync(abs, 'utf8');
      } catch {
        continue;
      }
      let next = content;
      if (next.includes(needle)) next = next.split(needle).join('<runtime>');
      if (escapedNeedle !== needle && next.includes(escapedNeedle)) {
        next = next.split(escapedNeedle).join('<runtime>');
      }
      if (next !== content) {
        fs.writeFileSync(abs, next, 'utf8');
        replacements += 1;
      }
    }
  };
  walk(root);
  return replacements;
}

function findNativeBinaries(root) {
  const extensions = new Set(['.node', '.dylib', '.so', '.dll', '.exe']);
  const hits = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        walk(abs);
        continue;
      }
      if (extensions.has(path.extname(entry.name).toLowerCase())) hits.push(abs);
    }
  };
  walk(root);
  return hits;
}

function assertNoMachinePath(root, needle) {
  const escapedNeedle = JSON.stringify(needle).slice(1, -1);
  const hits = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        walk(abs);
        continue;
      }
      if (!TEXT_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) continue;
      try {
        const content = fs.readFileSync(abs, 'utf8');
        if (content.includes(needle) || content.includes(escapedNeedle)) hits.push(abs);
      } catch {
        // ignore unreadable files
      }
    }
  };
  walk(root);
  return hits;
}

try {
  fs.cpSync(standaloneDir, packageDir, { recursive: true, dereference: false });
  const materialized = materializeSymlinks(packageDir);
  if (materialized > 0) {
    console.log(`[build-runtime] 已展开 ${materialized} 个符号链接`);
  }
  const removedMaps = removeSourceMaps(packageDir);
  if (removedMaps > 0) {
    console.log(`[build-runtime] 已移除 ${removedMaps} 个 source map`);
  }
  for (const entry of PRUNE_ENTRIES) {
    fs.rmSync(path.join(packageDir, entry), { recursive: true, force: true });
  }
  fs.mkdirSync(path.join(packageDir, '.next'), { recursive: true });
  fs.cpSync(staticDir, path.join(packageDir, '.next', 'static'), {
    recursive: true,
    dereference: true,
  });
  if (fs.existsSync(publicDir)) {
    fs.cpSync(publicDir, path.join(packageDir, 'public'), {
      recursive: true,
      dereference: true,
    });
  }

  // Next file tracing only copies part of kb-template; the App can create a new
  // KB from it, so ship the complete template explicitly.
  const templateSource = path.join(repoRoot, 'kb-template');
  const templateTarget = path.join(packageDir, 'kb-template');
  if (fs.existsSync(templateSource)) {
    fs.rmSync(templateTarget, { recursive: true, force: true });
    fs.cpSync(templateSource, templateTarget, {
      recursive: true,
      dereference: true,
      filter: (src) => !/[\\/](?:\.DS_Store|\.git)(?:[\\/]|$)/.test(src),
    });
  }

  const sanitized = sanitizeMachinePaths(packageDir, repoRoot);
  const leaked = assertNoMachinePath(packageDir, repoRoot);
  if (leaked.length > 0) {
    console.error(
      `[build-runtime] 构建路径清理失败，以下文件仍包含 ${repoRoot}：\n${leaked.join('\n')}`
    );
    process.exit(1);
  }
  if (sanitized > 0) {
    console.log(`[build-runtime] 已清理 ${sanitized} 个文件中的构建机绝对路径`);
  }

  const nativeBinaries = findNativeBinaries(packageDir);
  if (nativeBinaries.length > 0) {
    console.error(
      '[build-runtime] 运行时中混入平台专属二进制，无法跨平台分发：\n' +
        nativeBinaries.map((file) => `  ${file}`).join('\n')
    );
    process.exit(1);
  }

  const existingPkgPath = path.join(packageDir, 'package.json');
  const runtimePkg = {
    name: 'synova-runtime',
    version,
    private: false,
    description: 'Synova · 星脑 Companion App 预构建运行时（Next.js standalone）',
    license: 'MIT',
    type: 'module',
    main: 'server.js',
    engines: { node: '>=24.0.0' },
  };
  fs.writeFileSync(
    existingPkgPath,
    `${JSON.stringify(runtimePkg, null, 2)}\n`,
    'utf8'
  );

  const tarball = path.join(outDir, `synova-runtime-${version}.tgz`);
  fs.rmSync(tarball, { force: true });
  await createTar(
    {
      gzip: true,
      file: tarball,
      cwd: stageRoot,
      portable: true,
      dereference: true,
    },
    ['package']
  );

  const digest = crypto
    .createHash('sha512')
    .update(fs.readFileSync(tarball))
    .digest('base64');
  const integrity = `sha512-${digest}`;
  fs.writeFileSync(`${tarball}.sha512`, `${integrity}\n`, 'utf8');

  const sizeMb = (fs.statSync(tarball).size / 1024 / 1024).toFixed(2);
  console.log(`[build-runtime] 完成：${tarball}`);
  console.log(`[build-runtime] 大小：${sizeMb} MB`);
  console.log(`[build-runtime] integrity：${integrity}`);
  console.log(`RUNTIME_TARBALL=${tarball}`);
  console.log(`RUNTIME_INTEGRITY=${integrity}`);
} finally {
  fs.rmSync(stageRoot, { recursive: true, force: true });
}
