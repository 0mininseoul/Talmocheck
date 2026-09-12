# Repository instructions

## Supabase account isolation

The user requires this repository to use a separate Supabase account. Its personal access token is stored only in the local, ignored `.env.local` under `SUPABASE_ACCESS_TOKEN`.

Assigned project: `hair-loss-diagnostic` (`eupycijlcomdqtnahezl`), organization `YM` (`inyjqriyikkxuycctpbq`), Free plan, Seoul. This project was created on2026-09-12 using the user-provided account token. Other projects in that account are outside this repository's target.

- For cloud Supabase CLI operations, run `node scripts/supabase-account.mjs ...`. The wrapper explicitly injects this repository's token. Do not run cloud commands under the machine's default Supabase login.
- Do not run `supabase login`/`logout` or change global Supabase credentials. Other repositories use the machine's existing account.
- Read the organizations/projects using this repository's token before selecting a target. Do not reuse project references from the machine's default account.
- Never print or commit `.env.local`, personal access tokens, database passwords, Supabase secret/service-role keys, or provider API keys. Public configuration must never contain those secrets.
- `.env.local` is private (mode600) and ignored. Store future project keys there or in the deployment's secret environment. Do not put real values in `.env.example`.
- Local Supabase development commands may use the local config; they must not link, reset, pause, or migrate an unrelated remote project.

## Google Cloud identity isolation

Vertex AI target project: `gen-lang-client-0311522474`. The user runs several other applications in this Google Cloud project.

- Always pass the explicit target project for this repository's Google Cloud operations. Do not change global gcloud active account, default project, or shared ADC configuration.
- Use repository-local `VERTEX_SERVICE_ACCOUNT` for the dedicated runtime identity when provisioned. Impersonation must fail closed; do not fall back to the shared source identity if target authentication fails.
- Do not copy personal ADC refresh tokens into the repository. Prefer short-lived impersonation locally and an attached service account or workload identity for deployment.
- Add only this application's required IAM bindings. Preserve other applications' identities, roles, quotas, and APIs.
- Vertex requests use nonpersonal service/environment labels so costs can be attributed within the shared project. Service account separation does not create a separate project quota.

## Product baseline

The user approved the screen design and PRD on2026-09-12. `docs/PRD.md` is the implementation baseline. Preserve `docs/designs/` as the approved prototype and implement the service in `public/` and `server/`.

Do not claim live Supabase/OAuth/AI/share verification from development fixture tests. Keep actual external setup and local test results distinct.

## Vercel account isolation

The assigned account is `ym5373@gachon.ac.kr` (user `seJt7FFls0sDspdYfcS1kxEQ`, username `0mininseoul`), team `0minseouls-projects` (`team_USVQhzAzs57gIGsmuHIRKv3f`), project `hair-loss-diagnostic` (`prj_p18qAtA4P5N0iGsJkGE28ldt3VW7`). Canonical domain: `https://hair-loss-diagnostic.vercel.app`.

- Use `node scripts/vercel-account.mjs <command>` for repository Vercel CLI operations. It fixes `--global-config .vercel/account --scope 0minseouls-projects` and verifies local link plus actual account/team/project before mutations.
- `.vercel/account` contains private repository-exclusive CLI auth. Never use or change machine-global Vercel login, supply caller token/scope overrides, print credentials, or package this directory.
- `scripts/vercel-env.mjs` uses the same boundary. Google WIF uses this exact team issuer and production subject; an existing trust mismatch must fail closed.
