#!/usr/bin/env node
import { readFile, open, mkdir, unlink } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CharacterImageError, generateCharacterImage } from './character-image.mjs';

export async function runCli(args, { generate = generateCharacterImage, log = console.log, errorLog = console.error } = {}) {
  if (args.length !== 2 || args.includes('--help')) {
    errorLog('Usage: node server/generate-character.mjs <report.json> <output.png>');
    return args.includes('--help') ? 0 : 1;
  }
  let output;
  let completed = false;
  try {
    let report;
    try { report = JSON.parse(await readFile(resolve(args[0]), 'utf8')); }
    catch { throw new CharacterImageError('INVALID_INPUT_FILE', 'Read a valid report JSON file with score and expectedAge.'); }
    const destination = resolve(args[1]);
    if (!destination.toLowerCase().endsWith('.png')) {
      throw new CharacterImageError('INVALID_OUTPUT_FILE', 'Choose a PNG output filename.');
    }
    await mkdir(dirname(destination), { recursive: true });
    // Reserve the destination before a paid call, so an existing file is never overwritten.
    output = await open(destination, 'wx', 0o600);
    const image = await generate(report);
    await output.writeFile(image.png);
    completed = true;
    log(`Saved PNG: ${destination}\nVariant: ${image.variant}\nModel: ${image.model}`);
    return 0;
  } catch (error) {
    if (error instanceof CharacterImageError) errorLog(`${error.code}: ${error.message}`);
    else if (error?.code === 'EEXIST') errorLog('OUTPUT_EXISTS: Choose a new output filename.');
    else errorLog('FILE_OPERATION_FAILED: The input or output file could not be processed.');
    return 1;
  } finally {
    if (output) {
      await output.close();
      if (!completed) await unlink(resolve(args[1])).catch(() => {});
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = await runCli(process.argv.slice(2));
}
