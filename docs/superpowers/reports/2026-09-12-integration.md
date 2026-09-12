# Service integration evidence · 2026-09-12

## Actual dedicated Supabase project

- User supplied the separate account PAT. It is stored in ignored `.env.local` with mode0600; cloud CLI uses `scripts/supabase-account.mjs` and never changes machine-default login.
- Organization YM (`inyjqriyikkxuycctpbq`), verified Free; new project `hair-loss-diagnostic` (`eupycijlcomdqtnahezl`), Seoul, ACTIVE_HEALTHY.
- Dry-run showed exactly two migrations. Both were applied after backend review approval: `20260912080326_service_backend.sql`, `20260912081849_review_upload_and_queue_guards.sql`.
- `db advisors --linked --type security --level warn --fail-on error`: no issues.
- `db advisors --linked --type performance --level warn --fail-on error`: no issues.
- `tests/integration/database-audit.sql`: all11 app tables have RLS; anon/authenticated have no direct table access. All7 service RPCs deny anon/authenticated execution and are security invoker. Bucket `analysis-private` is private.

## Real service integration

Command:

```sh
node --env-file=.env.local tests/integration/supabase-live.mjs --project=eupycijlcomdqtnahezl
```

Passed against actual Supabase DB, Storage, and Auth sessions. Two temporary test accounts were created without email delivery; authored hair diagrams were uploaded. The photo job completed before answers were submitted, then the report and independent character job completed. AI providers were injected local fixtures: this is not evidence of real AI quality or paid provider access.

Verified guest payload excludes numeric/full/character data, guest and authenticated strangers cannot retrieve the owner's report or image, claim RPC associates the existing guest analysis with a verified test Auth user, full owner report/media and records are available, public sharing is revocable, and deletion immediately blocks media. Worker cleanup physically removed Storage bytes and upload ledger rows. Temporary accounts, analysis, and files were removed. Read-only audit confirmed0 objects/0 stored bytes in this new project's bucket after cleanup; this is not organization-wide billing usage.

Kakao OAuth round-trip, Kakao friend selection/message delivery, production hosting and ongoing cleanup execution remain unverified. Vertex/OpenAI one-call validation is recorded below.

## Local backend evidence

Backend implementation report records39/39 tests, local PostgreSQL CAS/lease/permission checks, two-connection SQL concurrency, and actual local Supabase Storage integration. Independent reviewer approved fixes for upload/delete races, immutable observation cache identity, queue expiry locking, and terminal failure state. Root did not substitute fixture evidence for cloud checks above.

## Browser/UI evidence

Pending Task2 implementation and CUA flow/layout verification.

## 추가 UI 확인

Root CUA로 localhost:3030 개발 fixture에서 아래 동작을 확인했다.

- 두 사진/24세 흐름과 한 사진/35세 흐름, 필수 동의·업로드·seal 이후 문진·선공개·같은 탭 로그인·본인 전체 결과.
- 모바일390px 로그인 제목 한 줄, 카카오/공유 아이콘, 모달 공유 대안 닫기 뒤 로그인 복귀.
- 기록 메모 PATCH 완료 후 ‘기록 메모를 저장했어요.’ 표시 및 다시 조회한 목록의 ‘헤어컷’ 반영.
- 이전 답변 재사용은 확인 모달을 먼저 거치고, 새 촬영 후 문진 항목을 다시 보여주며 마지막 제출을 요구한다.
- 같은 사용자로 두 번째 기록 생성 뒤 실제2개 목록과 같은부위/규칙 비교를 확인. 조건 checkbox 전에는 차이/사진 비교가 없고 확인 뒤 현재/이전 사진 switch와0%p 표시.
-320px 전체 결과 hero의 문구·사진·두 수치가 가로 넘침 없이 표시된다.390px 기록 비교 화면도 확인했다.
- media 서명 expires값이 사용 중 갱신되고 메모·화면 상태가 유지된다. Captured browser console error/warn 없음.
- 보고서 다운로드 링크 클릭의 CUA download-event 대기는 timeout. 별도 공식 locator.downloadMedia 호출은 오류 없이 반환했다. 파일 매니저에서 저장 파일을 확인했다고 주장하지 않는다. export 실제 응답은 서버 통합 테스트로 확인했다.

## Amplitude 실제 연결

전용 프로젝트862654의 사용자 제공 API/Secret Key로 Dashboard API200. Taxonomy16이벤트/5속성 등록200. 가상 검증 여정16이벤트(개인정보 없음, environment=integration) 수집200. 운영필터는 environment=production이므로 검증 여정은 운영 차트에서 제외된다. nativechart3개와 dashboardva7mehru를 개인공간에 저장하고 프로젝트/필터/순서형24h/멤버십을 재조회했다. 운영 REST funnel200/data[]는 아직 실유입이 없음을 뜻하며 고객 전환율을 산출하지 않았다.

- Task2 fix round1 CUA: 320px demo report의 상단 공유 버튼 → fallback dialog에 실제 선택 가능한 URL이 표시됨을 AX와 screenshot으로 확인. 긴 URL은 카드 안에서 줄바꿈되고 닫기 후 보고서로 정상 복귀. 사용자 클립보드를 유지하기 위해 복사 버튼은 누르지 않았다. OAuth 서버 수정은 이 CUA 실행의 구 서버 프로세스에 아직 반영하지 않았으므로 실제 OAuth 검증으로 주장하지 않는다.

- Amplitude 운영 필터 실제 segmentation API 읽기: 방문자 HTTP200 `series:[[0]]`, `seriesCollapsed:[[{setId:"",value:0}]]`, `seriesLabels:[0]`, `xValues:["2026-09-12"]`; source event-group-by HTTP200 빈 series/labels와 같은 xValues. 전체 고유 사용자 값은 seriesCollapsed이며 일별 합계를 전체 고유 사용자로 쓰지 않는다. 이 확인은 이벤트를 추가하지 않았다. 브라우저 직접 대시보드는 로그인 화면으로 이동해 화면 검토는 보류했으며 API/connector 저장·정의 재조회는 완료됐다.

## AI connection preflight

User-provided key saved privately; OpenAI GET /v1/models/gpt-image-2.5-flare returned200. Google Cloud project `gen-lang-client-0311522474`: existing Application Default Credentials token available; Service Usage GET for aiplatform.googleapis.com returned200/ENABLED. No global account/project settings changed. This is authentication/configuration evidence, not successful paid inference or measured model quality. Paid requests wait until the Task4 request ledger is reviewed.

- Vertex publisher model metadata GET returned200: `publishers/google/models/gemini-3.5-flash`, launchStage GA. Metadata only; no inference. Installed Google GenAI retry policy defaults5attempts; Task4 instructed to set attempts1 so approved queue retries and provider-request ledger stay aligned.

## 전용 Vertex 계정 실제 연결

사용자 승인 후 `hair-loss-vertex@gen-lang-client-0311522474.iam.gserviceaccount.com`을 생성했다. 프로젝트 역할은 추론·서비스 사용의 두 권한만 있는 custom role이다. 선택한 개발자에게 대상 service account 한정 Token Creator를 부여했다. IAM 전파 후 CLI와 앱의 기존 ADC 기반 `vertexAuthOptions().authClient.getAccessToken()` 모두 통과했다. 토큰은 출력·저장하지 않았다. 레포 `.env.local`에 계정 이메일만 추가했고600을 유지했다. 유료 추론·이미지 품질 검증과 구분한다.

## 관리자 Amplitude 쿼리 실제 검증

Task4의 실제 `createAnalytics`를 프로젝트862654의 서버 키로 호출했다. 방문·24시간 순서 퍼널·유입소스 세 쿼리 모두 공급자 응답 파싱에 성공했으며 `no_data`였다. `environment=production` 필터, Amplitude 원본 링크, 프로젝트 시간대 미확정/조회 날짜 UTC 표시를 확인했다. 별도 합성 이벤트16개는 integration 환경이므로 운영 차트에 포함되지 않는다. 추가 수집 이벤트는 보내지 않았다.


## Reviewed admin backend and actual integrations

- Applied reviewed migration20260912091718_admin_operations.sql to the designated project; three migrations now deployed.
- Actual `tests/integration/admin-live.mjs --project=eupycijlcomdqtnahezl` passed: guest401/member403/admin, no-analysis members, saved report/answers/private photos, media tamper and auth deletion denial, bounded pagination, revoke and immediate deletion block. Exact disposable fixtures removed.
- Existing `supabase-live.mjs` passed again after that migration (real Auth/DB/Storage; injected AI only). Schema audit:15 app tables RLS, no anon/authenticated table access;20 app functions service-role only, empty search_path; private bucket. Auth advisor separately reports leaked-password protection disabled; DB tests do not claim that setting changed.
- Real `createAnalytics()` queries for visitors/funnel/sources against Amplitude862654 parsed valid production-only no_data. No new events ingested.

## Actual metered provider calls

`tests/integration/providers-live.mjs` made exactly one request per provider, with explicit project/provider guards and no automatic retries.

- Vertex gemini-3.5-flash: dedicated identity,1420 prompt +223 thoughts +26 candidate tokens, estimated USD0.004371. Authored diagram rejected for image quality as expected; connection/usage verification only.
- OpenAI gpt-image-2.5-flare:159 input text +343 output image tokens, one image; estimated USD0.011085. Normalized WebP853×1280,57862bytes, actual private Storage upload/read byte equality passed. Root viewed the fictional adult portrait and removed the temporary local preview. Only one appearance variant was checked.
- Combined known estimate USD0.015456; not an invoice. Safe evidence is provider-live-vertex.json and provider-live-openai.json. Temporary remote analyses/media removed; nonidentifying usage remains under30day retention.
- Kakao JavaScript/REST/Client Secret all stored privately in.env.local600. OAuth/provider/domain configuration still pending deployment.
- User selected Vercel with a default vercel.app domain. Task6 will adapt durable worker dispatch, upload limits and OIDC federation; deployment is not yet completed.

Final remote fixture audit after both AI calls: analyses0, auth.users0, private objects0/bytes0, AI ledger2 with analysis/user links0.

Kakao Supabase provider enabled with supplied REST key and Client Secret; Management API readback confirms enabled and matching client ID. Site URL/allow-list retained until real deployment domain exists. This is configuration only, not OAuth round-trip or friend delivery verification.

## Vercel deployed runtime evidence

Source deployment dpl_6x2XUecUGA19v4zi79CjsVHgJVnF is READY at https://hair-loss-diagnostic.vercel.app. Runtime metadata confirms three Node24 functions, icn1, maxDuration300, and private queue/v2beta trigger. Linux build resolved Sharp, handler imports, policy and assets. The team-suffixed alias retains Vercel SSO; the shorter assigned public alias is canonical. Supabase site URL and exact/auth/callback match it.

Reviewed fourth SQL migration20260912130000 is installed. Audit:16tables/25functions, no anon/authenticated privilege leaks; private bucket. Actual public smoke verifies service/legal/admin pages, operator/contact, guest/admin/stranger boundaries, exact Supabase Kakao authorization destination, Origin rejection, private queue POST404 and unauthenticated Cron401. Unknown static paths return the exact public SPA shell; no private source is served. Vercel normalizes the login redirect to307.

One authored Vertex observation through the deployed API and private queue passed before any questionnaire answers: request ebc590ec-03e9-4132-99ad-e09b60f7bf27,1669total tokens, estimated USD0.004371. The authored diagram correctly reached retake; this proves deployed WIF, processing and usage accounting, not diagnostic accuracy. No paid retry. Integration telemetry outbox delivered to Amplitude. HTTP deletion blocked access immediately and queue cleanup physically removed the fixture. Evidence:vercel-live-public.json,vercel-live-analysis.json,vercel-deployment.json.

Total real provider checks to this point:Vertex2,OpenAI1,known estimate USD0.019827 (not invoice). All use authored/fictional inputs. SERVICE_ENVIRONMENT remains integration during verification; it is an analytics label only. The delayed recovery callback and final production label switch remain to be checked. Kakao developer settings are now being completed through the user-requested logged-in Aside session; actual user login/admin UUID and friend-selection remain separate.

Client preprocessing: actual local browser accepted6,492,756byte authored noise PNG; multipart553,116bytes and server-normalized WebP503,416bytes. No worker/provider ran in that fixture. Temporary file/browser/server cleaned. See large-upload-fixture.json.
