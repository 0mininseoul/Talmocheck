const cancelled = () => Object.assign(new Error('사진 선택이 변경됐어요.'), { name: 'AbortError' });
export async function decodeHeicPhoto(file, { isCurrent = () => true, workerFactory = () => new Worker(new URL('./heic-worker.mjs', import.meta.url), { type: 'module' }), canvasFactory = () => document.createElement('canvas') } = {}) {
  const buffer = await file.arrayBuffer();
  if (!isCurrent()) throw cancelled();
  const worker = workerFactory();
  let deadline, cancelledTimer;
  try {
    const pixels = await new Promise((resolve, reject) => {
      deadline = setTimeout(() => reject(new Error('사진을 준비하는 데 시간이 오래 걸려요. 다시 시도해주세요.')), 45000);
      cancelledTimer = setInterval(() => { if (!isCurrent()) reject(cancelled()); }, 100);
      worker.onmessage = ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data.pixels);
      worker.onerror = () => reject(new Error('사진을 읽지 못했어요. 다시 시도해주세요.'));
      worker.postMessage(buffer, [buffer]);
    });
    if (!isCurrent()) throw cancelled();
    const canvas = canvasFactory();
    canvas.close = () => { canvas.width = 0; canvas.height = 0; };
    try {
      canvas.width = pixels.width; canvas.height = pixels.height;
      canvas.getContext('2d').putImageData(new ImageData(pixels.data, pixels.width, pixels.height), 0, 0);
      return canvas;
    } catch (error) { canvas.close(); throw error; }
  } finally { clearTimeout(deadline); clearInterval(cancelledTimer); worker.terminate(); }
}
