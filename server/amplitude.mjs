import {operations} from './operations.mjs';
export const FUNNEL=['landing_view','analysis_started','teaser_view','report_view','share_attempted'];
const ENDPOINTS={US:{ingest:'https://api2.amplitude.com/2/httpapi',query:'https://amplitude.com/api/2/'},EU:{ingest:'https://api.eu.amplitude.com/2/httpapi',query:'https://analytics.eu.amplitude.com/api/2/'}};
const hosts=config=>ENDPOINTS[config.env.AMPLITUDE_REGION||'US'];
export async function drainEvents({store,config,fetchImpl=globalThis.fetch}){if(config.demo||!config.env.AMPLITUDE_API_KEY)return 0;const ops=operations(store),rows=await ops.claimEvents();if(!rows.length)return 0;let status='pending',error=null;try{const response=await fetchImpl(hosts(config).ingest,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({api_key:config.env.AMPLITUDE_API_KEY,events:rows.map(r=>r.payload)}),signal:AbortSignal.timeout(10000),redirect:'error'});if(response.ok){const body=await response.json();if(body.code===200&&body.events_ingested===rows.length)status='sent';else {status='failed';error='invalid_response';}}else {error=response.status===429?'rate_limited':response.status>=500?'provider_unavailable':'rejected';status=response.status===429||response.status>=500?'pending':'failed';}}catch(e){error=e.name==='TimeoutError'?'timeout':'network';}await ops.finishEvents(rows,status,error);return rows.length;}
const count=n=>Number.isSafeInteger(n)&&n>=0;
const shape=()=>{const error=new Error('Analytics response shape unavailable');error.code='incompatible_response';throw error;};
export function parseSegmentation(body,{grouped=false}={}){const d=body?.data;if(!d||!Array.isArray(d.series)||!Array.isArray(d.xValues)||!Array.isArray(d.seriesLabels)||!Array.isArray(d.seriesCollapsed)||d.series.length!==d.seriesLabels.length||d.series.length!==d.seriesCollapsed.length||d.series.length>100||d.xValues.length>31||!d.xValues.every(v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)))return shape();if(!grouped&&d.series.length>1)return shape();const groups=d.series.map((values,i)=>{if(!Array.isArray(values)||values.length!==d.xValues.length||!values.every(count))return shape();const collapsed=d.seriesCollapsed[i];if(!Array.isArray(collapsed)||collapsed.length!==1||!count(collapsed[0]?.value))return shape();const label=d.seriesLabels[i];const safeLabel=grouped?(Array.isArray(label)?label.at(-1):label):'landing_view';if(typeof safeLabel!=='string'&&typeof safeLabel!=='number')return shape();return {label:String(safeLabel).slice(0,128),uniqueUsers:collapsed[0].value,daily:d.xValues.map((date,j)=>({date,uniqueUsers:values[j]}))};});return {status:groups.some(g=>g.uniqueUsers>0)?'ok':'no_data',groups};}
export function parseFunnel(body){if(!Array.isArray(body?.data)||body.data.length>1)return shape();if(!body.data.length)return {status:'no_data',steps:FUNNEL.map(name=>({name,users:0,conversion:null,previousConversion:null}))};const d=body.data[0],raw=d.cumulativeRaw;if(!Array.isArray(raw)||raw.length!==5||!raw.every(count)||raw.some((n,i)=>i>0&&n>raw[i-1]))return shape();return {status:raw[0]?'ok':'no_data',steps:FUNNEL.map((name,i)=>({name,users:raw[i],conversion:raw[0]?raw[i]/raw[0]:null,previousConversion:i===0?(raw[0]?1:null):raw[i-1]?raw[i]/raw[i-1]:null}))};}
const event=name=>({event_type:name,filters:[{subprop_type:'event',subprop_key:'environment',subprop_op:'is',subprop_value:['production']}]});
const safeLink=value=>{try{const u=new URL(value);return u.protocol==='https:'&&['app.amplitude.com','analytics.eu.amplitude.com','amplitude.com'].includes(u.hostname)?u.href:null;}catch{return null;}};
export function createAnalytics(config,{fetchImpl=globalThis.fetch,clock=()=>Date.now()}={}) {
  const cache=new Map();
  let active=0;
  const queue=[];
  async function limited(fn) {
    if(active>=3)await new Promise(resolve=>queue.push(resolve));
    active++;
    try { return await fn(); }
    finally { active--;queue.shift()?.(); }
  }
  async function query(path,params) {
    return limited(async()=>{
      const url=new URL(path,hosts(config).query);
      for(const [key,value] of params)url.searchParams.append(key,typeof value==='object'?JSON.stringify(value):String(value));
      try {
        const response=await fetchImpl(url,{
          headers:{Authorization:'Basic '+Buffer.from(config.env.AMPLITUDE_API_KEY+':'+config.env.AMPLITUDE_SECRET_KEY).toString('base64')},
          signal:AbortSignal.timeout(10000),redirect:'error',
        });
        if(!response.ok) {
          const error=new Error();
          error.code=response.status===403?'forbidden':response.status===401?'unauthorized':response.status===429?'rate_limited':'provider_unavailable';
          throw error;
        }
        return await response.json();
      } catch(error) {
        if(!error.code)error.code=error.name==='TimeoutError'?'timeout':'network';
        throw error;
      }
    });
  }
  return async days=>{
    const now=clock();
    const today=new Date(now).toISOString().slice(0,10);
    const start=new Date(Date.parse(today+'T00:00:00Z')-(days-1)*86400000).toISOString().slice(0,10);
    const base={
      days,from:start,to:today,timezone:'unknown/project-default',dateSelectionTimezone:'UTC',
      environment:'production',region:config.env.AMPLITUDE_REGION||'US',source:'amplitude',
      projectId:config.env.AMPLITUDE_PROJECT_ID||null,conversionWindowSeconds:86400,
      links:{dashboard:safeLink(config.env.AMPLITUDE_DASHBOARD_URL),funnel:safeLink(config.env.AMPLITUDE_FUNNEL_CHART_URL),
        visitors:safeLink(config.env.AMPLITUDE_VISITOR_CHART_URL),sources:safeLink(config.env.AMPLITUDE_SOURCE_CHART_URL)},
    };
    if(config.demo)return {...base,status:'demo_disabled'};
    if(!config.env.AMPLITUDE_API_KEY||!config.env.AMPLITUDE_SECRET_KEY)return {...base,status:'not_configured'};
    const entry=cache.get(days);
    if(entry&&entry.until>now)return entry.promise;
    const promise=(async()=>{
      const date=[['start',start.replaceAll('-','')],['end',today.replaceAll('-','')],['i',1]];
      // Each event definition independently includes the production filter.
      const definitions=[
        ['visitors','events/segmentation',[...date,['e',event('landing_view')],['m','uniques']],parseSegmentation],
        ['funnel','funnels',[...date,...FUNNEL.map(name=>['e',event(name)]),['mode','ordered'],['cs',86400]],parseFunnel],
        ['sources','events/segmentation',[...date,['e',{...event('landing_view'),group_by:[{type:'event',value:'utm_source'}]}],['m','uniques'],['limit',100]],body=>parseSegmentation(body,{grouped:true})],
      ];
      const result={...base,fetchedAt:new Date(clock()).toISOString()};
      await Promise.all(definitions.map(async([key,path,params,parse])=>{
        try { result[key]=parse(await query(path,params)); }
        catch(error) { result[key]={status:'error',error:error.code||'incompatible_response'}; }
      }));
      const hasError=definitions.some(([key])=>result[key].status==='error');
      const allEmpty=definitions.every(([key])=>result[key].status==='no_data');
      result.status=hasError?'partial_error':allEmpty?'no_data':'ok';
      return result;
    })();
    cache.set(days,{until:now+60000,promise});
    return promise;
  };
}
