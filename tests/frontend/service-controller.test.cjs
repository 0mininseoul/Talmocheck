const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const core=require('../../public/app-core.js');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function harness(device={}){
  const events={},timers=new Map(),requests=[];let timerId=0;
  const element=()=>({innerHTML:'',textContent:'',hidden:true,scrollTop:0,dataset:{},isConnected:true,value:'',addEventListener(){},querySelector(){return null;},querySelectorAll(){return [];},showModal(){this.open=true;},close(){this.open=false;}});
  const nodes=new Map(),node=id=>{if(!nodes.has(id))nodes.set(id,element());return nodes.get(id);};
  const document={getElementById:node,querySelector(){return null;},querySelectorAll(){return [];},addEventListener(name,fn){events[name]=fn;},referrer:''};
  const location={pathname:'/',search:'',href:'https://local.invalid/',assigned:null,assign(path){this.assigned=path;this.pathname=new URL(path,this.href).pathname;}};
  const context={navigator:device,document,location,history:{pushState(_a,_b,path){location.pathname=path;},replaceState(_a,_b,path){location.pathname=path;}},matchMedia:()=>({matches:true}),URL,URLSearchParams,Intl,crypto:{},console,
    setTimeout(fn){const id=++timerId;timers.set(id,fn);return id;},clearTimeout(id){timers.delete(id);},setInterval(){return ++timerId;},clearInterval(){},
    fetch(path,options){return new Promise(resolve=>requests.push({path,options,resolve(payload,status=200){resolve({status,ok:status<400,json:async()=>payload});}}));}};
  context.window={HairAppCore:core,HairReportView:require('../../public/report-view.js'),addEventListener(name,fn){events[name]=fn;}};
  vm.createContext(context);
  const source=fs.readFileSync(require.resolve('../../public/app.js'),'utf8').replace('  boot();','  window.controller = {state,boot,loadResult,loadRecords,renderLanding,refreshMediaEnvelope,prepareShare,saveNote,retryCharacter,startCamera};');
  vm.runInContext(source,context);
  const controller=context.window.controller;controller.state.authenticated=true;controller.state.records=[{id:'A',note:''},{id:'B',note:''}];
  function reply(path,payload,status=200){const req=requests.find(r=>r.path===path&&!r.done);assert.ok(req,`pending ${path}`);req.done=true;req.resolve(payload,status);}
  function click(dataset){const target={dataset,closest(selector){return selector==='[data-nav]'?(dataset.nav?this:null):selector==='button'?this:null;}};events.click({target,preventDefault(){}});}
  return {...controller,requests,reply,click,nodes,timers,location,app:node('app'),toast:node('toast')};
}
const report=id=>({status:'ready',report:{id,score:40,age:24,scope:'hairline',createdAt:'2026-09-12',roast:`REPORT-${id}`,photos:[],sections:[],character:{status:'failed'}}});
test('actual controller rejects A after B has rendered and stale load errors',async()=>{
  for(const staleError of [false,true]){
    const h=harness(),a=h.loadResult('A'),b=h.loadResult('B');h.reply('/api/analyses/B',report('B'));await b;
    h.reply('/api/analyses/A',staleError?{error:{message:'STALE-ERROR'}}:report('A'),staleError?500:200);await a;
    assert.match(h.app.innerHTML,/REPORT-B/);assert.doesNotMatch(h.app.innerHTML,/REPORT-A|STALE-ERROR/);assert.equal(h.state.analysisId,'B');
  }
});
test('media and share completions from A cannot alter B or survive navigation',async()=>{
  const h=harness();let a=h.loadResult('A');h.reply('/api/analyses/A',report('A'));await a;
  const media=h.refreshMediaEnvelope();const b=h.loadResult('B');h.reply('/api/analyses/B',report('B'));await b;
  h.reply('/api/analyses/A',report('A'));await media;
  h.reply('/api/analyses/A/share',{url:'https://local.invalid/share/A'});await tick();
  assert.equal(h.state.currentEnvelope.report.id,'B');assert.equal(h.state.shareSnapshot,null);
  h.renderLanding();h.reply('/api/analyses/B/share',{url:'https://local.invalid/share/B'});await tick();assert.equal(h.state.shareSnapshot,null);
});
test('stale media failure schedules no retry and stale note completion changes no other record',async()=>{
  const h=harness();const a=h.loadResult('A');h.reply('/api/analyses/A',report('A'));await a;
  const button={disabled:false,textContent:'',isConnected:true};h.app.querySelector=selector=>selector.includes('save-note')?button:null;h.nodes.get('note-select').value='haircut';h.saveNote();
  const media=h.refreshMediaEnvelope();h.renderLanding();const before=h.timers.size;
  h.reply('/api/analyses/A',{error:{message:'stale media'}},500);await media;assert.equal(h.timers.size,before);
  h.state.analysisId='B';h.reply('/api/analyses/A/note',null,204);await tick();assert.equal(h.state.records.find(r=>r.id==='B').note,'');assert.notEqual(h.toast.textContent,'기록 메모를 저장했어요.');
});
test('confirmation captures record identity and navigation cancels pending confirmation',async()=>{
  const h=harness();h.state.analysisId='A';h.click({action:'delete-current'});h.state.analysisId='B';h.click({action:'confirm-ok'});
  assert.ok(h.requests.some(r=>r.path==='/api/analyses/A'&&r.options.method==='DELETE'));assert.ok(!h.requests.some(r=>r.path==='/api/analyses/B'));
  const other=harness();other.state.analysisId='A';other.click({action:'delete-current'});other.renderLanding();other.click({action:'confirm-ok'});assert.equal(other.requests.length,0);
});

test('logout immediately invalidates in-flight result/share/records responses',async()=>{
 const h=harness();const a=h.loadResult('A');h.click({action:'logout'});h.click({action:'confirm-ok'});
 assert.equal(h.state.authenticated,false);assert.equal(h.state.analysisId,null);
 h.reply('/api/analyses/A',report('A'));await a;assert.doesNotMatch(h.app.innerHTML,/REPORT-A/);
 h.reply('/auth/logout',null,204);await tick();assert.equal(h.state.currentEnvelope,null);
 const other=harness();const records=other.loadRecords();other.renderLanding();other.reply('/api/records',{records:[]});await records;assert.equal(other.state.route,'landing');
});
test('deletion invalidates a share request before completion and keeps the captured mutation target',async()=>{
 const h=harness(),a=h.loadResult('A');h.reply('/api/analyses/A',report('A'));await a;
 h.click({action:'delete-current'});h.click({action:'confirm-ok'});h.reply('/api/analyses/A/share',{url:'https://local.invalid/s/stale'});await tick();assert.equal(h.state.shareSnapshot,null);
 h.reply('/api/analyses/A',null,204);await tick();assert.equal(h.state.analysisId,null);assert.equal(h.state.route,'records');
});
test('stale character retry and feedback errors cannot change the new view',async()=>{
 const h=harness(),a=h.loadResult('A');h.reply('/api/analyses/A',report('A'));await a;
 const retry=h.retryCharacter();h.click({feedback:'true'});h.renderLanding();
 h.reply('/api/analyses/A/character/retry',{error:{message:'STALE RETRY'}},500);await retry;
 h.reply('/api/analyses/A/feedback',{error:{message:'STALE FEEDBACK'}},500);await tick();assert.doesNotMatch(h.toast.textContent,/STALE/);assert.equal(h.state.route,'landing');
});
test('capture chooser advertises only verified preprocessing formats',()=>{
 const h=harness();h.click({action:'retake-hairline'});assert.match(h.app.innerHTML,/JPEG · PNG · WebP/);assert.match(h.app.innerHTML,/image\/heic/);assert.match(h.app.innerHTML,/\.heif/);
});


test('initial boot cannot navigate or restore session after another navigation',async()=>{
 const h=harness(),boot=h.boot();h.renderLanding();h.reply('/api/config',{demo:false});await boot;
 assert.equal(h.state.route,'landing');assert.ok(!h.requests.some(r=>r.path==='/api/session'));
});
test('incomplete member boot redirects only the member records destination to signup',async()=>{
 const records=harness();records.location.pathname='/records';records.location.href='https://local.invalid/records';const boot=records.boot();records.reply('/api/config',{demo:false});await tick();records.reply('/api/session',{authenticated:true,onboardingComplete:false,onboardingRequired:true,admin:false});await tick();records.reply('/api/admin/session',{authenticated:true,admin:false});await boot;
 assert.equal(records.location.assigned,'/signup?next=%2Frecords');
 const landing=harness(),landingBoot=landing.boot();landing.reply('/api/config',{demo:false});await tick();landing.reply('/api/session',{authenticated:true,onboardingComplete:false,onboardingRequired:true,admin:false});await tick();landing.reply('/api/admin/session',{authenticated:true,admin:false});await landingBoot;
 assert.equal(landing.location.assigned,null);assert.equal(landing.state.route,'landing');
});
test('incomplete member records navigation redirects to signup and logout clears onboarding state',async()=>{
 const h=harness();h.state.onboardingRequired=true;h.click({nav:'records'});assert.equal(h.location.assigned,'/signup?next=%2Frecords');
 const other=harness();other.state.onboardingRequired=true;other.click({action:'logout'});other.click({action:'confirm-ok'});assert.equal(other.state.onboardingRequired,false);
});
test('share revocation resumes current result media refresh without preparing a new share',async()=>{
 const h=harness(),a=h.loadResult('A'),payload=report('A');payload.report.photos=[{part:'hairline',url:'/api/media?expires=9999999999999'}];h.reply('/api/analyses/A',payload);await a;
 h.click({action:'revoke-share'});h.click({action:'confirm-ok'});const request=h.requests.find(r=>r.path==='/api/analyses/A/share'&&r.options.method==='DELETE');assert.ok(request);request.done=true;request.resolve(null,204);await tick();
 assert.ok(h.state.mediaTimer);assert.equal(h.requests.filter(r=>r.path==='/api/analyses/A/share'&&r.options.method==='POST').length,1);assert.equal(h.state.shareSnapshot,null);
});

 test('mobile camera picker opens synchronously in the tap without requesting webcam permission',async()=>{
  let clicks=0;const h=harness({userAgent:'iPhone',mediaDevices:{getUserMedia(){assert.fail('native camera must not use getUserMedia');}}});
  h.state.route='capture';h.nodes.set('camera-input',{click(){clicks++;}});
  const opening=h.startCamera();assert.equal(clicks,1);await opening;assert.equal(h.requests.length,0);
 });

test('QA guest sees teaser first then full report without opening login or member controls',async()=>{
 const h=harness();h.state.authenticated=false;h.state.qaAccess=true;
 const envelope={...report('A'),qaAccess:true,teaser:{id:'A',roast:'TEASER',photos:[]}};
 const first=h.loadResult('A');h.reply('/api/analyses/A',envelope);await first;
 assert.equal(h.state.route,'teaser');h.click({action:'open-login'});
 h.reply('/api/analyses/A',envelope);await tick();
 assert.equal(h.state.route,'report');assert.match(h.app.innerHTML,/REPORT-A/);
 assert.doesNotMatch(h.app.innerHTML,/id="note-select"|data-nav="records"|data-action="reuse-answers"|\/export"/);
 assert.notEqual(h.nodes.get('login-dialog').open,true);
 assert.equal(h.state.authenticated,false);
 const reload=h.loadResult('A');h.reply('/api/analyses/A',{status:'ready',teaser:envelope.teaser});await reload;
 assert.equal(h.state.route,'teaser');
});
