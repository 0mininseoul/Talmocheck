import test from 'node:test';import assert from 'node:assert/strict';
import {qaToken,qaExpiry} from '../../server/qa-access.mjs';
test('QA fails closed without secret, across guests, after rotation, and outside seven-day validity',()=>{
 const secret='a'.repeat(43),now=Date.now(),token=qaToken(secret,now+60000,'guest-a');
 assert.equal(qaExpiry(secret,token,'guest-a',now),now+60000);
 for(const [key,subject] of [[undefined,'guest-a'],['b'.repeat(43),'guest-a'],[secret,'guest-b'],[secret,'entry']])assert.equal(qaExpiry(key,token,subject,now),null);
 assert.equal(qaExpiry(secret,qaToken(secret,now+8*86400000),'entry',now),null);
});
