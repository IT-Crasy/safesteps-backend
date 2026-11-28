# Content handoff: review, publish, verify

**Local publication: 12 approved articles.** Qinghe Liu, the authorized replacement content reviewer, approved all twelve current drafts on 2026-11-28. `content/candidates.json` preserves the draft history; `content/approvals.json` records the exact approved revisions. The Worker imports only `src/articles.json`. Approval of the text does not approve media, deployment or ongoing provider spending.

## Thomas: approve one article at a time

1. Open the cited publisher page. Confirm publisher, URL, date, claims, consequences, lesson and module relevance. Distinguish documented outcomes from possible risks. Label fictional scenarios; do not present general advice as evidence of an incident. Use plain English and hints, not exercise answers. Do not request real details. Keep evidence of the decision in the team's review record. A working URL or an automated check is not approval.
2. Read the twelve drafts in the [source-check notes](article-source-checks.md) or at `http://localhost:5173/__review/knowledge` with both checkouts adjacent and the frontend dev server running. KB-007 now cites phishing-specific guidance. Check KB-002's distinction between a service outage and losing account access, KB-012's scam-reporting advice, and KB-001's separate incident and enforcement dates. Verify **all twelve** before publication.
3. Once approved, copy the **approved wording only** into `src/articles.json`, keeping its stable `KB-...` ID. Set `status` to `reviewed` and `reviewedAt` to the actual UTC review date (`YYYY-MM-DD`). Keep candidate history separate. Use the canonical fields in `content/candidates.json`. Keep title ≤140, summary ≤550, each consequence ≤300, lesson ≤250 characters. Only approved HTTPS publisher hosts in `scripts/shared.mjs` pass (FTC, NCSC, ICO, NAO); a new publisher needs a deliberate allowlist review.
4. Record a receipt in `content/approvals.json` with the same `id`, `reviewedAt`, the actual human `reviewedBy`, and `sha256`. Compute the digest of the exact approved object from the backend root (replace the example ID):

   ```sh
   node --input-type=module -e "import {readFileSync} from 'node:fs'; import {createHash} from 'node:crypto'; const a=JSON.parse(readFileSync('src/articles.json')).find(a=>a.id===process.argv[1]); if(!a) throw Error('Unknown ID'); console.log(createHash('sha256').update(JSON.stringify(a)).digest('hex'))" KB-001
   ```

   This is a content-change detector, **not** proof of identity or a digital signature. Limit who can approve changes to the publication files and require human review before release. Do not generate a receipt on someone else's behalf. A claim, link, module or lesson edit invalidates the old receipt. Re-review the change; do not simply refresh the hash. For withdrawal remove article and receipt together, regenerate and redistribute both exports.

## Mark and Qinghe: synchronize releases

From the backend root, `node scripts/shared.mjs` validates the complete production library and writes `shared/articles.json` and `shared/contracts.ts`. Do not hand-edit these files. The export also includes `coachLessons.ts`, which pairs the four questions in each lesson with a passage and a fictional exercise note. A card is eligible only while its passage matches a retrieved approved article. Copy all three files to the frontend directory holding its knowledge and contract files, keeping the exact bytes, including line endings. Do not copy `content/`. Use the same approved version for both releases; do not deploy a half-updated pair.

```sh
node scripts/shared.mjs --check                        # backend CI: read-only
node scripts/shared.mjs --check --against ../frontend/src  # integration CI; use actual target directory
```

A missing/different file, duplicate ID, stale approval, malformed date, draft or untrusted source fails the command. Never run the writer in place of `--check` in CI: it would hide drift. An empty approved library is valid for a safe offline build, **not** fulfillment of the 12-article publication target. For release confirm the target count, source reviews and relevance across all five modules. Render only local source IDs, never URLs supplied by a model. If the frontend is unavailable, report cross-repository equality as unverified.

Before releasing, run the **Verify frontend handoff** GitHub Actions workflow on the backend release ref and supply the frontend commit SHA. It checks the actual `IT-Crasy/safesteps-frontend/src` copies. A missing or mismatched frontend file fails that release check; it does not deploy or modify either repository.

## Thomas / Isaac / Mark: three MFA video reviews (pending)

In the frontend asset package review `public/videos/mfa-{introduction,correct,incorrect}.{mp4,vtt,txt}`. These assets are not part of the backend export. Do not regenerate video or call a service. Check scripts, captions, transcript and spoken wording against the published guidance in KB-004 and KB-009. The current technical findings are recorded in [the requirements review](verification.md).

| Stage | Educational check | Decision |
|---|---|---|
| introduction | Explains an extra sign-in check; clearly fictional practice, no real codes or delivery. | Pending human and asset review |
| correct | Explains why the fictional check succeeded, without promising complete protection. | Pending human and asset review |
| incorrect | Encourages retry, explains the mismatch without revealing the expected code. | Pending human and asset review |

Verify the AI-assisted asset label, transcript fallback, caption accuracy/timing, skip/replay, intended branch and accessible playback in the frontend build. Record asset version, reviewer, actual date, findings, fixes and approval per stage. Unavailable assets, unsigned articles or untested playback must remain explicitly pending.
