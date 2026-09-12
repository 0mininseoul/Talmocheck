import {AppError} from './domain.mjs';
import {isUuid} from './operations.mjs';
import {normalizeExactEmail} from './config.mjs';

export const KAKAO_SCOPES=Object.freeze([
  'profile_nickname',
  'profile_image',
  'account_email',
  'name',
  'gender',
  'birthyear',
  'phone_number',
]);

const invalid=()=>new AppError('INVALID_ONBOARDING','회원 정보를 확인해주세요.');
const consent=()=>new AppError('CONSENT_REQUIRED','이용약관과 개인정보 수집·이용 동의를 확인해주세요.');
const supportedProviders=new Set(['google','kakao']);

function boundedText(value,min,max){
  if(typeof value!=='string')return null;
  const text=value.normalize('NFC').trim();
  const length=[...text].length;
  if(length<min||length>max||/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}<>]/u.test(text))return null;
  return text;
}

function koreanPhone(value){
  if(typeof value!=='string')return null;
  const display=value.trim();
  if(!/^(?:010\d{8}|010-\d{4}-\d{4}|010 \d{4} \d{4}|\+8210\d{8}|\+82 10-\d{4}-\d{4}|\+82 10 \d{4} \d{4}|\+82-10-\d{4}-\d{4})$/.test(display))return null;
  const compact=display.replace(/[ -]/g,'');
  const normalized=/^010\d{8}$/.test(compact)?`+82${compact.slice(1)}`:compact;
  return /^\+8210\d{8}$/.test(normalized)?normalized:null;
}

function seoulYear(now){
  try{return Number(new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Seoul',year:'numeric'}).format(new Date(now)));}
  catch{return NaN;}
}

function strictIsoTimestamp(value){
  if(typeof value!=='string')return false;
  const match=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?Z$/.exec(value);
  if(!match)return false;
  const [year,month,day,hour,minute,second]=match.slice(1,7).map(Number);
  if(year<1000)return false;
  const date=new Date(Date.UTC(year,month-1,day,hour,minute,second));
  return date.getUTCFullYear()===year&&date.getUTCMonth()===month-1&&date.getUTCDate()===day&&
    date.getUTCHours()===hour&&date.getUTCMinutes()===minute&&date.getUTCSeconds()===second;
}

function trustedProviders(value){
  if(!Array.isArray(value)||!value.every(provider=>typeof provider==='string'&&supportedProviders.has(provider)))return [];
  return [...new Set(value)];
}

export function validateOnboarding(input,{now=Date.now()}={}){
  if(!input||typeof input!=='object'||Array.isArray(input))throw invalid();
  if(input.termsAccepted!==true||input.privacyAccepted!==true)throw consent();
  const nickname=boundedText(input.nickname,2,20);
  const email=normalizeExactEmail(input.email);
  const name=boundedText(input.name,2,50);
  const gender=typeof input.gender==='string'?input.gender.trim().toLowerCase():null;
  const birthyear=typeof input.birthyear==='string'?input.birthyear.trim():'';
  const phoneNumber=koreanPhone(input.phoneNumber);
  const currentYear=seoulYear(now);
  const birthyearNumber=/^\d{4}$/.test(birthyear)?Number(birthyear):NaN;
  if(!nickname||!email||!name||!['male','female'].includes(gender)||
    !Number.isInteger(birthyearNumber)||birthyearNumber<1900||birthyearNumber>currentYear-19||!phoneNumber||
    input.profileImageSource!=='kakao')throw invalid();
  return {nickname,email,name,gender,birthyear,phoneNumber,profileImageSource:'kakao',termsAccepted:true,privacyAccepted:true};
}

export function verifiedIdentity(user){
  const email=normalizeExactEmail(user?.email);
  const providers=trustedProviders(user?.app_metadata?.providers);
  return {
    userId:isUuid(user?.id)?user.id:null,
    email,
    emailVerified:!!email&&strictIsoTimestamp(user?.email_confirmed_at),
    providers,
  };
}
