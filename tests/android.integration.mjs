import assert from 'node:assert/strict';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdir,writeFile} from 'node:fs/promises';
const exec=promisify(execFile),serial=process.env.SUPERCON_ANDROID_SERIAL||'emulator-5554';
const adb=async(...args)=>(await exec('C:/platform-tools/adb.exe',['-s',serial,...args],{maxBuffer:12e6})).stdout;
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const shot=async name=>{const {stdout}=await exec('C:/platform-tools/adb.exe',['-s',serial,'exec-out','screencap','-p'],{encoding:'buffer',maxBuffer:12e6});await writeFile(`test-results/${name}.png`,stdout);};
async function xml(){await adb('shell','uiautomator','dump','/sdcard/supercon-test.xml');return adb('shell','cat','/sdcard/supercon-test.xml');}
function nodes(s){return [...s.matchAll(/<node\s+([^>]+)>/g)].map(m=>Object.fromEntries([...m[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(x=>[x[1],x[2]])));}
async function tap(n){assert.ok(n,'Control not found');const b=n.bounds.match(/\d+/g).map(Number);await adb('shell','input','tap',String((b[0]+b[2])>>1),String((b[1]+b[3])>>1));}
const host=spawn('dist/SuperCon.exe',[],{stdio:['ignore','pipe','pipe']});let output='',base;
try {
 const ready=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Host startup timeout')),15000);host.on('error',reject);host.on('exit',c=>reject(Error(`Host exit ${c}`)));host.stdout.on('data',d=>{output+=d;const u=output.match(/http:\/\/[\d.]+:9876/);if(u){clearTimeout(timer);resolve({url:u[0]});}});});base=ready.url;
 await mkdir('test-results',{recursive:true});
 await adb('shell','am','force-stop','app.supercon.mobile');
 await adb('shell','pm','clear','app.supercon.mobile');
 await adb('shell','wm','user-rotation','lock','0');
 await adb('shell','am','start','-n','app.supercon.mobile/.MainActivity');await delay(1800);
 let home=await xml();assert.equal(nodes(home).filter(n=>n.class==='android.widget.EditText').length,1);
 await tap(nodes(home).find(n=>n['content-desc']==='Thêm máy tính'));await delay(500);
 let fields=nodes(await xml()).filter(n=>n.class==='android.widget.EditText');assert.equal(fields.length,1);
 await tap(fields[0]);await adb('shell','input','text',base.replace('http://','').replace(':9876',''));
 await adb('shell','input','keyevent','4');await delay(300);
 await tap(nodes(await xml()).find(n=>n.text==='Lưu'));
 let peerRow;for(let i=0;i<10;i++){await delay(800);peerRow=nodes(await xml()).find(n=>n['content-desc']?.startsWith('Kết nối '));if(peerRow)break;}
 await shot('android-pairing');await tap(peerRow);
 let screen='';for(let i=0;i<8;i++){await delay(2500);screen=await xml();if(nodes(screen).some(n=>parseInt(n.text.match(/^(\d+) fps/)?.[1]||'0')>=5))break;if(screen.includes('Phiên điều khiển đã dừng'))throw Error(nodes(screen).map(n=>n.text).filter(Boolean).join('\n'));}
 await writeFile('test-results/android-portrait.xml',screen);
 assert.ok(nodes(screen).some(n=>parseInt(n.text.match(/^(\d+) fps/)?.[1]||'0')>=5),'Native Android did not decode continuous video');
 await shot('android-portrait');
 await adb('shell','wm','user-rotation','lock','1');await delay(1800);await shot('android-landscape');const rotated=await xml();assert.match(rotated,/Bàn rê chuột từ xa/);
 const status=nodes(rotated).find(n=>/\d+ fps/.test(n.text));await writeFile('test-results/android-video.json',JSON.stringify({decoderStats:status?.text,device:serial},null,2));
 await tap(nodes(rotated).find(n=>n.text==='Toàn màn'));await delay(500);await shot('android-fullscreen');
 await adb('shell','input','keyevent','3');await delay(1200);
 // Backgrounding the APK must release the host's exclusive session.
 let result;for(let i=0;i<8;i++){
  result=await new Promise((resolve,reject)=>{const s=new WebSocket(base.replace('http:','ws:')+'/ws');const timer=setTimeout(()=>reject(Error('Exclusive session not released')),8000);s.onopen=()=>s.send(JSON.stringify({transport:'jpeg'}));s.onmessage=e=>{clearTimeout(timer);resolve(JSON.parse(e.data));s.close();};});
  if(result.ready)break;await delay(800);
 }
 assert.equal(result.ready,true,`Android kept control after backgrounding: ${JSON.stringify(result)}`);
 console.log('Android native video, portrait/landscape/fullscreen and background disconnect passed.');
}catch(e){await shot('android-error').catch(()=>{});throw e;}
finally{await adb('shell','am','force-stop','app.supercon.mobile').catch(()=>{});host.kill();}

