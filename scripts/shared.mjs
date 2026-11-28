// Run from either repository. Relative --against paths are relative to the caller.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const sourceHosts = new Map([
  ['FTC', ['consumer.ftc.gov', 'www.ftc.gov']], ['NCSC', ['www.ncsc.gov.uk']],
  ['ICO', ['ico.org.uk']], ['NAO', ['www.nao.org.uk']],
]);
const fields = 'id title type summary consequences lesson modules tags organisation url status reviewedAt'.split(' ');
const modules = ['register', 'password', 'mfa', 'recovery', 'scams'];
const text = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const list = (v, predicate) => Array.isArray(v) && v.length > 0 && v.every(predicate);
function requireThat(ok, reason) { if (!ok) throw new Error(reason); }
function validDate(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const time = Date.parse(date);
  return Number.isFinite(time) && time <= Date.now() && new Date(time).toISOString().startsWith(date);
}

// This validates a recorded decision; it does not perform the human source review.
function verifyLibrary(articles, receipts) {
  requireThat(Array.isArray(articles) && Array.isArray(receipts), 'Expected article and approval arrays');
  const approvals = new Map(receipts.map(r => [r.id, r]));
  requireThat(approvals.size === receipts.length, 'Duplicate approval ID');
  for (const a of articles) {
    requireThat(a && Object.keys(a).length === fields.length && fields.every(f => Object.hasOwn(a, f)), 'Invalid article fields');
    requireThat(typeof a.id === 'string' && /^KB-\d{3}$/.test(a.id), 'Invalid article ID');
    const check = (ok, reason) => requireThat(ok, `${a.id}: ${reason}`);
    check(a.status === 'reviewed' && validDate(a.reviewedAt), 'missing or invalid review');
    check(['incident', 'guidance', 'scenario'].includes(a.type), 'invalid content type');
    check(text(a.title, 140) && text(a.summary, 550) && text(a.lesson, 250), 'invalid learner text');
    check(list(a.consequences, s => text(s, 300)), 'invalid consequences');
    check(list(a.modules, s => modules.includes(s)) && list(a.tags, s => text(s, 64)), 'invalid module or tags');
    const url = new URL(a.url);
    check(url.protocol === 'https:' && !url.username && !url.password && !url.port &&
      sourceHosts.get(a.organisation)?.includes(url.hostname), 'untrusted source URL for organisation');
    const receipt = approvals.get(a.id);
    check(receipt && text(receipt.reviewedBy, 160) && receipt.reviewedAt === a.reviewedAt, 'missing human approval');
    const digest = createHash('sha256').update(JSON.stringify(a)).digest('hex');
    check(receipt.sha256 === digest, 'approval does not cover this version');
    approvals.delete(a.id); // a second copy of the article cannot reuse this approval
  }
  requireThat(!approvals.size, 'Approval without matching published article');
}

function main(args) {
  const check = args[0] === '--check';
  requireThat(!args.length || (check && (args.length === 1 || (args.length === 3 && args[1] === '--against' && args[2]))),
    'Usage: node scripts/shared.mjs [--check [--against FRONTEND_DIR]]');
  const files = ['articles.json', 'contracts.ts', 'coachLessons.ts'].map(name => [name, readFileSync(join(root, 'src', name))]);
  const articles = JSON.parse(files[0][1]);
  verifyLibrary(articles, JSON.parse(readFileSync(join(root, 'content/approvals.json'))));
  const shared = join(root, 'shared');
  if (check) {
    for (const dir of [shared, ...(args[2] ? [args[2]] : [])]) {
      for (const [name, bytes] of files) {
        const target = join(dir, name);
        requireThat(bytes.equals(readFileSync(target)), `Shared file differs: ${target}`);
      }
    }
  } else {
    mkdirSync(shared, { recursive: true });
    for (const [name, bytes] of files) writeFileSync(join(shared, name), bytes);
  }
  console.log(`${check ? 'Verified' : 'Exported'} contracts.ts, articles.json and coachLessons.ts (${articles.length} approved articles).`);
}

try { main(process.argv.slice(2)); } catch (error) {
  console.error(`Shared content: ${error.message}`);
  process.exitCode = 1;
}
