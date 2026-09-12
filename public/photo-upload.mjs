export const SOURCE_LIMIT=10*1024*1024,UPLOAD_LIMIT=750000,LONG_EDGE=1600;
const unsupported=()=>new Error('이 사진 형식을 읽지 못했어요. JPEG 또는 PNG로 바꿔 다시 올려주세요.');
const stale=()=>Object.assign(new Error('사진 선택이 변경됐어요.'),{name:'AbortError'});
export async function preparePhoto(file,{decode=(source)=>createImageBitmap(source,{imageOrientation:'from-image'}),canvasFactory=()=>document.createElement('canvas'),isCurrent=()=>true}={}){
  if(!file||file.size===0)throw new Error('비어 있는 사진은 사용할 수 없어요.');
  if(file.size>SOURCE_LIMIT)throw new Error('사진은 한 장당 10MB 이하로 올려주세요.');
  if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw unsupported();
  let bitmap,canvas;
  try{
    try{bitmap=await decode(file);}catch{throw unsupported();}
    if(!isCurrent())throw stale();
    if(!bitmap.width||!bitmap.height||bitmap.width*bitmap.height>40_000_000)throw new Error('사진 해상도가 너무 커요. 크기를 줄여 다시 올려주세요.');
    canvas=canvasFactory();const context=canvas.getContext('2d');if(!context)throw unsupported();
    // Each candidate is encoded directly from the original decoded pixels.
    // At most three candidates, with bounded quality and proportional no-crop size.
    for(const [edge,quality] of [[1600,.86],[1600,.72],[1280,.72]]){
      const scale=Math.min(1,edge/Math.max(bitmap.width,bitmap.height));
      canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      context.drawImage(bitmap,0,0,canvas.width,canvas.height);
      const blob=await new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(unsupported()),'image/webp',quality));
      if(!isCurrent())throw stale();
      if(blob.type!=='image/webp')throw unsupported();
      if(blob.size>0&&blob.size<=UPLOAD_LIMIT)return blob;
    }
    throw new Error('업로드할 사진 크기를 줄이지 못했어요. 조금 작은 JPEG 또는 PNG 사진으로 다시 시도해주세요.');
  }finally{bitmap?.close();if(canvas){canvas.width=0;canvas.height=0;}}
}
