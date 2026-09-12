// One synthetic, explicitly tagged journey verifies ingestion. Production charts filter it out.
import {createHash} from 'node:crypto';
if(process.env.AMPLITUDE_PROJECT_ID!=='862654'||process.argv[2]!=='--project=862654')throw new Error('Explicit repository project required.');
if(process.env.AMPLITUDE_REGION!=='US'||!process.env.AMPLITUDE_API_KEY)throw new Error('Configured US project required.');
const names=['landing_view','participation_clicked','consent_completed','analysis_started','photo_uploaded','analysis_sealed','answers_completed','teaser_view','login_started','login_completed','report_view','share_created','share_attempted','record_view','feedback_submitted','analysis_deleted'];
const base=Date.now()-names.length*1000;
const r=await fetch('https://api2.amplitude.com/2/httpapi',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({api_key:process.env.AMPLITUDE_API_KEY,events:names.map((event_type,i)=>({event_type,device_id:'hair-integration-2026-09-12',time:base+i*1000,insert_id:createHash('sha256').update('hair-integration-2026-09-12:'+event_type).digest('hex'),event_properties:{environment:'integration',utm_source:'integration-check',utm_medium:'test',utm_campaign:'2026-09-12-setup',referrer_host:'localhost'}}))}),signal:AbortSignal.timeout(15000)});
const b=await r.json();console.log({status:r.status,code:b.code,eventsIngested:b.events_ingested,synthetic:true,environment:'integration'});if(r.status!==200)process.exitCode=1;
