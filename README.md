# 탈모 판독기

탈모 사진 업로드·백그라운드 분석·문진·카카오 회원가입·결과·최근 30일 기록을 연결하는 모바일 웹 서비스다. Node.js 웹 서버와 worker가 별도 계정의 Supabase Postgres/비공개 Storage를 공유한다. canonical origin은 https://talmocheck.vercel.app이다.

- [제품 요구사항](docs/PRD.md)
- [합의한 화면 시안](docs/designs/result-wireframe.html)
- [구현 계획과 진행 상태](docs/superpowers/reports/service-progress.md)
- [Supabase 무료 용량 계산](docs/operations/supabase-capacity.md)
- [외부 서비스 연결](docs/operations/service-setup.md)

## 로컬 실행

Node.js24 이상을 사용한다. 고정 버전 의존성은 `package-lock.json`에 기록한다.

```sh
npm ci
npm run dev:demo
```

개발 fixture 모드는 외부 AI 호출·실제 로그인 없이 흐름을 검증하기 위한 모드다. 업로드한 사진에 실제 AI를 적용한 결과가 아니다. 서버를 재시작하면 fixture 기록도 사라진다. `DEMO_MODE=true`로 production 서버를 시작하는 것은 금지한다.

```sh
npm test
```

개발 fixture와 실제 공급자 연동의 검증 결과는 [실행 기록](docs/superpowers/reports/service-progress.md)에 구분해서 남긴다. 시안 HTML 자체는 계속 고정 예시를 표시한다.

## 실제 서버

`.env.example`의 항목을 호스팅의 비밀 환경변수 또는 로컬 `.env.local`에 설정한다. `.env` 다음 `.env.local`을 읽으며 같은 항목은 후자가 우선한다. 키를 채팅·프론트 코드·문서·버전 관리에 넣지 않는다. 새 Supabase 프로젝트의 마이그레이션과 공급자 설정을 완료한 뒤 웹과 worker를 각각 실행한다.

이 레포의 Supabase 프로젝트는 별도 계정의 `YM` 조직에 생성한 `hair-loss-diagnostic`이다. 기기의 기본 Supabase 계정을 쓰지 않는다. 클라우드 CLI는 `node scripts/supabase-account.mjs ...`를 사용한다. [계정 분리 규칙](AGENTS.md)

```sh
npm start
```

```sh
npm run worker
```

웹 프로세스만 실행하면 분석·생성·파일 삭제 작업이 완료되지 않는다. worker는 별도 프로세스로 계속 실행해야 한다. 실제 환경변수가 없는 상태에서 일반 시작은 설정 누락을 알리고 종료한다.



## 회원과 관리자 인증

닉네임·프로필 사진·카카오계정 이메일·이름·성별·출생연도·전화번호의 7개 항목을 모두 카카오에 요청한다. 승인 후에는 별도 회원가입 입력 화면 없이 카카오 API에서 직접 조회·검증·저장하고 전체 결과로 이동한다. 촬영 전 동의 또는 기존 회원 동의를 확인한 뒤 게스트 결과를 계정에 연결한다. 필수 정보가 누락되면 카카오에 다시 로그인해 제공에 동의해야 한다. 프로필 사진은 허용된 카카오 CDN에서만 가져오며 임의 업로드를 허용하지 않는다. 프로필은 AI와 Amplitude로 보내지 않으며, 카카오 연결 해제를 확인한 뒤 탈퇴 처리한다.

관리자 화면은 일반 회원과 분리한 `/auth/google?next=/admin`을 사용한다. production에서는 `ADMIN_GOOGLE_EMAILS=tnsb5373@gmail.com`을 설정하고 `ADMIN_USER_IDS`를 비워 검증된 Google 공급자와 이메일 조건만 사용한다.

## 데이터 흐름

사진은 로컬 확인에서 ‘사용하기’를 누른 뒤 업로드한다. 이마와 선택 정수리 사용 여부를 확정하면 사진 분석을 바로 큐에 넣고 문진을 이어간다. 구조화된 사진 관찰과 최종 답변이 모두 준비되면 결과를 만든다. 가상 인물 생성은 결과 저장 후 별도 작업으로 실행하므로 결과 열람을 지연시키지 않는다.

로그인 전 응답에는 총평·사진만 포함한다. 지수·예상 나이·전체 보고서·가상 인물은 서버에서 인증된 소유자에게만 제공한다. 공개 공유에는 원본 사진·문진·가상 인물을 넣지 않는다.

이미지 원본은 저장 전에 방향·메타데이터·형식을 정규화한다. 분석에 사용하는 파일과 보관하는 파일은 같다. 30일이 지난 자료는 접근을 차단하고 worker가 실제 Storage 파일을 정리한다. 삭제한 DB 행만으로 Storage 파일까지 지워졌다고 처리하지 않는다.

## 출시 전 연결 항목

닉네임·프로필 사진·카카오계정 이메일·이름·성별·출생연도·전화번호의 7개 항목을 모두 카카오에 요청한다. 승인 후에는 별도 회원가입 입력 화면 없이 카카오 API에서 직접 조회·검증·저장하고 전체 결과로 이동한다. 촬영 전 동의 또는 기존 회원 동의를 확인한 뒤 게스트 결과를 계정에 연결한다. 필수 정보가 누락되면 카카오에 다시 로그인해 제공에 동의해야 한다. 프로필 사진은 허용된 카카오 CDN에서만 가져오며 임의 업로드를 허용하지 않는다. 프로필은 AI와 Amplitude로 보내지 않으며, 카카오 연결 해제를 확인한 뒤 탈퇴 처리한다.

2026-09-14 운영 전환: `KAKAO_AUTO_ONBOARDING=true`, 승인된 7개 `KAKAO_OAUTH_SCOPES` 사용. 위의 2026-09-13 심사 대기 기록은 과거 이력이다. 자동 조회는 서버 전용 `KAKAO_ADMIN_KEY`를 사용한다.
