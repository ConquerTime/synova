import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { c as createTar } from 'tar';

export function makeTempDir(prefix = 'synova-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export function makeKb(root, layers = ['sources', 'wiki', 'self', 'spaces']) {
  for (const layer of layers) {
    fs.mkdirSync(path.join(root, layer), { recursive: true });
  }
  return root;
}

export function writeFile(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, 'utf8');
}

export function readFile(filePath) {
  return fs.readFileSync(filePath, 'utf8');
}

export function captureUi() {
  const lines = [];
  const errors = [];
  const record = (prefix) => (message) => {
    lines.push(prefix ? `[${prefix}] ${message}` : String(message));
  };
  const ui = {
    print: record(''),
    info: record('info'),
    ok: record('ok'),
    warn: (message) => {
      warnings.push(message);
      lines.push(`[warn] ${message}`);
    },
    error: (message) => {
      errors.push(message);
      lines.push(`[error] ${message}`);
    },
    blank: () => lines.push(''),
  };
  const warnings = [];
  return {
    ui,
    lines,
    errors,
    warnings,
    text: () => lines.join('\n'),
  };
}

export async function makeRuntimeTarball({
  version = '0.1.0',
  name = 'synova-runtime',
  withServer = true,
  extraFiles = {},
} = {}) {
  const root = makeTempDir('synova-runtime-pkg-');
  const stage = path.join(root, 'package');
  fs.mkdirSync(path.join(stage, '.next'), { recursive: true });
  fs.writeFileSync(
    path.join(stage, 'package.json'),
    `${JSON.stringify({ name, version, private: false }, null, 2)}\n`,
    'utf8'
  );
  if (withServer) {
    fs.writeFileSync(path.join(stage, 'server.js'), 'console.log("runtime");\n', 'utf8');
  }
  fs.writeFileSync(path.join(stage, '.next', 'BUILD_ID'), 'test-build\n', 'utf8');
  for (const [rel, content] of Object.entries(extraFiles)) {
    const target = path.join(stage, ...rel.split('/'));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content, 'utf8');
  }
  const tarball = path.join(root, `${name}-${version}.tgz`);
  await createTar({ file: tarball, gzip: true, cwd: root }, ['package']);
  return { tarball, root, stage };
}

export function listResidualInstallFiles(homeDir) {
  const runtimeRoot = path.join(homeDir, 'runtime');
  try {
    return fs.readdirSync(runtimeRoot).filter((name) => name.startsWith('.tmp-'));
  } catch {
    return [];
  }
}

export function hashTree(root) {
  const parts = [];
  const walk = (dir, rel) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
    for (const entry of entries) {
      const relPath = rel ? `${rel}/${entry.name}` : entry.name;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(abs, relPath);
      } else if (entry.isFile()) {
        const content = fs.readFileSync(abs);
        parts.push(`${relPath}:${crypto.createHash('sha256').update(content).digest('hex')}`);
      }
    }
  };
  walk(root, '');
  return crypto.createHash('sha256').update(parts.join('\n')).digest('hex');
}