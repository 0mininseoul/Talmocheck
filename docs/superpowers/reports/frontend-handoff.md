# Frontend implementation handoff · 2026-09-12

The user approved the complete screen design and PRD and requested implementation. This is Task 2; do not redesign or ask for new approval. Read `task-2-brief.md`, the full plan API table, `2026-09-12-server.md`, and relevant PRD sections. The approved source is `docs/designs/result-wireframe.html`, `prototype.css`, `landing-character.*`, `result-motion.js`, and necessary assets. Do not use the withdrawn Canvas direction.

Ownership: `public/**`, `tests/frontend/**`, and your report `docs/superpowers/reports/2026-09-12-frontend.md`. You are not alone in this codebase. Do not revert other edits or change server/package/SQL files. Coordinate necessary contract changes with root. No subagents, no Git initialization, no remote Supabase commands or provider calls. Root owns cloud setup, browser QA, and integration docs.

Use the frontend-design skill to preserve the approved appearance while producing production UI. Existing fake route selector, palette controls, carousel debug buttons, skip-analysis buttons, and dummy records must not enter the service. Keep teal/white/glass, local Pretendard, existing motions and mobile composition. `public/index.html` is served by the Express app. Route fallback supports `/`, `/capture`, `/questions`, `/analyzing`, `/result/:id`, `/records`; hash routes may be used within those paths. No framework/build tool is needed.

The API has actual Supabase and separate worker adapters. `npm run dev:demo` provides isolated memory storage, local fixture analysis, and fake login. Root will browser-test that mode on a free local port; make the fixture banner visibly distinguish this from real analysis. Avoid production preset selectors. Real startup deliberately fails until missing AI environment is configured.

Media URLs in report/teaser are owner-authorized relative `/api/media?...` URLs with **60-second expiry**. Refetch the envelope when media expires; refresh image URLs without resetting scroll, result motion, or entire view. Do not construct Storage URLs or persist photos/answers/URLs in localStorage. Do not put raw model HTML into the DOM. Stored past reports must not trigger new AI generation. Character state can update locally while the report remains readable.

Kakao current official SDK verified by root:

- `https://t1.kakaocdn.net/kakao_js_sdk/2.8.3/kakao.min.js`
- SRI `sha384-oroumrnFVE0xtgqyDZJARgERibXg2C28380uaUZz2kHDS5CR7tu20eGiOU6GkTpy`
- Set `crossorigin="anonymous"`. Initialize only a nonempty `/api/config` key.
- Prefetch server share snapshot, then call `Kakao.Share.sendDefault` synchronously on click so its picker popup is not blocked. Missing SDK/key => clear configuration/unavailable state and link-copy alternative, never fake successful sharing.
- Official docs: https://developers.kakao.com/docs/ko/kakaotalk-share/js-link . CSP already allows the SDK and its `https://sharer.kakao.com` form submission; avoid extra external scripts.

Login title: **나는 몇 살에 민둥산이 될까?**, single line, max29px with responsive container sizing. Header only landing/full/records; none consent through teaser. Full header has clickable home wordmark/tagline left, share icon right. Hero order roast → photos → progress/age metrics → 미래 니 와이프 얼굴 → report sections. Small caption under generated portrait. Footer: 탈모일 것 같은 친구한테 보내봐 + yellow Kakao share button.

Records must support actual list/date navigation, same-part/rule/condition comparison, note enum, saved JSON and own photo download, deletion, share revoke, logout, account deletion, and explicit confirmation before reusing previous answers. Full contract is in the backend report and plan. `GET /api/analyses/:id/answers` requires auth and doesn't automatically apply answers.

Test fixtures for root browser uploads are `tests/integration/fixtures/hairline.png` and `crown.png`. They are authored diagrams, not user photos. If you need browser control, coordinate with root; root is using CUA for final flow/layout verification. Write focused tests for branching/escaping/state only where meaningful and report exact commands/results.
