(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HairAdminCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const ALLOWED_DAYS = new Set([1, 7, 30]);
  const STATUS_LABELS = Object.freeze({
    collecting:'수집 중', analyzing:'분석 중', awaiting_answers:'답변 대기', ready:'완료', retake:'재촬영', failed:'실패',
    pending:'대기', running:'처리 중', done:'완료', cancelled:'취소', response_received:'응답 수신', succeeded:'성공', ambiguous:'과금 미확인',
  });
  const ANSWER_LABELS = Object.freeze({
    change:'최근 변화', symptoms:'동반 증상', trigger:'최근 큰 변화', father:'부계 가족력', fatherAge:'부계 시작 시기',
    maternal:'외가 가족력', relatives:'친가 가족력', care:'현재 관리', careSince:'관리 시작 시기', age:'만 나이',
  });
  const VALUE_LABELS = Object.freeze({
    hairline:'이마·헤어라인', crown:'정수리', density:'전체 숱 감소', weak:'모발 힘 약화', none:'없음', yes:'있음', no:'없음', unknown:'모름',
    sudden:'갑작스러운 빠짐', patch:'동그란 빈 곳', pain:'통증·심한 가려움', illness:'큰 질병', surgery:'수술', weight:'급격한 체중 변화',
    under30:'30세 전', '30s':'30대', '40s':'40대', '50plus':'50세 이상', grandfather:'할아버지', mother:'어머니', brother:'친형제', both:'둘 다',
    oral:'처방약', topical:'바르는 치료제', procedure:'시술·이식', lifestyle:'생활·제품 관리', under1:'1개월 미만', '1to3':'1~3개월', '3to6':'3~6개월', over6:'6개월 이상',
    start:'관리 시작', ongoing:'관리 계속', stopped:'관리 중단', haircut:'헤어컷', other:'기타',
  });

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  }
  function date(value, {timeZone='Asia/Seoul', withTime=true}={}) {
    if (!value) return '기록 없음';
    const parsed = new Date(value); if (Number.isNaN(parsed.valueOf())) return '확인 불가';
    return new Intl.DateTimeFormat('ko-KR', {timeZone,year:'2-digit',month:'2-digit',day:'2-digit',...(withTime?{hour:'2-digit',minute:'2-digit',hour12:false}:{})}).format(parsed);
  }
  function number(value) { return Number.isFinite(value) ? new Intl.NumberFormat('ko-KR').format(value) : '확인 불가'; }
  function bytes(value) {
    if (!Number.isFinite(value)) return '확인 불가';
    if (value < 1024) return `${value} B`;
    const units=['KB','MB','GB','TB']; let amount=value/1024,index=0;
    while(amount>=1024&&index<units.length-1){amount/=1024;index++;}
    return `${amount.toFixed(amount>=10?1:2)} ${units[index]}`;
  }
  function usd(value) { return Number.isFinite(value) ? `$${value.toFixed(value === 0 ? 2 : 5)}` : '비용 미확인'; }
  function percent(value) { return Number.isFinite(value) ? `${(value*100).toFixed(value*100<10?1:0)}%` : '—'; }
  function label(value) { return STATUS_LABELS[value] || String(value ?? '확인 불가'); }
  function valueLabel(value) { return VALUE_LABELS[value] || String(value ?? '확인 불가'); }
  function errorMessage(error, fallback='데이터를 불러오지 못했어요.') { return typeof error?.message === 'string' && error.message ? error.message : fallback; }
  function accessState(session) {
    if (!session?.authenticated) return 'guest';
    return session.admin === true ? 'admin' : 'forbidden';
  }
  function normalizeDays(value, fallback=7) { const parsed=Number(value); return ALLOWED_DAYS.has(parsed)?parsed:fallback; }
  function costState(summary) {
    const unknown=Number(summary?.unknownRequests)||0;
    return {knownUsd:Number.isFinite(summary?.estimatedUsd)?summary.estimatedUsd:null,unknown,complete:unknown===0&&Number.isFinite(summary?.estimatedUsd)};
  }
  function query(params) {
    const output=new URLSearchParams();
    for(const [key,value] of Object.entries(params||{})) if(value!==undefined&&value!==null&&value!=='') output.set(key,String(value));
    return output.toString();
  }
  function pageState(payload) {
    const page=Number(payload?.page)||1;
    return {page,total:Number.isFinite(payload?.total)?payload.total:null,hasMore:payload?.hasMore===true,canPrev:page>1,canNext:payload?.hasMore===true,
      scope:payload?.totalScope==='active-records-before-auth-check'?'인증 확인 전 활성 후보 기록 수':'서버 목록 합계'};
  }
  function mediaRefreshDelay(urls, now=Date.now()) {
    const expires=(urls||[]).map(value=>{try{return Number(new URL(value,'https://local.invalid').searchParams.get('expires'));}catch{return NaN;}}).filter(Number.isFinite);
    return expires.length ? Math.max(0,Math.min(...expires)-now-5000) : null;
  }
  function safeAmplitudeLink(value) {
    try { const url=new URL(value); return url.protocol==='https:' && (url.hostname==='amplitude.com'||url.hostname.endsWith('.amplitude.com')) ? url.href : null; }
    catch { return null; }
  }
  function createRequestGate() {
    let generation=0, controller=null;
    return Object.freeze({
      begin(){ controller?.abort(); controller=new AbortController(); return {generation:++generation,signal:controller.signal}; },
      current(token){ return token?.generation===generation&&!token.signal.aborted; },
      cancel(){ controller?.abort(); generation++; controller=null; },
    });
  }
  function createSelectionController({schedule=setTimeout,cancelSchedule=clearTimeout}={}) {
    let generation=0,current=null,timer=null;
    const cancelTimer=()=>{if(timer!==null)cancelSchedule(timer);timer=null;};
    return Object.freeze({
      select(kind,id){cancelTimer();current={kind,id};generation++;return generation;},
      clear(){cancelTimer();current=null;generation++;},
      isCurrent(kind,id,token){return current?.kind===kind&&current?.id===id&&generation===token;},
      schedule(kind,id,token,delay,callback){
        cancelTimer();
        timer=schedule(()=>{timer=null;if(current?.kind===kind&&current?.id===id&&generation===token)callback();},delay);
      },
      cancelScheduled(){cancelTimer();},
      snapshot(){return {current:current?{...current}:null,generation};},
    });
  }
  function createAdminStateController() {
    let access='pending',mutation=null;
    return Object.freeze({
      beginSession(){access='pending';mutation=null;return access;},
      setSession(session){access=accessState(session);return access;},
      failSession(){access='error';return access;},
      canOperate(){return access==='admin';},
      beginMutation(action){if(access!=='admin'||mutation||!action?.id)return false;mutation={...action};return true;},
      finishMutation(){const previous=mutation;mutation=null;return previous;},
      snapshot(){return {access,mutation:mutation?{...mutation}:null};},
    });
  }
  function chartPoints(values,width=640,height=150,padding=12) {
    const nums=(values||[]).map(Number); if(!nums.length||nums.some(v=>!Number.isFinite(v))) return '';
    const max=Math.max(...nums,1), span=Math.max(nums.length-1,1);
    return nums.map((v,i)=>`${padding+(i/span)*(width-padding*2)},${height-padding-(v/max)*(height-padding*2)}`).join(' ');
  }
  function confirmation(kind, target) {
    if (!target?.id) return null;
    if(kind==='delete') return {kind,id:target.id,title:'저장 기록을 삭제할까요?',message:`${date(target.createdAt,{withTime:false})} · ${target.id}의 접근을 즉시 차단합니다. 실제 파일 정리는 잠시 대기할 수 있어요.`,confirm:'접근 차단 및 삭제'};
    if(kind==='share') return {kind,id:target.id,title:'공유를 중단할까요?',message:`${date(target.createdAt,{withTime:false})} · ${target.id}의 기존 공유 링크를 중단합니다. 저장 기록은 유지돼요.`,confirm:'공유 중단'};
    return null;
  }
  function mutationRequest(action, confirmed) {
    if (!confirmed || !action?.id || !['delete','share'].includes(action.kind)) return null;
    return {method:'DELETE',path:`/api/admin/analyses/${action.id}${action.kind==='share'?'/share':''}`};
  }
  async function performMutation({action,adminState,detailGate,selection,request,onPending,onSuccess,onFailure}) {
    if (!adminState.beginMutation(action)) return {started:false};
    detailGate.cancel();
    selection.cancelScheduled();
    onPending?.();
    try {
      const result=await request(mutationRequest(action,true));
      adminState.finishMutation();
      await onSuccess?.(result);
      return {started:true,ok:true,result};
    } catch (error) {
      adminState.finishMutation();
      await onFailure?.(error);
      return {started:true,ok:false,error};
    }
  }

  return Object.freeze({ALLOWED_DAYS,ANSWER_LABELS,VALUE_LABELS,escapeHtml,date,number,bytes,usd,percent,label,valueLabel,errorMessage,accessState,normalizeDays,costState,query,pageState,mediaRefreshDelay,safeAmplitudeLink,createRequestGate,createSelectionController,createAdminStateController,chartPoints,confirmation,mutationRequest,performMutation});
});
