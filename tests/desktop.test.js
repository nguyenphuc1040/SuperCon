import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {chromium} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';

test('native Windows shell starts host, auto-pairs, plays hardware video and cleans up on crash',{timeout:120000},async()=>{
 const child=spawn('dist/Desktop/SuperCon.Desktop.exe',[],{env:{...process.env,SUPERCON_DESKTOP_TEST:'1',WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-port=9223'},stdio:'ignore'});
 let browser,base;
 try {
  await mkdir('test-results',{recursive:true});
  let endpoint;
  for(let i=0;i<80;i++){
   if(child.exitCode!==null)throw Error(`Desktop exited ${child.exitCode}`);
   try{endpoint=await (await fetch('http://127.0.0.1:9223/json/version')).json();if(endpoint.webSocketDebuggerUrl)break;}catch{}
   await new Promise(r=>setTimeout(r,250));
  }
  assert.ok(endpoint?.webSocketDebuggerUrl,'WebView2 did not start');
  browser=await chromium.connectOverCDP(endpoint.webSocketDebuggerUrl);
  let page;
  for(let i=0;i<80;i++){
   page=browser.contexts().flatMap(c=>c.pages()).find(p=>p.url().startsWith('http://100.'));
   if(page)break;await new Promise(r=>setTimeout(r,250));
  }
  assert.ok(page,'Native host did not open');base=new URL(page.url()).origin;
  await page.waitForFunction(()=>document.querySelectorAll('.device').length>0);
  await page.screenshot({path:'test-results/native-desktop-home.png'});
  await page.getByRole('button',{name:'Điều khiển máy này'}).click();
  await page.waitForFunction(()=>document.querySelector('#video').videoWidth>0,{},{timeout:45000});
  await page.waitForFunction(()=>window.superconStats?.frames>180,{},{timeout:15000});
  assert.equal(await page.locator('#trackpad, #keyboard, [data-key]').count(),0);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollHeight<=innerHeight));
  await mkdir('test-results',{recursive:true});
  await page.screenshot({path:'test-results/native-desktop-video.png'});
  await page.locator('#fullscreen').click();
  await page.waitForFunction(()=>document.fullscreenElement!==null);
  await page.screenshot({path:'test-results/native-desktop-fullscreen.png'});
  await page.locator('#fullscreen').click();
  await page.waitForFunction(()=>document.fullscreenElement===null);
  await writeFile('test-results/native-video.json',JSON.stringify(await page.evaluate(()=>window.superconStats),null,2));
  const revoked=await page.evaluate(async()=>{
   const token=document.querySelector('#token').value;
   return (await fetch('/api/local/control',{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({disconnect:true})})).status;
  });
  assert.equal(revoked,200);
  await page.waitForFunction(()=>!document.querySelector('#home').hidden,{},{timeout:10000});
  assert.equal(await page.locator('#pair-panel').isVisible(),true,'New pairing code cannot be entered after revocation');
  const oldCodeStatus=await page.evaluate(async()=> (await fetch('/api/peers',{headers:{Authorization:`Bearer ${document.querySelector('#token').value}`}})).status);
  assert.equal(oldCodeStatus,401,'Revoked pairing code was still accepted');
 } finally {
  // Kill the UI without graceful FormClosing to verify Windows job lifetime protection.
  child.kill();if(browser)await browser.close();
  await new Promise(r=>setTimeout(r,1200));
  if(base){let reachable=true;try{await fetch(base,{signal:AbortSignal.timeout(1500)});}catch{reachable=false;}assert.equal(reachable,false,'Host survived desktop termination');}
 }
});
