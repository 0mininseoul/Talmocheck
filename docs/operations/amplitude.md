# Amplitude 연결과 지표 정의

2026-09-12 사용자 제공 API/Secret Key를 레포의 비공개 `.env.local`에 저장했다(권한600). 프로젝트ID862654, `탈모판독기`, US API인증200 확인. 다른 프로젝트는 변경하지 않았다.

[유입과 전환 대시보드](https://app.amplitude.com/analytics/gatita/dashboard/va7mehru)를 개인 공간에 저장했다. 차트3개는 저장 완료, 공유 공간 게시/알림은 하지 않은 상태다.

|차트|집계|
|---|---|
|[주요 전환](https://app.amplitude.com/analytics/gatita/chart/3sr0qq9x)|방문→분석 시작→선공개→전체 결과→공유 시도, 순서형24시간|
|[일별 방문자](https://app.amplitude.com/analytics/gatita/chart/zdvgqkhv)|일별 고유 랜딩 방문자. 날짜별 고유 수를 합산하지 않음|
|[유입 경로](https://app.amplitude.com/analytics/gatita/chart/ro2z3xhs)|랜딩 방문자 utm_source 분류|

모든 차트의 이벤트 필터는 `environment=production`이다. 설정 검증용 가상 여정16이벤트(`environment=integration`)는 수집 API200/events_ingested16으로 확인했으며 운영 차트에 포함하지 않는다. 실제 운영 유입 데이터는 아직 없다. 프로젝트의 명시적 timezone은 연결 도구에서 빈 값으로 반환되었다. Amplitude 프로젝트 시간대 확인 전에는 이를 KST라고 표시하지 않는다. DB 운영 지표는 별도 KST 기준이다.

## 인증

수집 API는 API키, Dashboard REST 조회는 API키+SecretKey Basic Auth를 사용한다. 서버가 조회하며 브라우저에는 Secret을 보내지 않는다. 모바일 URL 스키마는 웹 연동에 쓰지 않는다.

- 수집 US: `https://api2.amplitude.com/2/httpapi`
- 조회/Taxonomy US: `https://amplitude.com/api/2/`
- 환경: `AMPLITUDE_API_KEY`, `AMPLITUDE_SECRET_KEY`, `AMPLITUDE_REGION=US`, `AMPLITUDE_PROJECT_ID=862654`
- 대시보드/차트 링크도 `.env.local`의 `AMPLITUDE_*_URL`에 저장되어 있다.

## 이벤트와 개인정보

계획한16이벤트와5속성은 공식 Taxonomy API로 등록했다. `share_created`는 사전 카드 생성이며 `share_attempted`는 사용자가 공유 버튼을 누른 사건이다. 둘 모두 카카오 전송 성공이 아니다. 비로그인과 로그인 이후의 전환은 익명화한 device/user 식별을 연결하며 사진·문진·점수·이메일·공유 토큰·원문 URL은 보내지 않는다. 캠페인 허용값과 referrer호스트만 사용한다. SDK의 자동 DOM 수집/세션 리플레이는 사용하지 않는다.

서버 outbox/관리자 차트 API/UI 구현은 진행 중이다. 실제 전환율과 등록 회원 수를 테스트 트래픽으로 추정하지 않는다.

## 재현 명령

```sh
node --env-file=.env.local scripts/amplitude-taxonomy.mjs --project=862654
node --env-file=.env.local tests/integration/amplitude-live.mjs --project=862654
```

두 번째 명령은 테스트 태그가 있는 가상 이벤트를 전송한다. 고정 insert_id로 같은 검증의 중복을 줄인다. 실제 사용자 기록이 아니다. 첫 번째는 계획 schema만 등록한다.

공식 근거: [HTTP V2](https://amplitude.com/docs/apis/analytics/http-v2), [Dashboard REST](https://amplitude.com/docs/apis/analytics/dashboard-rest), [Taxonomy](https://amplitude.com/docs/apis/analytics/taxonomy).
