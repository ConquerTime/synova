import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import {
  listOrcaBots,
  OrcaBridgeError,
  resolveOrcaCommand,
  sendOrcaHandoff,
} from '../src/lib/kb/revision-queue/orca-bridge';

const ORCA = '/opt/orca';

function executableOnly(target: string) {
  return (candidate: string) => candidate === target;
}

test('找不到 orca 命令时视为不可用', () => {
  assert.equal(
    resolveOrcaCommand({
      env: { PATH: '/definitely/not/here' },
      isExecutable: () => false,
    }),
    null
  );
});

test('ORCA_CLI_COMMAND 不可执行时回退到 PATH', () => {
  const binDir = path.join(path.sep, 'usr', 'local', 'bin');
  const resolved = resolveOrcaCommand({
    env: {
      ORCA_CLI_COMMAND: '/broken/orca',
      PATH: [path.join(path.sep, 'usr', 'bin'), binDir].join(path.delimiter),
    },
    isExecutable: executableOnly(path.join(binDir, 'orca')),
  });
  assert.equal(resolved, path.join(binDir, 'orca'));
});

test('读取 bot 列表并跳过 paused', async () => {
  const calls: Array<{ command: string; args: string[] }> = [];
  const result = await listOrcaBots({
    env: { ORCA_CLI_COMMAND: ORCA },
    isExecutable: executableOnly(ORCA),
    runProcess: async (command, args) => {
      calls.push({ command, args });
      return {
        code: 0,
        stderr: '',
        stdout: JSON.stringify({
          ok: true,
          result: {
            bots: [
              { id: 'a', name: '学习伙伴', paused: false, agent: 'x', specialty: '伴学' },
              { id: 'b', name: '暂停中的 bot', paused: true },
              { id: 'c', name: 'CTO', paused: false, specialty: '技术' },
            ],
            unreachable: [],
          },
        }),
      };
    },
  });

  assert.equal(result.command, ORCA);
  assert.deepEqual(result.bots, [
    { name: '学习伙伴', id: 'a', specialty: '伴学' },
    { name: 'CTO', id: 'c', specialty: '技术' },
  ]);
  assert.deepEqual(calls, [{ command: ORCA, args: ['bot', 'list', '--json'] }]);
});

test('没有命令时列出 bot 会报不可用', async () => {
  await assert.rejects(
    () =>
      listOrcaBots({
        env: { PATH: '/definitely/not/here' },
        isExecutable: () => false,
        runProcess: async () => ({ code: 0, stdout: '', stderr: '' }),
      }),
    (err) => err instanceof OrcaBridgeError && err.code === 'orca-unavailable'
  );
});

test('bot list 失败时抛出列表错误', async () => {
  await assert.rejects(
    () =>
      listOrcaBots({
        env: { ORCA_CLI_COMMAND: ORCA },
        isExecutable: executableOnly(ORCA),
        runProcess: async () => ({ code: 2, stdout: '', stderr: 'orca not running' }),
      }),
    (err) => err instanceof OrcaBridgeError && err.code === 'orca-list-failed'
  );
});
test('合法发送使用参数数组、新 chat 与正文临时文件', async () => {
  const fs = await import('node:fs');
  let captured: {
    command: string;
    args: string[];
    body: string;
    bodyPath: string;
  } | null = null;

  const result = await sendOrcaHandoff(
    {
      bots: [{ name: '学习伙伴' }],
      botName: '学习伙伴',
      subject: 'Synova 备注 · wiki/topic/note.md',
      body: '这是交接正文',
    },
    {
      env: { ORCA_CLI_COMMAND: ORCA },
      isExecutable: executableOnly(ORCA),
      runProcess: async (command, args) => {
        const bodyPath = args[args.indexOf('--body-file') + 1];
        captured = { command, args, bodyPath, body: fs.readFileSync(bodyPath, 'utf8') };
        return { code: 0, stdout: '', stderr: '' };
      },
    }
  );

  assert.equal(result.command, ORCA);
  assert.deepEqual(captured!.args.slice(0, 10), [
    'orchestration',
    'send',
    '--to',
    'bot:学习伙伴',
    '--type',
    'handoff',
    '--chat',
    'new',
    '--subject',
    'Synova 备注 · wiki/topic/note.md',
  ]);
  assert.equal(captured!.args[10], '--body-file');
  assert.equal(captured!.body, '这是交接正文');
  assert.equal(fs.existsSync(captured!.bodyPath), false);
});

test('名称不在当次列表时拒绝且不启动进程', async () => {
  let spawned = false;
  await assert.rejects(
    () =>
      sendOrcaHandoff(
        {
          bots: [{ name: 'CTO' }],
          botName: '学习伙伴',
          subject: 'Synova 备注 · 1 篇',
          body: '正文',
        },
        {
          env: { ORCA_CLI_COMMAND: ORCA },
          isExecutable: executableOnly(ORCA),
          runProcess: async () => {
            spawned = true;
            return { code: 0, stdout: '', stderr: '' };
          },
        }
      ),
    (err) => err instanceof OrcaBridgeError && err.code === 'bot-not-listed'
  );
  assert.equal(spawned, false);
});

test('bot 名称中的空格与标点作为单个参数传递', async () => {
  let capturedArgs: string[] = [];
  const botName = '学习 伙伴 / CTO (beta)';
  await sendOrcaHandoff(
    {
      bots: [{ name: botName }],
      botName,
      subject: 'Synova 伴学 · 2 篇',
      body: '伴学正文',
    },
    {
      env: { ORCA_CLI_COMMAND: ORCA },
      isExecutable: executableOnly(ORCA),
      runProcess: async (_command, args) => {
        capturedArgs = args;
        return { code: 0, stdout: '', stderr: '' };
      },
    }
  );
  assert.equal(capturedArgs[3], `bot:${botName}`);
  assert.equal(capturedArgs.filter((arg) => arg.includes('学习 伙伴')).length, 1);
});

test('发送失败时返回错误并清理正文文件', async () => {
  const fs = await import('node:fs');
  let bodyPath = '';
  await assert.rejects(
    () =>
      sendOrcaHandoff(
        {
          bots: [{ name: 'CTO' }],
          botName: 'CTO',
          subject: 'Synova 备注 · 1 篇',
          body: '正文',
        },
        {
          env: { ORCA_CLI_COMMAND: ORCA },
          isExecutable: executableOnly(ORCA),
          runProcess: async (_command, args) => {
            bodyPath = args[args.indexOf('--body-file') + 1];
            assert.equal(fs.existsSync(bodyPath), true);
            return { code: 1, stdout: '', stderr: 'chat creation failed' };
          },
        }
      ),
    (err) =>
      err instanceof OrcaBridgeError &&
      err.code === 'send-failed' &&
      err.message.includes('chat creation failed')
  );
  assert.equal(fs.existsSync(bodyPath), false);
});
