import { offline, retrieve, type Article } from './knowledge.ts';
import { admit, type AdmissionEnv } from './admission.ts';
import { generate } from './ai.ts';
import { acceptsOrigin, baseHeaders, errorResponse, preflight } from './http.ts';
import { readContext } from './request.ts';
export { GlobalQuota } from './quota.ts';

export interface Env extends AdmissionEnv {
  ALLOWED_ORIGIN?: string;
  ENABLE_AI?: string;
  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
  OPENAI_REASONING_EFFORT?: string;
}

/**
 * gpt-4o-mini, the previous default, was deprecated on 14 October 2026 and is
 * removed from the API on 14 January 2027. gpt-6-luna is OpenAI's named
 * replacement: Chat Completions, structured outputs, $0.10/$0.50 per million
 * tokens at the time of writing.
 */
const DEFAULT_MODEL = 'gpt-6-luna';

/**
 * Liveness only.
 *
 * Deliberately answers without an Origin header, because a deployment smoke
 * check (QA-10) and an uptime monitor are not browsers. It reports nothing
 * beyond "this Worker is running": not the configuration, not whether AI is
 * enabled, not the library size, not a version. Nothing here consumes quota or
 * reaches the provider.
 */
function health(request: Request, headers: Headers): Response {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    headers.set('Allow', 'GET, HEAD');
    return errorResponse(405, 'Use GET.', headers);
  }
  return Response.json({ status: 'ok' }, { headers });
}

/**
 * Builds the request handler.
 *
 * `articles` is dependency injection for local tests only; the deployed Worker
 * always reads the approved library that `knowledge.ts` imports.
 */
export function createHandler(articles?: readonly Article[]) {
  return async function handle(request: Request, env: Env, call: typeof fetch = fetch): Promise<Response> {
    const origin = request.headers.get('Origin');
    const allowed = acceptsOrigin(origin, env.ALLOWED_ORIGIN);
    const headers = baseHeaders(origin, allowed);
    const error = (status: number, message: string) => errorResponse(status, message, headers);

    const url = new URL(request.url);
    // A query string is refused rather than ignored: this API takes no
    // parameters, so one being present means the caller is not the frontend.
    if (url.pathname === '/api/health' && !url.search) return health(request, headers);
    if (url.pathname !== '/api/coach' || url.search) return error(404, 'Route not found.');
    if (!allowed) return error(403, 'Origin not allowed.');
    if (request.method === 'OPTIONS') return preflight(request, headers);
    if (request.method !== 'POST') {
      headers.set('Allow', 'POST, OPTIONS');
      return error(405, 'Use POST.');
    }
    if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return error(415, 'Send application/json.');
    }

    const context = await readContext(request);
    if (context === 400) return error(400, 'Expected a predefined beginner coach request.');
    if (context === 413) return error(413, 'Request exceeds 1024 bytes.');

    return coach(context, env, call, headers, articles);
  };
}

/**
 * The coach pipeline, in the order the brief requires.
 *
 * The verified offline answer is produced *first*, from the approved library,
 * and is what the learner gets unless a provider reply survives validation.
 * The AI is an optional improvement on a working answer, never a dependency:
 * no key, no quota, a slow provider, a transport error or an unverifiable
 * payload all land on the same already-prepared response.
 *
 * With no reviewed document for the lesson there is nothing an answer could be
 * grounded in, so no call is attempted at all — which also means an empty
 * library cannot spend money.
 */
async function coach(
  context: Awaited<ReturnType<typeof readContext>> & object,
  env: Env,
  call: typeof fetch,
  headers: Headers,
  articles?: readonly Article[],
): Promise<Response> {
  const docs = retrieve(context, articles);
  const fallback = offline(context, docs);

  if (docs.length && env.ENABLE_AI === 'true' && env.OPENAI_API_KEY?.trim()) {
    try {
      const result = await generate(
        context, docs, env.OPENAI_API_KEY, env.OPENAI_MODEL || DEFAULT_MODEL, call,
        () => admit(env), env.OPENAI_REASONING_EFFORT,
      );
      if (result) return Response.json(result, { headers });
    } catch {
      // A binding or provider failure must not interrupt the lesson.
    }
  }
  return Response.json(fallback, { headers });
}

export const handle = createHandler();
export default { fetch: (request: Request, env: Env) => handle(request, env) };
