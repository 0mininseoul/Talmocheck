# 서버와 운영 API

Node.js 24 이상에서 `npm install` 후 `npm start`와 `npm run worker`를 별도 프로세스로 실행한다. 실제 설정은 로컬의 ignored `.env.local` 또는 배포 비밀 환경에만 둔다. `npm run dev:demo`는 메모리 fixture와 내장 워커를 사용하며 실제 AI·Amplitude를 호출하지 않는다. 프로토타입은 `docs/designs/`, 서비스 UI는 `public/`, 서버는 `server/`이다.

## 운영 설정

- `ADMIN_GOOGLE_EMAILS`: Supabase `getUser()`로 확인한 Google 공급자와 검증 이메일을 함께 검사하는 쉼표 목록. production의 정확한 운영 허용값은 `tnsb5373@gmail.com`이다. 사용자 메타데이터의 이메일이나 브라우저 입력은 권한 근거가 아니다.
- `ADMIN_USER_IDS`: Supabase `getUser()`로 검증한 UUID의 선택적 쉼표 목록. production의 Google 전용 관리자 구성에서는 비워 두며, 빈 UUID 목록이 `ADMIN_GOOGLE_EMAILS`의 정확한 Google 허용 조건을 막지 않는다.
- `DEMO_ADMIN_ENABLED=true`: `DEMO_MODE=true`이면서 production이 아닌 경우의 모의 로그인에만 관리자 권한을 준다.
- `KAKAO_ADMIN_KEY`: 실제 카카오 회원 탈퇴 때 서버가 연결 해제 Admin API에만 사용하는 32자리 비밀키. 브라우저·공개 설정·로그에 전달하지 않는다. 누락되거나 연결 해제가 실패하면 로컬 자료 삭제 전 고정 오류로 중단한다. 데모에서는 사용하지 않는다.
- `VERTEX_SERVICE_ACCOUNT`: 선택적 전용 서비스 계정 이메일. `GOOGLE_CLOUD_PROJECT`와 같은 프로젝트여야 한다. 기존 ADC로 30분 impersonation 자격을 얻어 해당 계정만 사용하며 실패 시 원본 ADC 계정으로 되돌아가지 않는다. 전역 gcloud 로그인이나 ADC 파일을 변경하지 않는다. 비어 있으면 런타임 ADC를 사용한다.
- `AMPLITUDE_API_KEY`, `AMPLITUDE_SECRET_KEY`: 수집 및 Dashboard REST 조회용 서버 비밀. `AMPLITUDE_REGION=US|EU`, 프로젝트 ID와 차트 링크는 `.env.example` 참고. 미설정 이벤트는 local 상태로만 남고 나중에 키를 추가해도 재전송하지 않는다.
- `NODE_ENV=production`의 실제 서버 이벤트만 운영 차트에 포함한다. 브라우저가 environment를 덮어쓸 수 없다. 프로젝트 timezone을 검증하기 전에는 `unknown/project-default`로 표시한다. DB 운영 기간은 KST, 기존 일일 작업 제한은 UTC이다.

관리 API와 UI 구현 계약은 `docs/superpowers/reports/task-4-report.md`에 있다. `/api/admin/session` 외 관리자 API는 검증된 로그인과 허용 목록이 필요하다. `GET`에도 Origin/Fetch Metadata를 확인하고 모든 응답을 `private, no-store`로 보낸다. 일반 소유자 사진 경로는 관리자 권한을 자동으로 인정하지 않는다.

개별 결과와 사진은 저장된 snapshot을 읽는다. 조회는 유료 AI를 실행하지 않는다. 관리자 이미지 링크는 관리자 UUID에 묶인 60초 서명이며 매번 회원·분석 삭제/만료·정확한 파일 소속을 검사한다. 상세 조회와 운영 조치는 30일 감사 기록을 남긴다. 분석 삭제는 즉시 접근을 차단하고 `202 deletion_pending`을 반환한다. 물리 Storage 정리는 기존 tombstone 워커가 수행한다.

## AI 원장과 추정 비용

서비스용 실제 `createProviders()` 호출에는 `requestMeter()`를 전달해야 한다. 워커는 유료 요청 시작을 DB에 먼저 기록하고, provider 응답 사용량을 파싱·이미지 저장 전에 정산한다. 사용량이 없거나 모델·토큰 내역이 불명확하면 비용은 `null`이다. 실패·timeout을 0원으로 단정하지 않는다. 캐시로 실제 요청을 생략하면 원장 행도 없다. observation과 character 요청은 각각 기록되며 재시도는 새 UUID를 사용한다.

Vertex는 `retryOptions.attempts=1`이며 label은 `service=hair-loss-diagnostic`와 서버 환경 값으로 고정된다. 응답 사용량 기록에 실패해도 유료 호출을 반복하지 않는다. 처리 도중 죽은 요청은 pending/unknown으로 남는다. Timeout·네트워크 단절·서버 오류 등 과금 여부를 확정할 수 없는 요청은 ambiguous/unknown으로 기록하고, 처리된 오류와 만료 lease 회수 모두에서 자동 재호출을 차단한다. 인증 거절(401/403)·요청 한도 거절(429)처럼 명확히 거절된 응답만 기존 한도 안에서 재시도할 수 있다. 사용량을 받은 뒤 파싱·저장이 실패한 observation도 자동 유료 재시도하지 않는다.

원장은 공식 Standard USD 토큰 단가의 모델·지역·확인일 snapshot을 갖는다. Vertex의 candidates+thoughts를 한 번씩 계산하고 캐시 입력을 분리한다. OpenAI text/image 입력과 image 출력을 구분하며, 캐시 modality나 text output 단가가 불명확하면 추정하지 않는다. 공급자의 확정 청구서와 연결되어 있지 않다. 데모는 실제 합계에서 제외한다. 원장·감사·이벤트·outbox는 30일 보관하며 분석/계정 삭제 시 원장 연결을 제거한다.

## 이벤트 전달

`POST /api/events`는 허용된 이름·UUID·제한된 첫 유입 속성만 받는다. 점수, 문진, 사진, 이메일, 원문 URL, 공유 token, 분석 UUID는 외부 이벤트로 보내지 않는다. 로그인 전후 guest device HMAC은 유지하고 로그아웃 시 guest cookie를 회전한다. lifecycle 성공 이벤트는 서버가 고유 transition ID로 발행하며 같은 이름의 기존 client 신호는 무시한다.

요청은 DB outbox 저장까지만 기다린다. 별도 워커는 AI job 유무와 관계없이 outbox를 25개씩 lease하며 HTTP V2로 전송한다. 재시도는 최대 5회이고 stable insert_id를 유지한다. 400 계열은 429를 제외하고 종료한다. 429/5xx/네트워크 실패는 지수 backoff를 사용한다. 운영 조회는 고정 Dashboard REST 경로만 사용하고 10초 timeout, 최대 동시 3요청, 60초 cache를 적용한다.

## 검증

```sh
npm test
```

테스트는 모든 provider·Auth HTTP를 모의 처리한다. 서버/프론트엔드/관리 테스트를 포함한다. `tests/admin/database-check.sql`은 로컬 Postgres fixture용이며 Storage table stub을 사용한다. 실제 Supabase RLS/Storage/Auth, ADC impersonation, AI 응답, Amplitude 수집/조회 검증은 별도의 승인된 통합 단계다. 원격 CLI는 반드시 `node scripts/supabase-account.mjs ...`를 쓴다.

`server/generate-character.mjs`는 기존 단독 이미지 생성 CLI이며 서비스 원장을 자동 연결하지 않는다. 서비스 비용 추적·검증에는 보고서의 metered provider 호출법을 사용한다. 공통 인물 분기는 `docs/designs/character-policy.js`이고 `score`, `expectedAge`로 정해진 가상 성인 portrait 지시만 사용한다. 실제 사용자의 두피 사진·답변은 OpenAI 이미지 프롬프트에 포함하지 않는다.

## Vercel deployment

The Node24 adapter, private queue consumer, daily authenticated maintenance, keyless Vertex identity and production-only configuration are documented in [vercel-runtime.md](../docs/operations/vercel-runtime.md). Run `npm run build:vercel` for the offline entrypoint/assets/Sharp check. Deploy source so Vercel installs Linux-native dependencies; do not upload a macOS prebuilt bundle. The standalone web/worker/demo commands above retain their local behavior.
