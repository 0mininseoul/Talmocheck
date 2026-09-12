# Task6 implementation report

Status: implementation complete locally and ready for independent review. No actual Supabase cloud mutation, Vercel deployment, queue send, paid AI request, OAuth flow or Amplitude service request was performed by this worker. Root owns those checks. No credentials or `.env.local` were read and no Git repository was created.

## Implementation and files

- `api/app.mjs`, `api/runtime-queue.mjs`, `api/runtime-cron.mjs`: Node24 Express adapter, official private Node queue callback and authenticated daily cron producer.
- `server/runtime-policy.mjs`, `server/vercel-runtime.mjs`: production-only runtime initialization, trusted platform canonical-origin fallback, strict platform IP handling, constant-time cron authorization and shared initialized runtime.
- `server/dispatch.mjs`: fixed icn1 producer/consumer, bounded two-attempt mutation wake, pre-processing recovery wake, one existing worker job per callback, delayed outbox/lease continuation, empty-work termination and an exclusive DB semaphore with owner-CAS release.
- `server/runtime-maintenance.mjs`: bounded physical deletion, persistent upload tombstones, retrying account deletion and metadata pruning. Existing local worker cleanup/start behavior is untouched.
- `server/app.mjs`: injectable awaited response wake integration for committed mutations and login analytics, without converting queue failures into client mutation retries. Rejected4xx requests without recorded effects do not generate wakes. Vercel IP caps use the documented platform-overwritten header; local behavior remains socket-based.
- `server/store.mjs`: Vercel-only15s Supabase fetch timeout. No change to job claim/finish, generation/CAS, object normalization or ledger semantics.
- `server/vertex-auth.mjs`: Google ExternalAccountClient with custom-audience Vercel OIDC supplier, fixed STS and dedicated-service-account impersonation endpoints. Production Vercel fails closed for wrong/missing identity configuration and cannot fall back to ADC. Existing local impersonation remains.
- `server/config.mjs`, `server/telemetry.mjs`: deployment isolation and a server-only SERVICE_ENVIRONMENT metrics label. The same existing analyticsEnvironment function drives both event properties and Vertex attribution labels. A client cannot change it.
- `public/photo-upload.mjs`, minimal `public/app.js` integration: orientation-aware source decoding, no-crop downscale to <=1600px, at most3 independent WebP candidates, <=750000byte output,10MB source acceptance, stale selection and resource cleanup, unsupported-format errors. Existing server validation and normalization remain authoritative.
- `supabase/migrations/20260912130000_vercel_runtime.sql`: service-only semaphore, account retry timestamp, runtime indexes, earliest-work lookup, due-transfer selection, bounded prune. No existing deployed migration file changed and no second business state machine introduced.
- `vercel.json`, `.vercelignore`, `server/build-vercel.mjs`: explicit three-function packaging/trigger/cron rules, public-only static output, global security headers, allowlisted deployment inputs, required approved policy/assets and native dependency check.
- `package.json`, `package-lock.json`, `.env.example`: pinned @vercel/queue0.5.1 and @vercel/oidc3.8.7, Node24 engine, build command/test inclusion and placeholder-only environment interface.
- `tests/vercel/runtime.test.mjs`, `http.test.mjs`, `upload.test.mjs`, `database-check.sql`: behavioral runtime, mutation/wake, preprocessing and local SQL checks.
- `server/README.md`, `docs/operations/vercel-runtime.md`: runtime/recovery contract, exact configuration and source deployment sequence.

Approved `docs/designs/`, admin UI, Root-owned cloud scripts, PRD and integration smoke script were preserved. Only the approved character policy is packaged from the design directory.

## Architecture decisions confirmed with Root

Existing durable jobs, events and cleanup tombstones are the recovery authority. Queue send failure does not require a separate dispatch outbox. Two bounded send attempts fail softly after a committed HTTP mutation; the authenticated daily cron is the degraded final recovery path. The worst case for a completely missed first wake during an outage is waiting until the next daily cron. Ordinary seal/answers/events dispatch immediately; no active browser is required.

Before due work, a callback must successfully send a 330s recovery wake. It cannot make a paid call if that send fails. Callback processing is protected by a 310s DB semaphore, beyond the300s Vercel runtime maximum, with token-CAS release. Existing240s job leases and ledger retry protections remain authoritative. Contending callbacks reschedule without consuming a job attempt. Empty callbacks stop; future-only work receives a delayed wake without a worker attempt. Pending cleanup tombstones are meaningful future work and retry hourly until known settlement.

The published trigger schema does not expose push maxConcurrency. Rather than invent a platform field, the semaphore bounds actual paid/maintenance processing at 1. All sends use the same explicitly constructed icn1 QueueClient; continuation options also carry icn1. Queue payloads contain only version and wake type. The official handleNodeCallback is used without a custom HTTP-to-Fetch adapter.

## Commands and results

1. Read AGENTS.md, Task6 brief and `vercel:vercel-queues` skill; consulted official quickstart, SDK, queue pricing/limits, icn1 pricing, Node/Express integration, function limits, cron plans, system environment variables, GCP OIDC and request-header documentation. Current official7day TTL overrides the skill's stale24h maximum.
2. `npm view @vercel/queue version` returned 0.5.1; `npm view @vercel/oidc version` returned 3.8.7. `npm install --save-exact @vercel/queue@0.5.1 @vercel/oidc@3.8.7` and final package-lock update succeeded; npm reported 0 vulnerabilities. Installed declarations confirmed Node callback, region enum, send options, supplier and custom-audience APIs.
3. `node --test tests/vercel/runtime.test.mjs`:14/14 passed while iterating.
4. `node --test tests/vercel/*.test.mjs tests/server/upload-race.test.mjs tests/admin/meter.test.mjs`:37/37 passed, including ambiguous paid outcomes and tombstone races.
5. `npm test`: whole existing plus new suite 119/119 passed once,0 skipped. Afterward, only focused amendments were run: `node --test tests/vercel/http.test.mjs`2/2 passed after adding stronger stored-byte, character continuation/retry, admin/account wake and rejected-request assertions; `node --test tests/vercel/upload.test.mjs`4/4 passed after tightening output to decimal750000bytes. No broad rerun was needed for those amendments. The resulting suite now contains120 tests.
6. `npm run build:vercel`: passed both initial and final offline entrypoint/assets/native Sharp checks. No environment or provider initialization occurred.
7. Local SQL only: `docker exec -i hair_sql_verify psql -1 -v ON_ERROR_STOP=1 -U supabase_admin -d postgres < supabase/migrations/20260912130000_vercel_runtime.sql` succeeded. First attempt discovered that the pre-existing local harness had base/admin migrations but lacked Task2's storage_transfers migration. The partially created Task6 table/column were removed locally, unchanged Task2 migration20260912081849 was applied to this repository-owned fixture container, then Task6 applied transactionally. No remote or other local Supabase container was touched.
8. `docker exec -i hair_sql_verify psql -v ON_ERROR_STOP=1 -U supabase_admin -d postgres < tests/vercel/database-check.sql`: passed. Fixtures roll back. Checks cover denied public/authenticated privileges, exclusive lease/reclaim/stale release, outbox-only delay, disabled-analytics stop, persistent tombstone backoff,100-row pruning with continuation and final stop.
9. Downloaded the official `https://openapi.vercel.sh/vercel.json` schema and validated configuration with the installed CLI's Ajv: `valid:true`, no errors. An initial tooling mismatch with its draft04 metadata was corrected by omitting only `$schema` before validation; no application schema rule was removed.
10. Installed Vercel CLI54.7.1's `@vercel/nft` traced 790 dependencies from the three handlers; approved policy was present and there were no env/test/integration report files. Expected optional warnings were absent nonhost Sharp binaries and optional OpenTelemetry API.
11. Actual installed `@vercel/node5.8.9` builder invoked locally for each handler using an explicit allowlist of source FileFsRefs and isolated temporary work directories. All3 produced `nodejs24.x` lambdas with 815 packaged files, approved policy and OG assets, native Sharp, and zero env/tests/reports. Successful directories:
    - `/var/folders/t_/clry383d2qg1dm9x9tv8wrm40000gn/T/hair-vercel-build-I5UbLG` (app)
    - `/var/folders/t_/clry383d2qg1dm9x9tv8wrm40000gn/T/hair-vercel-build-WMEYYC` (queue)
    - `/var/folders/t_/clry383d2qg1dm9x9tv8wrm40000gn/T/hair-vercel-build-EGVJUb` (cron)
    The first harness mistakenly used the same temporary directory for file sources and build destination; the builder truncated its temporary inputs and failed. It was discarded and replaced with separate source references/build destinations. Repository files were unaffected. Successful builds used registry dependency installation only and no linked-project credentials.

The Node preprocessing test uses injected decode/canvas interfaces with Sharp to create an actual orientation-tagged, padded10MB image, encodes a valid bounded image, checks aspect ratio/resource cleanup, then exercises the unchanged server normalizer and multipart size. Browser-native decoder/Canvas behavior still requires Root's browser/device smoke; it is not claimed from this test.

## Self-review

Confirmed the worker is never started as an infinite loop in functions, no queue call is made in local tests/builds, and nothing bypasses begin-request persistence, ambiguous/noPaidRetry, job lease, generation/CAS or global cap. Pre-send rejection cannot reach paid processing. Successful/partially committed responses cannot be replaced by queue failure. Character creation, answer arrival, allowed retry, deletion and standalone analytics all have wake coverage.

Fixed a continuation deduplication hazard during self-review: short continuations now use fresh keys so character work completing in the same30s bucket as the incoming analysis wake cannot disappear through deduplication. Longer recovery wakes coalesce only by future due bucket. Future-only callbacks do not pre-arm an unnecessary recovery timer or attempt a job. Empty cron/recovery callbacks stop. Rejected client requests do not automatically generate queue wakes.

Reviewed cleanup pointer-batch behavior: an analysis is retained when either pointer batch is full, and pending upload tombstones survive physical delete and parent removal. Lease release is owner-CAS. Service-role-only grants/indexes and local SQL assertions preserve least privilege. All function configurations explicitly repeat required asset inclusion rather than depending on undocumented glob merge behavior. Static headers preserve browser protections.

Reviewed metrics isolation: SERVICE_ENVIRONMENT is only an attribution label; Vercel deployment environment and DEMO guards decide runtime access independently. Preview cannot drain production jobs or analytics through this code. Client event properties cannot override the server label. Canonical APP_URL never reads Host headers; IP limiting trusts only the documented platform-overwritten client IP field in Vercel.

## Exact deployment sequence and remaining platform checks

The complete environment table and operational details are in `docs/operations/vercel-runtime.md`. Root should:

1. Review/apply only the new migration using the repository-scoped Supabase wrapper after reading and verifying the assigned target. The local SQL fixture result does not prove remote installation.
2. Keep production-only secrets/WIF/OIDC configuration already provisioned, plus SERVICE_ENVIRONMENT=integration. Either set verified APP_URL explicitly or let the first production deployment use the documented VERCEL_PROJECT_PRODUCTION_URL fallback. Preview remains closed.
3. Run `npm ci`, `npm run build:vercel`, then **source-deploy** `vercel deploy --prod --yes --scope ascentums-projects` using the existing linked project. Do not use `--prebuilt` from this Mac; successful local bundles contain Darwin Sharp. Vercel's Linux build must install the lockfile's Linux-native optional dependencies. No Linux build or deployment was claimed here.
4. Read the actual deployed alias, set explicit APP_URL, update authorized Supabase/Kakao redirect configuration and deploy again if configuration changed. Preserve existing provider/session/share settings.
5. Verify deployed route matching, queue trigger privacy, actual region/delivery, cron authorization and queue/WIF/service-account authentication with Root's guarded smoke. Inspect actual Linux native packaging. Real OAuth/admin/share/browser preprocessing, paid-ledger/outbox/cleanup checks remain Root-owned.
6. Change SERVICE_ENVIRONMENT to production and deploy final source after integration verification. Queue callbacks remain pinned to their sender deployment; daily reconciliation from the new deployment discovers the same durable Supabase work.

No unresolved local code/test blocker remains. Platform unknowns are actual trigger routing/privacy, deployment alias/runtime fallback, Linux packaging, WIF claims/token exchange and real delivery behavior; local builder/fixtures cannot establish these. Push concurrency configuration remains undocumented, and the implementation intentionally uses the reviewed DB semaphore. Queue outages can defer missed first wakes to daily reconciliation as explicitly accepted by Root.

## Root browser verification received before handoff

Root independently reported a real CUA browser check against an isolated localhost MemoryStore with no worker: a 6,492,756byte synthetic 1800x1200 PNG became553,116byte multipart, returned201, and stored503,416byte WebP1280x853. The flow advanced to optional crown without browser errors; Root did not seal or invoke AI and removed its temporary process/file/tab. Evidence: `docs/superpowers/reports/large-upload-fixture.json`. This verifies the browser preprocessing path locally, not live Vercel/AI/OAuth behavior.

## Rollout fix round1 — actual CLI source selection

Root's first source deployment failed before runtime: cloud downloaded only3 deployment files, then rejected `api/app.mjs` because it was absent. Failed deployment: `https://hair-loss-diagnostic-e5rayywo8-ascentums-projects.vercel.app`. No runtime or paid call occurred. The earlier manually selected Node-builder inputs proved function bundling but did **not** prove the actual CLI upload selection; that gap caused this failure.

The installed Vercel CLI54.7.1 bundles `@vercel/client` in `dist/chunks/chunk-GIJMTTDG.js`. Its exported `require_dist()` exposes the actual `buildFileTree` and `getVercelIgnore` functions used by source deployment. I invoked those directly, offline, without the deployment API, authentication setup, file hashing or upload. The walker calls `ig.ignores(relativeDirectoryName)` on bare directory paths before descending. With the previous blanket `*` plus `!api/`, it reported `ig.ignores('api')===true` but `ig.ignores('api/')===false`; server/public/docs were also ignored as bare directories. The selected file list was exactly `package-lock.json`, `package.json`, `vercel.json`, reproducing Root's3-file cloud log.

Minimal production change: removed the trailing slash from six directory negations in `.vercelignore`: `!api`, `!server`, `!server/assets`, `!public`, `!docs`, `!docs/designs`. File patterns and all exclusions remain unchanged. The same actual CLI walker now selects52 files, including all3 configured API entrypoints, all required server modules/OG assets, every public file including nested brand/font assets and only `docs/designs/character-policy.js` from docs. Environment files, tests, scripts, reports, prototype galleries, arbitrary private configuration and `.vercel` remain excluded.

Added reproducible offline proof `tests/vercel/source-selection.mjs`. It uses the installed CLI's actual selection functions, asserts every configured function is selected, checks every public file and runtime module, verifies bare directory traversal, checks the selected list for forbidden paths, and tests negative private-path probes without reading those files. It is a manual packaging check rather than a normal unit test because it intentionally requires the verified global CLI54.7.1; a different CLI version requires rechecking bundled exports. It does not replace selection with an independent handpicked allowlist.

Commands/results:

- `node tests/vercel/source-selection.mjs > tests/vercel/source-selection-proof.json`: passed.52 actual selected files; all six bare directories included; all configured functions/assets included; private probes excluded. The JSON evidence contains only file names/checks, no contents or credentials.
- `npm run build:vercel`: passed after the ignore fix; all entrypoints/policy/assets/native Sharp resolve with no external calls.
- No full test rerun was needed because runtime/application code did not change. No cloud/redeployment/credentials operation was performed by this worker, and no SQL migration was changed. Root has separately reported successful reviewed remote migration installation and explicit canonical APP_URL/OAuth redirect setup.

Files changed in this fix round: `.vercelignore`, `tests/vercel/source-selection.mjs`, `tests/vercel/source-selection-proof.json`, and this report appendix. Root can now repeat the source deploy; actual cloud build/trigger/runtime verification remains outstanding.
