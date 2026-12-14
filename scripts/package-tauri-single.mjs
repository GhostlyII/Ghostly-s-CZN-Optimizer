// One-file portable: the exe carries the app, OCR, window helper and docs (no installer, nothing to extract).
// Copies only the built exe; never account, cache or WebView data.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readRecord, recordBuild } from './artifact-record.mjs';
import { retainArtifacts } from './cleanup-project.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const version=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).version;
const releases=path.join(root,'release-tauri');
fs.mkdirSync(releases,{recursive:true});
const before=readRecord(releases);
const out=path.join(releases,version);
fs.mkdirSync(out,{recursive:true});
const portable=path.join(out,`Ghostlys-CZN-Optimizer-${version}.exe`);
const profile=process.argv.includes('--test-profile')?'test-build':'release';
fs.copyFileSync(path.join(root,'src-tauri','target',profile,'ghostly-czn-optimizer.exe'),portable);
// SHA-256 next to the exe, so downloads can be checked (the exe is not code-signed).
const sha256=crypto.createHash('sha256').update(fs.readFileSync(portable)).digest('hex').toUpperCase();
fs.writeFileSync(`${portable}.sha256`,`${sha256}  ${path.basename(portable)}
`);
console.log(JSON.stringify({portable,bytes:fs.statSync(portable).size,sha256},null,2));

// The pointer records successful build order, including a future public 1.0 after internal 5.x.
const record=recordBuild(releases,version,process.env.CZNO_RELEASE==='1'?'release':'test',before);
if(record.previous){
  try{console.log(JSON.stringify({retention:retainArtifacts(root)},null,2));}
  catch(error){console.warn(`Build is ready; artifact cleanup deferred: ${error.message}`);}
}
