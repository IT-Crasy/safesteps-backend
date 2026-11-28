# Paid coach admission

Before each provider attempt, after validating the request, checking AI enablement and the secret, and finding approved context, call `await admit(env)`. On `false`, return the normal HTTP 200 offline response without calling the provider. Do not retry a provider call on an old reservation. Never expose the internal `/reserve` path as a Worker route.

`LIMIT` (10/60s) and `BUDGET` (20/60s) are approximate **per-Cloudflare-location** gates. Each uses its own namespace and a fixed key shared by all requests; neither authenticates a learner. Local denials do not spend global quota. All locations then contact the **same** `GLOBAL_QUOTA` object (`coach-global`). A single conditional SQLite write reserves one attempt. It keeps one row with a fixed key, UTC day and count; no IPs, session IDs, request bodies or headers. The first reservation on a later UTC day starts a fresh count. Failures after reservation are not refunded. An unavailable or misconfigured gate denies admission.

All three gates share **one 700 ms deadline**, not 700 ms per gate. A timeout returns HTTP 200 offline without calling the provider. A late local success cannot start the next gate. If the global reservation was already sent, it may still consume a slot; a late acknowledgment is ignored, not retried or refunded. The provider has a separate 6.5 s deadline after successful admission.

### What can the provider cite?

The AI can select text from reviewed, module-matched guidance and incidents only. Fictional scenarios stay in the offline path, where the answer labels them “Fictional practice.” For `real_world_example`, only reviewed incidents enter the prompt. The answer must exactly match a cited incident summary; the Worker adds “Documented incident:” after validation. A lesson or consequence alone is not an incident summary. Without an eligible incident, or if the output fails validation, the Worker returns the normal offline response. These checks enforce attribution, not the accuracy of the underlying article; that still requires human review.

This is a cap on **attempts**, not dollars, accounts, or other deployments. Keep the object name, namespace and storage stable across releases. Separate Worker environments using different namespaces have separate budgets. To set a financial ceiling, also review model/token bounds, provider pricing and project-level controls. Review platform logging separately; CORS is not authentication.

## Wrangler configuration

Export `GlobalQuota` from the Worker entry point (`export { GlobalQuota } from './quota'`). Merge these entries into the existing config. Pick unused account-specific integer namespace IDs for the two local bindings and a fresh migration tag if prior migrations exist. Keep AI disabled until deployment, content and privacy gates have been reviewed.

```toml
[vars]
ENABLE_AI = "false"
GLOBAL_DAILY_LIMIT = "0"

[[ratelimits]]
name = "LIMIT"
namespace_id = "1001"
simple = { limit = 10, period = 60 }

[[ratelimits]]
name = "BUDGET"
namespace_id = "1002"
simple = { limit = 20, period = 60 }

[[durable_objects.bindings]]
name = "GLOBAL_QUOTA"
class_name = "GlobalQuota"

[[migrations]]
tag = "v1"
new_sqlite_classes = ["GlobalQuota"]
```

Only a canonical positive safe-integer **string** enables the global budget. Missing, zero or malformed values disable admission; no implicit unlimited setting. Lowering a cap does not reset the current count. Set the cap on the server, never in the request.

Local verification: `tsx --test tests/quota.test.ts` (Node 22.13+ for built-in SQLite). Tests exercise the production reservation SQL locally; they do not measure Cloudflare’s distributed local rate limiter or call an AI provider.
