# SafeSteps backend

The SafeSteps Cloudflare Worker offers contextual hints for five fictional digital-safety exercises. It is not an account server: there is no sign-in, email/SMS delivery, stored learner progress or open-ended chat. The frontend can run independently.

**Local state:** AI is disabled by default and the global paid-attempt limit is zero. The Worker can serve cited offline guidance from the 12 approved articles in `src/articles.json`; no provider call is needed. Drafts and approval receipts in `content/` are not served to learners.

## Run locally

Use Node 22.13+ (current Node 22 LTS patch recommended). No Cloudflare account or OpenAI key is needed for these commands:

```sh
npm ci
npm test             # Worker boundary, quota, retrieval and mocked provider tests
npm run check        # strict TypeScript and byte-identical shared exports
npm run build        # bundle locally; Wrangler dry-run does not deploy
npm run dev          # local Worker; accepts http://localhost:5173 as its origin
```

With the local Worker running, try the same request the frontend makes:

```sh
curl -i http://localhost:8787/api/coach \
  -H 'Origin: http://localhost:5173' -H 'Content-Type: application/json' \
  -d '{"moduleId":"mfa","helpIntent":"real_world_example","readingLevel":"beginner"}'
```

`GET /api/health` answers `{"status":"ok"}` with no Origin header required, for deployment smoke
tests and uptime monitoring. It takes no parameters, consumes no quota, makes no provider call and
reports nothing about the configuration or the library:

```sh
curl -i http://localhost:8787/api/health
```

Apart from that, only `POST /api/coach` and its CORS preflight are supported. The body must be JSON, at most 1,024 bytes, with exactly the three predefined fields. Never send a name, password, code, learner ID or the contents of a form. See [the wire contract](INTEGRATION-CONTRACT.md) for the enums, statuses and response shape. HTTPS-only frontend builds need an explicitly approved HTTPS test endpoint, not a plain-HTTP local URL.

## Where to make changes

| Area | Files |
| --- | --- |
| Routing and coach orchestration | `src/index.ts`, `tests/worker.test.ts`, `tests/pipeline.test.ts` |
| Origin admission, standing headers, preflight | `src/http.ts`, `tests/http.test.ts` |
| Body reading and request validation | `src/request.ts`, `tests/worker.test.ts` |
| Approved knowledge, retrieval and offline hints | `src/articles.json`, `src/knowledge.ts`, [content review and export guide](docs/content.md) |
| Optional provider | `src/ai.ts`: at most one 6.5-second chat completion; only cited, verbatim reviewed excerpts are accepted |
| Paid-attempt limits | `src/admission.ts`, `src/quota.ts`, [quota configuration](docs/quota.md) |
| Frontend handoff | `shared/contracts.ts` and `shared/articles.json`; copy the pair from one backend commit |

## Release gates

1. Thomas reviews sources, claims and wording; record the actual approvals, run `npm run export:shared`, and synchronize the approved exports with the frontend. Compare the frontend copy using `node scripts/shared.mjs --check --against PATH_TO_FRONTEND_FILES`. Review the MFA videos, transcripts and captions separately; those assets were not supplied in this backend handoff.
2. Mark verifies `ALLOWED_ORIGIN` matches the frontend's actual origin (scheme and hostname, not the repository path). Obtain explicit approval before `npm run deploy`. Deploy **offline first**. Test preflight and POST in a browser against the real HTTPS endpoints; render citations using the approved local frontend library only.
3. Keep paid AI off until the team verifies Cloudflare and provider retention, a dedicated project/model, account-specific limiter namespaces, a tested global quota, acceptable spend and audience access. The Worker does not log request bodies or IPs. Infrastructure may still process or retain metadata; `store:false` is not a zero-retention guarantee. CORS is not authentication, and the quota caps attempts, not currency. If a restricted pilot is required, enforce access independently at the edge.
4. Only after approval, place `OPENAI_API_KEY` in Worker secrets with `wrangler secret put OPENAI_API_KEY`, configure an approved positive daily limit, and explicitly enable `ENABLE_AI`. Never put the key in Git, a frontend bundle or a `VITE_` variable. To stop paid calls, disable AI and return the limit to zero. CI tests and bundles the Worker; it never deploys or calls OpenAI.

The root PRD, specification, backlog, contract and acceptance plan are the original handoff. Current backend verification and outstanding release checks are recorded in [docs/verification.md](docs/verification.md).
