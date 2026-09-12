const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const publicFile = name => path.join(__dirname, '../../public', name);

test('privacy notice documents required Kakao and signup profile fields without exposing profile PII to AI or Amplitude', () => {
  const privacy = fs.readFileSync(publicFile('privacy.html'), 'utf8').normalize('NFC');
  const has = value => assert.ok(privacy.includes(value.normalize('NFC')), value);
  for (const field of ['닉네임','프로필 사진','카카오계정 이메일','이름','성별','출생연도','전화번호']) has(field);
  for (const requirement of [
    '7개 프로필 항목을 모두 카카오에 요청',
    '카카오 로그인에서 자동으로 확인',
    '카카오가 유효한 값을 제공하면 미리 채우고',
    '누락되거나 잘못된 값은 이용자가 직접 입력하거나 수정',
    '모두 필수',
    '회원 탈퇴할 때까지',
    '각각 수집·생성일부터 30일',
    'Supabase',
    '열람·정정·처리 중단·삭제·동의 철회 요청',
    '회원 프로필 정보는 Vertex AI, OpenAI 등 AI 공급자에게 전송하지 않습니다.',
    '회원 프로필 정보는 Amplitude에 전송하지 않습니다.',
    '내 기록에서 자료를 열람하거나 개별 기록 삭제·공유 중단',
    '서버 비밀키를 사용한 HMAC 해시',
    '원본 IP 주소는 저장하지 않습니다.',
    '가명 기기·사용자 식별자',
    '가명 세션 식별자',
    '사용자 원본 IP 주소와 서버 비밀키도 Amplitude에 전송하지 않습니다.',
    '허용된 캠페인 값과 이전 사이트 hostname',
    'AI 사용량 원장',
    '분석·회원 식별자 연결을 제거',
    '관리자 식별자·조치·대상 식별자·결과',
    '30일 보관',
    'Supabase Auth 인증 계정',
    '카카오 연결 해제를 요청합니다.',
    '연결 해제에 실패하면 서비스 탈퇴를 완료했다고 응답하지 않으며',
    '카카오 계정 자체를 삭제하지 않습니다.',
  ]) has(requirement);
  for (const unimplemented of ['서비스 내 이름과 기록 표시', '기록의 계정 식별 표시', '대상에 맞는 분석 카피', '입력 나이 일관성 확인', '중복 계정 처리']) {
    assert.ok(!privacy.includes(unimplemented), `unimplemented purpose: ${unimplemented}`);
  }

  for (const [field, purpose, retention] of [
    ['닉네임', '카카오 필수 프로필 제공 여부와 회원가입 완료 검증', '회원 탈퇴할 때까지'],
    ['프로필 사진', '카카오 필수 프로필 제공 여부와 회원가입 완료 검증', '회원 탈퇴할 때까지'],
    ['카카오계정 이메일', '계정 식별, 카카오 필수 프로필 제공 여부와 문의·삭제 요청 본인 확인', '회원 탈퇴할 때까지'],
    ['이름', '회원 프로필 기록과 문의·삭제 요청 본인 확인', '회원 탈퇴할 때까지'],
    ['성별', '필수 프로필 완성 여부와 입력 형식 검증', '회원 탈퇴할 때까지'],
    ['출생연도', '만 19세 이상 이용 자격 확인과 회원 프로필 기록', '회원 탈퇴할 때까지'],
    ['전화번호', '회원 프로필 기록·입력 형식 검증과 문의·삭제 요청 본인 확인', '회원 탈퇴할 때까지'],
  ]) {
    const row = new RegExp(`<tr>\\s*<th[^>]*>${field}<\\/th>\\s*<td[^>]*>[\\s\\S]*?<\\/td>\\s*<td[^>]*>${purpose}<\\/td>\\s*<td[^>]*>${retention}<\\/td>\\s*<\\/tr>`);
    assert.match(privacy, row, field);
  }
});

test('product and operations documents use the same seven-field Kakao acquisition contract', () => {
  const repositoryFile = name => path.join(__dirname, '../..', name);
  for (const name of ['README.md', 'docs/PRD.md', 'docs/operations/service-setup.md', 'public/terms.html']) {
    const document = fs.readFileSync(repositoryFile(name), 'utf8').normalize('NFC');
    assert.match(document, /카카오에 요청/, name);
    for (const field of ['닉네임', '프로필 사진', '카카오계정 이메일', '이름', '성별', '출생연도', '전화번호']) {
      assert.ok(document.includes(field), `${name}: ${field}`);
    }
    assert.match(document, /유효한 값을 제공하면 미리 채우|유효한 카카오 값으로 미리 채우/, name);
    assert.match(document, /누락[^.\n]*직접[^.\n]*수정|누락[^.\n]*완성·수정/, name);
  }
  const prd=fs.readFileSync(repositoryFile('docs/PRD.md'),'utf8').normalize('NFC');
  const setup=fs.readFileSync(repositoryFile('docs/operations/service-setup.md'),'utf8').normalize('NFC');
  const terms=fs.readFileSync(repositoryFile('public/terms.html'),'utf8').normalize('NFC');
  assert.match(prd,/KAKAO_ADMIN_KEY/);assert.match(prd,/카카오 연결 해제/);
  assert.match(setup,/KAKAO_ADMIN_KEY/);assert.match(setup,/카카오 연결 해제/);
  assert.match(terms,/카카오 연결 해제를 먼저 요청하고/);assert.match(terms,/연결 해제에 실패하면 탈퇴 완료로 처리하지 않습니다/);
});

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

test('signup fields expose inline error relationships and mobile policy links are independent 44px targets', () => {
  const html = fs.readFileSync(publicFile('signup.html'), 'utf8');
  const css = fs.readFileSync(publicFile('signup.css'), 'utf8');
  const script = fs.readFileSync(publicFile('signup.js'), 'utf8');
  for (const [control, error] of [
    ['name', 'name-error'],
    ['gender-group', 'gender-error'],
    ['birthyear', 'birthyear-error'],
    ['phone-number', 'phone-error'],
    ['terms-accepted', 'terms-error'],
    ['privacy-accepted', 'privacy-error'],
  ]) {
    assert.match(html, new RegExp(`id="${control}"[^>]+aria-describedby="[^"]*${error}[^"]*"`), control);
    assert.match(html, new RegExp(`id="${error}"[^>]+aria-live="polite"`), error);
  }
  assert.match(script, /addEventListener\('focusout'/);
  assert.match(script, /setAttribute\('aria-invalid',\s*'true'\)/);
  assert.match(script, /removeAttribute\('aria-invalid'\)/);
  assert.match(css, /\.consent-check a\{[^}]*display:inline-flex[^}]*min-(?:width|height):44px[^}]*min-(?:width|height):44px/);
});

test('touched validation renders one interacted field and clears it after valid input', () => {
  const signup = require('../../public/signup.js');
  const values = {
    name:'x',gender:'',birthyear:'2020',phoneNumber:'123',termsAccepted:false,privacyAccepted:false,
  };
  const rendered = [];
  const automatic = {nickname:'민수',email:'member@example.com',photoReady:true};
  const touched = signup.createTouchedValidation({
    read:() => ({...values}),
    validateCurrent:current => signup.validate(current, {automatic,currentYear:2026}),
    showErrors:(errors, fields) => rendered.push({errors,fields:[...fields]}),
  });

  assert.deepEqual(touched.snapshot(), []);
  assert.deepEqual(rendered, []);
  for (const [field, validValue, message] of [
    ['name', '박민수', '이름을 2~50자로 입력해주세요.'],
    ['gender', 'male', '성별을 선택해주세요.'],
    ['birthyear', '1995', '만 19세 이상의 출생연도를 입력해주세요.'],
    ['phoneNumber', '01012345678', '한국 휴대전화 번호를 확인해주세요.'],
    ['termsAccepted', true, '이용약관 동의가 필요해요.'],
    ['privacyAccepted', true, '개인정보 수집·이용 동의가 필요해요.'],
  ]) {
    touched.blur(field);
    assert.deepEqual(rendered.at(-1).fields, [field]);
    assert.equal(rendered.at(-1).errors[field], message);
    values[field] = validValue;
    touched.change(field);
    assert.equal(rendered.at(-1).errors[field], undefined);
  }
  const renderedCount = rendered.length;
  touched.change('privacyAccepted');
  assert.equal(rendered.length, renderedCount + 1);
  touched.change('unknown');
  assert.equal(rendered.length, renderedCount + 1);
});

test('DOM error view updates aria-invalid for all editable and policy controls', () => {
  const signup = require('../../public/signup.js');
  const node = () => ({textContent:'',attributes:{},setAttribute(name,value){this.attributes[name]=value;},removeAttribute(name){delete this.attributes[name];}});
  const errors = Object.fromEntries(['name-error','gender-error','birthyear-error','phone-error','terms-error','privacy-error'].map(id => [id,node()]));
  const controls = {
    name:node(),birthyear:node(),phoneNumber:node(),termsAccepted:node(),privacyAccepted:node(),
  };
  const genders = [node(),node()];
  const genderGroup = node();
  const form = {
    elements:controls,
    querySelectorAll(selector){return selector === 'input[name="gender"]' ? genders : [];},
  };
  const document = {
    getElementById(id){return id === 'signup-form' ? form : id === 'gender-group' ? genderGroup : errors[id] || node();},
    querySelector(selector){return selector === '.automatic-card' ? node() : node();},
  };
  const view = signup.createDomView(document);
  const messages = {name:'이름 오류',gender:'성별 오류',birthyear:'출생연도 오류',phoneNumber:'전화번호 오류',termsAccepted:'약관 오류',privacyAccepted:'개인정보 오류'};
  const fields = new Set(Object.keys(messages));
  view.showErrors(messages, fields);
  assert.equal(errors['name-error'].textContent, '이름 오류');
  assert.equal(controls.name.attributes['aria-invalid'], 'true');
  assert.equal(genderGroup.attributes['aria-invalid'], 'true');
  assert.equal(genders.every(control => control.attributes['aria-invalid'] === 'true'), true);
  for (const field of ['birthyear','phoneNumber','termsAccepted','privacyAccepted']) assert.equal(controls[field].attributes['aria-invalid'], 'true', field);
  assert.equal(errors['privacy-error'].textContent, '개인정보 오류');

  view.showErrors({}, fields);
  assert.equal(errors['name-error'].textContent, '');
  assert.equal(controls.name.attributes['aria-invalid'], undefined);
  assert.equal(genders.every(control => control.attributes['aria-invalid'] === undefined), true);
  assert.equal(genderGroup.attributes['aria-invalid'], undefined);
  for (const field of ['birthyear','phoneNumber','termsAccepted','privacyAccepted']) assert.equal(controls[field].attributes['aria-invalid'], undefined, field);
});

test('validation combines in-memory Kakao identity with four normalized editable fields', () => {
  const signup = require('../../public/signup.js');
  const values = {name:'  박민수 ',gender:'MALE',birthyear:' 1995 ',phoneNumber:'010-1234-5678',termsAccepted:true,privacyAccepted:true};
  const automatic={nickname:'  민수  ',email:'  MEMBER@Example.COM ',photoReady:true};
  const result = signup.validate(values, {automatic,currentYear:2026});
  assert.equal(result.valid, true);
  assert.deepEqual(result.payload, {name:'박민수',gender:'male',birthyear:'1995',phoneNumber:'+821012345678',termsAccepted:true,privacyAccepted:true});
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
  assert.deepEqual(JSON.parse(calls.find(([,o])=>o.method==='POST')[1].body),{name:'박민수',gender:'male',birthyear:'1995',phoneNumber:'+821012345678',termsAccepted:true,privacyAccepted:true});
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
