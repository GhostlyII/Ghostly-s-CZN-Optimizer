// Supplemental headless checks for the owner's selected 2026-10-25 fixes.
// Browser fixtures only: never starts helpers or writes account/game files.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import assert from 'node:assert/strict';
const root = process.cwd();
const out = path.resolve(root, '../my-data/bughunt/priority-order-review');
fs.mkdirSync(out, {recursive: true});
const server = net.createServer(); await new Promise(r => server.listen(0, '127.0.0.1', r));
const port = server.address().port; await new Promise(r => server.close(r));
const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {cwd:root, stdio:'ignore'});
const url = `http://127.0.0.1:${port}`;
let browser;
const results = [];
try {
  for(let i=0;i<120;i++){try{if((await fetch(url)).ok)break;}catch{}await new Promise(r=>setTimeout(r,500));}
  browser = await chromium.launch({channel:'msedge',headless:true});
  for(const [width,height] of [[1920,1080],[1600,900],[1080,680]]) for(const theme of ['dark', 'eye-saver']){
    const page = await browser.newPage({viewport:{width,height}});
    const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.log('PAGE ERROR',e.stack);});
    await page.goto(url);await page.getByTestId('nav-dashboard').waitFor();
    const json = fs.readFileSync(path.join(os.homedir(),'Documents/Ghostlys CZN Optimizer (Test)/CZN-Optimizer-Data/profiles/p1792880764034/data/account.json'),'utf8');
    await page.evaluate(async ({json,theme})=>{
      const a=JSON.parse(json);a.settings.theme=theme;
      const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('czno-optimizer',1);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
      await new Promise((resolve,reject)=>{const tx=db.transaction(['docs','backups'],'readwrite');tx.objectStore('docs').put(JSON.stringify(a),'account');
        for(let i=0;i<4;i++){const info={id:`fixture-${i}`,kind:'pre-import',label:'Before importing an account with a long descriptive backup name',bytes:239616,createdAt:'2026-10-24T09:30:00Z'};tx.objectStore('backups').put({info,json},info.id);}tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});db.close();
    },{json,theme});
    await page.reload();await page.getByTestId('nav-dashboard').waitFor();
    await page.getByRole('button',{name:'I understand',exact:true}).click({timeout:1500}).catch(()=>{});
    const go=async(id)=>{console.log(width,theme,'go',id);await page.getByTestId(`nav-${id}`).click();await page.waitForTimeout(300);};
    await go('characters');await page.getByRole('button',{name:'Goals',exact:true}).click();
    await page.getByTestId('roster-open').click();
    const modal=await page.getByTestId('roster-dialog').boundingBox();
    assert(Math.abs(modal.x+modal.width/2-width/2)<2,'Modal is not horizontally centered');
    await page.getByRole('button',{name:'Cancel',exact:true}).click();
    await page.evaluate(async()=>{const {useUi}=await import('/src/state/ui.ts');useUi.getState().go('character',{characterId:'adelheid'});});
    await page.getByTestId('tab-recs').click();
    const priority=page.getByTestId('substat-priority');await priority.waitFor();
    const weights=await priority.locator('.chip').evaluateAll(els=>els.map(el=>({text:el.textContent,title:el.title,children:el.childElementCount})));
    assert(weights.length>0 && weights.every(w=>w.title.startsWith('Priority weight: ') && /[0-9]/.test(w.title) && w.children===0),'Priority weights must remain on hover, not inline');
    await priority.scrollIntoViewIfNeeded();await page.screenshot({path:path.join(out,`${width}-${theme}-priorities.png`)});
    await page.getByTestId('tab-settings').click();
    const source=page.locator('.character-source').first();await source.scrollIntoViewIfNeeded();
    const sourceOverlap=await source.evaluate(el=>{const boxes=[...el.children].map(e=>e.getBoundingClientRect());return boxes.some((r,i)=>i>0 && r.top<boxes[i-1].bottom-1);});
    assert(!sourceOverlap,'Source link/date metadata overlaps');
    await page.screenshot({path:path.join(out,`${width}-${theme}-sources.png`)});
    await go('inventory');const inventory=page.getByTestId('inv-grid');await inventory.waitFor();
    const ib=await inventory.boundingBox();assert(ib.y+ib.height>=height-52,'Inventory leaves excess space above status bar');
    await go('account');await page.getByTestId('teams-for-select').selectOption('rossweisse');await page.getByTestId('teams-for-find').click();
    await page.waitForTimeout(200);
    const resultsBox=await page.getByTestId('teams-for-result').boundingBox();const control=await page.getByTestId('teams-for-find').boundingBox();
    const resultsPanel=await page.getByTestId('teams-results').boundingBox();
    const controlsPanel=await page.locator('.team-split').boundingBox();
    assert(resultsPanel.y>=controlsPanel.y+controlsPanel.height && resultsPanel.y-controlsPanel.y-controlsPanel.height<30,'Results are not directly below the controls');
    assert(Math.abs(resultsPanel.width-controlsPanel.width)<2,'Results do not use the available width');
    const cards=await page.getByTestId('teams-for-result').getByTestId('team-pick').all();
    if(cards.length>1 && width>=1600){const a=await cards[0].boundingBox(), b=await cards[1].boundingBox();assert(Math.abs(a.y-b.y)<2 && b.x>a.x,'Wide results are not side by side');}
    assert.equal(await page.getByTestId('team-name').count(),0,'Removed team title is still displayed');
    const firstTeam=await page.getByTestId('teams-for-result').getByTestId('team-pick').first().boundingBox();
    assert(firstTeam.height<280,'Team card has excessive empty space');
    const spill=await page.locator('main').evaluate(el=>el.scrollWidth-el.clientWidth);
    assert(spill<=1,`Teams spill ${spill}px beyond the page`);
    await page.screenshot({path:path.join(out,`${width}-${theme}-teams.png`)});
    await page.getByTestId('teams-for-select').selectOption('olga');
    assert.equal(await page.getByTestId('team-pick').count(),0,'Changing characters retained old results');
    await page.getByTestId('teams-for-find').click();
    await page.getByTestId('teams-reset').click();
    assert.equal(await page.getByTestId('team-pick').count(),0,'Reset results did not clear teams');
    assert.equal(await page.getByTestId('teams-for-select').inputValue(),'olga');
    await go('settings');
    assert.equal(await page.locator('.nav').evaluate(el=>el.scrollTop),0,'Sidebar retained its scroll on navigation');
    await page.evaluate(async()=>{const {useApp}=await import('/src/state/store.ts');useApp.setState({appInfo:{...useApp.getState().appInfo,dataDir:String.fromCharCode(92,92,63,92)+'C:\\Example\\CZN-Optimizer-Data'}});});
    await page.waitForTimeout(150);
    assert(!(await page.locator('main').innerText()).includes(String.fromCharCode(92,92,63,92)), 'Windows long path prefix leaked');
    assert(await page.getByRole('button',{name:'Restore',exact:true}).count()>=4,'Backup fixture missing');
    const wrap=page.locator('.backup-table-wrap');await wrap.scrollIntoViewIfNeeded();
    const restore=await page.getByRole('button',{name:'Restore',exact:true}).first().boundingBox();
    assert(restore.x+restore.width<width-20,'Backup actions run off the visible page');
    await page.screenshot({path:path.join(out,`${width}-${theme}-backups.png`)});
    // Every action remains reachable by scrolling, rather than clipped by a card.
    assert(await wrap.evaluate(el=>getComputedStyle(el).overflowX==='auto'));
    assert.deepEqual(errors,[]);
    results.push({width,height,theme,centeredModal:true,backupsAccessible:true,pathPrefixHidden:true,teamsNextToControls:true,noPageOverflow:true});
    await page.close();
  }
  for(const compact of [false,true]){
    const page=await browser.newPage({viewport:{width:compact?600:320,height:compact?50:150}});
    await page.addInitScript(({compact})=>{
      window.__TAURI_INTERNALS__={transformCallback:()=>1,unregisterCallback:()=>{},invoke:async(cmd)=>cmd==='overlay_state'?{status:'running',title:'Executioner\'s Tool',grade:'A',advice:'upgrade',chance:.82,line:'Worth upgrading for Hugo.',change:compact?null:'Crit DMG +3.3%',unknownPiece:false,compact}:1};
    },{compact});
    await page.goto(url+'/?overlay=1');await page.getByTestId('upgrade-overlay').waitFor();await page.waitForTimeout(200);
    const box=await page.getByTestId('upgrade-overlay').boundingBox();assert.equal(box.x,0);assert.equal(box.y,0);
    assert.equal(await page.locator('.overlay').count(),0,'Upgrade overlay still shares dialog class');
    await page.screenshot({path:path.join(out,`overlay-${compact?'compact':'normal'}.png`)});
    results.push({overlay:compact?'compact':'normal',isolatedStyle:true});await page.close();
  }
  fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(results,null,2)+'\n');console.log(JSON.stringify(results));
} finally {await browser?.close();vite.kill();}
