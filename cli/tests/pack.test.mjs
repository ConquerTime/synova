import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { runNpm } from '../src/lib/npm.js';
import { makeTempDir } from './helpers.mjs';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(testDir, '..', '..');
const cliRoot = path.join(repoRoot, 'cli');
const nodeMajor = Number.parseInt(process.versions.node.split('.')[0], 10);
const node24Only = nodeMajor >= 24 ? false : '需要 Node.js >= 24 才能执行打包后的 CLI';

function listFiles(root) {
  const results = [];
  const walk = (dir, rel) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === '.DS_Store') continue;
      const relPath = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) walk(path.join(dir, entry.name), relPath);
      else if (entry.isFile()) results.push(relPath);
    }
  };
  walk(root, '');
  return results.sort();
}

function runInstalledCli(cliBin, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cliBin, ...args], {
      cwd: env.SYNOVA_TEST_CWD,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.once('error', reject);
    child.once('exit', (code) => resolve({ code, stdout, stderr }));
  });
}

test('npm pack tarball contains every asset and init writes .gitignore', { skip: node24Only }, async () => {
  const base = makeTempDir('synova-pack-');
  const packDir = path.join(base, 'pack');
  fs.mkdirSync(packDir, { recursive: true });

  try {
    const packed = await runNpm(
      ['pack', './cli', '--pack-destination', packDir, '--json', '--loglevel=error'],
      { cwd: repoRoot, env: process.env }
    );
    assert.equal(packed.code, 0, packed.stderr);
    const meta = Array.isArray(JSON.parse(packed.stdout))
      ? JSON.parse(packed.stdout)[0]
      : JSON.parse(packed.stdout);
    const tarball = path.join(packDir, meta.filename);
    assert.equal(fs.existsSync(tarball), true);

    const installRoot = path.join(base, 'install');
    const install = await runNpm(
      [
        'install',
        tarball,
        '--prefix',
        installRoot,
        '--no-audit',
        '--no-fund',
        '--prefer-offline',
        '--loglevel=error',
      ],
      { cwd: repoRoot, env: process.env }
    );
    assert.equal(install.code, 0, install.stderr);
    const packageRoot = path.join(installRoot, 'node_modules', 'synova-cli');
    assert.equal(fs.existsSync(path.join(packageRoot, 'package.json')), true);
    const binShim = path.join(
      installRoot,
      'node_modules',
      '.bin',
      process.platform === 'win32' ? 'synova.cmd' : 'synova'
    );
    assert.equal(fs.existsSync(binShim), true, 'npm install 必须创建 bin 入口');

    const packagedAssets = path.join(packageRoot, 'assets');
    const expectedAssets = listFiles(path.join(cliRoot, 'assets'));
    const actualAssets = listFiles(packagedAssets);
    assert.deepEqual(actualAssets, expectedAssets, 'npm pack asset set must match cli/assets');
    assert.equal(
      actualAssets.includes('kb-template/gitignore.template'),
      true,
      'gitignore.template must survive npm-packlist'
    );
    assert.equal(actualAssets.includes('kb-template/.gitignore'), false);

    const kbDir = path.join(base, 'brain');
    const env = {
      ...process.env,
      SYNOVA_HOME: path.join(base, 'home'),
      SYNOVA_CONFIG_DIR: path.join(base, 'config'),
      SYNOVA_TEST_CWD: base,
    };
    const init = await runInstalledCli(
      path.join(packageRoot, 'bin', 'synova.js'),
      ['init', kbDir, '--no-git'],
      env
    );
    assert.equal(init.code, 0, `${init.stdout}\n${init.stderr}`);

    const templateRoot = path.join(packagedAssets, 'kb-template');
    for (const rel of listFiles(templateRoot)) {
      const targetRel = rel === 'gitignore.template' ? '.gitignore' : rel;
      const target = path.join(kbDir, ...targetRel.split('/'));
      assert.equal(fs.existsSync(target), true, `init 缺少模板文件 ${targetRel}`);
      assert.deepEqual(
        fs.readFileSync(target),
        fs.readFileSync(path.join(templateRoot, ...rel.split('/'))),
        `${targetRel} 内容不一致`
      );
    }

    const manifest = JSON.parse(
      fs.readFileSync(path.join(packagedAssets, 'kb-skills', 'manifest.json'), 'utf8')
    );
    for (const skill of manifest.skills) {
      const skillRoot = path.join(packagedAssets, 'kb-skills', ...skill.path.split('/'));
      for (const rel of listFiles(skillRoot)) {
        const target = path.join(
          kbDir,
          '.agents',
          'skills',
          skill.name,
          ...rel.split('/')
        );
        assert.equal(fs.existsSync(target), true, `init 缺少 skill 文件 ${skill.name}/${rel}`);
      }
    }

    const gitignore = fs.readFileSync(path.join(kbDir, '.gitignore'), 'utf8');
    assert.match(gitignore, /\.kb\//);
    assert.match(gitignore, /node_modules\//);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
