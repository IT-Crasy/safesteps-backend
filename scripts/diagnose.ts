/**
 * Local diagnostic for the AI coach.
 *
 * Every failure in the coach pipeline is deliberately silent — the learner
 * always gets offline guidance instead of an error — which makes a
 * misconfiguration invisible. This script makes it visible.
 *
 *   npm run diagnose                 # mfa / explain
 *   npm run diagnose -- scams next_step
 *
 * It runs two independent checks:
 *   1. the locally running Worker, if one is up, exercising the whole chain;
 *   2. OpenAI directly, using the exact request the Worker builds.
 *
 * It makes at most two real completions (about $0.0008). The API key is read
 * from .dev.vars and is never printed, logged or sent anywhere but OpenAI.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { intents, modules, type CoachRequest } from '../src/contracts.ts';
import { retrieve } from '../src/knowledge.ts';
import { buildCompletionBody, selectLibrary, validate, OPENAI_ENDPOINT, type Excerpt } from '../src/ai.ts';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const read = (name: string) => { try { return readFileSync(join(root, name), 'utf8'); } catch { return ''; } };
const ok = (m: string) => console.log(`  \x1b[32mPASS\x1b[0m  ${m}`);
const bad = (m: string) => console.log(`  \x1b[31mFAIL\x1b[0m  ${m}`);
const info = (m: string) => console.log(`        ${m}`);

/** Minimal dotenv read. Values are used, never displayed. */
function devVar(name: string): string | undefined {
  for (const line of read('.dev.vars').split(/\r?\n/)) {
    if (line.trimStart().startsWith('#')) continue;
    const at = line.indexOf('=');
    if (at > 0 && line.slice(0, at).trim() === name) return line.slice(at + 1).trim();
  }
  return undefined;
}
const tomlVar = (name: string) =>
  read('wrangler.toml').match(new RegExp(`^${name}\\s*=\\s*"([^"]*)"`, 'm'))?.[1];

const [moduleId = 'mfa', helpIntent = 'explain'] = process.argv.slice(2);
if (!(modules as readonly string[]).includes(moduleId) || !(intents as readonly string[]).includes(helpIntent)) {
  console.error(`Usage: npm run diagnose -- <${modules.join('|')}> <${intents.join('|')}>`);
  process.exit(2);
}
const request = { moduleId, helpIntent, readingLevel: 'beginner' } as CoachRequest;

console.log(`\nSafeSteps AI coach diagnostic — ${moduleId} / ${helpIntent}\n`);

/* ---------------------------------------------------------------- config -- */
console.log('Configuration');
const key = devVar('OPENAI_API_KEY');
const model = process.env.OPENAI_MODEL || tomlVar('OPENAI_MODEL') || '(unset)';
const effort = process.env.OPENAI_REASONING_EFFORT ?? tomlVar('OPENAI_REASONING_EFFORT');
key ? ok(`OPENAI_API_KEY found in .dev.vars (${key.length} chars, not shown)`)
    : bad('OPENAI_API_KEY missing from .dev.vars');
if (key && !key.startsWith('sk-')) bad('key does not begin with "sk-" — check for quotes or a stray prefix');
info(`model: ${model}`);
info(`reasoning effort: ${effort || '(omitted)'}`);
info(`ENABLE_AI in wrangler.toml: ${tomlVar('ENABLE_AI')}  (dev:ai overrides this to true)`);
info(`GLOBAL_DAILY_LIMIT in wrangler.toml: ${tomlVar('GLOBAL_DAILY_LIMIT')}  (dev:ai overrides this to 50)`);

/* ------------------------------------------------------------- retrieval -- */
console.log('\nRetrieval');
const docs = retrieve(request);
const library = selectLibrary(docs, request);
library.length
  ? ok(`${library.length} document(s) the model may quote: ${library.map(d => `${d.id} (${d.type})`).join(', ')}`)
  : bad('no eligible document for this question — the Worker will not call the provider at all');
if (!library.length) {
  info('This is expected for "real_world_example" on a lesson with no reviewed incident.');
  process.exit(1);
}

/* ---------------------------------------------------------------- worker -- */
console.log('\nLocal Worker (is the whole chain wired up?)');
try {
  const res = await fetch('http://127.0.0.1:8787/api/coach', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' },
    body: JSON.stringify(request),
  });
  const seen = await res.json() as { mode?: string; error?: string };
  if (res.status !== 200) bad(`Worker returned HTTP ${res.status}: ${seen.error ?? ''}`);
  else if (seen.mode === 'ai') ok('Worker answered with mode "ai" — the chain works end to end');
  else {
    bad('Worker answered with mode "offline" — it reached the Worker but not a valid AI reply');
    info('If the direct provider check below passes, the Worker is the problem:');
    info('  start it with `npm run dev:ai`, not `npm run dev` (that leaves ENABLE_AI false)');
  }
} catch {
  info('No Worker on 127.0.0.1:8787 — skipped. Start one with `npm run dev:ai` to test the chain.');
}

/* -------------------------------------------------------------- provider -- */
console.log('\nOpenAI (one real completion, about $0.0004)');
if (!key) { bad('cannot call the provider without a key'); process.exit(1); }

const body = buildCompletionBody(request, library, model, effort);
const response = await fetch(OPENAI_ENDPOINT, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
  body: JSON.stringify(body),
});

if (!response.ok) {
  bad(`HTTP ${response.status} ${response.statusText}`);
  const detail = await response.text();
  try {
    const { error } = JSON.parse(detail) as { error?: Record<string, unknown> };
    info(`type: ${error?.type}  code: ${error?.code}`);
    info(`message: ${error?.message}`);
    const message = String(error?.message ?? '');
    if (/reasoning_effort/.test(message)) info('FIX: clear OPENAI_REASONING_EFFORT in wrangler.toml.');
    else if (/max_completion_tokens/.test(message)) info('FIX: this model wants max_tokens; it is an older model.');
    else if (/does not exist|do not have access/.test(message)) info(`FIX: this project cannot use "${model}". Set OPENAI_MODEL to one it can.`);
    else if (response.status === 429) info('FIX: the account has no credit, or you are rate limited. Add credit on the OpenAI billing page.');
    else if (response.status === 401) info('FIX: the key is wrong, revoked, or belongs to another project.');
  } catch { info(detail.slice(0, 400)); }
  process.exit(1);
}

const envelope = await response.json() as any;
const choice = envelope.choices?.[0];
const usage = envelope.usage ?? {};
ok(`HTTP 200 from ${envelope.model ?? model}`);
info(`tokens: ${usage.prompt_tokens} in, ${usage.completion_tokens} out` +
  (usage.completion_tokens_details?.reasoning_tokens !== undefined
    ? ` (${usage.completion_tokens_details.reasoning_tokens} reasoning)` : ''));

if (choice?.finish_reason !== 'stop') {
  bad(`finish_reason is "${choice?.finish_reason}" — the Worker rejects anything but "stop"`);
  if (choice?.finish_reason === 'length') {
    info('The reply was truncated. Reasoning tokens share the output budget.');
    info('FIX: lower OPENAI_REASONING_EFFORT, or raise MAX_COMPLETION_TOKENS in src/ai.ts.');
  }
  process.exit(1);
}
ok('finish_reason is "stop"');

/* ------------------------------------------------------------ validation -- */
console.log('\nGrounding check (the Worker only accepts verbatim reviewed text)');
let parsed: unknown;
try { parsed = JSON.parse(choice.message.content); }
catch { bad('the model did not return parseable JSON'); info(String(choice.message.content).slice(0, 300)); process.exit(1); }

const accepted = validate(parsed, library, request.helpIntent);
if (accepted) {
  ok('reply accepted — the AI path works');
  info(`answer: ${accepted.answer}`);
  info(`sources: ${accepted.sourceIds.join(', ')}`);
  console.log('\nThe provider side is healthy. If the app still shows "Offline guidance",');
  console.log('the problem is the Worker or the browser, not OpenAI.\n');
  process.exit(0);
}

bad('reply rejected as ungrounded — this is why the coach falls back to offline');
const reply = parsed as Record<string, unknown>;
const quotable = (d: Excerpt) => [d.summary, d.lesson, ...d.consequences];
const all = library.flatMap(quotable);
const answer = String(reply.answer ?? '');
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').replace(/[.,;:!?"'‘’“”]/g, '').trim();

if (typeof reply.answer !== 'string') info('the reply has no string "answer" field');
else if (!all.includes(answer)) {
  const near = all.find(s => norm(s) === norm(answer));
  if (near) {
    bad('the answer is a near-miss: the model edited the reviewed text');
    info(`model   : ${JSON.stringify(answer)}`);
    info(`library : ${JSON.stringify(near)}`);
    info('FIX: the model must copy the text character for character. Strengthen the');
    info('     instruction in src/ai.ts, or have the model return an ID instead of prose.');
  } else {
    bad('the answer does not match any reviewed sentence — the model wrote its own');
    info(`model: ${JSON.stringify(answer.slice(0, 200))}`);
    info('FIX: this is the anti-fabrication guard doing its job. Strengthen the');
    info('     instruction, or switch to ID-based selection.');
  }
}
const ids = library.map(d => d.id);
const cited = Array.isArray(reply.sourceIds) ? reply.sourceIds.map(String) : [];
const unknown = cited.filter(id => !ids.includes(id));
if (unknown.length) { bad(`cites unknown ids: ${unknown.join(', ')}`); info(`allowed: ${ids.join(', ')}`); }
if (Array.isArray(reply.keyLessons)) {
  const lessons = library.map(d => d.lesson);
  const invented = reply.keyLessons.map(String).filter(l => !lessons.includes(l));
  if (invented.length) { bad(`keyLessons not copied verbatim: ${invented.length}`); info(JSON.stringify(invented[0]?.slice(0, 160))); }
}
console.log();
process.exit(1);
