import { intents, modules, type CoachRequest } from './contracts.ts';
import { offline, retrieve, type Article } from './knowledge.ts';
import { admit, type AdmissionEnv } from './admission.ts';
import { generate } from './ai.ts';
export { GlobalQuota } from './quota.ts';

export interface Env extends AdmissionEnv {
  ALLOWED_ORIGIN?: string;
  ENABLE_AI?: string;
  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
}

const maxBytes = 1024;
function acceptsOrigin(origin: string | null, configured?: string): origin is string {
  if (!origin || origin !== configured) return false;
  try {
    const url = new URL(origin);
    return ['https:', 'http:'].includes(url.protocol) && url.origin === origin;
  } catch { return false; }
}

// Only the three public enum values can cross the request boundary. Do not log
// invalid bodies, URLs, headers, parse errors or provider responses.
async function readContext(req: Request): Promise<CoachRequest | 400 | 413> {
  if (Number(req.headers.get('Content-Length')) > maxBytes) return 413;
  const reader = req.body?.getReader();
  if (!reader) return 400;
  const bytes = new Uint8Array(maxBytes);
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.byteLength > maxBytes) {
        void reader.cancel().catch(() => {});
        return 413;
      }
      bytes.set(value, length);
      length += value.byteLength;
    }
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length));
    const data: unknown = JSON.parse(text);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return 400;
    // JSON.parse discards duplicate keys. In a flat string-valued object,
    // every colon outside a JSON string introduces exactly one member.
    const punctuation = text.replace(/"(?:[^"\\]|\\.)*"/gs, '');
    if (punctuation.split(':').length !== 4 || Object.keys(data).length !== 3) return 400;
    const { moduleId, helpIntent, readingLevel } = data as Record<string, unknown>;
    if (!modules.some(id => id === moduleId) || !intents.some(id => id === helpIntent) || readingLevel !== 'beginner') return 400;
    return { moduleId, helpIntent, readingLevel } as CoachRequest;
  } catch { return 400; }
  finally { reader.releaseLock(); }
}

/** Dependency injection for local tests only. The Worker always uses the approved library. */
export function createHandler(articles?: readonly Article[]) {
  return async function handle(req: Request, env: Env, call: typeof fetch = fetch): Promise<Response> {
    const origin = req.headers.get('Origin');
    const headers = new Headers({
      'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Vary': 'Origin',
    });
    const allowed = acceptsOrigin(origin, env.ALLOWED_ORIGIN);
    if (allowed) headers.set('Access-Control-Allow-Origin', origin);
    const error = (status: number, message: string) => Response.json({ error: message }, { status, headers });
    const url = new URL(req.url);
    if (url.pathname !== '/api/coach' || url.search) return error(404, 'Route not found.');
    if (!allowed) return error(403, 'Origin not allowed.');
    if (req.method === 'OPTIONS') {
      const method = req.headers.get('Access-Control-Request-Method');
      const names = req.headers.get('Access-Control-Request-Headers')?.toLowerCase().split(',');
      if ((method && method !== 'POST') || names?.some(name => name.trim() !== 'content-type')) return error(403, 'Preflight not allowed.');
      headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
      headers.set('Access-Control-Allow-Headers', 'Content-Type');
      return new Response(null, { status: 204, headers });
    }
    if (req.method !== 'POST') {
      headers.set('Allow', 'POST, OPTIONS');
      return error(405, 'Use POST.');
    }
    if (req.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return error(415, 'Send application/json.');
    const context = await readContext(req);
    if (context === 400) return error(400, 'Expected a predefined beginner coach request.');
    if (context === 413) return error(413, 'Request exceeds 1024 bytes.');

    const docs = retrieve(context, articles);
    const fallback = offline(context, docs);
    if (docs.length && env.ENABLE_AI === 'true' && env.OPENAI_API_KEY?.trim()) {
      try {
        const result = await generate(context, docs, env.OPENAI_API_KEY, env.OPENAI_MODEL || 'gpt-4o-mini', call, () => admit(env));
        if (result) return Response.json(result, { headers });
      } catch { /* Binding/provider failures must not interrupt the lesson. */ }
    }
    return Response.json(fallback, { headers });
  };
}

export const handle = createHandler();
export default { fetch: (req: Request, env: Env) => handle(req, env) };
