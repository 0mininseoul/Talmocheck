import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { photoFormat, preparePhoto } from '../../public/photo-upload.mjs';
import { decodeHeicPixels } from '../../public/heic-decode.mjs';
import { decodeHeicPhoto } from '../../public/heic-photo.mjs';
const fixture = fs.readFileSync(new URL('../fixtures/photos/rotated-quadrants.heic', import.meta.url));
// Emscripten's Node branch expects CommonJS builtins; production runs a browser module worker.
globalThis.require = createRequire(import.meta.url); globalThis.__dirname = process.cwd();

test('actual HEIC codec rotates irot image and decodes pixels without eval or WASM', async () => {
  const pixels = await decodeHeicPixels(fixture);
  assert.deepEqual([pixels.width,pixels.height],[64,96]);
  const color=(x,y)=>[...pixels.data.slice((y*pixels.width+x)*4,(y*pixels.width+x)*4+3)];
  // Original lower-left green becomes upper-left after EXIF 6 / clockwise irot.
  const green=color(10,10),red=color(50,10); assert.ok(green[1]>green[0]+100); assert.ok(red[0]>red[1]+100);
  const source=fs.readFileSync(new URL('../../public/vendor/heic-to-1.5.2/libheif-csp.mjs',import.meta.url),'utf8');
  const context=vm.createContext({setTimeout,console},{codeGeneration:{strings:false,wasm:false}});
  vm.runInContext(source.replace('export default buildLibheif',''),context);
  assert.equal(vm.runInContext('buildLibheif().heif_get_version()',context),'1.22.2');
});

test('HEIC magic is accepted without MIME and dimension bounds apply before pixel display', async () => {
  assert.equal(await photoFormat(new Blob([fixture])), 'heic');
  assert.equal(await photoFormat(new Blob([fixture],{type:'application/octet-stream'})), 'heic');
  await assert.rejects(decodeHeicPixels(fixture,{pixelLimit:100}),/해상도/);
  assert.equal(await photoFormat(new Blob(['not a photo'])),null);
});

test('HEIC prepares locally through existing bounded encode pipeline without manual conversion', async () => {
  let decoded;
  const canvas={width:0,height:0,getContext:()=>({drawImage(bitmap){assert.equal(bitmap,decoded);}}),toBlob(fn,type){fn(new Blob(['encoded'],{type}));}};
  const photo=await preparePhoto(new Blob([fixture]),{decode:async(file,{format})=>{assert.equal(format,'heic'); const p=await decodeHeicPixels(await file.arrayBuffer()); return decoded={...p,close(){this.closed=true;}};},canvasFactory:()=>canvas});
  assert.equal(photo.type,'image/webp'); assert.ok(decoded.closed); assert.equal(canvas.width,0);
});

test('cancelled HEIC worker is terminated and never produces a preview', async () => {
  let current=true,terminated=0;
  const worker={postMessage(){current=false;},terminate(){terminated++;}};
  await assert.rejects(decodeHeicPhoto(new Blob([fixture]),{isCurrent:()=>current,workerFactory:()=>worker}),{name:'AbortError'});
  assert.equal(terminated,1);
});
