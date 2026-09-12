# One scoped final re-review

Date: 2026-09-12. Scope is the prior I1–I4/M1–M3 findings, Vercel account correction, and breakage introduced by the fix package. Reviewed `final-rereview-brief.md`, `final-fix-brief.md`, `final-fix-report.md`, the 27-file `final-fix.diff`, `final-fix-sql-addendum.diff`, and the updated nonsecret WIF verification configuration. The main diff SHA256 matches `9ddfc417af84d0f1ce44ec0107506dac4e8abead90bf99c8ecfd236c85eec81a`.

No broad re-review, subagent, credential read, cloud call, paid request or unchanged suite rerun was performed. Only this report was written. One focused, offline parser reproduction was necessary for the new account-boundary issue below.

## Verdicts

- **Prior findings: all seven ADDRESSED.** No prior Important or Minor finding remains open.
- **Spec compliance: NOT YET PASS for the whole fix gate.** The new Vercel wrapper still permits one argument form that defeats the repository-exclusive account flags.
- **Quality: WITH FIXES.** One new Important finding, zero Critical and zero new Minor findings. The service fixes, test isolation, targeted readability work and maintenance tests otherwise satisfy the requested scope.
- **Release readiness remains separate:** destination deployment/WIF verification, actual OAuth, operational admin UUID and friend chooser are not inferred from source review or transfer readback.

## Prior finding dispositions

| Finding | Disposition | Inspected evidence |
| --- | --- | --- |
| I1 — retention renewal | **ADDRESSED** | `server/app.mjs:76` now takes the existing aggregate expiry in the photo minimum. `tests/server/app.test.mjs:104` covers replacement on day 29, cache-shortened expiry, existing answers, exact-deadline denial and later cleanup. The fix conservatively preserves the earlier cap rather than extending sensitive fields. |
| I2 — shared fixture execution | **ADDRESSED** | Both scripts reject cloud/default-local/production targets before constructing the client and verify a local-only database marker before mutations. `LocalFixtureStore.claim` uses `claim_fixture_job` with tracked IDs; the local-only SQL rejects ordinary `claim_job`. Global fixture cleanup throws and cleanup is explicit-ID only. The SQL override stays outside production migrations. Actual local PostgreSQL rollback evidence now verifies allowed-ID claim, active-lease exclusion, older excluded job/document preservation and public privilege denial. |
| I3 — held arithmetic | **ADDRESSED** | `public/app-core.js:51` rejects a non-finite current score, in addition to filtering prior scores. Existing diary rendering consequently offers no delta card for a held latest result. Regressions cover latest/prior holds and valid comparisons. |
| I4 — wrong selection after late response | **ADDRESSED** | `public/app.js` captures view generation/ID/route, rejects late load/media/share successes and errors, clears already-scheduled work on navigation, binds rendered report IDs, captures mutation/confirmation IDs and invalidates on logout/deletion. The new VM tests execute actual controller source and click handlers with deferred requests, including A→B success/error, stale media/share/note/retry/feedback, confirmations, session end, boot and records navigation. The existing character poller's own cancellation generation is retained. |
| M1 — critical control-flow readability | **ADDRESSED** | The specific request-meter, Auth listing/filtering, Amplitude composition and admin media workflows are expanded into conventional blocks. Review of their changed code found the pre-dispatch/settlement ordering, ambiguity rules, Auth filtering, production chart filters and post-fetch authorization recheck preserved. |
| M2 — production maintenance composition coverage | **ADDRESSED** | New tests construct the production `SupabaseStore` with a fake client and exercise `maintainRuntime`, retaining a parent on a full 25-pointer batch, deleting it on the subsequent short batch while preserving uncertain transfer recovery, and persisting the account retry timestamp before an external Auth error. This closes the specifically deferred composition gap; it does not claim a cloud full-batch test. |
| M3 — HEIC support claim | **ADDRESSED** | Capture help and both accept attributes now list JPEG/PNG/WebP, matching actual browser preprocessing. A controller markup regression verifies that HEIC/HEIF is no longer advertised. No unsupported codec implementation was added. |

## New Important finding

### N1 — A bare argument terminator removes the fixed CLI account flags

**Locations:** `scripts/vercel-account.mjs:20`, `scripts/vercel-account.mjs:40`.

`run(['env','ls','--'])` passes the new wrapper's allowlist. `invoke` appends `--global-config <repository>/.vercel/account --scope 0minseouls-projects` *after* that bare `--`. The CLI parses everything after the terminator as positional arguments, so neither account flag is active for the actual command. The three preceding `verify()` requests do not contain the terminator and correctly verify the repository account; they therefore do not protect the subsequent differently parsed invocation.

**Impact:** Violates the user's explicit prohibition on using the machine-global Vercel identity. At minimum, the CLI's configuration selection enters its global fallback before command validation. Some subcommands may reject the resulting extra positional arguments, but that does not make this a fail-closed repository-auth boundary. There is no claim that a real wrong-account command was executed during this review. The fixed argument lists used by the environment uploader and the restricted deploy path do not currently contain this terminator.

**Concrete evidence:** A no-cloud test used the actual exported `createVercelBoundary` with fake user/team/project readbacks and passed the resulting final argv to the installed Vercel CLI's real `parseArguments` function. Output:

```json
{"wrapperAccepted":true,"actualCliParsedScope":null,"actualCliParsedGlobalConfig":null}
```

The installed CLI's `getGlobalPathConfig2` (`dist/chunks/chunk-KP6S4KU2.js:398`) explicitly uses the global config path when the parsed `--global-config` flag is absent. Only pure argument parsing was executed; the CLI executable, credentials and network were not invoked.

**Required remedy:** Reject bare `--` before any verification/invocation for every supported command. Putting mandatory global controls before caller arguments also avoids their being swallowed, while preserving the existing explicit-override rejection. Add a focused regression asserting pre-invocation rejection for `env`, `build`, `pull`, `inspect` and list commands, or a parser-level proof that fixed controls cannot disappear. No broad suite repetition is needed for this small guard.

## Account correction and Root verification additions

- **Target identifiers and transferred resource: ADDRESSED.** The public constants contain exactly `ym5373@gachon.ac.kr`, user `seJt7FFls0sDspdYfcS1kxEQ`, team `team_USVQhzAzs57gIGsmuHIRKv3f` / `0minseouls-projects`, and unchanged project `prj_p18qAtA4P5N0iGsJkGE28ldt3VW7`. The wrapper checks local link, actual user, team and project readback, strips inherited `VERCEL_*` identity controls and withholds CLI error output. N1 is the remaining guard defect, not a disagreement with the new target.
- **Federation correction: ADDRESSED at configuration level.** The WIF helper derives the exact new issuer/subject/team from the shared public target, retains the fixed Google project/service account and strict existing-provider mismatch guard. Root's transfer artifacts record the old principal removed, new principal present and other bindings preserved. They explicitly leave new-team runtime exchange pending.
- **Environment upload:** Reuses account verification before local secret generation and before each upload, maintains the runtime-only allowlist, and requires the canonical public origin. Management PAT/password/personal ADC remain excluded. No new private values appear in the reviewed artifacts.
- **`--queue-only` destination smoke:** The new branch creates a tracked empty analysis, never uploads/seals or enqueues a provider job, waits on its own integration outbox IDs, checks its own job/request counts are zero and deletes only its tracked analysis. It does not use a fixture provider or fixture worker. This is appropriate nonpaid evidence for destination routing/outbox/cleanup; it cannot prove paid output quality or a completed report/character flow. Normal queue reconciliation may process separately authorized work already in the production queue; the new smoke itself creates no provider work.
- **Updated WIF build probe:** Reviewed the replacement 239-character `buildCommand` artifact, superseding the earlier long version that Root identified as schema-invalid. It performs normal offline packaging, obtains an access token through the existing fail-closed Vercel auth path, requires a nonempty token, prints only `WIF_OK`, and exits nonzero without exception details on failure. It contains no inference call or runtime endpoint. Identity enforcement comes from the already-read-back Google issuer/subject/team/project/production condition rather than unsigned manual JWT parsing. A successful future build can support token-exchange evidence only, not new-team inference or queue processing.
- **Current status documentation:** The consolidated Vercel record distinguishes the currently paused transferred project from the source-account historical READY/smoke result. OAuth/operator UUID and friend chooser remain explicitly unverified.

## Verification accepted and limits

The implementer reports a final combined suite of **140 passed, 0 failed, 0 skipped**, after focused regressions. Its report candidly records an intermittent loopback `UND_ERR_SOCKET` failure in an earlier full/targeted run, followed by success without source changes; the cause remains unknown. I did not rerun those suites or relabel the intermittent failure as resolved.

The added SQL assertions were inspected along with Root's reported execution in the repository-owned `hair_sql_verify` PostgreSQL container. They run under `service_role` inside `BEGIN`/`ROLLBACK`; the normal-worker denial, empty tracked-ID denial, owned atomic claim, active lease exclusion and older excluded job preservation are real SQL assertions. Post-rollback `t|t|t` confirms local-only functions and overrides did not persist. This improves I2 evidence beyond the earlier text/fake-client test while remaining separate from a full local Supabase Auth/Storage HTTP run, which is still unexecuted.

No new out-of-scope product findings were raised. No further broad review or another review wave is requested. Root can close N1 with the small guard and focused evidence, then complete the separately authorized destination and user-owned external verification.

**Final scoped verdict: all prior findings addressed; one new Important account-boundary finding remains open.**

## N1-only corrective verification — final gate

Root explicitly authorized this additional bounded verification under the ledger's account-isolation ruling. Scope was only the two-file `vercel-terminator-fix.diff` and its appended verification evidence. No source outside that diff was re-reviewed, no tests were rerun, and no credentials, cloud tools, providers or subagents were used.

**N1: ADDRESSED.** `run()` now rejects any argument equal to bare `--` in the universal validation before either `verify()` or `invoke()`. The mandatory account flags therefore cannot be swallowed by the reproduced terminator path. Keeping the established flag ordering is acceptable because rejection is unconditional across all supported commands, including non-deploy commands. Existing target validation and identity-override guards are unchanged.

The added regression covers all seven allowed commands, both trailing terminators and terminators followed by an attempted scope override, and requires zero CLI calls. Accepted implementer evidence: the targeted regression failed on the prior code, the focused account suite passed **4/4**, and the installed CLI parser reproduction showed the original swallowed flags, fixed pre-invocation rejection, and correctly parsed repository controls on valid argv. These checks used only fake CLI responses and pure local parsing; they do not imply a new deployment or account readback.

**Final spec gate: PASS. Final quality gate: PASS.** All I1–I4, M1–M3 and N1 are addressed, with **0 open Critical, Important or Minor findings in the reviewed scope**. No new breakage was identified in the two-line guard/comment change and its focused test. This supersedes the preceding open-N1 implementation verdict only; destination deployment verification and actual OAuth/admin/share-selection obligations remain separate and pending their recorded evidence.
