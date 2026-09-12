import {AppError} from './domain.mjs';
import {isUuid} from './operations.mjs';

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
const emailPattern=/^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

function normalizedEmail(value){
  if(typeof value!=='string')return null;
  const email=value.trim().toLowerCase();
  const [local]=email.split('@');
  return email.length<=254&&local?.length<=64&&emailPattern.test(email)?email:null;
}

function boundedText(value,min,max){
  if(typeof value!=='string')return null;
  const text=value.normalize('NFC').trim();
  const length=[...text].length;
  if(length<min||length>max||/[\p{Cc}\p{Cf}<>]/u.test(text))return null;
  return text;
}

function koreanPhone(value){
  if(typeof value!=='string'||/[^\d+\s()-]/.test(value))return null;
  const compact=value.trim().replace(/[\s()-]/g,'');
  const normalized=/^010\d{8}$/.test(compact)?`+82${compact.slice(1)}`:compact;
  return /^\+8210\d{8}$/.test(normalized)?normalized:null;
}

export function validateOnboarding(input,{now=Date.now()}={}){
  if(!input||typeof input!=='object'||Array.isArray(input))throw invalid();
  if(input.termsAccepted!==true||input.privacyAccepted!==true)throw consent();
  const nickname=boundedText(input.nickname,2,20);
  const email=normalizedEmail(input.email);
  const name=boundedText(input.name,2,50);
  const gender=typeof input.gender==='string'?input.gender.trim().toLowerCase():null;
  const birthyear=typeof input.birthyear==='string'?input.birthyear.trim():'';
  const phoneNumber=koreanPhone(input.phoneNumber);
  const currentYear=new Date(now).getUTCFullYear();
  const birthyearNumber=/^\d{4}$/.test(birthyear)?Number(birthyear):NaN;
  if(!nickname||!email||!name||!['male','female'].includes(gender)||
    !Number.isInteger(birthyearNumber)||birthyearNumber<1900||birthyearNumber>currentYear-19||!phoneNumber||
    input.profileImageSource!=='kakao')throw invalid();
  return {nickname,email,name,gender,birthyear,phoneNumber,profileImageSource:'kakao',termsAccepted:true,privacyAccepted:true};
}

export function verifiedIdentity(user){
  const email=normalizedEmail(user?.email);
  const providers=Array.isArray(user?.app_metadata?.providers)
    ? [...new Set(user.app_metadata.providers.filter(value=>typeof value==='string').map(value=>value.trim().toLowerCase()).filter(value=>/^[a-z0-9_-]{1,64}$/.test(value)))]
    : [];
  return {
    userId:isUuid(user?.id)?user.id:null,
    email,
    emailVerified:!!email&&typeof user?.email_confirmed_at==='string'&&Number.isFinite(Date.parse(user.email_confirmed_at)),
    providers,
  };
}
