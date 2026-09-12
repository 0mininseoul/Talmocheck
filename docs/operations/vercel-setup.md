# Vercel 배포와 계정

최초 확인 2026-09-12 · 최신 결정 반영 2026-09-13. 운영자 어센텀, 문의 contact@ascentum.co.kr.

## 현재 지정 계정

- 사용자 계정: **ym5373@gachon.ac.kr** (verified primary), `0mininseoul`.
- 팀: `0minseouls-projects`, `team_USVQhzAzs57gIGsmuHIRKv3f`. 계정 권한은 Owner, 현재 Hobby.
- 프로젝트: `hair-loss-diagnostic`, `prj_p18qAtA4P5N0iGsJkGE28ldt3VW7`.
- 최신 canonical origin: **https://talmocheck.vercel.app**. 프로젝트 이름과 ID는 변경하지 않는다.
- 공식 프로젝트 이전을 완료했다. 프로젝트 ID, 도메인, 31개 환경변수 설정이 유지됐으며 이전 팀에서는 프로젝트가 조회되지 않는다. [이전 확인 결과](../superpowers/reports/vercel-transfer-readback.json)
- 새 팀의 과거 배포 기록은 보존한다. GitHub `main`의 commit `23ac3d8`가 자동 production 배포됐고 canonical `talmocheck.vercel.app`에서 승인된 기본 카카오 scope 3개와 `DEMO_MODE=false`를 readback했다. [2026-09-13 연결 기록](../superpowers/reports/2026-09-13-production-auth-deploy.md)

이 레포의 Vercel 인증은 무시된 `.vercel/account` 디렉터리에 따로 저장한다. 컴퓨터의 전역 Vercel 로그인은 다른 계정이며 변경하거나 사용하지 않는다. 모든 CLI 작업에 `--global-config .vercel/account --scope 0minseouls-projects`를 적용하고 실제 사용자·팀·프로젝트를 확인한다. 레포 전용 검증 래퍼와 환경변수 도구의 독립 검토를 완료했다. 호출자가 계정 옵션을 덮어쓰거나 `--`로 고정 옵션을 무효화하면 실행 전에 거절한다. `.vercel`과 `.env.local`은 소스 배포에 포함하지 않는다.

## 환경변수와 개인정보

환경변수 도구는 production 대상에 필요한 서버 값만 명시적으로 업로드한다. 비밀값은 stdin으로 전달하고 로그에는 이름만 남긴다. 사진·사용자 데이터가 담기는 Supabase는 별도 지정 계정의 `eupycijlcomdqtnahezl` 프로젝트를 그대로 사용한다.

Vercel에는 Supabase 관리 PAT, DB 비밀번호, 개인 ADC, Kakao REST API 키와 Client Secret을 올리지 않는다. Kakao 로그인용 값은 지정 Supabase Auth provider에 저장한다. 브라우저 공유에 필요한 JavaScript 키만 공개 설정 API가 전달한다. 회원 탈퇴용 `KAKAO_ADMIN_KEY`는 `scripts/vercel-env.mjs`가 production의 서버 전용 secret으로만 저장하며 공개 설정 API로 내보내지 않는다. `APP_URL=https://talmocheck.vercel.app`으로 설정하고 로컬 앱 URL은 localhost로 구분한다. 관리자는 `ADMIN_GOOGLE_EMAILS=tnsb5373@gmail.com`으로 지정하고 production의 `ADMIN_USER_IDS`는 비워 검증된 Google 공급자와 정확한 이메일 조건만 사용한다.

현재 `SERVICE_ENVIRONMENT=integration`은 측정 이벤트 분류용이다. 인증 우회나 테스트 데이터 격리 수단으로 사용하지 않는다. `DEMO_MODE=false`, `DEMO_ADMIN_ENABLED=false`를 유지한다.

## GitHub 연결

private 저장소 [0mininseoul/Talmocheck](https://github.com/0mininseoul/Talmocheck)를 만들고 기본 브랜치를 `main`으로 지정했다. 기존 Vercel 프로젝트 `prj_p18qAtA4P5N0iGsJkGE28ldt3VW7`의 Git source readback은 GitHub 조직 `0mininseoul`, 저장소 `Talmocheck`, production branch `main`이다. 다른 Vercel 계정이나 새 프로젝트를 만들지 않았다. 레포 전용 래퍼는 이 정확한 원격만 허용한다.

## Google AI 인증

공유 Google 프로젝트 `gen-lang-client-0311522474`의 기존 전용 서비스 계정 `hair-loss-vertex@gen-lang-client-0311522474.iam.gserviceaccount.com`을 유지한다. Google 개발자 계정은 `ascentumf4@gmail.com`이며 Vercel 계정과 별개다. 전역 Google 인증은 변경하지 않는다.

`hair-loss-vercel/vercel-production` 공급자를 새 Vercel 팀으로 변경했다. issuer는 `https://oidc.vercel.com/0minseouls-projects`, subject는 `owner:0minseouls-projects:project:hair-loss-diagnostic:environment:production`이다. 조건은 위 팀 ID, 프로젝트 ID와 production 환경을 모두 대조한다. 이전 팀의 서비스 계정 접근 권한은 제거했으며 다른 IAM 권한은 보존했다. JSON 키를 만들지 않았다. [변경 확인 결과](../superpowers/reports/vercel-wif-transfer.json)

새 팀의 production 빌드에서 Google 토큰 교환 성공(`WIF_OK`)을 확인했다. 검증용 빌드 명령은 실제 토큰만 교환하며 추론을 호출하지 않는다. 로컬 `vercel.json`은 검증 후 기본 오프라인 빌드 명령으로 복구했다. [빌드 검증](../superpowers/reports/vercel-wif-build-verification.json). 새 팀 함수에서 유료 추론을 반복하지 않았으며 이전 계정의 추론 증거와 구분한다. [Vercel Google federation](https://vercel.com/docs/oidc/gcp)

관리자 로그인은 Vertex 프로젝트와 분리한 Google Cloud 프로젝트 `talmocheck-admin-auth`의 Web OAuth client를 사용한다. Google Auth Platform은 External/Testing, test user `tnsb5373@gmail.com`, scope `openid`, `email`, `profile`, canonical origin과 Supabase callback으로 구성했다. Supabase Google provider를 활성화했고 production에서 지정 계정으로 `/admin?auth=success` 진입과 대시보드 데이터 로드를 확인했다.

## 실행 구조

Node 24 함수 3개를 Seoul `icn1`에서 실행한다. Supabase 작업·이벤트·삭제 기록이 처리 상태의 기준이며 private Vercel Queue가 제한된 함수 실행을 깨운다. 함수당 유료 작업은 최대 1개다. 유료 요청의 불확실한 종료 뒤 자동 중복 과금을 막는 원장을 유지한다.

즉시 큐 전달이 실패하면 DB 기록을 보존하고 인증된 일일 Cron(`0 18 * * *`, UTC)으로 복구한다. 이 장애 경로에서는 다음 Cron까지 대기할 수 있다. 삭제 직후 접근 차단과 Storage의 물리 삭제 완료를 나누어 확인한다.

사진은 브라우저에서 최대 1600px, 업로드 파일 750,000바이트 이하로 준비해 Vercel 요청 크기 제한에 맞춘다. 서버에서 다시 방향 보정·EXIF 제거·WebP 정규화를 수행한다. 새 팀의 최종 코드에서 Linux 빌드와 공개 화면·관리자 미인증 차단·private queue·Cron 인증을 확인했다. 새로 만든 빈 분석의 이벤트 전달과 실제 DB 정리도 통과했다. 사진이나 유료 작업을 만들지 않은 검증이다. [새 팀 큐 검증](../superpowers/reports/vercel-live-queue.json). 이전 계정의 유료 관찰은 [별도 실행 기록](../superpowers/reports/vercel-live-analysis.json)에 보존한다.

## 카카오 연결

Supabase Site URL과 허용 callback은 `https://talmocheck.vercel.app`, `https://talmocheck.vercel.app/auth/callback`이다. Kakao 개발자 앱 `탈모 판독기`(1575263)의 로그인 Redirect URI는 `https://eupycijlcomdqtnahezl.supabase.co/auth/v1/callback`이다. JavaScript SDK 도메인, 앱 대표 도메인, 제품 링크와 로그아웃 URI는 canonical origin으로 readback했다.

닉네임·프로필 사진·카카오계정 이메일은 필수 동의로 설정했고 production OAuth scope에 반영한다. 이 값은 가입 화면의 입력란에 표시하지 않고 서버가 카카오 응답에서 자동 확인한다. 이름·성별·출생연도·카카오계정(전화번호)은 가입 화면·처리방침 증빙과 수집 목적을 제출해 개인정보 동의항목 심사 중이다. 카카오 화면의 비즈니스 정보 심사도 진행 중이며, 승인 후 개인정보 심사가 진행된다. 심사 화면은 영업일 기준 약 3~5일을 안내했다. 승인 전에는 이 4개 scope를 production에서 요청하지 않는다.

실제 카카오 회원 OAuth·가입 왕복, 카카오 공유 선택 화면과 Admin API 연결 해제는 승인 뒤 검증한다. 친구에게 메시지를 보내는 행위는 특정 수신자에 대한 사용자 지시 없이 수행하지 않는다.

## 비용과 출시 범위

유료 플랜 전환은 하지 않았다. 현재 작업은 개발·통합 검증이며 Hobby에서 완료된 상업 출시로 표시하지 않는다. 상업 운영 전에는 [Hobby 사용 조건](https://vercel.com/docs/plans/hobby)에 맞는 플랜을 확인한다. 원격 AI 검증은 현재 Vertex 2회와 OpenAI 1회, 사용량 기반 합계 예상 USD 0.019827이다. 공급자 청구 확정액이 아니다. 계정 이전만을 이유로 유료 호출을 반복하지 않는다.

## 이전 작업 이력

처음에는 컴퓨터의 전역 로그인 팀 `ascentums-projects`에 프로젝트를 잘못 만들었다. 사용자가 지정 계정을 알려준 뒤 프로젝트를 일시 중지하고 공식 이전으로 수정했다. 별도의 잘못된 프로젝트를 남기지 않았으며, 다른 프로젝트의 계정·보안·요금제를 변경하지 않았다.

이전 계정의 첫 소스 빌드는 ignore 규칙으로 파일이 누락되어 실패했고 수정 후 READY 배포를 만들었다. 당시 공개 도메인과 팀 접미사 도메인을 구분해 짧은 공개 도메인으로 APP_URL·Supabase redirect를 수정했다. 이전 계정 배포의 실제 관찰 1회, 큐 실행·이벤트 전달·테스트 자료 삭제 증거는 역사 기록으로 보존한다. 최신 계정과 현재 진행 상태는 이 문서 상단을 따른다.
