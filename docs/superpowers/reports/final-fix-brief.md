# Final implementation fix wave

Read `final-review.md` in this directory first. This is the ONE final fix wave for all I1–I4 and M1–M3. Address every finding and the account correction below, with focused regression evidence. Do not run shared remote fixture-provider suites or make paid/provider/cloud calls.

## Ownership and constraints

You own fixes to `public/`, `server/`, `tests/`, Vercel helper scripts, `AGENTS.md`, and directly related operations instructions. You are not alone in the codebase: Root owns live Vercel transfer, local private config, Google WIF migration, Kakao setup and status documentation. Preserve others' edits and approved `docs/designs/`. Do not read private credentials. Do not initialize Git, commit, deploy, or dispatch subagents. Existing review snapshot `final-review-snapshot.json` is the baseline; no Git is available.

For I2, prefer moving fixture-provider suites to a genuinely isolated local integration target that cannot be the assigned cloud project and cannot use production workers. Enforce the boundary before any mutation, without queue-emptiness races. Avoid adding a production business namespace solely for tests. Cleanup only tracked fixture IDs. Add concrete evidence/tests required in the review for unrelated older jobs and normal-runtime separation. Historical cloud integration successes remain historical; document the safer current invocation.

For I4, exercise the actual controller wiring with deferred requests, not a disconnected helper. Capture mutation IDs and invalidate stale success/error/media/share work across navigation, logout and deletion. For M3, align UI with JPEG/PNG/WebP preprocessing; do not add unverified HEIC support.

## Correct Vercel account (verified transfer complete)

- Account email: `ym5373@gachon.ac.kr`
- User ID: `seJt7FFls0sDspdYfcS1kxEQ`, username `0mininseoul`
- Team: `0minseouls-projects`, ID `team_USVQhzAzs57gIGsmuHIRKv3f`
- Project: `hair-loss-diagnostic`, ID unchanged: `prj_p18qAtA4P5N0iGsJkGE28ldt3VW7`
- Canonical domain: `https://hair-loss-diagnostic.vercel.app`
- Repo-exclusive CLI auth directory: `.vercel/account`; CLI must use `--global-config .vercel/account --scope 0minseouls-projects`. Machine-global login belongs to another account and MUST NOT be used or changed.

Update `scripts/vercel-env.mjs` and `scripts/vercel-vertex-identity.mjs` to the correct verified identifiers. Add a small repository-scoped Vercel CLI boundary/helper and reuse exact public target constants if useful; mutations must fail closed on a mismatched local link or actual account/team/project readback, with no fallback to global auth or caller token/scope overrides. Exclude credentials from logging, source packages and browser config. Document the account boundary in AGENTS and commands. Test the boundary with fake CLI responses; do not call real cloud tools.

Google project/account remain `gen-lang-client-0311522474` / `ascentumf4@gmail.com`; dedicated SA stays `hair-loss-vertex@gen-lang-client-0311522474.iam.gserviceaccount.com`. WIF pool/provider remain `hair-loss-vercel` / `vercel-production`. Desired issuer is `https://oidc.vercel.com/0minseouls-projects`; exact subject is `owner:0minseouls-projects:project:hair-loss-diagnostic:environment:production`, with new team ID, unchanged project ID and production condition. Root will perform the one-time old-to-new trust migration independently. Keep the helper's strict existing-provider mismatch guard; do not weaken it or add migration logic, wildcards or global ADC fallback.

## Report

Write `docs/superpowers/reports/final-fix-report.md` listing each finding ADDRESSED/NOT ADDRESSED, changed files, commands and output summaries, self-review and remaining concerns. Run relevant focused tests, then one combined suite if the cross-module changes warrant it; do not repeat passing suites without a concrete reason. Return only status, one-line test result and concerns.
