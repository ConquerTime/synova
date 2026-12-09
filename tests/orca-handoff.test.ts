import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildOrcaHandoffTitle,
  canSendToOrca,
  ORCA_HANDOFF_BOT_STORAGE_KEY,
  ORCA_HANDOFF_TITLE_MAX,
  resolveSelectedOrcaBot,
} from '../src/lib/kb/revision-queue/orca-handoff';

const bots = [{ name: '学习伙伴' }, { name: 'CTO' }];

test('上次 bot 选择只留在浏览器 localStorage 的固定键', () => {
  assert.equal(ORCA_HANDOFF_BOT_STORAGE_KEY, 'synova.orcaHandoffBot');
});

test('上次选择仍在列表则保留，否则清空', () => {
  assert.equal(resolveSelectedOrcaBot('CTO', bots), 'CTO');
  assert.equal(resolveSelectedOrcaBot('已经删除的 bot', bots), null);
  assert.equal(resolveSelectedOrcaBot(null, bots), null);
});

test('无命令、未选择或没有条目时不可发送', () => {
  assert.equal(canSendToOrca({ available: true, selected: 'CTO', count: 2 }), true);
  assert.equal(canSendToOrca({ available: true, selected: 'CTO', count: 2, bots }), true);
  assert.equal(canSendToOrca({ available: true, selected: '已删除', count: 2, bots }), false);
  assert.equal(canSendToOrca({ available: false, selected: 'CTO', count: 2 }), false);
  assert.equal(canSendToOrca({ available: true, selected: null, count: 2 }), false);
  assert.equal(canSendToOrca({ available: true, selected: 'CTO', count: 0 }), false);
  assert.equal(canSendToOrca({ available: true, selected: 'CTO', count: 2, busy: true }), false);
});

test('标题按修订 / 伴学与范围生成，保持单行且封顶', () => {
  assert.equal(
    buildOrcaHandoffTitle('revision', ['wiki/topic/note.md']),
    'Synova 备注 · wiki/topic/note.md'
  );
  assert.equal(
    buildOrcaHandoffTitle('study', ['wiki/a.md', 'wiki/b.md', 'wiki/c.md']),
    'Synova 伴学 · 3 篇'
  );
  const long = buildOrcaHandoffTitle('revision', [`wiki/${'很长的路径'.repeat(40)}.md`]);
  assert.ok(long.length <= ORCA_HANDOFF_TITLE_MAX);
  const multiline = buildOrcaHandoffTitle('revision', ['wiki/a\nb.md']);
  assert.equal(multiline.includes('\n'), false);
});