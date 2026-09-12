// 검토용 랜딩과 캐릭터 표시. 외부 이미지 생성 API를 호출하지 않는다.
window.LandingCharacter = {
  landing() {
    return `<div class="landing-body">
      <div class="landing-heading"><span class="landing-eyebrow">이마 깔 자신 있냐 ㅋㅋ</span><h1>니 이마,<br><em>언제까지 버틸까?</em></h1><p>총평부터 탈모 진행도,<br>미래 니 와이프 얼굴까지 까준다.</p></div>
      <article class="landing-sample" aria-label="가상 결과 예시">
        <div class="sample-heading"><span>결과 예시</span><span>미리 한 장 까봄</span></div>
        <div class="sample-picture"><img src="assets/hairline.svg" alt="결과 예시용 이마 도식"><span>양옆 존재감 뭐냐 ㅋㅋ</span></div>
        <div class="sample-stats"><div><span>탈모 진행도</span><strong>40<small>%</small></strong></div><div><span>예상 대머리 나이</span><strong>32<small>세</small></strong></div></div>
      </article>
      <section class="landing-how"><h2>할 건 별거 없음.</h2><ol><li><b>01</b><span>이마 사진 찍고</span></li><li><b>02</b><span>몇 가지만 답하면</span></li><li><b>03</b><span>네 머리 총평 나옴.</span></li></ol><p>혼자 보고 끝낼 거면 여기까지 안 왔지.<br>친구한테도 한번 보내봐.</p></section>
    </div><div class="landing-actions"><button class="primary" data-go="start">내 이마 까고 확인하기 <span aria-hidden="true">→</span></button><p>일단 까봐. 판단은 그다음.</p></div>`;
  },

  character({ score, expectedAge, age, override = 'auto', state = 'ready' }) {
    const variant = ['a', 'b', 'c'].includes(override) ? override : CharacterPolicy.selectVariant({ score, expectedAge });
    if (!variant) return '';
    const copy = CharacterPolicy.getCopy(variant, age);
    if (!copy) return '';
    let content;
    if (state === 'pending') {
      content = `<div class="character-status" role="status"><i class="spinner" aria-hidden="true"></i><p>사진 준비 중이야.<br><span>아래 결과부터 보고 있어.</span></p></div>`;
    } else if (state === 'error') {
      content = `<div class="character-status" role="status"><p>사진을 불러오지 못했어요.</p><button class="secondary" data-action="retry-character">다시 불러오기</button></div>`;
    } else {
      content = `<figure class="character-figure"><img class="character-image" src="assets/characters/variant-${variant}.png" alt="생성된 가상 성인 인물 사진" width="1086" height="1448" loading="lazy" decoding="async"><figcaption>AI가 만든 가상 인물입니다.</figcaption></figure><p class="character-roast">${copy}</p>`;
    }
    return `<section class="future-character" aria-labelledby="character-title" data-variant="${variant}" data-state="${state}"><div class="character-heading"><span>번외편</span><h2 id="character-title">미래 니 와이프 얼굴</h2></div>${content}</section>`;
  }
};
