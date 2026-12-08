import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildStudyHref,
  normalizeStudyMode,
  parseStudyMode,
  supportsStudyMode,
} from '../src/lib/kb/study-mode';
import { basePalace } from './helpers/palace-fixtures';
import type { Palace } from '../src/lib/kb/types';

const PLAIN_DOC = { mermaidBlocks: [], oralSegments: [], palaceBlocks: [] };
const RICH_DOC = {
  mermaidBlocks: [
    {
      id: 'mermaid-1',
      heading: '架构',
      code: 'graph TD; A-->B;',
      parentH2AnchorId: '架构',
      localIndex: 0,
      fingerprint: '0a1b2c3d',
      weakSpotKey: 'mermaid:架构:0',
    },
  ],
  oralSegments: [
    {
      id: 'oral-1',
      cueLabel: '开场定位',
      rawMarkdown: '> 我们做了一个方案。',
      plainText: '我们做了一个方案。',
      anchors: [],
      clozeTokens: [],
    },
  ],
  palaceBlocks: [
    {
      id: 'palace-1',
      index: 0,
      language: 'palace' as const,
      raw: '{}',
      palace: null,
      errors: ['占位的非法块'],
    },
  ],
};

const PALACE_DOC = {
  ...PLAIN_DOC,
  palaceBlocks: [
    {
      id: 'palace-1',
      index: 0,
      language: 'palace' as const,
      raw: '{}',
      palace: basePalace('stack') as unknown as Palace,
      errors: [],
    },
  ],
};

test('parseStudyMode accepts every mode and falls back to read', () => {
  assert.equal(parseStudyMode('read'), 'read');
  assert.equal(parseStudyMode('outline'), 'outline');
  assert.equal(parseStudyMode('mermaid'), 'mermaid');
  assert.equal(parseStudyMode('oral'), 'oral');
  assert.equal(parseStudyMode('palace'), 'palace');
  assert.equal(parseStudyMode(null), 'read');
  assert.equal(parseStudyMode(''), 'read');
  assert.equal(parseStudyMode('bogus'), 'read');
});

test('supportsStudyMode keeps read/outline always available and gates content modes', () => {
  assert.equal(supportsStudyMode(PLAIN_DOC, 'read'), true);
  assert.equal(supportsStudyMode(PLAIN_DOC, 'outline'), true);
  assert.equal(supportsStudyMode(PLAIN_DOC, 'mermaid'), false);
  assert.equal(supportsStudyMode(PLAIN_DOC, 'oral'), false);

  assert.equal(supportsStudyMode(RICH_DOC, 'mermaid'), true);
  assert.equal(supportsStudyMode(RICH_DOC, 'oral'), true);
  assert.equal(supportsStudyMode(PLAIN_DOC, 'palace'), false);
  assert.equal(supportsStudyMode(RICH_DOC, 'palace'), false);
  assert.equal(supportsStudyMode(PALACE_DOC, 'palace'), true);
});

test('normalizeStudyMode falls back to read only when content is missing', () => {
  assert.equal(normalizeStudyMode(PLAIN_DOC, 'mermaid'), 'read');
  assert.equal(normalizeStudyMode(PLAIN_DOC, 'oral'), 'read');
  assert.equal(normalizeStudyMode(PLAIN_DOC, 'outline'), 'outline');
  assert.equal(normalizeStudyMode(PLAIN_DOC, 'read'), 'read');
  assert.equal(normalizeStudyMode(RICH_DOC, 'mermaid'), 'mermaid');
  assert.equal(normalizeStudyMode(RICH_DOC, 'oral'), 'oral');
  assert.equal(normalizeStudyMode(RICH_DOC, 'palace'), 'read');
  assert.equal(normalizeStudyMode(PALACE_DOC, 'palace'), 'palace');
});

test('normalizeStudyMode is idempotent, so the sync effect cannot loop', () => {
  for (const doc of [PLAIN_DOC, RICH_DOC, PALACE_DOC]) {
    for (const mode of ['read', 'outline', 'mermaid', 'oral', 'palace'] as const) {
      const once = normalizeStudyMode(doc, mode);
      assert.equal(normalizeStudyMode(doc, once), once);
    }
  }
});

test('buildStudyHref keeps read clean and carries the mode otherwise', () => {
  assert.equal(
    buildStudyHref('wiki/demo/01-first', 'read'),
    '/doc/wiki/demo/01-first'
  );
  assert.equal(
    buildStudyHref('wiki/demo/01-first', 'outline'),
    '/doc/wiki/demo/01-first?mode=outline'
  );
  assert.equal(
    buildStudyHref('wiki/demo/01-first', 'mermaid'),
    '/doc/wiki/demo/01-first?mode=mermaid'
  );
  assert.equal(
    buildStudyHref('wiki/demo/01 first', 'oral'),
    '/doc/wiki/demo/01%20first?mode=oral'
  );
});
