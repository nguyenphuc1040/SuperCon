import { icon } from './icons.js';

export function homeMarkup() {
  return `<main id="home"><div class="home-content">
    <section class="welcome"><span class="welcome-mark">✳</span><h1>Không gian làm việc<br>của bạn, ở mọi nơi.</h1><p>Chọn một máy tính để bắt đầu.</p></section>
    <section id="pair-panel" class="pair-card"><div class="section-heading"><h2>Ghép nối với máy tính này</h2><span class="small-label">Tailscale</span></div>
      <p>Nhập mã hiển thị trong SuperCon trên máy bạn muốn điều khiển.</p>
      <form id="pair"><label class="sr-only" for="token">Mã ghép nối</label><div class="field-row"><input id="token" type="password" autocomplete="off" required placeholder="Mã ghép nối"><button type="submit" class="primary">Ghép nối ${icon('arrow')}</button></div></form>
    </section><p id="error" class="error" role="alert"></p>
    <section class="devices-section"><div class="section-heading"><h2>Thiết bị của bạn <span id="device-count" class="count"></span></h2><div class="list-tools"><label class="search-field">${icon('search')}<input id="device-search" aria-label="Tìm thiết bị" placeholder="Tìm thiết bị"></label><button id="refresh" class="icon-button" aria-label="Làm mới danh sách" title="Làm mới">${icon('refresh')}</button></div></div>
      <div id="peers" class="device-list"><div class="empty-state">${icon('monitor')}<p>Ghép nối để xem các máy trong mạng Tailscale.</p></div></div>
      <p class="list-note">Mỗi máy Windows cần mở SuperCon để nhận kết nối.</p>
    </section>
  </div></main>`;
}

export function createDeviceList({ connect, navigate, paired, status, error }) {
  let devices = [];
  function render() {
    const query = document.querySelector('#device-search').value.toLocaleLowerCase('vi');
    const list = document.querySelector('#peers'); list.replaceChildren();
    const sidebar = document.querySelector('#sidebar-peers'); sidebar.replaceChildren();
    const visible = devices.filter(p => `${p.name} ${p.ip}`.toLocaleLowerCase('vi').includes(query));
    for (const p of devices) {
      const enabled = p.online && p.os === 'windows';
      const open = () => p.self ? connect() : navigate(p.ip);
      if (p.os === 'windows') {
        const nav = document.createElement('button'); nav.className = 'peer-nav'; nav.disabled = !enabled;
        const dot = document.createElement('span'); dot.className = `presence ${p.online ? 'online' : ''}`;
        const name = document.createElement('span'); name.textContent = p.name;
        nav.append(dot, name); nav.onclick = open; sidebar.append(nav);
      }
      if (!visible.includes(p)) continue;
      const row = document.createElement('article'); row.className = 'device'; row.dataset.self = p.self;
      const mark = document.createElement('div'); mark.className = 'device-icon'; mark.innerHTML = icon('monitor');
      const info = document.createElement('div'); info.className = 'device-info';
      const name = document.createElement('h3'); name.textContent = p.name;
      const meta = document.createElement('p'); meta.textContent = `${p.ip} · ${p.os === 'windows' ? 'Windows' : p.os}${p.self ? ' · Máy này' : ''}`;
      info.append(name, meta);
      const presence = document.createElement('span'); presence.className = `device-presence ${p.online ? 'online' : ''}`;
      presence.textContent = p.online ? 'Trực tuyến' : 'Ngoại tuyến';
      const button = document.createElement('button'); button.className = 'device-connect'; button.disabled = !enabled;
      button.innerHTML = icon('arrow'); button.setAttribute('aria-label', p.self ? 'Điều khiển máy này' : `Kết nối ${p.name}`);
      button.title = p.os !== 'windows' ? 'Chưa hỗ trợ máy chủ này' : p.online ? `Kết nối ${p.name}` : 'Máy đang ngoại tuyến';
      button.onclick = open; row.append(mark, info, presence, button); list.append(row);
    }
    if (!visible.length) {
      const empty = document.createElement('div'); empty.className = 'empty-state';
      empty.textContent = devices.length ? 'Không tìm thấy thiết bị phù hợp.' : 'Chưa có thiết bị trong danh sách.'; list.append(empty);
    }
    document.querySelector('#device-count').textContent = devices.length || '';
    const self = devices.find(p => p.self);
    document.querySelector('#session-name').textContent = self?.name || location.hostname;
  }
  document.querySelector('#device-search').addEventListener('input', render);
  return {
    async load(token) {
      try {
        const response = await fetch('/api/peers', { headers: { Authorization: `Bearer ${token}` } });
        const data = await response.json(); if (!response.ok) { if (response.status === 401) paired(false); throw Error(data.error); }
        devices = data.peers.sort((a,b) => Number(b.self)-Number(a.self) || Number(b.online)-Number(a.online));
        render(); paired(true); status('Đã ghép nối'); error('');
      } catch (e) { error(e.message); }
    }
  };
}
