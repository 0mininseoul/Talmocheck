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
  const labels={none:'없음',unknown:'모름',hairline:'이마 양쪽 변화',crown:'정수리 변화',density:'전체 숱 감소',weak:'모발 힘 약화',yes:'있음',grandfather:'할아버지',mother:'어머니',both:'둘 다',brother:'형제',oral:'처방약',topical:'바르는 치료제',procedure:'시술·이식',lifestyle:'생활·제품 관리'};
  const sections=atypical?[{key:'guidance',title:'사진 점수보다 확인이 먼저',body:'급격한 빠짐·둥근 빈 곳·통증 또는 일반 패턴과 다른 모습은 사진 지수로 설명하기 어려워요. 피부과에서 상태를 확인해주세요.'}]:[
    {key:'summary',title:older?'사진에 남은 현재 모습':'사진은 다 보고 있다 ㅋㅋ',body:`현재 사진 지수는 ${score}%예요. 모발이 그만큼 빠졌다는 뜻은 아니에요. ${tail}`},
    {key:'parts',title:'부위별로 들여다보기',body:`이마 경계의 후퇴형 형태와 앞쪽 덮임 기준 ${hairlineScore}%. ${crownScore===null?'정수리는 확인하지 못했어요. 보이지 않는 부위는 정상으로 채우지 않아요.':`정수리 덮임과 노출 범위 기준 ${crownScore}%.`} 큰 값을 메인 지수로 써요.`},
    {key:'answers',title:older?'선택하신 답변도 기록입니다':'네가 고른 답변의 자리',body:`최근 변화: ${labels[a.change]}. 관리: ${labels[a.care]}. ${a.change==='weak'?'모발의 힘이 약해졌다는 체감만으로 사진 지수나 예상 나이를 낮추지 않았어요.':'체감 변화와 현재 사진 관찰은 따로 봐요.'}`},
    {key:'family',title:older?'가족력에도 역할은 있습니다':'가족력도 자리만 지켜',body:`아버지: ${labels[a.father]}, 외가: ${labels[a.maternal]}, 친할아버지·형제: ${labels[a.relatives]}. 선택한 정보만 해석에 사용해요. 가족력으로 현재 사진 점수는 바뀌지 않아요. 모름은 위험이 없다는 뜻이 아니에요.`},
    {key:'age',title:'대머리 예상 나이',body:`${expectedAgeLabel} · 보수적 예상치. 현재 ${a.age}세에 기본 잔여 ${base}년, 아버지 변화 시점 보정 ${family}년, 최근 시각 변화 보정 ${change}년을 적용했어요. 모든 머리카락이 없어질 시점이나 발병 나이는 아니에요.`},
    {key:'care',title:older?'관리도 기록이 있어야 말이 됩니다':'관리도 기록 없으면 말뿐이지',body:'같은 조명·각도로 사진을 남겨요. 관리 시작일을 기록하되 사진 점수만으로 처방약을 중단하거나 용량을 바꾸지 마세요. 급격한 변화나 통증은 전문 확인을 받아주세요.'},
    {key:'sources',title:older?'연구에서 참고한 틀과 서비스 규칙':'이거 뇌피셜 아님?\n놀랍게도 실제 연구 논문 기반이다 ㅋㅋ',body:'BASP 분류 원논문은 관찰 틀의 참고 자료예요. 점수·예상 나이는 서비스 자체 규칙이며 개인 예측 성능은 검증되지 않았어요. AAD의 진단·치료 안내와 구분해서 봐주세요.'},
    {key:'records',title:older?'오늘 사진은 남겨두시죠':'오늘 사진은 남겨놔 ㅋㅋ',body:'최근 30일의 같은 부위·촬영 조건·규칙 버전끼리 비교해요. 작은 점수 차이가 실제 모발 소실이나 치료 효과를 증명하지 않아요.'}
  ];
  const variant=score===null?null:CharacterPolicy.selectVariant({score,expectedAge});
  return {id:analysis.id,createdAt:analysis.createdAt,expiresAt:analysis.expiresAt,scope:o.crown?.valid?'hairline-crown':'hairline',roast,score,hairlineScore,crownScore,expectedAge,expectedAgeLabel,age:a.age,sections,character:{status:variant?'pending':'failed',...(variant?{copy:CharacterPolicy.getCopy(variant,a.age)}:{copy:'전문 확인 안내를 먼저 확인해주세요.'})},ruleVersion:RULE_VERSION};
}
