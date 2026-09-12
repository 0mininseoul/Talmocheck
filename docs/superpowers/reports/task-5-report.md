# Task 5 report — DONE_WITH_CONCERNS

Implemented the separate administrator operations UI and corrected browser-owned acquisition/product events to the Task 4 ownership contract. The UI is local and fixture-tested. Root owns deployment and continued real-provider validation. I did not read credentials, call cloud/provider APIs, use a paid model, run browser automation, create a subagent, or perform Git operations.

## Changed files

- New: `public/admin.html`, `public/admin.css`, `public/admin.js`, `public/admin-core.js`, `tests/admin-ui/admin-core.test.cjs`, this report.
- Changed: `server/app.mjs` only to serve `/admin`; `public/app.js` for precise client event ownership, safe first-touch acquisition, and the authorized admin link; `public/app-core.js` for acquisition sanitation; `public/privacy.html` for the actual Amplitude data/region/retention description; `tests/frontend/app-core.test.cjs`; `package.json` test inclusion.
- Preserved: all admin APIs, auth logic, workers, providers, SQL migrations, approved `docs/designs/`, and `.env.local`.

## Implemented behavior

- `/admin` is a dense desktop operations ledger with a 390px responsive rail, keyboard-operable controls, horizontally scrolling table regions, explicit loading/empty/error/retry states, and no private data before the session confirms admin access. Guest, verified nonadmin, unconfigured, demo-disabled, no-data, partial failure, and API failure states remain distinct.
- Separate overview, AI usage, Amplitude acquisition, analyses/jobs, Auth members, stored detail, and Storage views use only Task 4 endpoints. Period controls use 1/7/30 days. KST operational windows, UTC daily-job cap, Amplitude date-selection UTC, and unknown/project-default timezone are labeled separately.
- Overview distinguishes environment configuration from verified provider connectivity and identifies last processing time as an operation timestamp. Storage shows this project bucket's actual object bytes/counts and expiry/deletion snapshots, never organization plan quota.
- AI shows the known USD estimate alongside unknown-cost request count and invoice-disconnected state. Zero known estimates remain distinct from null costs. The paged ledger exposes pending, response-received, succeeded, failed, and ambiguous states; no re-run control exists for pending or ambiguous requests.
- Amplitude shows range uniques separately from daily values, an ordered 24-hour cohort funnel, and source uniques without summing overlapping sources. Individual chart errors do not erase successful charts. `no_data` remains a normal result. Only allowlisted HTTPS Amplitude links are rendered.
- Auth members come from the paged server list, including accounts with no analyses. Exact UUID lookup is labeled as such. Per-user analyses remain independently paginated. `totalScope=active-records-before-auth-check` is shown as an authentication-check-before candidate count, and a blank page with `hasMore=true` keeps its Next control.
- Stored analysis detail reads the server DTO without regeneration. It displays status, note, Korean labels for supported answer/photo enums, safe raw fallback for unknown enums, scores, report wording, sections, photos, and character status/image. Signed media refreshes before expiry and once after an image failure while preserving the selected analysis; switching views/member/analysis aborts and rejects stale work.
- Share revoke and analysis delete require an exact date/ID confirmation. Cancel creates no request. Share revoke keeps detail available. Delete clears private detail immediately and reports access blocked separately from physical Storage cleanup pending.
- Browser events now emit only `landing_view`, `participation_clicked`, `teaser_view`, `login_started`, `report_view`, `share_attempted`, and `record_view` at their exact client triggers. Server-owned lifecycle emissions were removed. Successful render events deduplicate per visit/result, share prefetch emits nothing, and login navigation uses a keepalive request.
- Landing first touch sends only locally validated `utm_source`, `utm_medium`, `utm_campaign`, and `document.referrer` hostname. It never sends full URLs, paths, email, answers, scores, photos, or tokens. Logout identity rotation remains server-owned.

## Validation

- Focused after implementation: `node --test tests/admin-ui/*.test.cjs tests/frontend/*.test.cjs` → **21 tests, 21 passed, 0 failed**. Covers guest/member/admin access classification, known-zero vs unknown cost, errors without fake zero, stale navigation and cancellation, destructive cancel/confirm paths, empty `hasMore` pages, period selection, media refresh, safe Amplitude URLs, server/client event ownership, safe acquisition, and actual `/admin` HTML serving.
- Syntax: `node --check public/admin.js && node --check public/admin-core.js && node --check public/app.js && node --check server/app.mjs` → passed.
- Required one-time broad suite: `npm test` → **96 tests, 96 passed, 0 failed, 0 skipped** (1.335s).
- After the final keepalive-only event change, the affected focused suite was rerun: `node --test tests/admin-ui/*.test.cjs tests/frontend/*.test.cjs` → **21/21 passed** (674.8ms). Per the brief, the broad suite was not repeated.
- Root reported CUA checks on the isolated seeded demo at desktop 1280px and mobile 390px: explicit demo admin login/overview, a member with no analyses, member to three dated records to stored photos/report, delete confirmation cancel preserving detail, and the empty AI ledger/no-invoice state worked. This is Root-provided browser evidence, not a provider-live claim from this implementer.

## Root preview and external limits

- Preview route: `/admin`. Guest must use `/auth/kakao?next=/admin`; admin navigation also appears in the normal service header only after an authenticated `/api/admin/session` response confirms `admin:true`.
- Contract paths exercised by the UI: `/api/admin/session`, `/overview`, `/ai-usage`, `/ai-requests`, `/analytics`, `/jobs`, `/analyses`, `/users`, `/users/:id`, `/analyses/:id`, `/media`, and the two exact DELETE paths.
- Real provider billing remains estimated because no invoice/FX connector exists. Configured Vertex/OpenAI still does not mean successful authentication or inference. Root reported the new remote SQL, real Auth/Storage integration, and three production Amplitude queries passing/no-data, but deployment configuration and continued provider verification remain Root-owned.
- Concern: private media uses the contract's 60-second signed URLs and one failure-driven refresh. A real browser/provider run should continue to check long-open detail behavior after deployment because fixture tests cannot reproduce CDN, clock-skew, or cookie transport behavior.

## Self-review

Checked all Task 5 event names against the ownership table, searched `public/app.js` for forbidden server lifecycle emissions, verified no retry UI for ambiguous requests, and re-read the rendering paths for escaped server text, candidate pagination, configuration wording, timezone labels, and mutation cleanup. The self-review found and fixed navigation-discard risk for `login_started` by adding `keepalive`, one-retry media state being reset during refresh, missing stored note visibility, raw enum labels, and cramped helper text.

## Independent review fix round 1/5 — DONE

Addressed all four review findings within `public/admin.js`, `public/admin-core.js`, `public/admin.css`, and `tests/admin-ui/admin-core.test.cjs`.

- Private media refresh now belongs to a selected kind, ID, and generation. Selecting another analysis, member, view, or closing the drawer clears the scheduled refresh and invalidates even a cancellation-racing callback. Selection changes also clear the previous detail/member state before the next response.
- A shared admin state controller keeps navigation, period/filter/page controls, UUID lookup, detail reads, and mutations inert until `/api/admin/session` resolves to verified admin. A session error renders its own “권한 다시 확인” action, which reruns session verification rather than an admin data loader. Guest and nonadmin gates remain intact if rail controls are clicked.
- Member and analysis rows now contain native focusable buttons with date/ID-based accessible names. Pointer-only clickable table rows were removed.
- Confirmed mutations enter an explicit pending state in the visible drawer: both affected action buttons disable, the drawer exposes `aria-busy`, and a live status announces pending. A failure restores actions and leaves an inline failure status; success is announced by the existing live toast. The state controller prevents duplicate mutations. Cancel still performs no request.
- Added concrete regressions for analysis A timer firing after member B selection, pending/error/member/admin session transitions, mutation deduplication, and actual page wiring for generation guards, native row buttons, session retry, and pending action controls.

Validation after the final fix: `node --check public/admin.js && node --test tests/admin-ui/*.test.cjs` → **13 tests, 13 passed, 0 failed**. Final focused rerun `node --test tests/admin-ui/*.test.cjs` → **13 tests, 13 passed, 0 failed, 0 skipped** (347.8ms). Per the Task 5 brief and review instruction, the 96-test broad suite was not repeated for this focused review fix.

## Independent review fix round 2/5 — DONE

Closed the remaining mutation/detail race in `public/admin.js` and `public/admin-core.js`. Mutation start now uses the shared `performMutation` sequence to invalidate the active detail request gate before it clears scheduled media refreshes and announces pending status. A detail GET that was already running therefore fails its current-token check and cannot rebuild the drawer with enabled actions while its DELETE is pending. The original success/failure announcements and duplicate-mutation guard remain unchanged.

Added a deferred GET/deferred DELETE regression using the same exported orchestration called by the page. The test starts analysis A refresh, begins share DELETE, resolves the stale GET first, verifies pending-disabled state remains, then resolves DELETE and verifies the mutation state clears. Page wiring asserts that `runMutation` uses this tested sequence.

Focused validation only, per review instruction: `node --check public/admin.js && node --check public/admin-core.js && node --test tests/admin-ui/*.test.cjs` → **14 tests, 14 passed, 0 failed, 0 skipped** (558.0ms). No broad suite, browser, cloud, legal-file, or unrelated-scope changes were made.
