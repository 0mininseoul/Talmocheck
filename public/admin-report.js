(() => {
  'use strict';
  const app=document.getElementById('app'), id=new URLSearchParams(location.search).get('id');
  let timer,carousel,controller,closed=false,index=0;
  const stop=()=>{closed=true;clearTimeout(timer);clearInterval(carousel);controller?.abort();app.replaceChildren();};
  window.addEventListener('pagehide',stop);
  app.addEventListener('click',event=>{const link=event.target.closest('a');if(link&&!link.matches('.source-links a'))event.preventDefault();});
  async function load(){
    if(closed)return;
    controller=new AbortController();
    try {
      if(!/^[0-9a-f-]{36}$/i.test(id||''))throw new Error('분석 ID를 확인해주세요.');
      const response=await fetch(`/api/admin/analyses/${id}`,{credentials:'same-origin',cache:'no-store',signal:controller.signal});
      if(!response.ok)throw new Error('삭제·만료되었거나 조회 권한이 없는 결과입니다.');
      const {analysis:a}=await response.json();if(closed)return;
      if(!a.report){app.textContent='아직 저장된 전체 결과가 없습니다.';return;}
      const photos=a.report.photos||[];
      const scroll=app.querySelector('.result-scroll')?.scrollTop||0;
      app.innerHTML=`<section class="view full result-scroll">${window.HairReportView.markup(a.report,{savedNote:a.note||'',demo:a.demo})}</section>`;
      // The shared product markup is read-only here; no member actions or analytics run.
      app.querySelectorAll('button,select').forEach(el=>el.disabled=true);
      app.querySelectorAll('a:not(.source-links a)').forEach(el=>{el.removeAttribute('href');el.setAttribute('aria-disabled','true');el.tabIndex=-1;});
      app.querySelector('.result-scroll').scrollTop=scroll;
      clearInterval(carousel);index=0;
      if(photos.length>1)carousel=setInterval(()=>{
        if(document.hidden)return;index=(index+1)%photos.length;const p=photos[index],img=app.querySelector('.carouselphoto');
        if(img){img.src=p.url;img.alt=`분석에 사용한 ${p.part==='hairline'?'이마':'정수리'} 사진`;app.querySelector('.photolabel').textContent=`${p.part==='hairline'?'이마':'정수리'} · 이마·정수리 사진 기준`;app.querySelector('.teaser-photo-count').textContent=`${index+1} / ${photos.length}`;}
      },4000);
      timer=setTimeout(load,45000);
    } catch(error){if(closed||error.name==='AbortError')return;clearInterval(carousel);app.textContent=error.message;}
  }
  load();
})();
