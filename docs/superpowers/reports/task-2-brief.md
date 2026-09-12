## Task 2: 제품 프론트 연결

**Ownership:** `public/**`, `tests/frontend/**`. 서버 계약 소비만; 변경 필요 시 먼저 조정.

- [ ] 합의된 prototype.css, landing-character.css와 assets를 운영 경로로 옮기고 화면 선택/색상선택/샘플 상태 도구를 제거. 모든 화면 CSS는 기존 디자인 유지.
- [ ] 랜딩 → 동의 → 실제 카메라/사진첩 → 로컬 preview → 업로드 확인 → 선택 정수리 → seal API → 즉시 문진. object URL 해제, 업로드 에러/재촬영, HEIC 대안.
- [ ] 문진의 실제 PRD 선택지/분기, 이전 답변 수정 시 후속 무효화. 번호별 버튼 넘김 없이 누적 리스트. 제출 후 상태 polling은 실제 상태만. 준비되면 즉시 선공개.
- [ ] 선공개에는 서버 teaser 필드만. 카카오 PKCE 리다이렉트는 현재 분석 경로 복귀. 로그인 취소/실패 메시지. 한 줄 ‘나는 몇 살에 민둥산이 될까?’ + 카카오/공유 아이콘.
- [ ] report DTO로 전체 hero/부위별상태/문진근거/예상나이/출처/관리/기록을 렌더. 원래 순서·모션·헤더 matrix·작은 생성 안내 유지. escape text/no raw model HTML.
- [ ] 캐릭터 pending/failed는 보고서열람 방해 없이 국소 갱신. 재시도는 API 요청 뒤 상태poll. 과거 보고서 same id로 fetch, 새이미지생성요청하지않음.
- [ ] diary 실제 records, 같은부위/규칙만 비교, 30일 표시, 날짜항목→당시보고서, 돌아가기 스크롤복원, 기록삭제/로그아웃/계정삭제.
- [ ] PRD §8.2 메모(관리 시작/계속/중단/헤어컷/기타), 보고서·본인 사진 다운로드, 이전/현재 사진 전환, 이전 답변은 사용자가 최신 내용인지 명시적으로 확인한 뒤 새 제출. 공유 링크 취소.
- [ ] Kakao SDK 공식 URL과 키설정 검증. share API snapshot을 sendDefault로 보내고 SDK 준비 안 되면 명시적 실패/링크 복사대안. 자동전송없음. 공유·전환 이벤트시도와 실제전송 구분.
- [ ] 시안 약관/개인정보 초안을 링크해 실제운영자 미확정 상태는 출시전설정문제로 문서화. 개인정보를 클라이언트로그/analytics/localStorage에 저장하지 않음.
- [ ] DOM/브라우저 smoke: fixture full flow, 두사진/한사진, 모바일layout, 버튼/문진/polling, 결과서버DTO, diary/share/error. `docs/superpowers/reports/2026-09-12-frontend.md` 보고.

