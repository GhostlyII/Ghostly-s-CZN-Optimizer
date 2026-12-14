// Launch only the feasibility executable, with a private account copy and local CDP endpoint.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const exe = path.resolve(process.argv[2] ?? path.join(root,'src-tauri/target/release/czno-tauri-spike.exe'));
const out = path.resolve(process.argv[3] ?? path.join(root,'spike-artifacts'));
fs.mkdirSync(out,{recursive:true});
const isolated = fs.mkdtempSync(path.join(os.tmpdir(),'czno-tauri-shell-'));
fs.mkdirSync(path.join(isolated,'data'));
const live = path.join(process.env.APPDATA,'CZNO Optimizer','data','account.json');
const hash = () => fs.existsSync(live) ? crypto.createHash('sha256').update(fs.readFileSync(live)).digest('hex') : null;
const before = hash();
if(fs.existsSync(live))fs.copyFileSync(live,path.join(isolated,'data/account.json'));
const reportFile = path.join(isolated,'report.json');
const port = await new Promise(resolve=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const n=s.address().port;s.close(()=>resolve(n));});});
const started = performance.now();
const child=spawn(exe,[],{windowsHide:true,env:{...process.env,CZNO_USER_DATA_DIR:isolated,CZNO_SPIKE_REPORT:reportFile,WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:`--remote-debugging-port=${port} --remote-debugging-address=127.0.0.1`},stdio:['ignore','pipe','pipe']});
let output=''; child.stdout.on('data',d=>{output+=d;});child.stderr.on('data',d=>{output+=d;});
child.on('error',e=>{output+=e.stack;});
let browser;
let page;
const errors=[];
try {
  const deadline=Date.now()+90000;
  while(Date.now()<deadline){
    try { browser=await chromium.connectOverCDP(`http://127.0.0.1:${port}`,{timeout:1000});break; } catch {}
    if(child.exitCode!==null)throw new Error(`Exited before CDP: ${child.exitCode}\n${output}`);
    await new Promise(r=>setTimeout(r,200));
  }
  if(!browser)throw new Error(`CDP not available\n${output}`);
  const pages=browser.contexts().flatMap(c=>c.pages());
  page=pages.find(p=>p.url().includes('tauri'))??pages[0];
  if(!page)throw new Error('No WebView page');
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  while(!fs.existsSync(reportFile)&&Date.now()<deadline)await new Promise(r=>setTimeout(r,200));
  if(!fs.existsSync(reportFile)) {
    await page.screenshot({path:path.join(out,'failure.png')}).catch(()=>{});
    throw new Error(`No feasibility report; ${await page.locator('body').innerText()}\n${errors.join('\n')}\n${output}`);
  }
  const report=JSON.parse(fs.readFileSync(reportFile,'utf8'));
  await page.locator('#boot').waitFor({state:'hidden',timeout:15000});
  await page.screenshot({path:path.join(out,'dashboard.png')});
  for(const n of ['characters','inventory','optimizer']){
    await page.locator(`[data-testid=nav-${n}]`).click();
    await page.waitForTimeout(200);
    await page.screenshot({path:path.join(out,`${n}.png`)});
  }
  report.capture={exe,isolated,elapsedMs:performance.now()-started,errors,originalAccountUnchanged:before===hash(),originalAccountHash:before};
  fs.writeFileSync(path.join(out,'shell-report.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify(report,null,2));
  if(!report.ok||errors.length||!report.capture.originalAccountUnchanged)process.exitCode=1;
} finally {
  if(page)await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('scan_shutdown')).catch(()=>{});
  if(browser)await browser.close();
  if(child.exitCode===null)child.kill();
  fs.writeFileSync(path.join(out,'process.log'),output);
}
