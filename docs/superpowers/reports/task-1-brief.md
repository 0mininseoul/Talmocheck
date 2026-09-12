## Task 1: 서버·도메인·저장·작업 큐

**Ownership:** `package.json`, `package-lock.json`, `.env.example`, `.gitignore`, `server/**`(기존 이미지 모듈 호환 유지), `supabase/**`, `tests/server/**`, `Dockerfile`, `compose.yaml`. `public/`, `docs/PRD.md`는 다른 작업 소유.

- [ ] 기존 character-image 테스트를 기준선으로 실행하고 의존성 버전 고정/lockfile 작성.
- [ ] `server/domain.mjs`: PRD §5.3 점수, §6.3 예상 나이, §6.4 말투와 개인 정보 근거 규칙 구현. 사진2장 중 max; 없거나 실패한 crown은 null. 이상패턴은 수치 대신 안내. 34/35 경계, 모발 약화 무감점, 가족력으로 점수 불변 테스트.
- [ ] `server/images.mjs`: 위 저장 규격, MIME/바이트/픽셀폭탄/손상/EXIF/해시 검증, 썸네일은 필요 시 별도 소형 파일. 원본 변형은 저장 최적화 목적이고 분석 품질을 억지로 맞추지 않는다. 출력 크기와 방향 테스트.
- [ ] `server/store.mjs`와 Supabase DB SQL: guest, analyses, photos, answers, jobs, reports, shares, events, daily counters. 공개 Data API RLS 권한 제거하고 서버만 접근. 비공개 bucket. lease 원자적 claim 및 compare-and-set complete, orphan/expiry 정리. 같은 작업 중복 금지. RPC는 공개 실행 권한 제거, search_path 고정, 서버 권한만.
- [ ] `server/worker.mjs`: durable 분석 작업은 모든 사진 확정 즉시, 문진 미완료여도 실행. 이미지 결과+최신답변 version으로 report 확정. 캐릭터는 별도 job. 재촬영/답변수정/삭제 후 늦은 결과는 덮어쓰지 못함. 사진 분석 실패 재시도 최대1회, 생성 timeout은 자동 재요청 금지.
- [ ] `server/providers.mjs`: Vertex 이미지 관찰 구조화 요청과 실제 SDK 최신 문서 확인. OpenAI 모듈 재사용. 개인정보/원본사진을 인물 생성 API에 보내지 않음. 모델 output prompt injection은 데이터로 취급, 고정 필드만 사용.
- [ ] `server/app.mjs`: 다음 API 실제 구현. Origin 검사, 요청크기 제한, guest/user별 일3회와 글로벌비용 작업 상한, 오류에 키/원문 미포함.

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
POST /api/analyses/:id/share -> {url,title,description,imageUrl}; guest share no numbers, auth age+roast, never photo/character
GET /s/:token -> escaped public share landing + OG metadata, expired unavailable, no private data fetch
POST /api/analyses/:id/feedback {helpful:boolean} -> 204
POST /api/events {name:allowlisted,eventId,analysisId?} -> 204, optional identifiers only
GET /auth/kakao?next=/... -> Supabase OAuth PKCE, validated relative same-site return
GET /auth/callback -> exchange code, claim only current guest reports into verified user, redirect stored next
POST /auth/logout -> 204
DELETE /api/account -> owner only remove/revoke active data then auth account
```

- [ ] Fixture mode is an in-process seeded/dev store ONLY behind `DEMO_MODE=true` and `NODE_ENV!=production`; fixture provider returns clearly demo data, login mock only that mode. Test executable `npm run dev:demo` serving local landing, and regular `npm start` fails with actionable setup error when keys missing.
- [ ] Backend tests with mock providers/fake clock: both arrival orders, duplicate seal, wrong owner, guest numeric leaks, signed URL expiry, deletion/late worker, retries/caps, shared DTOs, answer branches. CLI help and one bounded worker cycle.
- [ ] Write `docs/superpowers/reports/2026-09-12-server.md` with interfaces, tests, unmet external configuration, no secret values.

