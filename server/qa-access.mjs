import {createHmac,timingSafeEqual} from 'node:crypto';
const WEEK=7*24*60*60*1000;
export function qaToken(secret,expires,guest='entry') {
  if(typeof secret!=='string'||secret.length<32)throw new Error('QA secret required');
  const payload=`${expires}.${guest}`;
  return `${payload}.${createHmac('sha256',secret).update(`qa-report-v1:${payload}`).digest('base64url')}`;
}
export function qaExpiry(secret,token,guest='entry',now=Date.now()) {
  if(typeof secret!=='string'||secret.length<32||typeof token!=='string'||token.length>220)return null;
  const [raw,subject,signature,...extra]=token.split('.'),expires=Number(raw);
  if(extra.length||subject!==guest||!Number.isSafeInteger(expires)||expires<=now||expires>now+WEEK||!signature)return null;
  const expected=qaToken(secret,expires,guest),a=Buffer.from(token),b=Buffer.from(expected);
  return a.length===b.length&&timingSafeEqual(a,b)?expires:null;
}
