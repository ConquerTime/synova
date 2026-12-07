import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCliArgs } from '../src/lib/args.js';
import { CliError } from '../src/lib/errors.js';

test('no arguments defaults to start with safe local defaults', () => {
  const parsed = parseCliArgs([]);
  assert.equal(parsed.command, 'start');
  assert.equal(parsed.options.host, undefined);
  assert.equal(parsed.options.port, undefined);
  assert.equal(parsed.options.open, true);
});

test('start parses kb, host, port, no-open, runtime options', () => {
  const parsed = parseCliArgs([
    'start',
    '--kb',
    './my-brain',
    '--host',
    '0.0.0.0',
    '--port',
    '4000',
    '--no-open',
    '--runtime-version',
    '1.2.3',
    '--runtime-tarball',
    './runtime.tgz',
  ]);
  assert.equal(parsed.command, 'start');
  assert.deepEqual(parsed.options, {
    help: false,
    version: false,
    kb: './my-brain',
    host: '0.0.0.0',
    port: 4000,
    open: false,
    runtimeVersion: '1.2.3',
    runtimeTarball: './runtime.tgz',
  });
});

test('a leading option is treated as start', () => {
  const parsed = parseCliArgs(['--kb', './kb', '--no-open']);
  assert.equal(parsed.command, 'start');
  assert.equal(parsed.options.kb, './kb');
  assert.equal(parsed.options.open, false);
});

test('init parses target and flags', () => {
  const parsed = parseCliArgs(['init', 'my-brain', '--no-git', '--force', '--set-default']);
  assert.equal(parsed.command, 'init');
  assert.deepEqual(parsed.positionals, ['my-brain']);
  assert.deepEqual(parsed.options, {
    help: false,
    version: false,
    noGit: true,
    force: true,
    setDefault: true,
  });
});

test('sync rejects conflicting --write and --check', () => {
  assert.throws(
    () => parseCliArgs(['sync', '--write', '--check']),
    (err) => err instanceof CliError
  );
});

test('unknown commands, flags, and extra positionals fail with CliError', () => {
  assert.throws(() => parseCliArgs(['publish']), (err) => err instanceof CliError);
  assert.throws(
    () => parseCliArgs(['start', '--bogus']),
    (err) => err instanceof CliError
  );
  assert.throws(
    () => parseCliArgs(['init', 'a', 'b']),
    (err) => err instanceof CliError
  );
  assert.throws(
    () => parseCliArgs(['start', 'extra']),
    (err) => err instanceof CliError
  );
  assert.throws(
    () => parseCliArgs(['start', '--port', 'abc']),
    (err) => err instanceof CliError
  );
  assert.throws(
    () => parseCliArgs(['start', '--port', '70000']),
    (err) => err instanceof CliError
  );
});

test('help and version are recognized at top level and per command', () => {
  assert.equal(parseCliArgs(['--help']).command, 'help');
  assert.equal(parseCliArgs(['-v']).command, 'version');
  assert.equal(parseCliArgs(['doctor', '--help']).options.help, true);
  assert.equal(parseCliArgs(['doctor', '--version']).options.version, true);
});
