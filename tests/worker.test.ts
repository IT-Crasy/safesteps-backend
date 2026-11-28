import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { createHandler, handle } from '../src/index.ts';
import { retrieve } from '../src/knowledge.ts';

const origin = 'http://localhost:5173';
const route = 'https://worker.example/api/coach';
const input = { moduleId: 'mfa', helpIntent: 'explain', readingLevel: 'beginner' };
const env = { ALLOWED_ORIGIN: origin, ENABLE_AI: 'false' };
const noNetwork: typeof fetch = () => { throw new Error('Unexpected network request'); };
function request(body: BodyInit = JSON.stringify(input), init: RequestInit = {}) {
  return new Request(route, { method: 'POST', headers: { origin, 'Content-Type': 'application/json; charset=utf-8' }, body, ...init });
}

test('Worker entry point: valid request returns private, offline guidance without draft citations', async () => {
  const res = await worker.fetch(request(), env);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type')!, /application\/json/);
  assert.equal(res.headers.get('access-control-allow-origin'), origin);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('vary'), 'Origin');
  const data = await res.json();
  assert.deepEqual(Object.keys(data).sort(), ['answer', 'keyLessons', 'mode', 'sourceIds']);
  assert.equal(data.mode, 'offline');
  assert.ok(data.answer.length > 0);
  const reviewed = retrieve({moduleId: 'mfa', helpIntent: 'explain', readingLevel: 'beginner'});
  assert.deepEqual(data.sourceIds, reviewed.slice(0, 1).map(a => a.id));
});

for (const [label, make, expected] of [
  ['wrong path', () => new Request('https://worker.example/', {headers:{origin}}), 404],
  ['wrong method', () => new Request(route, {headers:{origin}}), 405],
  ['missing origin', () => request('', {headers:{}}), 403],
  ['different origin', () => request('', {headers:{origin: `${origin}.example`}}), 403],
  ['non JSON type', () => request('{}', {headers:{origin, 'Content-Type':'text/plain'}}), 415],
  ['misleading content type', () => request('{}', {headers:{origin, 'Content-Type':'application/jsonp'}}), 415],
  ['malformed JSON', () => request('{'), 400],
  ['request array', () => request(JSON.stringify([input])), 400],
  ['extra field', () => request(JSON.stringify({...input, unused:'fictional'})), 400],
  ['unknown module', () => request(JSON.stringify({...input,moduleId:'other'})), 400],
  ['free text', () => request(JSON.stringify({...input,helpIntent:'an open question'})), 400],
  ['wrong level', () => request(JSON.stringify({...input,readingLevel:'advanced'})), 400],
  ['missing level', () => request('{"moduleId":"mfa","helpIntent":"explain"}'), 400],
  ['duplicate key', () => request('{"moduleId":"scams","moduleId":"mfa","helpIntent":"explain","readingLevel":"beginner"}'), 400],
  ['oversize bytes', () => request('é'.repeat(513)), 413],
  ['oversize declared length', () => request('{}', {headers:{origin,'Content-Type':'application/json','Content-Length':'1025'}}), 413],
  ['malformed UTF-8', () => request(new Uint8Array([0xff])), 400],
] as const) {
  test(label, async () => {
    const res = await handle(make(), env, noNetwork);
    assert.equal(res.status, expected);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    if (expected === 403) assert.equal(res.headers.get('access-control-allow-origin'), null);
    if (expected === 405) assert.match(res.headers.get('allow')!, /POST/);
    assert.deepEqual(Object.keys(await res.json()), ['error']);
  });
}

test('valid JSON exactly 1024 bytes is accepted', async () => {
  assert.equal((await handle(request(JSON.stringify(input).padEnd(1024)), env, noNetwork)).status, 200);
});
test('cumulative streamed bytes are capped before JSON parsing', async () => {
  const stream = new ReadableStream({ start(controller) {
    controller.enqueue(new Uint8Array(512)); controller.enqueue(new Uint8Array(513)); controller.close();
  } });
  assert.equal((await handle(request(stream, {duplex:'half'} as RequestInit), env, noNetwork)).status, 413);
});
test('OPTIONS allows the frontend JSON POST but not arbitrary origins, methods or headers', async () => {
  const preflight = (headers: Record<string,string>) => handle(new Request(route, { method:'OPTIONS', headers:{origin, ...headers} }), env, noNetwork);
  const ok = await preflight({'Access-Control-Request-Method':'POST', 'Access-Control-Request-Headers':'Content-Type'});
  assert.equal(ok.status, 204);
  assert.equal(await ok.text(), '');
  assert.match(ok.headers.get('access-control-allow-methods')!, /POST/);
  assert.match(ok.headers.get('access-control-allow-headers')!, /content-type/i);
  for (const headers of [{origin:'null'}, {'Access-Control-Request-Method':'PUT'}, {'Access-Control-Request-Headers':'Authorization'}] as Record<string,string>[]) {
    assert.equal((await preflight(headers)).status, 403);
  }
});
test('no approved knowledge: even with AI configured, make no outbound call', async () => {
  let attempts = 0;
  const res = await createHandler([])(request(), {...env, ENABLE_AI:'true', OPENAI_API_KEY:'test-only'}, async () => { attempts++; return new Response(); });
  assert.equal((await res.json()).mode, 'offline');
  assert.equal(attempts, 0);
});
