import { mountApp } from './ui/shell.js';
import { createDeviceList } from './ui/devices.js';
import { createViewport } from './ui/session.js';
import { createRemoteInput } from './ui/input.js';
import { createMobileControls } from './ui/mobile-controls.js';

const $ = s => document.querySelector(s);
const ui = mountApp(), viewport = createViewport();
let mobile;
const input = createRemoteInput({ send, getMode: () => mobile?.mode || 'direct', resetUI: () => mobile?.reset() });
if (ui.touch) mobile = createMobileControls({ send, input, viewport });
let ws, pc, pointer, control;
let statsTimer, frameUrl, decoderBusy = false, negotiation = 0, encoderLabel = '', previousStats;
let wantsConnection = false, reconnectTimer, retries = 0, jpegFrames = 0, lastJpeg = performance.now();
const profiles = {fast:{width:1280,fps:60,bitrate:6000},balanced:{width:1920,fps:60,bitrate:12000},smooth:{width:1920,fps:120,bitrate:25000},sharp:{width:1920,fps:60,bitrate:20000},low:{width:1280,fps:30,bitrate:3000}};
function send(o) {
  const text = JSON.stringify(o);
  const channel = ['move','relative'].includes(o.type) ? pointer : control;
  if (channel?.readyState === 'open' && channel.bufferedAmount < 32768 && !['offer','quality','ping'].includes(o.type) && !o.token) channel.send(text);
  else if (ws?.readyState === 1) ws.send(text);
}
const state = value => ui.status(value), error = value => ui.error(value), fit = () => viewport.fit();
function streamError(value) { $('#sessionerror').textContent = value; $('#sessionerror').hidden = !value; }
const devices = createDeviceList({ connect, navigate: ip => { if (/^100\.(\d{1,3}\.){2}\d{1,3}$/.test(ip)) location.href = 'http://' + ip + ':9876/?connect=1'; }, status: state, error });
const load = () => devices.load();
$('#refresh').onclick = load;
$('#devices-home').onclick = () => { if (!$('#session').hidden) disconnect(); };
function closeVideo() {
  negotiation++;clearInterval(statsTimer);pointer?.close();control?.close();pointer = control = null;
  if(pc) {pc.onconnectionstatechange = null;pc.close();pc = null;}
  $('#video').srcObject = null;previousStats = null;
}
async function negotiate() {
  closeVideo();streamError('');encoderLabel = '';$('#streaminfo').textContent = 'Đang bắt tay WebRTC và kiểm tra bộ mã hóa GPU / CPU…';
  const round = negotiation;
  const peer = new RTCPeerConnection({iceServers:[],bundlePolicy:'max-bundle'});pc = peer;
  const transceiver = peer.addTransceiver('video',{direction:'recvonly'});
  const codecs = RTCRtpReceiver.getCapabilities('video')?.codecs.filter(c=>c.mimeType.toLowerCase()==='video/h264');
  if(codecs?.length)transceiver.setCodecPreferences(codecs);
  pointer = peer.createDataChannel('pointer',{ordered:false,maxRetransmits:0});
  control = peer.createDataChannel('control');
  peer.ontrack = e => {if(round !== negotiation)return;e.receiver.playoutDelayHint=0;if('jitterBufferTarget' in e.receiver)e.receiver.jitterBufferTarget=0;$('#video').srcObject = new MediaStream([e.track]);$('#video').play().catch(()=>{});};
  peer.onconnectionstatechange = () => {
    if(round !== negotiation)return;
    if(peer.connectionState==='connected'){retries=0;state('Đang điều khiển · mã hóa SRTP');startStats(peer);}
    if(['failed','disconnected'].includes(peer.connectionState))streamError('Đường video bị gián đoạn. Chọn lại chất lượng để thử kết nối video; kiểm tra UDP 9877–9897 trong Tailscale ACL / Firewall.');
  };
  await peer.setLocalDescription(await peer.createOffer());
  await new Promise((resolve,reject) => {
    if(peer.iceGatheringState==='complete')return resolve();
    const timeout = setTimeout(()=>{peer.removeEventListener('icegatheringstatechange',check);reject(Error('Hết thời gian lấy địa chỉ WebRTC'));},10000);
    function check(){if(peer.iceGatheringState==='complete'){clearTimeout(timeout);peer.removeEventListener('icegatheringstatechange',check);resolve();}}
    peer.addEventListener('icegatheringstatechange',check);
  });
  if(round === negotiation)send({type:'offer',sdp:peer.localDescription,options:profiles[$('#quality').value]});
}
function startStats(peer) {
  clearInterval(statsTimer);
  statsTimer = setInterval(async () => {
    try {
    if(peer !== pc)return;
    const report = await peer.getStats();let inbound, pair;
    report.forEach(r => {if(r.type==='inbound-rtp'&&r.kind==='video')inbound = r;if(r.type==='candidate-pair'&&r.state==='succeeded'&&r.nominated)pair=r;});
    if(!inbound)return;
    const now = performance.now();const prev = previousStats;
    const deltaFrames = prev ? inbound.framesDecoded - prev.frames : 0;
    const fps = prev ? deltaFrames*1000/(now-prev.time) : inbound.framesPerSecond || 0;
    const bitrate = prev ? (inbound.bytesReceived-prev.bytes)*8/(now-prev.time)/1000 : 0;
    const jitter = inbound.jitterBufferEmittedCount ? inbound.jitterBufferDelay/inbound.jitterBufferEmittedCount*1000 : 0;
    const decode = inbound.framesDecoded ? inbound.totalDecodeTime/inbound.framesDecoded*1000 : 0;
    const rtt = pair?.currentRoundTripTime*1000 || 0;
    window.superconStats = {fps,bitrate,rtt,jitter,decode,frames:inbound.framesDecoded,dropped:inbound.framesDropped,decoder:inbound.decoderImplementation,width:inbound.frameWidth,height:inbound.frameHeight,encoder:encoderLabel};
    $('#metrics').textContent = `${fps.toFixed(0)} fps · ${bitrate.toFixed(1)} Mbps · RTT ${rtt.toFixed(0)} ms`;
    $('#streaminfo').textContent = `${encoderLabel || 'H.264'} · ${inbound.frameWidth||'…'}×${inbound.frameHeight||'…'} · giải mã ${decode.toFixed(1)} ms · bộ đệm ${jitter.toFixed(1)} ms`;
    previousStats = {time:now,frames:inbound.framesDecoded,bytes:inbound.bytesReceived};
    } catch { /* The peer may close while getStats is awaiting its result. */ }
  },1000);
}
function connect(retry = false) {
  if(!retry){retries=0;wantsConnection=true;}clearTimeout(reconnectTimer);
  if(ws){ws.onclose=null;ws.close();}closeVideo();
  const socket = new WebSocket(`${location.protocol==='https:'?'wss':'ws'}://${location.host}/ws`);ws=socket;socket.binaryType='blob';state('Đang kết nối…');
  socket.onopen = () => socket.send(JSON.stringify({transport:$('#transport').value}));
  socket.onmessage = async e => {
    if(socket !== ws)return;
    try {
      if(typeof e.data === 'string') {
        const m=JSON.parse(e.data);
        if(m.revoked){disconnect();error('Chủ máy đã ngắt phiên. Chọn thiết bị để kết nối lại.');return;}
        if(m.error){error(m.error);disconnect();return;}
        if(m.videoError){streamError(m.videoError);return;}
        if(m.answer && pc)await pc.setRemoteDescription(m.answer);
        if(m.videoStarted){encoderLabel=m.encoder;$('#streaminfo').textContent=`${m.encoder} · mục tiêu ${m.fps} fps · ${m.bitrate/1000} Mbps`;}
        if(m.ready) {
          $('#home').hidden=true;$('#session').hidden=false;ui.connected(true);state('Đang điều khiển');streamError('');
          $('#screen').hidden=m.transport!=='jpeg';$('#video').hidden=m.transport==='jpeg';
          if(m.transport==='webrtc')await negotiate();else quality();
          $('#viewport').focus({preventScroll:true});
        }
        return;
      }
      if(decoderBusy)return;decoderBusy=true;
      try {
        const next=URL.createObjectURL(e.data);const img=new Image();img.src=next;await img.decode();
        if(frameUrl)URL.revokeObjectURL(frameUrl);frameUrl=next;$('#screen').src=next;fit();jpegFrames++;
        const now=performance.now();if(now-lastJpeg>1000){$('#metrics').textContent=`${Math.round(jpegFrames*1000/(now-lastJpeg))} fps · JPEG`;jpegFrames=0;lastJpeg=now;}
      }finally{decoderBusy=false;}
    }catch(err){streamError(err.message);}
  };
  socket.onclose=()=> {
    if(socket!==ws)return;closeVideo();
    if(wantsConnection && retries<6){const wait=Math.min(8000,1000*2**retries++);state(`Mất kết nối · thử lại ${retries}/6`);streamError('Đang kết nối lại…');reconnectTimer=setTimeout(()=>connect(true),wait);}
    else {disconnect();error('Phiên đã đóng. Kiểm tra máy chủ và tài khoản Tailscale.');}
  };
  socket.onerror=()=>state('Lỗi kết nối');
}
function disconnect() {
  wantsConnection=false;clearTimeout(reconnectTimer);send({type:'release'});closeVideo();
  const old=ws;ws=null;old?.close();mobile?.reset();
  $('#session').hidden=true;$('#home').hidden=false;ui.connected(false);state('Đã ngắt kết nối');streamError('');
  if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});
}

$('#disconnect').onclick = disconnect;
$('#transport').onchange = () => connect();
function quality() { const p = profiles[$('#quality').value]; if ($('#transport').value === 'webrtc') negotiate().catch(e => streamError(e.message)); else send({type:'quality',width:p.width,quality:$('#quality').value === 'sharp' ? 80 : 65}); }
$('#quality').onchange = quality;
addEventListener('beforeunload', () => { wantsConnection = false; });

load().then(ready => { if (ready && new URLSearchParams(location.search).get('connect') === '1') { history.replaceState(null, '', location.pathname); connect(); } });
