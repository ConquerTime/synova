import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildExploreHref,
  parseExploreDocId,
  parseExploreView,
} from '../src/lib/kb/explore-url';

test('parseExploreView falls back to tree for missing or invalid values', () => {
  assert.equal(parseExploreView(null), 'tree');
  assert.equal(parseExploreView(''), 'tree');
  assert.equal(parseExploreView('bogus'), 'tree');
  assert.equal(parseExploreView('galaxy'), 'galaxy');
  assert.equal(parseExploreView('graph'), 'graph');
  assert.equal(parseExploreView('matrix'), 'matrix');
  assert.equal(parseExploreView('tree'), 'tree');
});

test('parseExploreDocId trims and strips a trailing .md extension', () => {
  assert.equal(parseExploreDocId(null), null);
  assert.equal(parseExploreDocId('   '), null);
  assert.equal(parseExploreDocId('wiki/demo/01.md'), 'wiki/demo/01');
  assert.equal(parseExploreDocId(' wiki/demo/01 '), 'wiki/demo/01');
  assert.equal(parseExploreDocId('self/projects/orion'), 'self/projects/orion');
});

test('buildExploreHref sets the current document while preserving other params', () => {
  const current = new URLSearchParams({ view: 'tree', layer: 'wiki,self', focus: 'a/b' });
  const href = buildExploreHref(current, {
    view: 'tree',
    docId: 'wiki/demo/01-first',
    focusId: null,
  });
  const params = new URL(href, 'http://local').searchParams;

  assert.equal(params.get('view'), 'tree');
  assert.equal(params.get('doc'), 'wiki/demo/01-first');
  assert.equal(params.get('layer'), 'wiki,self');
  assert.equal(params.get('focus'), null);
});

test('buildExploreHref clears the document and keeps the rest untouched', () => {
  const current = new URLSearchParams({ view: 'tree', doc: 'a/b', layer: 'wiki' });
  const href = buildExploreHref(current, { docId: null });
  const params = new URL(href, 'http://local').searchParams;

  assert.equal(params.get('doc'), null);
  assert.equal(params.get('view'), 'tree');
  assert.equal(params.get('layer'), 'wiki');
  assert.equal(href.startsWith('/explore?'), true);
});

test('buildExploreHref returns a bare path when no params remain', () => {
  const current = new URLSearchParams({ doc: 'a/b' });
  assert.equal(buildExploreHref(current, { docId: null }), '/explore');
});
