// Register planned schemas only. This does not create user events or synthetic traffic.
const expectedProject='862654';
if(process.env.AMPLITUDE_PROJECT_ID!==expectedProject||process.argv[2]!==`--project=${expectedProject}`)throw new Error('Explicit repository project guard required.');
const {AMPLITUDE_API_KEY:key,AMPLITUDE_SECRET_KEY:secret,AMPLITUDE_REGION:region}=process.env;
if(!key||!secret||region!=='US')throw new Error('Repository US Amplitude credentials are required.');
const headers={Authorization:`Basic ${Buffer.from(`${key}:${secret}`).toString('base64')}`,'Content-Type':'application/x-www-form-urlencoded'};
const definitions={
 landing_view:'랜딩 화면 열람',participation_clicked:'랜딩 참여 CTA 클릭',consent_completed:'필수 동의 완료',analysis_started:'분석 레코드 생성 성공',photo_uploaded:'사진 업로드 성공',analysis_sealed:'사진 제출 범위 확정 성공',answers_completed:'문진 제출 성공',teaser_view:'총평 선공개 화면 열람',login_started:'카카오 로그인 시작',login_completed:'카카오 인증 완료',report_view:'로그인 후 전체 결과 열람',share_created:'공유 카드 사전 생성. 사용자 클릭이나 전송 완료가 아님',share_attempted:'사용자가 공유 버튼을 누름. 전송 완료가 아님',record_view:'저장된 날짜별 기록 조회',feedback_submitted:'결과 피드백 제출',analysis_deleted:'분석 기록 삭제 요청 성공'
};
async function register(endpoint,params,label){
 const r=await fetch(`https://amplitude.com/api/2/taxonomy/${endpoint}`,{method:'POST',headers,body:new URLSearchParams(params),signal:AbortSignal.timeout(15000)});
 if(!r.ok&&r.status!==409)throw new Error(`Schema registration failed (${r.status}) for ${label}.`);
 const b=await r.json();if(r.status!==409&&b.success!==true)throw new Error(`Schema registration rejected for ${label}.`);
 console.log(`${label}: ${r.status===409?'already present':'planned'}`);
}
for(const [event_type,description]of Object.entries(definitions))await register('event',{event_type,description,is_active:'true',is_hidden_from_dropdowns:'false'},event_type);
for(const [event_property,description]of Object.entries({utm_source:'유입 source, 제한된 캠페인 값',utm_medium:'유입 medium, 제한된 캠페인 값',utm_campaign:'유입 campaign, 제한된 캠페인 값',referrer_host:'referrer 호스트만. 경로·쿼리·토큰 제외',environment:'실행 환경. 개발 fixture는 외부로 보내지 않음'}))await register('event-property',{event_property,description,type:'string'},event_property);
