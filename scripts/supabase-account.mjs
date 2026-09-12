#!/usr/bin/env node
// Use the account explicitly assigned to this repository, without changing CLI login state.
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {parseEnv} from 'node:util';
import {spawn} from 'node:child_process';

const repository = fileURLToPath(new URL('../', import.meta.url));
let token;
let local;
try {
  local = parseEnv(readFileSync(new URL('../.env.local', import.meta.url), 'utf8'));
  token = local.SUPABASE_ACCESS_TOKEN;
} catch {
  console.error('Set this repository’s Supabase account token in .env.local first.');
  process.exit(1);
}
if (!/^sbp_[A-Za-z0-9_-]{20,}$/.test(token || '')) {
  console.error('A valid SUPABASE_ACCESS_TOKEN is required in this repository’s .env.local.');
  process.exit(1);
}

const args = process.argv.slice(2);
if (['login', 'logout'].includes(args[0]) || args.some(arg => /^(--profile|--workdir|--debug|--log-level)(=|$)/.test(arg))) {
  console.error('Global login/profile changes and credential-bearing debug output are disabled for this wrapper.');
  process.exit(1);
}
const projectArgument = args.find(arg => arg.startsWith('--project-ref='))?.slice('--project-ref='.length)
  ?? (args.includes('--project-ref') ? args[args.indexOf('--project-ref') + 1] : undefined);
if (projectArgument && local.SUPABASE_PROJECT_REF && projectArgument !== local.SUPABASE_PROJECT_REF) {
  console.error('The project reference does not match this repository’s assigned project.');
  process.exit(1);
}

const child = spawn('supabase', args, {
  cwd: repository,
  env: {...process.env, SUPABASE_ACCESS_TOKEN: token,
    ...(local.SUPABASE_DB_PASSWORD ? {SUPABASE_DB_PASSWORD: local.SUPABASE_DB_PASSWORD} : {})},
  stdio: ['inherit', 'pipe', 'pipe'],
});
// Buffer each line before masking so a token split across stream chunks is still redacted.
function forward(stream, destination) {
  let pending = '';
  const privateValues = Object.entries(local)
    .filter(([key, value]) => value && /TOKEN|PASSWORD|SECRET|OPENAI_API_KEY/.test(key))
    .map(([, value]) => value);
  const safe = value => privateValues.reduce((text, secret) => text.split(secret).join('[REDACTED]'), value)
    .replace(/\bsbp_[A-Za-z0-9_-]+\b/g, '[REDACTED]')
    .replace(/\bsb_secret_[A-Za-z0-9_-]+\b/g, '[REDACTED]')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[REDACTED_JWT]');
  stream.setEncoding('utf8');
  stream.on('data', chunk => {
    pending += chunk;
    let newline;
    while ((newline = pending.indexOf('\n')) >= 0) {
      destination.write(safe(pending.slice(0, newline + 1)));
      pending = pending.slice(newline + 1);
    }
  });
  stream.on('end', () => { if (pending) destination.write(safe(pending)); });
}
forward(child.stdout, process.stdout);
forward(child.stderr, process.stderr);
child.on('error', () => {
  console.error('Could not start Supabase CLI. Check that the official CLI is installed.');
  process.exitCode = 1;
});
child.on('exit', (code, signal) => {
  process.exitCode = code ?? (signal ? 1 : 0);
});
