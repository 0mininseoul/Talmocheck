const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const publicFile = name => path.join(__dirname, '../../public', name);

test('signup document exposes four editable required fields and automatic Kakao disclosure', () => {
  const html = fs.readFileSync(publicFile('signup.html'), 'utf8');
  assert.match(html, /<title>[^<]*탈모 판독기/);
  assert.match(html, /<form[^>]+id="signup-form"/);
  for (const [id, label] of [['name','이름'],['gender-group','성별'],['birthyear','출생연도'],['phone-number','전화번호']]) {
    assert.match(html, new RegExp(`(?:id="${id}"|for="${id}")[\\s\\S]{0,180}${label}|${label}[\\s\\S]{0,180}(?:id="${id}"|for="${id}")`), label);
  }
  assert.equal((html.match(/class="required-mark"/g) || []).length, 4);
  assert.match(html, /<label for="phone-number">전화번호 <span class="required-mark">필수<\/span><\/label>/);
  assert.match(html, /닉네임·프로필 사진·카카오계정 이메일은 카카오 로그인에서 자동으로 확인해요\./);
  assert.doesNotMatch(html, /name="(?:nickname|email|profilePhoto)"/);
  assert.doesNotMatch(html, /type="file"|data-action="choose-photo"|id="photo-preview"/);
});

test('signup semantics include choices, policies, actions, and bounded mobile inputs', () => {
  const html = fs.readFileSync(publicFile('signup.html'), 'utf8');
  assert.match(html, /<fieldset[^>]+id="gender-group"[\s\S]*?<legend>[\s\S]*?성별[\s\S]*?<\/legend>[\s\S]*?value="male"[\s\S]*?value="female"/);
  assert.match(html, /id="terms-accepted"[^>]+required/);assert.match(html, /id="privacy-accepted"[^>]+required/);
  assert.match(html, /href="\/terms"/);assert.match(html, /href="\/privacy"/);assert.match(html, /id="signup-submit"[^>]+disabled/);assert.match(html, /data-action="withdraw"/);
  assert.match(html, /id="form-status"[^>]+role="status"[^>]+aria-live="polite"/);
  assert.match(html, /id="name"[^>]+maxlength="50"[^>]+autocomplete="name"/);
  assert.match(html, /id="birthyear"[^>]+inputmode="numeric"[^>]+maxlength="4"/);
  assert.match(html, /id="phone-number"[^>]+type="tel"[^>]+maxlength="18"[^>]+autocomplete="tel"/);
  assert.doesNotMatch(html, /member@example|010-1234|199[0-9]|홍길동/);
  const script = fs.readFileSync(publicFile('signup.js'), 'utf8');
  assert.doesNotMatch(script, /localStorage|sessionStorage|sendBeacon|\/api\/events|console\./);
  assert.doesNotMatch(script, /\.dataset\s*=|createObjectURL|revokeObjectURL|\/api\/profile\/photo|FormData/);
});

test('validation combines in-memory Kakao identity with four normalized editable fields', () => {
  const signup = require('../../public/signup.js');
  const values = {name:'  박민수 ',gender:'MALE',birthyear:' 1995 ',phoneNumber:'010-1234-5678',termsAccepted:true,privacyAccepted:true};
  const automatic={nickname:'  민수  ',email:'  MEMBER@Example.COM ',photoReady:true};
  const result = signup.validate(values, {automatic,currentYear:2026});
  assert.equal(result.valid, true);
  assert.deepEqual(result.payload, {nickname:'민수',email:'member@example.com',name:'박민수',gender:'male',birthyear:'1995',phoneNumber:'+821012345678',profileImageSource:'kakao',termsAccepted:true,privacyAccepted:true});
});

test('validation disables completion when editable or automatic Kakao data is missing', () => {
  const signup = require('../../public/signup.js');
  const base={name:'박민수',gender:'female',birthyear:'1995',phoneNumber:'+821012345678',termsAccepted:true,privacyAccepted:true};
  const automatic={nickname:'민수',email:'member@example.com',photoReady:true};
  assert.equal(signup.canSubmit(base,{automatic,currentYear:2026}),true);
  for (const patch of [{name:'x'},{gender:''},{birthyear:'2020'},{phoneNumber:'123'},{termsAccepted:false},{privacyAccepted:false}]) assert.equal(signup.canSubmit({...base,...patch},{automatic,currentYear:2026}),false,JSON.stringify(patch));
  for (const patch of [{nickname:''},{email:''},{photoReady:false}]) assert.equal(signup.canSubmit(base,{automatic:{...automatic,...patch},currentYear:2026}),false,JSON.stringify(patch));
});

test('controller populates only editable draft fields and retains automatic values in memory', async () => {
  const signup = require('../../public/signup.js'),view=viewHarness();
  const controller = signup.createController({request:async()=>({draft:{nickname:'민수',email:'member@example.com',name:'박민수',gender:'male',unknown:'secret'},photoAvailable:true,next:'/records'}),view,navigate(){}});
  await controller.load('/records');
  assert.deepEqual(view.populated,{name:'박민수',gender:'male'});assert.equal(view.automaticReady,true);
  assert.deepEqual(controller.snapshot().automatic,{nickname:'민수',email:'member@example.com',photoReady:true});assert.equal(controller.snapshot().next,'/records');
});

test('missing automatic Kakao values block completion with a fixed non-PII message', async () => {
  const signup = require('../../public/signup.js');
  for (const payload of [{draft:{email:'member@example.com'},photoAvailable:true,next:'/'},{draft:{nickname:'민수'},photoAvailable:true,next:'/'},{draft:{nickname:'민수',email:'member@example.com'},photoAvailable:false,next:'/'}]) {
    const view=viewHarness(),controller=signup.createController({request:async()=>payload,view,navigate(){}});await controller.load('/');
    assert.equal(view.automaticReady,false);assert.equal(view.statuses.at(-1),'카카오 계정 필수 정보를 확인할 수 없어요. 카카오 로그인 동의 항목을 확인한 뒤 다시 로그인해주세요.');
  }
});

test('controller keeps the four-field review form visible for guests and fixes protected actions', async () => {
  const signup = require('../../public/signup.js'),view=viewHarness();
  const controller = signup.createController({request:async()=>{const error=new Error('provider detail');error.status=401;throw error;},view,navigate(){}});await controller.load('/records');
  assert.equal(controller.snapshot().authenticated,false);assert.equal(view.disabled,false);await controller.submit({});await controller.withdraw();
  assert.equal(view.statuses.at(-1),'로그인 후 회원가입을 완료할 수 있어요.');assert.equal(view.cleared,0);
});

test('controller guards duplicate submit and trusts only a local server next', async () => {
  const signup = require('../../public/signup.js'),calls=[],view=viewHarness(),destinations=[];let finishPost;
  const values={name:'박민수',gender:'male',birthyear:'1995',phoneNumber:'01012345678',termsAccepted:true,privacyAccepted:true};
  const request=(url,options={})=>{calls.push([url,options]);if(options.method==='POST')return new Promise(resolve=>{finishPost=resolve;});return Promise.resolve({draft:{nickname:'민수',email:'member@example.com'},photoAvailable:true,next:'/records'});};
  const controller=signup.createController({request,view,navigate:path=>destinations.push(path)});await controller.load('https://evil.invalid/steal');
  const first=controller.submit(values),second=controller.submit(values);await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls.filter(([,o])=>o.method==='POST').length,1);assert.equal(calls.some(([url])=>url==='/api/profile/photo'),false);
  finishPost({complete:true,next:'https://evil.invalid/stolen'});await Promise.all([first,second]);assert.deepEqual(destinations,['/']);assert.equal(view.cleared,1);
  assert.deepEqual(controller.snapshot().automatic,{nickname:null,email:null,photoReady:false});
});

test('recoverable submit errors preserve fields and withdrawal clears then returns home', async () => {
  const signup = require('../../public/signup.js'),view=viewHarness(),destinations=[];let fail=true;
  const request=async(url,options={})=>{if(options.method==='POST'&&fail){const error=new Error('잠시 후 다시 시도해주세요.');error.status=500;throw error;}return options.method==='DELETE'?null:{draft:{nickname:'민수',email:'member@example.com'},photoAvailable:true,next:'/records'};};
  const controller=signup.createController({request,view,navigate:path=>destinations.push(path)});await controller.load('/records');
  const values={name:'박민수',gender:'male',birthyear:'1995',phoneNumber:'01012345678',termsAccepted:true,privacyAccepted:true};
  await controller.submit(values);assert.equal(view.cleared,0);assert.match(view.statuses.at(-1),/다시 시도/);fail=false;await controller.withdraw();assert.equal(view.cleared,1);assert.deepEqual(destinations,['/']);
});

function viewHarness(){return {populated:null,automaticReady:null,statuses:[],cleared:0,disabled:null,populate(value){this.populated=value;},setAutomaticReady(value){this.automaticReady=value;},setStatus(message){this.statuses.push(message);},setBusy(){},setFormDisabled(value){this.disabled=value;},clearSensitive(){this.cleared++;},showErrors(){}};}

test('server serves the standalone signup and extensionless policy routes', async t => {
  const [{createApp},{loadConfig},{MemoryStore}]=await Promise.all([import('../../server/app.mjs'),import('../../server/config.mjs'),import('../../server/store.mjs')]);
  const config=loadConfig({DEMO_MODE:'true',APP_URL:'http://localhost:3000',IP_HASH_SECRET:'fixture'}),server=createApp({config,store:new MemoryStore(),providers:{}}).listen(0);
  await new Promise(resolve=>server.once('listening',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base=`http://127.0.0.1:${server.address().port}`,signup=await (await fetch(`${base}/signup`)).text();assert.match(signup,/id="signup-form"/);assert.doesNotMatch(signup,/id="login-dialog"/);
  for (const route of ['/terms','/privacy']) assert.equal((await fetch(base+route)).status,200,route);
});
