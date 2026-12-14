import { icon } from './icons.js';
export function sessionMarkup() {
  return `<section id="session" hidden><div class="sessionbar">
    <button class="icon-button sidebar-toggle" aria-label="Mở thanh bên" title="Thanh bên">${icon('panel')}</button>
    <div class="session-title"><span class="presence online"></span><strong id="session-name">Máy tính từ xa</strong></div>
    <span id="metrics" aria-live="off">Đang kết nối…</span>
    <button id="fullscreen" class="icon-button" aria-label="Toàn màn hình" title="Toàn màn hình">${icon('expand')}</button>
    <button id="video-settings-button" class="icon-button" popovertarget="video-settings" aria-label="Cài đặt phiên" title="Cài đặt phiên">${icon('settings')}</button>
    <button id="disconnect" class="icon-button disconnect" aria-label="Ngắt kết nối" title="Ngắt kết nối">${icon('disconnect')}</button>
  </div>
  <div id="video-settings" class="popover" popover><h2>Cài đặt phiên</h2>
    <label for="quality">Chất lượng hình ảnh</label><select id="quality"><option value="fast">720p · 60 fps · 6 Mbps</option><option value="balanced" selected>1080p · 60 fps · 12 Mbps</option><option value="sharp">1080p · 60 fps · 20 Mbps</option><option value="smooth">1080p · tối đa 120 fps · 25 Mbps</option><option value="low">720p · 30 fps · 3 Mbps</option></select>
    <label for="transport">Đường truyền</label><select id="transport"><option value="webrtc">H.264 tự động (GPU / CPU)</option><option value="jpeg">JPEG tương thích</option></select><p class="setting-note">Ưu tiên GPU; nếu không hỗ trợ sẽ dùng CPU, giới hạn theo tốc độ CPU đo được. Fps cao hơn 60 cần màn hình tần số quét cao ở cả hai máy; máy chủ tự giới hạn theo tần số quét màn hình chính.</p>
    <label class="check-row native-only"><input id="capture-keys" type="checkbox" checked> Dùng phím hệ thống trên máy từ xa</label><p class="setting-note native-only">Ctrl + Shift + F12 để trả phím về máy này.</p>
    <details><summary>Thông số kết nối</summary><div id="streaminfo" role="status"></div></details>
  </div>
  <div id="sessionerror" role="alert" hidden></div><div id="viewport" tabindex="0" aria-label="Màn hình máy tính từ xa"><img id="screen" alt="Màn hình máy tính từ xa" draggable="false" hidden><video id="video" autoplay muted playsinline disablepictureinpicture></video></div>
  <div id="touch-controls"></div></section>`;
}

export function createViewport() {
  let zoom = 1;
  const surface = () => document.querySelector(document.querySelector('#transport').value === 'jpeg' ? '#screen' : '#video');
  function fit() {
    const image = surface(), box = document.querySelector('#viewport');
    const width = image.videoWidth || image.naturalWidth, height = image.videoHeight || image.naturalHeight;
    if (!width || !box.clientWidth || !box.clientHeight) return;
    const scale = Math.min(box.clientWidth / width, box.clientHeight / height) * zoom;
    image.style.width = `${width * scale}px`; image.style.height = `${height * scale}px`;
    const label = document.querySelector('#zoomlabel'); if (label) label.textContent = `${Math.round(zoom * 100)}%`;
  }
  const box = document.querySelector('#viewport'); new ResizeObserver(fit).observe(box);
  document.querySelector('#screen').onload = fit; document.querySelector('#video').onloadedmetadata = fit; document.querySelector('#video').onresize = fit;
  document.querySelector('#fullscreen').onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.querySelector('#session').requestFullscreen?.().catch(() => {});
  return { fit, get zoom() { return zoom; }, setZoom(value) { zoom = Math.max(1, Math.min(4, value)); fit(); } };
}
