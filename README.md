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

회원 기능은 카카오 OAuth와 필수 가입 완료를 요구한다. 닉네임·프로필 사진·카카오계정 이메일·이름·성별·출생연도·전화번호의 7개 항목을 모두 카카오에 요청한다. 닉네임·프로필 사진·카카오계정 이메일은 자동으로 확인하고 가입 입력란에 값이나 수정 기능을 표시하지 않는다. 이름·성별·출생연도·전화번호는 수정 가능한 항목으로, 카카오가 유효한 값을 제공하면 미리 채우고 누락되거나 잘못된 값은 사용자가 직접 입력하거나 수정한다. 프로필 사진은 실제 OAuth 콜백에서 허용한 카카오 CDN 파일만 서버가 가져오며 임의 업로드 API는 제공하지 않는다. 이용약관과 개인정보 수집·이용 동의도 각각 필수다. 7개 회원 프로필 정보는 AI 또는 Amplitude로 보내지 않는다. 실제 탈퇴는 서버 전용 카카오 Admin 키로 연결 해제를 확인한 뒤 서비스 자료와 Supabase Auth 계정을 삭제한다.

관리자 화면은 일반 회원과 분리한 `/auth/google?next=/admin`을 사용한다. production에서는 `ADMIN_GOOGLE_EMAILS=tnsb5373@gmail.com`을 설정하고 `ADMIN_USER_IDS`를 비워 검증된 Google 공급자와 이메일 조건만 사용한다.

## 데이터 흐름

사진은 로컬 확인에서 ‘사용하기’를 누른 뒤 업로드한다. 이마와 선택 정수리 사용 여부를 확정하면 사진 분석을 바로 큐에 넣고 문진을 이어간다. 구조화된 사진 관찰과 최종 답변이 모두 준비되면 결과를 만든다. 가상 인물 생성은 결과 저장 후 별도 작업으로 실행하므로 결과 열람을 지연시키지 않는다.

로그인 전 응답에는 총평·사진만 포함한다. 지수·예상 나이·전체 보고서·가상 인물은 서버에서 인증된 소유자에게만 제공한다. 공개 공유에는 원본 사진·문진·가상 인물을 넣지 않는다.

이미지 원본은 저장 전에 방향·메타데이터·형식을 정규화한다. 분석에 사용하는 파일과 보관하는 파일은 같다. 30일이 지난 자료는 접근을 차단하고 worker가 실제 Storage 파일을 정리한다. 삭제한 DB 행만으로 Storage 파일까지 지워졌다고 처리하지 않는다.

## 출시 전 연결 항목

Supabase 전용 프로젝트, AI 공급자 자격증명, Amplitude, private GitHub `0mininseoul/Talmocheck`와 Vercel production 배포가 연결되어 있다. 회원가입 때 7개 프로필 항목을 모두 카카오에 요청한다. 닉네임·프로필 사진·카카오계정 이메일은 자동 확인하고, 이름·성별·출생연도·전화번호는 카카오의 유효한 값으로 미리 채우거나 사용자가 직접 완성·수정한다. 기본 프로필 3개는 카카오 필수 동의로 설정했고 나머지 4개는 개인정보 동의항목 심사 중이다. 관리자는 Google 전용 로그인으로 `tnsb5373@gmail.com`만 허용하며 production 실계정 왕복을 확인했다. 남은 외부 검증은 카카오 심사 승인 후 실제 회원 가입·공유·연결 해제 왕복과 실제 사진 품질 표본이다.
