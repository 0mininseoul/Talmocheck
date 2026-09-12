const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../../public/app-core.js');

const complete = {
  age: 24,
  change: 'hairline',
  symptoms: 'none',
  father: 'no',
  maternal: 'unknown',
  relatives: 'unknown',
  care: 'none',
};

test('question branches expose only required follow-ups', () => {
  assert.deepEqual(core.visibleQuestions(complete), [
    'change', 'symptoms', 'father', 'maternal', 'relatives', 'care',
  ]);
  assert.deepEqual(core.visibleQuestions({ ...complete, symptoms: 'sudden', father: 'yes', care: 'oral' }), [
    'change', 'symptoms', 'trigger', 'father', 'fatherAge', 'maternal',
    'relatives', 'care', 'careSince',
  ]);
});

test('changing a branch removes stale follow-up answers', () => {
  const sanitized = core.sanitizeAnswers({
    ...complete,
    symptoms: 'none', trigger: 'surgery',
    father: 'no', fatherAge: '30s',
    care: 'none', careSince: 'over6',
  });
  assert.equal(sanitized.trigger, undefined);
  assert.equal(sanitized.fatherAge, undefined);
  assert.equal(sanitized.careSince, undefined);

  const cleared = core.clearFrom({ ...complete, father: 'yes', fatherAge: '30s', maternal: 'both' }, 'father');
  assert.equal(cleared.father, undefined);
  assert.equal(cleared.fatherAge, undefined);
  assert.equal(cleared.maternal, undefined);
  assert.equal(cleared.symptoms, 'none');
});

test('completion follows active branches and validates age', () => {
  assert.equal(core.questionnaireComplete(complete), true);
  assert.equal(core.questionnaireComplete({ ...complete, age: 18 }), false);
  assert.equal(core.questionnaireComplete({ ...complete, symptoms: 'sudden' }), false);
  assert.equal(core.questionnaireComplete({ ...complete, symptoms: 'sudden', trigger: 'unknown' }), true);
});

test('server text escaping blocks model markup from becoming DOM HTML', () => {
  assert.equal(core.escapeHtml('<img src=x onerror="alert(1)">'), '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
  assert.equal(core.escapeHtml(`A&B's`), 'A&amp;B&#39;s');
});

test('record comparison requires the same scope and rule version', () => {
  const current = { id:'new', scope:'hairline', ruleVersion:'v1', score:40 };
  const records = [
    current,
    { id:'same', scope:'hairline', ruleVersion:'v1', score:35 },
    { id:'scope', scope:'hairline-crown', ruleVersion:'v1', score:30 },
    { id:'rule', scope:'hairline', ruleVersion:'v2', score:30 },
    { id:'invalid', scope:'hairline', ruleVersion:'v1', score:null },
  ];
  assert.deepEqual(core.comparableRecords(records,current).map(item=>item.id), ['same']);
});

test('media expiry consumes server epoch milliseconds and refreshes five seconds early', () => {
  const expires = 1789184512345;
  const url = `/api/media?path=a.webp&expires=${expires}&signature=x`;
  assert.equal(core.expiresFromMediaUrl(url), expires);
  assert.equal(core.mediaRefreshDelay([url], expires - 60_000), 55_000);
  assert.equal(core.mediaRefreshDelay([url], expires - 3_000), 0);
});

test('history routes distinguish reports from workflow fallbacks', () => {
  const id = '9d1bc20f-1805-46cb-b8ea-5a0bc94e7d45';
  assert.deepEqual(core.routeFromPath(`/result/${id}`), {name:'result',id});
  assert.deepEqual(core.routeFromPath('/records'), {name:'records'});
  assert.deepEqual(core.routeFromPath('/not-a-route'), {name:'landing'});
});

test('API errors show only the public message', () => {
  assert.equal(core.apiErrorMessage({error:{code:'X',message:'다시 찍어주세요.'}}), '다시 찍어주세요.');
  assert.equal(core.apiErrorMessage({raw:'secret'}), '요청을 처리하지 못했어요. 잠시 뒤 다시 시도해주세요.');
});

test('character polling follows pending to ready and cancels stale report work', async () => {
  const jobs = [];
  const updates = [];
  const reports = [
    { report: { id:'one', character:{status:'pending'} } },
    { report: { id:'one', character:{status:'ready',url:'/wife.webp'} } },
  ];
  const poller = core.createCharacterPoller({
    fetchReport: async id => ({ ...reports.shift(), requestedId:id }),
    onUpdate: (character, payload) => updates.push([character.status, payload.requestedId]),
    schedule: callback => { jobs.push(callback); return callback; },
    cancelSchedule: callback => {
      const index = jobs.indexOf(callback);
      if (index >= 0) jobs.splice(index, 1);
    },
  });

  poller.start('one');
  await jobs.shift()();
  assert.deepEqual(updates, [['pending','one']]);
  assert.equal(jobs.length, 1, 'pending character schedules another fetch');
  await jobs.shift()();
  assert.deepEqual(updates, [['pending','one'],['ready','one']]);
  assert.equal(jobs.length, 0, 'ready character stops polling');

  poller.start('old');
  const stale = jobs.shift();
  poller.start('new');
  await stale();
  assert.equal(updates.some(([,id]) => id === 'old'), false, 'route change ignores stale response');
  poller.cancel();
  assert.equal(jobs.length, 0, 'route change cancels the scheduled report poll');
});

test('auth and share helpers expose only fixed messages, verified events, and safe links', () => {
  assert.equal(core.authResultMessage('cancelled'), '카카오 로그인을 취소했어요. 다시 시도할 수 있어요.');
  assert.equal(core.authResultMessage('failed'), '카카오 로그인을 완료하지 못했어요. 잠시 뒤 다시 시도해주세요.');
  assert.equal(core.authResultMessage('<provider secret>'), null);
  assert.equal(core.telemetryEvent('share_click'), 'share_attempted');
  assert.equal(core.telemetryEvent('share_prefetch'), null);
  assert.equal(core.telemetryEvent('auth_return', {authenticated:true,authResult:'success',verifiedLogin:true}), null);
  assert.equal(core.telemetryEvent('auth_return', {authenticated:true,authResult:'success',verifiedLogin:false}), null);
  assert.equal(core.telemetryEvent('auth_return', {authenticated:false,authResult:'success'}), null);
  assert.equal(core.telemetryEvent('auth_return', {authenticated:true,authResult:'failed'}), null);
  assert.equal(core.safeShareUrl({url:'https://example.test/s/abc'}), 'https://example.test/s/abc');
  assert.equal(core.safeShareUrl({url:'javascript:alert(1)'}), null);
});

test('first-touch acquisition keeps only bounded UTM values and referrer hostname', () => {
  assert.deepEqual(core.safeAcquisition('?utm_source=naver&utm_medium=paid-social&utm_campaign=fall.2026&email=x%40y.test', 'https://News.Example.com/private/path?q=secret'), {
    utm_source:'naver', utm_medium:'paid-social', utm_campaign:'fall.2026', referrer_host:'news.example.com',
  });
  assert.deepEqual(core.safeAcquisition('?utm_source=user%40example.com&utm_campaign=' + 'a'.repeat(65), 'not a URL'), {});
});

test('held latest and prior scores never participate in arithmetic comparisons',()=>{
  const current={id:'current',scope:'hairline',ruleVersion:'v1',score:40};
  const prior={...current,id:'prior',score:30};
  assert.deepEqual(core.comparableRecords([prior],{...current,score:null}),[]);
  assert.deepEqual(core.comparableRecords([{...prior,score:null}],current),[]);
  assert.deepEqual(core.comparableRecords([prior],current),[prior]);
});
