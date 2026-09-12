import sharp from 'sharp';
import {createHash} from 'node:crypto';
import {AppError} from './domain.mjs';
const INPUT_LIMIT=10*1024*1024;
export async function normalizePhoto(buffer,mime) {
  if(!Buffer.isBuffer(buffer)||!buffer.length||buffer.length>INPUT_LIMIT) throw new AppError('IMAGE_SIZE','사진은 한 장당 10MB 이하로 올려주세요.',413);
  if(!['image/jpeg','image/png','image/webp','image/heic','image/heif'].includes(mime)) throw new AppError('IMAGE_TYPE','JPEG, PNG, WebP 사진을 올려주세요.');
  try {
    const source=sharp(buffer,{limitInputPixels:40_000_000,failOn:'warning',animated:false});
    const metadata=await source.metadata();
    const types={jpeg:'image/jpeg',png:'image/png',webp:'image/webp',heif:'image/heif'};
    if(!types[metadata.format]||!(mime===types[metadata.format] || metadata.format==='heif'&&mime==='image/heic')||metadata.pages>1||metadata.width<128||metadata.height<128) throw new Error('format');
    let bytes;
    for(const quality of [82,78,74,70]) { bytes=await source.clone().rotate().resize({width:1600,height:1600,fit:'inside',withoutEnlargement:true}).webp({quality}).toBuffer(); if(bytes.length<=500*1024) break; }
    if(bytes.length>750*1024) throw new AppError('IMAGE_TOO_COMPLEX','용량이 더 작은 사진으로 다시 올려주세요.');
    const {width,height}=await sharp(bytes).metadata();
    const thumbnail=await sharp(bytes).resize({width:240,height:240,fit:'inside'}).webp({quality:72}).toBuffer();
    return {bytes,thumbnail,width,height,mime:'image/webp',hash:createHash('sha256').update(bytes).digest('hex')};
  } catch(e) { if(e instanceof AppError) throw e; throw new AppError('INVALID_IMAGE','손상되었거나 읽기 어려운 사진이에요. 다시 촬영해주세요.'); }
}
export async function normalizeCharacter(png) {
  try {
    const bytes=await sharp(png,{limitInputPixels:40_000_000,failOn:'warning'}).rotate().resize({width:1280,height:1280,fit:'inside',withoutEnlargement:true}).webp({quality:80}).toBuffer();
    if(bytes.length>500*1024) throw new Error('size');
    return bytes;
  } catch { throw new AppError('CHARACTER_IMAGE_INVALID','인물 이미지를 저장하지 못했어요.',502); }
}
