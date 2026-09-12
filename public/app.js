(() => {
  'use strict';

  const app = document.getElementById('app');
  const toast = document.getElementById('toast');
  const loginDialog = document.getElementById('login-dialog');
  const confirmDialog = document.getElementById('confirm-dialog');
  const shareDialog = document.getElementById('share-fallback-dialog');
  const core = window.HairAppCore;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const resultMotion = window.createResultMotion ? createResultMotion(app, reducedMotion) : null;
  const noteLabels = Object.freeze({
    start: '관리 시작', ongoing: '관리 계속', stopped: '관리 중단', haircut: '헤어컷', other: '기타',
  });
  const questions = Object.freeze({
    change: { title: '최근 6개월 동안\n어떤 변화가 있었나요?', options: [['none','변화가 없어요'],['hairline','이마 양쪽이 더 깊어졌어요'],['crown','정수리가 더 비어 보여요'],['density','전체적으로 숱이 줄었어요'],['weak','모발에 힘이 약해졌어요'],['unknown','잘 모르겠어요']] },
    symptoms: { title: '이런 증상도 함께 있나요?', options: [['sudden','머리카락이 갑자기 많이 빠져요'],['patch','동그랗게 빈 곳이 있어요'],['pain','통증이나 심한 가려움이 있어요'],['none','없어요'],['unknown','잘 모르겠어요']] },
    trigger: { title: '최근 큰 변화가 있었나요?', description: '갑작스러운 빠짐과 함께 있었던 일을 알려주세요.', options: [['illness','큰 질병'],['surgery','수술'],['weight','급격한 체중 변화'],['none','없어요'],['unknown','잘 모르겠어요']] },
    father: { title: '아버지에게도\n비슷한 변화가 있나요?', description: '이마 양쪽이 뒤로 들어갔거나 정수리의 숱이 줄어드셨나요?', options: [['yes','있어요'],['no','없어요'],['unknown','잘 모르겠어요']] },
    fatherAge: { title: '처음 눈에 띈 나이를\n아시나요?', options: [['under30','30세 전'],['30s','30대'],['40s','40대'],['50plus','50세 이상'],['unknown','잘 모르겠어요']] },
    maternal: { title: '외가 쪽에도\n비슷한 변화가 있나요?', options: [['grandfather','외할아버지'],['mother','어머니'],['both','두 분 모두'],['none','없어요'],['unknown','잘 모르겠어요']] },
    relatives: { title: '친할아버지나 친형제에게도 있나요?', description: '선택 상세예요. 모르면 편하게 모름을 선택해주세요.', options: [['grandfather','친할아버지'],['brother','친형제'],['both','둘 다'],['none','없어요'],['unknown','모름']] },
    care: { title: '탈모 치료나 관리를\n하고 있나요?', options: [['none','하지 않아요'],['oral','처방약'],['topical','바르는 치료제'],['procedure','시술 · 이식'],['lifestyle','생활 · 제품 관리']] },
    careSince: { title: '언제 시작했나요?', options: [['under1','1개월 미만'],['1to3','1~3개월'],['3to6','3~6개월'],['over6','6개월 이상'],['unknown','잘 모르겠어요']] },
  });
  const optionLabel = (key, value) => questions[key]?.options.find(item => item[0] === value)?.[1] || value;
  const visibleRoast = value => state.config.demo ? String(value || '').replace(/^\[데모 예시\]\s*/, '') : String(value || '');

  const state = {
    config: { demo: false, kakaoJavaScriptKey: '' }, authenticated: false, onboardingRequired: false,
    route: 'landing', analysisId: null, analysisStatus: null, consents: {},
    capturePart: 'hairline', selectionVersion: 0, previewFile: null, previewUrl: null, uploading: false,
    uploaded: new Set(), includeCrown: false, answers: {}, editingQuestion: null,
    pendingReusedAnswers: null, currentEnvelope: null, records: [], recordsScroll: 0,
    pollTimer: null, mediaTimer: null, carouselTimer: null, carouselIndex: 0,
    shareSnapshot: null, sharePromise: null, shareFromLogin: false,
    confirmAction: null, loginCheckTimer: null, noteSavePromise: null, admin: false,
    trackedViews: new Set(), viewGeneration: 0,
  };

  function demoBanner() {
    return state.config.demo ? '<div class="demo-banner">개발용 fixture · 실제 AI 판독 결과가 아닙니다</div>' : '';
  }

  function brand({ share = false, records = false } = {}) {
    return `<div class="brand"><a class="brand-home" href="/" data-nav="landing" aria-label="탈모 판독기 홈"><img class="brand-logo" src="/assets/brand/bald-mark.png" alt=""><span class="brand-identity"><strong>탈모 판독기</strong><span>AI로 보는 내 머리</span></span></a>${state.admin ? '<a class="brand-record" href="/admin">운영실</a>' : ''}${share ? '<button class="header-share" data-action="share" aria-label="결과 공유하기"><img src="/assets/share.svg" alt="" aria-hidden="true"></button>' : records ? '<button class="brand-record" data-nav="records">내 기록</button>' : ''}</div>`;
  }

  function view(name, body, options = {}) {
    return `<section class="view ${name}">${demoBanner()}${options.header ? brand(options.header) : ''}${body}</section>`;
  }

  function showToast(message) {
    toast.textContent = message;
    toast.hidden = false;
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(() => { toast.hidden = true; }, 3600);
  }

  async function api(path, options = {}) {
    const response = await fetch(path, { credentials: 'same-origin', ...options });
    if (response.status === 204) return null;
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      const error = new Error(core.apiErrorMessage(payload));
      error.code = payload?.error?.code;
      error.status = response.status;
      throw error;
    }
    return payload;
  }

  const characterPoller = core.createCharacterPoller({
    fetchReport: id => api(`/api/analyses/${id}`),
    onUpdate(character, payload) {
      if (payload.report?.id !== state.analysisId || state.route !== 'report') return;
      const current = app.querySelector('.future-character');
      if (!current) return;
      current.outerHTML = characterMarkup(character, payload.report.age, payload.report.score);
      state.currentEnvelope = payload;
      if (character.status !== 'pending') scheduleMediaRefresh(payload.report);
    },
  });

  function emitEvent(name, analysisId = state.analysisId, { onceKey = null, properties = null } = {}) {
    if (!crypto.randomUUID) return;
    if (onceKey && state.trackedViews.has(onceKey)) return;
    if (onceKey) state.trackedViews.add(onceKey);
    api('/api/events', { method: 'POST', keepalive:true, headers: {'Content-Type':'application/json'}, body: JSON.stringify({ name, eventId: crypto.randomUUID(), ...(analysisId ? { analysisId } : {}), ...(properties && Object.keys(properties).length ? { properties } : {}) }) }).catch(() => {});
  }

  // Every screen transition invalidates already-dispatched asynchronous work.
  const captureView = () => ({ generation: state.viewGeneration, id: state.analysisId, route: state.route });
  const isCurrentView = token => token.generation === state.viewGeneration && token.id === state.analysisId && token.route === state.route;

  function stopTimers({ keepMedia = false } = {}) {
    state.viewGeneration++; state.selectionVersion++; state.uploading = false;
    state.shareSnapshot = null; state.sharePromise = null;
    state.confirmAction = null; state.noteSavePromise = null;
    state.shareFromLogin = false;
    for (const dialog of [confirmDialog, shareDialog, loginDialog]) if (dialog.open) dialog.close();
    clearTimeout(state.pollTimer); state.pollTimer = null;
    clearInterval(state.carouselTimer); state.carouselTimer = null;
    if (!keepMedia) { clearTimeout(state.mediaTimer); state.mediaTimer = null; }
    characterPoller.cancel();
    resultMotion?.stop();
  }

  function releasePreview() {
    state.selectionVersion++;
    if (state.previewUrl) URL.revokeObjectURL(state.previewUrl);
    state.previewUrl = null; state.previewFile = null;
  }

  function setPath(path, { replace = false } = {}) {
    if (location.pathname !== path) history[replace ? 'replaceState' : 'pushState']({}, '', path);
  }

  function renderLanding({ replace = false } = {}) {
    stopTimers(); releasePreview(); state.route = 'landing'; state.currentEnvelope = null;
    setPath('/', { replace });
    app.innerHTML = view('landing', `<div class="landing-body">
      <div class="landing-heading"><span class="landing-eyebrow">이마 깔 자신 있냐 ㅋㅋ</span><h1>니 이마,<br><em>언제까지 버틸까?</em></h1><p>총평부터 탈모 진행도,<br>미래 니 와이프 얼굴까지 까준다.</p></div>
      <article class="landing-sample" aria-label="가상 결과 예시"><div class="sample-heading"><span>결과 예시</span><span>미리 한 장 까봄</span></div><div class="sample-picture"><img src="/assets/hairline.svg" alt="가상 결과 예시용 이마 도식"><span>양옆 존재감 뭐냐 ㅋㅋ</span></div><div class="sample-stats"><div><span>탈모 진행도</span><strong>40<small>%</small></strong></div><div><span>예상 대머리 나이</span><strong>32<small>세</small></strong></div></div></article>
      <section class="landing-how"><h2>할 건 별거 없음.</h2><ol><li><b>01</b><span>이마 사진 찍고</span></li><li><b>02</b><span>몇 가지만 답하면</span></li><li><b>03</b><span>네 머리 총평 나옴.</span></li></ol><p>혼자 보고 끝낼 거면 여기까지 안 왔지.<br>친구한테도 한번 보내봐.</p></section></div>
      <div class="landing-actions"><button class="primary" data-nav="consent">내 이마 까고 확인하기 <span aria-hidden="true">→</span></button><p>일단 까봐. 판단은 그다음.</p></div>`, { header: { records: state.authenticated } });
    emitEvent('landing_view', null, { onceKey:'landing_view', properties:core.safeAcquisition(location.search, document.referrer) });
  }

  function renderConsent() {
    stopTimers(); state.route = 'consent';
    app.innerHTML = view('start consent-only without-brand', `<div class="question-top"><button class="back" data-nav="landing" aria-label="랜딩으로 돌아가기">←</button><span>촬영 전 확인</span></div><div class="consent-heading"><h2>시작하기 전에<br>확인해주세요.</h2><p class="consent-intro">본인 사진으로만 참여해주세요.<br>확인이 끝나면 이마부터 촬영해요.</p></div>${state.pendingReusedAnswers ? '<div class="note-card"><b>이전 답변을 불러왔어요.</b><p>촬영 뒤 질문마다 지금도 맞는지 확인하고 제출해주세요.</p></div>' : ''}<div class="checks">
      <label class="check"><input type="checkbox" data-consent="adult" ${state.consents.adult ? 'checked' : ''}><span>만 19세 이상이며 본인 사진을 사용합니다.</span></label>
      <label class="check"><input type="checkbox" data-consent="terms" ${state.consents.terms ? 'checked' : ''}><span><a href="/privacy.html" target="_blank" rel="noopener">개인정보 처리방침</a> 및 <a href="/terms.html" target="_blank" rel="noopener">이용약관</a>에 동의합니다.</span></label>
      <label class="check"><input type="checkbox" data-consent="roast" ${state.consents.roast ? 'checked' : ''}><span>어떤 결과가 나와도 상처받지 않고 개발자를 고소하지 않겠습니다.</span></label></div><div class="screen-actions"><button class="primary" data-action="create-analysis" ${Object.values(state.consents).filter(Boolean).length === 3 ? '' : 'disabled'}>동의하고 이마 촬영하기 →</button></div>`);
  }

  function captureTitle(part) {
    return part === 'hairline' ? ['첫 번째 사진 · 필수','이마부터 까봅시다','앞머리를 올려 양쪽 헤어라인이 보이게 찍어주세요.'] : ['두 번째 사진 · 선택','정수리를 찍어봅시다','가마 주변과 머리숱이 한눈에 보이게 찍어주세요.'];
  }

  function renderCapture(part = state.capturePart) {
    stopTimers(); releasePreview(); state.route = 'capture'; state.capturePart = part; setPath('/capture');
    const [step, title, desc] = captureTitle(part);
    app.innerHTML = view('capture camera without-brand', `<div class="question-top"><button class="back" data-action="capture-back" aria-label="이전 화면">←</button><span>${part === 'hairline' ? '이마 촬영' : '정수리 촬영'}</span></div><div class="step">${step}</div><h2>${title}</h2><p class="desc">${desc}</p><div class="photoarea"><img class="photo" src="/assets/${part}.svg" alt="${part === 'hairline' ? '이마' : '정수리'} 촬영 구도 안내"><div class="corner"></div></div><div class="tips"><span>마른 머리</span><span>고른 조명</span><span>필터 · 흑채 없이</span></div><div class="screen-actions capture-actions"><button class="primary" data-action="pick-camera"><img src="/assets/toss-camera.svg" alt="">카메라로 촬영</button><button class="secondary" data-action="pick-gallery">사진첩에서 선택</button><div class="file-help"><span>JPEG · PNG · WebP</span><span>한 장 최대 10MB</span></div></div><input hidden id="camera-input" type="file" accept="image/jpeg,image/png,image/webp" capture="environment"><input hidden id="gallery-input" type="file" accept="image/jpeg,image/png,image/webp">`);
  }

  function renderPreview() {
    state.route = 'preview';
    const label = state.capturePart === 'hairline' ? '이마' : '정수리';
    app.innerHTML = view('capture without-brand', `<div class="question-top"><button class="back" data-action="retake" aria-label="다시 촬영하기">←</button><span>촬영한 사진 확인</span></div><div class="step">업로드 전 확인</div><h2>${label}가 잘 보이나요?</h2><p class="desc">선명하게 보이는지 확인해주세요.<br>아직 사진을 업로드하지 않았어요.</p><div class="photoarea upload-preview"><img src="${core.escapeHtml(state.previewUrl)}" alt="선택한 ${label} 사진">${state.uploading ? '<div class="uploading-overlay"><span><i class="spinner"></i>사진을 준비하고 있어요</span></div>' : ''}</div><div class="screen-actions"><button class="primary" data-action="upload-photo" ${state.uploading ? 'disabled' : ''}>이 사진 사용하기 →</button><button class="textbutton" data-action="retake" ${state.uploading ? 'disabled' : ''}>다시 찍기</button></div>`);
  }

  function renderOptional() {
    stopTimers(); state.route = 'optional';
    app.innerHTML = view('capture without-brand', `<div class="question-top"><button class="back" data-action="retake-hairline" aria-label="이마 사진 다시 선택">←</button><span>선택 촬영</span></div><div class="step">두 번째 사진 · 선택</div><h2>정수리도 확인할까요?</h2><p class="desc">추가하면 정수리의 숱 분포도 볼 수 있어요.<br>이마 사진만으로 계속해도 괜찮아요.</p><div class="photoarea"><img class="photo" src="/assets/crown.svg" alt="정수리 촬영 구도 안내"></div><div class="screen-actions"><button class="primary" data-action="capture-crown">정수리 촬영하기</button><button class="textbutton" data-action="seal-hairline">이마 사진만으로 계속 →</button></div>`);
  }

  async function createAnalysis() {
    if (state.analysisId && state.analysisStatus === 'collecting' && state.uploaded.size === 0) {
      renderCapture('hairline');
      return;
    }
    const token = captureView();
    try {
      const payload = await api('/api/analyses', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({consents:{adult:true,terms:true,roast:true}}) });
      if (!isCurrentView(token)) return;
      state.analysisId = payload.id; state.analysisStatus = 'collecting';
      state.uploaded.clear(); state.includeCrown = false;
      state.answers = state.pendingReusedAnswers ? { ...state.pendingReusedAnswers } : {};
      state.pendingReusedAnswers = null;
      renderCapture('hairline');
    } catch (error) { if (!isCurrentView(token)) return; showToast(error.message); }
  }

  async function onFile(file) {
    if (!file || state.uploading) return;
    releasePreview();
    const selectionVersion = state.selectionVersion;
    try {
      const {preparePhoto} = await import('./photo-upload.mjs');
      const prepared = await preparePhoto(file, {isCurrent: () => state.selectionVersion === selectionVersion});
      if (state.selectionVersion !== selectionVersion) return;
      state.previewFile = prepared; state.previewUrl = URL.createObjectURL(prepared); renderPreview();
    } catch (error) { if (state.selectionVersion === selectionVersion && error.name !== 'AbortError') showToast(error.message); }
  }

  async function uploadPhoto() {
    if (!state.previewFile || !state.analysisId || state.uploading) return;
    state.uploading = true; renderPreview();
    const form = new FormData(); form.append('part', state.capturePart); form.append('file', state.previewFile, state.previewFile.name || `${state.capturePart}.webp`);
    const token = captureView();
    try {
      await api(`/api/analyses/${state.analysisId}/photos`, { method:'POST', body:form });
      if (!isCurrentView(token)) return;
      const part = state.capturePart; state.uploaded.add(part);
      releasePreview(); state.uploading = false;
      if (part === 'hairline') renderOptional(); else await sealAnalysis(true);
    } catch (error) { if (!isCurrentView(token)) return; state.uploading = false; renderPreview(); showToast(error.message); }
  }

  async function sealAnalysis(includeCrown) {
    const token = captureView();
    try {
      const payload = await api(`/api/analyses/${state.analysisId}/seal`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({includeCrown}) });
      if (!isCurrentView(token)) return;
      state.includeCrown = includeCrown; state.analysisStatus = payload.status; renderQuestions();
    } catch (error) { if (!isCurrentView(token)) return; showToast(error.message); }
  }

  function renderQuestions() {
    stopTimers(); state.route = 'questions'; setPath('/questions');
    if (!Number.isInteger(state.answers.age)) {
      app.innerHTML = view('questions age-question without-brand', `<div class="question-top"><button class="back" data-nav="landing" aria-label="홈으로 돌아가기">←</button><span>내 머리 알아보기 · 1</span></div><div class="step">현재 나이</div><h2>현재 만 나이를<br>알려주세요.</h2><div class="field"><input id="age-input" type="number" min="19" max="79" step="1" inputmode="numeric" autocomplete="off" aria-label="만 나이"><span>세</span></div><div class="screen-actions"><button class="primary" data-action="save-age">다음 →</button></div>`);
      return;
    }
    const ids = core.visibleQuestions(state.answers);
    let reachedOpen = false;
    const cards = ids.map((key, index) => {
      if (reachedOpen) return '';
      const q = questions[key]; const answered = Boolean(state.answers[key]);
      const expanded = !answered || state.editingQuestion === key;
      if (!answered) reachedOpen = true;
      const heading = core.escapeHtml(q.title).replace(/\n/g, '<br>');
      return `<article class="question-card ${expanded ? 'active' : 'answered'}" data-question="${key}"><div class="step">내 머리 알아보기 · ${index + 2}</div><h2>${heading}</h2>${expanded ? `${q.description ? `<p class="desc">${core.escapeHtml(q.description)}</p>` : ''}<div class="options">${q.options.map(([value,label]) => `<button class="option ${state.answers[key] === value ? 'selected' : ''}" data-answer-key="${key}" data-answer-value="${value}">${core.escapeHtml(label)}</button>`).join('')}</div>` : `<div class="answer-receipt"><span>${core.escapeHtml(optionLabel(key,state.answers[key]))}</span><button class="textbutton" data-edit-question="${key}">수정</button></div>`}</article>`;
    }).join('');
    const complete = core.questionnaireComplete(state.answers);
    app.innerHTML = view('question-conversation without-brand', `<div class="question-top"><button class="back" data-action="edit-age" aria-label="나이 수정">←</button><span>답하면 다음 질문이 나타나요</span></div><div class="question-feed" tabindex="0" aria-label="문진 질문과 답변">${cards}${complete ? '<p class="survey-done">답변을 모두 확인했어요.</p>' : ''}</div><div class="screen-actions"><button class="primary" data-action="submit-answers" ${complete ? '' : 'disabled'}>${complete ? '내 결과 확인하기 →' : '답변을 이어서 선택해주세요'}</button></div>`);
    requestAnimationFrame(() => app.querySelector('.question-card.active:last-of-type')?.scrollIntoView({block:'nearest',behavior:reducedMotion.matches?'auto':'smooth'}));
  }

  async function submitAnswers() {
    if (!core.questionnaireComplete(state.answers)) return;
    state.answers = core.sanitizeAnswers(state.answers);
    const token = captureView();
    try {
      const payload = await api(`/api/analyses/${state.analysisId}/answers`, { method:'PUT', headers:{'Content-Type':'application/json'}, body:JSON.stringify({answers:state.answers}) });
      if (!isCurrentView(token)) return;
      state.analysisStatus = payload.status; renderAnalyzing(); pollAnalysis(true);
    } catch (error) { if (!isCurrentView(token)) return; showToast(error.message); }
  }

  function renderAnalyzing(message) {
    stopTimers(); state.route = 'analyzing'; setPath('/analyzing');
    const awaiting = state.analysisStatus === 'awaiting_answers';
    app.innerHTML = view('analyzing without-brand', `<div class="analysis-heading"><div class="step">사진 접수 완료</div><span class="analysis-live"><i></i> 분석 중</span></div><h2>사진을 살펴보고 있어요.</h2><p class="desc">${core.escapeHtml(message || '헤어라인과 두피가 드러나는 부분을 확인하고 있어요.')}</p><div class="photoarea analysis-visual"><img class="photo loadingphoto" src="/assets/${state.includeCrown ? 'crown' : 'hairline'}.svg" alt="분석 중인 부위 안내"><div class="analysis-frame"></div><div class="scanline"></div><span class="analysis-photo-tag">${state.includeCrown ? '이마 · 정수리' : '이마'} 사진 확인 중</span></div><ol class="analysis-steps"><li class="done"><span class="phase-icon">✓</span><div><strong>사진 전달 완료</strong><p>분석할 사진이 준비됐어요</p></div><span class="phase-state">완료</span></li><li class="${awaiting ? 'done' : 'current'}"><span class="phase-icon">${awaiting ? '✓' : '<i class="spinner"></i>'}</span><div><strong>사진 분석 중</strong><p>헤어라인과 두피 노출을 살펴봐요</p></div><span class="phase-state">${awaiting ? '완료' : '진행 중'}</span></li><li class="${awaiting ? 'current' : 'waiting'}"><span class="phase-icon">3</span><div><strong>결과 정리</strong><p>사진과 답변을 한 보고서로 정리해요</p></div><span class="phase-state">${awaiting ? '진행 중' : '대기'}</span></li></ol><p class="fine analysis-note">결과가 준비되면 바로 보여드릴게요.</p>`);
  }

  async function pollAnalysis(immediate = false) {
    clearTimeout(state.pollTimer);
    const token = captureView();
    const run = async () => {
      if (!isCurrentView(token)) return;
      try {
        const payload = await api(`/api/analyses/${token.id}`);
        if (!isCurrentView(token)) return;
        state.analysisStatus = payload.status;
        if (payload.status === 'ready') return showEnvelope(payload);
        if (payload.status === 'retake') return renderRetake(payload.message);
        if (payload.status === 'failed') return renderFailure(payload.message);
        if (state.route !== 'analyzing') renderAnalyzing(payload.message);
        state.pollTimer = setTimeout(run, 850);
      } catch (error) {
        if (!isCurrentView(token)) return;
        if (error.status === 404) return renderFailure('이 결과를 더 이상 열 수 없어요.');
        state.pollTimer = setTimeout(run, 2200); showToast(error.message);
      }
    };
    state.pollTimer = setTimeout(run, immediate ? 0 : 850);
  }

  function renderRetake(message) {
    stopTimers(); state.route = 'retake';
    app.innerHTML = view('capture without-brand', `<div class="step">사진을 한 번만 더</div><h2>조금 더 잘 보이게<br>다시 찍어주세요.</h2><div class="error-card"><strong>사진 확인이 어려워요</strong>${core.escapeHtml(message || '사진이 흔들렸거나 헤어라인이 충분히 보이지 않아요.')}</div><div class="photoarea"><img class="photo" src="/assets/${state.includeCrown ? 'crown' : 'hairline'}.svg" alt="재촬영 구도 안내"></div><div class="screen-actions retake-actions"><button class="primary" data-action="retake-hairline">이마 사진 다시 찍기</button>${state.includeCrown ? '<button class="secondary" data-action="capture-crown">정수리 사진 다시 찍기</button>' : ''}<button class="textbutton" data-action="delete-current">내 사진과 결과 삭제</button></div>`);
  }

  function renderFailure(message) {
    stopTimers(); state.route = 'failed';
    app.innerHTML = view('capture without-brand', `<div class="step">분석을 마치지 못했어요</div><h2>잠시 뒤 다시<br>시도해주세요.</h2><div class="error-card">${core.escapeHtml(message || '분석 과정에서 문제가 생겼어요.')}</div><div class="screen-actions"><button class="primary" data-nav="landing">처음으로 돌아가기</button>${state.analysisId ? '<button class="textbutton" data-action="delete-current">내 사진과 결과 삭제</button>' : ''}</div>`);
  }

  function showEnvelope(payload, options = {}) {
    state.currentEnvelope = payload;
    state.analysisId = payload.report?.id || payload.teaser?.id || state.analysisId;
    state.analysisStatus = payload.status;
    if (state.authenticated && payload.report) renderReport(payload.report, options);
    else if (payload.teaser) renderTeaser(payload.teaser);
    else pollAnalysis();
  }

  function carouselMarkup(photos, context) {
    const first = photos?.[0];
    if (!first) return '<div class="photoarea"><div class="error-card">사진을 불러올 수 없어요.</div></div>';
    return `<div class="photoarea carousel" data-carousel="${context}"><img class="photo carouselphoto" src="${core.escapeHtml(first.url)}" data-photo-part="${first.part}" alt="분석에 사용한 ${first.part === 'hairline' ? '이마' : '정수리'} 사진"><div class="photolabel">${first.part === 'hairline' ? '이마' : '정수리'} · ${photos.length > 1 ? '이마·정수리 사진 기준' : '이마 사진 기준'}</div>${photos.length > 1 ? `<span class="teaser-photo-count">1 / ${photos.length}</span>` : ''}</div>`;
  }

  function startCarousel(photos) {
    clearInterval(state.carouselTimer); state.carouselIndex = 0;
    if (!photos || photos.length < 2 || reducedMotion.matches) return;
    state.carouselTimer = setInterval(() => {
      if (document.hidden || document.querySelector('dialog[open]')) return;
      const image = app.querySelector('.carouselphoto'); if (!image) return;
      const refreshed = state.currentEnvelope?.report?.photos || state.currentEnvelope?.teaser?.photos || photos;
      if (refreshed.length < 2) return;
      state.carouselIndex = (state.carouselIndex + 1) % refreshed.length;
      const photo = refreshed[state.carouselIndex]; image.src = photo.url; image.dataset.photoPart = photo.part;
      image.alt = `분석에 사용한 ${photo.part === 'hairline' ? '이마' : '정수리'} 사진`;
      app.querySelector('.photolabel').textContent = `${photo.part === 'hairline' ? '이마' : '정수리'} · ${refreshed.length > 1 ? '이마·정수리 사진 기준' : '이마 사진 기준'}`;
      const count = app.querySelector('.teaser-photo-count'); if (count) count.textContent = `${state.carouselIndex + 1} / ${refreshed.length}`;
    }, 4000);
  }

  function renderTeaser(teaser) {
    stopTimers(); state.analysisId = teaser.id; state.route = 'teaser'; setPath(`/result/${teaser.id}`);
    app.innerHTML = view('teaser without-brand', `<p class="roast">${core.escapeHtml(visibleRoast(teaser.roast))}</p>${carouselMarkup(teaser.photos,'teaser')}<div class="cta-wrap"><button class="primary teaser-login" data-action="open-login">내 탈모 진행도 상세 확인하기</button></div><div class="teaser-bottom"><p class="fine teaser-disclaimer">사진 기반 재미용 총평이며, 의학적 진단이 아닙니다.</p><button class="textbutton" data-action="delete-current">내 사진과 결과 삭제</button></div>`);
    document.getElementById('login-link').href = `/auth/kakao?next=${encodeURIComponent(`/result/${teaser.id}`)}`;
    startCarousel(teaser.photos); scheduleMediaRefresh(teaser); prepareShare(); resultMotion?.play(); emitEvent('teaser_view', teaser.id, { onceKey:`teaser_view:${teaser.id}` });
  }

  function characterMarkup(character, age = 19, score = 0) {
    const older = age >= 35;
    if (!character || character.status === 'pending') return `<section class="future-character" data-character-status="pending"><div class="character-heading"><span>번외편</span><h2>미래 니 와이프 얼굴</h2></div><div class="character-status" role="status"><i class="spinner"></i><p>${older ? '사진을 준비하고 있어요.' : '사진 준비 중이야.'}<br><span>${older ? '아래 결과부터 보고 계세요.' : '아래 결과부터 보고 있어.'}</span></p></div></section>`;
    if (character.status === 'failed') return `<section class="future-character" data-character-status="failed"><div class="character-heading"><span>번외편</span><h2>미래 니 와이프 얼굴</h2></div><div class="character-status"><p>${score === null ? '이번에는 전문 확인 안내를 먼저 보여드려요.' : '가상 인물 사진을 만들지 못했어요.<br>보고서는 그대로 볼 수 있어요.'}</p>${score === null ? '' : '<button class="secondary" data-action="retry-character">한 번 다시 만들기</button>'}</div></section>`;
    return `<section class="future-character" data-character-status="ready"><div class="character-heading"><span>번외편</span><h2>미래 니 와이프 얼굴</h2></div><figure class="character-figure"><img class="character-image" src="${core.escapeHtml(character.url)}" alt="AI가 만든 가상 성인 인물" loading="lazy" decoding="async"><figcaption>AI가 만든 가상 인물입니다. 실제 인물을 예측한 사진이 아니에요.</figcaption></figure>${character.copy ? `<p class="character-copy">${core.escapeHtml(character.copy)}</p>` : ''}</section>`;
  }

  function reportSections(report) {
    const labels = {
      guidance:'확인 안내', summary:'이번 사진의 핵심', parts:'부위별 분석',
      answers:'문진과의 연결', family:'가족력과 사진', age:'예상 대머리 나이',
      care:'할 것 / 하지 말 것', sources:'분석 기준과 참고 자료', records:'내 기록',
    };
    return (report.sections || []).filter(section => section.key !== 'demo').map((section, index) => `<section class="report-section"><div class="step">${String(index + 1).padStart(2,'0')} / ${core.escapeHtml(labels[section.key] || '상세 결과')}</div><h2>${core.escapeHtml(section.title)}</h2><div class="report-content"><p class="bodycopy">${core.escapeHtml(section.body)}</p>${section.key === 'sources' || section.key === 'references' ? '<div class="source-links"><a href="https://pubmed.ncbi.nlm.nih.gov/17467851/" target="_blank" rel="noopener">BASP 분류 원논문 · JAAD, 2007 ↗</a><a href="https://www.aad.org/public/diseases/hair-loss/treatment/diagnosis-treat" target="_blank" rel="noopener">미국피부과학회 · 탈모 진단과 치료 ↗</a></div>' : ''}${section.key === 'records' ? '<button class="primary" data-nav="records">내 기록 모아보기</button>' : ''}</div></section>`).join('');
  }

  function formatDate(value) {
    const date = new Date(value); return Number.isNaN(date.valueOf()) ? '' : new Intl.DateTimeFormat('ko-KR',{year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
  }

  function renderReport(report, { fromRecords = false, restoreScroll = 0 } = {}) {
    stopTimers(); state.analysisId = report.id; state.route = 'report'; setPath(`/result/${report.id}`);
    const crown = report.scope === 'hairline-crown';
    const older = report.age >= 35;
    const savedNote = state.records.find(item => item.id === report.id)?.note || '';
    const noteOptions = ['','start','ongoing','stopped','haircut','other'].map(value => `<option value="${value}" ${value === savedNote ? 'selected' : ''}>${value ? noteLabels[value] : '기록 메모 없음'}</option>`).join('');
    app.innerHTML = view('full result-scroll', `${brand({share:true})}<div class="result-hero"><div class="result-meta">${fromRecords ? '<button class="textbutton record-back" data-nav="records">← 내 기록</button>' : '<span>오늘의 판독</span>'}<span>${formatDate(report.createdAt)} · ${crown ? '이마·정수리' : '이마'}</span></div><div class="result-verdict"><p class="roast">${core.escapeHtml(visibleRoast(report.roast))}</p></div>${carouselMarkup(report.photos,'report')}<div class="result-stats"><div class="result-stat progress-stat"><h2>탈모 진행도</h2><div class="stat-value">${report.score ?? '—'}${report.score === null ? '' : '<span>%</span>'}</div><p>${report.score === null ? '수치 판단 보류' : '사진 외관 지수'}</p></div><div class="result-stat age-stat"><h2>예상 대머리 나이</h2><div class="stat-value">${core.escapeHtml(report.expectedAgeLabel ?? '—')}</div><p>보수적 예상치</p></div></div></div>${characterMarkup(report.character, report.age, report.score)}<div class="report-intro">${older ? '사진을 조금 더 자세히 볼까요.' : '사진 좀 더 자세히 보자.'}</div>${reportSections(report)}<section class="report-section"><div class="step">기록 관리</div><h2>${older ? '오늘 상태를 기록해두세요.' : '오늘 상태도 남겨놔.'}</h2><div class="report-content"><div class="note-editor"><label class="fine" for="note-select">관리·촬영 메모</label><select id="note-select">${noteOptions}</select><button class="small-action" data-action="save-note">메모 저장</button></div><div class="report-toolbar"><a class="small-action" href="/api/analyses/${report.id}/export" download>보고서 JSON 저장</a>${(report.photos || []).map((photo,index) => `<a class="small-action" href="${core.escapeHtml(photo.url)}" data-photo-download="${photo.part}" download="hair-photo-${index+1}.webp">${photo.part === 'hairline' ? '이마' : '정수리'} 사진 저장</a>`).join('')}<button class="small-action" data-action="reuse-answers">이 답변으로 새로 시작</button><button class="small-action" data-action="revoke-share">공유 링크 취소</button><button class="small-action" data-action="delete-current">이 기록 삭제</button></div><div class="feedback-row"><span>이번 총평이 사진과 맞았나요?</span><div><button data-feedback="true">맞아요</button><button data-feedback="false">아쉬워요</button></div></div><p class="fine">사진·답변·결과는 생성 시점부터 30일 뒤 삭제돼요.</p></div></section><footer class="report-footer"><p>탈모일 것 같은 친구한테 보내봐</p><button class="primary kakao icon-button" data-action="share"><img class="button-icon kakao-symbol" src="/assets/kakao-symbol.svg" alt="">카카오톡 공유하기</button><span class="fine">사진 기반 재미용 결과 · 의학적 진단·예측이 아니에요.</span></footer>`);
    state.currentEnvelope = { status:'ready', report };
    startCarousel(report.photos); scheduleMediaRefresh(report); prepareShare(); resultMotion?.play();
    if (report.character?.status === 'pending') characterPoller.start(report.id);
    hydrateReportNote(report.id);
    if (restoreScroll) app.scrollTop = restoreScroll;
    emitEvent('report_view', report.id, { onceKey:`report_view:${report.id}` });
  }

  async function loadResult(id, options = {}) {
    stopTimers(); state.analysisId = id; state.route = 'loading-result';
    const token = captureView();
    app.innerHTML = view('analyzing without-brand', '<div class="inline-status"><i class="spinner"></i>결과를 불러오고 있어요.</div>');
    try {
      const payload = await api(`/api/analyses/${id}`);
      if (!isCurrentView(token)) return;
      state.analysisStatus = payload.status;
      if (payload.status === 'ready') showEnvelope(payload, options);
      else if (payload.status === 'retake') renderRetake(payload.message);
      else if (payload.status === 'failed') renderFailure(payload.message);
      else { renderAnalyzing(payload.message); pollAnalysis(); }
    } catch (error) { if (!isCurrentView(token)) return; renderFailure(error.status === 404 ? '보관기간이 끝났거나 삭제된 결과예요.' : error.message); }
  }

  async function hydrateReportNote(id) {
    if (!state.authenticated) return;
    const token = captureView();
    try {
      if (!state.records.length) {
        const payload = await api('/api/records');
        if (!isCurrentView(token)) return;
        state.records = payload.records.sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));
      }
      const note = state.records.find(record => record.id === id)?.note || '';
      const select = document.getElementById('note-select');
      if (select && isCurrentView(token) && state.analysisId === id) select.value = note;
    } catch {}
  }

  function saveNote() {
    const select = document.getElementById('note-select');
    const button = app.querySelector('[data-action="save-note"]');
    if (!select || !button || state.noteSavePromise) return;
    const token = captureView(), id = token.id;
    const note = select.value || null;
    button.disabled = true; button.textContent = '저장 중…';
    const promise = api(`/api/analyses/${id}/note`, {method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({note})})
      .then(() => {
        if (!isCurrentView(token)) return;
        const record = state.records.find(item => item.id === id);
        if (record) record.note = note;
        showToast('기록 메모를 저장했어요.');
      })
      .catch(error => { if (isCurrentView(token)) showToast(error.message); })
      .finally(() => {
        if (state.noteSavePromise === promise) state.noteSavePromise = null;
        if (isCurrentView(token) && button.isConnected) { button.disabled = false; button.textContent = '메모 저장'; }
      });
    state.noteSavePromise = promise;
  }

  async function retryCharacter() {
    const token = captureView(), id = token.id;
    try {
      await api(`/api/analyses/${id}/character/retry`, {method:'POST'});
      if (!isCurrentView(token)) return;
      const section = app.querySelector('.future-character');
      if (section) section.outerHTML = characterMarkup({status:'pending'}, state.currentEnvelope?.report?.age, state.currentEnvelope?.report?.score);
      showToast('가상 인물 사진을 다시 준비하고 있어요.');
      characterPoller.start(id);
    }
    catch (error) { if (isCurrentView(token)) showToast(error.message); }
  }

  function scheduleMediaRefresh(data) {
    clearTimeout(state.mediaTimer);
    const urls = [...(data.photos || []).map(photo => photo.url), data.character?.url].filter(Boolean);
    const delay = core.mediaRefreshDelay(urls);
    if (delay === null) return;
    state.mediaTimer = setTimeout(refreshMediaEnvelope, Math.min(delay, 50_000));
  }

  async function refreshMediaEnvelope() {
    if (!state.analysisId || !['teaser','report'].includes(state.route)) return;
    const token = captureView();
    try {
      const payload = await api(`/api/analyses/${token.id}`);
      if (!isCurrentView(token)) return;
      const data = payload.report || payload.teaser; if (!data) return;
      state.currentEnvelope = payload;
      const image = app.querySelector('.carouselphoto');
      if (image) {
        const photo = data.photos?.find(item => item.part === image.dataset.photoPart) || data.photos?.[0];
        if (photo) image.src = photo.url;
      }
      const character = app.querySelector('.character-image'); if (character && data.character?.url) character.src = data.character.url;
      for (const photo of data.photos || []) {
        const download = app.querySelector(`[data-photo-download="${photo.part}"]`);
        if (download) download.href = photo.url;
      }
      scheduleMediaRefresh(data);
    } catch { if (isCurrentView(token)) state.mediaTimer = setTimeout(refreshMediaEnvelope, 3000); }
  }

  async function prepareShare() {
    const token = captureView();
    state.shareSnapshot = null;
    const promise = api(`/api/analyses/${token.id}/share`, {method:'POST'}).then(snapshot => {
      if (!isCurrentView(token) || state.sharePromise !== promise) return null;
      state.shareSnapshot = snapshot; return snapshot;
    }).catch(() => null);
    state.sharePromise = promise;
    promise.finally(() => { if (state.sharePromise === promise) state.sharePromise = null; });
    return promise;
  }

  function kakaoReady() {
    return Boolean(state.config.kakaoJavaScriptKey && window.Kakao?.isInitialized?.() && window.Kakao?.Share?.sendDefault);
  }

  function sendKakaoShare() {
    const share = state.shareSnapshot;
    if (!share || !kakaoReady()) return false;
    try {
      window.Kakao.Share.sendDefault({ objectType:'feed', content:{ title:share.title, description:share.description, imageUrl:share.imageUrl, link:{mobileWebUrl:share.url,webUrl:share.url} }, buttons:[{title:'내 머리도 확인하기',link:{mobileWebUrl:share.url,webUrl:share.url}}] });
      return true;
    } catch { return false; }
  }

  function openShareFallback() {
    const token = captureView();
    if (loginDialog.open) { state.shareFromLogin = true; loginDialog.close(); }
    if (!state.shareSnapshot && !state.sharePromise) prepareShare();
    renderShareFallbackContent();
    shareDialog.showModal();
    const pending = state.sharePromise;
    pending?.then(() => { if (isCurrentView(token) && shareDialog.open) renderShareFallbackContent(); });
  }

  function renderShareFallbackContent() {
    const share = state.shareSnapshot;
    const shareUrl = core.safeShareUrl(share);
    const sdkMessage = state.config.kakaoJavaScriptKey ? '카카오 공유창을 열지 못했어요.' : '카카오 공유 키가 아직 설정되지 않았어요.';
    shareDialog.innerHTML = `<div class="dialogbox"><h3 id="share-fallback-title">공유 링크</h3><p class="modal-desc">${share ? sdkMessage : '공유 링크를 준비하고 있어요.'}<br>링크를 복사해서 바로 보낼 수도 있어요.</p>${shareUrl ? `<a class="share-url" href="${core.escapeHtml(shareUrl)}" target="_blank" rel="noopener">${core.escapeHtml(shareUrl)}</a>` : ''}<button class="primary kakao" data-action="share-retry" ${share ? '' : 'disabled'}>카카오 공유창 다시 열기</button><button class="secondary" data-action="copy-share" ${share ? '' : 'disabled'}>링크 복사하기</button><button class="textbutton" data-action="close-share-dialog">닫기</button></div>`;
  }

  async function copyShare() {
    const token = captureView();
    const shareUrl = core.safeShareUrl(state.shareSnapshot); if (!shareUrl) return;
    try { await navigator.clipboard.writeText(shareUrl); if (!isCurrentView(token)) return; showToast('공유 링크를 복사했어요.'); shareDialog.close(); }
    catch { if (!isCurrentView(token)) return; showToast('링크를 복사하지 못했어요. 주소를 길게 눌러 복사해주세요.'); }
  }

  async function loadRecords({ restoreScroll = 0 } = {}) {
    if (state.onboardingRequired) { location.assign('/signup?next=%2Frecords'); return; }
    stopTimers(); state.route = 'records';
    const token = captureView(); setPath('/records');
    app.innerHTML = view('diary diary-scroll', `${brand()}<div class="inline-status"><i class="spinner"></i>기록을 불러오고 있어요.</div>`);
    try {
      const payload = await api('/api/records'); if (!isCurrentView(token)) return; state.records = [...payload.records].sort((a,b) => Date.parse(b.createdAt)-Date.parse(a.createdAt)); renderRecords(restoreScroll); emitEvent('record_view', null, { onceKey:'record_view' });
    } catch (error) {
      if (!isCurrentView(token)) return;
      if (error.status === 401) { showToast('내 기록은 로그인 후 확인할 수 있어요.'); return renderLanding(); }
      app.innerHTML = view('diary diary-scroll', `${brand()}<div class="error-card">${core.escapeHtml(error.message)}</div>`);
    }
  }

  function renderRecords(restoreScroll = 0) {
    const records = state.records;
    const latest = records[0]; const comparable = core.comparableRecords(records, latest)[0];
    const list = records.map(record => `<button class="record-item" data-record-id="${record.id}" aria-label="${formatDate(record.createdAt)} 분석 결과 보기"><img src="${core.escapeHtml(record.thumbnailUrl)}" data-record-thumb="${record.id}" alt=""><span class="record-text"><strong>${formatDate(record.createdAt)}</strong><span>${record.scope === 'hairline-crown' ? '이마·정수리' : '이마'} · ${record.note ? noteLabels[record.note] : '메모 없음'}</span><small>${formatDate(record.expiresAt)} 삭제 예정</small></span><span class="record-score">${record.score ?? '—'}${record.score === null ? '' : '<small>%</small>'}</span><span class="record-chevron">›</span></button>`).join('');
    const comparison = latest && comparable ? `<div class="comparison-card"><b>같은 부위 · 같은 규칙 기록 비교</b><p>${formatDate(comparable.createdAt)}과 ${formatDate(latest.createdAt)} 기록이에요.</p><label><input type="checkbox" id="condition-confirm"> 조명·각도·머리 상태도 비슷하게 촬영했어요.</label><div class="comparison-details" id="comparison-details" hidden><div class="comparison-switch"><button class="selected" data-compare-src="${core.escapeHtml(latest.thumbnailUrl)}" data-compare-record="${latest.id}" data-compare-label="현재 사진">현재</button><button data-compare-src="${core.escapeHtml(comparable.thumbnailUrl)}" data-compare-record="${comparable.id}" data-compare-label="이전 사진">이전</button></div><img class="comparison-photo" id="comparison-photo" src="${core.escapeHtml(latest.thumbnailUrl)}" alt="현재 기록 사진"><p class="comparison-result">${latest.score - comparable.score > 0 ? '+' : ''}${latest.score - comparable.score}%p</p></div><p class="fine">사진 지수 차이이며 실제 모발 증감이나 관리 효과를 뜻하지 않아요.</p></div>` : '';
    app.innerHTML = view('diary diary-scroll', `${brand()}<div class="diary-heading"><div><div class="step">최근 30일</div><h2>내 머리 변천사</h2></div><img class="tossasset" src="/assets/toss-record.svg" alt=""></div><p class="desc">기억으로 우기지 말고, 사진으로 보자.</p>${latest ? `<div class="diary-overview"><div><span>최근 사진 지수</span><strong>${latest.score ?? '—'}${latest.score === null ? '' : '<small>%</small>'}</strong></div><div class="diary-change"><span>${latest.scope === 'hairline-crown' ? '이마·정수리' : '이마'} 기준</span><strong>${records.length}건</strong></div></div>${comparison}` : '<div class="records-empty"><img src="/assets/toss-record.svg" alt=""><h2>아직 쌓인 기록이 없어요.</h2><p>첫 사진을 남기면 여기서 다시 볼 수 있어요.</p></div>'}<div class="diary-list-heading"><h3>쌓인 기록</h3><span>${records.length}건</span></div><div class="record-list">${list}</div><div class="records-actions"><button class="primary" data-nav="consent">오늘 사진 남기기</button></div><div class="account-panel"><button data-action="logout">로그아웃</button><button class="delete-account" data-action="delete-account">계정 탈퇴</button></div>`);
    app.scrollTop = restoreScroll; scheduleRecordsMediaRefresh();
  }

  function scheduleRecordsMediaRefresh() {
    const token = captureView();
    clearTimeout(state.mediaTimer);
    const delay = core.mediaRefreshDelay(state.records.map(record => record.thumbnailUrl));
    if (delay === null) return;
    state.mediaTimer = setTimeout(async () => {
      try {
        const payload = await api('/api/records');
        if (!isCurrentView(token)) return;
        state.records = payload.records.sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));
        for (const record of state.records) {
          const thumbnail = app.querySelector(`[data-record-thumb="${record.id}"]`);
          if (thumbnail) thumbnail.src = record.thumbnailUrl;
          const compare = app.querySelector(`[data-compare-record="${record.id}"]`);
          if (compare) compare.dataset.compareSrc = record.thumbnailUrl;
        }
        const activeCompare = app.querySelector('[data-compare-src].selected');
        const comparisonPhoto = document.getElementById('comparison-photo');
        if (activeCompare && comparisonPhoto) comparisonPhoto.src = activeCompare.dataset.compareSrc;
        scheduleRecordsMediaRefresh();
      }
      catch { if (isCurrentView(token)) state.mediaTimer = setTimeout(scheduleRecordsMediaRefresh, 3000); }
    }, Math.min(delay,50_000));
  }

  function askConfirm(title, message, action) {
    document.getElementById('confirm-title').textContent = title;
    document.getElementById('confirm-message').textContent = message;
    const token = captureView();
    state.confirmAction = () => { if (token.generation === state.viewGeneration) return action(token.id); };
    confirmDialog.showModal();
  }

  function resumeResultTimers() {
    const data = state.currentEnvelope?.report || state.currentEnvelope?.teaser;
    if (!data || !['report','teaser'].includes(state.route)) return;
    startCarousel(data.photos); scheduleMediaRefresh(data);
    if (state.route === 'report' && data.character?.status === 'pending') characterPoller.start(data.id);
  }

  async function deleteCurrent(id) {
    stopTimers();
    const token = captureView();
    try {
      await api(`/api/analyses/${id}`, {method:'DELETE'});
      if (!isCurrentView(token) || state.analysisId !== id) return;
      showToast('사진과 결과를 삭제했어요.'); state.analysisId = null;
      state.authenticated ? loadRecords() : renderLanding();
    } catch (error) { if (isCurrentView(token)) { showToast(error.message); resumeResultTimers(); } }
  }

  async function revokeShare(id) {
    stopTimers();
    const token = captureView();
    try {
      await api(`/api/analyses/${id}/share`, {method:'DELETE'});
      if (!isCurrentView(token)) return;
      showToast('기존 공유 링크를 취소했어요.');
    } catch (error) { if (isCurrentView(token)) showToast(error.message); }
    finally { if (isCurrentView(token)) resumeResultTimers(); }
  }

  async function endSession(path, message) {
    state.authenticated = false; state.onboardingRequired = false; state.admin = false; state.analysisId = null; state.records = [];
    renderLanding();
    const token = captureView();
    try {
      await api(path, {method:path === '/auth/logout' ? 'POST' : 'DELETE'});
      if (!isCurrentView(token)) return;
      state.authenticated = false; state.onboardingRequired = false; state.admin = false; state.analysisId = null; state.records = [];
      showToast(message); renderLanding();
    } catch (error) { if (isCurrentView(token)) showToast(error.message); }
  }

  async function reuseAnswers() {
    const token = captureView();
    try {
      const payload = await api(`/api/analyses/${token.id}/answers`);
      if (!isCurrentView(token)) return;
      askConfirm('이전 답변을 다시 쓸까요?', '가족력과 최근 변화가 지금도 맞는지 질문 화면에서 다시 확인해야 해요. 새 사진에는 자동 제출하지 않습니다.', () => {
        state.pendingReusedAnswers = payload.answers; state.consents = {}; renderConsent();
      });
    } catch (error) { if (isCurrentView(token)) showToast(error.message); }
  }

  async function boot() {
    const token = captureView();
    const route = core.routeFromPath(location.pathname);
    const authResult = new URL(location.href).searchParams.get('auth');
    try {
      // The first API response establishes the guest cookie. Keep these sequential
      // so two first-load requests cannot mint competing guest identities.
      const config = await api('/api/config');
      if (!isCurrentView(token)) return;
      const session = await api('/api/session');
      if (!isCurrentView(token)) return;
      state.config = config; state.authenticated = session.authenticated;
      state.onboardingRequired = session.onboardingRequired === true || (session.authenticated === true && session.onboardingComplete === false);
      if (config.kakaoJavaScriptKey && window.Kakao && !window.Kakao.isInitialized()) window.Kakao.init(config.kakaoJavaScriptKey);
      if (state.authenticated) {
        const adminSession = await api('/api/admin/session').catch(() => null);
        if (!isCurrentView(token)) return;
        state.admin = adminSession?.admin === true;
      }
      const authMessage = core.authResultMessage(authResult);
      if (authMessage) {
        const loginMessage = document.getElementById('login-message');
        loginMessage.textContent = authMessage; loginMessage.hidden = false;
        showToast(authMessage);
      }
    } catch { if (!isCurrentView(token)) return; showToast('서비스 설정을 불러오지 못했어요.'); }
    if (!isCurrentView(token)) return;
    if (authResult) {
      const clean = new URL(location.href); clean.searchParams.delete('auth');
      history.replaceState({}, '', `${clean.pathname}${clean.search}${clean.hash}`);
    }
    if (route.name === 'result') loadResult(route.id);
    else if (route.name === 'records' && state.onboardingRequired) location.assign('/signup?next=%2Frecords');
    else if (route.name === 'records') loadRecords();
    else renderLanding({replace: route.name !== 'landing'});
  }

  document.addEventListener('click', event => {
    const link = event.target.closest('[data-nav]');
    if (link) {
      event.preventDefault(); const target = link.dataset.nav;
      if (target === 'landing') renderLanding();
      if (target === 'consent') { if (state.route === 'landing') emitEvent('participation_clicked', null); state.consents = {}; state.pendingReusedAnswers = null; renderConsent(); }
      if (target === 'records') {
        if (state.onboardingRequired) { location.assign('/signup?next=%2Frecords'); return; }
        state.recordsScroll = state.route === 'report' ? state.recordsScroll : 0;
        const pendingNote = state.noteSavePromise;
        stopTimers(); state.route = 'loading-records';
        const token = captureView();
        app.innerHTML = view('diary diary-scroll', '<div class="inline-status">기록을 불러오고 있어요.</div>');
        Promise.resolve(pendingNote).then(() => { if (isCurrentView(token)) loadRecords({restoreScroll:state.recordsScroll}); });
      }
      return;
    }
    const button = event.target.closest('button'); if (!button) return;
    if (button.dataset.answerKey) {
      const key = button.dataset.answerKey; state.answers = core.clearFrom(state.answers,key); state.answers[key] = button.dataset.answerValue; state.answers = core.sanitizeAnswers(state.answers); state.editingQuestion = null; renderQuestions(); return;
    }
    if (button.dataset.editQuestion) { state.editingQuestion = button.dataset.editQuestion; renderQuestions(); return; }
    if (button.dataset.recordId) { state.recordsScroll = app.scrollTop; loadResult(button.dataset.recordId,{fromRecords:true}); return; }
    if (button.dataset.feedback) { const token = captureView(); api(`/api/analyses/${state.analysisId}/feedback`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({helpful:button.dataset.feedback==='true'})}).then(()=>{if (isCurrentView(token)) showToast('의견을 남겼어요. 고마워요.');}).catch(error=>{if (isCurrentView(token)) showToast(error.message);}); return; }
    switch (button.dataset.action) {
      case 'create-analysis': createAnalysis(); break;
      case 'pick-camera': document.getElementById('camera-input').click(); break;
      case 'pick-gallery': document.getElementById('gallery-input').click(); break;
      case 'retake': renderCapture(state.capturePart); break;
      case 'retake-hairline': renderCapture('hairline'); break;
      case 'capture-crown': renderCapture('crown'); break;
      case 'capture-back': state.capturePart === 'crown' ? renderOptional() : renderConsent(); break;
      case 'upload-photo': uploadPhoto(); break;
      case 'seal-hairline': sealAnalysis(false); break;
      case 'save-age': {
        const input = document.getElementById('age-input'); if (!input.reportValidity() || input.value === '') return;
        state.answers.age = Number(input.value); state.editingQuestion = null; renderQuestions(); break;
      }
      case 'edit-age': delete state.answers.age; renderQuestions(); break;
      case 'submit-answers': submitAnswers(); break;
      case 'open-login': resultMotion?.finish(); loginDialog.showModal(); break;
      case 'close-login': loginDialog.close(); break;
      case 'share': emitEvent(core.telemetryEvent('share_click')); if (!sendKakaoShare()) openShareFallback(); break;
      case 'share-retry': emitEvent(core.telemetryEvent('share_click')); if (!sendKakaoShare()) showToast('카카오 공유를 사용할 수 없어 링크 복사를 이용해주세요.'); break;
      case 'copy-share': emitEvent(core.telemetryEvent('share_click')); copyShare(); break;
      case 'close-share-dialog': shareDialog.close(); break;
      case 'retry-character': retryCharacter(); break;
      case 'save-note': saveNote(); break;
      case 'reuse-answers': reuseAnswers(); break;
      case 'revoke-share': askConfirm('공유 링크를 취소할까요?','기존 링크는 더 이상 열리지 않지만 상대가 이미 저장한 사본은 회수되지 않아요.',revokeShare); break;
      case 'delete-current': askConfirm('이 기록을 삭제할까요?','사진, 답변, 결과 접근이 바로 차단됩니다. 삭제한 기록은 되돌릴 수 없어요.',deleteCurrent); break;
      case 'logout': askConfirm('로그아웃할까요?','이 브라우저의 로그인 상태를 종료합니다.',()=>endSession('/auth/logout','로그아웃했어요.')); break;
      case 'delete-account': askConfirm('계정을 탈퇴할까요?','모든 사진과 기록의 접근을 차단하고 계정을 삭제합니다. 되돌릴 수 없어요.',()=>endSession('/api/account','계정 탈퇴를 요청했어요.')); break;
      case 'confirm-cancel': state.confirmAction=null; confirmDialog.close(); break;
      case 'confirm-ok': { const action=state.confirmAction;state.confirmAction=null;confirmDialog.close();Promise.resolve(action?.()).catch(error=>showToast(error.message)); break; }
    }
  });

  document.addEventListener('change', event => {
    if (event.target.matches('#camera-input,#gallery-input')) onFile(event.target.files?.[0]);
    if (event.target.dataset.consent) {
      state.consents[event.target.dataset.consent] = event.target.checked;
      const submit = app.querySelector('[data-action="create-analysis"]'); if (submit) submit.disabled = !['adult','terms','roast'].every(key=>state.consents[key]);
    }
    if (event.target.id === 'condition-confirm') document.getElementById('comparison-details').hidden = !event.target.checked;
  });

  app.addEventListener('click', event => {
    const compare = event.target.closest('[data-compare-src]');
    if (!compare) return;
    const image = document.getElementById('comparison-photo');
    image.src = compare.dataset.compareSrc; image.alt = compare.dataset.compareLabel;
    app.querySelectorAll('[data-compare-src]').forEach(button => button.classList.toggle('selected', button === compare));
  });

  document.getElementById('login-link').addEventListener('click', () => emitEvent('login_started'));

  document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close();
  }));
  shareDialog.addEventListener('close', () => {
    if (state.shareFromLogin) { state.shareFromLogin = false; loginDialog.showModal(); }
  });
  window.addEventListener('popstate', () => {
    const route = core.routeFromPath(location.pathname);
    if (route.name === 'result') loadResult(route.id,{fromRecords:false});
    else if (route.name === 'records') loadRecords({restoreScroll:state.recordsScroll});
    else renderLanding({replace:true});
  });
  window.addEventListener('pagehide', () => { stopTimers(); releasePreview(); });
  boot();
})();
