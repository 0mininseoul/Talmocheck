# Final implementation review

Review date: 2026-09-12. Scope: the 86-file current-source review package (`final-review.diff`), Root's separate `legal-review.diff`, PRD, task review/implementation reports and integration evidence. This repository has no Git. Review used the requested code-reviewer rubric, read the actual implementation, and changed only this report. No private environment file, cloud mutation, paid request, unrelated repository or subagent was used.

## Assessment

**Ready with fixes: 0 Critical, 4 Important, 3 Minor findings.** The service has strong server authorization, durable processing and provider-account isolation boundaries, but retention renewal, unsafe live fixture execution, held-score comparison and ordinary-service navigation races require correction. It is **not ready to call the final production release complete**: Root reports that the user corrected the Vercel account to `ym5373@gachon.ac.kr`; migration from the previously selected account, revised scoped configuration/federation, and destination deployment verification remain pending. Actual Kakao OAuth, the verified operational admin UUID and friend-selection verification are also separate remaining checks.

Existing deployment evidence proves the recorded earlier deployment's behavior only. It cannot establish ownership, federation or delivery on the newly required Vercel account.

## Strengths

- Ordinary report and media APIs perform server-side ownership checks; the guest DTO omits numeric results, answers and character URLs. Admin authorization uses a verified Auth user UUID and exact server allowlist, with an empty list denying access. Admin media signatures bind the viewer, are short-lived, and recheck the active record after fetching bytes (`server/app.mjs:53`, `server/app.mjs:94`, `server/app.mjs:102`, `server/admin.mjs:6`, `server/admin.mjs:22`).
- Supabase tables/functions are service-only, with private Storage. Durable upload tombstones deliberately survive parent deletion and uncertain uploads; CAS/generation/job leases prevent late worker writes from attaching to deleted or replaced state. Database lock ordering and the preexisting scoped concurrency fixes are materially useful safeguards.
- The paid-request meter writes before dispatch, settles returned usage before downstream parsing/storage, distinguishes unknown cost from zero, and prevents automatic repetition after ambiguous paid requests (`server/telemetry.mjs:15`, `server/operations.mjs:21`, `server/worker.mjs:27`). The real provider adapters explicitly require a meter and disable SDK retries.
- Sealing photos enqueues observation independently of questionnaire completion. Final composition uses validated cached observations and deterministic rules, while character generation is a separate job. Reading saved reports does not invoke providers. The server discards model prose and supplies bounded fixed fields to composition.
- The Vercel adapter preserves Supabase business state rather than adding a second job state machine. Recovery is acknowledged before paid work; callbacks process at most one job, use the database semaphore, and retain outbox-only and cleanup-only work. Preview runtime initialization fails closed. The daily-cron fallback after a completely missed initial send is explicitly documented as a degraded availability tradeoff.
- Google provisioning is explicit-project, plan-only until `--apply`, uses additive IAM bindings and never creates private keys. The deployment environment uploader allows runtime keys only and excludes management credentials. The Vercel identity path has fixed STS/impersonation endpoints and does not fall back to ADC. These controls must be preserved during Root's account migration.
- Amplitude properties are filtered server-side, device continuity spans guest login and rotates after logout, and every queried funnel step has the production filter. Candidate analysis totals carry the honestly labeled Auth-check scope. Admin UI uses actual keyboard buttons and its reviewed selection/request gates preserve pending mutation state.
- Public legal copy uses the user-confirmed operator and email, identifies the actual processors and processing paths, distinguishes app deletion from external copies, and explains the joke consent without treating it as a rights waiver. This is factual implementation review, not legal certification.

## Important findings

### I1 — Replacing the last original photo renews old sensitive data past 30 days

**Location:** `server/app.mjs:76`; related retention behavior `server/store.mjs:92` and `public/privacy.html:38`.

The upload mutation resets `a.expiresAt` to the minimum expiry of the *currently attached photos*, without preserving the previous aggregate expiry. Existing answers, note, feedback, consent and cached observation fields remain on the same aggregate. For a hairline-only analysis created and answered on day 0, replacing that photo on day 29 moves the aggregate expiry to day 59. The old questionnaire is still available and retained after day 30. Repeating replacement can continue renewing it. Cleanup deletes the parent based on the renewed aggregate timestamp, so it does not independently enforce the original data's 30-day limit.

**Impact:** Violates the PRD's independent 30-day data retention and the public retention representation. It also bypasses an earlier cache-derived aggregate expiry when replacement recomputes the photo minimum.

**Evidence:** A focused, entirely local HTTP call with MemoryStore and a controlled clock uploaded a replacement photo on day 29. Output was `{"status":201,"newExpiryDay":59,"oldAnswersRetained":true,"checkedAtDay":31}` after invoking cleanup at day 31. The production upload mutation is the same, and production cleanup likewise keys off aggregate `expiresAt`. No provider ran.

**Remedy:** Keep aggregate expiry monotonically non-increasing, taking the existing expiry along with selected-photo and cache limits, or introduce complete per-field expiry tracking. The smaller conservative fix is appropriate here; a genuinely new capture/retention period should use a new analysis and explicitly reconfirmed answers. Add the day-29 replacement regression, including a prior cache-shortened expiry and preservation of immediate expiry denial.

### I2 — Live fixture tests can consume and corrupt another user's queued work

**Locations:** `tests/integration/admin-live.mjs:77`, `tests/integration/supabase-live.mjs:73`, `tests/integration/supabase-live.mjs:101`; global claim at `server/store.mjs:39` and `supabase/migrations/20260912081849_review_upload_and_queue_guards.sql:20`.

The real Supabase tests inject fixture providers but call `runOnce` with the shared production store. `claim_job` selects global pending/running candidates by age; it has no run-owned analysis filter. If another user's pending job precedes the fixture job, the test consumes that job and writes fixture observation/character output into the other user's ordinary, nondemo analysis. A later assertion failing does not undo that write. The deployed worker can also consume the fixture jobs concurrently, defeating the scripts' promise of no paid calls. Separately, `supabase-live` invokes global `store.cleanup()`, which acts on every due/deleted analysis and pending account deletion, not solely this test's IDs.

**Impact:** These explicit integration scripts are unsafe to reuse once the assigned project has live activity. Their comments and operations instructions promise run-owned mutations, which the execution path does not enforce. There is no evidence that an actual user was affected during the earlier empty-project setup.

**Remedy:** Execute these fixture-provider suites only in a genuinely isolated integration database/runtime, or implement a durable fixture namespace that both the normal worker and the fixture worker respect, with atomic run-owned claim selection. Do not merely inspect an empty queue before running; that races with incoming work. Replace global cleanup with cleanup of the test's tracked IDs. Keep the separately guarded real-provider smoke distinct. Add a focused test with an older unrelated pending job to prove it stays untouched, and establish that production workers cannot pick fixture jobs.

### I3 — A held latest score is converted into a false improvement in the diary

**Locations:** `public/app-core.js:50` and `public/app.js:478`.

`comparableRecords` requires the prior record's score to be finite but does not validate `current.score`. The domain intentionally sets `score:null` for atypical patterns or symptom holds. With a latest held record and a prior same-scope/version score of 40, the diary renders a comparison and computes `null - 40`, displaying `-40%p` after the user confirms similar conditions.

**Impact:** Presents a fabricated numeric improvement for the exact branch that must withhold a numeric judgment. The nearby disclaimer does not make the calculation valid.

**Evidence:** A focused invocation of the actual helper returned one comparable record for a null-scored current record; the exact rendering arithmetic produced `-40`.

**Remedy:** Require finite scores on both current and prior records before offering any delta. Show the held state without arithmetic. Add both latest-held and prior-held regressions and preserve the valid same-scope/version comparison behavior.

### I4 — Late service responses can display one record while actions target another

**Location:** `public/app.js:333`; related ungated continuations at `public/app.js:397` and `public/app.js:418`, actions at `public/app.js:512` and `public/app.js:600`.

`loadResult` sets shared `state.analysisId` before awaiting its GET and accepts the response without a request/selection generation check. A user can open record A, navigate Back and open B while A is loading. If A completes after B, its report renders while `state.analysisId` remains B. `renderReport` does not repair that association. Share preparation, note/retry/delete handlers consult the shared ID, so the visible A report can carry actions against B. In-flight media refresh and share preparation also assign results without checking the captured analysis/view; simply clearing timers does not invalidate an already running request.

**Impact:** A user can share the wrong result or delete/edit a different saved record from the one visible. Server ownership authorization does not prevent this same-owner wrong-target error.

**Evidence:** A focused VM execution of the unchanged `loadResult` function with deferred A/B GETs, resolving B then A, produced `{"visibleReport":"A","actionAnalysisId":"B"}`. Dependencies were stubbed only to observe rendering; no browser/remote provider verification is claimed.

**Remedy:** Introduce request/selection generations for the ordinary service, similar to the existing admin controller, and invalidate them on every navigation/logout/deletion. Before applying successes, errors, media URLs or share snapshots, verify the captured ID and view token. Capture mutation IDs when opening confirmation or starting a save rather than rereading mutable state after awaits. Add controller-wiring regressions for A→B out-of-order loads, stale refresh/share completion and stale errors.

## Minor findings

### M1 — Expand the critical operational control flow into reviewable blocks

**Locations:** `server/telemetry.mjs:15`, `server/operations.mjs:15`, `server/operations.mjs:16`, `server/amplitude.mjs:14`, `server/admin.mjs:22`.

These lines contain whole multi-branch transactions or async workflows, including retry-safety state, Auth filtering, pricing settlement and security rechecks. The issue is not a blanket preference for formatting: the relationships between dispatch, response settlement, retry classification and authorization are difficult to patch or review in the current single-line form. These are precisely the paths likely to need focused operational fixes.

**Remedy:** Expand these specific functions into conventional blocks with named intermediate values and brief comments for the non-obvious invariants. Preserve behavior and use the existing focused suites. Avoid unrelated reformatting of the full repository. This carries forward the Task4 deferred readability note as Minor.

### M2 — Production maintenance composition still lacks direct branching coverage

**Locations:** `tests/vercel/runtime.test.mjs:23`, `server/runtime-maintenance.mjs:10`, `server/runtime-maintenance.mjs:29`.

The deletion test takes the MemoryStore early branch, so it does not exercise the production 25-pointer parent-retention decision or account retry ordering. Existing SQL tests and upload-race tests cover constituent pieces; the supplied real deployment cleanup covers a small fixture, not a full pointer batch.

**Remedy:** Add focused fake-client composition tests proving: a full 25-pointer batch retains its parent; a later short batch deletes the parent while uncertain transfer recovery remains durable; `retry_at` is persisted before an external Auth deletion throws. This is a narrow confidence gap, not a demonstrated runtime bug, and retains Task6's Minor severity.

### M3 — The file chooser advertises HEIC that preprocessing always rejects

**Locations:** `public/app.js:136`, `public/photo-upload.mjs:7`.

The capture help and file accept list advertise HEIC/HEIF, but `preparePhoto` rejects every MIME type except JPEG/PNG/WebP before attempting a decode. Choosing an actual `image/heic` file therefore always fails even on a browser capable of decoding it. The error is safely handled and suggests conversion, but the advertised support is misleading.

**Remedy:** Align the chooser/help with the verified browser support, or support and test HEIC decoding when available while retaining a clear conversion fallback. Do not claim general HEIC support from the accept attribute or from server MIME validation alone.

## Cross-cutting assessment and evidence limits

- **PRD/design:** The service retains the approved prototype as a separate reference and implements the ordinary flows in `public/` and `server/`. The first-photo/seal/answers split, teaser gating, deterministic observation-based scoring, 35-year tone boundary, stored character job and admin extension match the intended structure. The retention and held-comparison exceptions above are material deviations. This review does not replace the already recorded mobile/visual checks or claim clinical validity from synthetic fixtures.
- **Legal copy:** Operator/contact and described suppliers match the inspected configuration. OpenAI receives a fictional-character prompt rather than source photos/answers; Vertex receives normalized photos; composition is local; queue messages contain only wake metadata; telemetry excludes the stated sensitive fields. External-copy caveats are appropriately separated. I1 must be corrected to make retention true. No legal-compliance certification or invented company/address/contract detail is provided.
- **Root scripts:** The Supabase wrapper injects the repository-local token, blocks login/logout and credential-bearing debug output, masks known secrets and leaves global login state alone. Google IAM scripts require explicit target/apply and preserve other bindings. Provider and deployed-smoke cleanup is scoped to tracked fixture IDs. The two general live fixture suites have the I2 exception. Vercel scripts currently encode the old selected owner/project; Root's user-directed migration is pending and must update those identities, environment uploads and trust claims coherently.
- **Telemetry:** The event outbox has stable IDs, leases, bounded attempts and server properties. Chart source grouping uses event `utm_source`; UTC date selection and unknown project timezone are honestly identified, separately from KST operations. A successful share SDK attempt is not recorded as delivered messaging. `SERVICE_ENVIRONMENT` remains attribution only and cannot establish deployment/account isolation.
- **Runtime:** Recorded evidence establishes the earlier deployment's Linux build, Node 24/icn1 functions, public queue denial, cron denial, real WIF-backed Vertex work before answers, telemetry delivery and immediate/physical fixture cleanup. The authored drawing reached `retake`; it did not create a completed ordinary report/character via that deployed flow. Earlier OpenAI success is separate provider/storage evidence. No inference is made that actual OAuth, verified operator UUID, all image branches, final destination account deployment or every deferred recovery wake has passed.
- **Tests:** The task reports record 119 passing full-suite tests followed by focused amendments bringing the current set to 120; earlier admin/server/SQL/browser and external evidence are accepted within their stated scope. Unchanged suites were not rerun. This review ran only the three focused local reproductions described under I1/I3/I4, plus a filename-only credential-pattern scan of the review packages and source locations, which found no matching credential values. It did not read private configuration.

## Recommended completion sequence

1. Correct I1–I4 with targeted regressions. Keep tests off populated shared queues until I2 is addressed.
2. Add the bounded production maintenance coverage and selectively expand the high-risk control flow. Align the HEIC claim with actual input handling.
3. Complete Root's Vercel account migration using the user-specified identity, retaining the existing Supabase target and dedicated Google runtime identity. Review the new exact team/project trust binding and runtime environment allowlist before destination verification.
4. Consolidate operation documentation into a current status summary with historical milestones clearly marked. In particular, `docs/operations/vercel-setup.md` still contains earlier pending/old-domain statements despite later successful smoke evidence; final account migration makes a single current summary especially necessary.
5. Record remaining real OAuth/admin/share-selection and destination deployment evidence separately. Do not rerun paid checks merely because fixture tests passed or because the account changed; obtain the necessary concrete destination evidence within Root's authorized test budget.

**Final verdict: Ready with fixes for the implementation gate; final release readiness remains pending the four Important corrections and the explicitly outstanding external/account work.**
