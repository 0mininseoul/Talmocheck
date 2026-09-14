# 실제 서비스 연결 순서

2026-09-13. 합의한 화면·PRD를 구현하고 production 연결을 검증했다. 사용자 전용 Supabase 프로젝트, private GitHub 저장소, 지정 Vercel 프로젝트, 관리자 Google OAuth와 카카오 앱 설정을 연결했다. 카카오 개인정보 동의항목은 심사 중이며 실제 회원 가입 왕복은 승인 뒤 확인한다. 비밀값은 이 문서에 기록하지 않는다.

## 1. Supabase 새 프로젝트

사용자가 이 레포에 별도 Supabase 계정을 지정하고 클립보드의 access token을 `.env.local`에 보관하도록 요청했다. 그 토큰으로 `YM` 조직의 Free 플랜과 기존 프로젝트 중지 상태를 확인한 뒤 새 프로젝트를 생성했다. Free 프로젝트는 소유자/관리자로 속한 조직을 통틀어 활성2개 한도가 적용되며 일시 중지된 프로젝트는 제외된다. [공식 과금 안내](https://supabase.com/docs/guides/platform/billing-on-supabase)

생성한 프로젝트는 **hair-loss-diagnostic** (`eupycijlcomdqtnahezl`), Seoul(`ap-northeast-2`)이다. 생성 응답에서 `ACTIVE_HEALTHY`를 확인했다. 기존 프로젝트를 재설정하거나 중지하지 않았다. [프로젝트 대시보드](https://supabase.com/dashboard/project/eupycijlcomdqtnahezl)

이 레포의 클라우드 CLI 명령은 반드시 `node scripts/supabase-account.mjs ...`로 실행한다. 전역 CLI 로그인을 바꾸지 않고 `.env.local`의 계정 토큰을 명시적으로 주입한다. Supabase 연결 도구나 기기의 기본 로그인은 다른 계정일 수 있으므로 자동으로 사용하지 않는다. 프로젝트 URL·publishable/secret key·DB 비밀번호도 `.env.local`에 저장하며 파일 권한은600이다.

프로젝트 생성 후 필요한 값은 프로젝트 URL, publishable key, 서버 전용 secret key다. publishable key도 현재 구조에서는 서버 Auth 어댑터에 사용한다. 브라우저에 Supabase secret/service-role key를 전달하지 않는다. 데이터베이스 비밀번호나 키를 명령 출력에 남기지 않는다.

`supabase/migrations/`의 검토된 SQL 5개를 지정 프로젝트에 적용했다. 실제 DB/Storage/Auth 세션 통합에서 사진 업로드·다운로드·물리 삭제, 비로그인 숫자 차단, 다른 계정 접근 차단, guest 연결 RPC, 공유 철회와 관리자 권한을 확인했다. DB 권한·정책 검증은 통과했고 Auth advisor의 비밀번호 유출 방지 비활성 경고는 별도로 남아 있다. 실제 AI 요청은 아래에 기록한 각 1회 검증을 완료했다. Google 관리자 OAuth 왕복은 확인했고 Kakao 회원 OAuth와 메시지 전송은 아직 검증하지 않았다.

```sh
node scripts/supabase-account.mjs db push --linked --dry-run --skip-vault
node scripts/supabase-account.mjs db advisors --linked --type security --level warn --fail-on error
```

## 2. 카카오 로그인과 공유

로그인과 공유는 필요한 키가 다르다.

| 용도 | 필요한 설정 | 저장 위치 |
|---|---|---|
| 카카오 로그인 | REST API key(client ID), Kakao Login client secret | Supabase Auth의 Kakao provider 설정 |
| 카카오톡 공유 | JavaScript key, 허용된 웹 도메인·서비스 링크 | 서버 `KAKAO_JAVASCRIPT_KEY`로 전달하고 공개 설정 API에서 브라우저 SDK 초기화 |

카카오에 등록할 로그인 callback은 Supabase의 `https://eupycijlcomdqtnahezl.supabase.co/auth/v1/callback`이다. Supabase Site URL과 허용 redirect에는 `https://talmocheck.vercel.app`, `https://talmocheck.vercel.app/auth/callback`을 등록한다. 서로 다른 두 callback을 혼동하지 않는다. 회원 OAuth는 닉네임·프로필 사진·카카오계정 이메일·이름·성별·출생연도·카카오계정(전화번호)의 7개 항목을 모두 카카오에 요청한다. 승인 전에는 미승인 scope를 요청하지 않는다. [Supabase Kakao 설정](https://supabase.com/docs/guides/auth/social-login/auth-kakao)

2026-09-13 readback에서 JavaScript SDK 도메인·대표 도메인·제품 링크·로그아웃 URI를 `https://talmocheck.vercel.app`으로, 로그인 Redirect URI를 위 Supabase callback으로 확인했다. 닉네임·프로필 사진·카카오계정 이메일은 카카오 필수 동의로 설정해 production OAuth scope에 먼저 반영했다. 이름·성별·출생연도·카카오계정(전화번호)은 가입 링크, 개인정보 처리방침, 회원가입 화면 PDF와 항목별 목적을 첨부해 추가 기능 심사를 신청했다. 화면에서는 `전화번호`로 표시한다. 비즈니스 정보와 개인정보 동의항목이 모두 심사 중이므로 승인 전까지 이 4개 scope는 production에서 요청하지 않는다. [2026-09-13 연결 기록](../superpowers/reports/2026-09-13-production-auth-deploy.md)

공유 버튼은 클릭 시 카카오 공식 SDK의 친구·채팅방 선택 화면을 연다. 앱이 친구 목록을 직접 수집하거나 자동 전송하지 않는다. 공유 데이터는 먼저 준비해 클릭 시 팝업을 여는 동작이 브라우저에서 차단되지 않게 한다. SDK 호출 성공을 메시지 전송 완료로 기록하지 않는다. 실제 모바일 카카오톡·미설치 브라우저·취소·도메인 오류를 각각 확인한다. [Kakao JavaScript 공유](https://developers.kakao.com/docs/ko/kakaotalk-share/js-link)

## 2.1 회원가입과 관리자 로그인

닉네임·프로필 사진·카카오계정 이메일·이름·성별·출생연도·전화번호의 7개 항목을 모두 카카오에 요청한다. 승인 후에는 별도 회원가입 입력 화면 없이 카카오 API에서 직접 조회·검증·저장하고 전체 결과로 이동한다. 촬영 전 동의 또는 기존 회원 동의를 확인한 뒤 게스트 결과를 계정에 연결한다. 필수 정보가 누락되면 카카오에 다시 로그인해 제공에 동의해야 한다. 프로필 사진은 허용된 카카오 CDN에서만 가져오며 임의 업로드를 허용하지 않는다. 프로필은 AI와 Amplitude로 보내지 않으며, 카카오 연결 해제를 확인한 뒤 탈퇴 처리한다.

관리자 Google OAuth에는 전용 Google Cloud 프로젝트 `talmocheck-admin-auth`의 별도 Web client를 사용한다. Vertex AI 프로젝트와 분리했다. 허용 origin은 `https://talmocheck.vercel.app`, Google에 등록한 Supabase callback은 `https://eupycijlcomdqtnahezl.supabase.co/auth/v1/callback`이다. Supabase Google provider를 활성화했고 관리자 CTA는 `/auth/google?next=/admin`만 사용한다. 2026-09-13 `tnsb5373@gmail.com`으로 production 왕복, 허용된 관리자 화면과 데이터 로드를 확인했다.

## 3. Vertex AI와 OpenAI

Vertex AI 프로젝트, 허용 리전, 사용할 모델 ID를 고정하고 서버 실행 환경에 Application Default Credentials 또는 호스팅의 서비스 계정 신원을 설정한다. 사진 분석은 이 서버 신원으로 실행하며 브라우저에는 Google 자격증명을 전달하지 않는다. 모델은 구조화 관찰만 반환하고 점수·나이·개인화 카피는 검증된 서버 규칙으로 조립한다.

OpenAI 키는 서버 `OPENAI_API_KEY`에 설정한다. 기본 인물 모델은 PRD의 `gpt-image-2.5-flare`이며 변경 시 지원 옵션과 가격을 함께 확인한다. 인물 생성에는 고정된 가상 성인 인물 연출 프롬프트만 보내고 사용자의 사진·문진·계정 식별자는 보내지 않는다. 실패 후 무조건 재요청하지 않으며 서버 시도 횟수와 하루 AI 작업 예산을 확인한다.

실제 키 연결 뒤에는 동의한 테스트 사진으로 최소한의 표본을 확인하고 작업별 사용량과 비용을 기록한다. 개발 fixture가 통과했다는 이유로 사진 품질·추론 정확도·유료 호출을 검증 완료로 표시하지 않는다.

현재 연결 사전 확인: OpenAI 키는 이 레포에 저장됐고 `gpt-image-2.5-flare` 모델 metadata 요청이200으로 확인됐다. Google Cloud 프로젝트는 `gen-lang-client-0311522474`, location은 `global`이다. 기존 ADC, Vertex API 활성화, `gemini-3.5-flash` GA 모델 metadata를 확인했다. 전용 Vertex 계정으로 실제 관찰1회와 OpenAI 생성1회를 검증했고 사용량 기반 예상 비용을 기록했다. [연동 증거](../superpowers/reports/2026-09-12-integration.md)를 따른다.

여러 앱이 같은 Google Cloud 프로젝트를 사용하므로 [Vertex 전용 계정 구성](./vertex-identity.md)으로 호출 신원을 분리한다. 로컬 `VERTEX_SERVICE_ACCOUNT`는 전역 gcloud 설정을 바꾸지 않고 해당 레포에서만 사용하며, 인증 실패 시 개인 계정으로 우회하지 않는다. 전용 계정/IAM 적용 여부는 해당 문서의 확인 상태를 따른다.

## 4. 웹과 worker 호스팅

사용자는 Vercel과 기본 vercel.app 도메인을 선택했다. 운영에서는 Supabase의 저장된 작업을 private Vercel Queue 호출로 처리하며 로컬에서는 기존 웹·worker 프로세스를 유지한다. 지정 계정의 기존 Vercel 프로젝트를 private GitHub `0mininseoul/Talmocheck`의 `main`에 연결했고, canonical `https://talmocheck.vercel.app` production 배포와 주요 경로를 확인했다. 상세 배포 상태는 [설정 기록](./vercel-setup.md)을 따른다.

모든 선택 사진이 확정되면 문진 제출 전에 분석을 시작한다. 함수 호출은 유료 작업을 최대1개 처리하고, 중복 전달·타임아웃·만료된 작업 잠금에서도 유료 요청 원장을 확인한다. 이미지 생성 대기 때문에 이미 준비된 보고서 열람을 늦추지 않는다.

큐 전달 실패 때도 DB의 작업·이벤트·삭제 요청을 보존한다. 정상 경로는 즉시 실행하고 전달 장애의 누락 작업은 인증된 일일 Cron으로 재확인한다. 접근 차단과 실제 파일 삭제 완료를 구분해서 확인한다. Supabase 실제 저장량·전송량과 [무료 용량 기준](./supabase-capacity.md)을 함께 본다.

## 5. 실제 서비스 안내 확정

운영자 명칭은 어센텀, 문의처는 contact@ascentum.co.kr로 확정했다. 운영 경로의 개인정보처리방침·이용약관에 이 정보와 구현된 처리·보관 방식을 반영했다. 합의된 `docs/designs` 시안은 별도 보존한다. 동의 화면의 농담이 법적 권리 포기로 적용되는 것처럼 구현하지 않는다. 서비스가 지우는 자료와 외부 공급자의 로그/백업 보관을 구분한다.

## 6. Amplitude와 관리자

사용자가 만든 Amplitude 프로젝트862654의 API/Secret은 이 레포 `.env.local`과 지정 Vercel 프로젝트의 production 비밀 환경변수에 저장했다. US Dashboard API와 테스트 이벤트 수집, 운영 필터가 적용된 [대시보드](https://app.amplitude.com/analytics/gatita/dashboard/va7mehru)와 차트3개 저장을 확인했다. [Amplitude 설정](./amplitude.md)에 이벤트 정의와 정확한 집계 단위가 있다. 관리자의 차트 조회 Secret을 브라우저에 전달하지 않는다.

[관리자 운영 설정](./admin.md)은 회원/분석/사진 권한, AI 사용량 추정, 삭제와 공유 중단을 설명한다. 관리자는 회원 카카오 로그인과 분리한 Google OAuth를 사용하며 `ADMIN_GOOGLE_EMAILS=tnsb5373@gmail.com`의 정확한 검증 이메일만 허용한다. production에서는 `ADMIN_USER_IDS`를 비운다. 로컬 데모 관리자 옵션은 운영 인증의 대체 수단이 아니다.

## 연결 후 확인할 흐름

- 새 방문: 랜딩 → 동의 → 사진1/2장 → 문진 중 사진 분석 → 총평 → 카카오 로그인 → 기존 보고서 열림.
- 권한: 다른 브라우저/계정에 보고서·사진이 공개되지 않음. 비로그인 JSON에 숫자·인물 URL이 없음.
- 공유: 로그인 전 숫자 없는 카드, 로그인 후 예상 나이 중심 카드, 원본 사진 제외, 링크 취소·만료.
- 기록: 날짜별 고정 결과·메모·다운로드·삭제, 같은 부위/조건/규칙만 비교, 재조회로30일 기한 연장 없음.
- 작업: 사진/문진 완료 순서 역전, 재촬영 후 이전 작업 완료, 생성 실패와 제한된 재시도, 삭제 이후 늦은 완료.
- 보관: 접근 차단만 확인하지 않고 실제 Storage 바이트가 제거되는 것까지 확인.

## 로컬 격리 통합 검사

`supabase-live.mjs`와 `admin-live.mjs`는 이름을 유지하지만 이제 공유 클라우드 프로젝트에서 실행할 수 없다. 전용 로컬 프로젝트 `hair-loss-fixture-isolated`, URL `http://127.0.0.1:55431`과 DB 식별 함수가 일치해야 첫 데이터 변경을 시작한다. 일반 `claim_job`은 이 DB에서 거부되고 fixture 전용 원자적 claim만 해당 실행의 분석 ID를 선택한다. cleanup도 추적한 ID만 처리한다. `SERVICE_ENVIRONMENT`는 격리 수단이 아니다.

```sh
node tests/integration/prepare-local-runtime.mjs
supabase start --workdir tests/integration/.local-runtime
supabase db reset --local --workdir tests/integration/.local-runtime
node --env-file=.env.integration.local tests/integration/supabase-live.mjs --local-fixtures
node --env-file=.env.integration.local tests/integration/admin-live.mjs --local-fixtures
supabase stop --workdir tests/integration/.local-runtime
```

`.env.integration.local`에는 이 로컬 인스턴스의 키만 저장하고 파일 권한을600으로 제한한다. `SUPABASE_URL=http://127.0.0.1:55431`, `SUPABASE_PROJECT_REF=hair-loss-fixture-isolated`, 로컬 `SUPABASE_PUBLISHABLE_KEY`, 로컬 `SUPABASE_SECRET_KEY`, 로컬용 `IP_HASH_SECRET`이 필요하다. `.env.local`이나 클라우드 키를 불러오지 않는다. provider는 코드에서 fixture로 주입하고 Amplitude 키를 비운다. 로컬 CLI의 일반 키 이름은 anon/service_role일 수 있으며 각각 publishable/secret 환경 변수에 매핑한다. 로컬 프로젝트를 원격에 link/push하지 않는다. 로컬 override SQL은 production migrations에 포함하지 않는다.

2026-09-12 초기 빈 프로젝트에서 원격 fixture 검사와 관리자 검사가 통과했던 기록은 과거 증거다. 그 실행법은 폐기했다. 이번 수정의 로컬 단위/컨트롤러 검증은 새 로컬 Supabase 전체 통합 실행이나 실제 카카오 OAuth·AI 호출·공유 전송 성공을 의미하지 않는다. 별도로 승인된 실제 provider smoke는 이 fixture 실행 경계와 구분한다.

## 카카오 키 연결 시 확인

Supabase Kakao OAuth에는 REST API 키(client_id)와 카카오 로그인 Client Secret(client_secret)이 필요하다. 카카오의 새 REST API 키는 Client Secret이 기본 활성화되어 있다. 브라우저 공유에는 별도의 JavaScript 키를 사용한다. 회원 탈퇴의 카카오 연결 해제에는 서버 전용 `KAKAO_ADMIN_KEY`를 사용하며 해당 Admin 키의 사용 가능 API에서 카카오 로그인 사용자 연결 해제를 허용해야 한다. 실제 키는 이 레포의 비공개 환경과 Vercel production secret에만 저장하며 공개 설정 API·브라우저·로그로 전달하지 않는다. 등록할 Redirect URI는 지정 Supabase 프로젝트의 `/auth/v1/callback`이고 서버 앱으로 돌아오는 URL은 별도 Supabase 허용 목록으로 관리한다.

실제 탈퇴 요청은 Supabase `getUser()`가 확인한 단일 Kakao identity의 숫자 provider ID를 `https://kapi.kakao.com/v1/user/unlink`에 전송한다. 연결 해제가 실패하거나 ID·Admin 키가 없으면 서비스 데이터 삭제를 시작하지 않고 고정된 503 오류를 반환한다. 앞선 요청에서 이미 연결 해제된 동일 ID에 대한 카카오 공식 `-101` 응답만 완료 상태로 취급해 후속 로컬 삭제를 재시도할 수 있다. 데모 모드는 카카오 API를 호출하지 않는다. Admin 키 설정 뒤에는 테스트 계정으로 연결 해제, 로컬 프로필·분석 삭제, Supabase Auth 삭제까지 한 번의 탈퇴 흐름으로 확인한다.

[Supabase Kakao 공식 설정](https://supabase.com/docs/guides/auth/social-login/auth-kakao), [Kakao REST 로그인 공식 문서](https://developers.kakao.com/docs/ko/kakaologin/rest-api). 키·앱 도메인·기본 프로필 동의와 심사 접수는 확인했다. 추가 개인정보 권한 승인 전이므로 실제 카카오 회원가입, 친구 선택 화면과 연결 해제 왕복은 아직 검증한 상태가 아니다.


## Vercel 배포 결정

사용자가 지정한 canonical origin은 https://talmocheck.vercel.app이다. 기존 Vercel 프로젝트와 계정·팀·WIF 경계를 유지한 채 `APP_URL`, Supabase Site URL·redirect, Kakao 웹 도메인을 맞췄다. private GitHub 저장소 `0mininseoul/Talmocheck`의 `main`을 기존 Vercel 프로젝트에 연결했고 Git 자동 production 배포와 `/`, `/signup`, `/privacy.html`, `/terms.html`, `/admin`, `/api/config`의 HTTP 200을 확인했다. 운영자 어센텀, 문의 contact@ascentum.co.kr.

2026-09-14 운영 전환: `KAKAO_AUTO_ONBOARDING=true`, 승인된 7개 `KAKAO_OAUTH_SCOPES` 사용. 위의 2026-09-13 심사 대기 기록은 과거 이력이다. 자동 조회는 서버 전용 `KAKAO_ADMIN_KEY`를 사용한다.
