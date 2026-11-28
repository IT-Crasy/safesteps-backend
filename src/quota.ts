import { dailyLimit } from './admission.ts';

// Structural subset of the SQLite Durable Object API; no runtime SDK dependency.
interface SqlStorage {
  exec(statement: string, ...bindings: number[]): { toArray(): unknown[] };
}

/** Internal-only Durable Object. One named instance is shared by all locations. */
export class GlobalQuota {
  private readonly sql: SqlStorage;
  private readonly cap: number | undefined;

  constructor(state: { storage: { sql: SqlStorage } }, env: { GLOBAL_DAILY_LIMIT?: string }) {
    this.sql = state.storage.sql;
    this.cap = dailyLimit(env.GLOBAL_DAILY_LIMIT);
    if (this.cap) {
      this.sql.exec(`CREATE TABLE IF NOT EXISTS quota (
        id INTEGER PRIMARY KEY CHECK (id = 1), day INTEGER NOT NULL, used INTEGER NOT NULL
      )`);
    }
  }

  async fetch(request: Request): Promise<Response> {
    if (new URL(request.url).pathname !== '/reserve') return new Response(null, { status: 404 });
    if (request.method !== 'POST') return new Response(null, { status: 405 });
    if (!this.cap) return new Response(null, { status: 503 });
    const day = Math.floor(Date.now() / 86_400_000); // UTC day since the Unix epoch
    // Conditional increment and forward-only rollover in ONE atomic statement.
    // A lost reply may waste a reservation but cannot grant an extra attempt.
    const reserved = this.sql.exec(`
      INSERT INTO quota (id, day, used) VALUES (1, ?, 1)
      ON CONFLICT(id) DO UPDATE SET
        used = CASE WHEN excluded.day > quota.day THEN 1 ELSE quota.used + 1 END,
        day = excluded.day
      WHERE excluded.day > quota.day OR (excluded.day = quota.day AND quota.used < ?)
      RETURNING id`, day, this.cap).toArray();
    return new Response(null, { status: reserved.length === 1 ? 204 : 429 });
  }
}
