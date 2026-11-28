# Backend tasks — Codex execution backlog
| ID | Owner | Priority | Task / done condition |
|---|---|---|---|
| QA-01 | Mark | P0 | Separate repo, access, no secrets. |
| AI-01 | Thomas | P1 | Verify 12 article sources/claims, sign off human review, mark drafts honestly. |
| AI-02 | Thomas | P1 | Tag/module retrieval and intent ordering; tests for all 20 combinations. (AI-01 schema) |
| AI-03 | Thomas | P1 | Worker API strict contract, errors and CORS. |
| AI-04 | Thomas | P1 | OpenAI integration, grounded prompt, timeouts, store:false. (AI-02/03) |
| AI-05 | Thomas | P1 | Validate output/citation subset, fallback on invalid content. |
| AI-06 | Thomas | P1 | Export identical approved JSON and contracts; offline fallback. |
| AI-07 | Thomas | P1 | Review three supplied MFA scripts against knowledge. |
| QA-05 | Mark | P1 | Existing three video assets already produced; verify files/captions rather than regenerate. |
| AI-08 | Thomas | P1 | Human review videos/transcripts; document approval. |
| AI-09 | Thomas | P1 | Test privacy, validation, retrieval, mocked and controlled live API. |
| QA-04 | Mark | P1 | Worker secrets, rate limits, enforceable global budget/access, logging review. |
| QA-08 | Mark | P1 | Deploy offline first, native HTTPS/CORS integration, then restricted live AI if approved. |
| QA-10 | Mark | P0 | Production smoke, release gate, handover. |

Do not enable AI by default. Run npm test and npm run check, deploy only with team access and explicit approval. Preserve API contract. No credentials in source or reports. If live credentials unavailable, run mock and offline tests and clearly report blocker.
