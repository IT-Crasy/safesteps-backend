import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { GlobalQuota } from '../src/quota';
import { admit, type AdmissionEnv } from '../src/admission';

function gates(trace: string[]): AdmissionEnv {
  const local = (name: string) => ({
    async limit({ key }: { key: string }) {
      trace.push(`${name}:${key}`);
      return { success: true };
    },
  });
  return {
    GLOBAL_DAILY_LIMIT: '2', LIMIT: local('LIMIT'), BUDGET: local('BUDGET'),
    GLOBAL_QUOTA: {
      getByName(name) {
        trace.push(`object:${name}`);
        return { async fetch(url, init) {
          trace.push(`${init.method} ${new URL(url).pathname}`);
          return new Response(null, { status: 204 });
        } };
      },
    },
  };
}

test('admission requires both anonymous local gates followed by a singleton reservation', async () => {
  const trace: string[] = [];
  assert.equal(await admit(gates(trace)), true);
  assert.deepEqual(trace, ['LIMIT:coach', 'BUDGET:coach', 'object:coach-global', 'POST /reserve']);
});

test('local AI mode skips the daily Durable Object cap but keeps both short-term gates', async () => {
  const trace: string[] = [];
  const env = gates(trace);
  delete env.GLOBAL_QUOTA;
  env.GLOBAL_DAILY_LIMIT = '0';
  env.LOCAL_UNLIMITED_AI = 'true';
  assert.equal(await admit(env), true);
  assert.deepEqual(trace, ['LIMIT:coach', 'BUDGET:coach']);
});

const invalidCaps = [undefined, '', '0', '-1', '3.5', 'Infinity', '1e3', ' 2', '9007199254740992'];

test('missing, disabled or invalid server caps short-circuit before any gate', async () => {
  for (const cap of invalidCaps) {
    const trace: string[] = [];
    assert.equal(await admit({ ...gates(trace), GLOBAL_DAILY_LIMIT: cap }), false);
    assert.deepEqual(trace, []);
  }
});

test('missing bindings, local denials and local errors never reach the global object', async () => {
  for (const key of ['LIMIT', 'BUDGET', 'GLOBAL_QUOTA'] as const) {
    const trace: string[] = [];
    const env = gates(trace);
    delete env[key];
    assert.equal(await admit(env), false);
    assert.deepEqual(trace, []);
  }
  for (const key of ['LIMIT', 'BUDGET'] as const) {
    for (const result of [{ success: false }, { success: 'true' }, null, new Error()]) {
      const trace: string[] = [];
      const env = gates(trace);
      env[key] = { async limit() {
        if (result instanceof Error) throw result;
        return result as { success: boolean }; // simulate malformed binding replies
      } };
      assert.equal(await admit(env), false);
      assert.deepEqual(trace, key === 'LIMIT' ? [] : ['LIMIT:coach']);
    }
  }
});

test('a missing acknowledgement, denial or global error fails closed', async () => {
  for (const status of [200, 404, 429, 503, undefined]) {
    const env = gates([]);
    env.GLOBAL_QUOTA = { getByName: () => ({ async fetch() {
      if (status === undefined) throw new Error('unavailable');
      return new Response(null, { status });
    } }) };
    assert.equal(await admit(env), false);
  }
});

for (const stalled of ['LIMIT', 'BUDGET', 'GLOBAL_QUOTA'] as const) {
  test(`one 700ms admission deadline covers a stalled ${stalled}; late success cannot advance`, async t => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const trace: string[] = [];
    const env = gates(trace);
    let signalStarted!: () => void, release!: () => void;
    const started = new Promise<void>(r => { signalStarted = r; });
    const blocked = new Promise<void>(r => { release = r; });
    const stall = async () => { trace.push(stalled); signalStarted(); await blocked; };
    if (stalled !== 'LIMIT') env.LIMIT = { async limit() {
      t.mock.timers.tick(500); // Earlier gates share the same deadline.
      return { success: true };
    } };
    if (stalled === 'GLOBAL_QUOTA') env.GLOBAL_QUOTA = { getByName: () => ({ async fetch() {
      await stall(); return new Response(null, { status: 204 });
    } }) };
    else env[stalled] = { async limit() { await stall(); return { success: true }; } };

    let admitted: boolean | undefined;
    const pending = admit(env).then(result => { admitted = result; });
    await started;
    const beforeTimeout = [...trace];
    const flush = () => new Promise<void>(resolve => setImmediate(resolve));
    t.mock.timers.tick(stalled === 'LIMIT' ? 699 : 199);
    await flush();
    assert.equal(admitted, undefined);
    t.mock.timers.tick(1);
    await flush();
    assert.equal(admitted, false);
    release();
    await pending;
    await flush();
    assert.deepEqual(trace, beforeTimeout);
  });
}

// Use the same SQLite statements as the DO, without a cloud account or network.
function sqliteState(db: DatabaseSync) {
  return { storage: { sql: { exec(sql: string, ...args: number[]) {
    const rows = db.prepare(sql).all(...args);
    return { toArray: () => rows };
  } } } };
}
const reserve = () => new Request('https://quota.internal/reserve', { method: 'POST' });

test('multiple locations contend for one persistent UTC-day cap', async (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const state = sqliteState(db);
  const server = { GLOBAL_DAILY_LIMIT: '2' };
  const dayEnd = Date.parse('2026-04-15T23:59:59.999Z');
  const clock = t.mock.method(Date, 'now', () => dayEnd);
  let object = new GlobalQuota(state, server);
  const namespace = { getByName: () => ({ fetch: (url: string, init: { method: string }) =>
    object.fetch(new Request(url, init)) }) };
  const burst = () => Promise.all(Array.from({ length: 16 }, () =>
    admit({ ...gates([]), GLOBAL_QUOTA: namespace })));
  assert.equal((await burst()).filter(Boolean).length, 2);
  object = new GlobalQuota(state, server); // same persistent storage after restart
  assert.equal((await object.fetch(reserve())).status, 429);
  clock.mock.mockImplementation(() => dayEnd + 1);
  assert.equal((await burst()).filter(Boolean).length, 2);
  clock.mock.mockImplementation(() => dayEnd);
  assert.equal((await object.fetch(reserve())).status, 429);
});

test('the object enforces its own cap, not the caller’s cap or request data', async (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const state = sqliteState(db);
  for (const cap of invalidCaps) {
    const quota = new GlobalQuota(state, { GLOBAL_DAILY_LIMIT: cap });
    assert.equal((await quota.fetch(reserve())).status, 503);
  }
  let quota = new GlobalQuota(state, { GLOBAL_DAILY_LIMIT: '3' });
  assert.equal((await quota.fetch(new Request('https://quota.internal/reserve'))).status, 405);
  assert.equal((await quota.fetch(new Request('https://quota.internal/other'))).status, 404);
  assert.equal((await quota.fetch(reserve())).status, 204);
  quota = new GlobalQuota(state, { GLOBAL_DAILY_LIMIT: '1' });
  const altered = new Request('https://quota.internal/reserve?day=tomorrow', {
    method: 'POST', body: JSON.stringify({ cap: 100 }),
  });
  assert.equal((await quota.fetch(altered)).status, 429);
});

test('storage failure cannot authorize an attempt', async () => {
  const db = new DatabaseSync(':memory:');
  const object = new GlobalQuota(sqliteState(db), { GLOBAL_DAILY_LIMIT: '2' });
  db.close();
  const env = gates([]);
  env.GLOBAL_QUOTA = { getByName: () => ({ fetch: () => object.fetch(reserve()) }) };
  assert.equal(await admit(env), false);
});
