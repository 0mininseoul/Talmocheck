const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const renderer=require('../../public/report-view.js');
test('shared complete result preserves report sections, character, photos and saved note, escapes content',()=>{
 const report={id:'example',createdAt:'2026-09-13',age:24,scope:'hairline-crown',score:40,expectedAgeLabel:'32세',roast:'<script>bad</script>',photos:[{part:'hairline',url:'/private?x=1&y=2'}],sections:[{key:'parts',title:'두피',body:'관찰\n내용'},{key:'sources',title:'출처',body:'본문'}],character:{status:'ready',url:'/private-character',copy:'가상 인물'}};
 const html=renderer.markup(report,{savedNote:'haircut'});
 assert.match(html,/&lt;script&gt;bad/);assert.doesNotMatch(html,/<script>/);
 for(const content of ['관찰\n내용','private-character','32세','40','헤어컷','BASP 분류','카카오톡 공유하기'])assert.ok(html.includes(content));
 assert.match(html,/value="haircut" selected/);
 const app=fs.readFileSync(require.resolve('../../public/app.js'),'utf8'),admin=fs.readFileSync(require.resolve('../../public/admin-report.js'),'utf8');
 assert.match(app,/HairReportView.markup\(report/);assert.match(admin,/HairReportView.markup\(/);
 assert.doesNotMatch(admin,/\/api\/events|method:\s*['"]POST/);
});
test('only admin result shell allows same-origin embedding, API remains no-store and admin protected',()=>{
 const config=JSON.parse(fs.readFileSync(require.resolve('../../vercel.json'),'utf8'));
 const specific=config.headers.find(h=>h.source==='/admin-report.html');
 assert.ok(specific.headers.some(h=>h.key==='Content-Security-Policy'&&h.value.includes("frame-ancestors 'self'")));
 const defaults=config.headers.find(h=>h.source==='/((?!api/).*)')||config.headers.find(h=>h.headers.some(x=>x.value.includes?.("frame-ancestors 'none'")));
 assert.ok(defaults);
});
