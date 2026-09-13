import CharacterPolicy from '../docs/designs/character-policy.js';
export const RULE_VERSION = 'visual-v1.0';
export class AppError extends Error { constructor(code, message, status=400) { super(message); this.code=code; this.status=status; } }
export function validateAnswers(input) {
  if (!input || !Number.isInteger(input.age) || input.age<19 || input.age>79) throw new AppError('INVALID_ANSWERS','만 나이를 19~79세로 입력해주세요.');
  const options={change:['none','hairline','crown','density','weak','unknown'],symptoms:['sudden','patch','pain','none','unknown'],father:['yes','no','unknown'],maternal:['grandfather','mother','both','none','unknown'],relatives:['grandfather','brother','both','none','unknown'],care:['none','oral','topical','procedure','lifestyle']};
  if(input.symptoms==='sudden') options.trigger=['illness','surgery','weight','none','unknown'];
  if(input.father==='yes') options.fatherAge=['under30','30s','40s','50plus','unknown'];
  if(input.care!=='none') options.careSince=['under1','1to3','3to6','over6','unknown'];
  const result={age:input.age};
  for(const [key,values] of Object.entries(options)) { if(!values.includes(input[key])) throw new AppError('INVALID_ANSWERS','필요한 문진 답변을 확인해주세요.'); result[key]=input[key]; }
  return result;
}
export function validateObservation(input,includeCrown) {
  if(!input || typeof input.atypical!=='boolean') throw new AppError('INVALID_OBSERVATION','사진 관찰 결과를 확인하지 못했어요.');
  const clean=(part,keys)=>{
    if(!part || typeof part.valid!=='boolean') throw new AppError('INVALID_OBSERVATION','사진 관찰 결과를 확인하지 못했어요.');
    if(!part.valid) return {valid:false,reason:'사진에서 부위를 읽기 어려워요.'};
    const out={valid:true};
    for(const key of keys) { if(!Number.isInteger(part[key]) || part[key]<0 || part[key]>4) throw new AppError('INVALID_OBSERVATION','사진 관찰 결과를 확인하지 못했어요.'); out[key]=part[key]; }
    // Model prose is deliberately discarded: only validated fixed numeric fields enter copy.
    return out;
  };
  return {hairline:clean(input.hairline,['R','F']),crown:includeCrown && input.crown ? clean(input.crown,['C','E']):null,atypical:input.atypical};
}
export const partScore=(a,b)=>5*Math.round(5*(0.6*a+0.4*b));
export function composeReport(analysis) {
  const a=analysis.answers,o=analysis.observation;
  if(!a||!o) return null;
  if(!o.hairline.valid) return null;
  const atypical=o.atypical || ['sudden','patch','pain'].includes(a.symptoms);
  const hairlineScore=atypical?null:partScore(o.hairline.R,o.hairline.F);
  const crownScore=atypical||!o.crown?.valid?null:partScore(o.crown.C,o.crown.E);
  const score=atypical?null:Math.max(hairlineScore,crownScore??0);
  const base=score===null?null:[28,20,12,6,0][Math.min(4,Math.floor(score/20))];
  const family=a.father==='yes' && ['under30','30s'].includes(a.fatherAge)?2:0;
  const change=['hairline','crown','density'].includes(a.change)?2:0;
  const expectedAge=score===null?null:a.age+Math.max(0,base-family-change);
  const older=a.age>=35;
  const roast=atypical?'일반적인 사진 비교보다 전문 확인이 먼저예요.':older?(score>=60?'사진에서 숱 감소가 뚜렷하게 드러납니다. 농담은 여기까지 하고 상태를 한번 확인해보시죠.':score>=20?'넓은 이마라는 설명만으로는 조금 부족합니다. 헤어라인도 함께 살펴볼 만합니다.':'사진에서 뚜렷한 변화는 적습니다. 걱정이 사진보다 한발 앞서 있네요.'):(score>=80?'와 시발;; 사진에서 숱 감소가 크게 드러나네. 상태부터 한번 확인하자.':score>=40?'와 씨… 사진에서 눈에 띄는 부분이 있네. 이마와 덮임을 따로 보자.':score>=20?'사진에서 눈여겨볼 부분은 있네. 오늘부터 기록 남겨놔 ㅋㅋ.':'사진에서 뚜렷한 변화는 적네. 걱정이 한발 앞서갔네 ㅋㅋ.');
  const expectedAgeLabel=expectedAge===null?'전문 확인 권장':expectedAge>80?'80세 이후':expectedAge===a.age?'현재 나이 · 이미 해당 외관 구간':`${expectedAge}세`;
  const tail=older?'사진은 기록으로 남겨두시죠.':'오늘 사진은 남겨놔 ㅋㅋ.';
  const labels={no:'없음',none:'없음',unknown:'모름',hairline:'이마 양쪽 변화',crown:'정수리 변화',density:'전체 숱 감소',weak:'모발 힘 약화',yes:'있음',grandfather:'할아버지',mother:'어머니',both:'둘 다',brother:'형제',oral:'처방약',topical:'바르는 치료제',procedure:'시술·이식',lifestyle:'생활·제품 관리'};
  const degree=['뚜렷하게 보이지 않음','일부에서 가볍게 보임','눈에 띄는 정도','넓은 범위에서 뚜렷함','매우 넓은 범위에서 뚜렷함'];
  const observed=(label,value)=>`${label}: ${degree[value]}.`;
  const hairDetail=`${observed('헤어라인 경계의 후퇴 형태',o.hairline.R)} ${observed('앞쪽 머리의 덮임 감소',o.hairline.F)}`;
  const crownDetail=o.crown?.valid?`${observed('정수리 머리의 덮임 감소',o.crown.C)} ${observed('두피가 드러나는 범위',o.crown.E)}`:'';
  const careSince={under1:'1개월 미만', '1to3':'1~3개월','3to6':'3~6개월',over6:'6개월 이상',unknown:'시작 시점 모름'};
  const fatherAge={under30:'30세 전','30s':'30대','40s':'40대', '50plus':'50세 이상',unknown:'시점 모름'};
  const symptom={none:'특별한 증상 없음',unknown:'잘 모르겠음',sudden:'갑작스러운 빠짐',patch:'동그란 빈 곳',pain:'통증·심한 가려움'};
  const dominant=crownScore!==null&&crownScore>hairlineScore?'정수리':crownScore===hairlineScore?'이마와 정수리':'이마';
  const sections=atypical?[{key:'guidance',title:'사진 점수보다 확인이 먼저',body:'급격한 빠짐·둥근 빈 곳·통증 또는 일반 패턴과 다른 모습은 사진 지수로 설명하기 어려워요. 피부과에서 상태를 확인해주세요.'}]:[
    {key:'summary',title:older?'이번 사진에서 먼저 볼 부위':score<20?'이 정도면 네다풍 ㅋㅋ':dominant==='정수리'?'아 정수리였네 ㅋㅋ':'사진 보니까 어디부터 볼지 알겠네',body:`이번 사진은 ${dominant} 쪽이 먼저 눈에 들어옵니다. 이마 ${hairlineScore}%${crownScore===null?'':`, 정수리 ${crownScore}%`} 중 더 큰 값을 대표 지수 ${score}%로 표시했어요. 아래에서 경계 모양과 머리의 덮임을 각각 풀어볼게요.`},
    {key:'parts',title:older?'부위별 관찰 내용':'잠깐, 이마랑 정수리 따로 보자',body:`이마 · ${hairlineScore}%\n${hairDetail}\n\n${crownScore===null?'이번 결과는 제출한 이마 사진을 기준으로 정리했어요.':`정수리 · ${crownScore}%\n${crownDetail}`} `},
    {key:'pattern',title:older?'경계 모양과 머리의 덮임':'이마 넓다고 다 같은 이마가 아님',body:`${o.hairline.R>o.hairline.F?'앞쪽 머리의 덮임보다 헤어라인 경계의 형태가 더 눈에 띄었어요. 경계가 들어간 모습과 그 안쪽의 머리숱은 나눠서 봤어요.':o.hairline.F>o.hairline.R?'헤어라인 경계보다 앞쪽 머리의 덮임 감소가 더 눈에 띄었어요. 이마의 넓이만 보는 대신 머리 사이로 드러나는 부분을 함께 확인했어요.':'헤어라인 경계와 앞쪽 덮임이 같은 관찰 단계로 기록됐어요. 두 항목을 함께 반영해 이마 지수를 정리했어요.'}${crownScore===null?'':`\n\n정수리는 별도 사진에서 머리가 덮고 있는 정도와 드러나는 두피의 범위를 확인했어요. ${crownScore>hairlineScore?'이번에는 정수리 지수가 이마보다 높아서 대표 지수에도 정수리 값이 들어갔어요.':'이마 사진에서 본 경계 모양을 정수리 점수에 섞지 않았어요.'}`}`},
    {key:'answers',title:older?'문진 답변과 이번 관찰':'문진 답변도 같이 봤다',body:`최근 6개월 변화: ${labels[a.change]}. 함께 선택한 증상: ${symptom[a.symptoms]}.\n현재 관리: ${labels[a.care]}${a.care!=='none'?` · ${careSince[a.careSince]}`:''}.\n\n${['hairline','crown','density'].includes(a.change)?`눈으로 느낀 변화가 있다고 답해서 예상 나이 계산에 2년 보정을 반영했어요. ${a.change==='crown'&&crownScore!==null?'선택한 정수리 변화는 위 정수리 사진 관찰과 함께 확인하면 돼요.':'현재 사진 지수는 제출한 사진의 관찰값으로 계산했어요.'}`:a.change==='weak'?'모발의 힘이 약해졌다는 답변은 기록에 남겼어요. 이 체감만으로 사진 지수나 예상 나이를 앞당기지는 않았어요.':'최근 변화 응답에 따른 예상 나이 보정은 적용하지 않았어요.'}`},
    {key:'family',title:older?'가족력 응답의 반영':'가족력 체크한 것도 여기 있음',body:`아버지: ${labels[a.father]}${a.father==='yes'?` · 처음 눈에 띈 시점 ${fatherAge[a.fatherAge]}`:''}. 외가: ${labels[a.maternal]}. 친할아버지·형제: ${labels[a.relatives]}.\n\n${family?'아버지의 변화가 30대 이전 또는 30대에 시작됐다는 응답에 따라 예상 나이를 2년 앞당기는 서비스 규칙을 적용했어요.':'선택한 가족력 응답에서는 예상 나이를 앞당기는 조건이 없어 가족력 보정은 0년이에요.'} 이마·정수리의 현재 사진 지수에는 가족력 점수를 더하지 않았어요.`},
    {key:'age',title:older?'예상 나이를 정리한 과정':'그래서 몇 살이냐고? 계산은 이렇다',body:`${expectedAgeLabel} · 보수적 예상치.\n현재 나이 ${a.age}세 + 사진 지수 구간의 기본 잔여 ${base}년 − 가족력 보정 ${family}년 − 최근 변화 보정 ${change}년.\n\n${base===0?'현재 사진 지수가 서비스에서 정한 외관 구간에 해당해 현재 나이로 표시했어요.':`보정 후 잔여 기간은 ${Math.max(0,base-family-change)}년이에요.`} 사진과 문진을 종합한 서비스 예상치이며, 실제로 모든 머리카락이 없어질 나이를 뜻하지는 않아요.`},
    {key:'care',title:older?'다음 기록에서 확인할 것':'다음에 찍을 땐 이것만 챙겨',body:`${dominant==='정수리'?'정수리는 같은 위치에서, 머리카락을 가르는 방향까지 맞춰서 찍어보세요.':'이마는 앞머리를 같은 정도로 걷고, 양쪽 경계가 모두 들어오게 찍어보세요.'} 밝기와 촬영 거리도 맞추면 다음 사진과 비교하기 쉬워요.\n\n${a.care==='none'?'현재 관리는 하지 않는다고 답했어요. 오늘 사진을 기준으로 남겨두고, 이후 눈에 띄는 변화가 있으면 촬영 날짜와 함께 기록해보세요.':`현재 ${labels[a.care]} 관리를 ${careSince[a.careSince]} 이어왔다고 답했어요. 관리 내용이 바뀌면 기록에 날짜를 같이 남겨두세요. 사진 점수만으로 처방약을 중단하거나 용량을 바꾸지는 마세요.`}`},
    {key:'sources',title:older?'연구에서 참고한 틀과 서비스 규칙':'이거 뇌피셜 아님?\n놀랍게도 실제 연구 논문 기반이다 ㅋㅋ',body:'BASP 분류 원논문은 관찰 틀의 참고 자료예요. 점수·예상 나이는 서비스 자체 규칙이며 개인 예측 성능은 검증되지 않았어요. AAD의 진단·치료 안내와 구분해서 봐주세요.'},
    {key:'records',title:older?'오늘 사진은 남겨두시죠':'오늘 사진은 남겨놔 ㅋㅋ',body:'최근 30일의 같은 부위·촬영 조건·규칙 버전끼리 비교해요. 작은 점수 차이가 실제 모발 소실이나 치료 효과를 증명하지 않아요.'}
  ];
  const variant=score===null?null:CharacterPolicy.selectVariant({score,expectedAge});
  return {id:analysis.id,createdAt:analysis.createdAt,expiresAt:analysis.expiresAt,scope:o.crown?.valid?'hairline-crown':'hairline',roast,score,hairlineScore,crownScore,expectedAge,expectedAgeLabel,age:a.age,sections,character:{status:variant?'pending':'failed',...(variant?{copy:CharacterPolicy.getCopy(variant,a.age)}:{copy:'전문 확인 안내를 먼저 확인해주세요.'})},ruleVersion:RULE_VERSION};
}
