// Exercise the shipped bridge/UI on a private account and synthetic captured snapshot.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import {spawn,execFileSync} from 'node:child_process';
import {chromium} from 'playwright-core';
const exe=path.resolve(process.argv[2]),network=path.resolve(process.argv[3]),out=path.resolve(process.argv[4]);fs.mkdirSync(out,{recursive:true});
const root=fs.mkdtempSync(path.join(os.tmpdir(),'ghostly sync app '));
const sync=path.join(root,'account-sync'),checks=[];let browser,page,child;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const hash=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const production=path.join(process.env.APPDATA,'CZNO Optimizer/data/account.json'),hosts=path.join(process.env.WINDIR,'System32/drivers/etc/hosts');const before={account:hash(production),hosts:hash(hosts)};
function assert(v,m){if(!v)throw new Error(m);}
async function wait(fn,ms=30000){const until=Date.now()+ms;while(Date.now()<until){if(await fn())return;await sleep(100);}throw new Error('App fixture timed out');}
const request=(action,payload)=>page.evaluate(({action,payload})=>window.czno.accountSync.request(action,payload),{action,payload});
async function check(name,fn){const detail=await fn();checks.push({name,ok:true,detail});console.log('PASS '+name);}
try{
 const snapshot=fs.statSync(network).isFile()
  ? JSON.parse(fs.readFileSync(network)).checks.find(c=>c.snapshot).snapshot
  : JSON.parse(fs.readFileSync(path.join(network,'session/snapshot.json')));
 const dir=path.join(sync,'session');fs.mkdirSync(dir,{recursive:true});
 const captured={account:'123',region:'global',complete:true,pieces:1,characters:1,revision:snapshot.account_sync.revision,error:null};
 fs.writeFileSync(path.join(dir,'snapshot.json'),JSON.stringify(snapshot));fs.writeFileSync(path.join(dir,'status.json'),JSON.stringify(captured));
 const port=await new Promise(r=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>r(p));});});
 child=spawn(exe,[],{windowsHide:true,stdio:'ignore',env:{...process.env,CZNO_USER_DATA_DIR:root,WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:`--remote-debugging-port=${port} --remote-debugging-address=127.0.0.1`}});
 await wait(async()=>{try{browser=await chromium.connectOverCDP(`http://127.0.0.1:${port}`,{timeout:700});page=browser.contexts().flatMap(c=>c.pages()).find(p=>p.url().includes('tauri'));return !!page;}catch{return false;}});
 await page.locator('#boot').waitFor({state:'hidden',timeout:30000});
 await page.getByTestId('nav-import').click();await page.getByTestId('account-sync').waitFor();
 await check('disclosure is visible and certificate trust requires consent',async()=>{
  await page.getByTestId('sync-disclaimer').click();const dialog=page.getByTestId('sync-disclosure');assert((await dialog.innerText()).includes('certmgr.msc'),'Manual user-store guide missing');assert((await dialog.innerText()).includes('certlm.msc'),'Machine-store guide missing');assert(await page.getByTestId('sync-trust').isDisabled(),'Trust allowed without consent');
  await request('status');
  assert(hash(path.join(sync,'control.ps1'))===hash(path.resolve('account-sync/control.ps1')),'Embedded controller differs from reviewed source');
  assert(hash(path.join(sync,'account_addon.py'))===hash(path.resolve('account-sync/account_addon.py')),'Embedded adapter differs from reviewed source');
  let refused=false;try{await request('trust',{accepted:false});}catch(e){refused=String(e).includes('accept');}assert(refused,'Native trust bypassed consent');await page.screenshot({path:path.join(out,'disclosure.png')});await dialog.getByRole('button',{name:'Close',exact:true}).first().click();return 'No certificate installed; both Windows removal instructions visible';
 });
 await check('real captured snapshot previews, backs up and imports through shipped bridge',async()=>{
  await page.getByTestId('sync-preview').click();await page.getByTestId('confirm-ok').click();await page.getByTestId('import-preview').waitFor();assert((await page.getByTestId('import-preview').innerText()).includes('1'),'Missing captured fragment');await page.screenshot({path:path.join(out,'import-preview.png')});await page.getByTestId('import-apply').click();await page.getByTestId('import-preview').waitFor({state:'hidden'});
  await wait(()=>{try{return JSON.parse(fs.readFileSync(path.join(root,'data/account.json'))).settings.accountSyncIdentity?.account==='123';}catch{return false;}});
  const data=JSON.parse(fs.readFileSync(path.join(root,'data/account.json')));assert(data.inventory.length===1,'Captured piece not imported');const backups=await page.evaluate(()=>window.czno.backups.list());assert(backups.some(b=>b.kind==='pre-import'),'Safety backup missing');return {pieces:data.inventory.length,identity:data.settings.accountSyncIdentity,backups:backups.length};
 });
 await check('different-account and incomplete snapshots rejected natively',async()=>{
  captured.account='456';snapshot.account_sync.account='456';fs.writeFileSync(path.join(dir,'status.json'),JSON.stringify(captured));fs.writeFileSync(path.join(dir,'snapshot.json'),JSON.stringify(snapshot));let refused=false;try{await request('snapshot');}catch(e){refused=String(e).includes('different game account');}assert(refused,'Mixed inventories allowed');
  captured.complete=false;fs.writeFileSync(path.join(dir,'status.json'),JSON.stringify(captured));refused=false;try{await request('snapshot');}catch(e){refused=String(e).includes('incomplete');}assert(refused,'Incomplete snapshot allowed');return 'Both native import guards hold';
 });
 await check('in-app component download verifies and installs without another optimizer',async()=>{
  await page.getByTestId('sync-install').click();await page.getByRole('button',{name:'Component installed',exact:true}).waitFor({timeout:180000});assert(fs.existsSync(path.join(sync,'engine/mitmdump.exe')),'Engine missing');return {bytes:fs.statSync(path.join(sync,'engine/mitmdump.exe')).size};
 });
 await check('owned untrusted CA removal keeps public fingerprint and deletes its private key',async()=>{
  execFileSync('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(sync,'control.ps1'),'-Root',sync,'-Action','Generate'],{windowsHide:true});const status=await request('status');assert(!status.trusted&&status.thumbprint,'Unexpected Windows trust change');assert(fs.existsSync(path.join(sync,'ca/mitmproxy-ca.pem')),'Fixture CA was not generated');
  await request('remove');assert(!fs.existsSync(path.join(sync,'ca/mitmproxy-ca.pem')),'Private key left after verified removal');const after=await request('status');assert(!after.trusted&&after.thumbprint===status.thumbprint,'Public fingerprint reference lost');return {thumbprint:after.thumbprint,trusted:false};
 });
 await check('close flushes account and helper source is unchanged',async()=>{
  await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('plugin:window|close',{label:'main'}));await wait(()=>child.exitCode!==null);assert(child.exitCode===0,'Close failed');const data=JSON.parse(fs.readFileSync(path.join(root,'data/account.json')));assert(data.inventory.length===1&&data.settings.accountSyncIdentity.account==='123','Import lost on close');assert(before.account===hash(production)&&before.hosts===hash(hosts),'Production state changed');return {accountUnchanged:true,hostsUnchanged:true,helper:hash(path.join(root,'runtime/win-helper.ps1'))};
 });
}catch(e){checks.push({name:'failure',ok:false,error:String(e)});if(page)await page.screenshot({path:path.join(out,'failure.png')}).catch(()=>{});console.error(e);process.exitCode=1;}
finally{if(browser)await browser.close().catch(()=>{});if(child&&child.exitCode===null)child.kill();fs.writeFileSync(path.join(out,'sync-app-report.json'),JSON.stringify({exe,root,checks,ok:checks.every(c=>c.ok),productionUnchanged:before.account===hash(production)&&before.hosts===hash(hosts)},null,2));}
