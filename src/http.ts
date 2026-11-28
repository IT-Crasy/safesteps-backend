/**
 * HTTP concerns for the Worker: origin admission, standing response headers
 * and the error envelope.
 *
 * Separated from the coach pipeline so that the transport rules can be read and
 * tested on their own. Every status code and header name here is fixed by
 * INTEGRATION-CONTRACT.md.
 */

/**
 * Exactly one origin is allowed, compared as a whole string.
 *
 * This is not authentication and is not treated as such: CORS only stops a
 * third-party page in a browser from reading the response. The comparison is
 * against the configured value with no wildcard, no suffix matching and no
 * list, so `https://example.com.attacker.test` can never satisfy it. Parsing
 * the URL afterwards rejects anything that is not a bare scheme/host origin,
 * including the literal "null" sent by sandboxed and file-backed documents.
 */
export function acceptsOrigin(origin: string | null, configured?: string): origin is string {
  if (!origin || origin !== configured) return false;
  try {
    const url = new URL(origin);
    return ['https:', 'http:'].includes(url.protocol) && url.origin === origin;
  } catch { return false; }
}

/**
 * Headers sent on every response, success or failure.
 *
 * `no-store` keeps coach replies out of shared caches; `nosniff` stops a
 * JSON body being re-interpreted as markup; `Vary: Origin` is required because
 * the Allow-Origin header depends on the request's origin, and omitting it
 * would let a CDN serve one origin's response to another.
 */
export function baseHeaders(origin: string | null, allowed: boolean): Headers {
  const headers = new Headers({
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Vary': 'Origin',
  });
  if (allowed && origin) headers.set('Access-Control-Allow-Origin', origin);
  return headers;
}

/**
 * The only error shape the Worker returns: a single `error` key.
 *
 * Messages are fixed strings. Nothing from the request — no body, no header, no
 * URL, no parse error, no provider response — is ever echoed back or logged,
 * because any of them could carry something a learner typed.
 */
export function errorResponse(status: number, message: string, headers: Headers): Response {
  return Response.json({ error: message }, { status, headers });
}

/**
 * Preflight. The browser is told the exact method and header it may use, and
 * anything beyond that is refused rather than quietly widened.
 */
export function preflight(request: Request, headers: Headers): Response {
  const method = request.headers.get('Access-Control-Request-Method');
  const names = request.headers.get('Access-Control-Request-Headers')?.toLowerCase().split(',');
  if ((method && method !== 'POST') || names?.some(name => name.trim() !== 'content-type')) {
    return errorResponse(403, 'Preflight not allowed.', headers);
  }
  headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Content-Type');
  return new Response(null, { status: 204, headers });
}
