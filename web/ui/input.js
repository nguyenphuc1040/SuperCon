export function createRemoteInput({ send, getMode, resetUI }) {
  const active = () => !document.querySelector('#session').hidden;
  const key = (vk, up) => send({ type: 'key', vk, up });
  const click = (button = 'left') => { send({ type: 'button', button, up: false }); send({ type: 'button', button, up: true }); };
  const release = () => { send({ type: 'release' }); resetUI?.(); };
  let directDown = false;
  for (const screen of [document.querySelector('#screen'), document.querySelector('#video')]) {
    function position(e) { const r = screen.getBoundingClientRect(); return { x: (e.clientX-r.left)/r.width, y: (e.clientY-r.top)/r.height }; }
    function button(e, up) { send({ type:'button', button:e.button===2?'right':'left', up, ...position(e) }); }
    screen.onpointerdown = e => {
      if (getMode() !== 'direct') return;
      e.preventDefault(); document.querySelector('#viewport').focus({ preventScroll: true });
      screen.setPointerCapture(e.pointerId); directDown = true; button(e, false);
    };
    screen.onpointermove = e => { if (getMode() === 'direct' && (e.pointerType === 'mouse' || directDown)) send({ type:'move', ...position(e) }); };
    screen.onpointerup = e => { if (directDown) { button(e, true); directDown = false; } };
    screen.onpointercancel = () => { directDown = false; release(); };
    screen.oncontextmenu = e => e.preventDefault();
    screen.addEventListener('wheel', e => { e.preventDefault(); send({ type:'scroll', delta:Math.round(-e.deltaY) }); }, { passive:false });
  }
  for (const type of ['keydown','keyup']) addEventListener(type, e => {
    if (window.superconNativeCapture || !active() || ['INPUT','SELECT','BUTTON','TEXTAREA'].includes(document.activeElement?.tagName) || e.isComposing) return;
    if (e.keyCode) { e.preventDefault(); key(e.keyCode, type === 'keyup'); }
  });
  addEventListener('blur', release);
  document.addEventListener('visibilitychange', () => { if (document.hidden) release(); });
  addEventListener('beforeunload', release);
  window.superconNativeKey = (vk, up) => { if (active()) key(vk, up); };
  window.superconRelease = release;
  return { key, click, release };
}
