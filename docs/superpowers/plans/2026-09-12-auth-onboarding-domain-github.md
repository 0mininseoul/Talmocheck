# Auth, Onboarding, Domain, and GitHub Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add real Kakao member onboarding, Google-only administrator authentication, migrate the canonical origin to `talmocheck.vercel.app`, submit Kakao consent-item review evidence, and connect the existing Vercel project to the private `0mininseoul/Talmocheck` repository.

**Architecture:** Keep Supabase Auth as the OAuth session authority. Add a server-only member profile boundary that gates product reports until required Kakao onboarding is complete, while the admin boundary accepts only a verified Google identity on the configured email allowlist. Apply external configuration only after the code and schema pass local review, then deploy once, verify the new origin, and submit Kakao review from the real production screen.

**Tech Stack:** Node.js 24, Express, Supabase Auth/Postgres/Storage, vanilla HTML/CSS/JS, Vercel Functions, Kakao Developers, Google Auth Platform, GitHub CLI.

---

### Task 1: Add profile validation and administrator identity rules

**Files:**
- Create: `server/onboarding.mjs`
- Modify: `server/config.mjs`
- Modify: `server/admin.mjs`
- Test: `tests/server/onboarding.test.mjs`
- Test: `tests/admin/admin.test.mjs`

- [ ] **Step 1: Write failing validation and authorization tests**

Add tests that exercise this public contract:

```js
const valid = {
  nickname: '탈모체크', email: 'member@example.com', name: '홍길동',
  gender: 'male', birthyear: '2000', phoneNumber: '+821012345678',
  profileImageSource: 'kakao', termsAccepted: true, privacyAccepted: true,
};
assert.deepEqual(validateOnboarding(valid, {now: Date.parse('2026-09-12')}), valid);
assert.throws(() => validateOnboarding({...valid, phoneNumber: ''}), /전화번호/);
assert.equal(isAdmin({userId: admin, email: 'tnsb5373@gmail.com', emailVerified: true, providers: ['google']}, config), true);
assert.equal(isAdmin({userId: admin, email: 'tnsb5373@gmail.com', emailVerified: true, providers: ['kakao']}, config), false);
```

- [ ] **Step 2: Run focused tests and confirm the new contracts fail**

Run: `node --test tests/server/onboarding.test.mjs tests/admin/admin.test.mjs`  
Expected: FAIL because `server/onboarding.mjs` and Google-email authorization do not exist.

- [ ] **Step 3: Implement the validation module and configuration parser**

Export focused helpers with no storage or Express dependency:

```js
export const KAKAO_SCOPES = Object.freeze([
  'profile_nickname','profile_image','account_email','name','gender','birthyear','phone_number',
]);
export function validateOnboarding(input, {now = Date.now()} = {}) { /* normalize exact fields; throw AppError on invalid data */ }
export function verifiedIdentity(user) {
  return {
    userId: user.id,
    email: String(user.email || '').trim().toLowerCase(),
    emailVerified: Boolean(user.email_confirmed_at),
    providers: Array.isArray(user.app_metadata?.providers) ? user.app_metadata.providers : [],
  };
}
```

Parse `ADMIN_GOOGLE_EMAILS` as normalized exact emails and reject malformed entries at startup. Keep UUID authorization as an optional secondary allowlist. Update `isAdmin()` to require a valid UUID and either an existing UUID match or a verified Google provider plus exact email match. Never read `user_metadata`.

- [ ] **Step 4: Run focused tests**

Run: `node --test tests/server/onboarding.test.mjs tests/admin/admin.test.mjs`  
Expected: PASS.

- [ ] **Step 5: Commit the domain boundary**

```bash
git add server/onboarding.mjs server/config.mjs server/admin.mjs tests/server/onboarding.test.mjs tests/admin/admin.test.mjs
git commit -m "feat: define member onboarding and admin identity rules"
```

### Task 2: Add durable member profiles and private profile media

**Files:**
- Create with `npx supabase migration new member_profiles`: the exact migration file path printed by the Supabase CLI
- Modify: `server/store.mjs`
- Modify: `server/operations.mjs`
- Test: `tests/server/store.test.mjs`
- Test: `tests/integration/local-boundary-check.sql`

- [ ] **Step 1: Generate the migration file using the installed Supabase CLI**

Run: `npx supabase migration new member_profiles`  
Expected: CLI prints the exact new file under `supabase/migrations/`. Use only that returned path in the remaining steps and commit.

- [ ] **Step 2: Write failing store and SQL boundary tests**

Cover profile create/read/update, incomplete profile gating, profile-photo replacement, account deletion, no `anon`/`authenticated` table or function access, and server-only administrator lookup. Assert that profile fields never enter analysis documents or events.

- [ ] **Step 3: Run focused tests and confirm failure**

Run: `node --test tests/server/store.test.mjs`  
Expected: FAIL because profile methods do not exist.

- [ ] **Step 4: Implement the schema and store methods**

The generated migration must create this server-owned shape with RLS enabled and public privileges revoked:

```sql
create table public.member_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  document jsonb not null,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.member_profiles enable row level security;
revoke all on public.member_profiles from public, anon, authenticated;
```

Add `getProfile(userId)`, `saveProfile(userId, document)`, `replaceProfilePhoto(userId, bytes)`, and profile cleanup to both `MemoryStore` and `SupabaseStore`. Store one private normalized profile image under `profiles/{userId}/avatar.webp`; remove the previous object only after the replacement commit succeeds. Extend account deletion to remove the profile and its object.

- [ ] **Step 5: Verify JS and transactional SQL boundaries**

Run: `node --test tests/server/store.test.mjs`  
Expected: PASS.  
Run the existing isolated local Supabase SQL harness with the generated migration followed by `tests/integration/local-boundary-check.sql` inside a rollback transaction.  
Expected: ordinary roles cannot read or mutate member profiles; server operations succeed.

- [ ] **Step 6: Commit the storage boundary**

```bash
git add supabase/migrations server/store.mjs server/operations.mjs tests/server/store.test.mjs tests/integration/local-boundary-check.sql
git commit -m "feat: store private member profiles"
```

### Task 3: Split Kakao member OAuth from Google administrator OAuth

**Files:**
- Modify: `server/app.mjs`
- Modify: `server/admin.mjs`
- Modify: `.env.example`
- Test: `tests/server/app.test.mjs`
- Test: `tests/admin/admin.test.mjs`

- [ ] **Step 1: Write failing OAuth flow tests**

Assert that `/auth/kakao` requests only configured Kakao scopes, persists provider and return path in secure short-lived cookies, and redirects an incomplete member to `/signup`. Assert that `/auth/google?next=/admin` requests Google, never claims guest analyses, and rejects non-admin or non-Google users. Assert that callback cancellation never reflects provider error text.

- [ ] **Step 2: Run focused tests and confirm failure**

Run: `node --test tests/server/app.test.mjs tests/admin/admin.test.mjs`  
Expected: FAIL on missing Google route and onboarding redirect.

- [ ] **Step 3: Implement provider-specific OAuth and callback routing**

Use the existing server-side PKCE client:

```js
await req.auth.auth.signInWithOAuth({
  provider: 'kakao',
  options: {redirectTo: `${origin}/auth/callback`, skipBrowserRedirect: true, scopes: enabledKakaoScopes.join(' ')},
});
await req.auth.auth.signInWithOAuth({
  provider: 'google',
  options: {redirectTo: `${origin}/auth/callback`, skipBrowserRedirect: true, queryParams: {login_hint: 'tnsb5373@gmail.com'}},
});
```

Store provider in an HttpOnly, Secure, SameSite=Lax callback cookie. After code exchange, call `getUser()`, convert it through `verifiedIdentity()`, and branch:

- Google: require `next === '/admin'` and `isAdmin()`, never claim guest data, then redirect to `/admin?auth=success`.
- Kakao: save safe provider values as an incomplete profile draft and redirect to `/signup` with a server-validated return path until `completed_at` exists.

Gate authenticated report, records, share, export, answers reuse, account UI, and profile endpoints on completed Kakao onboarding. Keep guest teaser access unchanged.

- [ ] **Step 4: Add onboarding and profile-photo endpoints**

Implement:

```text
GET  /api/profile/onboarding
POST /api/profile/onboarding
POST /api/profile/photo
```

The POST validates all seven fields and both policy consents, records fixed policy versions, then claims the guest analysis exactly once and returns `{complete:true,next}`. Profile photo upload uses the existing decoded-image defenses and a one-file limit. No endpoint returns another user's profile or a provider token.

- [ ] **Step 5: Run focused and authorization tests**

Run: `node --test tests/server/onboarding.test.mjs tests/server/app.test.mjs tests/admin/admin.test.mjs tests/server/upload-race.test.mjs`  
Expected: PASS.

- [ ] **Step 6: Commit OAuth and API work**

```bash
git add server/app.mjs server/admin.mjs .env.example tests/server/app.test.mjs tests/admin/admin.test.mjs
git commit -m "feat: add Kakao onboarding and Google admin login"
```

### Task 4: Build the production signup screen and administrator Google CTA

**Files:**
- Create: `public/signup.html`
- Create: `public/signup.css`
- Create: `public/signup.js`
- Create: `public/assets/google-symbol.svg`
- Modify: `public/admin.js`
- Modify: `public/app.js`
- Modify: `public/app.css`
- Modify: `server/app.mjs`
- Test: `tests/frontend/signup.test.cjs`
- Test: `tests/admin-ui/admin-core.test.cjs`

- [ ] **Step 1: Write failing DOM contract tests**

Assert explicit labels and required states for nickname, profile image, email, name, gender, birthyear, phone, terms, and privacy. Assert no entered values are written to localStorage, console, analytics, or URL. Assert the admin gate contains `/auth/google?next=/admin` and no Kakao login link.

- [ ] **Step 2: Run UI tests and confirm failure**

Run: `node --test tests/frontend/signup.test.cjs tests/admin-ui/admin-core.test.cjs`  
Expected: FAIL because signup files and Google CTA do not exist.

- [ ] **Step 3: Implement the signup document**

Use a single-column form with native labels and fieldsets:

```html
<form id="signup-form" novalidate>
  <input name="nickname" autocomplete="nickname" required maxlength="30">
  <input name="profilePhoto" type="file" accept="image/jpeg,image/png,image/webp">
  <input name="email" type="email" autocomplete="email" required>
  <input name="name" autocomplete="name" required maxlength="50">
  <fieldset><legend>성별 <em>필수</em></legend><!-- male/female radio --></fieldset>
  <input name="birthyear" inputmode="numeric" pattern="(?:19|20)\d{2}" required>
  <input name="phoneNumber" type="tel" autocomplete="tel" required>
  <label><input name="termsAccepted" type="checkbox" required> 이용약관 동의</label>
  <label><input name="privacyAccepted" type="checkbox" required> 개인정보 수집·이용 동의</label>
  <button>동의하고 가입 완료하기</button>
</form>
```

Keep the approved white/teal product language, clear required badges, inline errors, input preservation on server errors, busy state, and a disabled submit until native validity and both consents pass. Treat the profile photo as satisfied when the server returns a valid Kakao image; otherwise require a local file before enabling submission. `/signup` without a session still renders the real empty form for review evidence; submission receives a login-required message.

- [ ] **Step 4: Implement the signup controller and admin CTA**

Fetch the profile draft, populate only returned fields, preview a selected photo through an object URL, upload the photo, submit the normalized JSON, revoke object URLs, and navigate only to the safe server-returned path. Replace the admin gate link with a Google icon and `Google로 관리자 로그인`.

- [ ] **Step 5: Run UI tests and browser smoke locally**

Run: `node --test tests/frontend/signup.test.cjs tests/admin-ui/admin-core.test.cjs`  
Expected: PASS.  
Run the demo server and inspect 390px and desktop signup views, keyboard tab order, inline errors, disabled CTA, and the admin Google CTA.  
Expected: no horizontal overflow and no console errors.

- [ ] **Step 6: Commit the UI**

```bash
git add public/signup.html public/signup.css public/signup.js public/assets/google-symbol.svg public/admin.js public/app.js public/app.css server/app.mjs tests/frontend/signup.test.cjs tests/admin-ui/admin-core.test.cjs
git commit -m "feat: add required member signup screen"
```

### Task 5: Align privacy, terms, PRD, and domain constants

**Files:**
- Modify: `public/privacy.html`
- Modify: `public/terms.html`
- Modify: `docs/PRD.md`
- Modify: `docs/operations/admin.md`
- Modify: `docs/operations/vercel-setup.md`
- Modify: `docs/operations/service-setup.md`
- Modify: `README.md`
- Modify: `scripts/vercel-account.mjs`
- Modify: `tests/vercel/account.test.mjs`
- Test: `tests/frontend/signup.test.cjs`

- [ ] **Step 1: Write failing policy and origin tests**

Assert that the privacy page names all seven fields, purposes, required status, retention until account deletion, Kakao/Supabase processors, and user rights. Assert that generated links and `VERCEL_TARGET.origin` use only `https://talmocheck.vercel.app`.

- [ ] **Step 2: Run focused tests and confirm failure**

Run: `node --test tests/frontend/signup.test.cjs tests/vercel/account.test.mjs`  
Expected: FAIL on old origin and missing policy content.

- [ ] **Step 3: Update policies and project documentation**

Make the policy table match the approved specification exactly. State that profile data is retained until account withdrawal, analysis media remains on the existing 30-day policy, and no member profile field is sent to AI or Amplitude. Add a real account-withdrawal path and contact `contact@ascentum.co.kr`.

Update canonical URLs and status prose without rewriting historical deployment evidence. Preserve the project ID and Vercel team boundary; change only the canonical origin constant.

- [ ] **Step 4: Run focused tests**

Run: `node --test tests/frontend/signup.test.cjs tests/vercel/account.test.mjs`  
Expected: PASS.

- [ ] **Step 5: Commit policies and canonical origin**

```bash
git add public/privacy.html public/terms.html docs/PRD.md docs/operations README.md scripts/vercel-account.mjs tests/vercel/account.test.mjs tests/frontend/signup.test.cjs
git commit -m "docs: align signup privacy and canonical origin"
```

### Task 6: Run the complete local review gate

**Files:**
- Modify only if a failing check identifies an in-scope defect.
- Record: `docs/superpowers/reports/2026-09-12-auth-onboarding-review.md`

- [ ] **Step 1: Run syntax, unit, integration-boundary, and build checks**

Run: `npm test`  
Expected: all tests pass.  
Run: `npm run build:vercel`  
Expected: three Node entrypoints, Sharp, public signup assets, and policies resolve without network access.

- [ ] **Step 2: Run a credential and package-boundary scan**

Compare every sensitive value from ignored `.env.local` against tracked files without printing values. Verify `.env*`, `.vercel/`, `supabase/.temp/`, local runtime files, and `node_modules/` are untracked.  
Expected: zero sensitive-value matches and zero private paths.

- [ ] **Step 3: Review the diff for auth and privacy regressions**

Check callback CSRF/PKCE continuity, exact provider branching, complete-profile gates, `app_metadata` use, account deletion, RLS/public grants, media ownership, PII logging, analytics properties, open redirects, and old-domain string occurrences.  
Expected: zero open Critical/Important findings.

- [ ] **Step 4: Record and commit verification evidence**

```bash
git add docs/superpowers/reports/2026-09-12-auth-onboarding-review.md
git commit -m "test: verify auth onboarding boundaries"
```

### Task 7: Create and push the private GitHub repository

**Files:**
- Verify: `.gitignore`
- Verify: current Git index

- [ ] **Step 1: Verify the exact GitHub identity and repository absence**

Run: `gh api user --jq '{login,id}'`  
Expected: login `0mininseoul`.  
Run: `gh repo view 0mininseoul/Talmocheck --json name,visibility`  
Expected: not found before creation.

- [ ] **Step 2: Create the private repository and push `main`**

Run: `gh repo create 0mininseoul/Talmocheck --private --source=. --remote=origin --push`  
Expected: private repository created and current `main` pushed over HTTPS.

- [ ] **Step 3: Verify remote identity and visibility**

Run: `git remote -v` and `gh repo view 0mininseoul/Talmocheck --json nameWithOwner,visibility,defaultBranchRef,url`  
Expected: only the intended remote, `PRIVATE`, default branch `main`.

### Task 8: Apply Supabase schema and configure Google authentication

**Files:**
- Private local update: `.env.local`
- Record: `docs/superpowers/reports/supabase-google-auth-setup.json`

- [ ] **Step 1: Inspect current Supabase Auth settings and migration drift using the repository account wrapper**

Confirm project `eupycijlcomdqtnahezl`, current site URL, callback allowlist, Kakao provider, Google provider, and remote migration list. Do not use the machine-global Supabase account.

- [ ] **Step 2: Create a dedicated Google Web OAuth client**

In Google Auth Platform for `gen-lang-client-0311522474`, create `talmocheck-admin` with origin `https://talmocheck.vercel.app` and redirect `https://eupycijlcomdqtnahezl.supabase.co/auth/v1/callback`. Request only `openid`, email, and profile. Save the client ID and secret only to ignored `.env.local`; do not print them.

- [ ] **Step 3: Apply the reviewed member-profile migration**

Run the repository-scoped Supabase CLI migration command after a dry-run identifies only the generated migration.  
Expected: one new migration, no reset or unrelated project change.

- [ ] **Step 4: Configure Supabase Auth**

Set Google provider client ID/secret, Site URL `https://talmocheck.vercel.app`, and exact additional redirect `https://talmocheck.vercel.app/auth/callback`. Preserve Kakao credentials. Keep the old origin temporarily only until the new production callback succeeds, then remove it.

- [ ] **Step 5: Read back security state**

Verify Google enabled, Kakao unchanged, URLs exact, new table RLS enabled, no public privileges, no profile rows created by setup, and advisors have no new security errors. Store only public identifiers and booleans in the report.

### Task 9: Configure Vercel, connect GitHub, and deploy production

**Files:**
- Private Vercel environment update
- Record: `docs/superpowers/reports/talmocheck-vercel-deployment.json`

- [ ] **Step 1: Verify the target Vercel account and current domain**

Use `scripts/vercel-account.mjs` to confirm `ym5373@gachon.ac.kr`, team `0minseouls-projects`, existing project ID, `talmocheck.vercel.app`, and the current Git connection state. Do not use global Vercel authentication.

- [ ] **Step 2: Update production environment**

Set `APP_URL=https://talmocheck.vercel.app` and `ADMIN_GOOGLE_EMAILS=tnsb5373@gmail.com` through the guarded environment helper. Preserve all other production values and keep secrets out of output.

- [ ] **Step 3: Connect the existing project to GitHub**

Use the correct-account Vercel dashboard or supported project API to connect `0mininseoul/Talmocheck`, production branch `main`. Do not create another Vercel project. Read back repository owner/name and branch.

- [ ] **Step 4: Deploy the reviewed `main` to production**

Run: `node scripts/vercel-account.mjs deploy --prod --yes`  
Expected: READY deployment owned by the exact team and aliased to `talmocheck.vercel.app`.

- [ ] **Step 5: Verify the live origin without paid AI calls**

Check landing, empty signup, privacy, terms, admin Google CTA, config, session, unauthenticated admin denial, Kakao and Google redirect destinations, private queue/Cron rejection, and zero provider jobs created by the smoke. Confirm generated share URLs use the new origin. Do not upload a real photo or send a message.

### Task 10: Submit Kakao consent-item review with Aside CLI

**Files:**
- Create: `docs/superpowers/reports/kakao-consent-review-evidence.pdf`
- Record: `docs/superpowers/reports/kakao-consent-review.json`

- [ ] **Step 1: Inspect app 1575263 through the logged-in Aside browser**

Read current JavaScript SDK domain, representative domain, share web/default domain, policy URLs, login redirect, consent-item states, and review prerequisites. Preserve settings already equal to `talmocheck.vercel.app`.

- [ ] **Step 2: Update remaining old-domain settings**

Change only stale service/share/policy URLs to `https://talmocheck.vercel.app` and read them back. Keep the provider callback at the assigned Supabase callback.

- [ ] **Step 3: Capture real empty signup evidence**

Using the deployed `/signup`, capture service name, all seven empty required fields, both required agreements, privacy link, completion CTA, completed-account destination, logout, and withdrawal path. Ensure no personal values, cookies, tokens, or browser chrome identifying the user appear. Assemble one PDF under 20 MB.

- [ ] **Step 4: Submit all seven consent items as required**

Apply for nickname, profile image, Kakao Account email, name, gender, birth year, and Kakao Account phone number. Use the exact purposes from the approved privacy table and upload the evidence PDF. Confirm that required/optional levels match the screen.

- [ ] **Step 5: Record the accepted submission state**

Read back application receipt/status and exact requested items. Record submission time, app ID, fields, domains, policy URLs, and review status without credentials or personal data. Report `submitted` separately from `approved`.

### Task 11: Final end-to-end handoff

**Files:**
- Modify: `docs/PRD.md`
- Modify: `docs/operations/admin.md`
- Modify: `docs/operations/vercel-setup.md`
- Modify: `docs/superpowers/reports/service-progress.md`

- [ ] **Step 1: Test administrator Google login with the operator**

Have the user complete Google OAuth as `tnsb5373@gmail.com`. Verify `/api/admin/session` returns authenticated/admin and the dashboard loads. Do not store or display the Google provider token.

- [ ] **Step 2: Verify Kakao behavior at the current approval state**

Before consent approval, confirm the service does not request unconfigured scopes and can reach the manual signup form. After approval, confirm the seven consent items populate when available and missing phone/profile data stays editable. Do not send a Kakao message.

- [ ] **Step 3: Update factual implementation status**

Record code/test/deployment success, GitHub URL and Vercel link, actual Google login status, Kakao submission status, remaining approval dependency, and any still-unverified share chooser. Keep historical old-domain evidence identified as historical.

- [ ] **Step 4: Commit and push the final status**

```bash
git add docs/PRD.md docs/operations/admin.md docs/operations/vercel-setup.md docs/superpowers/reports/service-progress.md docs/superpowers/reports
git commit -m "docs: record Talmocheck auth rollout"
git push origin main
```
