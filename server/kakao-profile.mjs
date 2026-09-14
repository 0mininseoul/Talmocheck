import {AppError} from './domain.mjs';
import {validateOnboarding} from './onboarding.mjs';
// Fetch from Kakao itself; editable Supabase user_metadata is not evidence of a verified profile.
export async function readKakaoProfile({adminKey,providerId,now=Date.now(),fetchImpl=fetch}) {
  if(!/^[0-9a-f]{32}$/i.test(adminKey||'')||!/^\d{1,19}$/.test(providerId||''))throw new AppError('KAKAO_PROFILE_UNAVAILABLE','카카오 회원 정보를 확인하지 못했어요. 다시 로그인해주세요.',503);
  let response,data;
  try {response=await fetchImpl('https://kapi.kakao.com/v2/user/me',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{Authorization:`KakaoAK ${adminKey}`,'Content-Type':'application/x-www-form-urlencoded;charset=utf-8'},body:new URLSearchParams({target_id_type:'user_id',target_id:providerId,secure_resource:'true'})});data=await response.json();}catch{throw new AppError('KAKAO_PROFILE_UNAVAILABLE','카카오 회원 정보를 확인하지 못했어요. 다시 로그인해주세요.',503);}
  if(!response.ok||String(data.id)!==providerId)throw new AppError('KAKAO_PROFILE_UNAVAILABLE','카카오 회원 정보를 확인하지 못했어요. 다시 로그인해주세요.',503);
  const a=data.kakao_account||{};
  if(a.is_email_valid!==true||a.is_email_verified!==true)throw new AppError('KAKAO_PROFILE_INCOMPLETE','카카오계정 이메일 인증과 필수 정보 동의를 확인해주세요.',409);
  let profile;
  try{profile=validateOnboarding({nickname:a.profile?.nickname,email:a.email,name:a.name,gender:a.gender,birthyear:a.birthyear,phoneNumber:a.phone_number,profileImageSource:'kakao',termsAccepted:true,privacyAccepted:true},{now});}
  catch{throw new AppError('KAKAO_PROFILE_INCOMPLETE','카카오 로그인에서 필수 정보 제공에 동의해주세요.',409);}
  // Consent is established separately from the stored service consent, not inferred from this API.
  delete profile.termsAccepted;delete profile.privacyAccepted;
  return {profile,avatarUrl:a.profile?.profile_image_url};
}
