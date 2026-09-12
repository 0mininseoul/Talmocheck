export const SOURCE_LIMIT=10*1024*1024,UPLOAD_LIMIT=750000,LONG_EDGE=1600;
const unsupported=()=>new Error('사진을 읽지 못했어요. 다른 사진으로 다시 시도해주세요.');
const stale=()=>Object.assign(new Error('사진 선택이 변경됐어요.'),{name:'AbortError'});
const heicBrands = new Set(['heic','heix','hevc','hevx','mif1','msf1']);
export async function photoFormat(file) {
  const bytes = new Uint8Array(await file.slice(0, 64).arrayBuffer());
  const text = (from, to) => String.fromCharCode(...bytes.slice(from, to));
  if (text(4, 8) === 'ftyp') {
    for (let offset = 8; offset + 4 <= bytes.length; offset += 4) {
      if (offset !== 12 && heicBrands.has(text(offset, offset + 4))) return 'heic';
    }
  }
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if (bytes[0] === 137 && text(1, 4) === 'PNG') return 'image/png';
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return 'image/webp';
  if (['image/heic','image/heif','image/heic-sequence','image/heif-sequence'].includes(file.type)) return 'heic';
  return ['image/jpeg','image/png','image/webp'].includes(file.type) ? file.type : null;
}
async function decodeNative(file) {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* Safari may support HEIC only through HTMLImageElement. */ }
  }
  const url = URL.createObjectURL(file), image = new Image();
  try {
    await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = url; });
    image.width = image.naturalWidth; image.height = image.naturalHeight;
    image.close = () => { image.src = ''; };
    return image;
  } finally { URL.revokeObjectURL(url); }
}
export async function decodePhoto(file, { format, isCurrent } = {}) {
  try { return await decodeNative(file); }
  catch {
    if (format !== 'heic') throw unsupported();
    const { decodeHeicPhoto } = await import('./heic-photo.mjs');
    return decodeHeicPhoto(file, { isCurrent });
  }
}
export async function preparePhoto(file,{decode=decodePhoto,canvasFactory=()=>document.createElement('canvas'),isCurrent=()=>true}={}){
  if(!file||file.size===0)throw new Error('비어 있는 사진은 사용할 수 없어요.');
  if(file.size>SOURCE_LIMIT)throw new Error('사진은 한 장당 10MB 이하로 올려주세요.');
  const format = await photoFormat(file);
  if (!format) throw unsupported();
  if (!isCurrent()) throw stale();
  let bitmap,canvas;
  try{
    try{bitmap=await decode(file, {format, isCurrent});}catch(error){if(error.name === 'AbortError') throw error; throw new Error(error.message || unsupported().message);}
    if(!isCurrent())throw stale();
    if(!bitmap.width||!bitmap.height||bitmap.width*bitmap.height>40_000_000)throw new Error('사진 해상도가 너무 커요. 크기를 줄여 다시 올려주세요.');
    canvas=canvasFactory();const context=canvas.getContext('2d');if(!context)throw unsupported();
    let outputType = 'image/webp';
    const encode = quality => new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(unsupported()),outputType,quality));
    // Each candidate is encoded directly from the original decoded pixels.
    // Three size/quality candidates, plus one JPEG fallback if WebP encoding is unsupported.
    for(const [edge,quality] of [[1600,.86],[1600,.72],[1280,.72]]){
      const scale=Math.min(1,edge/Math.max(bitmap.width,bitmap.height));
      canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      context.drawImage(bitmap,0,0,canvas.width,canvas.height);
      let blob=await encode(quality);
      if(!isCurrent())throw stale();
      // Safari can decode WebP yet return PNG when asked to encode it.
      if(outputType==='image/webp' && blob.type!=='image/webp') {
        outputType='image/jpeg'; blob=await encode(quality);
        if(!isCurrent())throw stale();
      }
      if(!['image/webp','image/jpeg','image/png'].includes(blob.type))throw unsupported();
      if(blob.size>0&&blob.size<=UPLOAD_LIMIT)return blob;
    }
    throw new Error('업로드할 사진 크기를 줄이지 못했어요. 조금 작은 JPEG 또는 PNG 사진으로 다시 시도해주세요.');
  }finally{bitmap?.close();if(canvas){canvas.width=0;canvas.height=0;}}
}
