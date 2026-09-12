# 2026-09-13 촬영·관리자 변경 검증

- 사용자가 승인한 피부색 로고 적용, 공유용 OG 로고 갱신.
- PC 카메라: 권한·실시간 미리보기·촬영·취소/이동 후 트랙 종료 테스트.
- HEIC/HEIF: 실제 회전 HEIC fixture를 디코딩하고 회전 후 픽셀 위치 확인. Aside Chromium에서 서비스 CSP 그대로 원본 HEIC → 642-byte WebP 준비 성공. 실제 iPhone Safari 촬영은 별도 기기 검증 필요.
- 관리자: 가상 데이터로 응답 사진/문항, 전체 결과 iframe, 회원 필드·프로필 사진 브라우저 검증. 결과는 사용자와 같은 렌더러와 선택 사진 범위를 사용; 재분석/회원 동작 실행 없음.
- 테스트: `npm test` 247개 통과, `npm run build:vercel` 통과, `git diff --check` 통과.
- 누적 KPI 마이그레이션 `20260912185912_admin_overview_kpis.sql`을 지정 Supabase 프로젝트에 적용. 실제 집계 RPC 조회 성공, 네 테이블 RLS 활성, anon/authenticated RPC 실행 권한 없음.
- 누적 시작일은 원본이 남아 있던 최초 날짜. 이전에 삭제된 이력은 복원하지 않는다. 공유는 클릭 시도이며 카카오 수신·전송 완료로 해석하지 않는다.
- 실제 회원/분석 상세 자료를 테스트 fixture로 저장하거나 테스트 문서에 복사하지 않았다.

## 모바일 촬영 후속 수정

- 모바일은 탭 이벤트 안에서 동기적으로 native `capture` 입력을 열고 PC만 getUserMedia 모달 사용. iPad 데스크톱 UA도 처리한다.
- Safari처럼 `toBlob('image/webp')`가 PNG를 반환하는 상황에서 같은 오류를 재현한 뒤 JPEG fallback으로 서버 정규화까지 통과했다. WebP 디코딩 가능 여부와 인코딩 지원 여부를 분리한다.
- 참고: https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/toBlob
- 실제 iPhone OS 카메라 전체 화면은 실기기에서 추가 확인해야 한다.
