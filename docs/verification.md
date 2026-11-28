# Requirements review — 28 November 2026

The current backend and adjacent frontend working trees passed local checks on macOS with Node 23.11.0. The release still needs captioned media, human media approval and production verification.

| Backlog | Current evidence | Outstanding |
| --- | --- | --- |
| QA-01 | Separate local repositories and CI configuration exist. | Team access and production secret configuration require owner verification. |
| AI-01, AI-06 | The publication checker validated 12 reviewed records against their recorded approval receipts. Both shared files matched the adjacent frontend byte-for-byte. | Pin and recheck both release revisions. |
| AI-02–05, AI-09 | Backend tests cover all 20 module/intent combinations, HTTP validation, exact-origin CORS, bounded provider calls, citation grounding and offline fallback. | Provider behavior and model access need an authorized controlled live test. |
| AI-07, QA-05, AI-08 | All three transcripts were inspected. The introduction explains the second check and fictional inbox, the success script explains the benefit, and the retry script gives a hint without disclosing the code. This wording is consistent with KB-004 and KB-009. All three MP4s decoded with FFmpeg. The frontend labels the material AI-assisted. | No matching English VTT files were found. Production renders transcripts for all three stages. Caption timing, accessible playback and human approval are pending. |
| QA-04 | Tests exercise both rate limiters and the atomic global quota. The dry-run bundle resolved all three bindings with AI disabled and the daily cap at zero. | Verify account-level controls, access, billing and infrastructure retention before enabling paid calls. |
| QA-08, QA-10 | Both builds passed. The local browser suite exercised all five lessons, retry paths, progress, reset, fallback, mobile layout and keyboard interaction. | Public HTTPS/CORS, production smoke, final handover and release authorization remain open. |

## Fresh checks

| Command | Result |
| --- | --- |
| Backend `npm test` | 102 passed |
| Backend `npm run check` and `node scripts/shared.mjs --check --against ../safesteps-frontend/src` | TypeScript, approvals and both shared copies passed |
| Backend `npm run build` | Wrangler dry-run passed |
| Frontend `npm test` and `npm run build` | 36 passed and Vite production build passed |
| Frontend `npm run test:e2e` | 10 Chromium tests passed against a fresh local production build |
| FFprobe and FFmpeg decode | H.264 video and AAC audio decoded for introduction (19.0 s), correct (14.8 s) and incorrect (16.3 s) |

Browser coverage is local. Full accessibility review, agreed-condition initial-load timing, community pilot outcomes and submission were not verified in this review. The browser tests use a controlled coach endpoint. No deployment or paid API call was performed.

## Historical baseline before article publication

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
