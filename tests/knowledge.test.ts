import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

import { intents, modules } from '../src/contracts.ts';
import { retrieve, offline, type Article } from '../src/knowledge.ts';

const root = new URL('../', import.meta.url);
const json = (name: string) => JSON.parse(readFileSync(new URL(name, root), 'utf8'));

test('the twelve reference candidates stay outside production with no claimed review', () => {
  const drafts = json('content/candidates.json');
  assert.equal(drafts.length, 12);
  assert.equal(new Set(drafts.map((a: { id: string }) => a.id)).size, 12);
  assert.ok(drafts.every((a: { status: string; reviewedAt: unknown }) => a.status === 'draft' && a.reviewedAt === null));
  assert.ok(json('src/articles.json').every((a: { status: string }) => a.status === 'reviewed'));
});

// Synthetic copy only: never import these records into src/ or the frontend.
function fixture(id: string, type: Article['type'], moduleId: typeof modules[number]): Article {
  return { id, type, title: `Test ${type}`, modules: [moduleId], tags: [moduleId],
    summary: `Test summary for ${id}.`, lesson: `Test hint for ${id}.`, consequences: [`Test consequence for ${id}.`],
    organisation: 'NCSC', url: 'https://www.ncsc.gov.uk/guidance/', status: 'reviewed', reviewedAt: '2020-01-01' };
}

for (const moduleId of modules) for (const helpIntent of intents) {
  test(`${moduleId}/${helpIntent}: reviewed retrieval and offline citation`, () => {
    const request = { moduleId, helpIntent, readingLevel: 'beginner' } as const;
    const guide = fixture('KB-002', 'guidance', moduleId);
    const incident = fixture('KB-001', 'incident', moduleId);
    const articles = [
      { ...guide, id: 'KB-000', status: 'draft' },
      fixture('KB-003', 'guidance', moduleId === 'mfa' ? 'register' : 'mfa'),
      fixture('KB-005', 'scenario', moduleId), guide, incident, fixture('KB-004', 'scenario', moduleId),
    ];
    const docs = retrieve(request, articles);
    const first = helpIntent === 'real_world_example' ? incident : guide;
    assert.equal(docs.length, 3);
    assert.equal(docs[0].id, first.id);
    assert.ok(docs.every(a => a.status === 'reviewed' && a.modules.includes(moduleId)));
    assert.deepEqual(retrieve(request, [...articles].reverse()), docs);
    const result = offline(request, docs);
    assert.equal(result.mode, 'offline');
    assert.deepEqual(result.sourceIds, [first.id]);
    assert.deepEqual(result.keyLessons, [first.lesson]);
    const evidence = helpIntent === 'why_important' ? first.consequences[0] : helpIntent === 'next_step' ? first.lesson : first.summary;
    assert.ok(result.answer.includes(evidence));
    if (helpIntent === 'real_world_example') assert.ok(result.answer.includes(first.consequences[0]));
  });
}

test('empty or draft-only library gives an honest, uncited response', () => {
  const request = { moduleId: 'recovery', helpIntent: 'real_world_example', readingLevel: 'beginner' } as const;
  const draft = { ...fixture('KB-001', 'incident', 'recovery'), status: 'draft' };
  assert.deepEqual(retrieve(request, [draft]), []);
  assert.deepEqual(retrieve(request), json('src/articles.json').length === 0 ? [] : retrieve(request, json('src/articles.json')));
  const result = offline(request, [draft]);
  assert.deepEqual(result.sourceIds, []);
  assert.deepEqual(result.keyLessons, []);
  assert.equal(result.mode, 'offline');
  assert.match(result.answer, /no reviewed/i);
});

test('a missing incident is not invented or replaced by a fictional incident', () => {
  const request = { moduleId: 'recovery', helpIntent: 'real_world_example', readingLevel: 'beginner' } as const;
  const guide = fixture('KB-001', 'guidance', 'recovery');
  assert.match(offline(request, [guide]).answer, /no reviewed incident/i);
  assert.match(offline(request, [{ ...guide, type: 'scenario' }]).answer, /fictional/i);
});

test('publication gate binds a human receipt to the approved record before exporting', t => {
  const dir = mkdtempSync(join(tmpdir(), 'safesteps-publication-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const sub of ['src', 'scripts', 'content', 'frontend']) mkdirSync(join(dir, sub));
  for (const name of ['scripts/shared.mjs', 'src/contracts.ts']) copyFileSync(new URL(name, root), join(dir, name));
  const write = (name: string, data: unknown) => writeFileSync(join(dir, name), JSON.stringify(data));
  const run = (...args: string[]) => spawnSync(process.execPath, ['scripts/shared.mjs', ...args], { cwd: dir, encoding: 'utf8' });
  const article = fixture('KB-001', 'guidance', 'mfa');
  const receipt = (a: Article) => ({ id: a.id, reviewedBy: 'Test reviewer', reviewedAt: a.reviewedAt,
    sha256: createHash('sha256').update(JSON.stringify(a)).digest('hex') });
  write('src/articles.json', [article]);
  write('content/approvals.json', []);
  assert.match(run().stderr, /approval/i);
  write('content/approvals.json', [receipt(article)]);
  const exported = run();
  assert.equal(exported.status, 0, exported.stderr);
  assert.equal(run('--check').status, 0);
  for (const name of ['articles.json', 'contracts.ts']) {
    assert.deepEqual(readFileSync(join(dir, 'src', name)), readFileSync(join(dir, 'shared', name)));
    copyFileSync(join(dir, 'src', name), join(dir, 'frontend', name));
  }
  assert.equal(run('--check', '--against', 'frontend').status, 0);
  writeFileSync(join(dir, 'frontend/contracts.ts'), '// stale');
  assert.notEqual(run('--check', '--against', 'frontend').status, 0);
  assert.equal(readFileSync(join(dir, 'frontend/contracts.ts'), 'utf8'), '// stale');
  write('shared/articles.json', []);
  assert.notEqual(run('--check').status, 0);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'shared/articles.json'), 'utf8')), []);
  write('src/articles.json', [{ ...article, summary: 'Changed claim.' }]);
  assert.notEqual(run().status, 0);
  for (const invalid of [
    { ...article, status: 'draft' }, { ...article, reviewedAt: '2025-02-31' },
    { ...article, reviewedAt: '9999-01-01' }, { ...article, url: 'https://www.ncsc.gov.uk.example.org/' },
    { ...article, url: 'http://www.ncsc.gov.uk/' }, { ...article, organisation: 'ICO' },
    { ...article, consequences: [] },
  ]) {
    write('src/articles.json', [invalid]);
    write('content/approvals.json', [receipt(invalid)]);
    assert.notEqual(run().status, 0, `invalid publication: ${JSON.stringify(invalid)}`);
  }
  write('src/articles.json', [article]);
  write('content/approvals.json', [{ ...receipt(article), reviewedBy: ' ' }]);
  assert.notEqual(run().status, 0);
  write('src/articles.json', [article, article]);
  write('content/approvals.json', [receipt(article)]);
  assert.notEqual(run().status, 0);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'shared/articles.json'), 'utf8')), []);
});
const expectedLead: Record<typeof modules[number], Record<typeof intents[number], string>> = {
  register: { explain: 'KB-010', why_important: 'KB-005', real_world_example: 'KB-010', next_step: 'KB-007' },
  password: { explain: 'KB-008', why_important: 'KB-005', real_world_example: 'KB-001', next_step: 'KB-010' },
  mfa: { explain: 'KB-009', why_important: 'KB-004', real_world_example: 'KB-001', next_step: 'KB-009' },
  recovery: { explain: 'KB-006', why_important: 'KB-006', real_world_example: 'KB-002', next_step: 'KB-006' },
  scams: { explain: 'KB-011', why_important: 'KB-012', real_world_example: 'KB-003', next_step: 'KB-007' },
};

test('approved library: each question cites the most specific article, and every article is reachable', () => {
  const library = json('src/articles.json') as Article[];
  const cited = new Set<string>();
  for (const moduleId of modules) for (const helpIntent of intents) {
    const request = { moduleId, helpIntent, readingLevel: 'beginner' } as const;
    const docs = retrieve(request, library);
    assert.equal(docs[0]?.id, expectedLead[moduleId][helpIntent], `${moduleId}/${helpIntent}`);
    assert.deepEqual(offline(request, docs).sourceIds, [docs[0].id], `${moduleId}/${helpIntent} offline`);
    cited.add(docs[0].id);
  }
  assert.deepEqual([...cited].sort(), library.map(a => a.id).sort(), 'an approved article is never shown to learners');
});
