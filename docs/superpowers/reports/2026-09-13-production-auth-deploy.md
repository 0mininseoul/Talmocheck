# 2026-09-13 production 인증·배포 연결 기록

비밀값을 제외한 운영 readback이다. canonical origin은 `https://talmocheck.vercel.app`이다.

## 회원가입 UI

- `/signup`은 이름·성별·출생연도·전화번호만 수정 가능한 입력으로 제공한다.
- 닉네임·프로필 사진·카카오계정 이메일은 카카오 응답에서 자동 확인하며 값이나 수정 입력을 화면에 표시하지 않는다.
- 전화번호 라벨은 `전화번호`다.
- 이용약관과 개인정보 수집·이용은 별도 필수 체크다.
- [운영 화면 PNG](../evidence/kakao-signup-consent-2026-09-13.png) · [카카오 제출용 PDF](../evidence/kakao-signup-consent-2026-09-13.pdf)

## 카카오 앱 1575263

- JavaScript SDK 도메인, 앱 대표 도메인, 제품 링크와 로그아웃 URI를 canonical origin으로 확인했다.
- 로그인 Redirect URI는 `https://eupycijlcomdqtnahezl.supabase.co/auth/v1/callback`이다.
- 닉네임, 프로필 사진, 카카오계정 이메일을 필수 동의로 설정했다. 이 세 항목만 승인된 production OAuth scope에 먼저 반영한다.
- 이름, 성별, 출생 연도, 카카오계정(전화번호)을 필수 항목으로 추가 기능 심사에 제출했다. 가입 링크, 개인정보 처리방침 URL, 위 회원가입 화면 PDF와 항목별 수집 목적을 첨부했다.
- 비즈니스 정보와 개인정보 동의항목은 모두 `심사 중`이다. 카카오 화면은 비즈니스 정보 승인 뒤 개인정보 심사가 진행되고 영업일 기준 약 3~5일이 걸린다고 안내한다.
- 신청 ID는 콘솔에 표시되지 않았다. 친구 목록·메시지·캘린더 권한은 신청하지 않았다.
- [기본 프로필 동의 readback](../evidence/kakao-consent-final-2026-09-13.png) · [추가 기능 심사 상태](../evidence/kakao-review-status-2026-09-13.png)

심사 승인 전에는 이름·성별·출생연도·전화번호 scope를 OAuth 요청에 넣지 않는다. 승인 후 `KAKAO_OAUTH_SCOPES`에 네 항목을 추가하고 새 production 배포에서 실제 카카오 로그인·가입·탈퇴를 검증한다.

## Supabase 인증

- 프로젝트 `eupycijlcomdqtnahezl`, Seoul 리전, 전용 `YM` 조직을 유지한다.
- 검토된 migration 5개를 원격에 적용했다.
- Auth Site URL은 canonical origin이고 허용 redirect는 `https://talmocheck.vercel.app/auth/callback`이다.
- Kakao와 Google provider가 활성화됐으며 client secret은 Supabase에만 저장한다.

## Google 관리자 로그인

- Vertex AI와 분리한 Google Cloud 프로젝트 `talmocheck-admin-auth`에 관리자 전용 Web OAuth client를 만들었다.
- Google Auth Platform은 External/Testing, scope `openid`, `email`, `profile`, test user `tnsb5373@gmail.com`으로 구성했다.
- JavaScript origin은 canonical origin, redirect URI는 Supabase callback이다.
- `tnsb5373@gmail.com`으로 production Google OAuth를 완료했고 `/admin?auth=success`에서 관리자 권한, 화면과 데이터 로드를 확인했다.

## GitHub와 Vercel

- private GitHub 저장소는 [0mininseoul/Talmocheck](https://github.com/0mininseoul/Talmocheck), 기본 브랜치는 `main`이다.
- Vercel은 `ym5373@gachon.ac.kr` 계정의 `0minseouls-projects` 팀, 기존 프로젝트 `prj_p18qAtA4P5N0iGsJkGE28ldt3VW7`를 사용한다.
- Vercel Git source readback은 GitHub `0mininseoul/Talmocheck`, production branch `main`이다.
- commit `23ac3d8`의 자동 production 배포가 `hair-loss-diagnostic-73fmqxrzc-0minseouls-projects.vercel.app`에 생성됐고 canonical origin에서 응답을 확인했다.
- canonical project domain은 `talmocheck.vercel.app` 하나이며 verified 상태다.
- `/`, `/signup`, `/privacy.html`, `/terms.html`, `/admin`, `/api/config`에서 HTTP 200을 확인했다.
- production에서 `DEMO_MODE=false`, `DEMO_ADMIN_ENABLED=false`다. 비밀 환경변수의 값은 이 문서나 Git에 기록하지 않는다.
- `/auth/kakao`의 production redirect가 요청하는 scope는 `profile_nickname`, `profile_image`, `account_email` 세 개뿐이며 심사 중인 네 항목은 포함하지 않는다.

## 남은 운영 검증

- 카카오 비즈니스 정보와 개인정보 동의항목 승인
- 승인된 7개 scope를 사용하는 실제 회원 로그인·가입 완료
- 테스트 회원의 카카오 연결 해제, 서비스 자료와 Supabase Auth 삭제
- 수신자를 선택하되 임의 전송하지 않는 카카오톡 공유 선택 화면
- 동의한 실제 사진 표본의 판독·생성 품질
