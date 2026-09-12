# Whole implementation review — controller brief

Run only after Task4, Task5 and Task6 task reviews and Root integration are complete. This repository has no Git; task snapshots and review diffs are the review record. Do not initialize Git.

## Authorized product

The user approved docs/PRD.md and docs/designs, and requested real implementation plus admin operations, AI usage/cost, all Auth members including accounts without analyses, member-specific stored results/photos, and Amplitude conversion. Preserve approved prototype and ordinary service design. HTML in Canvas was explicitly abandoned. The server begins photo analysis once all selected photos are sealed, before questionnaire completion, then combines cached observations with final answers. Image generation is a separate stored result job. Report revisits must not invoke providers.

## Binding contracts

- Server-only Supabase secret, provider keys and Amplitude Secret. Guests receive teaser DTO only; owner/verified admin access is checked server-side, including each private media request.
- Operational admin authorization is exact verified Supabase UUID allowlist; empty denies. Demo flags are forbidden in production. No unverified cookie/metadata privilege.
- Normalized photos are used for both inference and storage; earliest photo expiry caps linked report/character/share lifetime. Delete/expiry blocks access immediately; worker physically removes Storage bytes. Concurrent uploads/worker completion must not recreate deleted data.
- Jobs use durable leases, immutable observation cache identity, generation/CAS and bounded retries. Paid API request ledger is durable before invocation and settled after response even if downstream work fails. No silent repeat after an ambiguous paid request; missing usage/cost stays unknown. AI USD estimates are not invoices, demo is excluded.
- Auth users are independently paginated from analyses. Candidate analysis totals marked totalScope=active-records-before-auth-check must remain honestly labeled; Auth deletion removes private access. Admin viewing never re-runs AI.
- Amplitude project862654; trusted production filter on every chart step. Pseudonymous device continuity across guest login, rotated on logout; no email/photo/answers/scores/share token/raw URL exported. Durable outbox has stable insert_id, lease/idempotency and bounded retries. Share attempts are not delivered messages. Source grouping uses event utm_source; Amplitude timezone may be unknown, operational DB uses KST.
- Google projectgen-lang-client-0311522474 is shared by other apps. Repo-local Vertex impersonation fails closed, no global gcloud/ADC changes or private refresh-token copying. IAM provisioning must preserve other bindings and require explicit apply.
- Kakao OAuth/sharing, paid provider output quality, deployment and real admin identity must only be called verified when the integration report contains actual evidence.

## Sources for review

Use task implementation and scoped review reports under docs/superpowers/reports, completed integration evidence in 2026-09-12-integration.md, and final code. Check one concrete cross-cutting risk at a time. Read PRD requirements relevant to actual final code. No subagents and no re-running already reported suites. Run focused verification only for a specific unanswered doubt.

## Root-owned integration/config work

Review scripts/supabase-account.mjs, scripts/vertex-identity.mjs, tests/integration/admin-live.mjs, supabase-live.mjs, providers-live.mjs and vercel-live.mjs for explicit target isolation, no credential printing and cleanup of only run-owned data. Source artifacts and saved snapshots must not contain .env.local or credential values. Read docs/operations for actual configuration instructions. Final tests/limitations will be added after Task6 and actual deployment.

## Adjudications and deferred findings

Task1 two scoped fix rounds approved. Task2 one scoped fix round approved. No deferred minor findings from those gates. Task4 candidate-count ruling is in service-progress.md. Use the ledger for subsequent rulings; do not infer a ruling is automatically correct.


## Task6 and Root deployment changes

Read Task6 brief/report and its scoped review record. Production runs bounded private Vercel Queue consumers around the same Supabase jobs, plus authenticated daily reconciliation/retention. Check the commit/send failure boundary, duplicate/redelivery/ambiguous paid call handling, both photo/answers arrival orders, outbox-only activity, region and maxDuration, preview failure isolation, and client photo preprocessing under4.5MB. SERVICE_ENVIRONMENT is a server metrics label only, not authorization or storage isolation.

Deployed Google auth uses production-only Vercel OIDC to Google STS and the existing dedicated service account. No shared/local ADC fallback on Vercel, no personal credentials in deployment. Root identity provisioning restricts exact team, project and production claims; preserve other apps in the shared project. Inspect scripts/vercel-vertex-identity.mjs and vercel-env.mjs in addition to existing local identity/Supabase wrapper scripts. Environment upload is allowlisted and excludes management credentials. Actual deployment details/evidence live in operations/vercel-setup.md and integration reports; do not infer successful deployed token exchange from IAM setup alone.

Root public/privacy.html and public/terms.html changes are packaged separately in legal-review.diff. Operator/company is 어센텀, contact email contact@ascentum.co.kr per user. Review implementation facts (recipients, retention, consent, account/guest access, sharing, processing) against code. Do not certify legal compliance or invent operator/address/contract details. Approved docs/designs remain unchanged.

Task4 deferred minor: compressed control-flow branches in admin/operations/amplitude/telemetry modules. Triage readability against actual maintainability and changes, not as a blanket formatting request. Task5 was gated after2fix rounds, with pending request invalidation and verified-session/keyboard controls. Full test evidence is reported; do not rerun unchanged suites.

Task6 deferred minor M1: direct production cleanup orchestration coverage for25-pointer full batch parent retention, later batch parent deletion with pending transfer recovery, and persist account retry before external deletion failure. Existing MemoryStore maintenance test does not cover production branching. See task-6-review.md.

Root actual deployment smoke now passes (vercel-live-public.json and vercel-live-analysis.json): three Node24/icn1/300s functions, one paid Vertex via production WIF/private queue before answers, telemetry drain, immediate deletion and queued physical cleanup. Static unknown routes return exact public SPA shell (not source); handler OAuth redirect arrives as307 with correct destination. SERVICE_ENVIRONMENT is integration pending final switch. Kakao portal setup is independently running in user-requested Aside; actual account login/UUID and friend chooser are explicitly unverified, not inferred. Review source now while that external setup proceeds; Root will supply any new evidence or code changes.
