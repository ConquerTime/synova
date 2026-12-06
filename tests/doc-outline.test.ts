import assert from 'node:assert/strict';
import test from 'node:test';
import {
  findActiveOutlineId,
  toOutlineItems,
} from '../src/lib/kb/doc-outline';

test('toOutlineItems keeps only navigable H2/H3 with ids', () => {
  const items = toOutlineItems([
    { id: 'title', text: '文档标题', level: 1 },
    { id: '背景', text: ' 背景 ', level: 2 },
    { id: '', text: '无 id', level: 2 },
    { id: '空标题', text: '   ', level: 2 },
    { id: '小节', text: '小节', level: 3 },
    { id: '更深', text: '更深', level: 4 },
  ]);

  assert.deepEqual(items, [
    { id: '背景', text: '背景', level: 2 },
    { id: '小节', text: '小节', level: 3 },
  ]);
});

test('toOutlineItems skips the auto-related section', () => {
  const items = toOutlineItems([
    { id: '正文', text: '正文', level: 2 },
    { id: '关联知识', text: '关联知识', level: 2 },
  ]);

  assert.deepEqual(items, [{ id: '正文', text: '正文', level: 2 }]);
});

test('findActiveOutlineId returns null before the first heading crosses the threshold', () => {
  assert.equal(
    findActiveOutlineId(
      [
        { id: 'a', top: 120 },
        { id: 'b', top: 400 },
      ],
      96
    ),
    null
  );
});

test('findActiveOutlineId picks the last crossed heading', () => {
  assert.equal(
    findActiveOutlineId(
      [
        { id: 'a', top: 20 },
        { id: 'b', top: 300 },
        { id: 'c', top: 900 },
      ],
      200
    ),
    'a'
  );
});

test('findActiveOutlineId counts a heading exactly on the threshold as crossed', () => {
  assert.equal(findActiveOutlineId([{ id: 'a', top: 96 }], 96), 'a');
});

test('findActiveOutlineId keeps the last heading at the end of the document', () => {
  assert.equal(
    findActiveOutlineId(
      [
        { id: 'a', top: -900 },
        { id: 'b', top: -100 },
      ],
      96
    ),
    'b'
  );
});

test('findActiveOutlineId returns null for an empty outline', () => {
  assert.equal(findActiveOutlineId([], 96), null);
});