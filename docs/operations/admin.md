# 관리자 운영 설정

구현 범위: 분석/작업 현황, Storage, 가입 회원 DB, 회원별 저장 결과·답변·사진, AI 요청 사용량과 추정 비용, Amplitude 유입/전환, 기록 삭제·공유 중단과 감사 기록.

## Google 전용 관리자

관리자 로그인은 일반 회원의 카카오 로그인과 분리한 `/auth/google?next=/admin` 경로를 사용한다. Supabase가 확인한 Google 공급자, 검증된 이메일과 정확한 허용 목록을 모두 검사한다. 첫 운영 관리자 설정은 다음과 같다.

```env
ADMIN_GOOGLE_EMAILS=tnsb5373@gmail.com
ADMIN_USER_IDS=
```

production에서는 `ADMIN_USER_IDS`를 비워 Google 조건만 사용한다. 카카오 계정, 브라우저 상태, `user_metadata`와 대소문자·부분 일치 이메일은 관리자 권한 근거가 아니다. 허용되지 않은 Google 로그인이 콜백에 도착하면 세션을 지우고 관리자 자료를 보여주지 않는다. 관리자 로그인은 게스트 분석을 계정에 연결하거나 회원 프로필을 생성하지 않는다.

로컬 `DEMO_ADMIN_ENABLED=true`는 `DEMO_MODE=true`와 비production에 한정한다. 운영 로그인 수단으로 쓰지 않는다.

## 데이터 읽는 법

- 서비스 DB 지표: KST 오늘/7일/30일 범위. 분석 건수·작업 시도·실제 API 요청은 서로 다른 단위다.
- Storage: 지정 프로젝트 private bucket의 실제 바이트. Supabase Free 조직 전체의 남은 용량을 뜻하지 않는다.
- 회원: Supabase Auth 전체 가입 목록과 필수 프로필. 분석 없는 회원도 포함한다. 회원 선택 후 저장된 날짜별 결과를 읽으며 AI는 다시 호출하지 않는다.
- 분석 목록: 삭제된 계정과 만료 자료를 구분한다. Auth 회원 목록과 정확한 UUID 조회는 별도다.
- AI: 공급자 응답 usage를 공식 요금표에 곱한 USD 추정 비용이다. timeout·usage 누락·단가 미등록은 미확인으로 표시하며 공급자 최종 청구액과 구분한다. 데모는 과금 합계에서 제외한다.
- Amplitude: [대시보드](https://app.amplitude.com/analytics/gatita/dashboard/va7mehru), [설정·지표 정의](./amplitude.md). 운영 이벤트만 조회하며 공유 시도는 실제 친구 전송 완료가 아니다.

## 접근과 조치

회원별 결과 조회와 삭제·공유 중단은 감사 기록을 남긴다. 이미지에는 짧은 URL만 발급하고 매 요청에서 관리자 권한·삭제·만료를 검사한다. Secret/service-role 키는 서버에서만 사용한다. 삭제는 접근을 즉시 막고 worker가 실제 Storage 파일을 정리한다.

회원 프로필 7개 항목은 운영상 필요한 범위에서만 조회한다. 이 자료를 AI나 Amplitude로 전송하지 않는다. 회원 탈퇴는 프로필, 남은 결과와 비공개 파일을 정리하며 늦은 작업이 자료를 되살리지 못하게 한다.

## 외부 설정과 검증

관리자 서버·UI와 Google 전용 권한 규칙을 구현했다. Vertex AI와 분리한 `talmocheck-admin-auth` Google Cloud 프로젝트에 Web client를 만들고 canonical origin `https://talmocheck.vercel.app`과 Supabase callback을 등록했다. Supabase Google provider도 활성화했다. 2026-09-13 `tnsb5373@gmail.com`으로 production OAuth 왕복, `/admin?auth=success`, 관리자 권한과 대시보드 데이터 로드를 확인했다. 다른 계정 거절은 자동화 테스트로 확인했으며 별도 외부 계정에 로그인해 production 거절 화면을 만들지는 않았다.
