const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const core = require('../../public/admin-core.js');

test('permissions keep guest, member, and admin states distinct', () => {
  assert.equal(core.accessState({authenticated:false,admin:false}), 'guest');
  assert.equal(core.accessState({authenticated:true,admin:false}), 'forbidden');
  assert.equal(core.accessState({authenticated:true,admin:true}), 'admin');
});

test('cost fixtures preserve known zero and unknown billing as separate facts', () => {
  assert.deepEqual(core.costState({estimatedUsd:0,unknownRequests:2}), {knownUsd:0,unknown:2,complete:false});
  assert.equal(core.usd(0), '$0.00');
  assert.equal(core.usd(null), '비용 미확인');
  assert.deepEqual(core.costState({estimatedUsd:0,unknownRequests:0}), {knownUsd:0,unknown:0,complete:true});
});

test('API errors are not converted into empty values', () => {
  assert.equal(core.errorMessage({message:'권한 저장소를 확인하지 못했어요.'}), '권한 저장소를 확인하지 못했어요.');
  assert.equal(core.number(undefined), '확인 불가');
  assert.equal(core.bytes(undefined), '확인 불가');
});

test('navigation gate rejects stale detail responses and cancelled work', () => {
  const gate=core.createRequestGate();
  const old=gate.begin(),current=gate.begin();
  assert.equal(old.signal.aborted,true);
  assert.equal(gate.current(old),false);
  assert.equal(gate.current(current),true);
  gate.cancel();
  assert.equal(gate.current(current),false);
});

test('analysis media timer cannot replace a later member selection', () => {
  const scheduled=[];
  const selection=core.createSelectionController({schedule:callback=>{scheduled.push(callback);return callback;},cancelSchedule:()=>{}});
  const analysisGeneration=selection.select('analysis','analysis-a');
  let reopened=false;
  selection.schedule('analysis','analysis-a',analysisGeneration,50_000,()=>{reopened=true;});
  selection.select('member','member-b');
  scheduled[0]();
  assert.equal(reopened,false,'stale timer callback is generation-bound even if cancellation races');
  assert.deepEqual(selection.snapshot().current,{kind:'member',id:'member-b'});
});

test('session gate blocks reads and mutations until verified admin, including retry state', () => {
  const controller=core.createAdminStateController(),action={kind:'delete',id:'analysis-a'};
  assert.equal(controller.canOperate(),false);
  assert.equal(controller.beginMutation(action),false);
  controller.failSession();
  assert.equal(controller.canOperate(),false);
  controller.beginSession();
  controller.setSession({authenticated:true,admin:false});
  assert.equal(controller.canOperate(),false);
  controller.beginSession();
  controller.setSession({authenticated:true,admin:true});
  assert.equal(controller.canOperate(),true);
  assert.equal(controller.beginMutation(action),true);
  assert.equal(controller.beginMutation(action),false,'a visible pending mutation cannot be duplicated');
  assert.deepEqual(controller.finishMutation(),action);
});

test('deferred detail GET cannot erase pending UI while deferred DELETE is active', async () => {
  const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
  const detailResponse=deferred(),deleteResponse=deferred();
  const detailGate=core.createRequestGate(),selection=core.createSelectionController();
  const adminState=core.createAdminStateController();adminState.setSession({authenticated:true,admin:true});
  const selectionToken=selection.select('analysis','analysis-a'),detailToken=detailGate.begin();
  let drawerState='refreshing';
  const detailRender=detailResponse.promise.then(()=>{if(detailGate.current(detailToken)&&selection.isCurrent('analysis','analysis-a',selectionToken))drawerState='enabled-actions';});
  const mutation=core.performMutation({
    action:{kind:'share',id:'analysis-a'},adminState,detailGate,selection,
    request:()=>deleteResponse.promise,
    onPending:()=>{drawerState='pending-disabled';},
    onSuccess:()=>{drawerState='success';},
    onFailure:()=>{drawerState='failure-enabled';},
  });
  assert.equal(detailToken.signal.aborted,true,'mutation invalidates the already-running detail request');
  assert.equal(drawerState,'pending-disabled');
  assert.equal(adminState.snapshot().mutation.id,'analysis-a');
  detailResponse.resolve({analysis:{id:'analysis-a'}});await detailRender;
  assert.equal(drawerState,'pending-disabled','stale GET cannot replace pending mutation controls');
  deleteResponse.resolve({status:'revoked'});await mutation;
  assert.equal(drawerState,'success');
  assert.equal(adminState.snapshot().mutation,null);
});

test('destructive action requires explicit confirmation and exact target', () => {
  const target={id:'9d1bc20f-1805-46cb-b8ea-5a0bc94e7d45',createdAt:'2026-09-12T00:00:00Z'};
  const deletion=core.confirmation('delete',target),share=core.confirmation('share',target);
  assert.equal(core.mutationRequest(deletion,false),null,'cancel causes no request');
  assert.deepEqual(core.mutationRequest(deletion,true),{method:'DELETE',path:`/api/admin/analyses/${target.id}`});
  assert.deepEqual(core.mutationRequest(share,true),{method:'DELETE',path:`/api/admin/analyses/${target.id}/share`});
  assert.match(deletion.message,/9d1bc20f/);
});

test('pagination honors an empty candidate page with hasMore true', () => {
  const state=core.pageState({items:[],page:4,total:90,hasMore:true,totalScope:'active-records-before-auth-check'});
  assert.equal(state.canNext,true);
  assert.equal(state.canPrev,true);
  assert.match(state.scope,/전 활성 후보/);
});

test('period selection allows only the contracted windows', () => {
  assert.equal(core.normalizeDays('1'),1);
  assert.equal(core.normalizeDays(7),7);
  assert.equal(core.normalizeDays('30'),30);
  assert.equal(core.normalizeDays('2'),7);
});

test('media refresh and Amplitude links preserve private and provider boundaries', () => {
  assert.equal(core.mediaRefreshDelay(['/api/admin/media?expires=20000'],10000),5000);
  assert.equal(core.safeAmplitudeLink('https://app.amplitude.com/analytics/x'),'https://app.amplitude.com/analytics/x');
  assert.equal(core.safeAmplitudeLink('https://amplitude.com.evil.test/x'),null);
});

test('client event ownership excludes server lifecycle duplicates and PII fields', () => {
  const source=fs.readFileSync(path.join(__dirname,'../../public/app.js'),'utf8');
  for(const event of ['analysis_started','photo_uploaded','analysis_sealed','answers_completed','share_created','feedback_submitted','analysis_deleted','login_completed']) {
    assert.doesNotMatch(source,new RegExp(`emitEvent\\(['\"]${event}`),event);
  }
  assert.match(source,/participation_clicked/);
  assert.match(source,/safeAcquisition\(location\.search, document\.referrer\)/);
  assert.match(source,/method: 'POST', keepalive:true/,'login navigation does not discard its event');
  assert.match(source,/record_view/);
  assert.match(source,/report_view/);
});

test('admin page wires authorization, selection timers, focusable rows, and pending mutation status', () => {
  const source=fs.readFileSync(path.join(__dirname,'../../public/admin.js'),'utf8');
  assert.match(source,/if\(!adminState\.canOperate\(\)\)return;state\.view=view/,'navigation is gated before rendering');
  assert.match(source,/data-action=\\?"retry-session\\?"/,'session failures retry verification, not a data loader');
  assert.match(source,/selection\.schedule\('analysis',a\.id,selectionToken/);
  assert.match(source,/selection\.isCurrent\('analysis',id,selectionToken\)/);
  assert.match(source,/core\.performMutation\(\{/,'page uses the tested mutation/detail invalidation sequence');
  assert.match(source,/<button class=\\?"row-link/,'table navigation uses native buttons');
  assert.doesNotMatch(source,/<tr data-open=/,'table rows are not pointer-only controls');
  assert.match(source,/setMutationStatus\([^;]+true\)/);
  assert.match(source,/querySelectorAll\('\[data-mutation\]'\).*disabled=pending/);
});

test('admin guest gate uses only the official local Google sign-in control', () => {
  const source=fs.readFileSync(path.join(__dirname,'../../public/admin.js'),'utf8');
  assert.match(source,/href="\/auth\/google\?next=\/admin"/);
  assert.match(source,/src="\/assets\/google-symbol\.svg"/);
  assert.match(source,/style="vertical-align:-3px;margin-right:6px"/);
  assert.match(source,/>Google로 관리자 로그인<\/a>/);
  assert.doesNotMatch(source,/href="\/auth\/kakao\?next=\/admin"/);
});

test('admin route serves the private shell without embedding operational data', async t => {
  const [{createApp},{loadConfig},{MemoryStore}]=await Promise.all([
    import('../../server/app.mjs'),import('../../server/config.mjs'),import('../../server/store.mjs'),
  ]);
  const config=loadConfig({DEMO_MODE:'true',APP_URL:'http://localhost:3000',IP_HASH_SECRET:'fixture'});
  const app=createApp({config,store:new MemoryStore(),providers:{}}),server=app.listen(0);
  await new Promise(resolve=>server.once('listening',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const response=await fetch(`http://127.0.0.1:${server.address().port}/admin`),html=await response.text();
  assert.equal(response.status,200);
  assert.match(html,/관리자 권한을 확인/);
  assert.match(html,/\/admin\.js/);
  assert.doesNotMatch(html,/member@example|estimatedUsd|ai_requests/);
});
