import { icon } from './icons.js';
import { homeMarkup } from './devices.js';
import { sessionMarkup } from './session.js';

export function mountApp() {
  const touch = matchMedia('(pointer:coarse)').matches;
  document.body.classList.toggle('touch', touch);
  document.body.classList.toggle('native', Boolean(window.chrome?.webview));
  document.documentElement.dataset.theme = localStorage.getItem('supercon-theme') || 'light';
  document.querySelector('#app').innerHTML = `<aside class="sidebar" aria-label="Điều hướng">
    <div class="sidebar-brand"><a href="/" class="brand"><span>✳</span> SuperCon</a><button class="icon-button sidebar-toggle" aria-label="Thu thanh bên" title="Thu thanh bên">${icon('panel')}</button></div>
    <nav><button class="nav-button" id="new-connection">${icon('plus')} Kết nối mới</button><button class="nav-button selected" id="devices-home">${icon('monitor')} Thiết bị</button></nav>
    <div class="sidebar-section-label">MÁY TÍNH</div><div id="sidebar-peers" class="sidebar-peers"><p class="sidebar-empty">Các máy đã ghép nối sẽ xuất hiện ở đây.</p></div>
    <div class="sidebar-footer"><span class="avatar">S</span><div><strong>Không gian cá nhân</strong><span>${icon('network')} Qua Tailscale</span></div><button class="icon-button" popovertarget="app-settings" aria-label="Cài đặt ứng dụng" title="Cài đặt">${icon('settings')}</button></div>
  </aside><button id="sidebar-backdrop" aria-label="Đóng thanh bên"></button>
  <div class="workspace"><header id="home-header"><div><button class="icon-button sidebar-toggle" aria-label="Mở thanh bên">${icon('panel')}</button><span>Thiết bị</span></div><span id="status" role="status">Chưa ghép nối</span></header>${homeMarkup()}${sessionMarkup()}</div>
  <div id="app-settings" class="popover" popover><h2>Cài đặt</h2><label for="theme">Giao diện</label><select id="theme"><option value="light">Sáng</option><option value="dark">Tối</option></select><button id="hosting" class="menu-item native-only">${icon('monitor')} Chia sẻ máy này</button><button id="to-tray" class="menu-item native-only">${icon('panel')} Thu xuống khay hệ thống</button><p class="setting-note">SuperCon · Mạng riêng qua Tailscale</p></div>
  <dialog id="connection-dialog"><form id="address-form"><div class="section-heading"><h2>Kết nối với máy tính</h2><button type="button" class="icon-button" id="close-connection" aria-label="Đóng">${icon('close')}</button></div><p>Nhập địa chỉ hiển thị trong SuperCon trên máy đích.</p><label for="address">Địa chỉ Tailscale</label><input id="address" placeholder="100.x.x.x hoặc máy.ts.net" autocomplete="off" required><p id="address-error" class="error" role="alert"></p><button class="primary" type="submit">Tiếp tục ${icon('arrow')}</button></form></dialog>`;
  const dialog = document.querySelector('#connection-dialog');
  document.querySelector('#new-connection').onclick = () => { dialog.showModal(); document.querySelector('#address').focus(); };
  document.querySelector('#close-connection').onclick = () => dialog.close();
  document.querySelector('#address-form').onsubmit = event => {
    event.preventDefault();
    try {
      let address = document.querySelector('#address').value.trim();
      if (!address.startsWith('http://')) address = `http://${address}`;
      const url = new URL(address); const parts = url.hostname.split('.').map(Number);
      const tailIP = parts.length === 4 && parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127 && parts.every(p => Number.isInteger(p) && p >= 0 && p < 256);
      if (url.username || url.password || (!tailIP && !url.hostname.endsWith('.ts.net')) || (url.port && url.port !== '9876')) throw Error('Dùng địa chỉ Tailscale hoặc tên .ts.net, cổng 9876.');
      url.port = '9876'; location.href = url.origin;
    } catch (e) { document.querySelector('#address-error').textContent = e.message; }
  };
  for (const button of document.querySelectorAll('.sidebar-toggle')) button.onclick = () => document.body.classList.toggle(document.body.classList.contains('connected') ? 'session-sidebar-open' : 'sidebar-collapsed');
  document.querySelector('#sidebar-backdrop').onclick = () => { document.body.classList.add('sidebar-collapsed'); document.body.classList.remove('session-sidebar-open'); };
  if (touch || innerWidth < 760) document.body.classList.add('sidebar-collapsed');
  document.querySelector('#theme').value = document.documentElement.dataset.theme;
  document.querySelector('#theme').onchange = event => { document.documentElement.dataset.theme = event.target.value; localStorage.setItem('supercon-theme', event.target.value); };
  const native = (action, extra = {}) => window.chrome?.webview?.postMessage({ action, ...extra });
  document.querySelector('#hosting').onclick = () => { document.querySelector('#app-settings').hidePopover(); native('hosting'); };
  document.querySelector('#to-tray').onclick = () => native('tray');
  document.querySelector('#capture-keys').onchange = event => native('capture', { enabled: event.target.checked });
  for (const type of ['focusin','focusout']) document.addEventListener(type, () => queueMicrotask(() => native('focus', { remote: document.activeElement?.id === 'viewport' })));
  window.addEventListener('supercon-native-state', event => {
    if ('captureKeys' in event.detail) document.querySelector('#capture-keys').checked = event.detail.captureKeys;
  });
  return {
    touch,
    paired(value) { document.querySelector('#pair-panel').hidden = value; },
    connected(value) { document.body.classList.toggle('connected', value); document.body.classList.remove('session-sidebar-open'); document.querySelector('#home-header').hidden = value; },
    status(value) { document.querySelector('#status').textContent = value; },
    error(value) { document.querySelector('#error').textContent = value; },
  };
}
