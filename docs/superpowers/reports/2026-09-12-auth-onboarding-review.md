# Auth, onboarding, and canonical-domain local review

Reviewed on 2026-09-13 at commit `181c85c` before any production migration or OAuth-provider change.

## Result

- `npm test`: 226 passed, 0 failed.
- `npm run build:vercel`: all three Vercel entrypoints, Sharp, public signup assets, policy pages, and bundled policy assets resolved without an external request.
- `git diff --check`: passed.
- Tracked-file secret comparison: 0 matches for non-empty private values from ignored `.env.local`.
- Package boundary: `.env.local`, `.vercel/account`, `supabase/.temp`, and `node_modules` are not tracked. `.env.example` is the intentionally tracked, value-free template.
- Two-stage Task 5 review: specification and code-quality reviewers approved the Kakao unlink correction. The final whole-change review also approved the implementation with 94/94 focused auth/privacy tests passing, no tracked secret or private-path matches, and no production dependency vulnerabilities.

## Identity and authorization review

- Kakao member and Google administrator callbacks share a guest-bound, expiring, one-use OAuth intent. The callback consumes the intent, validates a local return path, branches on the recorded provider, exchanges the PKCE code, and verifies the resulting user with Supabase `getUser()`.
- Administrator access requires a confirmed Google identity and the exact normalized allowlist email `tnsb5373@gmail.com`. Kakao members, user-metadata claims, raw UUID allowlist bypasses, and unverified or differently cased malformed addresses cannot grant administrator access.
- Member capability checks require a verified Kakao provider and a completed profile. Incomplete members cannot open full results, records, exports, notes, retries, or member shares.
- The signup page has exactly four editable required profile fields: 이름, 성별, 출생연도, and `전화번호`. Nickname, profile photo, and Kakao-account email are verified from provider data and have no value, file, or replacement input in the page.
- The onboarding POST accepts only the four editable values and two required consent booleans. Provider values are merged from the server-side stored OAuth draft; forged nickname, email, or photo-source fields are rejected.

## Withdrawal and data boundary review

- A real account withdrawal derives one consistent numeric Kakao service-user ID from the trusted Supabase identity, calls Kakao's server-side Unlink API with the server-only Admin key, and continues to local/Supabase deletion only after unlink success or Kakao's already-unlinked response.
- Missing credentials, malformed identity, timeout, network failure, unexpected body, or provider rejection produce one sanitized 503 response and leave local member data intact. Demo mode never calls Kakao.
- Account blocking, record tombstones, Storage cleanup, share revocation, and Supabase Auth deletion remain server-only. The forward migration keeps profile rows, OAuth intents, and profile-media operations behind RLS and service-role RPCs.
- Member profile PII is absent from AI requests, Amplitude event properties, share DTOs/cards, public sessions, logs, and administrator aggregates. Private media access remains owner/admin checked and short-lived.

## Redirect, origin, and runtime review

- Generated public links and the repository Vercel boundary use `https://talmocheck.vercel.app`.
- The former Vercel hostname appears only in documentation that explicitly labels historical deployment evidence.
- User-controlled return paths reject foreign origins, scheme-relative paths, backslashes, control characters, and encoded equivalents.
- Production refuses demo mode, HTTP `APP_URL`, spoofed Vercel runtime markers, mismatched Vercel account/project links, and malformed Kakao/Admin configuration.

## External verification boundary

This report covers repository-local code and tests. It does not claim that Supabase migrations, Google OAuth, Kakao consent approval, Vercel environment variables, GitHub linkage, a production deployment, or live account unlinking have completed. Those states require separate provider readback and smoke evidence.
