# Backend verification — 28 November 2026

Local verification for the initial backend, not the historical tests quoted in the handoff. Environment: macOS 27.2.1 arm64, Node 22.23.2, npm 12.0.2, Wrangler 4.169.0. No Cloudflare deployment, provider calls, credentials or learner data were used in the tests.

| Command / check | Observed result |
| --- | --- |
| `npm ci` | Locked development dependencies installed. npm reported optional install-script warnings; the local Worker started and bundled successfully. |
| `npm test` | 102 passed, 0 failed. Covers all 20 module/intent combinations, strict HTTP/CORS boundary, local SQLite quota/concurrency, grounded and rejected mocked completions, timeouts, end-to-end handler routing to offline or mock AI, and publication/export checks. |
| `npm run check` | TypeScript passed. The approved export and canonical source files matched byte-for-byte. Zero approved articles. |
| `npm run build` | Wrangler dry-run produced a Worker bundle and resolved both rate limiters and the quota Durable Object. Draft article titles were absent from the bundle. |
| Local `wrangler dev --local` with `Origin: http://localhost:5173` | HTTP JSON POST `/api/coach`: 200, `mode: offline`, empty citations. Browser-style OPTIONS: 204 with exact allow-origin, POST and Content-Type. Both responses used `no-store` and `nosniff`. |

## Not verified or approved

- No content or video publication sign-off. Use [the content review checklist](content.md). The default coach does not show draft articles or imply that a source was reviewed.
- No controlled live OpenAI request, model availability, production quota, provider billing, authentication or infrastructure retention verification. AI is disabled. See [the quota guide](quota.md).
- No public HTTPS deployment, production CORS test, frontend release synchronization, end-to-end browser journey, accessibility certification or community trial. These require the frontend, approved content and release authorization. Check candidate source URLs and claims against primary material before publication.
