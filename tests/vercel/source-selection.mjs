// Offline proof using the actual installed Vercel CLI's deployment file walker.
// No deployment API, login state, environment files, hashing or upload is used.
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const cliRoot=process.argv[2]||path.resolve(path.dirname(process.execPath),'../lib/node_modules/vercel');
const cliPackage=JSON.parse(await readFile(path.join(cliRoot,'package.json'),'utf8'));
assert.equal(cliPackage.version,'54.7.1','Reverify bundled export names before using another CLI version.');
const bundle=await import(pathToFileURL(path.join(cliRoot,'dist/chunks/chunk-GIJMTTDG.js')));
const {buildFileTree,getVercelIgnore}=bundle.require_dist();
const {ig}=await getVercelIgnore(root,false);
const tree=await buildFileTree(root,{isDirectory:true,prebuilt:false},()=>{});
const files=tree.fileList.map(file=>path.relative(root,file)).sort();
const selected=new Set(files);
const config=JSON.parse(await readFile(path.join(root,'vercel.json'),'utf8'));
for(const entrypoint of Object.keys(config.functions))assert.ok(selected.has(entrypoint),`Missing configured function: ${entrypoint}`);
async function paths(dir){const result=[];for(const entry of await readdir(path.join(root,dir),{withFileTypes:true})){const name=path.posix.join(dir,entry.name);result.push(...(entry.isDirectory()?await paths(name):[name]));}return result;}
for(const file of await paths('public'))assert.ok(selected.has(file),`Missing public file: ${file}`);
for(const file of (await paths('server')).filter(f=>f.endsWith('.mjs')&&!f.endsWith('.test.mjs')&&!f.endsWith('/generate-character.mjs')))assert.ok(selected.has(file),`Missing server module: ${file}`);
for(const file of ['docs/designs/character-policy.js','server/assets/og-brand.png'])assert.ok(selected.has(file),`Missing runtime asset: ${file}`);
assert.ok(files.every(file=>!/(^|\/)\.env|^tests\/|^scripts\/|^docs\/(?!designs\/character-policy\.js$)|\.test\.|^\.vercel\//.test(file)),'Private/test/report file selected.');
const excludedProbes=['.env','.env.local','.env.production','tests/example.js','docs/superpowers/reports/task-6-report.md','docs/designs/index.html','credentials.json','private/config.json','.vercel/project.json','server/character-image.test.mjs'];
for(const file of excludedProbes)assert.ok(ig.ignores(file),`Private probe no longer excluded: ${file}`);
const directoryChecks=Object.fromEntries(['api','server','server/assets','public','docs','docs/designs'].map(dir=>[dir,{bareIgnored:ig.ignores(dir),slashIgnored:ig.ignores(dir+'/')}]));
for(const [dir,check] of Object.entries(directoryChecks))assert.equal(check.bareIgnored,false,`CLI cannot descend into ${dir}`);
console.log(JSON.stringify({cliVersion:cliPackage.version,walker:'@vercel/client buildFileTree/getVercelIgnore bundled in CLI',selectedFileCount:files.length,configuredFunctions:Object.keys(config.functions),directoryChecks,excludedProbes,files},null,2));
