// Actual Tauri desktop integration check on an isolated copy. No game input or native UAC prompt.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn,execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';
const exe=path.resolve(process.argv[2]??'src-tauri/target/release/czno-tauri-spike.exe');
const out=path.resolve(process.argv[3]??'spike-artifacts/desktop');fs.mkdirSync(out,{recursive:true});
const root=fs.mkdtempSync(path.join(os.tmpdir(),'czno desktop copy '));fs.mkdirSync(path.join(root,'data'));
const live=path.join(process.env.APPDATA,'CZNO Optimizer','data','account.json');
const hash=()=>fs.existsSync(live)?crypto.createHash('sha256').update(fs.readFileSync(live)).digest('hex'):null;
const before=hash();if(fs.existsSync(live))fs.copyFileSync(live,path.join(root,'data/account.json'));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const checks=[],children=[],browsers=[];let page,child,port,restartedPid=0;
const freePort=()=>new Promise(r=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>r(p));});});
async function connect(p){const until=Date.now()+45000;while(Date.now()<until){try{const b=await chromium.connectOverCDP(`http://127.0.0.1:${p}`,{timeout:700});const pg=b.contexts().flatMap(c=>c.pages()).find(p=>p.url().includes('tauri'));if(pg){browsers.push(b);await pg.locator('#boot').waitFor({state:'hidden',timeout:30000});return pg;}await b.close();}catch{}await sleep(150);}throw new Error('Tauri WebView not ready');}
async function launch(){port=await freePort();child=spawn(exe,[],{windowsHide:true,stdio:'ignore',env:{...process.env,CZNO_USER_DATA_DIR:root,CZNO_RESTART_TEST:'1',WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:`--remote-debugging-port=${port} --remote-debugging-address=127.0.0.1`}});children.push(child);page=await connect(port);page.on('pageerror',e=>checks.push({name:'page error',ok:false,detail:e.message}));}
async function call(action,payload){return page.evaluate(({action,payload})=>window.__TAURI_INTERNALS__.invoke('storage_request',{action,payload}),{action,payload});}
async function check(name,work){try{checks.push({name,ok:true,detail:await work()});console.log(`PASS ${name}`);}catch(e){checks.push({name,ok:false,detail:String(e)});console.log(`FAIL ${name}: ${e}`);throw e;}}
function assert(value,why){if(!value)throw new Error(why);}
function alive(pid){try{process.kill(pid,0);return true;}catch{return false;}}
async function close(){await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('plugin:window|close',{label:'main'})).catch(()=>{});const until=Date.now()+8000;if(restartedPid){while(alive(restartedPid)&&Date.now()<until)await sleep(50);assert(!alive(restartedPid),'restarted app did not close');}else{while(child.exitCode===null&&Date.now()<until)await sleep(50);assert(child.exitCode===0,`normal close code ${child.exitCode}`);}}
function priorities(pid){
 const ps=`$all=Get-CimInstance Win32_Process; $ids=@(${pid}); do { $new=@($all | Where-Object { $_.ParentProcessId -in $ids -and $_.ProcessId -notin $ids } | ForEach-Object { $_.ProcessId }); $ids+=$new } while($new.Count); @($ids | ForEach-Object { $p=Get-Process -Id $_ -ErrorAction SilentlyContinue; if($p){[pscustomobject]@{pid=$p.Id;name=$p.ProcessName;priority=$p.PriorityClass.ToString()}} }) | ConvertTo-Json -Compress`;
 return JSON.parse(execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',ps],{windowsHide:true,encoding:'utf8'}));
}
async function dialog(operation,filePath,cancel=false){
 const args=['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.resolve('scripts/test-tauri-dialog.ps1'),'-TargetProcessId',String(child.pid)];
 if(filePath)args.push('-FilePath',filePath);if(cancel)args.push('-Cancel');
 const helper=spawn('powershell.exe',args,{windowsHide:true,stdio:['ignore','pipe','pipe']});let output='';helper.stdout.on('data',d=>output+=d);helper.stderr.on('data',d=>output+=d);
 const completed=new Promise((resolve,reject)=>helper.on('close',code=>code===0?resolve(output.trim()):reject(new Error(output))));
 const result=page.evaluate(async({operation,png})=>{const f=window.czno.files;switch(operation){case 'saveText':return f.saveText('desktop.json','{"desktop":true}');case 'savePng':return f.savePng('export.png',png);case 'openText':return f.openText();case 'openImages':return f.openImages(true);}}, {operation,png:globalThis.dialogPng});
 // Attach rejection handlers immediately while the browser is waiting on the native dialog.
 const controlled=completed.then(async text=>{const [hwnd,w,h,x,y]=text.split(',');assert(/^\d+$/.test(hwnd),`Invalid owned dialog target: ${JSON.stringify(text)}`);const click=await page.evaluate(async({hwnd,w,h,x,y})=>{const s=window.czno.scan;const begun=await s.begin(hwnd);if(!begun.ok)throw new Error(begun.error);try{return await s.click(hwnd,+w,+h,+x,+y);}finally{await s.end();}},{hwnd,w,h,x,y});assert(click.ok&&click.result.status==='ok',`owned dialog click: ${JSON.stringify(click)}`);});
 let timer;try{const [reply]=await Promise.race([Promise.all([result,controlled]),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Owned native dialog timed out')),30000);})]);return reply;}finally{clearTimeout(timer);if(helper.exitCode===null)helper.kill();}
}
try{
 await launch();
 await check('native account and compatible backups',async()=>{
  const original=await call('load');assert(original.ok&&original.json,'copied account not loaded');
  const invalid=await call('save',{text:'{broken'});assert(!invalid.ok,'invalid save accepted');assert((await call('load')).json===original.json,'invalid save replaced account');
  const b=await call('backups.create',{kind:'manual',label:'Desktop parity check',text:original.json});assert(b.ok,'backup create failed');
  assert((await call('backups.read',{id:b.backup.id})).json===original.json,'backup content differs');
  assert((await call('backups.list')).some(x=>x.id===b.backup.id),'backup not listed');
  assert(!(await call('backups.read',{id:'../account.json'})).ok,'backup traversal accepted');
  assert((await call('backups.remove',{id:b.backup.id})).ok,'backup removal failed');
  return {inventory:JSON.parse(original.json).inventory.length,backups:'create/list/read/delete; invalid save and traversal refused'};
 });
 let png;
 await check('custom images and local logging',async()=>{
  png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=8;const x=c.getContext('2d');x.fillStyle='#4c78a8';x.fillRect(0,0,8,8);return c.toDataURL();});
  const r=await page.evaluate(async png=>{const a=window.czno;return {b:await a.background.set(png),p:await a.portraits.set('renoa',png),log:await a.app.log({kind:'desktop-test',message:'isolated preview',details:'test only'},png)};},png);
  assert(r.b.ok&&r.p.ok&&r.log.ok,'image/log write failed');assert(fs.existsSync(path.join(root,'data','logs',r.log.picture)),'snapshot not written');
  const bad=await page.evaluate(()=>window.czno.background.set('bad'));assert(!bad.ok,'invalid image accepted');
  return r;
 });
 await check('actual native dialogs: JSON, PNG, multiple images and cancellation',async()=>{
  globalThis.dialogPng=png;
  const text=path.join(root,'dialog.json'),picture=path.join(root,'dialog.png'),picture2=path.join(root,'dialog2.png');
  assert(!(await dialog('saveText',text)).canceled,'JSON save canceled');assert(fs.readFileSync(text,'utf8')==='{"desktop":true}','JSON export changed');
  assert(!(await dialog('savePng',picture)).canceled,'PNG save canceled');assert(fs.readFileSync(picture).equals(Buffer.from(png.split(',')[1],'base64')),'PNG bytes changed');
  const opened=await dialog('openText',text);assert(!opened.canceled&&opened.text==='{"desktop":true}','JSON open differs');
  fs.copyFileSync(picture,picture2);const images=await dialog('openImages',`"${picture}" "${picture2}"`);assert(!images.canceled&&images.files.length===2,'multiple image selection failed');
  assert((await dialog('openText',null,true)).canceled,'native dialog cancellation failed');return 'save/read JSON; PNG bytes; two images; Cancel';
 });
 await check('registered session and real WebView process priority',async()=>{
  const pid=child.pid;const initial=priorities(pid);
  const handles=await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('app_own_windows'));assert(handles.length===1,'own window list wrong');
  const no=await page.evaluate(()=>window.czno.scan.click('0',1600,1200,100,100));assert(no.ok&&no.result.status==='no-scan','unguarded input');
  const begin=await page.evaluate(h=>window.czno.scan.begin(h),handles[0]);assert(begin.ok,'begin failed');
  const lowered=priorities(pid);assert(lowered.some(p=>p.name.toLowerCase().includes('webview2')),`no actual WebView2 child: ${JSON.stringify(lowered)}`);assert(lowered.every(p=>p.priority==='BelowNormal'),`priority not lowered for app and children: ${JSON.stringify(lowered)}`);
  assert((await page.evaluate(()=>window.czno.scan.end())).ok,'end failed');
  const restored=priorities(pid);for(const p of initial){const after=restored.find(a=>a.pid===p.pid);if(after)assert(after.priority===p.priority,`priority not restored for ${p.name}`);}
  return {initial,lowered,restored,inputSent:false};
 });
 await check('single instance per isolated account',async()=>{
  const other=spawn(exe,[],{windowsHide:true,stdio:'ignore',env:{...process.env,CZNO_USER_DATA_DIR:root}});children.push(other);
  const until=Date.now()+6000;while(other.exitCode===null&&Date.now()<until)await sleep(50);
  assert(other.exitCode===0,'second instance did not exit');assert(child.exitCode===null,'original instance exited');return 'second launch exits, original remains';
 });
 await check('immediate close flushes pending UI edit',async()=>{
  await page.locator('[data-testid=nav-settings]').click();
  const current=await page.locator('[data-testid=accent-violet]').getAttribute('aria-checked');
  const selected=current==='true'?'accent-azure':'accent-violet';
  fs.writeFileSync(path.join(out,'chosen-accent.txt'),selected);
  await page.locator(`[data-testid=${selected}]`).click();await close();
  await launch();await page.locator('[data-testid=nav-settings]').click();
  assert(await page.locator(`[data-testid=${selected}]`).getAttribute('aria-checked')==='true','pending preference was lost on close');
  return {selected,waitBeforeCloseMs:0};
 });
 await check('image reload and removal',async()=>{
  const saved=await page.evaluate(async()=>({background:await window.czno.background.get(),portraits:await window.czno.portraits.list()}));
  assert(saved.background===png&&saved.portraits.renoa===png,'custom images lost after restart');
  await page.evaluate(async()=>{await window.czno.background.remove();await window.czno.portraits.remove('renoa');});
  const gone=await page.evaluate(async()=>({b:await window.czno.background.get(),p:await window.czno.portraits.list()}));assert(gone.b===null&&!gone.p.renoa,'custom image removal failed');return 'persist/reload/remove';
 });
 await check('restart handoff with isolated non-elevated test child',async()=>{
  const previous=child.pid;
  await page.evaluate(()=>window.czno.scan.restartAsAdmin()).catch(()=>{});
  const until=Date.now()+30000;
  while(Date.now()<until){try{const state=JSON.parse(fs.readFileSync(path.join(root,'.instance.json'),'utf8'));if(state.pid!==previous&&child.exitCode!==null){restartedPid=state.pid;break;}}catch{}await sleep(100);}
  assert(restartedPid,'restart child did not acquire the same account after parent exit');
  page=await connect(port);const info=await page.evaluate(()=>window.czno.app.info());
  assert(info.dataDir.replace(/^\\\\\?\\/,'').toLowerCase()===path.join(root,'data').toLowerCase(),'restart changed data root');
  return {previousPid:previous,newPid:restartedPid,sameAccount:true,uac:'not exercised; non-elevated handoff test'};
 });
 await check('packaged docs and metadata',async()=>{
  const info=await page.evaluate(()=>window.czno.app.info());
  assert(info.runtime==='tauri'&&typeof info.portable==='boolean'&&info.cpuThreads>0&&info.totalMemGB>0,'AppInfo missing hardware/runtime');
  const docs=path.join(path.dirname(exe),'docs');assert(fs.existsSync(path.join(docs,'USER_GUIDE.md')),'packaged documentation missing');
  return info;
 });
 await page.screenshot({path:path.join(out,'settings.png')});
 await close();
}catch(error){checks.push({name:'run completed',ok:false,detail:String(error)});process.exitCode=1;}
finally{
 await page?.evaluate(async()=>{await window.czno.scan.end();await window.__TAURI_INTERNALS__.invoke('scan_shutdown');await window.__TAURI_INTERNALS__.invoke('plugin:window|close',{label:'main'});}).catch(()=>{});
 await sleep(500);
 if(restartedPid&&alive(restartedPid)){await page?.evaluate(()=>window.__TAURI_INTERNALS__.invoke('plugin:window|close',{label:'main'})).catch(()=>{});await sleep(1000);if(alive(restartedPid))process.kill(restartedPid);}
 for(const b of browsers)await b.close().catch(()=>{});for(const p of children)if(p.exitCode===null)p.kill();
 const report={ok:checks.every(c=>c.ok),exe,root,checks,originalAccountUnchanged:before===hash(),originalAccountHash:before};
 if(!report.originalAccountUnchanged)process.exitCode=1;
 fs.writeFileSync(path.join(out,'desktop-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({ok:report.ok,originalAccountUnchanged:report.originalAccountUnchanged,report:path.join(out,'desktop-report.json')},null,2));
}
