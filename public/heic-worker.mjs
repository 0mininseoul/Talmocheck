import { decodeHeicPixels } from './heic-decode.mjs';
self.onmessage = async ({ data }) => {
  try {
    const pixels = await decodeHeicPixels(data);
    self.postMessage({ pixels }, [pixels.data.buffer]);
  } catch (error) { self.postMessage({ error: error.message }); }
};
