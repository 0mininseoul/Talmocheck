# 인증·회원가입·도메인·GitHub 설계

작성일: 2026-09-12  
운영자: 어센텀  
운영 도메인: `https://talmocheck.vercel.app`

## 목표

일반 사용자는 카카오 로그인 뒤 실제 회원가입 화면에서 필수 개인정보와 약관을 확인하고 가입을 완료한다. 관리자는 일반 회원과 분리된 Google 로그인으로 접속하며 `tnsb5373@gmail.com`만 운영 권한을 갖는다. 모든 외부 설정과 생성되는 GitHub 저장소는 이 레포에 지정된 계정과 프로젝트 경계 안에서 관리한다.

## 선택한 접근

카카오 OAuth와 자체 회원가입 확인 화면을 연결하는 2단계 흐름을 사용한다. 카카오가 제공한 값은 폼에 채우고, 제공되지 않은 값은 사용자가 직접 입력한다. OAuth 동의 화면만 사용하면 카카오 심사에서 요구하는 실제 회원가입 입력 화면을 증명하기 어렵고, 전화번호처럼 카카오가 제공하지 못하는 경우를 처리할 수 없다. OAuth 전에 자체 가입 폼을 먼저 보여주는 방식은 전환 손실과 중복 입력이 커서 사용하지 않는다.

GitHub 저장소는 `0mininseoul/Talmocheck` 비공개 저장소로 만든다. 현재 Vercel 프로젝트를 새로 만들지 않고 기존 프로젝트 `prj_p18qAtA4P5N0iGsJkGE28ldt3VW7`에 연결한다.

## 사용자 흐름

### 일반 회원

1. 비로그인 사용자가 기존 촬영·문진·총평 선공개 흐름을 이용한다.
2. 전체 결과 확인을 누르면 카카오 OAuth를 시작한다. 요청 scope는 `profile_nickname`, `profile_image`, `account_email`, `name`, `gender`, `birthyear`, `phone_number`다.
3. callback은 Supabase 세션을 검증하고 카카오에서 전달된 가입 후보 정보를 서버에서만 읽는다. 민감한 provider token과 원문 응답은 로그·브라우저 저장소·분석 이벤트에 남기지 않는다.
4. 가입이 완료되지 않은 사용자는 `/signup`으로 이동한다. 다음 항목을 모두 필수로 표시한다.
   - 닉네임
   - 프로필 사진
   - 카카오계정 이메일
   - 이름
   - 성별
   - 출생연도
   - 카카오계정 전화번호
5. 카카오 제공값이 없거나 유효하지 않으면 사용자가 직접 입력한다. 프로필 사진은 이미지 미리보기와 교체 입력을 제공한다. 전화번호는 국제 형식으로 정규화하되 화면에는 국내 사용자가 이해하기 쉬운 형식을 안내한다.
6. 폼 아래에 이용약관 동의, 개인정보 수집·이용 동의를 각각 필수로 표시한다. 개인정보 동의에는 일곱 항목, 수집 목적, 보관 기간을 바로 확인할 수 있는 요약과 전문 링크를 둔다.
7. 서버가 값·동의 버전·OAuth 제공자를 검증해 회원 프로필을 저장한다. 완료 전에는 전체 결과·기록·공유 숫자·계정 기능을 열지 않는다.
8. 가입 완료 후 현재 guest 분석을 회원에게 귀속하고 원래 결과 화면으로 돌아간다. 이후 로그인은 가입 확인 화면을 건너뛴다.

### 관리자

1. `/admin`의 미인증 화면에는 Google 로그인만 노출한다.
2. `/auth/google?next=/admin`은 Google OAuth만 시작한다. callback에서 Supabase가 검증한 이메일, 이메일 확인 시각, 안전한 `app_metadata.providers`의 Google 제공자 여부를 확인한다.
3. `tnsb5373@gmail.com`과 정확히 일치하는 Google 계정만 관리자 세션으로 인정한다. 일반 카카오 회원과 다른 Google 계정은 관리자 API에서 403을 받으며 운영 데이터가 렌더되지 않는다.
4. 관리자 Google 로그인은 guest 분석을 귀속하거나 일반 회원가입 프로필을 만들지 않는다.

## 화면 설계

`/signup`은 기존 서비스의 흰 카드, 틸 포인트, 대머리 워드마크를 그대로 사용한다. 심사용 장식보다 항목과 필수 여부가 먼저 읽히는 단일 컬럼 폼이다.

- 상단: `탈모 판독기 회원가입`, 가입 완료 이유 한 줄, 개인정보처리방침 링크
- 계정 정보: 프로필 사진, 닉네임, 이메일, 이름
- 분석 기본 정보: 성별, 출생연도
- 연락처: 전화번호
- 필수 동의: 이용약관, 개인정보 수집·이용
- 하단 고정 CTA: `동의하고 가입 완료하기`
- 오류: 각 필드 아래 구체적인 인라인 오류, 서버 실패 시 입력 유지, 중복 제출 방지

카카오 심사 첨부 화면은 실제 서비스명과 빈 입력 필드, 필수 표시, 동의 문구가 보이게 캡처한다. 실명·전화번호·이메일 등 개인정보가 입력된 상태는 제출하지 않는다. 가입 시작, 가입 폼, 가입 완료 후 결과, 로그아웃·탈퇴 동선을 한 파일로 정리한다.

## 개인정보와 저장

새 회원 프로필은 분석·사진 테이블과 분리한다. 공개 Data API 권한을 주지 않고 서버 전용 접근과 RLS 방어를 함께 적용한다.

| 항목 | 사용 목적 | 보관 |
|---|---|---|
| 닉네임 | 서비스 내 호칭과 기록 화면 표시 | 회원 탈퇴까지 |
| 프로필 사진 | 내 기록의 계정 식별 표시 | 회원 탈퇴 또는 교체까지 |
| 이메일 | 계정 식별, 문의·삭제 요청 확인 | 회원 탈퇴까지 |
| 이름 | 문의·삭제 요청 시 계정 확인 | 회원 탈퇴까지 |
| 성별 | 대상에 맞는 분석 문구와 입력 검증 | 회원 탈퇴까지 |
| 출생연도 | 나이 입력 일관성 확인과 향후 분석 기본값 | 회원 탈퇴까지 |
| 전화번호 | 문의·삭제 요청 시 계정 확인과 중복 계정 대응 | 회원 탈퇴까지 |

프로필 사진 직접 입력분은 비공개 Storage에 정규화한 파일 한 개만 보관한다. 이전 파일은 교체 완료 뒤 삭제한다. 사용자 API는 현재 회원 자신의 최소 프로필만 반환한다. 관리자 상세 조회는 권한 확인과 감사 기록을 거친다. 일곱 항목은 Amplitude, Vercel 로그, AI 프롬프트, 공유 카드에 보내지 않는다. 탈퇴 시 프로필과 사진을 기존 분석 삭제 절차에 포함한다.

## 데이터와 API 경계

- `member_profiles`: `user_id`, 일곱 가입 항목, 각 값의 출처, `terms_version`, `privacy_version`, 동의 시각, 완료 시각, 생성·수정 시각
- `GET /api/profile/onboarding`: 로그인 사용자의 가입 상태와 안전한 폼 DTO
- `POST /api/profile/onboarding`: 필수 필드·동의 검증, 프로필 저장, guest 분석 귀속, 안전한 복귀 경로 반환
- `POST /api/profile/photo`: 로그인 사용자 본인의 프로필 사진 한 장 정규화·교체
- `GET /auth/kakao`: 일반 회원 전용 scope를 포함한 OAuth 시작
- `GET /auth/google`: 관리자 전용 OAuth 시작
- `GET /auth/callback`: provider cookie와 PKCE code를 함께 검증하고 Kakao·Google 후속 흐름을 분리

관리자 권한은 브라우저 값이나 `user_metadata`를 신뢰하지 않는다. 서버가 Supabase Auth에서 갱신한 사용자 객체의 검증된 이메일과 `app_metadata.providers`를 사용한다. 기존 `ADMIN_USER_IDS` UUID 허용 목록은 보조 수단으로 유지하고, `ADMIN_GOOGLE_EMAILS=tnsb5373@gmail.com`을 정확 일치 허용 목록으로 추가한다.

## 외부 설정

### Supabase

- Google provider용 전용 Web OAuth Client ID·Secret을 설정한다.
- Site URL을 `https://talmocheck.vercel.app`으로 변경한다.
- redirect allowlist에 `https://talmocheck.vercel.app/auth/callback`을 등록하고 이전 운영 도메인은 제거한다.
- Kakao와 Google 공급자 callback은 `https://eupycijlcomdqtnahezl.supabase.co/auth/v1/callback`을 사용한다.

### Google Cloud

- 공유 프로젝트 `gen-lang-client-0311522474`에 `talmocheck-admin` 전용 Web OAuth client를 만든다.
- JavaScript origin은 `https://talmocheck.vercel.app`, redirect URI는 Supabase callback으로 제한한다.
- 관리자 로그인에는 `openid`, 이메일, 기본 프로필 scope만 사용한다. Google API 접근용 추가 권한은 요청하지 않는다.

### Kakao Developers

- 앱 `탈모 판독기`(1575263)의 개인정보처리방침·약관·회원가입 화면 URL과 현재 도메인을 확인한다.
- 이미 변경된 JavaScript SDK 도메인과 앱 대표 도메인은 보존한다.
- 카카오톡 공유 웹 도메인·기본 도메인, 정책 URL 등 이전 주소가 남은 항목만 `https://talmocheck.vercel.app`으로 변경한다.
- 일곱 개인정보 동의항목을 모두 필수로 신청한다. 항목별 실제 사용 목적과 빈 회원가입 화면 증빙을 제출한다.
- 전화번호는 카카오 제공이 불가능한 계정에서 자체 입력을 받는 흐름을 증빙한다.
- 심사 제출 결과와 신청 상태를 기록한다. 승인은 카카오 검토 결과이며 제출 완료와 구분한다.

### Vercel

- `APP_URL`과 공개 기준 주소를 `https://talmocheck.vercel.app`으로 바꾼다.
- Kakao·Google 설정 반영 후 production 배포하고 새 주소의 화면, callback, 큐, 관리자 차단을 확인한다.
- 이전 `hair-loss-diagnostic.vercel.app` 주소는 전환 기간 redirect로 둘지 Vercel의 현재 도메인 상태를 확인해 결정한다. 결과·공유 링크는 새 주소만 생성한다.

### GitHub

- 로컬 `gh`의 `0mininseoul` 계정과 Git 작성 이메일 `ym5373@gachon.ac.kr`을 사용한다.
- 비밀 파일과 `.vercel/account`가 ignore되는지 확인하고 자격증명 패턴을 검사한다.
- `main` 브랜치로 초기화하고 전체 구현 기준을 첫 커밋으로 남긴다.
- `0mininseoul/Talmocheck` 비공개 저장소를 만든 뒤 push한다.
- 기존 Vercel 프로젝트의 Git 연결을 해당 저장소에 설정하고 production branch를 `main`으로 둔다.

## 오류와 복구

- 카카오 동의항목이 승인 전이면 설정되지 않은 scope를 OAuth 요청에 포함하지 않는다. 승인 상태를 읽어 허용된 scope만 사용하고 가입 폼은 직접 입력으로 완성할 수 있게 한다.
- Kakao·Google OAuth 취소는 원래 화면으로 복귀시키고 관리자와 일반 회원 오류 메시지를 구분한다.
- OAuth는 성공했지만 프로필 저장이 실패하면 세션을 유지하고 `/signup`에서 재시도한다. guest 분석은 가입 성공 전까지 이전하지 않는다.
- 도메인 변경은 Vercel, Supabase, Kakao, Google 설정을 모두 읽어본 뒤 순차 적용한다. 중간 실패 시 기존 공개 주소와 callback을 즉시 제거하지 않는다.
- GitHub 연결 실패는 기존 Vercel 배포를 끊지 않는다. 저장소 push 성공과 Vercel Git 연결 성공을 별도로 확인한다.

## 검증

- 서버 단위 테스트: provider별 OAuth 시작, 안전한 복귀 경로, Kakao scope, Google 이메일·provider 관리자 허용, 비허용 계정 차단
- 가입 테스트: 모든 필드 필수, Kakao 값 채움, 누락 전화번호 직접 입력, 동의 버전 저장, 중복 제출, 가입 전 전체 결과 차단, 가입 후 guest 귀속
- 개인정보 테스트: 다른 회원 접근 차단, 관리자 감사, 프로필 사진 교체·탈퇴 삭제, 로그·이벤트·공유 DTO 비노출
- 브라우저 테스트: 모바일 회원가입 한 화면 스크롤, 키보드·라벨·오류, 관리자 Google CTA, 새 도메인의 가입→결과와 로그인 취소
- 외부 검증: Supabase 공급자·Site URL readback, Kakao 신청 상태와 도메인 readback, Google OAuth callback, Vercel READY·alias·큐, GitHub private·main·Vercel 연결

실제 카카오 심사 승인, 관리자 본인의 Google OAuth 완료, 카카오 친구 선택 화면은 각 외부 사용자·검토 단계가 끝나야 최종 확인할 수 있다. 자동 메시지 전송은 수행하지 않는다.
