// 시안의 결과 연출만 담당한다. 데이터·점수·분석 완료 시점은 바꾸지 않는다.
function createResultMotion(root, reducedMotion) {
  const running = new Set();
  const ease = 'cubic-bezier(.16,1,.3,1)';
  let observer = null;
  let view = null;
  let previewReduced = false;

  function finish() {
    observer?.disconnect();
    observer = null;
    for (const animation of running) {
      animation.cancel();
    }
    running.clear();
    view?.querySelectorAll('.reveal-pending').forEach(el => el.classList.remove('reveal-pending'));
  }

  function stop() {
    finish();
    view?.querySelectorAll('.motion-copy').forEach(el => {
      el.replaceChildren(document.createTextNode(el.textContent));
      el.classList.remove('motion-copy');
    });
    view = null;
  }

  function animate(el, frames, options = {}) {
    if (!el) return;
    const animation = el.animate(frames, { duration: 600, easing: ease, fill: 'both', ...options });
    running.add(animation);
    const cleanup = () => {
      animation.cancel();
      running.delete(animation);
    };
    animation.finished.then(cleanup, cleanup);
  }

  function rise(el, delay = 0, distance = 24) {
    animate(el, [
      { opacity: 0, transform: `translateY(${distance}px)` },
      { opacity: 1, transform: 'translateY(0)' }
    ], { delay });
  }

  function reveal(section) {
    if (!section.classList.contains('reveal-pending')) return;
    section.classList.remove('reveal-pending');
    [...section.children].forEach((child, i) => rise(child, i * 70, 20));
    section.querySelectorAll('.meter i').forEach((bar, i) => animate(bar, [
      { transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }
    ], { duration: 800, delay: 200 + i * 110 }));
    observer?.unobserve(section);
  }

  function play() {
    stop();
    view = root.querySelector('.teaser, .full');
    if (!view || reducedMotion.matches || previewReduced || document.hidden || !Element.prototype.animate) return;

    // 어절별 등장. 실제 문구와 읽기 순서는 그대로 보존한다.
    const copy = view.querySelector('.roast');
    if (copy) {
      const words = copy.textContent.split(/(\s+)/);
      const fragment = document.createDocumentFragment();
      let wordIndex = 0;
      for (const word of words) {
        if (!word.trim()) { fragment.append(document.createTextNode(word)); continue; }
        const span = document.createElement('span');
        span.className = 'motion-word';
        span.textContent = word;
        fragment.append(span);
      }
      copy.replaceChildren(fragment);
      copy.classList.add('motion-copy');
      copy.querySelectorAll('.motion-word').forEach(span => animate(span, [
        { opacity: 0, transform: 'translateY(15px) rotate(2deg)', filter: 'blur(4px)' },
        { opacity: 1, transform: 'translateY(0) rotate(0)', filter: 'blur(0)' }
      ], { duration: 520, delay: Math.min(wordIndex++ * 28, 320) }));
    }

    rise(view.querySelector('.result-meta'), 0, 8);
    animate(view.querySelector('.photoarea'), [
      { opacity: 0, transform: 'translateY(28px) scale(.965) rotate(-1deg)' },
      { opacity: 1, transform: 'translateY(0) scale(1) rotate(0)' }
    ], { delay: 180, duration: 680 });
    animate(view.querySelector('.carouselphoto'), [
      { transform: 'scale(1.07)' }, { transform: 'scale(1)' }
    ], { delay: 180, duration: 900 });
    rise(view.querySelector('.carouseltools'), 390, 8);
    rise(view.querySelector('.cta-wrap'), 450, 20);
    rise(view.querySelector('.teaser-disclaimer'), 570, 6);
    rise(view.querySelector('.result-stats'), 420, 24);
    view.querySelectorAll('.stat-value').forEach((number, i) => animate(number, [
      { opacity: 0, transform: 'translateY(12px) scale(.86)', offset: 0 },
      { opacity: 1, transform: 'translateY(-2px) scale(1.035)', offset: .72 },
      { opacity: 1, transform: 'translateY(0) scale(1)', offset: 1 }
    ], { delay: 490 + i * 70, duration: 650 }));

    // 보고서 자체가 스크롤 컨테이너다. 지나간 섹션은 재생하지 않는다.
    if (view.classList.contains('full') && 'IntersectionObserver' in window) {
      observer = new IntersectionObserver(entries => {
        if (!view?.isConnected) return;
        entries.forEach(entry => { if (entry.isIntersecting) reveal(entry.target); });
      }, { root: view, rootMargin: '-64px 0px -16px 0px', threshold: .08 });
      view.querySelectorAll('.future-character, .report-intro, .report-section, .report-footer').forEach(section => {
        section.classList.add('reveal-pending');
        observer.observe(section);
      });
    }
  }

  // 키보드 이동·동작 줄이기·백그라운드 전환이 콘텐츠를 숨긴 채 남기지 않도록 한다.
  root.addEventListener('focusin', () => finish());
  reducedMotion.addEventListener('change', () => { if (reducedMotion.matches) finish(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) finish(); });

  return { play, stop, finish, setReduced(value) { previewReduced = value; if (value) finish(); else play(); } };
}
