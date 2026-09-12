// Own a single camera stream; late permission grants must never revive a closed view.
export function createCameraSession({ getUserMedia = constraints => navigator.mediaDevices.getUserMedia(constraints) } = {}) {
  let generation = 0, stream = null;
  const stopStream = value => value?.getTracks().forEach(track => track.stop());
  return {
    async start() {
      const token = ++generation;
      stopStream(stream); stream = null;
      const next = await getUserMedia({ audio: false, video: { facingMode: { ideal: 'user' }, width: { ideal: 1600 }, height: { ideal: 1200 } } });
      if (token !== generation) { stopStream(next); return null; }
      stream = next; return next;
    },
    stop() { generation++; stopStream(stream); stream = null; },
  };
}

export function cameraErrorMessage(error) {
  if (['NotAllowedError', 'SecurityError'].includes(error?.name)) return '카메라 권한이 꺼져 있어요. 브라우저 주소창의 권한 설정에서 카메라를 허용한 뒤 다시 시도해주세요.';
  if (error?.name === 'NotFoundError') return '연결된 카메라가 없어요. 카메라를 연결하거나 사진을 선택해주세요.';
  if (error?.name === 'NotReadableError') return '다른 앱에서 카메라를 사용 중일 수 있어요. 해당 앱을 종료하고 다시 시도해주세요.';
  return '카메라를 켜지 못했어요. 다시 시도하거나 사진을 선택해주세요.';
}

export function openCameraCapture({ onCapture, onFallback, onError }) {
  const session = createCameraSession();
  const dialog = document.createElement('dialog');
  dialog.className = 'camera-dialog';
  dialog.setAttribute('aria-labelledby', 'live-camera-title');
  dialog.innerHTML = `<div class="camera-box"><div class="camera-heading"><h2 id="live-camera-title">카메라 촬영</h2><button type="button" data-camera-close aria-label="카메라 닫기">×</button></div><p data-camera-status role="status">브라우저에서 카메라 사용을 허용해주세요.</p><video autoplay muted playsinline aria-label="실시간 카메라 미리보기"></video><button class="primary" type="button" data-camera-shutter disabled>사진 촬영</button><button class="secondary" type="button" data-camera-retry hidden>카메라 다시 연결</button><button class="textbutton" type="button" data-camera-fallback>사진 파일로 선택</button></div>`;
  document.body.append(dialog);
  const video = dialog.querySelector('video'), shutter = dialog.querySelector('[data-camera-shutter]');
  const status = dialog.querySelector('[data-camera-status]'), retry = dialog.querySelector('[data-camera-retry]');
  let closed = false, busy = false;
  function close() {
    if (closed) return;
    closed = true; session.stop(); video.srcObject = null;
    window.removeEventListener('pagehide', close);
    dialog.close(); dialog.remove();
  }
  async function start() {
    shutter.disabled = true; retry.hidden = true;
    status.textContent = '브라우저에서 카메라 사용을 허용해주세요.';
    try {
      const stream = await session.start();
      if (closed || !stream) return;
      video.srcObject = stream;
      await video.play();
      if (closed) return;
      status.textContent = '머리가 잘 보이도록 맞춘 뒤 촬영해주세요.';
      shutter.disabled = false;
    } catch (error) {
      if (closed) return;
      session.stop(); video.srcObject = null;
      status.textContent = cameraErrorMessage(error); retry.hidden = false;
    }
  }
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  dialog.addEventListener('close', close);
  dialog.querySelector('[data-camera-close]').onclick = close;
  dialog.querySelector('[data-camera-fallback]').onclick = () => { close(); onFallback(); };
  retry.onclick = start;
  shutter.onclick = async () => {
    if (closed || busy || !video.videoWidth || !video.videoHeight) return;
    busy = true; shutter.disabled = true;
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale); canvas.height = Math.round(video.videoHeight * scale);
    try {
      canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .92));
      if (closed) return;
      if (!blob) throw new Error('사진을 저장하지 못했어요. 다시 촬영해주세요.');
      close(); onCapture(blob);
    } catch (error) { if (!closed) { onError(error.message); shutter.disabled = false; } }
    finally { canvas.width = 0; canvas.height = 0; busy = false; }
  };
  window.addEventListener('pagehide', close);
  dialog.showModal(); start();
  return { close };
}
