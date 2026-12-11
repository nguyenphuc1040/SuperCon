import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {writeFile,mkdir} from 'node:fs/promises';
const exec=promisify(execFile),serial=process.env.SUPERCON_ANDROID_SERIAL||'845546dc';
const adb=async(...args)=>(await exec('C:/platform-tools/adb.exe',['-s',serial,...args],{maxBuffer:12e6})).stdout;
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function xml(){await adb('shell','uiautomator','dump','/sdcard/supercon-home-test.xml');return adb('shell','cat','/sdcard/supercon-home-test.xml');}
function nodes(s){return [...s.matchAll(/<node\s+([^>]+)>/g)].map(m=>Object.fromEntries([...m[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(x=>[x[1],x[2]])));}
async function tap(n){assert.ok(n,'Expected control missing');const b=n.bounds.match(/\d+/g).map(Number);await adb('shell','input','tap',String((b[0]+b[2])>>1),String((b[1]+b[3])>>1));await pause(450);}
async function screenshot(name){const {stdout}=await exec('C:/platform-tools/adb.exe',['-s',serial,'exec-out','screencap','-p'],{encoding:'buffer',maxBuffer:12e6});await writeFile(`test-results/${name}.png`,stdout);}
await mkdir('test-results',{recursive:true});
await adb('shell','am','start','-n','app.supercon.mobile/.MainActivity');await pause(1000);
let screen=await xml();assert.match(screen,/Thiết bị của bạn/,'Unlock the phone and keep SuperCon visible before running this check');
for(let i=0;i<5&&!screen.includes('Đã cập nhật từ Tailscale');i++){await pause(1000);screen=await xml();}
const liveDiscovery=screen.includes('Đã cập nhật từ Tailscale');
if(process.env.SUPERCON_REQUIRE_LIVE==='1')assert.ok(liveDiscovery,'Live discovery did not complete');
const list=nodes(screen).filter(n=>n['content-desc']?.startsWith('Kết nối '));assert.ok(list.length>=1);assert.equal(nodes(screen).filter(n=>n.class==='android.widget.EditText').length,1,'Home should only contain search, not pairing fields');
await screenshot('phone-home-light');
await tap(nodes(screen).find(n=>n['content-desc']==='Cài đặt'));screen=await xml();await tap(nodes(screen).find(n=>n.text==='Giao diện sáng / tối'));screen=await xml();await tap(nodes(screen).find(n=>n.text==='Tối'));await pause(800);screen=await xml();assert.match(screen,/Thiết bị của bạn/);await screenshot('phone-home-dark');
await tap(nodes(screen).find(n=>n['content-desc']==='Cài đặt'));screen=await xml();await tap(nodes(screen).find(n=>n.text==='Giao diện sáng / tối'));screen=await xml();await tap(nodes(screen).find(n=>n.text==='Sáng'));await pause(800);screen=await xml();
// An app relaunch intent must return to the list without requesting an address or code.
await adb('shell','am','start','-n','app.supercon.mobile/.MainActivity');await pause(500);screen=await xml();assert.match(screen,/Thiết bị của bạn/);assert.ok(nodes(screen).some(n=>n['content-desc']?.startsWith('Kết nối ')));
await writeFile('test-results/mobile-home.json',JSON.stringify({device:serial,liveDiscovery,lightAndDark:true,deviceListOnReopen:true,connectableRows:list.length},null,2));
console.log('Physical phone: device list, light/dark themes and list-on-reopen passed.');
