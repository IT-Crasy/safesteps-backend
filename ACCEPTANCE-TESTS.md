# Acceptance and integration test plan
Run normal builds on local computer, not just previous fallback harness. Record commands, version, environment, actual results, failures and evidence. Existing test report is historical evidence only.

| Test | Expected |
|---|---|
| TC-001–003 | Missing/wrong fictional fields and weak password show clear feedback; no personal data submission. |
| TC-004–006 | Wrong MFA code retries, regenerate invalidates previous code; interrupted recovery safely restarts and sign-in works. |
| TC-007–008 | API unavailable, timeout, invalid/unsafe output or fabricated citation → built-in guidance. |
| TC-009–010 | Refresh/reset clears session and progress, no pending stale responses. |
| TC-011–013 | Keyboard-only, mobile, 200% zoom; focus/contrast and reduced motion checked. |
| TC-014–017 | Inspect requests/storage/bundle; only predefined IDs, no credentials or persistence; synthetic volunteer data; no secret. |
| TC-018 | Full five-module journey, unique progress and confidence delta. |
| Video | All three MP4s play, captions align, transcript fallback, intro before exercise, correct/incorrect branch, skip/replay, asset base path. |
| Coach | All 5 × 4 intents, relevant reviewed sources, strict schema, CORS preflight, origin/method/path/type errors, oversized/malformed requests, limit failure, no key, upstream timeout and mocked success. |
| Deployment | Real GitHub Pages HTTPS and Worker HTTPS, native CORS, no secret in bundle, actual approved content, limited live AI only after quota/logging review. |

Prior browser INT-001–016: registration retry, password retry, intro video/captions, incorrect video, regenerated code/correct video, recovery/sign-in, three scam scenarios, full progress/confidence, knowledge filter, mocked RAG, upstream failure, client network failure, synthetic dashboard, reset, mobile/keyboard smoke, no uncaught JS errors. Repeat on intended React 19 build. Full WCAG/privacy compliance and community testing remain unverified. Release gates: P0 working before P1; content signed off, public URL, demo, Devpost. QA-03 test plan, QA-09 demo/submission, QA-10 release owned by Mark.
