// Offline packaging sanity check. It never initializes a store/provider/client.
import {access,readFile} from 'node:fs/promises';
import sharp from 'sharp';
for(const file of ['public/index.html','public/app.js','public/admin.html','public/character-policy.js','docs/designs/character-policy.js','server/assets/og-brand.png'])await access(new URL(`../${file}`,import.meta.url));
for(const file of ['app','runtime-queue','runtime-cron'])if(typeof (await import(`../api/${file}.mjs`)).default!=='function')throw new Error(`Invalid function: ${file}`);
const config=JSON.parse(await readFile(new URL('../vercel.json',import.meta.url),'utf8'));
if(config.outputDirectory!=='public')throw new Error('Only public files may be published as static assets.');
await sharp({create:{width:1,height:1,channels:3,background:'white'}}).webp().toBuffer();
console.log('Vercel entrypoints, policy/assets and native Sharp resolve; no external calls made.');
