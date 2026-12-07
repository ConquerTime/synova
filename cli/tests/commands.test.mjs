import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { runDoctor } from '../src/commands/doctor.js';
import { runStart } from '../src/commands/start.js';
import { runUpdate } from '../src/commands/update.js';
import { main } from '../src/main.js';
import { CLI_VERSION } from '../src/lib/package-info.js';
import {
  captureUi,
  hashTree,
  makeKb,
  makeRuntimeTarball,
  makeTempDir,
  writeFile,
} from './helpers.mjs';

test('main handles --version and --help without touching the KB', async () => {
  const versionUi = captureUi();
  assert.equal(await main(['--version'], { ui: versionUi.ui }), 0);
  assert.equal(versionUi.text().trim(), CLI_VERSION);

  const helpUi = captureUi();
  assert.equal(await main(['--help'], { ui: helpUi.ui }), 0);
  assert.match(helpUi.text(), /用法:/);
  assert.match(helpUi.text(), /synova init/);

  const badUi = captureUi();
  assert.equal(await main(['publish'], { ui: badUi.ui }), 1);
  assert.match(badUi.text(), /未知命令/);
});

test('doctor fails clearly when no KB can be resolved', async () => {
  const base = makeTempDir();
  const captured = captureUi();
  const code = await runDoctor({}, {
    ui: captured.ui,
    cwd: path.join(base, 'empty'),
    env: { SYNOVA_CONFIG_DIR: path.join(base, 'config') },
  });
  assert.equal(code, 1);
  assert.match(captured.text(), /\[fail\] 知识库/);
  assert.match(captured.text(), /结果：失败/);
});

test('start rejects KBs missing any of the four layers', async () => {
  const base = makeTempDir();
  const kb = path.join(base, 'partial');
  fs.mkdirSync(path.join(kb, 'wiki'), { recursive: true });
  const captured = captureUi();
  await assert.rejects(
    runStart({ kb, open: false }, {
      ui: captured.ui,
      cwd: base,
      env: {
        SYNOVA_HOME: path.join(base, 'home'),
        SYNOVA_CONFIG_DIR: path.join(base, 'config'),
      },
    }),
    (err) => /不是完整的知识库/.test(err.message) && /sources/.test(err.message)
  );
});

test('update only replaces the runtime and leaves the KB untouched', async () => {
  const base = makeTempDir();
  const kb = makeKb(path.join(base, 'brain'));
  writeFile(path.join(kb, 'wiki', 'note.md'), '# note\n');
  const before = hashTree(kb);
  const home = path.join(base, 'home');
  const { tarball } = await makeRuntimeTarball({ version: '0.1.0' });
  const env = {
    SYNOVA_HOME: home,
    SYNOVA_CONFIG_DIR: path.join(base, 'config'),
  };

  const captured = captureUi();
  const code = await runUpdate({ runtimeTarball: tarball }, {
    ui: captured.ui,
    cwd: base,
    env,
  });
  assert.equal(code, 0);
  assert.equal(fs.existsSync(path.join(home, 'runtime', '0.1.0', 'server.js')), true);
  const active = JSON.parse(
    fs.readFileSync(path.join(home, 'runtime', 'current.json'), 'utf8')
  );
  assert.equal(active.version, '0.1.0');
  assert.equal(hashTree(kb), before);
  assert.match(captured.text(), /知识库未做任何改动/);

  const second = captureUi();
  assert.equal(
    await runUpdate({ runtimeTarball: tarball }, { ui: second.ui, cwd: base, env }),
    0
  );
  assert.equal(hashTree(kb), before);
});
