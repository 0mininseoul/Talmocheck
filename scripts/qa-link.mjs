// Prints an intentionally shareable, temporary QA capability, never the signing secret.
import {readFileSync} from 'node:fs';import {parseEnv} from 'node:util';
import {qaToken} from '../server/qa-access.mjs';
import {VERCEL_TARGET} from './vercel-account.mjs';
const env=parseEnv(readFileSync('.env.local','utf8'));
const expires=Date.now()+7*86400000;
console.log(JSON.stringify({url:`${VERCEL_TARGET.origin}/#qa=${qaToken(env.QA_TEST_SECRET,expires)}`,expiresAt:new Date(expires).toISOString()}));
