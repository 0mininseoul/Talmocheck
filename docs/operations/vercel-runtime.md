# Vercel runtime

The production deployment runs three Node24 functions in `icn1`: the existing Express application, a private `queue/v2beta` consumer, and a GET-only authenticated cron producer. Static output is only `public/`. The queue carries only `{version:1,type}`. Supabase jobs, request ledgers, analytics outbox and storage tombstones remain the authoritative state; the runtime semaphore coordinates consumers and does not represent business progress.

## Dispatch and recovery

A successful mutating HTTP response awaits a wake before ending. At most two sends are attempted, each bounded by a 4s timeout; the second requests a 30s delay and reuses the same random deduplication key. A timeout is an unknown send outcome. If both fail, the committed response is preserved and a fixed diagnostic is logged without payloads. The database work survives. The daily cron is the final recovery path during an outage, so a completely missed first wake can wait until the next daily run. Clients should not repeat a paid mutation to recover from a queue outage.

Callbacks read the earliest durable work, stop when none exists, and delay themselves when work is not due. A service-only semaphore allows one callback into processing at a time. Its310s lease exceeds the300s function maximum. Release compares the owner UUID; a timed-out owner cannot release its replacement. Contention schedules a 330s recovery wake without claiming a job or consuming a paid retry.

Before processing due work the callback persists a 330s recovery wake. Failure prevents processing and causes queue redelivery. It drains one analytics batch, invokes the unchanged `runOnce` once, performs bounded maintenance, then sends an immediate or delayed continuation if durable work remains. The existing240s job lease, generation/CAS checks, daily cap, request ledger and ambiguous/no-paid-retry rules still decide whether a provider call is permitted. Provider limits remain unchanged, including the180s image-generation ceiling. The SDK callback visibility is360s and failure retry delay is exponentially bounded at 1h. Message retention is7days. Short continuations use unique keys so a fast character follow-up cannot be deduplicated against the just-consumed analysis wake; longer safety wakes coalesce by30s due-time bucket.

Maintenance handles at most 5 analysis records,25 photo/transfer pointers per analysis,10 due transfer checks,5 account revocations and100 rows per metadata table per batch, with a 35s soft deadline between units. Full pointer batches retain the analysis for continuation. Supabase requests in Vercel use15s network timeouts. Pending upload tombstones are retained indefinitely until settlement is known and retry at 1h; routine active transfers are checked daily. Account deletion failures also back off1h. Bounded pruning continues through additional callbacks until no expired metadata remains. At-most300s termination plus the pre-sent recovery wake handles slow or interrupted batches.

Cron is configured as `0 18 * * *` (03:00 KST, once per day; Hobby execution precision applies). It only publishes a maintenance wake. `CRON_SECRET` must contain at least 32 characters; authorization uses a SHA-256/timing-safe comparison of the Bearer header. Missing config, wrong secrets and non-GET requests fail closed. Query-string secrets are never accepted.

## Configuration and isolation

Only `VERCEL_ENV=production` with `DEMO_MODE` disabled can initialize private runtime, queue dispatch, analytics or WIF. Preview/development deployments return a generic503 from dynamic application routes, even if production credentials were accidentally attached. No preview opt-in is implemented because no isolated preview database/identity was provided.

Keep existing Supabase/provider/security configuration. Add these production environment variables through the Root-owned setup helper:

- `GCP_PROJECT_NUMBER=919163272964`
- `GCP_WORKLOAD_IDENTITY_POOL_ID=hair-loss-vercel`
- `GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID=vercel-production`
- `GOOGLE_CLOUD_PROJECT=gen-lang-client-0311522474`
- `VERTEX_SERVICE_ACCOUNT=hair-loss-vertex@gen-lang-client-0311522474.iam.gserviceaccount.com`
- 회원 탈퇴 연결 해제용 서버 전용 `KAKAO_ADMIN_KEY`. 공개 설정으로 전달하지 않는다.
- A private random `CRON_SECRET`, at least 32 characters.
- `SERVICE_ENVIRONMENT=integration` for authored smoke validation, then `production` for final traffic. Allowed labels are production/integration/development/preview. If absent, existing NODE_ENV labeling remains. This setting changes metrics attribution only.

The WIF external-account audience is `//iam.googleapis.com/projects/919163272964/locations/global/workloadIdentityPools/hair-loss-vercel/providers/vercel-production`; the Vercel OIDC custom audience is the corresponding `https://iam.googleapis.com/...` URL. STS and service-account impersonation endpoints are fixed in code. Missing or invalid WIF config cannot fall back to shared ADC. Local dedicated-target impersonation remains unchanged.

Prefer explicit `APP_URL` as the canonical HTTPS origin. For the first production deployment only, absent APP_URL can use the documented platform `VERCEL_PROJECT_PRODUCTION_URL`. Only a syntactically valid bare hostname is accepted. No request Host/forwarded-host header sets the canonical origin. IP limiting uses only Vercel's documented overwritten `x-vercel-forwarded-for` header in Vercel, with strict IP parsing; local servers continue to use their socket-derived Express IP.

## Uploads and packaging

The client accepts supported source photos through 10MB, uses EXIF-aware `createImageBitmap`, proportionally draws at a maximum1600px edge and encodes WebP. Up to three independent candidates are encoded from the original pixels, without chained recompression. Output is capped at750000bytes, comfortably below the4.5MB multipart limit. Unsupported HEIC, decoder/encoder errors and excessive images show an actionable JPEG/PNG alternative. Stale selections are discarded and bitmaps/canvases/object URLs released. Server byte/pixel/MIME validation and normalization remain authoritative; the worker reads exactly the normalized stored bytes.

`.vercelignore` allowlists runtime sources, public assets, dependency manifests, configuration and the one approved character-policy file. No env files, tests, fixture photos, integration reports/snapshots, prototype galleries or private configuration are uploaded. Every function explicitly includes approved policy/public/OG assets. Global static headers preserve CSP/no-store/frame/referrer/content-type defenses. `npm run build:vercel` checks all entrypoints, native Sharp and required assets without contacting a store, queue or provider.

Deploy source with the linked Vercel CLI. Do not use `--prebuilt` from macOS: native Sharp must be installed and traced in Vercel's Linux build. The lockfile retains Linux x64/arm64 optional native packages. Do not pull environment values into `.env.local`. Local `npm start`, `npm run worker`, demo and Docker entrypoints remain separate and unchanged.

## Production rollout (Root only)

1. Read this repository's Supabase organizations/projects through `node scripts/supabase-account.mjs ...`, verify target `eupycijlcomdqtnahezl`, review and apply migration `20260912130000_vercel_runtime.sql` through the repository-scoped wrapper. Never change global credentials.
2. Verify production-only environment setup, team OIDC/system-variable exposure and `SERVICE_ENVIRONMENT=integration`. The WIF resources are already provisioned by Root. APP_URL may be absent for the initial trusted-domain fallback.
3. Run `npm ci` and `npm run build:vercel`; deploy source with `node scripts/vercel-account.mjs deploy --prod --yes`. The repository wrapper must verify `ym5373@gachon.ac.kr`, team `0minseouls-projects` (`team_USVQhzAzs57gIGsmuHIRKv3f`) and project `prj_p18qAtA4P5N0iGsJkGE28ldt3VW7`. Authentication stays in `.vercel/account`; never use the machine-global Vercel login.
4. Inspect the production deployment and alias. Set explicit APP_URL to that verified production origin, configure matching Supabase/Kakao OAuth return URLs, then deploy source again if configuration changed. Do not infer the origin from a request header.
5. Root runs public/guest and guarded authored-photo queue/WIF/ledger/outbox/deletion smoke checks, OAuth/share/admin browser checks, cron authorization checks and verifies the queue endpoint is private. All deployed packaging, private-trigger routing, WIF claims and service delivery require this live verification.
6. Change SERVICE_ENVIRONMENT to production, deploy final source and verify configuration/health. Supabase jobs are deployment-independent; a new deployment's authenticated maintenance cron can reconcile backlog even though Vercel queue delivery is pinned to the originating deployment.

## Official references verified2026-09-12

- [Queue quickstart](https://vercel.com/docs/queues/quickstart), [SDK](https://vercel.com/docs/queues/sdk), [pricing and limits](https://vercel.com/docs/queues/pricing), [icn1 pricing](https://vercel.com/docs/pricing/regional-pricing/icn1).
- [GCP OIDC](https://vercel.com/docs/oidc/gcp), [system environment variables](https://vercel.com/docs/environment-variables/system-environment-variables), [request headers](https://vercel.com/docs/headers/request-headers).
- [Express integration](https://vercel.com/docs/frameworks/backend/express), [Node runtime](https://vercel.com/docs/functions/runtimes/node-js), [function limits](https://vercel.com/docs/functions/limitations), [cron plans](https://vercel.com/docs/cron-jobs/usage-and-pricing).

Pinned SDKs: `@vercel/queue0.5.1`, `@vercel/oidc3.8.7`, existing `google-auth-library10.9.1`. Current queue TTL is7days; the installed skill's24h maximum was stale. Official push-trigger schema does not expose maxConcurrency, so no undocumented field is used; the database semaphore bounds processing instead.
