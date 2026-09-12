import {randomUUID,createHmac} from 'node:crypto';
import {operations} from './operations.mjs';
export const EVENT_NAMES=new Set(['landing_view','participation_clicked','consent_completed','analysis_started','photo_uploaded','analysis_sealed','answers_completed','teaser_view','login_started','login_completed','report_view','share_created','share_attempted','record_view','feedback_submitted','analysis_deleted']);
export const SERVER_EVENTS=new Set(['consent_completed','analysis_started','photo_uploaded','analysis_sealed','answers_completed','share_created','feedback_submitted','analysis_deleted']);
const numeric=v=>Number.isSafeInteger(v)&&v>=0;
const pick=(value,keys)=>Object.fromEntries(keys.filter(k=>numeric(value?.[k])).map(k=>[k,value[k]]));
export function cleanUsage(provider,value){if(!value||typeof value!=='object')return null;if(provider==='vertex')return pick(value,['promptTokenCount','cachedContentTokenCount','candidatesTokenCount','thoughtsTokenCount','totalTokenCount']);if(provider==='openai')return {...pick(value,['input_tokens','output_tokens','total_tokens']),...(value.input_tokens_details?{input_tokens_details:pick(value.input_tokens_details,['text_tokens','image_tokens','cached_tokens'])}:{}),...(value.output_tokens_details?{output_tokens_details:pick(value.output_tokens_details,['text_tokens','image_tokens'])}:{})};return null;}
export function pricingFor(provider,model,location='global'){const base={version:'2026-09-12-standard-v1',verifiedAt:'2026-09-12',currency:'USD',unit:'per-million-tokens',provider,model,location,tier:'standard'};if(provider==='vertex'&&model==='gemini-3.5-flash')return {...base,source:'https://cloud.google.com/vertex-ai/generative-ai/pricing',rates:location==='global'?{input:1.5,cachedInput:0.15,output:9}:{input:1.65,cachedInput:0.165,output:9.9}};if(provider==='openai'&&model==='gpt-image-2.5-flare')return {...base,source:'https://developers.openai.com/api/docs/pricing',rates:{textInput:5,cachedTextInput:1.25,imageInput:8,cachedImageInput:2,imageOutput:30}};return {...base,rates:null};}
export function estimateUsd(pricing,usage){const r=pricing.rates;if(!r||!usage)return null;if(pricing.provider==='vertex'){const {promptTokenCount:i,candidatesTokenCount:o,thoughtsTokenCount:t,cachedContentTokenCount:c=0}=usage;if(!numeric(i)||!numeric(o)||!numeric(t)||!numeric(c)||c>i)return null;return ((i-c)*r.input+c*r.cachedInput+(o+t)*r.output)/1e6;}const {input_tokens:i,output_tokens:o,input_tokens_details:d,output_tokens_details:out}=usage;if(!numeric(i)||!numeric(o)||!d||!numeric(d.text_tokens)||!numeric(d.image_tokens)||d.text_tokens+d.image_tokens!==i)return null;const cache=d.cached_tokens??0;if(!numeric(cache)||cache>i||cache>0&&d.text_tokens>0&&d.image_tokens>0)return null;if(out&&(!numeric(out.image_tokens)||!numeric(out.text_tokens)||out.image_tokens+out.text_tokens!==o||out.text_tokens!==0))return null;const input=d.text_tokens*r.textInput+d.image_tokens*r.imageInput-cache*(d.image_tokens===0?r.textInput-r.cachedTextInput:r.imageInput-r.cachedImageInput);return (input+o*r.imageOutput)/1e6;}
export function safeProviderError(error){if(error?.name==='AbortError'||error?.name==='TimeoutError'||error?.code==='PROVIDER_TIMEOUT')return 'timeout';if(error?.status===429||error?.code==='PROVIDER_LIMIT')return 'rate_limited';if([401,403].includes(error?.status)||error?.code==='PROVIDER_AUTH_FAILED')return 'provider_auth';if(['INVALID_IMAGE_RESPONSE','INVALID_OBSERVATION'].includes(error?.code)||error instanceof SyntaxError)return 'invalid_response';return 'provider_or_processing_error';}
// Only explicit authentication/rate-limit rejections prove inference was rejected.
// Timeout, network, server errors and unclassified failures after dispatch may be billed.
const retrySafeRejection=error=>['rate_limited','provider_auth'].includes(safeProviderError(error));
/** Each invocation corresponds to exactly one HTTP request. No ledger write can retry it. */
export function requestMeter({store,config,analysis,job,onResponse=()=>{}}) {
  const ops=operations(store);
  return async function request({provider,model,kind},call) {
    const now=()=>new Date(store.clock()).toISOString();
    const row={
      id:randomUUID(),provider,model,kind,analysisId:analysis?.id||null,
      userId:analysis?.userId||null,jobId:job?.id||null,responseReceived:false,
      retrySafe:false,startedAt:now(),endedAt:null,status:'pending',error:null,
      latencyMs:null,imagesReturned:null,usage:null,estimatedUsd:null,
      pricing:pricingFor(provider,model,config.env.GOOGLE_CLOUD_LOCATION||'global'),demo:!!config.demo,
    };
    // A durable request record must exist before dispatching the paid call.
    await ops.beginRequest(row);
    let settlementFailed=false;
    const settle=async()=>{
      try { await ops.settleRequest(row); }
      catch { settlementFailed=true; }
    };
    try {
      const result=await call(async(usage,details={})=>{
        onResponse();
        row.responseReceived=true;
        row.imagesReturned=Number.isSafeInteger(details.imagesReturned)&&details.imagesReturned>=0?details.imagesReturned:null;
        row.usage=cleanUsage(provider,usage);
        row.estimatedUsd=estimateUsd(row.pricing,row.usage);
        row.status='response_received';
        row.endedAt=now();
        row.latencyMs=store.clock()-Date.parse(row.startedAt);
        // Settle returned usage before downstream parsing or object storage.
        await settle();
      });
      row.status='succeeded';
      row.endedAt=now();
      row.latencyMs=store.clock()-Date.parse(row.startedAt);
      await settle();
      return result;
    } catch(error) {
      row.retrySafe=!row.responseReceived&&retrySafeRejection(error);
      row.status=!row.responseReceived&&!row.retrySafe?'ambiguous':'failed';
      row.error=safeProviderError(error);
      row.endedAt=now();
      row.latencyMs=store.clock()-Date.parse(row.startedAt);
      await settle();
      // Failed settlement cannot establish that repeating the paid call is safe.
      if(settlementFailed||!row.retrySafe)error.noPaidRetry=true;
      throw error;
    }
  };
}
export function safeAcquisition(input){if(!input||typeof input!=='object'||Array.isArray(input))return {};const out={};for(const key of ['utm_source','utm_medium','utm_campaign'])if(typeof input[key]==='string'&&/^[a-zA-Z0-9._-]{1,64}$/.test(input[key]))out[key]=input[key];if(typeof input.referrer_host==='string'&&input.referrer_host.length<=253&&/^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$/.test(input.referrer_host))out.referrer_host=input.referrer_host.toLowerCase();return out;}
export function analyticsEnvironment(config){return config.demo?'demo':config.env.SERVICE_ENVIRONMENT|| (config.env.NODE_ENV==='production'?'production':'development');}
export async function emitEvent({store,config,identity},{name,eventId=randomUUID(),properties={}}){if(!EVENT_NAMES.has(name))return;const hmac=(prefix,id)=>createHmac('sha256',config.ipSecret).update(`${prefix}:${id}`).digest('hex');const environment=analyticsEnvironment(config),event={event_type:name,insert_id:eventId,time:store.clock(),device_id:hmac('device',identity.guestHash),...(identity.userId?{user_id:hmac('user',identity.userId)}:{}),event_properties:{environment},library:'hair-server/1'};const delivery=!config.demo&&!!config.env.AMPLITUDE_API_KEY?'pending':'local';await operations(store).enqueue(event,hmac('session',identity.guestHash),safeAcquisition(properties),delivery);}
export async function productEvent(context,event){try{await emitEvent(context,event);}catch{/* Analytics never turns a successful product operation into a retry. */}}
export function stableEventId(name,key){const hex=createHmac('sha256','hair-event-id-v1').update(`${name}:${key}`).digest('hex');return `${hex.slice(0,8)}-${hex.slice(8,12)}-5${hex.slice(13,16)}-a${hex.slice(17,20)}-${hex.slice(20,32)}`;}
