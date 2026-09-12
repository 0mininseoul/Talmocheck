import CharacterPolicy from '../docs/designs/character-policy.js';

export const DEFAULT_IMAGE_MODEL = 'gpt-image-2.5-flare';
const ENDPOINT = 'https://api.openai.com/v1/images/generations';
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const MAX_IMAGE_BYTES = 32 * 1024 * 1024;

const PORTRAIT_BRIEF = `Create one photorealistic studio portrait of a completely fictional Korean woman in her late twenties. She must clearly be an adult. Shoulder-up composition, looking at the camera, plain warm-gray background, soft even studio lighting, neutral cream blouse, natural grooming, realistic skin texture. Keep the same framing, outfit, lighting quality, and dignified presentation across variations. No text, captions, logos, collage, or frame. Do not depict a real person or celebrity. Do not use disability, illness, injuries, ethnicity caricatures, poverty, or degrading situations as appearance cues.`;
const APPEARANCE_BRIEF = Object.freeze({
  a: 'Appearance direction: conventionally unattractive facial proportions, irregular facial balance, and a slightly awkward smile. Use only ordinary variation in adult facial features; avoid medical conditions or exaggerated caricature.',
  b: 'Appearance direction: an ordinary, everyday face with average facial balance and a relaxed natural smile. Neither glamorous nor deliberately unattractive.',
  c: 'Appearance direction: moderately pretty, pleasant facial balance and a gentle natural smile. Approachable and believable, not an idealized supermodel or heavily retouched beauty campaign.',
});

export class CharacterImageError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'CharacterImageError';
    this.code = code;
  }
}

function fail(code, message) {
  throw new CharacterImageError(code, message);
}

/** The report changes only the entertainment branch; no report data enters the prompt. */
export function buildCharacterPrompt(report) {
  const variant = CharacterPolicy.selectVariant(report);
  if (!variant) fail('INVALID_REPORT', 'score must be an integer from 0 to 100 and expectedAge an integer from 19 to 120.');
  return { variant, prompt: `${PORTRAIT_BRIEF}\n${APPEARANCE_BRIEF[variant]}` };
}

function decodePng(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4 ||
      value.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) {
    fail('INVALID_IMAGE_RESPONSE', 'The image provider did not return a valid PNG image.');
  }
  const image = Buffer.from(value, 'base64');
  if (image.toString('base64') !== value || image.length < 33 || image.length > MAX_IMAGE_BYTES || !image.subarray(0, 8).equals(PNG_SIGNATURE) ||
      image.readUInt32BE(8) !== 13 || image.toString('ascii', 12, 16) !== 'IHDR' ||
      image.readUInt32BE(16) === 0 || image.readUInt32BE(20) === 0) {
    fail('INVALID_IMAGE_RESPONSE', 'The image provider did not return a valid PNG image.');
  }
  return image;
}

/**
 * Server-only primitive for a future authenticated report worker.
 * One call makes at most one paid request. No automatic retries, persistence, or HTTP endpoint.
 */
export async function generateCharacterImage(report, {
  apiKey = process.env.OPENAI_API_KEY,
  model = process.env.OPENAI_IMAGE_MODEL || DEFAULT_IMAGE_MODEL,
  fetchImpl = globalThis.fetch,
  timeoutMs = 180_000,
  request = async (_meta,call)=>call(async()=>{}),
} = {}) {
  const { variant, prompt } = buildCharacterPrompt(report);
  if (typeof apiKey !== 'string' || !apiKey.trim() || /[\r\n]/.test(apiKey)) {
    fail('MISSING_API_KEY', 'Set OPENAI_API_KEY in the server environment before generating an image.');
  }
  if (typeof model !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(model)) {
    fail('INVALID_MODEL', 'OPENAI_IMAGE_MODEL must be a valid model identifier.');
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 600_000 || typeof fetchImpl !== 'function') {
    fail('INVALID_CONFIGURATION', 'Use a fetch implementation and a timeout between 1 and 600000 milliseconds.');
  }

  return request({provider:'openai',model,kind:'character'},async received=>{
  const controller = new AbortController();
  let timedOut = false;
  const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
  try {
    const response = await fetchImpl(ENDPOINT, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey.trim()}`, 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({ model, prompt, n: 1, quality: 'medium', size: '1024x1536', output_format: 'png' }),
    });
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        fail('PROVIDER_AUTH_FAILED', 'The image provider rejected the server credentials or model access.');
      }
      if (response.status === 429) fail('PROVIDER_LIMIT', 'The image provider could not accept the request at this time.');
      fail('PROVIDER_REQUEST_FAILED', 'The image provider could not complete the request.');
    }
    const payload = await response.json();
    await received(payload?.usage,{imagesReturned:Array.isArray(payload?.data)?payload.data.length:null});
    if (!Array.isArray(payload?.data) || payload.data.length !== 1) {
      fail('INVALID_IMAGE_RESPONSE', 'The image provider did not return exactly one image.');
    }
    const png = decodePng(payload.data[0]?.b64_json);
    return { png, variant, model, mimeType: 'image/png' };
  } catch (error) {
    if (timedOut) fail('PROVIDER_TIMEOUT', 'Image generation timed out. Check the provider request before manually retrying.');
    if (error instanceof CharacterImageError) throw error;
    fail('PROVIDER_REQUEST_FAILED', 'The image provider could not complete the request.');
  } finally {
    clearTimeout(timeout);
  }
  });
}
