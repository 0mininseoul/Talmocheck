import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import CharacterPolicy from '../docs/designs/character-policy.js';
import { buildCharacterPrompt, generateCharacterImage, DEFAULT_IMAGE_MODEL, CharacterImageError } from './character-image.mjs';
import { runCli } from './generate-character.mjs';

// A valid tiny PNG tests response decoding without a paid image call.
const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR9sAAAAASUVORK5CYII=';
const PNG = Buffer.from(PNG_BASE64, 'base64');
const KEY = 'test-key-must-never-appear-in-output';
const REPORT = { score: 40, expectedAge: 32 };
const validResponse = () => new Response(JSON.stringify({ data: [{ b64_json: PNG_BASE64 }] }), { status: 200 });
const requestOptions = (fetchImpl, extra = {}) => ({ apiKey: KEY, model: DEFAULT_IMAGE_MODEL, fetchImpl, ...extra });
const hasCode = (code) => (error) => error instanceof CharacterImageError && error.code === code && !String(error).includes(KEY);

test('branch boundaries and OR/AND precedence agree with the approved policy', () => {
  const cases = [[60, 90, 'a'], [59, 90, 'b'], [0, 35, 'a'], [0, 36, 'b'],
    [19, 50, 'c'], [20, 50, 'b'], [19, 49, 'b'], [0, 120, 'c'],
    [100, 120, 'a'], [0, 19, 'a'], [60, 50, 'a'], [40, 32, 'a']];
  for (const [score, expectedAge, expected] of cases) {
    assert.equal(CharacterPolicy.selectVariant({ score, expectedAge }), expected, `${score}/${expectedAge}`);
  }
});

test('invalid report numbers never silently select a character', () => {
  for (const value of [undefined, null, NaN, Infinity, -1, 101, 10.5, '40', true]) {
    assert.equal(CharacterPolicy.selectVariant({ score: value, expectedAge: 50 }), null);
  }
  for (const value of [undefined, null, NaN, Infinity, 18, 121, 35.5, '50', false]) {
    assert.equal(CharacterPolicy.selectVariant({ score: 10, expectedAge: value }), null);
  }
  for (const report of [null, undefined, [], 40, 'report']) assert.equal(CharacterPolicy.selectVariant(report), null);
});

test('copy changes at user age 35 and rejects missing ages or unknown variants', () => {
  assert.equal(CharacterPolicy.getCopy('a', 34), '야 잠깐만. 이건 재추첨 없냐 ㅋㅋ');
  assert.equal(CharacterPolicy.getCopy('a', 35), '잠깐만요. 이건 재추첨을 찾게 되네요.');
  assert.equal(CharacterPolicy.getCopy('b', 24), '뭐 이 정도면 걱정할 필요 없네 ㅋ');
  assert.equal(CharacterPolicy.getCopy('c', 35), '오, 이 정도면 꽤 괜찮은데요?');
  for (const age of [undefined, 18, 121, '24', NaN]) assert.equal(CharacterPolicy.getCopy('a', age), null);
  for (const variant of ['d', '__proto__', 'toString', null]) assert.equal(CharacterPolicy.getCopy(variant, 24), null);
});

test('the same policy loads as a classic browser script', async () => {
  const source = await readFile(new URL('../docs/designs/character-policy.js', import.meta.url), 'utf8');
  const context = vm.createContext({});
  vm.runInContext(source, context);
  assert.equal(context.CharacterPolicy.selectVariant(REPORT), 'a');
  assert.equal(context.CharacterPolicy.getCopy('b', 24), CharacterPolicy.getCopy('b', 24));
});

test('prompts use only the selected branch and cannot incorporate report secrets or previous users', () => {
  const privateReport = { score: 40, expectedAge: 32, name: 'PRIVATE-NAME', photo: 'PRIVATE-PHOTO', answers: 'PRIVATE-ANSWERS', prompt: 'PRIVATE-INJECTION' };
  const first = buildCharacterPrompt(privateReport);
  assert.equal(first.prompt, buildCharacterPrompt(REPORT).prompt);
  const second = buildCharacterPrompt({ score: 10, expectedAge: 60 });
  assert.equal(second.variant, 'c');
  assert.equal(second.prompt, buildCharacterPrompt({ score: 19, expectedAge: 50 }).prompt);
  assert.doesNotMatch(first.prompt + second.prompt, /PRIVATE-|\b40\b|\b32\b|\b60\b/);
  assert.notEqual(first.prompt, second.prompt);
  assert.throws(() => buildCharacterPrompt({ score: 200, expectedAge: 50 }), hasCode('INVALID_REPORT'));
});

test('one request uses the documented model/options and decodes one PNG', async () => {
  let count = 0;
  const image = await generateCharacterImage(REPORT, requestOptions(async (url, options) => {
    count++;
    assert.equal(url, 'https://api.openai.com/v1/images/generations');
    assert.equal(options.method, 'POST');
    assert.equal(options.headers.Authorization, `Bearer ${KEY}`);
    assert.ok(options.signal instanceof AbortSignal);
    const body = JSON.parse(options.body);
    assert.deepEqual({ ...body, prompt: undefined }, {
      model: DEFAULT_IMAGE_MODEL, prompt: undefined, n: 1, quality: 'medium', size: '1024x1536', output_format: 'png',
    });
    assert.doesNotMatch(options.body, new RegExp(KEY));
    return validResponse();
  }));
  assert.equal(count, 1);
  assert.deepEqual(image.png, PNG);
  assert.equal(image.variant, 'a');
  assert.equal(image.mimeType, 'image/png');
  assert.equal(image.model, DEFAULT_IMAGE_MODEL);
  assert.doesNotMatch(JSON.stringify(image), new RegExp(KEY));
});

test('invalid inputs and configuration fail before a provider request', async () => {
  let count = 0;
  const mock = async () => { count++; return validResponse(); };
  await assert.rejects(generateCharacterImage({ score: '40', expectedAge: 32 }, requestOptions(mock)), hasCode('INVALID_REPORT'));
  await assert.rejects(generateCharacterImage(REPORT, requestOptions(mock, { apiKey: '' })), hasCode('MISSING_API_KEY'));
  await assert.rejects(generateCharacterImage(REPORT, requestOptions(mock, { apiKey: 'bad\nkey' })), hasCode('MISSING_API_KEY'));
  await assert.rejects(generateCharacterImage(REPORT, requestOptions(mock, { model: '../bad' })), hasCode('INVALID_MODEL'));
  await assert.rejects(generateCharacterImage(REPORT, requestOptions(mock, { timeoutMs: 0 })), hasCode('INVALID_CONFIGURATION'));
  assert.equal(count, 0);
});

test('provider errors are sanitized and never automatically retried', async () => {
  for (const [status, code] of [[401, 'PROVIDER_AUTH_FAILED'], [403, 'PROVIDER_AUTH_FAILED'], [429, 'PROVIDER_LIMIT'], [500, 'PROVIDER_REQUEST_FAILED']]) {
    let count = 0;
    await assert.rejects(generateCharacterImage(REPORT, requestOptions(async () => {
      count++;
      return new Response(JSON.stringify({ error: { message: KEY } }), { status });
    })), hasCode(code));
    assert.equal(count, 1);
  }
  await assert.rejects(generateCharacterImage(REPORT, requestOptions(async () => { throw new Error(KEY); })), hasCode('PROVIDER_REQUEST_FAILED'));
});

test('timeout aborts the outstanding request and does not retry', async () => {
  let count = 0;
  let aborted = false;
  await assert.rejects(generateCharacterImage(REPORT, requestOptions((_url, { signal }) => {
    count++;
    return new Promise((_resolve, reject) => signal.addEventListener('abort', () => {
      aborted = true;
      reject(new Error(KEY));
    }, { once: true }));
  }, { timeoutMs: 10 })), hasCode('PROVIDER_TIMEOUT'));
  assert.equal(count, 1);
  assert.equal(aborted, true);
});

test('malformed, missing, multiple, non-base64, and non-PNG responses are rejected', async () => {
  for (const payload of [{}, { data: [] }, { data: [{ b64_json: PNG_BASE64 }, { b64_json: PNG_BASE64 }] },
    { data: [{ b64_json: 'not base64!' }] }, { data: [{ b64_json: Buffer.from('not a png').toString('base64') }] },
    { data: [{ url: 'https://example.com/image.png' }] }]) {
    await assert.rejects(generateCharacterImage(REPORT, requestOptions(async () => new Response(JSON.stringify(payload)))), hasCode('INVALID_IMAGE_RESPONSE'));
  }
  await assert.rejects(generateCharacterImage(REPORT, requestOptions(async () => new Response('bad json'))), hasCode('PROVIDER_REQUEST_FAILED'));
});

test('CLI saves a mocked generated PNG and refuses overwrites before another request', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'character-cli-'));
  try {
    const input = join(directory, 'report.json');
    const output = join(directory, 'image.png');
    await writeFile(input, JSON.stringify(REPORT));
    let calls = 0;
    const messages = [];
    const options = { generate: async (report) => {
      calls++;
      assert.deepEqual(report, REPORT);
      return generateCharacterImage(report, requestOptions(async () => validResponse()));
    }, log: (message) => messages.push(message), errorLog: (message) => messages.push(message) };
    assert.equal(await runCli([input, output], options), 0);
    assert.deepEqual(await readFile(output), PNG);
    assert.equal(await runCli([input, output], options), 1);
    assert.equal(calls, 1);
    assert.ok(messages.some((message) => message.startsWith('OUTPUT_EXISTS:')));
    assert.doesNotMatch(messages.join('\n'), new RegExp(KEY));
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('CLI removes its empty reserved file after a generation failure', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'character-cli-error-'));
  try {
    const input = join(directory, 'report.json');
    const output = join(directory, 'failed.png');
    await writeFile(input, JSON.stringify(REPORT));
    const messages = [];
    assert.equal(await runCli([input, output], {
      generate: async () => { throw new CharacterImageError('MISSING_API_KEY', 'Set the server key.'); },
      errorLog: (message) => messages.push(message),
    }), 1);
    await assert.rejects(access(output));
    assert.deepEqual(messages, ['MISSING_API_KEY: Set the server key.']);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
