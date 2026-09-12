# Final implementation fix report

Date: 2026-09-12. Baseline: `final-review-snapshot.json` and `final-review.md`. This was the single authorized implementation wave. No Git initialization/commit, subagent, private credential read, remote mutation, deployment, paid request, or shared fixture-provider integration run was performed by this worker. Approved `docs/designs/` and Root-owned account/config/status work were preserved.

## Finding disposition

| Finding | Status | Change and evidence |
| --- | --- | --- |
| I1 retention renewal | ADDRESSED | Photo replacement takes the minimum of the existing aggregate expiry and attached photo expiries. The day-29 replacement regression retains old answers without extending their deadline; covers a prior cache-shortened deadline, exact-deadline HTTP denial before cleanup, and physical aggregate removal afterward. |
| I2 unsafe shared fixture execution | ADDRESSED | Both fixture-provider integration entrypoints now reject cloud/default-local/production targets before client creation. Only the distinct `127.0.0.1:55431` local project and its read-only database marker are accepted before mutations. A local-only SQL override rejects normal `claim_job`; its separate fixture claim atomically filters tracked analysis IDs before locks. No production namespace or production migration was added. Global fixture cleanup throws; cleanup uses only tracked IDs. Focused boundary tests pass. The local Supabase integration script additionally creates an older job excluded from the worker's tracked claim IDs, asserts its analysis/status/attempts remain untouched, and verifies ordinary worker claim denial. The new local-only SQL was subsequently executed transactionally against the authorized `hair_sql_verify` PostgreSQL harness; normal-worker denial and preservation of an older excluded job passed. The full local Supabase network/Auth environment was not run. |
| I3 held-score arithmetic | ADDRESSED | `comparableRecords` requires both current and prior finite scores. Held latest/prior regressions pass; valid same-scope/version comparisons still work. Diary retains the existing em-dash held display with no delta card. |
| I4 service response races | ADDRESSED | View generations, captured IDs, and route checks gate result/records loads, polling, media, share preparation, notes, character retry, feedback, capture/answers, boot, and clipboard/dialog continuations. Navigation, logout/account deletion, record deletion, and share revocation invalidate earlier work. Confirmations capture the target ID when opened and are cancelled by navigation. Note mutation IDs are captured at save start; navigation waits for that save under its own view token. Actual `public/app.js` VM controller wiring is exercised with deferred requests and real click handlers; tests cover A→B out-of-order success/error, stale media success/error, stale share success, stale notes/retries/feedback, logout, deletion, records navigation, boot navigation, confirmation targeting, and share-revocation media resumption. The VM replaces only automatic boot with a test export and supplies DOM/network adapters; it does not test a disconnected gate helper or claim real browser/provider verification. |
| M1 operational readability | ADDRESSED | Expanded `requestMeter`, `Operations.listUsers/list`, Amplitude query/analytics composition, and admin media authorization into conventional blocks with named values and comments explaining paid-call settlement and post-fetch ownership invariants. Existing admin/analytics/meter suites pass with behavior preserved. |
| M2 production maintenance coverage | ADDRESSED | Fake Supabase-client composition tests use the production `SupabaseStore` and `maintainRuntime`. A full 25-pointer batch preserves the parent; a later short batch deletes it while a pending transfer tombstone removes a late commit and survives. A thrown external Auth delete occurs only after persisted `retry_at`; auth_deleted remains false. |
| M3 unsupported HEIC advertising | ADDRESSED | Both chooser accept attributes and capture help list JPEG/PNG/WebP only. Actual controller markup assertion plus existing preprocessing tests pass. No HEIC support is claimed. |
| Correct Vercel account boundary | ADDRESSED | Shared public target constants contain exactly the brief's new user/team/project/domain. `vercel-account.mjs` fixes repository auth directory/scope/cwd, removes inherited VERCEL identity controls, checks local link and actual user/team/project readbacks, hides CLI output on failure, and rejects login/logout/token/scope/config/cwd/project/name overrides and positional deployment paths. Environment uploads reuse the boundary, including verification before local secret generation and before mutations. WIF helpers use the new exact issuer/subject/team ID while retaining the strict existing-provider mismatch guard and fixed Google identity. |

## Changed files

- `.gitignore`, `AGENTS.md`
- `public/app.js`, `public/app-core.js`
- `server/app.mjs`, `server/telemetry.mjs`, `server/operations.mjs`, `server/amplitude.mjs`, `server/admin.mjs`
- `scripts/vercel-account.mjs` (new), `scripts/vercel-env.mjs`, `scripts/vercel-vertex-identity.mjs`
- `tests/frontend/app-core.test.cjs`, `tests/frontend/service-controller.test.cjs` (new)
- `tests/server/app.test.mjs`, `tests/server/integration-boundary.test.mjs` (new)
- `tests/vercel/account.test.mjs` (new), `tests/vercel/maintenance.test.mjs` (new)
- `tests/integration/supabase-live.mjs`, `tests/integration/admin-live.mjs`, `tests/integration/local-boundary.mjs` (new), `tests/integration/local-only.sql` (new), `tests/integration/local-boundary-check.sql` (new), `tests/integration/prepare-local-runtime.mjs` (new)
- `docs/operations/service-setup.md`, this report

## Commands and results

1. Six targeted I1/I3/I4 regressions were run against the baseline and failed with the expected retention, comparison, late response, retry timer and confirmation-target assertions. After the core fixes, all six passed.
2. `node --test tests/server/integration-boundary.test.mjs`: 3 passed. Tests cover pre-mutation target rejection, tracked fixture claim arguments/older unrelated pending job preservation, and the local-only SQL normal-worker boundary.
3. `node --test tests/vercel/account.test.mjs`: 3 passed, fake CLI only. Added explicit project/positional deploy and env/build project override cases during self-review.
4. `node --test tests/vercel/maintenance.test.mjs tests/admin/*.test.mjs`: 32 passed. This covers M1 preserved behavior and both production M2 compositions.
5. `node --test tests/frontend/*.test.cjs tests/vercel/account.test.mjs`: 23 passed before the final two self-review regressions.
6. Initial combined `npm test`: 138 passed, 0 failed. Self-review then identified boot navigation and resuming media after share revocation as additional I4 branches. Added two actual-controller regressions, corrected those branches, and `node --test tests/frontend/*.test.cjs` passed all 22. The pre-fix boot regression exposed the missing gate by leaving a now-stale session request pending; that bounded red run was stopped after approximately22 seconds. Final combined result is recorded below.
7. `node --check public/app.js`, `node --check tests/integration/supabase-live.mjs`, `node --check tests/integration/admin-live.mjs`: passed.
8. `node scripts/vercel-vertex-identity.mjs --project=gen-lang-client-0311522474`: plan-only output showed exact issuer `https://oidc.vercel.com/0minseouls-projects`, subject `owner:0minseouls-projects:project:hair-loss-diagnostic:environment:production`, new team ID, unchanged project ID, and unchanged dedicated Google service account. No cloud call occurs in plan mode.

## Current invocation guidance for Root

- Ordinary scoped CLI: `node scripts/vercel-account.mjs deploy --prod --yes` (or supported read/build/env commands). Fixed CLI controls are `--global-config .vercel/account --scope 0minseouls-projects`; the helper resolves the repository cwd independently of the caller's directory.
- Runtime environment helper: `node scripts/vercel-env.mjs --project=prj_p18qAtA4P5N0iGsJkGE28ldt3VW7` is plan-only; add the existing `--apply`, `--with-app-url`, or `--integration` flags only for the separately authorized operation. The public app URL must match the canonical target exactly.
- Generic helper deliberately rejects `--local-config`. Root's separately reviewed one-deployment WIF build-token verification may call `createVercelBoundary().verify()` and then the explicit repository-scoped CLI invocation with its fixed one-time configuration. This does not weaken the reusable boundary. Root owns the review/deployment and `docs/operations/vercel-setup.md` update.
- New safe fixture invocation is documented in `docs/operations/service-setup.md`: prepare `tests/integration/.local-runtime`, start/reset only that local workdir, and run both scripts with `.env.integration.local --local-fixtures`. The generated local workdir and local env files are ignored. The local override SQL must never be copied to production migrations. Earlier cloud integration success remains historical.

## Self-review and remaining concerns

Reviewed the owned-file diff against the supplied snapshot, including retention minima, captured mutation identity, old request invalidation, local-only SQL placement, runtime/account isolation and credential exclusion. Existing `.vercelignore` already excludes `.vercel/`, env files, tests and helper scripts from source packages; no browser config or approved design changes were needed. No production database migration or provider behavior change was introduced.

Root separately reported a successful actual read-only `createVercelBoundary().verify()` on the transferred project, confirming CLI response shapes and exact current user/team/project. This is Root-provided external evidence, separate from this worker's fake-CLI tests. Root's transfer/WIF/Kakao and destination deployment evidence remains Root-owned.

Remaining verification limits: the new full local Supabase network/Auth integration was not run (its SQL boundary was executed and passed as recorded below), real Kakao OAuth and friend selection were not tested here, and no destination deployment, paid AI or live share delivery was claimed. The newly authored isolated integration scenario is ready to execute under the documented local setup. Clinical validity and legal certification are outside these regression tests.

Final combined verification after the two concrete self-review amendments: **`npm test` —140 passed, 0 failed, 0 skipped** (approximately1.25 seconds). Before that successful run, the same existing server retry/cap test reported `UND_ERR_SOCKET: other side closed` on its first loopback HTTP create request in one combined run (139/140 passed) and in a targeted rerun. A subsequent full run passed all140 without source changes. This is an observed intermittent local test transport failure; its root cause was not established, and no cloud/provider request was retried. Final output is `/tmp/hair-final-suite-confirmed.log`. Further unchanged runs were stopped after the successful combined verification.


## Requested local SQL verification before scoped review

Root explicitly authorized the repository-owned Docker PostgreSQL harness `hair_sql_verify` for this narrow verification. `docker inspect hair_sql_verify --format '{{.Config.Image}} {{.State.Running}}'` confirmed `public.ecr.aws/supabase/postgres:17.6.1.141 true`. No other container was accessed.

Prepared `/tmp/hair-local-boundary-check.sql` by concatenating `BEGIN;`, the exact existing `tests/integration/local-only.sql`, the reproducible assertions in `tests/integration/local-boundary-check.sql`, and `ROLLBACK;`. Executed:

```sh
docker exec -i hair_sql_verify psql -v ON_ERROR_STOP=1 -U supabase_admin -d postgres < /tmp/hair-local-boundary-check.sql
```

Exit0. Output included `BEGIN`, successful function creation/grants, both PASS notices, and `ROLLBACK`:

- `PASS: real SQL normal-worker denial, empty-run denial, run-owned atomic claim, active-lease exclusion and older unrelated job/document preservation`
- `PASS: fixture RPCs remain service-role only`

The assertions run as `service_role`. They enqueue an older excluded job and a newer allowed fixture through the actual `save_analysis` function, verify that normal `claim_job` raises the exact denial without changing either job, claim only the tracked fixture, reject a duplicate active lease, and compare the excluded job's pending status, zero attempts and unchanged aggregate document. A separate role-privilege assertion denies anonymous/authenticated fixture RPC access.

Post-rollback readback returned `t|t|t`: `fixture_runtime_identity()` and `claim_fixture_job(uuid[])` do not exist in the harness, and its original `claim_job()` does not contain the local-only denial. All local functions and synthetic rows were rolled back. This is actual PostgreSQL execution evidence, not a text/fake-client assertion; it does not claim Supabase Auth/Storage network or cloud verification. No implementation change was needed after the SQL test.


## Narrow scoped-review correction: Vercel argument terminator

Root recorded an explicit ruling authorizing this single additional account-isolation correction. Before edits, captured `scripts/vercel-account.mjs` and `tests/vercel/account.test.mjs` in `vercel-terminator-fix-snapshot.json`; the two-file additional diff is `vercel-terminator-fix.diff`.

The reviewer showed that `env ls --` made the appended repository identity flags positional. Fixed `run()` to reject a bare `--` for every command before `verify()` or `invoke()`. Kept the already verified flag ordering: the early universal rejection prevents the parser terminator while preserving the established invocation shape. Added a regression for all seven allowed commands (`env ls`, `build`, `inspect`, `ls`, `list`, `pull`, `deploy`), both a trailing terminator and a terminator followed by an attempted scope override, asserting zero CLI calls.

Commands/results:

- Pre-fix `node --test --test-name-pattern='bare argument terminator' tests/vercel/account.test.mjs`: expected failure, missing expected exception for the formerly accepted argument list.
- Post-fix `node --test tests/vercel/account.test.mjs`: **4 passed, 0 failed**.
- `node /tmp/hair-vercel-terminator-parser-check.mjs`: **PASS** using the installed Vercel `parseArguments` export from `dist/chunks/chunk-XQUJUKTN.js`. For every allowed command, the old terminator-containing argv hid both global-config/scope, the fixed boundary rejected it before any CLI invocation, and the valid argv still parsed both exact repository controls. This imported only the installed parser, without cloud CLI calls or credential reads. The installed package emitted its existing `punycode` deprecation warning.

No broader suite, deployment, provider request, or cloud mutation was repeated for this bounded correction.
