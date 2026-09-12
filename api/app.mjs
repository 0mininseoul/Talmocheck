import {getRuntime} from '../server/vercel-runtime.mjs';
export const config={api:{bodyParser:false}};
export default function handler(req,res){
  try{return getRuntime().app(req,res);}catch{res.statusCode=503;res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','application/json');res.end(JSON.stringify({error:{code:'RUNTIME_UNAVAILABLE',message:'서비스 준비 중이에요. 잠시 뒤 다시 확인해주세요.'}}));}
}
