# 서비스 구현 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. 사용자는 2026-09-12 화면·PRD 검토 완료 및 구현 진행을 승인했다. 출시/결제/외부 프로젝트 생성은 별도 외부 설정이 필요하다.

**Goal:** 합의한 HTML 디자인을 실제 사진 업로드·병행 분석·로그인·보고서·기록·공유에 연결할 수 있는 실행 가능한 모바일 웹으로 만든다.

**Architecture:** 기존 디자인 HTML은 검토 자료로 유지하고 `public/`에 운영 UI를 만든다. Node.js HTTP 앱과 독립 worker가 Supabase DB/Storage를 공유한다. 확정 사진 묶음과 최종 문진은 별도 입력이며 DB 작업 큐에서 합류한다. 원격 자격증명이 없으면 임의 사용자 데이터를 처리하지 않는다. 로컬 검증은 명시적 개발 fixture 모드만 사용한다.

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

