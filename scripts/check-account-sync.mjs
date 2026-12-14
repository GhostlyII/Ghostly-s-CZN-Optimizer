// Real mitmproxy (WinDivert-free engine) TLS/WebSocket capture against localhost fixtures only. No trusted-root or real hosts edits.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import tls from 'node:tls';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
const out=path.resolve(process.argv[2]??'spike-artifacts/account-sync');fs.mkdirSync(out,{recursive:true});
const root=fs.mkdtempSync(path.join(os.tmpdir(),'ghostly sync network '));
const checks=[],children=[];let server,client;const sockets=[];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function assert(v,m){if(!v)throw new Error(m);}
async function wait(fn,ms=20000){const until=Date.now()+ms;while(Date.now()<until){if(await fn())return;await sleep(100);}throw new Error('Fixture wait timed out');}
const port=()=>new Promise(r=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>r(p));});});
const control=path.resolve('account-sync/control.ps1');
function args(action){return ['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',control,'-Root',root,'-Action',action];}
function ps(action,extra=[]){return execFileSync('powershell.exe',[...args(action),...extra],{windowsHide:true,encoding:'utf8',env:{...process.env,GHOSTLY_SYNC_TEST:'1'}}).trim();}
const hosts=path.join(root,'fixture-hosts');const original=Buffer.from('# preserved comment \xe9\r\n127.0.0.1 unrelated.example\r\n','latin1');
const trustHash=()=>crypto.createHash('sha256').update(execFileSync('powershell.exe',['-NoProfile','-Command',"@(Get-ChildItem Cert:\\CurrentUser\\Root,Cert:\\LocalMachine\\Root | ForEach-Object Thumbprint | Sort-Object) -join ','"],{windowsHide:true})).digest('hex');
const before=trustHash();
try{
 fs.mkdirSync(path.join(root,'engine'));fs.writeFileSync(hosts,original);
 for(const name of ['account_addon.py','init_ca.py','zstd_dictionary.bin'])fs.copyFileSync(path.resolve('account-sync',name),path.join(root,name));
 // The WinDivert-free engine (2026-10-24): installed by control.ps1 from its checksum-pinned manifest.
 fs.cpSync(path.resolve('account-sync','engine-files'),path.join(root,'engine-files'),{recursive:true});ps('Install');assert(fs.existsSync(path.join(root,'engine-py','python','python.exe'))&&!fs.existsSync(path.join(root,'engine','mitmdump.exe')),'Engine install failed');checks.push({name:'WinDivert-free engine installed from checksum-pinned downloads; old engine removed',ok:true});
 ps('Generate');const status=JSON.parse(ps('Status'));assert(status.engine&&!status.trusted&&status.thumbprint,'Isolated CA initialization failed');checks.push({name:'Private CA initialized with no trust installation',ok:true,thumbprint:status.thumbprint});
 const openssl='C:/Program Files/Git/usr/bin/openssl.exe';
 execFileSync(openssl,['req','-x509','-newkey','rsa:2048','-nodes','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost','-keyout',path.join(root,'fixture-key.pem'),'-out',path.join(root,'fixture-cert.pem'),'-days','1'],{windowsHide:true,stdio:'ignore'});
 const payload=[{res:'ok',user:{id:123,auth_id:'DO-NOT-SAVE'},piece_items:[{id:900001,res_id:3314009,level:5,lock:false,char_res_id:1041,stat_list:[{stat:'S_ATK_INC_ADD_OUT',slot:0,type:0,value:22},{stat:'S_CRI_INC_ADD',slot:1,type:1,value:2},{stat:'S_CRI_INC_ADD',slot:1,type:3,value:2},{stat:'S_CRI_DMG_RATE_INC_ADD',slot:2,type:1,value:4},{stat:'S_CRI_DMG_RATE_INC_ADD',slot:2,type:3,value:4},{stat:'S_CRI_DMG_RATE_INC_ADD',slot:2,type:3,value:4},{stat:'S_ATK_INC_RATE_OUT',slot:3,type:1,value:1.3},{stat:'S_HP_INC_ADD_OUT',slot:4,type:2,value:12},{stat:'S_HP_INC_ADD_OUT',slot:4,type:3,value:12}]}],characters:[{res_id:1041,potential_node_ids:'[]',friendship_exp:0,exp:0,ascend:0,limit_break:0,partner_id:0}]}];
 server=tls.createServer({key:fs.readFileSync(path.join(root,'fixture-key.pem')),cert:fs.readFileSync(path.join(root,'fixture-cert.pem'))},socket=>{
  sockets.push(socket);socket.on('error',()=>{});let pending='';socket.on('data',buf=>{pending+=buf.toString();if(!pending.includes('\r\n\r\n'))return;socket.removeAllListeners('data');const key=/Sec-WebSocket-Key: (.*)\r\n/i.exec(pending)?.[1];if(!key)return;const accept=crypto.createHash('sha1').update(key+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);const body=Buffer.from(JSON.stringify(payload));const header=Buffer.alloc(4);header[0]=0x81;header[1]=126;header.writeUInt16BE(body.length,2);socket.write(Buffer.concat([header,body]));});
 });server.on('tlsClientError',()=>{});await new Promise(r=>server.listen(0,'127.0.0.1',r));const upstream=server.address().port;
 const run=async(parent)=>{const listen=await port();const c=spawn('powershell.exe',[...args('Run'),'-ParentId',String(parent),'-TestHosts',hosts,'-TestUpstreamPort',String(upstream),'-TestListenPort',String(listen)],{windowsHide:true,env:{...process.env,GHOSTLY_SYNC_TEST:'1'},stdio:['pipe','pipe','pipe']});children.push(c);let log='';c.stdout.on('data',d=>log+=d);c.stderr.on('data',d=>log+=d);c.on('close',()=>fs.writeFileSync(path.join(out,`controller-${c.pid}.log`),log));await wait(()=>{if(c.exitCode!==null)throw new Error('Controller: '+log);return fs.existsSync(path.join(root,'running.json'));},30000);return {c,listen};};
 const first=await run(process.pid);
 client=tls.connect({host:'127.0.0.1',port:first.listen,servername:'localhost',ca:fs.readFileSync(path.join(root,'ca/mitmproxy-ca-cert.pem'))});client.on('error',e=>checks.push({name:'TLS client error',ok:false,error:String(e)}));await new Promise((r,j)=>{client.once('secureConnect',r);client.once('error',j);});client.write('GET /account HTTP/1.1\r\nHost: localhost\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n');
 await wait(()=>fs.existsSync(path.join(root,'session/snapshot.json')));const snapshot=JSON.parse(fs.readFileSync(path.join(root,'session/snapshot.json')));assert(snapshot.account_sync.account==='123'&&snapshot.inventory.piece_items.length===1,'Wrong snapshot');assert(!JSON.stringify(snapshot).includes('DO-NOT-SAVE'),'Authentication leaked');checks.push({name:'Real TLS/WebSocket proxy produced compatible account snapshot',ok:true,snapshot});
 client.destroy();first.c.stdin.end('stop\n');await wait(()=>first.c.exitCode!==null);assert(first.c.exitCode===0,'Normal stop failed');assert(fs.readFileSync(hosts).equals(original),'Hosts fixture changed after stop');checks.push({name:'Normal stop restores exact unrelated hosts bytes',ok:true});
 const parent=spawn('powershell.exe',['-NoProfile','-Command','Start-Sleep -Seconds 60'],{windowsHide:true,stdio:'ignore'});children.push(parent);const second=await run(parent.pid);parent.kill();await wait(()=>second.c.exitCode!==null);assert(fs.readFileSync(hosts).equals(original),'Parent-death cleanup failed');checks.push({name:'Application death watchdog stops proxy and restores routing',ok:true});
 const third=await run(process.pid);third.c.kill();await wait(()=>third.c.exitCode!==null||third.c.signalCode!==null);await sleep(500);ps('Recover',['-TestHosts',hosts]);assert(fs.readFileSync(hosts).equals(original),'Interrupted routing recovery failed');checks.push({name:'Controller death kills engine job; interrupted routing repaired',ok:true});
 const dummy=new net.Socket();let closed=false;dummy.on('error',()=>closed=true);dummy.connect(third.listen,'127.0.0.1');await wait(()=>closed,5000);dummy.destroy();
 assert(before===trustHash(),'Windows trusted certificate store changed');checks.push({name:'CurrentUser and LocalMachine trusted roots unchanged',ok:true});
}catch(e){checks.push({name:'Failure',ok:false,error:String(e)});console.error(e);process.exitCode=1;}
finally{client?.destroy();sockets.forEach(s=>s.destroy());if(server)server.close();for(const c of children)if(c.exitCode===null)c.kill();fs.writeFileSync(path.join(out,'sync-network-report.json'),JSON.stringify({root,checks,ok:checks.every(c=>c.ok)},null,2));console.log(JSON.stringify({root,checks:checks.map(c=>({name:c.name,ok:c.ok}))},null,2));}
