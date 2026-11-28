import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler, type Env } from '../src/index.ts';
import type { Article } from '../src/knowledge.ts';

const guide: Article = { id: 'KB-101', organisation: 'Test publisher', status: 'reviewed', reviewedAt: '2020-01-01', modules: ['mfa'], tags: ['mfa'], title: 'Practice sign-in', type: 'guidance', summary: 'Another check helps keep an account safe.', consequences: ['A password can be guessed.'], lesson: 'Keep practice codes private.', url: 'https://example.invalid/test' };
const handle = createHandler([guide]);
const origin = 'http://localhost:5173';
const req = (helpIntent = 'explain') => new Request('https://worker.example/api/coach', { method: 'POST', headers: {origin,'Content-Type':'application/json'}, body: JSON.stringify({moduleId:'mfa',helpIntent,readingLevel:'beginner'}) });
const pass = {limit: async () => ({success:true})};
const env: Env = { ALLOWED_ORIGIN:origin, ENABLE_AI:'true', OPENAI_API_KEY:'mock-only', GLOBAL_DAILY_LIMIT:'2', LIMIT:pass, BUDGET:pass, GLOBAL_QUOTA:{getByName: () => ({fetch:async () => new Response(null,{status:204})})} };
const grounded = {answer:guide.summary, keyLessons:[guide.lesson], sourceIds:[guide.id]};
const reply = (content: unknown) => Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(content)}}]});

test('guidance-only real-world example stays offline without reserving quota', async () => {
  const calls: string[] = [];
  const local = (name: string) => ({ limit: async () => { calls.push(name); return { success: true }; } });
  const res = await handle(req('real_world_example'), {
    ...env, LIMIT: local('LIMIT'), BUDGET: local('BUDGET'),
    GLOBAL_QUOTA: { getByName: () => ({ fetch: async () => { calls.push('GLOBAL_QUOTA'); return new Response(null, { status: 204 }); } }) },
  }, async () => { calls.push('provider'); return reply(grounded); });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ...grounded, mode: 'offline', answer: `No reviewed incident is available for this lesson. ${guide.summary}` });
  assert.deepEqual(calls, []);
});

for (const [name, override, transport, calls, mode] of [
  ['all gates open', {}, () => reply(grounded), 1, 'ai'],
  ['AI disabled', {ENABLE_AI:'false'}, () => reply(grounded), 0, 'offline'],
  ['missing key', {OPENAI_API_KEY:undefined}, () => reply(grounded), 0, 'offline'],
  ['global quota exhausted', {GLOBAL_QUOTA:{getByName: () => ({fetch:async () => new Response(null,{status:429})})}}, () => reply(grounded), 0, 'offline'],
  ['broken local binding', {LIMIT:{limit:async () => {throw Error('mock failure');}}}, () => reply(grounded), 0, 'offline'],
  ['invented citation', {}, () => reply({...grounded,sourceIds:['KB-999']}), 1, 'offline'],
  ['invented lesson', {}, () => reply({...grounded,keyLessons:['Unreviewed.']}), 1, 'offline'],
  ['provider outage', {}, () => new Response(null,{status:503}), 1, 'offline'],
] as const) {
  test(`coach pipeline: ${name}`, async () => {
    let attempted = 0;
    const res = await handle(req(), {...env,...override}, async () => { attempted++; return transport(); });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), {mode,...grounded});
    assert.equal(attempted,calls);
  });
}
