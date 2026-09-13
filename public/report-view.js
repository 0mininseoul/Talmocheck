(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.HairReportView=api;})(globalThis,function(){
  'use strict';
  const core={escapeHtml:value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))};
  const noteLabels={start:'관리 시작',ongoing:'관리 계속',stopped:'관리 중단',haircut:'헤어컷',other:'기타'};
  function brand({ share = false, records = false } = {}) {
    return `<div class="brand"><a class="brand-home" href="/" data-nav="landing" aria-label="탈모 판독기 홈"><img class="brand-logo" src="/assets/brand/bald-mark.png" alt=""><span class="brand-identity"><strong>탈모 판독기</strong><span>AI로 보는 내 머리</span></span></a>${share ? '<button class="header-share" data-action="share" aria-label="결과 공유하기"><img src="/assets/share.svg" alt="" aria-hidden="true"></button>' : records ? '<button class="brand-record" data-nav="records">내 기록</button>' : ''}</div>`;
  }

  function carouselMarkup(photos, context) {
    const first = photos?.[0];
    if (!first) return '<div class="photoarea"><div class="error-card">사진을 불러올 수 없어요.</div></div>';
    return `<div class="photoarea carousel" data-carousel="${context}"><img class="photo carouselphoto" src="${core.escapeHtml(first.url)}" data-photo-part="${first.part}" alt="분석에 사용한 ${first.part === 'hairline' ? '이마' : '정수리'} 사진"><div class="photolabel">${first.part === 'hairline' ? '이마' : '정수리'} · ${photos.length > 1 ? '이마·정수리 사진 기준' : '이마 사진 기준'}</div>${photos.length > 1 ? `<span class="teaser-photo-count">1 / ${photos.length}</span>` : ''}</div>`;
  }

  function characterMarkup(character, age = 19, score = 0) {
    const older = age >= 35;
    if (!character || character.status === 'pending') return `<section class="future-character" data-character-status="pending"><div class="character-heading"><span>번외편</span><h2>미래 니 와이프 얼굴</h2></div><div class="character-status" role="status"><i class="spinner"></i><p>${older ? '사진을 준비하고 있어요.' : '사진 준비 중이야.'}<br><span>${older ? '아래 결과부터 보고 계세요.' : '아래 결과부터 보고 있어.'}</span></p></div></section>`;
    if (character.status === 'failed') return `<section class="future-character" data-character-status="failed"><div class="character-heading"><span>번외편</span><h2>미래 니 와이프 얼굴</h2></div><div class="character-status"><p>${score === null ? '이번에는 전문 확인 안내를 먼저 보여드려요.' : '가상 인물 사진을 만들지 못했어요.<br>보고서는 그대로 볼 수 있어요.'}</p>${score === null ? '' : '<button class="secondary" data-action="retry-character">한 번 다시 만들기</button>'}</div></section>`;
    return `<section class="future-character" data-character-status="ready"><div class="character-heading"><span>번외편</span><h2>미래 니 와이프 얼굴</h2></div><figure class="character-figure"><img class="character-image" src="${core.escapeHtml(character.url)}" alt="AI가 만든 가상 성인 인물" loading="lazy" decoding="async"><figcaption>AI가 만든 가상 인물입니다. 실제 인물을 예측한 사진이 아니에요.</figcaption></figure>${character.copy ? `<p class="character-copy">${core.escapeHtml(character.copy)}</p>` : ''}</section>`;
  }

  function reportSections(report) {
    const labels = {
      pattern:'형태와 덮임', guidance:'확인 안내', summary:'이번 사진의 핵심', parts:'부위별 분석',
      answers:'문진과의 연결', family:'가족력과 사진', age:'예상 대머리 나이',
      care:'할 것 / 하지 말 것', sources:'분석 기준과 참고 자료', records:'내 기록',
    };
    return (report.sections || []).filter(section => section.key !== 'demo').map((section, index) => `<section class="report-section"><div class="step">${String(index + 1).padStart(2,'0')} / ${core.escapeHtml(labels[section.key] || '상세 결과')}</div><h2>${core.escapeHtml(section.title)}</h2><div class="report-content"><p class="bodycopy">${core.escapeHtml(section.body)}</p>${section.key === 'sources' || section.key === 'references' ? '<div class="source-links"><a href="https://pubmed.ncbi.nlm.nih.gov/17467851/" target="_blank" rel="noopener">BASP 분류 원논문 · JAAD, 2007 ↗</a><a href="https://www.aad.org/public/diseases/hair-loss/treatment/diagnosis-treat" target="_blank" rel="noopener">미국피부과학회 · 탈모 진단과 치료 ↗</a></div>' : ''}${section.key === 'records' ? '<button class="primary" data-nav="records">내 기록 모아보기</button>' : ''}</div></section>`).join('');
  }

  function formatDate(value) {
    const date = new Date(value); return Number.isNaN(date.valueOf()) ? '' : new Intl.DateTimeFormat('ko-KR',{year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
  }

  function markup(report,{fromRecords=false,savedNote='',demo=false,guestTest=false}={}) {
    const visibleRoast=value=>demo?String(value||'').replace(/^\[데모 예시\]\s*/,''):String(value||'');
    const crown = report.scope === 'hairline-crown';
    const older = report.age >= 35;
    const noteOptions = ['','start','ongoing','stopped','haircut','other'].map(value => `<option value="${value}" ${value === savedNote ? 'selected' : ''}>${value ? noteLabels[value] : '기록 메모 없음'}</option>`).join('');
    const html = `${brand({share:true})}<div class="result-hero"><div class="result-meta">${fromRecords ? '<button class="textbutton record-back" data-nav="records">← 내 기록</button>' : '<span>오늘의 판독</span>'}<span>${formatDate(report.createdAt)} · ${crown ? '이마·정수리' : '이마'}</span></div><div class="result-verdict"><p class="roast">${core.escapeHtml(visibleRoast(report.roast))}</p></div>${carouselMarkup(report.photos,'report')}<div class="result-stats"><div class="result-stat progress-stat"><h2>탈모 진행도</h2><div class="stat-value">${report.score ?? '—'}${report.score === null ? '' : '<span>%</span>'}</div><p>${report.score === null ? '수치 판단 보류' : '사진 외관 지수'}</p></div><div class="result-stat age-stat"><h2>예상 대머리 나이</h2><div class="stat-value">${core.escapeHtml(report.expectedAgeLabel ?? '—')}</div><p>보수적 예상치</p></div></div></div>${characterMarkup(report.character, report.age, report.score)}<div class="report-intro">${older ? '사진을 조금 더 자세히 볼까요.' : '사진 좀 더 자세히 보자.'}</div>${reportSections(report)}<section class="report-section"><div class="step">기록 관리</div><h2>${older ? '오늘 상태를 기록해두세요.' : '오늘 상태도 남겨놔.'}</h2><div class="report-content"><div class="note-editor"><label class="fine" for="note-select">관리·촬영 메모</label><select id="note-select">${noteOptions}</select><button class="small-action" data-action="save-note">메모 저장</button></div><div class="report-toolbar"><a class="small-action" href="/api/analyses/${report.id}/export" download>보고서 JSON 저장</a>${(report.photos || []).map((photo,index) => `<a class="small-action" href="${core.escapeHtml(photo.url)}" data-photo-download="${photo.part}" download="hair-photo-${index+1}.webp">${photo.part === 'hairline' ? '이마' : '정수리'} 사진 저장</a>`).join('')}<button class="small-action" data-action="reuse-answers">이 답변으로 새로 시작</button><button class="small-action" data-action="revoke-share">공유 링크 취소</button><button class="small-action" data-action="delete-current">이 기록 삭제</button></div><div class="feedback-row"><span>이번 총평이 사진과 맞았나요?</span><div><button data-feedback="true">맞아요</button><button data-feedback="false">아쉬워요</button></div></div><p class="fine">사진·답변·결과는 생성 시점부터 30일 뒤 삭제돼요.</p></div></section><footer class="report-footer"><p>탈모일 것 같은 친구한테 보내봐</p><button class="primary kakao icon-button" data-action="share"><img class="button-icon kakao-symbol" src="/assets/kakao-symbol.svg" alt="">카카오톡 공유하기</button><span class="fine">사진 기반 재미용 결과 · 의학적 진단·예측이 아니에요.</span></footer>`;
    if (!guestTest) return html;
    return html.replace(/<div class="note-editor">[\s\S]*?<\/div>/, '<p class="fine">내 기록·메모·보고서 내보내기는 카카오 가입 후 이용할 수 있어요.</p>')
      .replace(/<a class="small-action" href="[^"]*\/export" download>[\s\S]*?<\/a>/, '')
      .replace(/<button class="small-action" data-action="reuse-answers">[\s\S]*?<\/button>/, '')
      .replace(/<button class="primary" data-nav="records">[\s\S]*?<\/button>/g, '');
  }
  return {markup,characterMarkup,reportSections,carouselMarkup};
});
