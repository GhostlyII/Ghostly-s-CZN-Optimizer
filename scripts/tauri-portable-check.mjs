// Verify the actual portable opt-in folder, without touching the default preview or Electron account.
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import crypto from 'node:crypto';import {spawn} from 'node:child_process';
const exe=path.resolve(process.argv[2]);const out=path.resolve(process.argv[3]??'spike-artifacts/portable-path');fs.mkdirSync(out,{recursive:true});
if(!exe.toLowerCase().startsWith(path.resolve(os.tmpdir()).toLowerCase()+path.sep))throw new Error('Use a portable extracted into a temporary test directory.');
const root=path.join(path.dirname(exe),'CZNO-Optimizer-Data');fs.mkdirSync(path.join(root,'data'),{recursive:true});
const live=path.join(process.env.APPDATA,'CZNO Optimizer','data/account.json');const hash=()=>crypto.createHash('sha256').update(fs.readFileSync(live)).digest('hex');const before=hash();
fs.copyFileSync(live,path.join(root,'data/account.json'));const report=path.join(out,'portable-path-report.json');
const env={...process.env,CZNO_SPIKE_REPORT:report,CZNO_SPIKE_AUTOCLOSE:'1'};delete env.CZNO_USER_DATA_DIR;delete env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS;
const child=spawn(exe,[],{windowsHide:true,stdio:'ignore',env});const until=Date.now()+45000;
try{
 while(!fs.existsSync(report)&&Date.now()<until&&child.exitCode===null)await new Promise(r=>setTimeout(r,100));
 if(!fs.existsSync(report))throw new Error('Portable opt-in check did not report');
 const result=JSON.parse(fs.readFileSync(report,'utf8'));const info=result.checks.find(c=>c.name==='isolated native account').detail.info;
 const expected=path.join(root,'data').toLowerCase();const actual=info.dataDir.replace(/^\\\\\?\\/,'').toLowerCase();
 result.portablePath={root,expected,actual,portable:info.portable,originalAccountUnchanged:before===hash()};
 fs.writeFileSync(report,JSON.stringify(result,null,2));
 if(!result.ok||actual!==expected||!info.portable||!result.portablePath.originalAccountUnchanged)throw new Error('Portable path/isolated account verification failed');
 console.log(JSON.stringify({ok:true,path:actual,portable:info.portable,originalAccountUnchanged:true},null,2));
}finally{if(child.exitCode===null){await new Promise(r=>setTimeout(r,500));if(child.exitCode===null)child.kill();}}
