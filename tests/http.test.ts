import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { handle } from '../src/index.ts';
import { acceptsOrigin, baseHeaders } from '../src/http.ts';

const origin = 'https://practice.example';
const env = { ALLOWED_ORIGIN: origin, ENABLE_AI: 'false' };
const noNetwork: typeof fetch = () => { throw new Error('Unexpected network request'); };
const health = (init: RequestInit = {}) =>
  handle(new Request('https://worker.example/api/health', init), env, noNetwork);

test('origin admission is a whole-string match, never a prefix or suffix', () => {
  assert.equal(acceptsOrigin(origin, origin), true);
  for (const candidate of [
    null, '', 'null', `${origin}.attacker.test`, `https://attacker.test?${origin}`,
    `${origin}/`, `${origin}:443`, ` ${origin}`, origin.toUpperCase(),
    'https://practice.example.attacker.test', 'ftp://practice.example',
  ]) {
    assert.equal(acceptsOrigin(candidate, origin), false, `must reject ${JSON.stringify(candidate)}`);
  }
  assert.equal(acceptsOrigin(origin, undefined), false, 'unconfigured origin allows nothing');
});

test('standing headers never leak an allow-origin for a rejected origin', () => {
  const rejected = baseHeaders('https://attacker.test', false);
  assert.equal(rejected.get('access-control-allow-origin'), null);
  assert.equal(rejected.get('cache-control'), 'no-store');
  assert.equal(rejected.get('vary'), 'Origin');
  assert.equal(rejected.get('x-content-type-options'), 'nosniff');
  assert.equal(baseHeaders(origin, true).get('access-control-allow-origin'), origin);
});

test('health answers a monitor with no Origin header and reveals nothing else', async () => {
  const response = await health();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok' });
  assert.equal(response.headers.get('cache-control'), 'no-store');
  // No Origin was sent, so no CORS grant may be returned.
  assert.equal(response.headers.get('access-control-allow-origin'), null);
});

test('health is read-only and takes no parameters', async () => {
  assert.equal((await health({ method: 'HEAD' })).status, 200);
  const posted = await health({ method: 'POST' });
  assert.equal(posted.status, 405);
  assert.match(posted.headers.get('allow')!, /GET/);
  assert.deepEqual(Object.keys(await posted.json()), ['error']);
  const queried = await handle(
    new Request('https://worker.example/api/health?verbose=1'), env, noNetwork);
  assert.equal(queried.status, 404);
});

test('health does not widen the coach route or the 404 default', async () => {
  for (const path of ['/', '/api', '/api/health/', '/api/healthz', '/health']) {
    const response = await handle(new Request(`https://worker.example${path}`, { headers: { origin } }), env, noNetwork);
    assert.equal(response.status, 404, path);
  }
  // The entry point still refuses an unknown origin on the coach route.
  const refused = await worker.fetch(
    new Request('https://worker.example/api/coach', {
      method: 'POST', headers: { origin: 'https://attacker.test', 'Content-Type': 'application/json' },
      body: '{}',
    }), env);
  assert.equal(refused.status, 403);
});
