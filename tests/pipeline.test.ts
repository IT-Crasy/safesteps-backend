import test from 'node:test';
import assert from 'node:assert/strict';
import { modules, intents, type CoachResponse } from '../src/contracts.ts';
import { createHandler, handle as publishedWorker, type Env } from '../src/index.ts';
import type { Article } from '../src/knowledge.ts';

const guide: Article = { id: 'KB-101', organisation: 'Test publisher', status: 'reviewed', reviewedAt: '2020-01-01', modules: ['mfa'], tags: ['mfa'], title: 'Practice sign-in', type: 'guidance', summary: 'Another check helps keep an account safe.', consequences: ['A password can be guessed.'], lesson: 'Keep practice codes private.', url: 'https://example.invalid/test' };
const handle = createHandler([guide]);
const origin = 'http://localhost:5173';
const req = (helpIntent = 'explain') => new Request('https://worker.example/api/coach', { method: 'POST', headers: {origin,'Content-Type':'application/json'}, body: JSON.stringify({moduleId:'mfa',helpIntent,readingLevel:'beginner'}) });
const pass = {limit: async () => ({success:true})};
const env: Env = { ALLOWED_ORIGIN:origin, ENABLE_AI:'true', OPENAI_API_KEY:'mock-only', GLOBAL_DAILY_LIMIT:'2', LIMIT:pass, BUDGET:pass, GLOBAL_QUOTA:{getByName: () => ({fetch:async () => new Response(null,{status:204})})} };
const grounded = {answer:guide.summary, keyLessons:[guide.lesson], sourceIds:[guide.id]};
const reply = (content: unknown) => Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(content)}}]});

test('guidance-only lesson generates a labeled practice example after quota checks', async () => {
  const answer = 'A learner adds another check to a practice account.';
  const calls: string[] = [];
  const local = (name: string) => ({ limit: async () => { calls.push(name); return { success: true }; } });
  const res = await handle(req('real_world_example'), {
    ...env, LIMIT: local('LIMIT'), BUDGET: local('BUDGET'),
    GLOBAL_QUOTA: { getByName: () => ({ fetch: async () => { calls.push('GLOBAL_QUOTA'); return new Response(null, { status: 204 }); } }) },
  }, async () => { calls.push('provider'); return reply({ answer, sourceId: guide.id, evidence: guide.summary }); });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ...grounded, mode: 'ai', answer: `Fictional practice: ${answer}` });
  assert.deepEqual(calls, ['LIMIT', 'BUDGET', 'GLOBAL_QUOTA', 'provider']);
});

for (const [name, override, transport, calls, mode] of [
  ['all gates open', {}, () => reply(grounded), 1, 'ai'],
  ['AI disabled', {ENABLE_AI:'false'}, () => reply(grounded), 0, 'offline'],
  ['missing key', {OPENAI_API_KEY:undefined}, () => reply(grounded), 0, 'offline'],
  ['global quota exhausted', {GLOBAL_QUOTA:{getByName: () => ({fetch:async () => new Response(null,{status:429})})}}, () => reply(grounded), 0, 'offline'],
  ['broken local binding', {LIMIT:{limit:async () => {throw Error('mock failure');}}}, () => reply(grounded), 0, 'offline'],
  ['invented citation', {}, () => reply({...grounded,sourceIds:['KB-999']}), 1, 'offline'],
  ['invented lesson', {}, () => reply({...grounded,keyLessons:['Unreviewed.']}), 1, 'offline'],
  ['provider redirect', {}, () => Response.redirect('https://example.invalid/redirect', 307), 1, 'offline'],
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

test('all five lessons accept grounded model replies to each of the four questions', async () => {
  const examples = {
    register: [
      'Registering creates a library membership linked to a practice email address.',
      'A familiar logo can appear on a form run by someone else.',
      'A reader signs up for a book club with their usual email address and chooses a password just for the club.',
      'Check the practice email field against the format shown in its hint.',
    ],
    password: [
      'A passphrase uses words to make a long password.',
      'Reusing a library password for email could put the inbox at risk too.',
      'Passwords stolen elsewhere were used to open 23andMe accounts that reused them.',
      'Look at the word list and choose a long combination just for the library account.',
    ],
    mfa: [
      'The code in the practice inbox adds a second check after the password.',
      'If someone steals the password, the extra check can still protect the inbox.',
      'Reused passwords let someone into 23andMe accounts. At the library a second check would require more than the password.',
      'Find the current sign-in code in the practice inbox.',
    ],
    recovery: [
      'Account recovery gives a member a way back into a library account after losing access.',
      'Someone receiving copies of your messages could also receive your password reset links.',
      'WannaCry disrupted NHS services in England. A service outage can prevent access even with the right password.',
      'Start from the library’s own website when looking for the recovery option.',
    ],
    scams: [
      'Phishing is a message that borrows a familiar identity to trick someone.',
      'A fake payment page could expose card details even if the parcel fee looks small.',
      'People reported calls from someone pretending to represent the UK’s National Cyber Security Centre.',
      'Consider where you could check the claim using contact details you already trust.',
    ],
  };
  for (const moduleId of modules) for (const [index, helpIntent] of intents.entries()) {
    const context = { moduleId, helpIntent, readingLevel: 'beginner' };
    const request = new Request('https://worker.example/api/coach', {
      method: 'POST', headers: { origin, 'Content-Type': 'application/json' }, body: JSON.stringify(context),
    });
    const answer = examples[moduleId][index];
    let source: string | undefined;
    const result = await publishedWorker(request, env, async (_, init) => {
      const prompt = JSON.parse(JSON.parse(String(init?.body)).messages[1].content);
      assert.equal(prompt.library.length, 1);
      const { id, evidence } = prompt.library[0];
      source = id;
      return reply({ answer, sourceId: id, evidence });
    });
    const payload = await result.json() as CoachResponse;
    assert.equal(payload.mode, 'ai', moduleId + '/' + helpIntent);
    assert.ok(payload.answer.endsWith(answer));
    assert.deepEqual(payload.sourceIds, [source]);
  }
});
