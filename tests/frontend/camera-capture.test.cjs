const { test } = require('node:test');
const assert = require('node:assert/strict');
const camera = import('../../public/camera-capture.mjs');
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const stream = () => { const tracks = [{ stops: 0, stop() { this.stops++; } }, { stops: 0, stop() { this.stops++; } }]; return { tracks, getTracks: () => tracks }; };

test('camera permission arriving after cancel is immediately stopped', async () => {
  const { createCameraSession } = await camera, permission = deferred(), media = stream();
  const session = createCameraSession({ getUserMedia: () => permission.promise });
  const opening = session.start(); session.stop(); permission.resolve(media);
  assert.equal(await opening, null);
  assert.deepEqual(media.tracks.map(track => track.stops), [1, 1]);
});

test('retry cannot let an older permission request replace the current camera', async () => {
  const { createCameraSession } = await camera, first = deferred(), second = deferred();
  let count = 0;
  const session = createCameraSession({ getUserMedia: () => (++count === 1 ? first.promise : second.promise) });
  const old = session.start(), current = session.start(), a = stream(), b = stream();
  second.resolve(b); assert.equal(await current, b);
  first.resolve(a); assert.equal(await old, null);
  assert.equal(a.tracks[0].stops, 1); assert.equal(b.tracks[0].stops, 0);
  session.stop(); session.stop(); assert.equal(b.tracks[0].stops, 1);
});

test('camera requests video only and releases every active track on exit', async () => {
  const { createCameraSession } = await camera, media = stream(); let constraints;
  const session = createCameraSession({ getUserMedia: async value => { constraints = value; return media; } });
  assert.equal(await session.start(), media); assert.equal(constraints.audio, false);
  session.stop(); assert.deepEqual(media.tracks.map(track => track.stops), [1, 1]);
});

test('camera error guidance distinguishes permission, absent camera and busy hardware', async () => {
  const { cameraErrorMessage } = await camera;
  assert.match(cameraErrorMessage({ name: 'NotAllowedError' }), /권한/);
  assert.match(cameraErrorMessage({ name: 'NotFoundError' }), /연결된 카메라/);
  assert.match(cameraErrorMessage({ name: 'NotReadableError' }), /다른 앱/);
});

test('shutter stops camera before handing captured image to upload flow', async () => {
  const { openCameraCapture } = await camera, media = stream();
  const previous = { document: global.document, window: global.window, navigator: Object.getOwnPropertyDescriptor(global, 'navigator') };
  let received = null, removed = false, outputSize;
  const listeners = {};
  const video = { videoWidth: 3200, videoHeight: 2400, async play() {} };
  const nodes = { video };
  for (const name of ['shutter','status','retry','close','fallback']) nodes[`[data-camera-${name}]`] = {};
  const dialog = { className: '', setAttribute() {}, querySelector: selector => nodes[selector], addEventListener: (name, callback) => { listeners[name] = callback; }, showModal() {}, close() { listeners.close?.(); }, remove() { removed = true; } };
  const canvas = { getContext: () => ({ drawImage() {} }), toBlob(done) { outputSize = [this.width, this.height]; done(new Blob(['photo'], { type: 'image/jpeg' })); } };
  global.document = { body: { append() {} }, createElement: tag => tag === 'dialog' ? dialog : canvas };
  global.window = { addEventListener() {}, removeEventListener() {} };
  Object.defineProperty(global, 'navigator', { configurable: true, value: { mediaDevices: { getUserMedia: async () => media } } });
  try {
    openCameraCapture({ onCapture: blob => { assert.equal(media.tracks[0].stops, 1); received = blob; }, onFallback() {}, onError: message => assert.fail(message) });
    await new Promise(resolve => setImmediate(resolve));
    await nodes['[data-camera-shutter]'].onclick();
    assert.equal(received.type, 'image/jpeg'); assert.equal(removed, true);
    assert.deepEqual(outputSize, [1600, 1200]); assert.equal(video.srcObject, null);
  } finally {
    global.document = previous.document; global.window = previous.window;
    if (previous.navigator) Object.defineProperty(global, 'navigator', previous.navigator); else delete global.navigator;
  }
});
test('iPhone, iPad desktop mode and Android keep native capture while desktop uses webcam',()=>{
 const {prefersNativeCamera}=require('../../public/app-core.js');
 for(const device of [{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'},{userAgent:'Mozilla/5.0 (Linux; Android 15)'},{userAgent:'Mozilla/5.0 (Macintosh)',platform:'MacIntel',maxTouchPoints:5}])assert.equal(prefersNativeCamera(device),true);
 for(const device of [{userAgent:'Mozilla/5.0 (Macintosh)',platform:'MacIntel',maxTouchPoints:0},{userAgent:'Mozilla/5.0 (Windows NT 10.0)',platform:'Win32',maxTouchPoints:10}])assert.equal(prefersNativeCamera(device),false);
});
