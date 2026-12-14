import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {request} from 'node:http';
import {chromium} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';

test('GPU/CPU WebRTC, authentication, discovery, reconnect and JPEG fallback', {timeout:180000}, async()=>{
 const child=spawn('dist/SuperCon.exe',[],{stdio:['ignore','pipe','pipe']});
 let output='';
 try {
  const {base,token}=await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(Error('Host startup timeout')),15000);
   child.on('error',reject);child.on('exit',code=>{clearTimeout(timer);reject(Error(`Host exited ${code}`));});
   child.stdout.on('data',d=>{output+=d;const address=output.match(/http:\/\/[\d.]+:9876/),secret=output.match(/: ([a-f0-9]{32})/);if(address&&secret){clearTimeout(timer);resolve({base:address[0],token:secret[1]});}});
  });
  let response;for(let i=0;i<30;i++){try{response=await fetch(base+'/api/peers');break;}catch{await new Promise(r=>setTimeout(r,100));}}
  assert.equal(response.status,200);
  assert.equal((await fetch(base+'/api/check',{method:'POST'})).status,204);
  assert.equal((await fetch(base+'/api/check',{method:'POST',headers:{Origin:'https://example.com'}})).status,403);
  assert.equal(await new Promise((resolve,reject)=>{const req=request(base+'/api/check',{method:'POST',headers:{Host:'attacker.example:9876'}},res=>{res.resume();resolve(res.statusCode);});req.on('error',reject);req.end();}),403);
  assert.equal((await fetch(base+'/api/local/control',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"disconnect":true}'})).status,403);
  const headers={Authorization:`Bearer ${token}`};
  assert.equal((await fetch(base+'/api/check',{method:'POST',headers})).status,204);
  const peers=await (await fetch(base+'/api/peers',{headers})).json();assert.ok(peers.peers.some(p=>p.self));
  const browser=await chromium.launch();
  try {
   await mkdir('test-results',{recursive:true});
   for(const [name,size,mobile] of [['desktop',{width:1440,height:1000},false],['phone',{width:390,height:844},true]]){
    const context=await browser.newContext({viewport:size,isMobile:mobile,hasTouch:mobile});const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(()=>{const Original=window.RTCPeerConnection;window.RTCPeerConnection=class extends Original{constructor(...args){super(...args);window.debugPC=this;}};});
    await page.goto(base);assert.equal(await page.locator('#pair, #token').count(),0);await page.waitForFunction(()=>document.querySelectorAll('.device').length>0);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:`test-results/${name}-devices.png`,fullPage:true});
    await page.getByRole('button',{name:'Điều khiển máy này'}).click();
    await page.waitForFunction(()=>document.querySelector('#video').videoWidth>0,{},{timeout:45000}).catch(async e=>{
      await page.screenshot({path:'test-results/video-error.png',fullPage:true});
      const diagnostic=await page.evaluate(async()=>({connection:window.debugPC?.connectionState,sdp:window.debugPC?.remoteDescription?.sdp,stats:window.debugPC?[...(await window.debugPC.getStats()).values()]:[],error:document.querySelector('#sessionerror').textContent}));
      await writeFile('test-results/video-error.json',JSON.stringify(diagnostic,null,2));
      throw Error((await page.locator('#sessionerror').textContent())||e.message);
    });
    await page.waitForFunction(()=>window.superconStats?.frames>120,{},{timeout:30000});
    if(!mobile){
      await page.waitForTimeout(10000);
      const stats=await page.evaluate(()=>window.superconStats);
      await writeFile('test-results/encoder-stream.json',JSON.stringify(stats,null,2));
      const software=stats.encoder.includes('CPU');
      assert.ok(stats.fps>(software?15:40),`Expected sustained video, received ${stats.fps} fps (${stats.encoder})`);
      assert.ok(stats.encoder.match(/AMF|NVENC|Quick Sync|CPU/));
      if(software){assert.ok(stats.width<=1920);assert.ok(stats.fps<=125);}
    }
    if(mobile){
      assert.equal(await page.locator('#trackpad').isVisible(),true);
      await page.locator('#zoomin').click();assert.equal(await page.locator('#zoomlabel').innerText(),'125%');
    }else{
      assert.equal(await page.locator('#trackpad, #keyboard, [data-key], #zoomin').count(),0,'Desktop mounted touch-only controls');
      assert.ok(await page.evaluate(()=>document.documentElement.scrollHeight<=innerHeight));
    }
    await page.screenshot({path:`test-results/${name}-control.png`,fullPage:true});
    // Opening a second controller must be rejected without interrupting the first.
    const second=await page.evaluate(async token=>new Promise(resolve=>{const s=new WebSocket(`ws://${location.host}/ws`);s.onopen=()=>s.send(JSON.stringify({token}));s.onmessage=e=>{resolve(JSON.parse(e.data));s.close();};}),token);
    assert.ok(second.error);
    if(!mobile){
      await page.locator('#video-settings-button').click();
      await page.locator('#quality').selectOption('fast');
      await page.waitForFunction(()=>window.superconStats?.width===1280,{},{timeout:30000});
      await page.locator('#transport').selectOption('jpeg');
      await page.waitForFunction(()=>document.querySelector('#screen').naturalWidth>0);
      await page.locator('#video-settings-button').click();
    }
    const revoked = await fetch(base+'/api/local/control',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({disconnect:true})});
    assert.equal(revoked.status,200);
    const newToken=(await revoked.json()).pairingCode;
    headers.Authorization=`Bearer ${newToken}`;
    await page.waitForFunction(()=>!document.querySelector('#home').hidden);
    await page.getByRole('button',{name:'Điều khiển máy này'}).click();
    await page.waitForFunction(()=>!document.querySelector('#session').hidden);
    await page.locator('#disconnect').click();assert.equal(await page.locator('#home').isVisible(),true);assert.deepEqual(errors,[]);await context.close();
    await new Promise(r=>setTimeout(r,400));
   }
   const page=await browser.newPage();
   await page.goto(base+'/?connect=1');
   await page.waitForFunction(()=>document.querySelector('#video').videoWidth>0,{},{timeout:45000});
   await page.close();
  }finally{await browser.close();}
 }finally{child.kill();}
});
