/** Touch UI is mounted only on touch clients, never in the desktop DOM. */
export function createMobileControls({ send, input, viewport }) {
  const $ = s => document.querySelector(s);
  $('#touch-controls').innerHTML = `<div class="controls"><div class="row"><button id="mode">Bàn rê</button><button id="zoomout" aria-label="Thu nhỏ">−</button><span id="zoomlabel">100%</span><button id="zoomin" aria-label="Phóng to">+</button><button id="fit">Vừa màn</button><button id="keyboard">Nhập chữ</button></div>
  <p id="hint"></p><div id="trackpad" aria-label="Bàn rê chuột"><span>DI CHUỘT Ở ĐÂY</span></div>
  <div class="row mouse-buttons"><button id="left">Nhấp trái</button><button id="right">Nhấp phải</button><button id="drag" aria-pressed="false">Giữ chuột</button></div>
  <div class="row shortcuts"><button data-key="27">Esc</button><button data-key="9">Tab</button><button data-key="91">Win</button><button data-key="13">Enter</button><button data-key="8">⌫</button><button data-chord="17,67">Ctrl C</button><button data-chord="17,86">Ctrl V</button><button data-chord="18,9">Alt Tab</button><button data-key="37">←</button><button data-key="38">↑</button><button data-key="40">↓</button><button data-key="39">→</button></div>
  <form id="textform" hidden class="row"><input id="text" placeholder="Nhập tiếng Việt rồi gửi…" aria-label="Văn bản gửi sang máy tính"><button>Gửi</button></form></div>`;
  let mode = 'pad', drag = false;
  function setMode() {
    document.body.classList.toggle('trackpad', mode === 'pad');
    $('#mode').textContent = mode === 'pad' ? 'Bàn rê' : 'Chạm trực tiếp';
    $('#hint').textContent = mode === 'pad' ? 'Rê để di chuột · Chạm để nhấp · Hai ngón để cuộn · Giữ rồi rê để kéo' : 'Chạm ảnh để nhấp · Dùng + / − để phóng to';
  }
  setMode(); $('#mode').onclick = () => { mode = mode === 'pad' ? 'direct' : 'pad'; setMode(); viewport.fit(); };
  $('#zoomin').onclick = () => viewport.setZoom(viewport.zoom + .25);
  $('#zoomout').onclick = () => viewport.setZoom(viewport.zoom - .25);
  $('#fit').onclick = () => viewport.setZoom(1);
  $('#left').onclick = () => input.click(); $('#right').onclick = () => input.click('right');
  $('#drag').onclick = () => { drag = !drag; send({ type:'button', button:'left', up:!drag }); $('#drag').setAttribute('aria-pressed', String(drag)); };
  for (const button of document.querySelectorAll('[data-key]')) button.onclick = () => { input.key(+button.dataset.key, false); input.key(+button.dataset.key, true); };
  for (const button of document.querySelectorAll('[data-chord]')) button.onclick = () => { const keys = button.dataset.chord.split(',').map(Number); keys.forEach(k => input.key(k,false)); keys.reverse().forEach(k => input.key(k,true)); };
  $('#keyboard').onclick = () => { $('#textform').hidden = !$('#textform').hidden; if (!$('#textform').hidden) $('#text').focus(); };
  $('#textform').onsubmit = e => { e.preventDefault(); send({ type:'text', text:$('#text').value }); $('#text').value = ''; };
  const pad = $('#trackpad'), points = new Map(); let start, hold, moved = false, holding = false, multi = false;
  pad.onpointerdown = e => {
    e.preventDefault(); $('#viewport').focus({ preventScroll:true }); pad.setPointerCapture(e.pointerId); points.set(e.pointerId,[e.clientX,e.clientY]);
    if (points.size === 1) { multi = false; start = [e.clientX,e.clientY]; moved = false; hold = setTimeout(() => { if (!multi && !moved) { send({type:'button',button:'left',up:false}); holding = true; } },450); }
    else { multi = true; clearTimeout(hold); }
  };
  pad.onpointermove = e => {
    if (!points.has(e.pointerId)) return;
    const old = points.get(e.pointerId), dx = e.clientX-old[0], dy = e.clientY-old[1]; points.set(e.pointerId,[e.clientX,e.clientY]);
    if (Math.hypot(e.clientX-start[0],e.clientY-start[1]) > 5) { moved = true; clearTimeout(hold); }
    if (points.size > 1) send({type:'scroll',delta:Math.round(-dy*6)}); else if (!multi) send({type:'relative',dx:dx*1.5,dy:dy*1.5});
  };
  function up(e) { clearTimeout(hold); points.delete(e.pointerId); if (!points.size) { if (holding) { send({type:'button',button:'left',up:true}); holding = false; } else if (!moved && !multi && e.type !== 'pointercancel') input.click(); } }
  pad.onpointerup = up; pad.onpointercancel = up;
  return { get mode() { return mode; }, reset() { drag = false; $('#drag').setAttribute('aria-pressed','false'); } };
}
