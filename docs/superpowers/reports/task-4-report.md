# Task4 report — DONE_WITH_CONCERNS

Implemented admin data APIs, durable AI request/cost records, durable Amplitude transport and fixed Dashboard queries, and optional dedicated Vertex impersonation. All work is local and fixture-tested. Root owns independent review, remote migration, real Auth/Storage/Amplitude/AI validation, IAM setup, and deployment. No `.env.local`/ADC credentials read, paid provider call, cloud mutation, email, browser, subagent, or Git operation was performed.

## Changed files

New: `server/admin.mjs`, `server/operations.mjs`, `server/telemetry.mjs`, `server/amplitude.mjs`, `server/vertex-auth.mjs`; `supabase/migrations/20260912091718_admin_operations.sql`; `tests/admin/admin.test.mjs`, `tests/admin/meter.test.mjs`, `tests/admin/amplitude.test.mjs`, `tests/admin/database-check.sql`; this report.

Changed: `server/app.mjs`, `server/config.mjs`, `server/store.mjs`, `server/worker.mjs`, `server/providers.mjs`, `server/character-image.mjs`, `server/README.md`, `.env.example`, `package.json`, `package-lock.json`. `google-auth-library` is now an explicit dependency pinned to already-installed 10.9.1, per Root's confirmed service-account contract. Existing deployed SQL migrations, `public/`, `docs/designs/`, and root integration files were not edited.

## Behavior and review notes

- Admin uses verified `getUser()` UUID + `ADMIN_USER_IDS`. Empty denies; demo grant is explicit and forbidden in production. Mutable user/app metadata cannot grant access. `/api/admin` responses are private/no-store and have Origin + Fetch Metadata checks; no CORS broadening.
- All Auth members are obtained through SDK admin.listUsers pagination, including members without analyses. Exact UUID lookup only. Revoked members are hidden. Simulated demo Auth users are tracked only after demo login.
- Analysis pages are DB-paginated and filtered for expiry/revocation, then each unique returned owner is checked via Auth admin.getUserById. Owner lookups are deduplicated within the request and sequential (concurrency1, at most50). Auth failures fail visibly; they are not treated as deletion. **Root-approved limitation:** `totalScope='active-records-before-auth-check'` in real analysis pages. `total` and `hasMore` describe SQL candidates; deleted Auth members filtered afterward can shorten/empty a page. UI must call this a candidate record count, not an exact active-member analysis count. No additional auth schema grants were made.
- Stored detail is a whitelist DTO, not the aggregate. It includes all supported answers, including `trigger`/`careSince`. No internal photo hashes/cache/guest keys/provider prompt/body returns. Detail/user reads are audited before disclosure. Media is HMAC signed for a verified admin UUID, TTL60s, and checks analysis membership, current file membership, owner Auth state, deletion/expiry again immediately before response. A rewritten admin URL cannot become an owner URL.
- Delete advances existing generation and sets the existing tombstone, blocks access immediately, and returns202 pending physical cleanup. Shares use existing revoke logic. Audit stores only ID/admin/action/target/time/outcome, including failed actions. Existing lease, upload-tombstone, immutable cache-key and guest numeric-lock contracts remain intact.
- AI request-start persists before every service provider call. Real `createProviders()` wrappers reject a missing durable meter. Vertex internal retries remain disabled (`attempts=1`). Returned usage is persisted before JSON validation/image decode/storage. Missing/ambiguous usage, timeout and unknown models remain null-cost. Retry is another request UUID; cached no-call has no row. The standalone legacy image CLI remains an explicitly unmetered utility and must not be used for service cost validation.
- Final settlement failure is swallowed after a successful provider result; it cannot itself retry a paid call. If the worker crashes/loses DB access as well, a capped indexed lookup of previous request records for the reclaimed job blocks a new call unless every prior request for that job is an explicitly retry-safe failed rejection. Timeout/network/5xx/unclassified dispatch failures persist as ambiguous and cannot automatically retry. Only positively identified401/403/429 rejections retain the existing one-retry limit. Pending/unknown remains visible rather than guessing zero.
- Vertex bills prompt minus cached at input rate, cached separately, and candidates+thoughts once. Unknown required fields return null. OpenAI preserves input text/image/cache detail and output modality; ambiguous cache mixture/text output returns null. `imagesReturned` records returned image array count when available. Prices are Standard USD snapshots with model/location/date/source. Confirmed invoices/FX are not connected. Demo rows are excluded from totals.
- Job display includes last processing timestamp and safe error category. An underlying queue `done` with a recorded terminal error is shown as `failed` in admin queries, without changing core lease semantics. A retry-pending job may expose its last safe error. Job annotation failures cannot trigger a paid retry.
- New ledger FKs and triggers clear analysis/user/internal job linkage on soft delete, hard delete, or Auth user deletion, including a late settlement. Raw operational records expire after30days. Admin audit retains its required administrator/target IDs for30days.
- Amplitude outbox commits locally, then worker drains independently of AI job availability.25-event lease batches,5 maximum attempts, stable insert_id,10s request timeout.400 nonretry except429;429/5xx/network bounded backoff. Two claimers cannot claim the same live lease. Old local events never become pending when keys are later configured. Demo never sends live.
- Server events use HMAC user/device IDs; guest device survives login and rotates after logout. First-touch UTM/referrer host values persist; original URLs/analysis UUIDs/share tokens/answers/scores/emails are not transmitted. Server environment is authoritative. All native/API production chart events are filtered by environment=production.
- Dashboard transport is fixed to official US/EU hosts and fixed segmentation/funnel endpoints, Basic server credentials,10s timeout, max3 concurrent requests and60s cache. Daily unique users and collapsed range unique users are distinct. Ordered funnel ratios come from cohort cumulativeRaw counts, never event-count ratios. Empty funnel data=[] and empty source series are valid no-data. Incompatible responses are visible errors.
- `VERTEX_SERVICE_ACCOUNT`, if set, must be in configured project. Existing ADC supplies a scoped30-minute Impersonated client to GoogleGenAI; errors never fall back to the original source identity. No global credentials change. Fixed Vertex labels: service=hair-loss-diagnostic, environment=trusted server environment.

## Validation actually run

- `node --test tests/admin/admin.test.mjs`:7/7 passed (HTTP permissions, metadata forgery, Origin, member/no-analysis pagination, safe snapshots, media signatures/expiry/delete/revocation, auditing, KST/object bytes).
- `node --test tests/admin/amplitude.test.mjs`:8/8 passed (PII stripping, stitching/rotation, first touch, local/demo, idempotency, claims/retries/exhaustion, official no-data shapes, cohort funnel, fixed endpoints/production filters/cache/concurrency and sanitized errors).
- `node --test tests/admin/meter.test.mjs tests/server/store.test.mjs`:13/13 passed after final ambiguity guard (11 metering/impersonation tests +2 original store lease tests). Includes provider usage before parse failure, ledger failure before/after call, unknown vs zero, deletion unlink, image count, one-request SDK options, no unmetered service call, and reclaimed pending-ledger no-repeat.
- Final handoff focused regression `node --test tests/admin/admin.test.mjs tests/admin/meter.test.mjs tests/admin/amplitude.test.mjs`: **26/26 passed,0 failed** (495.7335ms). Repeated local SQL rollback check also passed after final fixes.
- Final `npm test`: **81 tests,81 pass,0 fail,0 skipped**. Includes original45 server tests +10 frontend `.test.cjs` tests +26 new admin tests. The first broad run accidentally targeted `.test.mjs` for frontend (69 passed); corrected the script to `.test.cjs` and reran after final code changes. Final81 is the complete result.
- `npm install --package-lock-only --ignore-scripts`: up to date; audited141 packages;0 vulnerabilities.
- `node --check` passed edited app/worker/providers/character/admin/telemetry modules.
- Local Postgres container `hair_sql_verify` (provided by Root) ran the new migration incrementally with `psql -v ON_ERROR_STOP=1`. Existing local harness had no storage.objects. With Root approval, created a **local-only stub** owned by supabase_admin with id/bucket_id/name/metadata and service_role SELECT. It is NOT in the deployment migration. Initial attempted create as postgres correctly failed on schema permission; no broad grants added. New functions were locally replaced as self-review fixes landed.
- `docker exec -i hair_sql_verify psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < tests/admin/database-check.sql` passed: `NOTICE: admin SQL permissions, pagination, Storage aggregate, AI settlement/unlink and outbox checks passed`. Everything in that check rolled back. Tests run as service_role after fixture setup. Actual Storage metadata/RLS still requires Root's designated-project test.
- Supabase skill changelog consulted; relevant API exposure change handled with explicit service_role grants/RLS. Installed SDK types verified for Auth pagination, GenerateContent retries/labels/usage and Impersonated configuration. Official references: Supabase admin.listUsers, Amplitude Dashboard REST; pricing/usage references supplied in approved Task4 brief.

## Root follow-up / external concerns

1. Independent review then apply ONLY new migration; run Root-owned `tests/integration/admin-live.mjs` plus existing remote regression. No auth.users SELECT grant is needed. Real storage.objects service_role SELECT and metadata shape must be verified.
2. Provision/inject dedicated Vertex identity and independently verify ADC/IAM/model reachability; code tests prove local fail-closed construction only. OpenAI and Vertex paid response/usage shapes remain unverified here.
3. Real Amplitude Dashboard/ingestion compatibility and configured links are Root-owned. API project timezone remains explicitly `unknown/project-default`; requested date strings currently use UTC day boundaries, separately labeled `dateSelectionTimezone:'UTC'`. Operational DB windows are KST. No fake local fixture chart data substitutes for real data.
4. Deploy/run the independent worker for retention/outbox and job processing. Merely running production web server does not drain queues.
5. Task5 implements `/admin` UI and SPA serving route as needed. No admin HTML or nav is included in Task4.

## Complete Task5 API contract

All JSON errors keep existing `{error:{code,message}}`. No raw provider error is exposed. Use server Korean message for a visible error, textContent/escaped text for all values. Common statuses: guest401 LOGIN_REQUIRED; verified nonadmin403 ADMIN_REQUIRED; cross-origin403 ORIGIN_REJECTED; bad days/page/filter400; missing/deleted/expired/revoked target404 NOT_FOUND; operations/auth store failures503. Do not interpret503 as zero/no members.

`GET /api/admin/session` always returns200 for the current session:

```json
{"authenticated":true,"admin":true,"demo":false}
```

Unauthenticated has authenticated=false,admin=false; normal member true,false. Other admin calls require admin. `/api/session` remains unchanged, including the one-use loginCompleted flag and callback return markers. Task5 must not invent frontend admin authorization.

Shared query parameters: `days=1|7|30` default7. `page` integer1..100000 default1, `limit` integer1..50 default20. No unbounded scan endpoint. Deterministic descending createdAt/id (requests startedAt/id). Safe pagination envelope:

```json
{"items":[],"page":1,"limit":20,"total":0,"hasMore":false}
```

Analysis envelopes in real mode add `totalScope:"active-records-before-auth-check"` (limitation above). Never discard an empty page's hasMore=true. Auth list is SDK-paginated; exact UUID lookup is separate, not global email search.

### Overview

`GET /api/admin/overview?days=7`

```json
{
  "window":{"days":7,"timezone":"Asia/Seoul","from":"2026-09-05T15:00:00.000Z","to":"2026-09-12T01:00:00.000Z"},
  "analyses":0,"ready":0,"failed":0,"records":0,
  "currentJobs":{"pending":0,"running":0},
  "storage":{"objectCount":0,"bytes":0,"expiredObjects":0},
  "expiry":{"expiredAnalyses":0,"deletionPending":0},
  "lastProcessingAt":null,"dailyJobsUsed":0,"dailyJobCap":100,"dailyJobCapTimezone":"UTC",
  "providers":{"vertex":{"configured":true,"model":"gemini-3.5-flash"},"openai":{"configured":true,"model":"gpt-image-2.5-flare"}},
  "demo":false
}
```

analyses/ready/failed are records created within the requested KST window, classified by current stored state (not completed-at cohort counts). records/currentJobs/storage/expiry are current snapshots. lastProcessingAt is latest recorded job processing or provider request timestamp, NOT heartbeat. Provider configured means environment configuration only, not live success. Daily budget counts existing UTC job consumption, not exact paid HTTP calls. Actual paid request counts are the AI ledger. Storage is project bucket size, not organizational Free-plan remaining allowance.

### Jobs and analyses

`GET /api/admin/jobs?page=1&limit=20&status=failed&analysisId=UUID`

Both filters optional. Status: pending/running/done/failed/cancelled. Item:

```json
{"id":"UUID","analysisId":"UUID","kind":"analysis","version":"2","status":"failed","attempts":2,"createdAt":"ISO","lastProcessedAt":"ISO","error":"invalid_response"}
```

kind is analysis|character. lastProcessedAt nullable. Errors: timeout,rate_limited,provider_auth,invalid_response,provider_or_processing_error,daily_budget,request_status_unknown; job_failed fallback for abandoned native queue failures. No raw provider text. Underlying queue done+safe error is displayed failed.

`GET /api/admin/analyses?page=1&limit=20&status=ready&analysisId=UUID`

Statuses collecting/analyzing/awaiting_answers/ready/retake/failed. Item (note/demo may be omitted on older rows):

```json
{"id":"UUID","userId":"UUID-or-null","createdAt":"ISO","expiresAt":"ISO","status":"ready","note":"haircut","demo":false,"hasReport":true,"photoCount":1,"error":null}
```

Failure summary error is analysis_failed. Photos themselves only come from detail. Guest entries have userId null. Stored metadata note values: start/ongoing/stopped/haircut/other/null.

### Members

`GET /api/admin/users?page=1&limit=20` returns envelope plus source=supabase-auth|demo. Items:

```json
{"id":"UUID","email":"member@example.invalid","createdAt":"ISO","lastSignIn":"ISO-or-null","provider":"kakao"}
```

email/provider nullable; demo uses email=null,provider=demo. `?userId=UUID` is exact lookup. `search` or `email` query returns400 to avoid false global search claims. Auth list totals are SDK totals; revoked entries may be hidden from returned items.

`GET /api/admin/users/:id?page=1&limit=20`:

```json
{"user":{"id":"UUID","email":null,"createdAt":"ISO","lastSignIn":null,"provider":"kakao"},"analyses":{"items":[],"page":1,"limit":20,"total":0,"hasMore":false,"totalScope":"active-records-before-auth-check"},"auditId":"UUID"}
```

The analysis list is independently paginated with the same query parameters. Zero analyses is valid membership.404 for absent/revoked member.

### Stored result / private media / actions

`GET /api/admin/analyses/:id`:

```json
{
  "analysis":{
    "id":"UUID","userId":"UUID-or-null","createdAt":"ISO","expiresAt":"ISO","status":"ready","note":null,"demo":false,"hasReport":true,"photoCount":1,"error":null,
    "answers":{"age":24,"change":"hairline","symptoms":"none","father":"yes","fatherAge":"30s","maternal":"none","relatives":"unknown","care":"none"},
    "report":{"id":"UUID","createdAt":"ISO","expiresAt":"ISO","scope":"hairline","roast":"stored text","score":40,"hairlineScore":40,"crownScore":null,"expectedAge":32,"expectedAgeLabel":"32세","age":24,"sections":[{"key":"summary","title":"stored title","body":"stored body"}],"ruleVersion":"visual-v1.0","character":{"status":"ready","copy":"stored copy","url":"/api/admin/media?..."}},
    "photos":[{"part":"hairline","url":"/api/admin/media?...","thumbnailUrl":"/api/admin/media?..."}]
  },
  "auditId":"UUID"
}
```

answers/report can be null. Optional active answer branches are trigger/fatherAge/careSince. No regeneration request is made. Character pending/failed has no URL; score/expectedAge may be null (professional-check branch). Stored schema remains authoritative; do not synthesize missing answers/numbers. Photos includes all stored parts; report.scope distinguishes selected analysis scope.

`GET /api/admin/media?analysisId=UUID&path=SIGNED_PATH&expires=EPOCH_MS&signature=HEX` returns image/webp bytes. Treat URLs as opaque. Cookies required. Refresh detail to get new URLs just before60s expiration or upon one404; do not endlessly retry a deleted/revoked target. Each read is audited. Never swap this to `/api/media` or a Supabase public URL.

`DELETE /api/admin/analyses/:id`, same Origin + cookie, no body:202 `{status:"deletion_pending",accessBlocked:true,auditId:"UUID"}`. Show access blocked/storage cleanup pending. No bulk delete. Already removed target404. This is not proof physical storage removal completed.

`DELETE /api/admin/analyses/:id/share`:200 `{status:"revoked",accessBlocked:false,auditId:"UUID"}`. accessBlocked here refers to analysis deletion, not sharing. Show share stopped; analysis remains viewable. UI confirms each destructive action before sending.

### AI usage / request ledger

`GET /api/admin/ai-usage?days=7`:

```json
{"window":{"days":7,"timezone":"Asia/Seoul","from":"ISO","to":"ISO"},"requests":2,"estimatedUsd":0.00258,"unknownRequests":1,"groups":[{"day":"2026-09-12","model":"gemini-3.5-flash","kind":"observation","requests":2,"estimatedUsd":0.00258,"unknownRequests":1}],"currency":"USD","estimated":true,"invoiceConnected":false,"demoExcluded":true}
```

estimatedUsd is SUM OF KNOWN estimates; unknownRequests is essential alongside it. A zero known sum plus unknown>0 does not mean free/zero spend. Groups are KST day/model/kind, chronological. No FX or confirmed-invoice totals.

`GET /api/admin/ai-requests?days=7&page=1&limit=20&status=pending&analysisId=UUID` returns paginated envelope plus window. Optional status pending/response_received/succeeded/failed/ambiguous. Item:

```json
{"id":"REQUEST-UUID","provider":"vertex","model":"gemini-3.5-flash","kind":"observation","analysisId":"UUID-or-null","userId":"UUID-or-null","startedAt":"ISO","endedAt":"ISO-or-null","status":"succeeded","error":null,"latencyMs":1250,"imagesReturned":null,"usage":{"promptTokenCount":1000,"cachedContentTokenCount":200,"candidatesTokenCount":100,"thoughtsTokenCount":50,"totalTokenCount":1150},"estimatedUsd":0.00258,"pricing":{"version":"2026-09-12-standard-v1","verifiedAt":"2026-09-12","currency":"USD","unit":"per-million-tokens","provider":"vertex","model":"gemini-3.5-flash","location":"global","tier":"standard","source":"https://cloud.google.com/vertex-ai/generative-ai/pricing","rates":{"input":1.5,"cachedInput":0.15,"output":9}},"demo":false}
```

OpenAI kind=character; usage supports input_tokens/output_tokens/total_tokens and optional input_tokens_details{text_tokens,image_tokens,cached_tokens}, output_tokens_details{text_tokens,image_tokens}. Returned-only fields stay optional. imagesReturned usually1 after a valid response, null before/no response. pricing.rates=null for an unknown model. Safe error categories are shared with job provider errors. Pending includes possibly completed external requests with lost settlement. ambiguous means a handled timeout/network/server failure whose billing outcome is unknown and whose automatic retry is blocked; estimatedUsd remains null. Do not expose a retry action for either state. response_received means response usage saved, downstream completion not recorded. succeeded is provider wrapper completion, not proof report/storage publication succeeded. No request re-run API exists.

### Amplitude charts / connection state

`GET /api/admin/analytics?days=7`:

```json
{
 "days":7,"from":"2026-09-06","to":"2026-09-12","timezone":"unknown/project-default","dateSelectionTimezone":"UTC","environment":"production","region":"US","source":"amplitude","projectId":"862654","conversionWindowSeconds":86400,
 "links":{"dashboard":"https://app.amplitude.com/...","funnel":null,"visitors":null,"sources":null},
 "fetchedAt":"ISO","status":"ok",
 "visitors":{"status":"ok","groups":[{"label":"landing_view","uniqueUsers":7,"daily":[{"date":"2026-09-11","uniqueUsers":5},{"date":"2026-09-12","uniqueUsers":5}]}]},
 "funnel":{"status":"ok","steps":[{"name":"landing_view","users":100,"conversion":1,"previousConversion":1},{"name":"analysis_started","users":50,"conversion":0.5,"previousConversion":0.5},{"name":"teaser_view","users":25,"conversion":0.25,"previousConversion":0.5},{"name":"report_view","users":10,"conversion":0.1,"previousConversion":0.4},{"name":"share_attempted","users":5,"conversion":0.05,"previousConversion":0.5}]},
 "sources":{"status":"ok","groups":[{"label":"search","uniqueUsers":4,"daily":[{"date":"2026-09-12","uniqueUsers":4}]}]},
 "ingestion":{"configured":true,"queryConfigured":true,"schemaVersion":"1","counts":{"local":0,"pending":0,"sending":0,"sent":10,"failed":0},"oldestPendingAt":null,"oldestPendingAgeSeconds":null,"lastError":null}
}
```

Top status: ok/no_data/partial_error/not_configured/demo_disabled. If not configured/demo, chart objects and fetchedAt may be absent. Individual chart status: ok/no_data/error; error chart is `{status:"error",error:"forbidden"}` with unauthorized/forbidden/rate_limited/provider_unavailable/timeout/network/incompatible_response. Show per-chart errors without replacing valid others. No data is a valid empty result, not a provider failure. Funnel no_data has five zero-user steps and null ratios. Source groups may be empty; visitors numeric upstream label0 is normalized landing_view. Segmentation uniqueUsers uses collapsed range uniques, not sum of daily counts; per-source uniques also must not be added as if disjoint cohorts.

Funnel definition is ordered landing_view→analysis_started→teaser_view→report_view→share_attempted with86400-second window. Every event has event-property environment=production. Source uses landing_view event-property utm_source group_by. The original dashboard/chart links are separately configured HTTPS Amplitude-only URLs. No arbitrary URL/chart proxy. Conversion ratios are fractions0..1; format as percentages. Date/timezone labels must stay visible.

Ingestion states count local (never sent), pending, sending (leased), sent, failed; lastError is safe enum rate_limited/provider_unavailable/rejected/invalid_response/timeout/network/attempts_exhausted. Outbox30day retention applies to all statuses. Do not turn a failed ingestion status into a product-flow modal.

## Task5 event trigger contract

POST `/api/events` body `{name,eventId:crypto.randomUUID(),analysisId?:UUID,properties?:{utm_source,utm_medium,utm_campaign,referrer_host}}`; response204. Rate limit300/day per verified user or guest (existing UTC counter). Allowlisted UTM characters `[A-Za-z0-9._-]`,1..64; referrer_host a valid bounded DNS hostname only. Browser must parse hostname locally from document.referrer, never submit full referrer/landing/share URL. Unknown properties are discarded. environment is ignored from client. First-touch properties from the first stored event for the guest session are retained; attach them to initial landing_view. Server timestamps are authoritative. Reuse the SAME eventId if retrying delivery of the same event.

| Name | Owner and exact trigger |
|---|---|
| landing_view | Client, first landing route view in the current visit; attach first-touch safe acquisition. Avoid rerender duplicate. |
| participation_clicked | Client, explicit landing participation CTA click, before showing consent. New Task5 hook. |
| consent_completed | Server, successful creation of consented analysis, deduped by analysis UUID. Remove client emission. |
| analysis_started | Server, that successful analysis creation (same lifecycle as current frontend analysis_started), deduped by UUID. Remove client emission. |
| photo_uploaded | Server, completed photo+thumbnail storage and aggregate publication, deduped by new immutable photo path digest. Remove client emission. |
| analysis_sealed | Server, successful seal, deduped by analysis UUID+generation. Duplicate same seal does not count twice. Remove client emission. |
| answers_completed | Server, successful active answer save, deduped by analysis UUID+answerVersion. Remove client emission. |
| teaser_view | Client, successfully rendered guest teaser. Avoid duplicate on polling rerender. |
| login_started | Client, explicit Kakao login CTA just before navigation. |
| login_completed | Server, verified one-use completion consumed by `/api/session`; retains OAuth frontend marker contract. Remove frontend emission. |
| report_view | Client, successfully rendered authenticated full report. Avoid duplicate polling rerender. |
| share_created | Server, stored/reused share snapshot creation, deduped by share token digest. Prefetch counts only new snapshot. Remove client emission. |
| share_attempted | Client, explicit share/copy channel click only; never prefetch and never pretend share_sent. |
| record_view | Client, records screen rendered after successful list fetch. |
| feedback_submitted | Server, successful boolean feedback save, deduped by analysis UUID+boolean. Remove client emission. |
| analysis_deleted | Server, successful owner delete/tombstone, deduped by UUID. Admin deletion is separately audited, not emitted as admin customer activity. Remove client emission. |

Server-owned names plus login_completed remain accepted/ignored (204) on `/api/events` for compatibility, so old frontend emits cannot double-count. All sixteen allowed names are recognized. There is no share_sent. Client events may carry analysisId for ownership validation, but it is never in external payload or new outbox. Required lifecycle success tracking failure cannot convert a completed product mutation into a retry.

## One-call real provider validation recipe (Root only)

Run a dedicated guarded integration script, not `runOnce()`/worker loop or the unmetered image CLI. Root provides configured `config`, real designated-project `store`, and one explicit test analysis already inserted in that project. Keep Amplitude keys blank in this test configuration. This module performs no environment loading; do not log config/provider responses. Root supplies authored nonpersonal bytes and removes temporary user/analysis/media fixtures afterward.

```js
import {createProviders} from '../../server/providers.mjs';
import {requestMeter} from '../../server/telemetry.mjs';
import {operations} from '../../server/operations.mjs';
const providers=createProviders(config);
const context={request:requestMeter({store,config,analysis:testAnalysis})};
// Invoke exactly one selected line once, with no catch/retry loop:
await providers.observe([{part:'hairline',bytes:authoredDiagramWebp}],context);
// OR, in the separately authorized one-image test:
const image=await providers.character({score:40,expectedAge:32},context);
// Hold image.png only in the private fixture buffer/path, then remove it.
```

Each call adds one request UUID. An invalid authored diagram may be rejected by observation quality; that is a valid provider integration outcome, not a reason to rerun. OpenAI input remains the fixed fictional adult prompt, not the diagram. To inspect only this test's request rows:

```js
const result=await store.client.from('ai_requests')
  .select('id,document').eq('analysis_id',testAnalysis.id)
  .order('started_at',{ascending:false}).limit(5);
if(result.error)throw new Error('Test ledger lookup failed');
const safeRows=result.data.map(({id,document:r})=>({
  id,provider:r.provider,model:r.model,status:r.status,error:r.error,
  usage:r.usage,imagesReturned:r.imagesReturned,estimatedUsd:r.estimatedUsd,
  startedAt:r.startedAt,endedAt:r.endedAt
}));
// Persist only these safe validation fields. No prompt, image bytes, credential tokens or config.
await store.modify(testAnalysis.id,a=>{a.deletedAt=new Date(store.clock()).toISOString();a.generation++;});
await operations(store).unlink(testAnalysis.id);
// Root's existing exact-fixture Storage/Auth cleanup then runs.
```

Save returned request IDs before fixture unlink so follow-up verification can use `.in('id',savedRequestIds)` and verify analysis_id/user_id/document links are null. Retain nonidentifying usage until30day TTL. Meter itself catches post-call settlement errors; check pending/unknown before any decision, and do not automatically rerun if lookup/settlement fails.


## Independent review fix round1/5 — DONE

Reviewer Important: handled timeout/network exceptions previously settled as failed/responseReceived=false, so the worker could dispatch a second billable observation. This was reproduced and fixed within the existing Task4 modules; no scope expansion.

Changed this round: `server/telemetry.mjs`, `server/operations.mjs`, `server/admin.mjs`, `server/README.md`, `tests/admin/meter.test.mjs`, `tests/admin/admin.test.mjs`, this report. Root integration/UI files were preserved. No migration changes were necessary: request outcome is JSON document data, and the existing SQL list RPC already filters arbitrary status strings supplied by the validated admin handler.

- Persisted request status `ambiguous` and internal `retrySafe:false` for timeout, network disconnect, HTTP5xx and otherwise unclassified failures after dispatch. Usage/cost remain null when absent, not zero.
- The caught exception carries noPaidRetry, preventing a handled failure from immediately queueing a second paid request. The persistent ambiguity lookup now permits only `failed` plus affirmative `retrySafe:true` and no received successful response. This also blocks legacy failed/timeout records without a retry-safety marker.
- Only explicit authentication/rate-limit rejections (401/403/429, including the existing sanitized OpenAI rejection codes) are marked retrySafe and may use the existing single automatic observation retry. A later settlement failure still blocks retry because the durable pending row and noPaidRetry flag survive.
- Tests cover consecutive runOnce timeout/network/500 (one provider call), explicit401/403/429 (at most two requests, distinct IDs), settled ambiguity followed by failed job finish and lease reclaim (still one provider call), legacy failed-row reload, existing pending/settlement protection, and original lease exclusivity/abandoned-character behavior.
- Admin request status filter accepts ambiguous; UI contract above updated. New HTTP assertion verifies a filtered ambiguous request is returned with null estimatedUsd.

Exact final focused command: `node --test tests/admin/meter.test.mjs tests/server/store.test.mjs tests/admin/admin.test.mjs` → **24 tests,24 pass,0 fail,0 skipped**. This includes15 meter tests,2 existing store tests and7 admin HTTP tests. No broad suite rerun, external provider/credential access, paid call or cloud mutation. No affected SQL changed, so local SQL reapply was not needed.
