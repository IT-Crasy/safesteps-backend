import { intents, modules, type CoachRequest } from './contracts.ts';

/**
 * 1 KiB is far more than three enum values need. The cap exists so a hostile or
 * broken client cannot stream an unbounded body into Worker memory.
 */
export const MAX_REQUEST_BYTES = 1024;

/**
 * Parses the coach request, or returns the status code to reply with.
 *
 * Only the three public enum values can cross this boundary. There is
 * deliberately no field for learner input: no password, no verification code,
 * no free text, no identifier. If a future caller adds one, the member count
 * check below rejects the whole request rather than ignoring the extra field.
 *
 * Nothing read here is logged, and no parse failure is echoed to the caller.
 */
export async function readContext(request: Request): Promise<CoachRequest | 400 | 413> {
  // Reject an oversized declared length before reading a single byte.
  if (Number(request.headers.get('Content-Length')) > MAX_REQUEST_BYTES) return 413;
  const reader = request.body?.getReader();
  if (!reader) return 400;

  const bytes = new Uint8Array(MAX_REQUEST_BYTES);
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      // Enforced on bytes actually received, so a chunked body that lies about
      // its length is still capped.
      if (length + value.byteLength > MAX_REQUEST_BYTES) {
        void reader.cancel().catch(() => {});
        return 413;
      }
      bytes.set(value, length);
      length += value.byteLength;
    }

    // `fatal` rejects malformed UTF-8 instead of substituting replacement
    // characters, so invalid bytes cannot be laundered into a valid string.
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length));
    const data: unknown = JSON.parse(text);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return 400;

    // JSON.parse silently keeps the last of any duplicated key, so
    // {"moduleId":"scams","moduleId":"mfa"} would validate as "mfa" while a
    // reader of the raw body sees "scams". Counting the structural colons
    // detects the discrepancy: with string contents removed, a flat object has
    // exactly one colon per member, so three members must leave three colons
    // (split returns one more part than separators).
    const punctuation = text.replace(/"(?:[^"\\]|\\.)*"/gs, '');
    if (punctuation.split(':').length !== 4 || Object.keys(data).length !== 3) return 400;

    const { moduleId, helpIntent, readingLevel } = data as Record<string, unknown>;
    if (!modules.some(id => id === moduleId) || !intents.some(id => id === helpIntent) ||
        readingLevel !== 'beginner') return 400;
    return { moduleId, helpIntent, readingLevel } as CoachRequest;
  } catch { return 400; }
  finally { reader.releaseLock(); }
}
