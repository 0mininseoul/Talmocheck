# SDD ledger — plan: docs/superpowers/plans/2026-09-12-service-implementation.md

2026-09-12. 사용자가 화면·PRD 검토를 완료하고 구현 진행을 승인했다. 새 Supabase 프로젝트가 필요하다고 확인했다.

## 실행 위치와 기준

- Ruling: 현재 디렉터리는 Git 저장소가 아니다. `sdd-workspace`도 같은 이유로 종료 코드128을 반환했다. 계획별 자료는 `docs/superpowers/reports/`에 명시적 파일명으로 저장한다. 기존 디자인 시안은 유지하고 새 운영 경로를 작성한다. 향후 Git 초기화 시 현재 파일이 기준이 된다.
- Ruling: 사용자가 기기의 기본 계정 대신 이 레포 전용 별도 계정을 명시했다. 제공한 클립보드 PAT를 `.env.local`(600)에 저장하고 계정 전용 CLI 래퍼·AGENTS 규칙을 추가했다. 앞으로 기본 계정의 Supabase 클라우드 명령을 쓰지 않는다.
- Ruling: 호스팅이 확정되지 않아 Node 웹 프로세스와 독립 worker를 제공한다. 서버리스 요청 수명에 분석 완료를 의존시키지 않는다.

## 사전 검토

| 연결/작업 | 대조한 내용 | 판단 |
|---|---|---|
| Task1 ↔ Task2 | API/answers/report/teaser/Storage 계약 | `service-contract.md`를 기준으로 통일. 변경은 구현 보고서로 전달 |
| Task1 ↔ Task3 | SQL·worker·삭제·업로드 검증 | 실제 DB 확인과 fixture 검증을 구분 |
| Task2 ↔ Task3 | 합의한 화면·동작·오류 분기 | 시안 전용 컨트롤을 운영 화면에 넣지 않음 |
| Task1 내부 | 사진 분석·문진 합류·캐릭터 별도 생성 | 두 완료 순서, 중복·삭제·만료 충돌을 테스트 |
| Task2 내부 | 로그인 잠금·기록 재조회 | DOM 숨김으로 잠금 구현 금지. 서버가 허용한 DTO만 렌더 |
| Task3 내부 | 무료 용량·구현 상태 문서 | 예산은 가정, 공급자 연결은 별도 실검증으로 기록 |

## 진행

- Task1: `/root/service_backend` 구현 중. 기존 character12개 테스트 통과 보고. 고정 버전 의존성 설치·도메인 모듈 작성 보고. 검토 전 상태다.
- Docker Desktop을 실행했고 로컬 Docker29.7.2 응답을 확인했다. 작업자에게 로컬 Supabase 검증 가능 상태를 전달했다.
- Task2: 대기. Task1 구현/계약 검토 이후 새 작업자로 진행한다.
- Task3: Storage 용량 문서와 PRD 구현 상태 헤더/Storage 예산을 작성했다. 전체 통합 검증은 대기다.
- Ruling: PRD §8.2/§9의 메모·본인 다운로드·명시적 확인 뒤 답변 재사용·공유 취소가 초기 API 목록에서 빠져 있었다. 승인된 PRD를 기준으로 Task1/Task2에 최소 계약을 추가했다. 새 제품 기능을 제안한 것이 아니다.
- Task1 첫 구현:31/31 테스트 통과 보고, 격리 로컬 Postgres에서 SQL 권한/CAS/lease 검증. 독립 리뷰는 업로드 중 삭제 race, 만료 lease의 상태 CAS 누락, 정수리 제외 후 캐시 범위, 분석 실패 후 문진 수정 상태의4개 수정 사항을 반환했다. 원 구현자가 수정 중이다.
- 전용 계정의 유일한 조직 `YM`이 Free임을 Management API에서 확인했다. 기존 프로젝트는 중지 상태였다. 사용자의 새 프로젝트 생성·연결 요청에 따라 `hair-loss-diagnostic` (`eupycijlcomdqtnahezl`)을 Seoul에 생성했고 ACTIVE_HEALTHY를 확인했다. publishable/secret key와 새 DB 비밀번호는 `.env.local`에 비공개 저장했다. 레포 link 완료. 마이그레이션 적용은 리뷰 수정 뒤 진행한다.

## 외부 연결 상태

Supabase 새 프로젝트 생성과 계정 연결은 완료했다. DB/Storage 실제 통합 검증, Kakao 로그인·공유 키/도메인, Vertex 프로젝트/자격증명, OpenAI 키, 호스팅 및 운영자/개인정보 안내 확정이 필요하다. 현재 실제 유료 AI 호출·외부 배포·실사용자 정보 수집을 검증한 상태가 아니다.

- Task1: fix round1/5 —4개 중 SQL 잠금·실패 상태 유지2개 해결. 업로드 원장/캐시는 추가 경합 발견으로2개 재수정 요청.
- Task1: fix round2/5 —업로드 정리 전 settled 원장 snapshot, 별도 cachedObservationKey 적용. 구현자39/39 테스트 통과 보고. 두 이슈 한정 재검토 중.
- 원격 dry-run은 지정 프로젝트의 새 migration2개만 적용 대상으로 확인했다. 아직 원격 DB 변경은 없다.

- Task1: complete (Git 없음; 독립 spec/quality 및 scoped review 통과). 구현자39/39, 실제 로컬 SQL 동시성/Storage 검증 통과.
- Task2: `/root/service_frontend` 새 구현자가 public UI/API 연결 시작. 모델은 통합 작업에 맞춰 GPT5.6Sol high, no subagents.

- 지정 원격 프로젝트에 migration2개 적용 완료. 보안 advisors 경고/오류 없음. `node --env-file=.env.local tests/integration/supabase-live.mjs --project=eupycijlcomdqtnahezl` 통과: 실제 DB/Storage/Auth세션, 문진 이전 사진 job, guest 숫자 차단, 다른 계정 차단, claim RPC, 공유철회, 실제 바이트삭제. 사진은 작성한 도식, AI는 주입 fixture; Kakao OAuth/전송·유료 AI는 미검증. 임시 Auth사용자·분석·사진 제거 완료.

- Scope update: 사용자가 관리자 운영 대시보드를 추가 요청했다. PRD §11.4와 Task4에 서버 허용목록·현황/작업/Storage·삭제/공유중단·감사30일을 추가. 현재 Task2 검토 뒤 별도 worker로 구현한다. 기본 범위 선호 질문을 비동기로 열었으며 독립 작업은 계속한다.
- Task2 root CUA:390px 두사진→나이24→문진→선공개 확인. 공유 fallback 무한 microtask loop와 popup login/guest-cookie 경합 발견·수정 전달. 새guest 한사진/35세에서 fallback과 same-tab demo login→기존전체결과 정상. 남은 raw section key/기록CTA를 수정 전달했다.
- 테스트 종료한 이 레포 로컬 Supabase와 hair_sql_verify 컨테이너는 데이터 유지 상태로 중지했다. 다른 프로젝트 컨테이너와 원격 프로젝트는 중지하지 않았다.

- Scope update: 관리자 추가 답변으로 AI 요청/비용, 전체 Auth 회원, 회원별 결과/사진 조회, Amplitude를 포함했다. 앞선 개인 결과 제외 결정은 최신 사용자 요청으로 대체한다. 데이터/API(Task4)와 운영 UI(Task5)를 나눠 순차 구현·검토한다.
- Amplitude 클립보드 API 키를 `.env.local`에600으로 저장 확인. 연결 도구에서 기존 `탈모판독기`862654 확인, 대시보드 없음. 새 프로젝트는 만들지 않는다. 차트 조회 Secret Key는 비동기로 요청했고 구현은 계속한다.

- Amplitude Secret Key를 사용자 지정 클립보드에서 같은.env.local에 저장했다. 프로젝트862654 일치, US Dashboard API events/list200 확인(정의0건). 키는 출력하지 않았다. 차트 생성 시 이벤트가 없다는 응답을 받아 공식 Taxonomy API로16개 이벤트와5개 속성을 planned로 등록했다. 실제 이벤트 트래픽은 만들지 않았다.

- Task2 implementation complete:47tests total reported(39+8), root CUA 메모 저장/목록 반영·이전답변 명시확인·mobile390 검증. frontend_review가 독립 spec/quality 검토 중.
- Task4/5 사전 대조: Task4 서버 DTO·권한·집계→Task5 UI는 보고서의 API 계약으로 연결. Task4 기존 worker/provider는 paid-call usage 반환 후 기록실패로 재호출하지 않음. Task4 Amplitude 이벤트 이름/환경→Task5은 허용 속성만; 모든 운영 차트 production필터로 setup검증 제외. Task4 삭제→AI원장 연결해제/이미지 접근 즉시차단; 기존 Storage tombstone 규칙 유지.
- 공식 Taxonomy API16이벤트+5속성 등록. 실제 수집 검증용 가상 여정16이벤트(environment=integration, 개인데이터 없음) HTTP200/events_ingested16. 운영 차트는 production만 포함한다.

- Task2 fix round1/5: 독립 리뷰4개 Important(최초 pending인물 polling 시작, OAuth실패복귀, 공유시도/로그인성공 이벤트, clipboard실패시 실제URL표시). 원구현자에게 public 및 최소 server auth/event 변경·관련테스트를 허용해 수정 중. 실제공급자검증은 외부설정필요로 분리.
- Amplitude saved native charts3개와 대시보드va7mehru 생성·재조회 확인. 개인 공간 미게시, 프로젝트862654/production필터/24h퍼널 확인. 원본링크를env와operations/amplitude.md에 기록. REST 운영퍼널200/data[] 확인.

- Task2: fix round1/5 — 4 addressed, 0 open. Independent scoped review approved; frontend10/10, focused OAuth/share6/6, server45/45, syntax pass. Root CUA actual selectable share URL at320px confirmed.
- Task2: complete (no Git; snapshot→fix-round1 diff review clean). Live Kakao/paidAI remain external configuration checks; real Supabase owner/guest/media separately passed.
- Task4: fresh admin backend implementer starts next. Root owns new migration application, actual integration and docs; Task5 UI follows server API review.

- User supplied OpenAI key and Google projectgen-lang-client-0311522474. Root saved OpenAI key/project/global privately in.env.local600. OpenAI modelmetadata gpt-image-2.5-flare HTTP200, existing ADC available, ServiceUsage aiplatform.googleapis.com ENABLED HTTP200. No global gcloud config changes and no paid inference yet. After Task4 review, root will validate one request per provider with authored fixtures and real usage ledger.

- Vertex identity refinement: user asked about a dedicated service account because multiple apps share the Google project. Prepared docs/operations/vertex-identity.md and repository-local fail-closed impersonation contract. Added nonpersonal service/environment billing labels toTask4. Actual IAM creation/role binding is pending a narrowly scoped async confirmation, per SDD security-sensitive-action requirement; admin work continues. No globalGoogleauthsettings changed.
- Task4 milestone: routes/operationaladapter/newSQL/outbox/query/meter/impersonation implemented; first7HTTPfixturetests passed. NewSQL local harness hair_sql_verify restarted; actual Storage schema absent there, worker adding local-only metadata fixturestub. Real remote migration stays deferred until independent review.

- Task4 Ruling: 관리자 분석 목록의 회원 존재 여부는 권한이 없는 auth.users SQL읽기를 추가하지 않고, 제한된 후보 페이지를 Auth API로 검사한다. DTO totalScope=active-records-before-auth-check로 후보 수를 명시하고 UI는 유효 회원의 정확한 전체 결과 수로 소개하지 않는다. 비용: 삭제 계정이 섞인 페이지는 항목 수가 작을 수 있으며 후보 기준 페이지 이동을 쓴다. 상세·사진은 계정 없음/조회 실패 시 차단한다.

- User approved dedicated Vertex identity creation. Root applied inference-only custom role (aiplatform.endpoints.predict, serviceusage.services.use), hair-loss-vertex service account, scoped developer Token Creator, and IAM Credentials API. Initial token propagation denied then CLI and actual application ADC impersonation both passed. VERTEX_SERVICE_ACCOUNT saved in .env.local600; no JSON keys/global settings/other IAM bindings changed. Paid inference remains separate.

- Task4 implementation DONE_WITH_CONCERNS:81/81 tests,26/26 final focused,local SQL rollback pass. Review package22files156KB; independent Astra reviewer examining. Root actual createAnalytics query against project862654 passed all3 production-filtered parsers with valid no_data, no new ingestion.

- Task4 fix round1/5: independent review found handled timeout/network responses could queue a second paid observation. Original implementer fixing persistent ambiguity classification and retry-safe rejection distinction, with focused metering/lease regressions. External verification items stay Root-owned; actual Amplitude query already passed.
- Task4 minor (deferred): new admin/operations/amplitude/telemetry modules compress large control-flow branches into single lines. Final whole-implementation reviewer will triage formatting/extraction need.

- Task4 fix round1/5:1addressed,0open. Independent scoped review Approved;24/24 focused tests. Persistent ambiguous/noPaidRetry protects handled network failures and lease reclaim; explicit401/403/429 only retry-safe.
- Task4: complete (snapshot diff + independent scoped gate). Root applies new migration and real integration next. Deferred formatting minor remains for final review. Task5 fresh frontend worker may start.

- Task4 remote: reviewed third migration applied; real admin-live and existing supabase-live both pass. Temporary fixture cleanup complete. Actual Amplitude production queries3 returned valid no_data.
- Actual AI: exactly one Vertex and one OpenAI request passed integration; dedicated Vertex identity verified by inference. OpenAI private Storage bytes verified and local portrait visually reviewed/removed. Combined known estimate USD0.015456; retained unlinked request ledger, not invoice.
- Kakao: all three keys saved privately; domain/provider setup pending.
- Task5: initial admin desktop login and overview CUA pass; root requested helper-label spacing fix. Seeded isolated demo preview3032 running; no real data or paid AI.
- Scope update / Ruling: user selected Vercel default domain. Task6 replaces production always-on loop with Vercel durable queue-triggered bounded processing while retaining Supabase job state and paid-request guards. Cost: new beta queue dependency; callback retries/recovery, upload4.5MB limit and keyless GCP identity require specific verification. No paid plan upgrade authorized.

- Vercel project created/linked: ascentums-projects/hair-loss-diagnostic / prj_p18qAtA4P5N0iGsJkGE28ldt3VW7 (existing team Hobby, Node24, Fluid, teamOIDC). No paid upgrade, domain/deployment not yet created.
- Approved dedicated Vertex connection adapted for this Vercel production project: hair-loss-vercel/vercel-production WIF with exact owner/project IDs+subject+production condition and custom audience. Only WorkloadIdentityUser on the existing SA. No keys, preview access or other app changes. IAM readback passes; deployed token exchange pending.

- Kakao Supabase Auth provider enabled with existing user-supplied keys, readback verified. Domain allow-list and Kakao portal setup follow actual deployment. No actual OAuth/share delivery claim.

- User confirmed operator company 어센텀 (supersedes earlier 관리자 label), contact@ascentum.co.kr. Root will update production legal documents after Task5 review baseline; approved prototype remains unchanged.
- Task5 implementation handed off:96/96 complete suite,21/21 final focused. Independent admin_frontend_review running against11file121KB snapshot diff.

- Vercel production runtime environment uploaded via allowlisted script and stdin. No Supabase management PAT/DB password, Kakao REST/ClientSecret or ADC copied. APP_URL awaits verified deployment domain.

- Task5 fix round1/5: independent review returned4Important: stale photo timer restores old member detail, missing verified-session navigation guard, clickable rows lack keyboard controls, delete/revoke lacks visible pending. Original worker implementing controller-wiring regression coverage; helper-only coverage minor folded into concrete regressions.

- All allowlisted Vercel runtime env uploads completed successfully (production only). APP_URL remains pending actualdomain. Kakao developers console requires interactive user login; requested login in opened tab while implementation continues.

- Task5 fix round1/5 implementation returned all4addressed and13/13 focused. Scoped reviewer verifies52KB4file diff. No backend change or broad repeat.

- Task5 fix round1/5 review:3addressed,1open; in-flight detail GET could clear visible mutation pending state. Round2 now invalidates detail request before pending render;14/14 focused tests and independent scoped review Approved,0open. Task5 complete.
- Root legal copy updated: operator 어센텀/contact@ascentum.co.kr, actual processing and retention descriptions. Separate legal-review.diff retained for final review; approved prototype unchanged.
- Task6 starts with fresh worker; implementation-owned files snapshotted separately. Root maintains cloud setup/scripts and docs.

- Task6 Ruling: existing Supabase jobs/events/tombstones remain dispatch recovery authority; no second transactional dispatch state. Normal mutations send immediate bounded wakes; persisted work whose send fails is reconciled by daily authenticated Cron. Before paid work, a delayed recovery wake must be acknowledged; empty callbacks stop. Why: avoids conflicting business state and preserves ambiguous-paid-request guards. Cost if wrong: after a queue send outage, work may wait up to the daily reconciliation window; verify this degraded path explicitly.

- Task6 checkpoint: local build resolves3handlers/policy/assets/Sharp with no network;14focused runtime tests pass. SQL harness, HTTP both-arrival-order dispatch, image preprocessing and one final full suite remain before handoff. No deployment or extra paid call yet.

- Task6 verification checkpoint: whole suite119/119 once; stronger HTTP assertions focused2/2 afterward. Local PostgreSQL new migration/rollback assertions pass; unchanged prior storage_transfers history applied only to local harness to match remote. Official Vercel schema valid, @vercel/node5.8.9 local builder produced3Node24handlers/815files each, no env/tests/reports. Root must deploy source for Linux Sharp; local Darwin build is packaging evidence only. Final report pending.

- Task6 independent gate: spec PASS, quality PASS,0Critical/Important; minor deferred: direct production-maintenance batching/tombstone branch coverage. Local code task complete; platform privacy/region/WIF/Linux and actual deployment remain Root obligations. Review: task-6-review.md.

- Task6 reviewed migration20260912130000 applied to assigned Supabase; read-only audit16tables/25functions,0public privilege issues,private bucket0objects.
- First source deployment failed before runtime: cloud downloaded only3files and reported api/app.mjs unmatched. CLI selection did not match offline manually allowlisted packaging. Task6 rollout fix round1/5 dispatched to original worker to correct actual ignore/file-selection behavior. No paid runtime call, no successful production site yet.

- Root verified assigned defaultdomain hair-loss-diagnostic-ascentums-projects.vercel.app, set explicit production APP_URL, and updated Supabase site_url +exact/auth/callback while preserving provider credentials. Actual app build remainsfailedpendingpackagingfix; user Kakao portal login stillpending.

- Task6 rollout fix round1/5: actual CLI directory traversal exclusions fixed; independent scoped review Approved,0open. CLI52-file selection includes all handlers and excludes private paths; source redeployment resumes.

- First READY deployment dpl_AUDT9LLSckPa9zFPZ6hodpsnWkAq:52files,3Node24functions,icn1. Platform public production alias is hair-loss-diagnostic.vercel.app; team-suffixed alias remains SSO-protected. Canonical APP_URL/local PRODUCTION_APP_URL and Supabase site/callback corrected to the public alias, preserving all protections and provider credentials; config-only redeploy underway.

- Vercel actual public smoke passed. One authored Vertex request via production WIF/private queue succeeded before answers, outbox delivered, and immediate/delete+physical queue cleanup passed. EstimateUSD0.004371; totalproviderestimateUSD0.019827. No repeat paid call. Evidencevercel-live-analysis.json.
- User explicitly requested Aside CLI; delegated Kakao developer domain/callback configuration to Aside logged-in browser (session3oZpUBo5juBoIkoT), with exact key fingerprint comparison and no key/permission changes or friend message.

- USER CORRECTION: Vercel must belong to ym5373@gachon.ac.kr, not the previously selected ascentums-projects account. All further deployments paused. Root acknowledged selection error; Aside verifying exact destination identity/team read-only before project transfer/recreation. Existing Supabase remains correct and unchanged. Kakao configuration paused pending canonical ownership/domain decision.

- Wrong-account Vercel project reversibly paused; public API503 confirmed. Aside target profile verified primaryemailym5373@gachon.ac.kr/user0mininseoul, targetHobbyteam0minseouls-projects. Repo-local CLI device authentication now pending in .vercel/account; machine-global CLI untouched. Kakao app1575263 fingerprints match, domain/callbacksaved, loginOFF; noactualOAuth/share yet.

- Account correction: official transfer accepted and target project readback confirms accountId team_USVQhzAzs57gIGsmuHIRKv3f under ym5373@gachon.ac.kr. Project ID unchanged; pause retained. Repo-local CLI authentication verified and local project link corrected; machine-global credentials unchanged. Final review 4 Important/3 Minor bundled into one fresh implementation fix wave with account-boundary scripts.

- Aside Kakao setup complete for app1575263: REST key-specific Supabase callback, JS SDK domain, Share web/default domain all canonical and read back; loginON. End-user OAuth and friend selection remain distinct pending checks. Portal external-account unlink webhook warning recorded; no endpoint invented.

- Final scoped review: prior I1–I4 and M1–M3 addressed, but new Important Vercel boundary escape found: a bare `--` makes appended fixed CLI account flags positional, so the actual CLI can fall back to machine-global identity after the correct preflight. No affected command was run against cloud; reviewer reproduced only installed argument parsing.
- Ruling: permit one additional bounded account-guard correction and focused re-review despite the SDD final fix-wave cap — the confirmed escape directly violates the user's explicit account isolation requirement and cannot be accepted as a release residual. Only reject the terminator/strengthen fixed control placement and test actual argument handling; no broad review or new features. Cost if wrong: a small additional review delay; accepting it would risk deployment to the wrong account again.

- Final account-boundary correction N1 addressed: bare terminator rejected for every allowed command before CLI access. Focused4/4 and independent scoped spec/quality PASS,0open. Prior full suite140/140 remains the full-run evidence; no claim of a141-test full rerun. Final review artifacts preserved.
- Final fixture safety: only isolated loopback Supabase may use injected providers; local transactional SQL verifies bounded tracked claims, active lease exclusion and unrelated pending jobs unchanged. New local Auth/Storage full integration not run. Cloud fixture injection is no longer an accepted validation path.
- Correct-account deployment: paused state initially blocked build; after all review gates passed, exact assigned project unpaused and deployment completed. Final READY `dpl_4CSqHdzjZsGYCErSA61ciE7ffxtb`, owner `team_USVQhzAzs57gIGsmuHIRKv3f`, canonical alias unchanged,31env retained. Machine-global Vercel identity unchanged.
- Google WIF: new team production build emitted actual `WIF_OK` after token exchange. Root config restored to normal offline build; no inference requested. First local-config-only probe did not execute due to uploaded root config precedence and is recorded as unverified, not silently counted. Evidence: vercel-wif-build-verification.json and vercel-final-readback.json.
- New-team nonpaid live validation passed: public routes/config/auth gates, private queue/Cron protection, newly created EMPTY analysis outbox delivery and own physical cleanup.0providerjobs/paidcalls. Evidence vercel-live-queue.json. Historical old-team paid inference remains distinct.
- Aside directly verified deployed landing → unchecked consent screen with disabled proceed → landing return, screenshot inspected. No user consent, photo upload or Kakao message performed. Remaining user-dependent steps: actual operator OAuth, verified UUID admin allowlist and real share chooser. PRD/operations/plan synchronized with current evidence.
