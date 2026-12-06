import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  getInterviewProfile,
  parseInterviewProfile,
} from '../src/lib/interview/profile';
import { parseProjectsDirectory } from '../src/lib/interview/parsers/projects-parser';
import { parseKnowledgeCorpus } from '../src/lib/interview/parsers/knowledge-parser';
import { findProvenanceMatches } from '../src/lib/interview/provenance-highlighter';
import {
  createInterviewFixture,
  createInterviewFixtureProfile,
} from './helpers/interview-fixture';

test('parseInterviewProfile accepts a valid profile and ignores unknown fields', () => {
  const profile = parseInterviewProfile({
    ...createInterviewFixtureProfile(),
    unknown: 'ignored',
  });
  assert.equal(profile.projects.length, 3);
  assert.equal(profile.provenance.length, 7);
  assert.equal(profile.projects[0].slug, 'orion');
  assert.equal(profile.projects[0].mainFile, 'self/projects/orion-project-walkthrough.md');
});

test('parseInterviewProfile drops malformed projects and provenance entries', () => {
  const profile = parseInterviewProfile({
    projects: [
      { slug: '', title: 'bad' },
      {
        slug: 'ok',
        title: 'OK',
        strategy: 'standard',
        mainFile: 'self/projects/ok.md',
      },
    ],
    provenance: [
      { id: 'bad', pattern: 'x', rule: 'x' },
      { id: 'good', projectSlug: 'ok', pattern: '1 条', tier: 'A', rule: 'r' },
    ],
  });
  assert.equal(profile.projects.length, 1);
  assert.equal(profile.projects[0].slug, 'ok');
  assert.equal(profile.provenance.length, 1);
  assert.equal(profile.provenance[0].id, 'good');
});

test('getInterviewProfile returns empty profile for missing or malformed JSON', () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-profile-test-'));
  try {
    assert.deepEqual(getInterviewProfile(tmpKb).projects, []);

    fs.mkdirSync(path.join(tmpKb, 'self', 'projects'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpKb, 'self', 'projects', '_interview-profile.json'),
      '{bad json',
      'utf8'
    );
    assert.deepEqual(getInterviewProfile(tmpKb).projects, []);
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});

test('getInterviewProfile loads a valid profile from the KB', () => {
  const tmpKb = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-profile-valid-'));
  try {
    fs.mkdirSync(path.join(tmpKb, 'self', 'projects'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpKb, 'self', 'projects', '_interview-profile.json'),
      JSON.stringify(createInterviewFixtureProfile()),
      'utf8'
    );
    const profile = getInterviewProfile(tmpKb);
    assert.equal(profile.projects.length, 3);
    assert.equal(profile.provenance.length, 7);
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});

test('empty profile yields no overviews, scripts, or project cards', () => {
  const tmpKb = createInterviewFixture();
  try {
    const result = parseProjectsDirectory(tmpKb, {
      version: 1,
      projects: [],
      provenance: [],
      standaloneScripts: [],
    });
    assert.deepEqual(result.projectOverviews, []);
    assert.deepEqual(result.scripts, []);
    assert.deepEqual(result.cards, []);
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});

test('question bank project prefixes come from the profile', () => {
  const tmpKb = createInterviewFixture();
  try {
    const profile = createInterviewFixtureProfile();
    const result = parseKnowledgeCorpus(tmpKb, profile);
    const question = result.cards.find((card) => card.id === 'QB:Q-EX1');
    assert.ok(question);
    assert.equal(question.projectSlug, 'nova');
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});

test('provenance matching uses the profile catalog', () => {
  const profile = createInterviewFixtureProfile();
  const matches = findProvenanceMatches(
    '查询响应百毫秒级，覆盖 36 种语句形态。',
    'atlas',
    profile.provenance
  );
  assert.ok(matches.some((match) => match.entry.tier === 'A'));
  assert.deepEqual(
    findProvenanceMatches('查询响应百毫秒级', 'atlas', []),
    []
  );
});

test('project without strategy defaults to standard instead of being dropped', () => {
  const profile = parseInterviewProfile({
    projects: [
      { slug: 'demo', title: 'Demo', mainFile: 'self/projects/demo.md' },
    ],
  });
  assert.equal(profile.projects.length, 1);
  assert.equal(profile.projects[0].strategy, 'standard');

  const invalid = parseInterviewProfile({
    projects: [
      {
        slug: 'odd',
        title: 'Odd',
        mainFile: 'self/projects/odd.md',
        strategy: 'weird',
      },
    ],
  });
  assert.equal(invalid.projects.length, 1);
  assert.equal(invalid.projects[0].strategy, 'standard');
});

test('knowledge config is parsed and exposed to the parsers', () => {
  const profile = parseInterviewProfile({
    ...createInterviewFixtureProfile(),
    knowledge: {
      defaultInterviewFile: 'sources/interviews-ext/default.md',
      excludeFiles: ['skip.md'],
      companyTags: ['示例公司 A'],
      helloAgentsMockFile: 'sources/courses-books/mock.md',
    },
  });
  assert.equal(profile.knowledge?.defaultInterviewFile, 'sources/interviews-ext/default.md');
  assert.deepEqual(profile.knowledge?.excludeFiles, ['skip.md']);
  assert.deepEqual(profile.knowledge?.companyTags, ['示例公司 A']);
});

test('missing overviewFile produces no project overview and no empty 60s script', () => {
  const tmpKb = createInterviewFixture();
  try {
    const profile = createInterviewFixtureProfile();
    profile.projects[0].overviewFile = 'self/projects/missing-overview.md';
    const result = parseProjectsDirectory(tmpKb, profile);
    assert.equal(
      result.projectOverviews.some((overview) => overview.slug === 'orion'),
      false
    );
    assert.equal(result.scripts.some((script) => script.id === 'orion-60s'), false);
    assert.ok(result.scripts.some((script) => script.id === 'orion-2min'));
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});

test('empty profile scans interview files generically and skips Hello-Agents', () => {
  const tmpKb = createInterviewFixture();
  try {
    const result = parseKnowledgeCorpus(tmpKb, {
      version: 1,
      projects: [],
      provenance: [],
    });
    const mianjing = result.cards.filter((card) => card.category === 'interview');
    assert.equal(mianjing.length, 2);
    assert.equal(
      result.cards.some((card) => card.category === 'hello-agents'),
      false
    );
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});

test('profile paths cannot escape the KB root', () => {
  const tmpKb = createInterviewFixture();
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-profile-outside-'));
  try {
    fs.writeFileSync(path.join(outside, 'secret.md'), '# Secret\n\noutside body', 'utf8');
    const profile = createInterviewFixtureProfile();
    profile.projects[0].mainFile = `../${path.basename(outside)}/secret.md`;
    profile.projects[0].deepDives![0].file = path.join(outside, 'secret.md');

    const result = parseProjectsDirectory(tmpKb, profile);
    assert.equal(
      result.cards.some((card) => card.answerMarkdown.includes('outside body')),
      false
    );
    assert.equal(
      result.scripts.some((script) => script.sourceFile.includes('secret.md')),
      false
    );
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('invalid profile regex is ignored without breaking corpus rebuild', () => {
  const tmpKb = createInterviewFixture();
  try {
    const profile = createInterviewFixtureProfile();
    profile.projects[0].deepDives![0].qaPattern = '(';
    const result = parseProjectsDirectory(tmpKb, profile);
    assert.ok(result.projectOverviews.length > 0);
  } finally {
    fs.rmSync(tmpKb, { recursive: true, force: true });
  }
});

test('profile card id migrations are parsed', () => {
  const profile = parseInterviewProfile({
    ...createInterviewFixtureProfile(),
    knowledge: {
      cardIdMigrations: [{ pattern: '^OLD:(\\d+)$', replacement: 'new:$1' }],
    },
  });
  assert.deepEqual(profile.knowledge?.cardIdMigrations, [
    { pattern: '^OLD:(\\d+)$', replacement: 'new:$1' },
  ]);
});
