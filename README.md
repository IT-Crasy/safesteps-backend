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

## Turning the coach on

The OpenAI integration is complete and tested; it is switched **off** by three
independent gates, each of which must be changed deliberately:

| Gate | Default | Effect while unchanged |
|---|---|---|
| `ENABLE_AI` | `"false"` | No provider call is attempted |
| `GLOBAL_DAILY_LIMIT` | `"0"` | Counts as no budget in deployed environments, so admission refuses every paid attempt |
| `OPENAI_API_KEY` | unset | No key, no call |
| `VITE_COACH_URL` (frontend) | unset | The browser never contacts the Worker at all |

Until all four are set, the coach answers from the twenty built-in offline
hints. In AI mode, the model writes a short explanation using a reviewed article.

### Try it locally first

```sh
cp .dev.vars.example .dev.vars     # add a key from a dedicated OpenAI project
npm run dev:ai                     # AI on, no daily cap locally; short-term request limits remain
```

Then, in the frontend repository:

```sh
VITE_COACH_URL=http://127.0.0.1:8787/api/coach npm run dev
```

Open the printed `http://localhost:5173` address and ask the coach a question.
The client only allows a plain-HTTP endpoint for exactly this loopback address
during development; everything else must be HTTPS.

**How to tell it is working:** the answer is labelled *AI-generated guidance*
rather than *Offline guidance*. If it still says Offline, the request was made
and something rejected the reply — check the gates above, then the model name.

Local `dev:ai` bypasses only the shared daily cap so the coach can be exercised
without resetting a Durable Object. Its short-term request limits remain in
place. Deployed environments still require a positive `GLOBAL_DAILY_LIMIT`.

### What a call costs

Measured against the current twelve-article library at gpt-6-luna's $0.10/$0.50
per million tokens: worst case about 724 input and 600 output tokens, so
**$0.00037 per question**.

| `GLOBAL_DAILY_LIMIT` | Ceiling per day | Ceiling per month |
|---:|---:|---:|
| 50 | $0.02 | $0.56 |
| 200 | $0.07 | $2.23 |
| 1000 | $0.37 | $11.17 |

The limit is a hard count of paid attempts shared across every location, held
in one Durable Object. It caps attempts, not currency — set a spend limit on
the OpenAI project as well.

### Going to production

Release gates 3 and 4 below still apply; do not skip them.

1. `wrangler secret put OPENAI_API_KEY` — never in Git, never in a `VITE_`
   variable, never in the frontend bundle.
2. Set `ENABLE_AI = "true"` and a positive `GLOBAL_DAILY_LIMIT` in
   `wrangler.toml`, and confirm `ALLOWED_ORIGIN` is the exact frontend origin
   (`https://it-crasy.github.io` for the Pages site).
3. `npm run deploy`, then check `GET /api/health` responds.
4. In the frontend repository set the `VITE_COACH_URL` Actions variable to the
   deployed `https://…/api/coach` URL and run the Pages workflow. The value is
   public; it is an endpoint, not a credential.

### If the AI path never engages

Every failure is designed to fall back silently to offline guidance, so a
misconfiguration looks like a working coach. Rather than guessing, run:

```sh
npm run diagnose                    # mfa / explain
npm run diagnose -- scams next_step
```

It checks the configuration, the retrieval step, the locally running Worker if
there is one, and then makes a single real completion (about $0.0004) using
the exact request the Worker builds. It reports the provider's own error code
on failure, and when a reply is rejected as ungrounded it shows the model's
text beside the reviewed sentence so the difference is visible. The key is
read from `.dev.vars` and never printed.

Common causes, in order of likelihood:

- **Started with the wrong script.** `npm run dev` leaves `ENABLE_AI` false.
  Use `npm run dev:ai`.
- **Browsing `127.0.0.1:5173` instead of `localhost:5173`.** The client only
  trusts a plain-HTTP endpoint when the page origin is exactly
  `http://localhost:5173`; the two are the same machine but different origins.
- **`VITE_COACH_URL` not set** in the same command that started Vite, so the
  browser never contacts the Worker at all.

Then the provider-side causes:

- **Model name.** `gpt-4o-mini` was deprecated on 14 October 2026 and leaves
  the API on 14 January 2027. The default is now `gpt-6-luna`.
- **Reasoning tokens.** `gpt-6-luna` reasons by default, and those tokens count
  against the output budget. A truncated reply returns `finish_reason:
  "length"`, which `ai.ts` rejects. `OPENAI_REASONING_EFFORT` is set to `low`
  and the budget to 1200 tokens for this reason. If a future model rejects the
  parameter, clear that variable.
- **Grounding.** The model supplies a generated explanation, article ID and supporting excerpt. The Worker checks the excerpt against the retrieved article and screens the explanation for unsupported numbers, missing subject words, links and credential requests. These checks cannot verify every paraphrase. Each lesson question uses a specific approved passage and practice context. The citation identifies the approved article.

## Where to make changes

| Area | Files |
| --- | --- |
| Routing and coach orchestration | `src/index.ts`, `tests/worker.test.ts`, `tests/pipeline.test.ts` |
| Origin admission, standing headers, preflight | `src/http.ts`, `tests/http.test.ts` |
| Body reading and request validation | `src/request.ts`, `tests/worker.test.ts` |
| Approved knowledge, retrieval and offline hints | `src/articles.json`, `src/knowledge.ts`, [content review and export guide](docs/content.md) |
| Optional provider | `src/ai.ts`: at most one 6.5-second chat completion, 1200-token budget, reasoning effort configurable; generated hints cite reviewed evidence |
| Paid-attempt limits | `src/admission.ts`, `src/quota.ts`, [quota configuration](docs/quota.md) |
| Frontend handoff | `shared/contracts.ts` and `shared/articles.json`; copy the pair from one backend commit |

## Release gates

1. Thomas reviews sources, claims and wording; record the actual approvals, run `npm run export:shared`, and synchronize the approved exports with the frontend. Compare the frontend copy using `node scripts/shared.mjs --check --against PATH_TO_FRONTEND_FILES`. Review the MFA videos, transcripts and captions separately; those assets were not supplied in this backend handoff.
2. Mark verifies `ALLOWED_ORIGIN` matches the frontend's actual origin (scheme and hostname, not the repository path). Obtain explicit approval before `npm run deploy`. Deploy **offline first**. Test preflight and POST in a browser against the real HTTPS endpoints; render citations using the approved local frontend library only.
3. Keep paid AI off until the team verifies Cloudflare and provider retention, a dedicated project/model, account-specific limiter namespaces, a tested global quota, acceptable spend and audience access. The Worker does not log request bodies or IPs. Infrastructure may still process or retain metadata; `store:false` is not a zero-retention guarantee. CORS is not authentication, and the quota caps attempts, not currency. If a restricted pilot is required, enforce access independently at the edge.
4. Only after approval, place `OPENAI_API_KEY` in Worker secrets with `wrangler secret put OPENAI_API_KEY`, configure an approved positive daily limit, and explicitly enable `ENABLE_AI`. Never put the key in Git, a frontend bundle or a `VITE_` variable. To stop paid calls, disable AI and return the limit to zero. CI tests and bundles the Worker; it never deploys or calls OpenAI.

The root PRD, specification, backlog, contract and acceptance plan are the original handoff. Current backend verification and outstanding release checks are recorded in [docs/verification.md](docs/verification.md).
