# 서비스 구현 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. 사용자는 2026-09-12 화면·PRD 검토 완료 및 구현 진행을 승인했다. 출시/결제/외부 프로젝트 생성은 별도 외부 설정이 필요하다.

**Goal:** 합의한 HTML 디자인을 실제 사진 업로드·병행 분석·로그인·보고서·기록·공유에 연결할 수 있는 실행 가능한 모바일 웹으로 만든다.

**Architecture:** 기존 디자인 HTML은 검토 자료로 유지하고 `public/`에 운영 UI를 만든다. Node.js HTTP 앱과 worker가 Supabase DB/Storage를 공유한다. 최신 사용자 결정에 따라 운영 배포는 Vercel: private queue callback에서 bounded worker 실행, 로컬은 독립 loop 유지. 확정 사진 묶음과 최종 문진은 별도 입력이며 DB 작업 큐에서 합류한다. 원격 자격증명이 없으면 임의 사용자 데이터를 처리하지 않는다. 로컬 검증은 명시적 개발 fixture 모드만 사용한다.

**Tech Stack:** Node.js 24, Express, Sharp, Supabase JS/SSR, Google GenAI Vertex SDK, OpenAI Images REST. 바닐라 HTML/CSS/JS를 유지해 이미 합의한 화면과 모션을 이식한다.

## 공통 계약

- API prefix `/api`. JSON 오류 `{error:{code,message}}`, 응답은 기본 `Cache-Control: no-store`.
- 환경변수: `APP_URL`, `PORT`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `GOOGLE_CLOUD_PROJECT`, `GOOGLE_CLOUD_LOCATION`, `VERTEX_MODEL`, `OPENAI_API_KEY`, `OPENAI_IMAGE_MODEL`, `KAKAO_JAVASCRIPT_KEY`, `DAILY_ANALYSIS_LIMIT`, `MAX_DAILY_AI_JOBS`, `DEMO_MODE`.
- DEMO_MODE는 development에서만 허용. production에서는 시작 실패. 실제 요청은 원격 환경설정이 모두 준비된 뒤에만 가능. 키를 UI/로그로 내보내지 않는다.
- 인증 전에는 충분한 엔트로피의 HttpOnly SameSite 쿠키 토큰을 서버에서 해시 보관한다. 로그인한 사용자나 그 guest 소유자만 자신의 분석을 접근한다. 단 guest는 선공개 DTO만 접근하며 지수/예상 나이/캐릭터 URL/전체 문진을 받지 않는다.
- 계약 `answers`: `{age:19..79,change:'none'|'hairline'|'crown'|'density'|'weak'|'unknown',symptoms:'sudden'|'patch'|'pain'|'none'|'unknown',trigger?:'illness'|'surgery'|'weight'|'none'|'unknown',father:'yes'|'no'|'unknown',fatherAge?:'under30'|'30s'|'40s'|'50plus'|'unknown',maternal:'grandfather'|'mother'|'both'|'none'|'unknown',relatives:'grandfather'|'brother'|'both'|'none'|'unknown',care:'none'|'oral'|'topical'|'procedure'|'lifestyle',careSince?:'under1'|'1to3'|'3to6'|'over6'|'unknown'}`. 필요 없는 후속 필드는 제거하고 필요한 필드 누락은 400.
- `observation`: `{hairline:{valid:boolean,R:0..4,F:0..4,summary:string,reason?:string},crown:null|{valid:boolean,C:0..4,E:0..4,summary:string,reason?:string},atypical:boolean}`. 모델 출력은 검증하고 NaN/누락/잘못된 척도를 수치로 환산하지 않는다.
- `report`: `{id,createdAt,expiresAt,scope:'hairline'|'hairline-crown',photos:[{part,url}],roast,score,hairlineScore,crownScore,expectedAge,expectedAgeLabel,age,sections:[{key,title,body}],character:{status:'pending'|'ready'|'failed',url?:string,copy?:string},ruleVersion}`.
- `teaser`: `{id,status,createdAt,expiresAt,scope,photos,roast,message?}`. 숫자 잠금은 DOM/CSS 숨김이 아니라 서버 DTO로 보장.
- Storage: 입력 10MB/장 이하, 2장. 실제 바이트로 디코딩/방향보정/EXIF 제거, 긴 변 최대 1600px, WebP 품질 82부터 70까지, 사진당 500KB 목표. 최저 품질에서도 750KB 초과면 더 작은 사진 요청. 분석에 쓰는 버전과 저장 버전 동일. 생성 PNG는 서버에서 WebP 긴 변 1280/품질80, 최대500KB로 저장. 공개 OG는 사진 없는 기본 브랜드 이미지 재사용. 생성 원본·업로드 원본 중복 영구 보관 없음. 품질 점검은 필수.
- 분석 원본 사진의 유효기간은 업로드일+30일. 보고서/캐릭터/공유 만료는 가장 이른 연결 사진 만료 이내. 접근 즉시 차단하고 worker가 Storage API로 삭제한 다음 DB 정리. storage.objects SQL 삭제로 파일이 지워진 척하지 않는다.

## Task 1: 서버·도메인·저장·작업 큐

**Ownership:** `package.json`, `package-lock.json`, `.env.example`, `.gitignore`, `server/**`(기존 이미지 모듈 호환 유지), `supabase/**`, `tests/server/**`, `Dockerfile`, `compose.yaml`. `public/`, `docs/PRD.md`는 다른 작업 소유.

- [x] 기존 character-image 테스트를 기준선으로 실행하고 의존성 버전 고정/lockfile 작성.
- [x] `server/domain.mjs`: PRD §5.3 점수, §6.3 예상 나이, §6.4 말투와 개인 정보 근거 규칙 구현. 사진2장 중 max; 없거나 실패한 crown은 null. 이상패턴은 수치 대신 안내. 34/35 경계, 모발 약화 무감점, 가족력으로 점수 불변 테스트.
- [x] `server/images.mjs`: 위 저장 규격, MIME/바이트/픽셀폭탄/손상/EXIF/해시 검증, 썸네일은 필요 시 별도 소형 파일. 원본 변형은 저장 최적화 목적이고 분석 품질을 억지로 맞추지 않는다. 출력 크기와 방향 테스트.
- [x] `server/store.mjs`와 Supabase DB SQL: guest, analyses, photos, answers, jobs, reports, shares, events, daily counters. 공개 Data API RLS 권한 제거하고 서버만 접근. 비공개 bucket. lease 원자적 claim 및 compare-and-set complete, orphan/expiry 정리. 같은 작업 중복 금지. RPC는 공개 실행 권한 제거, search_path 고정, 서버 권한만.
- [x] `server/worker.mjs`: durable 분석 작업은 모든 사진 확정 즉시, 문진 미완료여도 실행. 이미지 결과+최신답변 version으로 report 확정. 캐릭터는 별도 job. 재촬영/답변수정/삭제 후 늦은 결과는 덮어쓰지 못함. 사진 분석 실패 재시도 최대1회, 생성 timeout은 자동 재요청 금지.
- [x] `server/providers.mjs`: Vertex 이미지 관찰 구조화 요청과 실제 SDK 최신 문서 확인. OpenAI 모듈 재사용. 개인정보/원본사진을 인물 생성 API에 보내지 않음. 모델 output prompt injection은 데이터로 취급, 고정 필드만 사용.
- [x] `server/app.mjs`: 다음 API 실제 구현. Origin 검사, 요청크기 제한, guest/user별 일3회와 글로벌비용 작업 상한, 오류에 키/원문 미포함.

```text
GET /api/config -> {kakaoJavaScriptKey,demo}
GET /api/session -> {authenticated:boolean}
POST /api/analyses {consents:{adult:true,terms:true,roast:true}} -> {id}
POST /api/analyses/:id/photos multipart part=hairline|crown,file -> {part}
POST /api/analyses/:id/seal {includeCrown:boolean} -> {id,status}; durable photo job created here
PUT /api/analyses/:id/answers {answers} -> {id,status}
GET /api/analyses/:id -> teaser for guest / report envelope for login; {status:'collecting'|'analyzing'|'awaiting_answers'|'ready'|'retake'|'failed',teaser?,report?,message?}
POST /api/analyses/:id/character/retry -> {status}
DELETE /api/analyses/:id -> 204 (owner only, immediate access block)
GET /api/records -> {records:[{id,createdAt,expiresAt,scope,score,hairlineScore,crownScore,thumbnailUrl,ruleVersion}]}; login only
PATCH /api/analyses/:id/note -> short enum note; authenticated owner only
GET /api/analyses/:id/export -> saved report JSON plus currently authorized photo URLs; authenticated owner only
GET /api/analyses/:id/answers -> unexpired saved answers for explicit reconfirmation; authenticated owner only
POST /api/analyses/:id/share -> {url,title,description,imageUrl}; guest share no numbers, auth age+roast, never photo/character
DELETE /api/analyses/:id/share -> revoke existing share snapshots; owner only
GET /s/:token -> escaped public share landing + OG metadata, expired unavailable, no private data fetch
POST /api/analyses/:id/feedback {helpful:boolean} -> 204
POST /api/events {name:allowlisted,eventId,analysisId?} -> 204, optional identifiers only
GET /auth/kakao?next=/... -> Supabase OAuth PKCE, validated relative same-site return
GET /auth/callback -> exchange code, claim only current guest reports into verified user, redirect stored next
POST /auth/logout -> 204
DELETE /api/account -> owner only remove/revoke active data then auth account
```

- [x] Fixture mode is an in-process seeded/dev store ONLY behind `DEMO_MODE=true` and `NODE_ENV!=production`; fixture provider returns clearly demo data, login mock only that mode. Test executable `npm run dev:demo` serving local landing, and regular `npm start` fails with actionable setup error when keys missing.
- [x] Backend tests with mock providers/fake clock: both arrival orders, duplicate seal, wrong owner, guest numeric leaks, signed URL expiry, deletion/late worker, retries/caps, shared DTOs, answer branches. CLI help and one bounded worker cycle.
- [x] Write `docs/superpowers/reports/2026-09-12-server.md` with interfaces, tests, unmet external configuration, no secret values.

## Task 2: 제품 프론트 연결

**Ownership:** `public/**`, `tests/frontend/**`. 서버 계약 소비만; 변경 필요 시 먼저 조정.

- [x] 합의된 prototype.css, landing-character.css와 assets를 운영 경로로 옮기고 화면 선택/색상선택/샘플 상태 도구를 제거. 모든 화면 CSS는 기존 디자인 유지.
- [x] 랜딩 → 동의 → 실제 카메라/사진첩 → 로컬 preview → 업로드 확인 → 선택 정수리 → seal API → 즉시 문진. object URL 해제, 업로드 에러/재촬영, HEIC 대안.
- [x] 문진의 실제 PRD 선택지/분기, 이전 답변 수정 시 후속 무효화. 번호별 버튼 넘김 없이 누적 리스트. 제출 후 상태 polling은 실제 상태만. 준비되면 즉시 선공개.
- [x] 선공개에는 서버 teaser 필드만. 카카오 PKCE 리다이렉트는 현재 분석 경로 복귀. 로그인 취소/실패 메시지. 한 줄 ‘나는 몇 살에 민둥산이 될까?’ + 카카오/공유 아이콘.
- [x] report DTO로 전체 hero/부위별상태/문진근거/예상나이/출처/관리/기록을 렌더. 원래 순서·모션·헤더 matrix·작은 생성 안내 유지. escape text/no raw model HTML.
- [x] 캐릭터 pending/failed는 보고서열람 방해 없이 국소 갱신. 재시도는 API 요청 뒤 상태poll. 과거 보고서 same id로 fetch, 새이미지생성요청하지않음.
- [x] diary 실제 records, 같은부위/규칙만 비교, 30일 표시, 날짜항목→당시보고서, 돌아가기 스크롤복원, 기록삭제/로그아웃/계정삭제.
- [x] PRD §8.2 메모(관리 시작/계속/중단/헤어컷/기타), 보고서·본인 사진 다운로드, 이전/현재 사진 전환, 이전 답변은 사용자가 최신 내용인지 명시적으로 확인한 뒤 새 제출. 공유 링크 취소.
- [x] Kakao SDK 공식 URL과 키설정 검증. share API snapshot을 sendDefault로 보내고 SDK 준비 안 되면 명시적 실패/링크 복사대안. 자동전송없음. 공유·전환 이벤트시도와 실제전송 구분.
- [x] 시안 약관/개인정보 초안을 링크해 실제운영자 미확정 상태는 출시전설정문제로 문서화. 개인정보를 클라이언트로그/analytics/localStorage에 저장하지 않음.
- [x] DOM/브라우저 smoke: fixture full flow, 두사진/한사진, 모바일layout, 버튼/문진/polling, 결과서버DTO, diary/share/error. `docs/superpowers/reports/2026-09-12-frontend.md` 보고.

## Task 3: 통합·검토·문서

**Ownership:** 루트 README, docs/PRD.md, docs/operations/**, tests/integration/**. 리뷰 결과 수정은 원 소유 worker로 전달.

- [x] 서버/프론트 계약과 실제 fixture smoke를 비교하고 발견된 오류 수정.
- [x] 데이터 접근/잠금/expiry/job version 충돌 독립 리뷰. 로컬 SQL 적용은 Docker가 준비될 때만. 클라우드 생성·DB변경은 대상 프로젝트 확인 후 별도 수행.
- [x] Supabase 무료 용량 계산: 1GB 조직합산, 5GB+5GB 전송별한도, 20%여유, 30일 유효분석/이탈분석/공유트래픽 포함. 생성PNG중복보관금지, 진짜사진세부품질 표본 확인 전 크기목표 보장하지않음.
- [x] PRD 상태를 ‘2026-09-12 화면·PRD 합의 완료, 구현 진행’으로 갱신. 완료된 코드와 실제 cloud연동/배포 미검증을 구분.
- [x] README에 `npm install`, `npm run dev:demo`, `npm test`, real env, SQL setup/worker/delete/rotation/요금 확인 안내. `npm test` 전체 + JS syntax + browser errors 확인.

## Task 4: 관리자 데이터·AI 비용·Amplitude 서버 연결

**Ownership:** 새 worker가 `server/admin.mjs`, `server/telemetry.mjs`, `server/amplitude.mjs`, 관련 app/store/config/worker/providers/character-image 연결, 새 SQL migration, `.env.example`, `tests/admin/**`, server/README와 package test 명령을 담당한다. Task2 검토 뒤 시작. root는 PRD·공식 자료·운영 문서·실제 연결 검증 담당.

- [x] PRD §11.4 서버 요구 전체 구현. 상세 요구는 `reports/task-4-brief.md`.
- [x] 검증 세션 + 서버 관리자 허용목록. 관리 회원/기록 조회·비공개 이미지·삭제/공유중단·감사30일.
- [x] 실제 Storage/작업/기간 집계. Supabase Auth 전체 회원 페이지 목록과 회원별 저장 결과.
- [x] 외부 AI 요청 원장·usage 파싱·공식 단가 버전별 USD 추정 비용/미확인 분류. 데모 제외. worker 캐시/중복/삭제/lease 규칙 유지.
- [x] Amplitude 서버 수집 outbox/재시도, 익명→로그인 연계, 안전한 속성만. Secret Key 기반 전환·유입 차트 API와 원본 차트 링크. 브라우저 키/secret 유출 금지.
- [x] 권한/PII/누락 사용량/재시도/Storage/페이지/삭제/집계와 provider usage fixture 테스트. 원격 SQL은 root가 리뷰 후 적용.
- [x] 보고서 `reports/task-4-report.md`, Task5 API 계약 포함. npm test에 frontend/admin 테스트 포함, 서버 README 갱신.

## Task 5: 관리자 운영 화면

**Ownership:** Task4 검토 뒤 새 worker가 `public/admin.*`, 관리자 링크와 이벤트 계측을 위한 public/app의 제한적 연결, `tests/admin-ui/**`를 담당한다.

- [x] PRD §11.4 및 Task4 API로 운영 요약·AI 사용량/비용·Amplitude 유입/전환·작업·회원·회원별 결과·Storage 화면을 구현.
- [x] 기존 틸 토큰, 읽기 쉬운 desktop 정보 밀도와 모바일 대응. 시안 색상/결과 선택 도구는 넣지 않는다. 일반 사용자에게 운영 데이터를 보내지 않는다.
- [x] 비용 추정/미확인/청구 확정 구분, 데이터 없음/미연결/오류 구분, 필터·페이지·날짜·단위 표시.
- [x] 저장 결과 상세는 조회만. 삭제·공유중단 확인 UI와 성공/실패 상태, 감사 데이터는 개인정보 원문 없이 표시.
- [x] Amplitude 원본 차트 링크와 API 결과 시각화, 가입 전후 식별·참여/공유시도 이벤트 연결. 로그/analytics에 민감한 데이터를 넣지 않는다.
- [x] 운영 화면 browser CUA는 root, 의미 있는 UI 단위 검증과 보고서 `reports/task-5-report.md`는 worker.

## Preflight / 실행 기록

| 연결/범위 | 확인 |
|---|---|
| Task1 → Task2 | 위 API/answers/report 계약을 단일 기준으로 사용 |
| Task1 storage → worker | 분석/저장 같은 정규화 사진. TTL은 생성일 새로 시작하지 않음 |
| Task2 → Task3 | 디자인을 바꾸지 않고 실제 API 상태로만 진행 |
| Task1 내부 | 실제 adapter와 fixture를 분리. production demo금지 |
| Task2 내부 | 로그인 전 숫자는 DTO에 존재하지 않음 |
| Task3 내부 | 외부 credential없음은 명시, 시험하지 않은실동작 통과주장금지 |

Ruling: 현재 폴더는 Git 저장소가 아니므로 worktree/commit 과정은 적용 불가. 기존 docs 시안을 유지하고 새 public/server 경로에 구현한다. 비용은 향후 Git 초기화 시 이 파일들이 초기 기준이 된다는 점이다.
Ruling: 호스팅 미확정이므로 서버와 독립 worker를 Node 프로세스/Docker로 제공한다. 특정 서버리스 수명에 의존하지 않는다. 비용은 호스팅 선택 때 프로세스 실행 구성을 맞추는 작업이다.


## Task 6: Vercel 운영 배포 적응

사용자는 Vercel과 기본 vercel.app 도메인을 선택했다. 상세 요구사항은 docs/superpowers/reports/task-6-brief.md. Task5 독립 검토 후 새 구현자1명이 수행한다.

- [x] 기존 서비스/관리자 경로를 Vercel Node24 함수와 static assets로 배포 가능하게 구성.
- [x] Supabase durable job + private Vercel Queues wake/continuation/recovery, Amplitude-only drain와 daily retention 포함.
- [x] 10MB 원본 사진의 client preprocessing으로4.5MB 함수 제한 준수, 서버 검증 유지.
- [x] Vercel OIDC→전용 Google SA, production만, 장기 키/ADC fallback 없음.
- [x] 권한·재배달·유료 중복 차단·실패복구·업로드 테스트와 독립 scoped review.
- [x] Root: 지정 계정 `ym5373@gachon.ac.kr`으로 공식 이전, 환경변수·도메인 보존, WIF 변경 및 실제 빌드 토큰 교환, READY 배포·공개 화면·비유료 private queue/삭제 검증, PRD 동기화.
- [ ] Root/user: 운영자 실제 Kakao OAuth 왕복 후 검증된 UUID로 관리자 허용 목록 지정, 실제 공유 선택 화면 확인. 친구 전송은 별도 수신자 지시가 있어야 실행한다.
