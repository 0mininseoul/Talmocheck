// Writes an isolated CLI project only; never starts, links, resets or mutates a database.
import {readFile,writeFile,mkdir,copyFile,readdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const root=new URL('../../',import.meta.url);
const target=new URL('./.local-runtime/supabase/',import.meta.url);
if(process.argv.length!==2)throw new Error('No arguments accepted; this helper only prepares local configuration.');
await mkdir(new URL('migrations/',target),{recursive:true});
let config=await readFile(new URL('supabase/config.toml',root),'utf8');
config=config.replace('project_id = "hair_loss_diagnostic"','project_id = "hair-loss-fixture-isolated"').replaceAll('5632','5543').replace('inspector_port = 8083','inspector_port = 8084');
await writeFile(new URL('config.toml',target),config);
for(const name of await readdir(new URL('supabase/migrations/',root)))if(name.endsWith('.sql'))await copyFile(new URL('supabase/migrations/'+name,root),new URL('migrations/'+name,target));
await copyFile(new URL('./local-only.sql',import.meta.url),new URL('migrations/20990101000000_local_fixture_boundary.sql',target));
console.log('Prepared isolated local project: '+fileURLToPath(new URL('./.local-runtime/',import.meta.url)));
