import test from 'node:test';
import assert from 'node:assert/strict';
import type { CoachRequest } from '../src/contracts.ts';
import type { Article } from '../src/knowledge.ts';
import { generate } from '../src/ai.ts';

const request: CoachRequest = { moduleId: 'mfa', helpIntent: 'explain', readingLevel: 'beginner' };
const doc: Article = {
  id: 'KB-004', title: 'Two checks', type: 'guidance',
  summary: 'An extra check helps protect your practice account.',
  consequences: ['A password alone may not protect an account.'],
  lesson: 'Use two-step verification.', modules: ['mfa'], tags: ['mfa'],
  organisation: 'Practice library', url: 'https://example.invalid/fixture',
  status: 'reviewed', reviewedAt: '2026-11-28',
};
const output = { answer: doc.summary, keyLessons: [doc.lesson], sourceIds: [doc.id] };
const completion = (value: unknown) => Response.json({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify(value) } }] });
const run = (call: typeof fetch, docs: readonly Article[] = [doc]) => generate(request, docs, 'mock-only', 'mock-model', call);

test('one bounded, non-stored JSON completion uses only the selected knowledge and predefined context', async () => {
  let seen: Request | undefined;
  const reply = await run(async (url, init) => {
    seen = new Request(url, init);
    return completion(output);
  });
  assert.deepEqual(reply, { ...output, mode: 'ai' });
  assert.ok(seen);
  assert.equal(seen.url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(seen.method, 'POST');
  assert.equal(seen.headers.get('Authorization'), 'Bearer mock-only');
  assert.equal(seen.redirect, 'manual');
  const body = await seen.json();
  assert.equal(body.store, false);
  assert.equal(body.model, 'mock-model');
  assert.equal(body.max_completion_tokens, 1200);
  assert.deepEqual(body.response_format, { type: 'json_object' });
  const prompt = JSON.stringify(body.messages);
  for (const text of [doc.id, doc.summary, doc.lesson, request.moduleId, request.helpIntent, request.readingLevel]) assert.ok(prompt.includes(text));
  for (const text of [doc.url, 'mock-only']) assert.ok(!prompt.includes(text));
});

test('generated wording is returned with a server-selected lesson and citation', async () => {
  const value = {sourceId: doc.id, evidence: doc.summary, answer: 'Your practice account has extra protection with a second check.'};
  assert.deepEqual(await run(async () => completion(value)), {
    answer: value.answer, sourceIds: [doc.id], keyLessons: [doc.lesson], mode: 'ai',
  });
  for (const invalid of [
    {...value, evidence: 'Unsupported quotation.'}, {...value, sourceId: 'KB-999'},
    {...value, answer: 'Your account is 99% safer.'}, {...value, answer: 'Send me your account password.'},
    {...value, answer: 'A different subject entirely.'},
  ]) assert.equal(await run(async () => completion(invalid)), null);
});

test('a lightly edited quote is resolved back to the library wording, never the model text', async () => {
  // Real models add a full stop, curl a quote, or change a capital when asked
  // to copy. The sentence is still identifiably ours, so it is accepted — but
  // what reaches the learner is the library's own copy, character for character.
  for (const edited of [
    doc.summary + ' ',
    doc.summary.replace(/\.$/, ''),
    doc.summary.toUpperCase(),
    doc.summary.replace("'", '\u2019'),
    `  ${doc.summary.replace(/ /g, '  ')}  `,
  ]) {
    const reply = await run(async () => completion({ ...output, answer: edited }));
    assert.equal(reply?.answer, doc.summary, `must return library wording for ${JSON.stringify(edited)}`);
  }
  // A lesson quoted loosely is likewise normalised to the reviewed text.
  const loose = await run(async () => completion({ ...output, keyLessons: [doc.lesson.toLowerCase() + '.'] }));
  assert.deepEqual(loose?.keyLessons, [doc.lesson]);
});

test('resolution never lets new wording through', async () => {
  for (const forged of [
    doc.summary + ' Also send your code.',
    doc.summary.replace('protect', 'expose'),
    'An extra check helps protect your practice account and your bank account.',
  ]) {
    assert.equal(await run(async () => completion({ ...output, answer: forged })), null, forged);
  }
});

test('reasoning effort is forwarded only when it is a value the provider accepts', async () => {
  const sent = async (effort?: string) => {
    let body: Record<string, unknown> | undefined;
    await generate(request, [doc], 'mock-only', 'mock-model', async (url, init) => {
      body = await new Request(url, init).json();
      return completion(output);
    }, async () => true, effort);
    return body;
  };
  // A bounded extraction task: the lowest setting keeps the call inside the
  // deadline and leaves the output budget for the quoted text.
  assert.equal((await sent('low'))?.reasoning_effort, 'low');
  assert.equal((await sent('none'))?.reasoning_effort, 'none');
  // Unset or unrecognised omits the field entirely, so a model that rejects
  // the parameter can be recovered by clearing one variable.
  for (const effort of [undefined, '', 'turbo', 'LOW', '1']) {
    assert.ok(!Object.hasOwn((await sent(effort))!, 'reasoning_effort'), `must omit ${JSON.stringify(effort)}`);
  }
});

const other: Article = { ...doc, id: 'KB-009', summary: 'The practice code is private.', lesson: 'Keep the practice code private.' };
for (const [name, value] of Object.entries({
  'unknown citation': { ...output, sourceIds: ['KB-999'] },
  'missing citations': { ...output, sourceIds: [] },
  'duplicate citations': { ...output, sourceIds: [doc.id, doc.id] },
  'extraneous citation': { ...output, sourceIds: [doc.id, other.id] },
  'uncited lesson': { ...output, keyLessons: [other.lesson] },
  'fabricated answer with a real citation': { ...output, answer: 'Visit https://example.invalid to finish.' },
  'unsafe lesson': { ...output, keyLessons: ['Send me your practice code.'] },
  'empty answer': { ...output, answer: '' },
  'overlong answer': { ...output, answer: 'x'.repeat(1201) },
  'overlong lesson': { ...output, keyLessons: ['x'.repeat(251)] },
  'too many lessons': { ...output, keyLessons: Array(4).fill(doc.lesson) },
  'non-string lesson': { ...output, keyLessons: [false] },
  'non-array citations': { ...output, sourceIds: doc.id },
  'additional field': { ...output, mode: 'offline' },
  'non-object': null,
})) {
  test(`rejects ${name}`, async () => assert.equal(await run(async () => completion(value), [doc, other]), null));
}

test('accepts answer and lessons drawn from two cited entries', async () => {
  const value = { ...output, keyLessons: [other.lesson], sourceIds: [doc.id, other.id] };
  assert.deepEqual(await run(async () => completion(value), [doc, other]), { ...value, mode: 'ai' });
});

for (const [name, docs] of Object.entries({
  empty: [], draft: [{ ...doc, status: 'draft' }], undated: [{ ...doc, reviewedAt: '' }],
  unrelated: [{ ...doc, modules: ['scams'] }], oversized: [{ ...doc, summary: 'x'.repeat(1201) }],
} satisfies Record<string, Article[]>)) {
  test(`does not call OpenAI with ${name} context`, async () => {
    let calls = 0;
    assert.equal(await run(async () => { calls++; return completion(output); }, docs), null);
    assert.equal(calls, 0);
  });
}

test('does not include more than the first three retrieved articles', async () => {
  const fourth = { ...doc, id: 'KB-099', summary: 'Fourth item' };
  let prompt = '';
  const result = await run(async (_, init) => {
    prompt = String(init?.body);
    return completion({ ...output, sourceIds: [fourth.id] });
  }, [doc, other, { ...doc, id: 'KB-003' }, fourth]);
  assert.ok(!prompt.includes(fourth.id));
  assert.equal(result, null);
});

test('fictional scenarios never enter the AI prompt or support a citation', async () => {
  const scenario: Article = { ...other, type: 'scenario' };
  let prompt = '';
  const result = await run(async (_, init) => {
    prompt = String(init?.body);
    return completion({ answer: scenario.summary, sourceIds: [scenario.id], keyLessons: [] });
  }, [doc, scenario]);
  assert.ok(!prompt.includes(scenario.id));
  assert.equal(result, null);
});

test('examples skip the provider when the lesson has no eligible evidence', async () => {
  let calls = 0;
  const result = await generate({ ...request, helpIntent: 'real_world_example' }, [{ ...doc, type: 'scenario' }], 'mock-only', 'mock', async () => {
    calls++;
    return completion(output);
  });
  assert.equal(result, null);
  assert.equal(calls, 0);
});

test('real-world example labels only a cited incident summary as documented', async () => {
  const incident: Article = { ...other, type: 'incident', summary: 'A reviewed report describes a lost practice account.' };
  const example = (answer: string) => generate({ ...request, helpIntent: 'real_world_example' }, [incident, doc], 'mock-only', 'mock',
    async (_, init) => {
      const { library } = JSON.parse(JSON.parse(String(init?.body)).messages[1].content);
      assert.deepEqual(library.map((entry: Article) => entry.id), [incident.id]);
      return completion({ answer, keyLessons: [], sourceIds: [incident.id] });
    });
  assert.equal((await example(incident.summary))?.answer, `Documented incident: ${incident.summary}`);
  assert.equal(await example(incident.lesson), null);
});

test('invalid request and empty key fail before the transport', async () => {
  let calls = 0;
  const mock = async () => { calls++; return completion(output); };
  assert.equal(await generate({ ...request, helpIntent: 'unrestricted' } as unknown as CoachRequest, [doc], 'mock-only', 'mock', mock), null);
  assert.equal(await generate(request, [doc], '', 'mock', mock), null);
  assert.equal(calls, 0);
});

const validChoice = { finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify(output) } };
for (const [name, transport] of Object.entries({
  'HTTP failure with valid-looking body': async () => new Response(JSON.stringify({ choices: [validChoice] }), { status: 429 }),
  'network failure': async () => { throw new Error('mock network failure'); },
  'malformed outer JSON': async () => new Response('{'),
  'malformed inner JSON': async () => Response.json({ choices: [{ ...validChoice, message: { ...validChoice.message, content: '{' } }] }),
  'truncated completion': async () => Response.json({ choices: [{ ...validChoice, finish_reason: 'length' }] }),
  'refusal': async () => Response.json({ choices: [{ ...validChoice, message: { ...validChoice.message, refusal: 'No.' } }] }),
  'unexpected choices': async () => Response.json({ choices: [validChoice, validChoice] }),
})) {
  test(`fails closed without retry on ${name}`, async () => {
    let calls = 0;
    assert.equal(await run(async () => { calls++; return transport(); }), null);
    assert.equal(calls, 1);
  });
}

test('rejects and cancels an oversized chunked response without waiting for EOF', async () => {
  let cancelled = false;
  let chunksRead = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(c) {
      if (++chunksRead > 2) c.close();
      else c.enqueue(new Uint8Array(8193).fill(32));
    },
    cancel() { cancelled = true; },
  }, { highWaterMark: 0 });
  assert.equal(await run(async () => new Response(stream)), null);
  assert.ok(cancelled);
});

for (const stall of ['headers', 'body'] as const) {
  test(`6.5-second deadline covers stalled ${stall} even when transport ignores abort`, async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let signal: AbortSignal | null | undefined;
    let ready!: () => void;
    const started = new Promise<void>(resolve => { ready = resolve; });
    let cancelled = false;
    const pending = run(async (_, init) => {
      signal = init?.signal;
      if (stall === 'headers') { ready(); return new Promise<Response>(() => {}); }
      t.mock.timers.tick(5000); // Time spent waiting for headers consumes the same deadline.
      return new Response(new ReadableStream({ pull: ready, cancel() { cancelled = true; } }, { highWaterMark: 0 }));
    });
    await started;
    t.mock.timers.tick(stall === 'body' ? 1499 : 6499);
    assert.equal(signal?.aborted, false);
    t.mock.timers.tick(1);
    assert.equal(await pending, null);
    assert.ok(signal?.aborted);
    if (stall === 'body') assert.ok(cancelled);
  });
}
