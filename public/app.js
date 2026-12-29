// China purchase tracker: front end (vanilla JS, no build step)
'use strict';
let ME = null, T = I18N.ar, LAST_MSG = 0, POLL = null, JUMP = null; // JUMP: a search result to open in the chat
const $app = document.getElementById('app');

// ---------- helpers ----------
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) el.append(k instanceof Node ? k : String(k));
  return el;
}
async function api(path, opts = {}) {
  const res = await fetch(path, { credentials: 'same-origin', headers: opts.body && !(opts.body instanceof Blob) ? { 'content-type': 'application/json' } : {}, ...opts, body: opts.body && !(opts.body instanceof Blob) ? JSON.stringify(opts.body) : opts.body });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/api/login') { ME = null; render(); }
  if (!res.ok) throw Object.assign(new Error(data.error || 'error'), { data, status: res.status });
  return data;
}
// Phone photos are 3 to 8 MB. Shrink them on the phone first (to about 200 to 400 KB) so uploads from China are quick.
async function shrinkImage(file) {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type || '') || file.size < 350 * 1024) return file;
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = url; });
    const MAX = 1920, s = Math.min(1, MAX / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * s)); c.height = Math.max(1, Math.round(img.naturalHeight * s));
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.82));
    return blob && blob.size < file.size ? blob : file;
  } catch { return file; } finally { URL.revokeObjectURL(url); }
}
function sendOnce(body, onProgress) {
  return new Promise((ok, bad) => {
    const x = new XMLHttpRequest();
    x.open('POST', '/api/upload'); x.timeout = 10 * 60 * 1000;
    x.setRequestHeader('content-type', body.type || 'application/octet-stream');
    x.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
    x.onload = () => { if (x.status === 200) { try { return ok(JSON.parse(x.responseText).file); } catch { /* fall through */ } } bad(Object.assign(new Error('upload'), { status: x.status })); };
    x.onerror = x.ontimeout = () => bad(new Error('network'));
    x.send(body);
  });
}
async function upload(file, onProgress) {
  const body = await shrinkImage(file);
  for (let tryNo = 1; ; tryNo++) { // the line from China drops sometimes, so try again up to 3 times
    try { return await sendOnce(body, onProgress); }
    catch (e) { if (e.status || tryNo >= 3) throw e; await new Promise((r) => setTimeout(r, 1500 * tryNo)); }
  }
}
// Several files: shrink and send 2 at a time with a progress bar, then hand each one back in the order picked
async function uploadMany(files, each) {
  const total = files.length, prog = new Array(total).fill(0);
  let sent = 0, failed = 0;
  const bar = h('div', { class: 'upbar' }), fill = h('i'), txt = h('span');
  bar.append(h('b', {}, fill), txt); document.body.append(bar);
  const show = () => { const pct = Math.round(100 * prog.reduce((a, b) => a + b, 0) / total); fill.style.width = pct + '%'; txt.textContent = '⬆️ ' + T.uploading + ' ' + fmt(Math.min(sent + 1, total)) + '/' + fmt(total) + ' · ' + fmt(pct) + '%'; };
  show();
  const results = new Array(total); let next = 0;
  const worker = async () => { while (next < total) { const i = next++; try { results[i] = await upload(files[i], (f) => { prog[i] = f; show(); }); } catch { results[i] = null; } prog[i] = 1; show(); } };
  await Promise.all([worker(), worker()]);
  for (let i = 0; i < total; i++) {
    if (!results[i]) { failed++; continue; }
    try { await each(results[i], files[i], i); } catch { failed++; }
    sent++; show();
  }
  bar.remove();
  if (failed) alertBox(T.upFail.replace('{n}', fmt(failed)));
  return results.filter(Boolean);
}
const fileUrl = (f) => '/files/' + f.split('/').map(encodeURIComponent).join('/');
const isAudio = (f) => /\.(weba|ogg|m4a)$/i.test(f || '');
const isImg = (f) => /\.(jpe?g|png|webp|gif|heic)$/i.test(f || '');
const isVid = (f) => /\.(mp4|mov|webm)$/i.test(f || '');
// A small square preview of a photo or a video (videos show their first frame with ▶ on top)
const mediaThumb = (f, cls, extra = {}) => isVid(f)
  ? h('span', { class: cls + ' vthumb', ...extra }, h('video', { src: fileUrl(f) + '#t=0.1', muted: true, playsinline: true, preload: 'metadata' }), h('b', {}, '▶'))
  : h('img', { loading: 'lazy', decoding: 'async', src: fileUrl(f), class: cls, alt: '', ...extra });
// Dr. Mahmoud sees Arabic; an agent sees Chinese unless they switched to English
const LANG = () => !ME ? 'ar' : ME.role === 'owner' ? 'ar' : (ME.lang === 'en' ? 'en' : 'zh');
const langT = () => I18N[LANG()];
const fmt = (n, d = 0) => n == null || isNaN(n) ? '—' : Number(n).toLocaleString(ME && ME.role === 'owner' ? 'ar-EG' : 'en-US', { maximumFractionDigits: d });
const when = (iso) => iso ? new Date(iso).toLocaleString(ME && ME.role === 'owner' ? 'ar-EG' : LANG() === 'zh' ? 'zh-CN' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' }) : '';
const STATUS_COLOR = { requested: '#5C6668', bought: '#2459A6', arrived: '#0E7C66' };
const FLOW = ['requested', 'bought', 'arrived'];
const badge = (s) => h('span', { class: 'badge', style: `background:${STATUS_COLOR[s]}` }, T.status[s]);
function pickFile(accept, cb, multiple) { const i = h('input', { type: 'file', accept, multiple: multiple ? '' : null, style: 'display:none', onchange: () => i.files.length && cb(multiple ? [...i.files] : i.files[0]) }); document.body.append(i); i.click(); setTimeout(() => i.remove(), 60000); }
function modal(...content) { const m = h('div', { class: 'modal', onclick: (e) => e.target === m && m.remove() }, h('div', { class: 'sheet' }, ...content)); document.body.append(m); return m; }

// ---------- agents (Dr. Mahmoud can work with several) ----------
const AGENTS = () => (ME.agents || []).filter(a => a.active);
const MULTI = () => ME.role === 'owner' && AGENTS().length > 1;
const agentNameOf = (id) => ((ME.agents || []).find(a => a.id === id) || {}).name || T.agent;
function curAgent() {
  const ids = AGENTS().map(a => a.id);
  let v = null; try { v = Number(localStorage.getItem('agent')); } catch { /* private mode */ }
  return ids.includes(v) ? v : ids[0];
}
// Presence: online if the agent used the app in the last 70 seconds (the app pings every 30 s while open)
const ONLINE_MS = 70000;
function presenceText(lastSeen, nowIso) {
  if (!lastSeen) return { on: false, text: T.neverSeen };
  const ms = Date.parse(nowIso || new Date().toISOString()) - Date.parse(lastSeen);
  if (ms < ONLINE_MS) return { on: true, text: T.onlineNow };
  const min = Math.round(ms / 60000), hr = Math.round(ms / 3600000), day = Math.round(ms / 86400000);
  const ago = min < 60 ? fmt(Math.max(min, 1)) + ' ' + T.minutes : hr < 24 ? fmt(hr) + ' ' + T.hours : fmt(day) + ' ' + T.days;
  return { on: false, text: T.lastSeen + ' ' + ago };
}
const presenceDot = (on) => h('span', { class: 'pdot' + (on ? ' on' : '') });
function setAgent(id) { try { localStorage.setItem('agent', id); } catch { /* private mode */ } }
function agentChips(cur, onPick) {
  if (!MULTI()) return null;
  return h('div', { class: 'chips' }, AGENTS().map(a => h('button', { class: 'chip' + (a.id === cur ? ' on' : ''), 'data-agent': a.id, onclick: () => { setAgent(a.id); onPick(a.id); } }, presenceDot(presenceText(a.last_seen).on), ' ' + a.name)));
}
// Checkboxes to pick one or more agents; returns [element, () => selected ids]
function agentPicker(checked, label) {
  if (!MULTI()) return [null, () => checked.length ? checked : [curAgent()]];
  const boxes = AGENTS().map(a => { const c = h('input', { type: 'checkbox', id: 'ap-' + a.id, value: a.id, checked: checked.includes(a.id), style: 'width:22px;min-height:22px' }); return [a, c]; });
  const el = h('div', { class: 'agentpick' }, h('b', {}, label), boxes.map(([a, c]) => h('label', { for: 'ap-' + a.id, style: 'flex-direction:row;align-items:center;gap:8px' }, c, a.name)));
  return [el, () => boxes.filter(([, c]) => c.checked).map(([a]) => a.id)];
}

// Show each person the message in their own language (translation is filled in by the assistant)
const msgText = (m) => LANG() === 'ar' ? (m.body_ar || m.body) : LANG() === 'zh' ? (m.body_zh || m.body_en || m.body) : (m.body_en || m.body);
const specFor = (it) => (LANG() === 'zh' && it.spec_request_zh) || it.spec_request_en || it.spec_request;

// ---------- routing ----------
const tabsFor = () => ME.role === 'owner' ? ['chat', 'items', 'suppliers', 'ledger', 'report'] : ['tasks', 'chat', 'items', 'ledger'];
function route() { const [p, id] = location.hash.slice(2).split('/'); return { page: p || tabsFor()[0], id }; }
window.addEventListener('hashchange', () => { window.scrollTo(0, 0); render(); });

async function boot() {
  try { ME = await api('/api/me'); } catch { ME = null; }
  // Keep a copy of this browser's device id, so it is still recognized if its cookies get cleared
  try { if (ME && ME.dev) localStorage.setItem('dev', ME.dev); } catch { /* private mode */ }
  render();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  setInterval(checkAlerts, 15000); checkAlerts();
  // Phones only allow sound after a tap: unlock it on the first one
  document.addEventListener('click', () => { try { audioCtx(); } catch { /* no audio */ } }, { once: true });
  // Heartbeat while the app is open and visible, so the other side sees "online"
  setInterval(() => { if (ME && document.visibilityState === 'visible') api('/api/ping').catch(() => {}); }, 30000);
  document.addEventListener('visibilitychange', () => {
    if (!ME) return;
    if (document.visibilityState === 'visible') api('/api/ping').catch(() => {});
    else fetch('/api/ping?hidden=1', { credentials: 'same-origin', keepalive: true }).catch(() => {}); // app went to the background: send chat notifications again
  });
  setTimeout(pushSubscribe, 1500); // already allowed: make sure this phone is registered for push
}

// ---------- real push notifications (arrive even when the app is closed) ----------
let PUSH_OK = false;
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
async function pushSubscribe() {
  if (!ME || ME.pending || !pushSupported() || Notification.permission !== 'granted') return false;
  try {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    const { key } = await api('/api/push/key');
    if (sub && sub.options && sub.options.applicationServerKey) {
      const old = btoa(String.fromCharCode(...new Uint8Array(sub.options.applicationServerKey))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      if (old !== key) { await sub.unsubscribe(); sub = null; }
    }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    await api('/api/push/subscribe', { method: 'POST', body: sub.toJSON() });
    return (PUSH_OK = true);
  } catch (e) { console.warn('push', e); return false; }
}
async function enableNotifications() {
  try { audioCtx(); } catch { /* no audio */ }
  if ('Notification' in window && Notification.permission !== 'granted') await Notification.requestPermission();
  await pushSubscribe();
  ding(); render();
}
async function testNotification(btn) {
  btn.disabled = true;
  try {
    if (Notification.permission !== 'granted') await enableNotifications();
    const ok = await pushSubscribe();
    const r = ok ? await api('/api/push/test', { method: 'POST' }) : { sent: 0 };
    toast(r.sent ? T.pushTestSent : T.pushTestFail);
  } catch { toast(T.pushTestFail); }
  btn.disabled = false;
}

// ---------- alerts: sound + phone notification + badges ----------
let ALERT = { last_id: null, unread: 0, awaiting: 0 }, AC = null;
const audioCtx = () => { if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)(); if (AC.state === 'suspended') AC.resume(); return AC; };
function ding() {
  try {
    const c = audioCtx(), t = c.currentTime;
    [[880, 0], [1320, 0.18], [880, 0.5], [1320, 0.68]].forEach(([f, at]) => { const o = c.createOscillator(), g = c.createGain(); o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t + at); g.gain.exponentialRampToValueAtTime(0.35, t + at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.16); o.connect(g).connect(c.destination); o.start(t + at); o.stop(t + at + 0.18); });
  } catch { /* no audio */ }
  if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
}
async function osNotify(text, itemId) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const opts = { body: text, icon: '/icon.svg', tag: 'ct-' + Date.now(), data: { url: itemId ? '#/items/' + itemId : '#/' } };
  try { const reg = await navigator.serviceWorker.getRegistration(); if (reg) return reg.showNotification(T.appName, opts); } catch { /* fall back */ }
  try { new Notification(T.appName, opts); } catch { /* not allowed here */ }
}
function toast(text, href) {
  document.querySelectorAll('.toast').forEach(x => x.remove());
  const el = h('a', { class: 'toast', href: href || (ME.role === 'owner' ? '#/report' : '#/tasks'), onclick: () => el.remove() }, '🔔 ' + text);
  document.body.append(el); setTimeout(() => el.remove(), 9000);
}
function paintBadges() {
  if (!ME) return;
  const set = (tab, n) => { const b = document.querySelector(`nav.tabs a[data-tab="${tab}"] .tbadge`); if (b) { b.textContent = n > 0 ? (n > 99 ? '99+' : String(n)) : ''; b.style.display = n > 0 ? 'inline-block' : 'none'; } };
  if (ME.role === 'owner') { set('items', ALERT.awaiting); set('report', ALERT.unread); set('suppliers', ALERT.pending_suppliers || 0); } else set('tasks', ALERT.unread);
}
async function checkAlerts() {
  if (!ME || ME.pending) return;
  try {
    const A = await api('/api/alerts');
    const first = ALERT.last_id === null;
    const fresh = !first && A.last_id > ALERT.last_id && A.unread > 0;
    const moreWaiting = !first && A.awaiting > ALERT.awaiting;
    ALERT = A; paintBadges();
    if (fresh || moreWaiting) {
      ding();
      const text = (A.latest && A.latest.text) || T.awaitingAlert.replace('{n}', A.awaiting);
      toast(text, A.latest && A.latest.item_id ? '#/items/' + A.latest.item_id : null);
      if (document.hidden && !PUSH_OK) osNotify(text, A.latest && A.latest.item_id); // with push on, the server already showed it
      if (!document.querySelector('.modal') && ['items', 'tasks'].includes(route().page)) render(); // show the new state right away
    }
  } catch { /* offline */ }
}
function notifyCard() {
  if (!('Notification' in window)) return h('div', { class: 'notice' }, '🔔 ' + T.notifNoSupport);
  if (Notification.permission === 'granted') return h('div', { class: 'notice row between' }, h('span', {}, '🔔 ' + T.notifReady),
    h('button', { class: 'btn small', onclick: (e) => testNotification(e.currentTarget) }, T.pushTest));
  return h('div', { class: 'notice row between' }, h('span', {}, '🔔 ' + (Notification.permission === 'denied' ? T.notifBlocked : T.notifAsk)),
    Notification.permission === 'denied' ? null : h('button', { class: 'btn small primary', onclick: enableNotifications }, T.notifOn));
}

// WeChat notifications (PushPlus): the agent's phone in China gets a WeChat message for each new request and chat
function wechatCard() {
  if (ME.wechat) return h('div', { class: 'good row between' }, h('span', {}, '💬 ' + T.wxOn),
    h('button', { class: 'btn small', onclick: async () => { await api('/api/me/wechat', { method: 'POST', body: { token: '' } }); ME.wechat = false; render(); } }, T.wxOff));
  const inp = h('input', { placeholder: 'token', autocomplete: 'off', style: 'direction:ltr' });
  const btn = h('button', { class: 'btn primary', onclick: async () => {
    btn.disabled = true;
    try { await api('/api/me/wechat', { method: 'POST', body: { token: inp.value } }); ME.wechat = true; toast(T.wxSaved); render(); }
    catch (e) { alertBox(T.wxFail + (e.data && e.data.msg ? ' (' + e.data.msg + ')' : '')); }
    btn.disabled = false;
  }, style: 'white-space:nowrap' }, T.wxSave);
  return h('div', { class: 'card', style: 'border:2px solid #07c160' }, h('b', {}, '💬 ' + T.wxTitle),
    h('div', {}, T.wxStep1, ' ', h('a', { href: 'https://www.pushplus.plus/', target: '_blank', rel: 'noopener', style: 'direction:ltr' }, 'www.pushplus.plus')),
    h('div', {}, T.wxStep2), h('div', {}, T.wxStep3),
    h('div', { class: 'row', style: 'gap:8px;margin-top:6px' }, inp, btn));
}

function shell(title, sub, body, extra) {
  T = langT();
  document.documentElement.lang = LANG() === 'zh' ? 'zh-CN' : LANG();
  document.documentElement.dir = T.dir;
  const { page } = route();
  $app.replaceChildren(
    h('header', { class: 'top' }, h('div', { class: 'grow' }, h('h1', {}, title), sub ? h('div', { class: 'sub' }, sub) : null),
      ME.role === 'agent' ? h('button', { class: 'btn small', onclick: async () => { const lang = LANG() === 'zh' ? 'en' : 'zh'; await api('/api/me/lang', { method: 'POST', body: { lang } }); ME.lang = lang; render(); } }, LANG() === 'zh' ? 'English' : '中文') : null,
      h('button', { class: 'btn small', onclick: async () => { await api('/api/logout', { method: 'POST' }); ME = null; render(); } }, T.logout)),
    h('main', {}, body),
    ...(extra ? [extra] : []),
    h('nav', { class: 'tabs' }, tabsFor().map(t => h('a', { href: '#/' + t, class: page === t ? 'on' : '', 'data-tab': t }, T.tabs[t], h('i', { class: 'tbadge' }))))
  );
  paintBadges();
}

async function render() {
  clearInterval(POLL); POLL = null;
  document.querySelectorAll('.modal').forEach(m => m.remove()); // a dialog left open must not cover the next page
  if (!ME) return renderLogin();
  T = langT(); // set before building the page body, not only in shell()
  if (ME.pending) return renderPending();
  const { page, id } = route();
  if (ME.role === 'owner') setTimeout(devicesBanner, 0);
  try {
    if (page === 'chat') return await renderChat();
    if (page === 'items' && id) return await renderItem(Number(id));
    if (page === 'items') return await renderItems();
    if (page === 'tasks') return await renderTasks();
    if (page === 'suppliers') return await renderSuppliers();
    if (page === 'ledger') return await renderLedger();
    if (page === 'report') return await renderReport();
    location.hash = '#/' + tabsFor()[0];
  } catch (e) {
    if (e.status === 404 && page === 'items' && id) { location.hash = '#/items'; return; } // e.g. the order went to another agent
    console.error(e);
  }
}

// ---------- login ----------
function renderLogin() {
  T = I18N.ar; document.documentElement.dir = 'rtl';
  let role = 'owner';
  const pin = h('input', { type: 'password', inputmode: 'numeric', autocomplete: 'current-password', id: 'pin' });
  const err = h('div', { class: 'err' });
  const chips = h('div', { class: 'row' },
    h('button', { class: 'chip on', onclick: (e) => { role = 'owner'; sel(e); } }, 'د. محمود'),
    h('button', { class: 'chip', onclick: (e) => { role = 'agent'; sel(e); } }, 'Agent · 代理'));
  function sel(e) { chips.querySelectorAll('.chip').forEach(c => c.classList.remove('on')); e.target.classList.add('on'); }
  $app.replaceChildren(h('header', { class: 'top' }, h('h1', {}, 'متابعة الشراء من الصين · China Purchase Tracker')),
    h('main', {}, h('div', { class: 'card' }, h('div', {}, 'من أنت؟ · Who are you? · 你是谁？'), chips,
      h('label', { for: 'pin' }, 'الرقم السري · PIN · 密码', pin), err,
      h('button', { class: 'btn primary', onclick: async () => {
        try {
          let dev = null; try { dev = localStorage.getItem('dev'); } catch { /* private mode */ }
          const r = await api('/api/login', { method: 'POST', body: { role, pin: pin.value, dev } });
          try { if (r && r.dev) localStorage.setItem('dev', r.dev); } catch { /* private mode */ } ME = await api('/api/me'); location.hash = ''; render(); }
        catch (e) {
          err.textContent = e.status === 429 ? 'محاولات غلط كتير، جرّب بعد ' + Math.ceil((e.data.retry_after || 900) / 60) + ' دقيقة · Too many tries, wait ' + Math.ceil((e.data.retry_after || 900) / 60) + ' min'
            : 'الرقم السري غير صحيح · Wrong PIN';
        }
      } }, 'دخول · Log in · 登录'))));
}

// ---------- new device waiting for Dr. Mahmoud's approval ----------
function renderPending() {
  document.documentElement.dir = ME.role === 'owner' ? 'rtl' : 'ltr';
  const owner = ME.role === 'owner';
  const text = ME.rejected ? (owner ? 'الجهاز ده اترفض.' : 'This device was not approved by Dr. Mahmoud.\n此设备未被 Mahmoud 医生批准。')
    : (owner ? 'الجهاز ده جديد. افتح البرنامج من موبايلك المعتاد ووافق عليه من «التقرير».' : 'This is a new device. Dr. Mahmoud must approve it before you can use the app. Please ask him; this page opens by itself once he approves.\n这是新设备，需要 Mahmoud 医生批准后才能使用。请联系他，批准后此页面会自动打开。');
  $app.replaceChildren(h('header', { class: 'top' }, h('h1', {}, owner ? 'مستني الموافقة' : 'Waiting for approval · 等待批准')),
    h('main', {}, h('div', { class: ME.rejected ? 'alert' : 'notice' }, h('div', { style: 'font-size:40px' }, ME.rejected ? '⛔' : '⏳'), h('div', { style: 'white-space:pre-wrap' }, text)),
      h('button', { class: 'btn', onclick: async () => { await api('/api/logout', { method: 'POST' }).catch(() => {}); ME = null; render(); } }, owner ? 'خروج' : 'Log out')));
  POLL = setInterval(async () => { try { const me = await api('/api/me'); if (!me.pending) { ME = me; render(); } else if (me.rejected !== ME.rejected) { ME = me; render(); } } catch { /* offline */ } }, 5000);
}
// Banner on every page while a new device waits for approval
async function devicesBanner() {
  try {
    const list = await api('/api/devices');
    const n = list.filter(d => d.status === 'pending').length;
    const main = document.querySelector('main');
    if (!n || !main || main.querySelector('.devbanner')) return;
    main.prepend(h('a', { href: '#/report', class: 'alert devbanner', style: 'text-decoration:none;display:block' }, '📱 ' + T.devPendingBanner.replace('{n}', fmt(n))));
  } catch { /* ignore */ }
}

// ---------- voice messages ----------
// Tap 🎤 to start, tap again to send, ✕ to cancel. Recorded small (about 24 kbit/s), up to 3 minutes.
function voiceButton(onDone) {
  let rec = null, stream = null, chunks = [], timer = null, started = 0, cancelled = false;
  const btn = h('button', { class: 'btn', 'aria-label': T.voice }, '🎤');
  const cancel = h('button', { class: 'btn small', style: 'display:none', 'aria-label': T.cancel }, '✕');
  const reset = () => { clearInterval(timer); if (stream) stream.getTracks().forEach(t => t.stop()); stream = rec = null; btn.classList.remove('rec'); btn.textContent = '🎤'; cancel.style.display = 'none'; };
  const stop = (send) => { cancelled = !send; if (rec && rec.state !== 'inactive') rec.stop(); else reset(); };
  const tick = () => { const s = Math.floor((Date.now() - started) / 1000); btn.textContent = '⏺ ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') + ' · ' + T.recording; if (s >= 180) stop(true); };
  btn.addEventListener('click', async () => {
    if (rec) return stop(true);
    if (!navigator.mediaDevices || !window.MediaRecorder) return alertBox(T.micDenied);
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch { return alertBox(T.micDenied); }
    const type = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm'].find(t => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t));
    rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 24000 });
    chunks = []; cancelled = false;
    rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      const mime = (rec.mimeType || type || 'audio/webm').split(';')[0];
      const blob = new Blob(chunks, { type: mime }), long = Date.now() - started;
      reset();
      if (!cancelled && blob.size && long > 700) onDone(blob);
    };
    rec.start(); started = Date.now(); btn.classList.add('rec'); cancel.style.display = ''; tick(); timer = setInterval(tick, 500);
  });
  cancel.addEventListener('click', () => stop(false));
  return [btn, cancel];
}

// ---------- search inside the chats ----------
// Same rules as the server: no case, no Arabic diacritics, أ/إ/آ = ا, ة = ه, ى = ي, Arabic digits = 0-9
function normChar(c) {
  if (/[ً-ْٰـ]/.test(c)) return '';
  if (/[أإآٱ]/.test(c)) return 'ا';
  if (c === 'ة') return 'ه';
  if (c === 'ى' || c === 'ئ') return 'ي';
  if (c === 'ؤ') return 'و';
  if (/[٠-٩]/.test(c)) return String(c.charCodeAt(0) - 0x660);
  return c.toLowerCase();
}
const searchWords = (q) => [...String(q || '')].map(normChar).join('').split(/\s+/).filter(Boolean);
// Text with the search words wrapped in <mark>; cut to a short piece around the first match when `cut` is set
function markText(text, q, cut) {
  text = String(text || '');
  const chars = [...text], map = [];
  let n = '';
  chars.forEach((c, i) => { const x = normChar(c); for (const _ of x) map.push(i); n += x; });
  const hits = [];
  for (const w of searchWords(q)) { let k = n.indexOf(w); while (k >= 0) { hits.push([map[k], map[k + w.length - 1] + 1]); k = n.indexOf(w, k + w.length); } }
  hits.sort((a, b) => a[0] - b[0]);
  let from = 0, to = chars.length;
  if (cut && chars.length > 120) { const f = hits.length ? hits[0][0] : 0; from = Math.max(0, f - 40); to = Math.min(chars.length, from + 120); }
  const out = from > 0 ? ['…'] : [];
  let pos = from;
  for (const [a, b] of hits) {
    if (b <= pos || a >= to) continue;
    const s = Math.max(a, pos), e = Math.min(b, to);
    if (s > pos) out.push(chars.slice(pos, s).join(''));
    out.push(h('mark', {}, chars.slice(s, e).join('')));
    pos = e;
  }
  if (pos < to) out.push(chars.slice(pos, to).join(''));
  if (to < chars.length) out.push('…');
  return out;
}
function searchDialog(ag, onOpen) {
  let scope = MULTI() ? 'all' : ag, timer = null, seq = 0;
  const input = h('input', { type: 'search', placeholder: T.searchHint, dir: 'auto', class: 'searchbox', 'aria-label': T.search });
  const results = h('div', { class: 'sresults' });
  const scopes = MULTI() ? h('div', { class: 'chips' }, [['all', T.searchAll], [ag, agentNameOf(ag)]].map(([v, label]) =>
    h('button', { class: 'chip' + (v === scope ? ' on' : ''), onclick: (e) => { scope = v; e.currentTarget.parentNode.querySelectorAll('.chip').forEach(c => c.classList.remove('on')); e.currentTarget.classList.add('on'); go(); } }, label))) : null;
  const go = async () => {
    const q = input.value.trim(), my = ++seq;
    if (!q) return results.replaceChildren();
    results.replaceChildren(h('div', { class: 'muted' }, '…'));
    let list = [];
    try { list = await api('/api/messages/search?q=' + encodeURIComponent(q) + '&agent=' + scope); } catch { /* offline */ }
    if (my !== seq) return;
    if (!list.length) return results.replaceChildren(h('div', { class: 'muted' }, T.searchNone));
    results.replaceChildren(h('div', { class: 'muted' }, T.searchCount.replace('{n}', fmt(list.length) + (list.length >= 100 ? '+' : ''))), ...list.map(m => {
      const show = searchWords(q).every(w => [...msgText(m)].map(normChar).join('').includes(w)) ? msgText(m) : m.hit;
      const who = m.by_role === 'owner' ? T.owner : (ME.role === 'owner' ? agentNameOf(m.agent_id) : T.agent);
      return h('button', { class: 'sres', onclick: () => { md.remove(); onOpen(m, q); } },
        h('div', { class: 'meta' }, (scope === 'all' && m.by_role === 'owner' ? '💬 ' + agentNameOf(m.agent_id) + ' · ' : '') + who + ' · ' + when(m.created_at)),
        h('div', { dir: 'auto' }, markText(show, q, true)));
    }));
  };
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(go, 300); });
  const md = modal(h('div', { class: 'row' }, h('b', { class: 'grow' }, '🔍 ' + T.search), h('button', { class: 'btn small', onclick: () => md.remove() }, '✕')), input, scopes, results);
  md.classList.add('top');
  setTimeout(() => input.focus(), 50);
}

// ---------- chat ----------
async function renderChat() {
  const ag = ME.role === 'owner' ? curAgent() : null;
  const list = h('div', { class: 'chat' });
  const shown = new Map();
  LAST_MSG = 0;
  let SINCE = '';
  // Big, full-width box that grows with the text (up to about 6 lines)
  const input = h('textarea', { placeholder: ME.ai ? T.typeMsgAi : T.typeMsg, 'aria-label': T.typeMsg, rows: 2, dir: 'auto', class: 'msgbox' });
  const grow = () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 170) + 'px'; };
  input.addEventListener('input', grow);
  const sendText = async () => { if (!input.value.trim()) return; await api('/api/messages', { method: 'POST', body: { body: input.value, agent_id: ag } }); input.value = ''; grow(); await poll(); };
  // Enter sends on a computer; on a phone Enter makes a new line and the Send button sends
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && matchMedia('(pointer:fine)').matches) { e.preventDefault(); sendText(); } });
  const composer = h('div', { class: 'composer' }, input, h('div', { class: 'row' },
    h('button', { class: 'btn', 'aria-label': T.photo, onclick: () => pickFile('image/*,video/*', async (fs) => { fs = await editImages(fs); if (!fs) return; await uploadMany(fs, (file) => api('/api/messages', { method: 'POST', body: { file, body: '', agent_id: ag } })); await poll(); }, true) }, '📷'),
    ...voiceButton(async (blob) => { await uploadMany([blob], (file) => api('/api/messages', { method: 'POST', body: { file, body: '', agent_id: ag } })); await poll(); }),
    ME.role === 'owner' ? h('button', { class: 'btn', onclick: () => newItemDialog(ag) }, '+ ' + T.newItem) : null,
    ME.role === 'owner' ? h('button', { class: 'btn', 'aria-label': T.xlsImport, onclick: () => importSheetDialog(ag) }, '📊 ' + T.xlsShort) : null,
    h('span', { class: 'grow' }), h('button', { class: 'btn primary', style: 'min-width:96px', onclick: sendText }, T.send)));
  const presence = h('div', { class: 'presence grow' });
  const bal = h('div');
  const openHit = (m, q) => { if (ME.role === 'owner' && m.agent_id !== ag) { JUMP = { id: m.id, q }; setAgent(m.agent_id); return render(); } jumpTo(m.id, q); };
  const searchBtn = h('button', { class: 'btn small', 'aria-label': T.search, onclick: () => searchDialog(ag, openHit) }, '🔍 ' + T.search);
  const older = h('button', { class: 'btn small older', style: 'display:none', onclick: () => loadOlder() }, '⬆ ' + T.olderMsgs);
  shell(T.tabs.chat, ME.role === 'owner' ? agentNameOf(ag) + ' + ' + T.owner : 'Dr. Mahmoud', [agentChips(ag, () => render()), h('div', { class: 'row' }, presence, searchBtn), bal, older, list, h('div', { style: 'height:150px' })], composer);
  const showPresence = async () => {
    try {
      const P = await api('/api/presence');
      const me = ME.role === 'owner' ? P.people.find(x => x.id === ag) : P.people[0];
      const pr = presenceText(me && me.last_seen, P.now);
      presence.replaceChildren(presenceDot(pr.on), ' ' + (ME.role === 'owner' ? agentNameOf(ag) : 'Dr. Mahmoud') + ': ' + pr.text);
      for (const x of P.people) { const c = document.querySelector(`.chip[data-agent="${x.id}"] .pdot`); if (c) c.classList.toggle('on', presenceText(x.last_seen, P.now).on); }
    } catch { /* offline */ }
  };
  showPresence();
  // A picture that finishes loading makes the chat taller: stay at the bottom if you were there
  const keepBottom = () => { if (document.body.scrollHeight - window.scrollY - window.innerHeight < 400) window.scrollTo(0, document.body.scrollHeight); };
  let tick = 0;
  async function poll() {
    // Re-read the last few messages too, so translations that arrive later replace the original text
    const seen = document.visibilityState === 'visible' ? '&seen=1' : '';
    const msgs = await api('/api/messages?after=' + LAST_MSG + '&since=' + encodeURIComponent(SINCE || '9') + seen + (ag ? '&agent=' + ag : ''));
    let added = false;
    for (const m of msgs) {
      if (m.updated_at && (!SINCE || m.updated_at > SINCE)) SINCE = m.updated_at;
      const sig = [m.id, msgText(m), m.delivered_at, m.read_at, m.edited_at].join('|');
      const old = shown.get(m.id);
      if (old && old.sig === sig) continue;
      if (!old) added = true;
      LAST_MSG = Math.max(LAST_MSG, m.id);
      const el = msgEl(m);
      if (old) old.el.replaceWith(el); else list.append(el);
      shown.set(m.id, { el, sig });
      if (FIRST === null || m.id < FIRST) FIRST = m.id;
    }
    if (FIRST_LOAD) { FIRST_LOAD = false; if (msgs.length >= 200) older.style.display = ''; }
    if (added && !JUMP) window.scrollTo(0, document.body.scrollHeight);
  }
  function msgEl(m, q) {
      const cls = m.by_role === 'system' ? 'system' : m.by_role === ME.role ? 'me' : 'them';
      const who = m.by_role === 'system' ? '🤖' : m.by_role === 'owner' ? T.owner : (ME.role === 'owner' ? agentNameOf(m.agent_id) : T.agent);
      const el = (h('div', { class: 'msg ' + cls },
        m.file ? (isAudio(m.file) ? h('audio', { controls: true, preload: 'none', src: fileUrl(m.file), class: 'voice' }) : isImg(m.file) ? h('a', { href: fileUrl(m.file), target: '_blank' }, h('img', { loading: 'lazy', decoding: 'async', src: fileUrl(m.file), alt: '', onload: keepBottom })) : isVid(m.file) ? h('video', { controls: true, playsinline: true, preload: 'metadata', src: fileUrl(m.file) + '#t=0.1', class: 'chatvid' }) : h('a', { href: fileUrl(m.file), target: '_blank' }, '📎')) : null,
        msgText(m) ? h('div', {}, q ? markText(msgText(m), q) : msgText(m)) : null,
        m.by_role !== 'system' && m.by_role !== ME.role && msgText(m) !== m.body && m.body ? h('div', { class: 'muted', style: 'margin-top:4px' }, q ? markText(m.body, q) : m.body) : null,
        m.item_id ? h('a', { href: '#/items/' + m.item_id }, '#' + m.item_id + ' ›') : null,
        h('div', { class: 'meta' }, who + ' · ' + when(m.created_at) + (m.edited_at ? ' · ' + T.edited : ''),
          cls === 'me' ? ticks(m) : null,
          cls === 'me' && m.kind === 'text' && m.body ? h('button', { class: 'editmsg', 'aria-label': T.editMsg, onclick: () => editMsgDialog(m, poll) }, '✏️') : null)));
      el.dataset.id = m.id;
      return el;
  }
  // Older messages go on top; keep the screen where it was
  async function addOlder(msgs) {
    const before = document.body.scrollHeight;
    const frag = document.createDocumentFragment();
    for (const m of msgs) {
      if (shown.has(m.id)) continue;
      const el = msgEl(m);
      frag.append(el);
      shown.set(m.id, { el, sig: [m.id, msgText(m), m.delivered_at, m.read_at, m.edited_at].join('|') });
      if (FIRST === null || m.id < FIRST) FIRST = m.id;
    }
    list.prepend(frag);
    return document.body.scrollHeight - before;
  }
  async function loadOlder() {
    if (FIRST === null) return;
    const msgs = await api('/api/messages?before=' + FIRST + (ag ? '&agent=' + ag : ''));
    window.scrollBy(0, await addOlder(msgs));
    if (msgs.length < 100) older.style.display = 'none';
  }
  // Open a search result: load back to it if needed, scroll to it, light it up and mark the words
  async function jumpTo(id, q) {
    JUMP = null;
    if (!shown.has(id) && FIRST !== null && id < FIRST) {
      try { await addOlder(await api('/api/messages?before=' + FIRST + '&from=' + Math.max(1, id - 5) + (ag ? '&agent=' + ag : ''))); } catch { /* offline */ }
    }
    const it = shown.get(id);
    if (!it) return;
    document.querySelectorAll('.msg.hit').forEach(x => x.classList.remove('hit'));
    const m = (await api('/api/messages?before=' + (id + 1) + '&from=' + id + (ag ? '&agent=' + ag : '')).catch(() => []))[0];
    const el = m ? msgEl(m, q) : it.el;
    if (el !== it.el) { it.el.replaceWith(el); it.el = el; it.sig = ''; } // sig '' = draw it plain again on the next change
    el.classList.add('hit');
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setTimeout(() => el.classList.remove('hit'), 4000);
  }
  let FIRST = null, FIRST_LOAD = true;
  await poll();
  if (JUMP) await jumpTo(JUMP.id, JUMP.q);
  let busy = false; // skip a round while the last one is still loading, or while the app is in the background
  POLL = setInterval(async () => { if (busy || document.hidden) return; busy = true; try { await poll(); if (++tick % 4 === 0) { await showPresence(); await showBal(); } } catch { /* offline */ } finally { busy = false; } }, 4000);
}

// ---------- photo editor (before sending): draw, arrows, boxes, text, crop ----------
// Works on the phone with a finger. Each photo opens in turn; ✓ sends the edited copy.
async function editImages(files) {
  const out = [];
  for (let i = 0; i < files.length; i++) {
    const r = await editImage(files[i], files.length > 1 ? fmt(i + 1) + '/' + fmt(files.length) : '');
    if (r === null) return null; // cancelled: send nothing
    out.push(r);
  }
  return out;
}
function editImage(file, counter) {
  return new Promise(async (done) => {
    if (!/^image\//.test(file.type || '')) return done(file);
    const url = URL.createObjectURL(file);
    let img;
    try { img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = url; }); }
    catch { URL.revokeObjectURL(url); return done(file); } // a format the browser can't show (e.g. HEIC): send as is
    const s = Math.min(1, 1920 / Math.max(img.naturalWidth, img.naturalHeight));
    const W = Math.round(img.naturalWidth * s), H = Math.round(img.naturalHeight * s);
    const LW = Math.max(3, Math.round(Math.max(W, H) / 140));
    const ops = []; // in image pixels; undo pops the last one
    let tool = 'pen', color = '#E53935', cur = null, cropSel = null;
    const crop = () => { for (let k = ops.length - 1; k >= 0; k--) if (ops[k].t === 'crop') return ops[k].r; return { x: 0, y: 0, w: W, h: H }; };
    const cv = h('canvas', { class: 'ed-canvas' });
    const ctx = cv.getContext('2d');
    const arrow = (a, b, w) => {
      const ang = Math.atan2(b.y - a.y, b.x - a.x), hl = w * 4.5;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(b.x, b.y);
      ctx.lineTo(b.x - hl * Math.cos(ang - 0.45), b.y - hl * Math.sin(ang - 0.45));
      ctx.lineTo(b.x - hl * Math.cos(ang + 0.45), b.y - hl * Math.sin(ang + 0.45)); ctx.closePath(); ctx.fill();
    };
    const drawOp = (o) => {
      ctx.strokeStyle = ctx.fillStyle = o.c; ctx.lineWidth = LW; ctx.lineCap = ctx.lineJoin = 'round';
      if (o.t === 'pen') { ctx.beginPath(); o.p.forEach((q, k) => k ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)); if (o.p.length === 1) ctx.lineTo(o.p[0].x + 0.1, o.p[0].y); ctx.stroke(); }
      if (o.t === 'arrow') arrow(o.a, o.b, LW);
      if (o.t === 'box') ctx.strokeRect(Math.min(o.a.x, o.b.x), Math.min(o.a.y, o.b.y), Math.abs(o.b.x - o.a.x), Math.abs(o.b.y - o.a.y));
      if (o.t === 'text') {
        const fs = Math.round(Math.max(W, H) / 22);
        ctx.font = `bold ${fs}px sans-serif`; ctx.textBaseline = 'top'; ctx.lineWidth = Math.max(2, fs / 7);
        ctx.strokeStyle = o.c === '#FFFFFF' || o.c === '#FDD835' ? '#000' : '#fff';
        o.s.split('\n').forEach((line, k) => { ctx.strokeText(line, o.a.x, o.a.y + k * fs * 1.2); ctx.fillText(line, o.a.x, o.a.y + k * fs * 1.2); });
      }
    };
    const paint = () => {
      const c = tool === 'crop' ? { x: 0, y: 0, w: W, h: H } : crop();
      if (cv.width !== c.w || cv.height !== c.h) { cv.width = c.w; cv.height = c.h; }
      ctx.setTransform(1, 0, 0, 1, -c.x, -c.y);
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H); ctx.drawImage(img, 0, 0, W, H);
      for (const o of ops) if (o.t !== 'crop') drawOp(o);
      if (cur) drawOp(cur);
      if (tool === 'crop') {
        const r = cropSel || crop();
        ctx.fillStyle = 'rgba(0,0,0,.55)';
        ctx.fillRect(0, 0, W, r.y); ctx.fillRect(0, r.y + r.h, W, H - r.y - r.h); ctx.fillRect(0, r.y, r.x, r.h); ctx.fillRect(r.x + r.w, r.y, W - r.x - r.w, r.h);
        ctx.strokeStyle = '#fff'; ctx.lineWidth = LW / 1.5; ctx.setLineDash([LW * 3, LW * 2]); ctx.strokeRect(r.x, r.y, r.w, r.h); ctx.setLineDash([]);
      }
    };
    const pt = (e) => { const b = cv.getBoundingClientRect(), c = tool === 'crop' ? { x: 0, y: 0, w: W, h: H } : crop(); return { x: Math.max(0, Math.min(W, c.x + (e.clientX - b.left) / b.width * c.w)), y: Math.max(0, Math.min(H, c.y + (e.clientY - b.top) / b.height * c.h)) }; };
    cv.addEventListener('pointerdown', (e) => {
      e.preventDefault(); cv.setPointerCapture(e.pointerId);
      const p = pt(e);
      if (tool === 'text') return askText(p);
      if (tool === 'crop') { cur = null; cropSel = { x: p.x, y: p.y, w: 0, h: 0, a: p }; return paint(); }
      cur = tool === 'pen' ? { t: 'pen', c: color, p: [p] } : { t: tool, c: color, a: p, b: p };
      paint();
    });
    cv.addEventListener('pointermove', (e) => {
      if (tool === 'crop' && cropSel && cropSel.a) { const p = pt(e), a = cropSel.a; cropSel = { a, x: Math.min(a.x, p.x), y: Math.min(a.y, p.y), w: Math.abs(p.x - a.x), h: Math.abs(p.y - a.y) }; return paint(); }
      if (!cur) return;
      const p = pt(e);
      if (cur.t === 'pen') cur.p.push(p); else cur.b = p;
      paint();
    });
    const up = () => {
      if (tool === 'crop' && cropSel) { cropSel.a = null; return; }
      if (cur) { ops.push(cur); cur = null; paint(); }
    };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    const askText = (p) => {
      const box = h('textarea', { rows: 2, dir: 'auto', class: 'msgbox', style: 'width:100%' });
      const md = modal(h('b', {}, T.edText), box, h('div', { class: 'row' },
        h('button', { class: 'btn primary', onclick: () => { if (box.value.trim()) { ops.push({ t: 'text', c: color, a: p, s: box.value.trim() }); paint(); } md.remove(); } }, T.save),
        h('button', { class: 'btn', onclick: () => md.remove() }, T.cancel)));
      md.style.zIndex = 30; setTimeout(() => box.focus(), 50);
    };
    const toolBtns = {};
    const cropBar = h('div', { class: 'ed-row', style: 'display:none' },
      h('button', { class: 'btn primary', onclick: () => { if (cropSel && cropSel.w > 20 && cropSel.h > 20) ops.push({ t: 'crop', r: { x: Math.round(cropSel.x), y: Math.round(cropSel.y), w: Math.round(cropSel.w), h: Math.round(cropSel.h) } }); setTool('pen'); } }, '✓ ' + T.edCropOk),
      h('button', { class: 'btn', onclick: () => setTool('pen') }, T.cancel));
    const setTool = (t) => {
      tool = t; cropSel = null; cur = null;
      for (const [k, b] of Object.entries(toolBtns)) b.classList.toggle('on', k === t);
      cropBar.style.display = t === 'crop' ? '' : 'none';
      paint();
    };
    const tb = (t, icon, label) => (toolBtns[t] = h('button', { class: 'ed-tool', 'aria-label': label, title: label, onclick: () => setTool(t) }, icon, h('small', {}, label)));
    const colors = ['#E53935', '#FDD835', '#43A047', '#1E88E5', '#FFFFFF', '#000000'];
    const sw = colors.map(c => h('button', { class: 'ed-color' + (c === color ? ' on' : ''), style: 'background:' + c, 'aria-label': c, onclick: (e) => { color = c; sw.forEach(x => x.classList.remove('on')); e.currentTarget.classList.add('on'); } }));
    const close = (val) => { URL.revokeObjectURL(url); wrap.remove(); done(val); };
    const finish = () => {
      if (!ops.length) return close(file); // nothing changed: send the original
      tool = 'done'; paint();
      cv.toBlob((b) => close(b || file), 'image/jpeg', 0.88);
    };
    const wrap = h('div', { class: 'ed-wrap' },
      h('div', { class: 'ed-row between' },
        h('button', { class: 'btn', onclick: () => close(null) }, '✕ ' + T.cancel),
        h('b', { style: 'color:#fff' }, counter || ''),
        h('button', { class: 'btn', onclick: () => { ops.pop(); paint(); } }, '↩️ ' + T.edUndo),
        h('button', { class: 'btn primary', onclick: finish }, '✓ ' + T.send)),
      h('div', { class: 'ed-stage' }, cv),
      cropBar,
      h('div', { class: 'ed-row' }, ...sw),
      h('div', { class: 'ed-row' }, tb('pen', '✏️', T.edPen), tb('arrow', '➡️', T.edArrow), tb('box', '⬜', T.edBox), tb('text', '🔤', T.edText), tb('crop', '✂️', T.edCrop)));
    document.body.append(wrap);
    setTool('pen');
  });
}

// WhatsApp-style ticks on my own messages: ✓ sent, ✓✓ gray delivered, ✓✓ blue seen
function ticks(m) {
  const st = m.read_at ? 'read' : m.delivered_at ? 'delivered' : 'sent';
  return h('span', { class: 'ticks ' + st, title: T['tick_' + st] + (m.read_at ? ' ' + when(m.read_at) : '') }, st === 'sent' ? '✓' : '✓✓');
}
function editMsgDialog(m, after) {
  const box = h('textarea', { class: 'msgbox', rows: 4, dir: 'auto', style: 'width:100%' });
  box.value = m.body;
  const md = modal(h('b', {}, T.editMsg), box, h('div', { class: 'row', style: 'margin-top:10px' },
    h('button', { class: 'btn primary', onclick: async () => {
      if (!box.value.trim()) return;
      try { await api('/api/messages/' + m.id, { method: 'PATCH', body: { body: box.value } }); md.remove(); await after(); } catch { alertBox(T.editFail); }
    } }, T.save),
    h('button', { class: 'btn', onclick: () => md.remove() }, T.cancel)));
  setTimeout(() => box.focus(), 50);
}

function newItemDialog(ag) {
  let files = []; // uploaded photos and videos, in order; the first photo is the product photo
  const [pick, picked] = agentPicker([ag || curAgent()], T.sendTo);
  const title = h('input', { id: 'ni-title' }), qty = h('input', { id: 'ni-qty', type: 'number', min: '1', value: '1' }), link = h('input', { id: 'ni-link', type: 'url' });
  const prev = h('div', { class: 'nimedia' });
  const draw = () => prev.replaceChildren(...files.map((f, i) => h('span', { class: 'nicell' }, mediaThumb(f, 'thumb'),
    i === files.findIndex(isImg) ? h('i', { class: 'nimain' }, '⭐') : null,
    h('button', { class: 'nix', 'aria-label': T.phRemove, onclick: () => { files.splice(i, 1); draw(); } }, '✕'))));
  const add = () => pickFile('image/*,video/*', async (fs) => {
    const ed = await editImages(fs); if (!ed) return;
    const up = await uploadMany(ed, () => {});
    files = files.concat(up); draw();
  }, true);
  const m = modal(h('h2', { style: 'margin:0;font-size:17px' }, T.newItemTitle),
    h('button', { class: 'btn', onclick: add }, '📷 ' + T.phAddMany), h('div', { class: 'muted', style: 'font-size:12px' }, T.phManyHint), prev,
    h('label', { for: 'ni-title' }, T.title, title), h('label', { for: 'ni-qty' }, T.qty, qty), h('label', { for: 'ni-link' }, T.link, link), pick,
    h('div', { class: 'row' }, h('button', { class: 'btn primary grow', onclick: async () => {
      if (!title.value.trim() && !files.length) return;
      const ids = picked(); if (!ids.length) return;
      const file = files.find(isImg) || null, media = files.filter(f => f !== file);
      const r = await api('/api/messages', { method: 'POST', body: { new_item: true, title: title.value, body: title.value, qty: qty.value, link: link.value, file, media, agent_ids: ids, agent_id: ids[0] } });
      m.remove(); location.hash = '#/items/' + r.item_id;
    } }, T.create), h('button', { class: 'btn', onclick: () => m.remove() }, T.cancel)));
}

// An Excel or CSV list (photo, part name, quantity on each row): read it, let Dr. Mahmoud check the rows, then create them all
function importSheetDialog(ag) {
  const status = h('div', { class: 'muted' }, T.xlsHelp);
  const bar = h('div', { style: 'display:none;height:8px;background:#DCE6E2;border-radius:4px;overflow:hidden' }, h('i', { style: 'display:block;height:100%;width:0;background:#0E7C66;transition:width .2s' }));
  const body = h('div', { style: 'display:flex;flex-direction:column;gap:8px' });
  const m = modal(h('h2', { style: 'margin:0;font-size:17px' }, '📊 ' + T.xlsImport), status, bar, body,
    h('div', { class: 'row' }, h('button', { class: 'btn primary grow', id: 'xls-pick', onclick: () => choose() }, '📂 ' + T.xlsPick), h('button', { class: 'btn', onclick: () => m.remove() }, T.cancel)));
  const choose = () => pickFile('.xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv', (f) => read(f));
  const read = (f) => {
    status.textContent = T.xlsReading; status.className = 'muted'; bar.style.display = ''; body.replaceChildren();
    const x = new XMLHttpRequest();
    x.open('POST', '/api/import/sheet?name=' + encodeURIComponent(f.name || '')); x.timeout = 10 * 60 * 1000;
    x.setRequestHeader('content-type', 'application/octet-stream');
    x.upload.onprogress = (e) => { if (e.lengthComputable) bar.firstChild.style.width = Math.round(e.loaded / e.total * 100) + '%'; };
    x.onload = () => {
      bar.style.display = 'none';
      let d = {}; try { d = JSON.parse(x.responseText); } catch { /* shown below */ }
      if (x.status !== 200) { status.textContent = d.error === 'old_xls' ? T.xlsOld : d.error === 'too_large' ? T.xlsBig : T.xlsBad; status.className = 'err'; return; }
      show(d);
    };
    x.onerror = x.ontimeout = () => { bar.style.display = 'none'; status.textContent = T.xlsNet; status.className = 'err'; };
    x.send(f);
  };
  const show = (d) => {
    if (!d.rows.length) { status.textContent = T.xlsNone; status.className = 'err'; return; }
    const pics = d.rows.filter(r => r.image).length;
    status.textContent = T.xlsFound.replace('{n}', fmt(d.rows.length)).replace('{p}', fmt(pics)) + (d.total > d.rows.length ? ' ' + T.xlsMax.replace('{n}', fmt(d.rows.length)) : '');
    status.className = ''; status.style.fontWeight = '600';
    const lines = d.rows.map(r => {
      const on = h('input', { type: 'checkbox', checked: true, style: 'width:22px;min-height:22px;flex-shrink:0', 'aria-label': T.xlsRow + ' ' + r.row });
      const title = h('input', { value: r.title, placeholder: T.title, style: 'min-width:0' });
      const qty = h('input', { type: 'number', min: '1', value: String(r.qty || 1), style: 'width:76px', 'aria-label': T.qty });
      const el = h('div', { class: 'card', style: 'flex-direction:row;align-items:center;gap:8px;padding:8px' }, on,
        r.image ? h('img', { loading: 'lazy', decoding: 'async', class: 'thumb', src: fileUrl(r.image), alt: '' }) : h('div', { class: 'thumb' }, T.xlsNoPic),
        h('div', { class: 'grow', style: 'display:flex;flex-direction:column;gap:4px;min-width:0' }, title,
          h('div', { class: 'row', style: 'align-items:center;gap:6px' }, h('span', { class: 'muted' }, T.qty), qty, h('span', { class: 'muted', style: 'margin-inline-start:auto' }, T.xlsRow + ' ' + r.row))));
      return { r, on, title, qty, el };
    });
    const [pick, picked] = agentPicker([ag || curAgent()], T.sendTo);
    const go = h('button', { class: 'btn primary grow' });
    const count = () => { const n = lines.filter(l => l.on.checked).length; go.textContent = T.xlsCreate.replace('{n}', fmt(n)); go.disabled = !n; };
    lines.forEach(l => l.on.addEventListener('change', count)); count();
    go.onclick = async () => {
      const ids = picked(); if (!ids.length) return;
      const rows = lines.filter(l => l.on.checked).map(l => ({ title: l.title.value, qty: l.qty.value, link: l.r.link, image: l.r.image }));
      go.disabled = true; go.textContent = T.xlsSaving;
      try { const res = await api('/api/items/bulk', { method: 'POST', body: { rows, agent_ids: ids, agent_id: ids[0] } }); m.remove(); FILTER = 'all'; location.hash = '#/items'; toast(T.xlsDone.replace('{n}', fmt(res.item_ids.length)), '#/items'); render(); }
      catch { go.disabled = false; count(); alertBox(T.xlsNet); }
    };
    const pickBtn = m.querySelector('#xls-pick'); pickBtn.textContent = '📂 ' + T.xlsOther; pickBtn.classList.remove('primary');
    body.replaceChildren(h('div', { style: 'display:flex;flex-direction:column;gap:8px;max-height:52vh;overflow:auto' }, lines.map(l => l.el)), pick || '', h('div', { class: 'row' }, go));
  };
  choose();
}

// ---------- items ----------
let FILTER = 'all';
const GROUPS = { all: null, requested: ['requested'], bought: ['bought'], arrived: ['arrived'] };
const GROUP_LABEL = () => ({ all: T.all, ...T.status });

async function renderItems() {
  const items = await api('/api/items');
  const needsMe = (i) => ME.role === 'owner' && i.status === 'requested' && i.quotes.some(x => x.status === 'offered') && !i.quotes.some(x => x.status === 'approved');
  items.sort((a, b) => needsMe(b) - needsMe(a));
  const nMe = items.filter(needsMe).length;
  const count = (g) => items.filter(i => GROUPS[g].includes(i.status)).length;
  const listEl = h('div', { style: 'display:flex;flex-direction:column;gap:10px' });
  const draw = () => listEl.replaceChildren(...items.filter(i => FILTER === 'mine' ? needsMe(i) : (!GROUPS[FILTER] || GROUPS[FILTER].includes(i.status))).map(itemRow), items.length ? '' : h('div', { class: 'muted' }, T.empty));
  const chips = h('div', { class: 'chips' }, Object.keys(GROUPS).map(g => h('button', { class: 'chip' + (FILTER === g ? ' on' : ''), onclick: (e) => { FILTER = g; chips.querySelectorAll('.chip').forEach(c => c.classList.remove('on')); e.target.classList.add('on'); draw(); } }, GROUP_LABEL()[g])));
  shell(T.tabs.items, null, [
    nMe ? h('button', { class: 'alert needbar', onclick: () => { FILTER = FILTER === 'mine' ? 'all' : 'mine'; chips.querySelectorAll('.chip').forEach(c => c.classList.remove('on')); draw(); } }, '⏳ ' + T.awaitingAlert.replace('{n}', fmt(nMe))) : null,
    h('div', { class: 'grid4', style: 'grid-template-columns:repeat(3,minmax(0,1fr))' }, FLOW.map(s => h('div', { class: 'stat' }, h('b', {}, count(s)), h('span', {}, T.status[s])))),
    chips, listEl]);
  draw();
}
function itemRow(i) {
  const me = ME.role === 'owner' && i.status === 'requested' && i.quotes.some(x => x.status === 'offered') && !i.quotes.some(x => x.status === 'approved');
  return h('a', { href: '#/items/' + i.id, class: 'card' + (me ? ' needsme' : ''), style: 'flex-direction:row;align-items:center;text-decoration:none;color:inherit' },
    i.image ? h('img', { loading: 'lazy', decoding: 'async', class: 'thumb', src: fileUrl(i.image), alt: '' }) : h('div', { class: 'thumb' }, '#' + i.id),
    h('div', { class: 'grow' }, me ? h('span', { class: 'needtag' }, '⏳ ' + T.needsYou) : null, h('div', { style: 'font-weight:600' }, '#' + i.id + ' · ' + i.title),
      h('div', { class: i.missing.length ? 'err' : 'muted' }, i.missing.length ? T.missingTitle + ': ' + i.missing.map(k => T.need[k]).join('، ') : (i.supplier ? i.supplier.name : '')),
      i.status === 'requested' ? h('div', { class: 'quotehint' }, quoteHint(i)) : null,
      MULTI() ? h('div', { class: 'muted' }, '👤 ' + (i.agent_name || (i.invited || []).map(x => x.name).join(' · '))) : null),
    badge(i.status));
}
// One-line hint on the list so the offers flow is visible without opening the item
function quoteHint(i) {
  const waiting = i.quotes.filter(x => x.status === 'offered').length;
  if (i.quotes.some(x => x.status === 'approved')) return '✓ ' + T.hintApproved;
  if (waiting) return '● ' + waiting + ' ' + (ME.role === 'owner' ? T.hintWaitingOwner : T.hintWaitingAgent);
  if (i.quote_requested_at) return ME.role === 'owner' ? T.hintRequested : '● ' + T.hintAddOffer;
  return ME.role === 'owner' ? '‹ ' + T.askQuote : '● ' + T.hintAddOffer;
}

// Payments to the supplier for this item: deposit / down payment, then the rest (with a due date), or full at once
function paymentsCard(it, refresh) {
  const P = it.payments || {}; if (P.total == null && !(P.list || []).length) return null;
  const owner = ME.role === 'owner', settled = P.list.length && P.remaining === 0;
  const today = new Date().toISOString().slice(0, 10), late = P.due && P.due < today;
  let kind = P.list.length ? 'final' : 'deposit';
  const amt = h('input', { id: 'pay-amt', type: 'number', step: 'any', min: '0', inputmode: 'decimal' });
  const due = h('input', { id: 'pay-due', type: 'date', value: P.due || '' });
  const dueLbl = h('label', { for: 'pay-due' }, T.payDue, due);
  const err = h('div', { class: 'err' }); let file = null; const fileLbl = h('span', { class: 'muted' });
  const setKind = (k) => { kind = k; chips.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c.dataset.k === k)); dueLbl.style.display = k === 'deposit' ? '' : 'none';
    if (k === 'full' && P.total != null) amt.value = P.total; else if (k === 'final' && P.remaining) amt.value = P.remaining; else if (k === 'deposit') amt.value = ''; };
  const chips = h('div', { class: 'row', style: 'flex-wrap:wrap' }, ['deposit', 'final', 'full'].map(k => h('button', { class: 'chip', 'data-k': k, onclick: () => setKind(k) }, T.payKind[k])));
  const save = async () => {
    if (!(Number(amt.value) > 0)) { err.textContent = T.amountNeeded; return; }
    try { await api(`/api/items/${it.id}/payments`, { method: 'POST', body: { kind, amount_rmb: amt.value, due_date: kind === 'deposit' ? due.value : null, file } }); refresh(); } catch (e) { err.textContent = e.message; }
  };
  const box = (label, val, cls) => h('div', { class: 'paybox ' + (cls || '') }, h('span', {}, label), h('b', { dir: 'ltr' }, val));
  const form = it.can_act && !settled ? h('div', { class: 'payform' }, h('b', {}, '+ ' + T.addPayment), chips,
    h('div', { class: 'grid2' }, h('label', { for: 'pay-amt' }, T.amount, amt), dueLbl),
    h('div', { class: 'row' }, h('button', { class: 'btn small', onclick: () => pickFile('image/*,application/pdf', async (fl) => { fileLbl.textContent = '…'; [file] = await uploadMany([fl], () => {}); fileLbl.textContent = file ? '✓ ' + fl.name : ''; }) }, '📎 ' + T.transferReceipt), fileLbl),
    err, h('button', { class: 'btn primary', onclick: save }, T.save)) : null;
  const card = h('div', { class: 'card' }, h('b', {}, '💳 ' + T.payTitle),
    settled ? h('div', { class: 'good', style: 'font-size:18px;font-weight:700' }, '✓ ' + T.paidFull + ' · ' + fmt(P.paid, 2) + ' ¥')
      : h('div', { class: 'grid4', style: 'grid-template-columns:repeat(3,minmax(0,1fr))' },
        box(T.payTotal, P.total == null ? '—' : fmt(P.total, 2) + ' ¥'),
        box(T.payPaid, fmt(P.paid, 2) + ' ¥', 'ok'),
        box(T.payLeft, P.remaining == null ? '—' : fmt(P.remaining, 2) + ' ¥', P.list.length ? 'left' : '')),
    !settled && P.list.length ? h('div', { class: late ? 'alert' : 'notice' }, (late ? '⚠️ ' + T.payLate : '📅 ' + T.payDue) + ': ' + (P.due || T.noDue),
      it.can_act ? h('div', { class: 'row' }, (() => { const d = h('input', { type: 'date', value: P.due || '', style: 'max-width:180px' }); return [d, h('button', { class: 'btn small', onclick: async () => { await api(`/api/items/${it.id}/pay-due`, { method: 'POST', body: { due_date: d.value } }); refresh(); } }, T.save)]; })()) : null) : null,
    P.list.map(x => h('div', { class: 'row between', style: 'border-top:1px solid #EEE;padding-top:6px' },
      h('div', {}, h('b', {}, T.payKind[x.kind] || x.kind), h('div', { class: 'muted' }, when(x.created_at))),
      h('div', { class: 'row' }, x.file ? h('a', { href: fileUrl(x.file), target: '_blank' }, '📎') : null, h('b', { dir: 'ltr' }, fmt(x.amount_rmb, 2) + ' ¥'),
        owner ? h('button', { class: 'btn small', onclick: (e) => { const bt = e.currentTarget; if (bt.dataset.sure) return api(`/api/items/${it.id}/payments/${x.id}`, { method: 'DELETE' }).then(refresh); bt.dataset.sure = '1'; bt.textContent = T.sureDelete; } }, T.del) : null))),
    form);
  setTimeout(() => setKind(kind), 0);
  return card;
}

async function renderItem(id) {
  const it = await api('/api/items/' + id);
  const refresh = () => renderItem(id);
  const at = FLOW.indexOf(it.status);
  const nextS = FLOW[at + 1];
  const err = h('div', { class: 'err' });
  const act = it.can_act; // false for an agent who is only quoting, before the order is given to them
  const canAdvance = act && nextS;
  const advance = async () => {
    try { await api(`/api/items/${id}/status`, { method: 'POST', body: { to: nextS } }); refresh(); }
    catch (e) { err.textContent = T.missingTitle + ': ' + (e.data.missing || []).map(k => T.need[k]).join('، '); }
  };
  const patch = async (body) => { await api('/api/items/' + id, { method: 'PATCH', body }); refresh(); };
  const addProof = (type, accept) => pickFile(accept, async (fs) => { await uploadMany(fs, (file) => api(`/api/items/${id}/proofs`, { method: 'POST', body: { type, file } })); refresh(); }, true);
  const field = (key, label, val, type = 'number') => { const i = h('input', { id: 'f-' + key, type, value: val ?? '', step: 'any' }); i.addEventListener('change', () => patch({ [key]: i.value })); return h('label', { for: 'f-' + key }, label, i); };

  // Missing requirements (what the app is asking the agent for)
  const missingCard = it.missing.length ? h('div', { class: ME.role === 'agent' ? 'notice' : 'alert' }, h('b', {}, T.missingTitle + ':'), h('div', {}, it.missing.map(k => '• ' + T.need[k]).join('\n'))) : null;

  // Supplier and purchase details
  const sup = it.supplier;
  const supForm = (() => {
    if (sup) return h('div', {}, h('b', {}, sup.name), ' · ', sup.platform, ' ', sup.link ? h('a', { href: sup.link, target: '_blank', rel: 'noopener' }, '↗') : null, sup.contact ? h('div', { class: 'muted' }, sup.contact) : null);
    const n = h('input', { id: 's-n' }), pl = h('select', { id: 's-p' }, ['1688', 'Taobao', 'Alibaba', 'AliExpress', 'Pinduoduo', 'WeChat', 'Other'].map(x => h('option', {}, x))), ln = h('input', { id: 's-l', type: 'url' }), ct = h('input', { id: 's-c' });
    return h('div', { style: 'display:flex;flex-direction:column;gap:8px' }, h('label', { for: 's-n' }, T.supName, n), h('label', { for: 's-p' }, T.platform, pl), h('label', { for: 's-l' }, T.need.store_link, ln), h('label', { for: 's-c' }, T.contact, ct),
      h('button', { class: 'btn primary', onclick: () => n.value && patch({ supplier: { name: n.value, platform: pl.value, link: ln.value, contact: ct.value } }) }, T.save));
  })();
  const pm = h('select', { id: 'f-pm', onchange: (e) => patch({ payment_method: e.target.value }) }, h('option', { value: '' }, '—'), Object.entries(T.pm).map(([k, v]) => h('option', { value: k, selected: it.payment_method === k }, v)));

  // Proofs
  const proofBtns = ['payment', 'supplier_card', 'chat_screenshot', 'warehouse_photo', 'qc_media'].map(t => h('button', { class: 'btn small', onclick: () => addProof(t, 'image/*,video/*,application/pdf') }, '+ ' + T.proofType[t]));
  const proofs = h('div', { class: 'row', style: 'flex-wrap:wrap' }, it.proofs.map(p => h('div', { style: 'display:flex;flex-direction:column;align-items:center;font-size:11px;gap:2px;max-width:80px' },
    p.file ? (isImg(p.file) ? h('a', { href: fileUrl(p.file), target: '_blank' }, h('img', { loading: 'lazy', decoding: 'async', class: 'proofimg', src: fileUrl(p.file), alt: T.proofType[p.type] })) : h('a', { href: fileUrl(p.file), target: '_blank' }, '📎')) : h('a', { href: p.value, target: '_blank', rel: 'noopener' }, '🔗'),
    T.proofType[p.type] || p.type)));

  // Costs
  const c = it.costs;
  const costRows = [[T.goods, fmt(c.goods_rmb, 2) + ' ¥'], [T.domestic, fmt(c.domestic_rmb, 2) + ' ¥'], [T.commission + ' ' + fmt(c.commission_rate * 100) + '%', fmt(c.commission_rmb, 2) + ' ¥'], [T.totalRmb, fmt(c.total_rmb, 2) + ' ¥']];
  if (ME.role === 'owner') costRows.push([T.totalEgp, fmt(c.total_egp, 0)], [T.unitEgp, fmt(c.unit_cost_egp, 2)], [T.margin, c.margin == null ? '—' : fmt(c.margin * 100, 1) + '%']);

  // Assistant checks
  const checks = (it.ai_checks || []).map(c => {
    const r = c.result, bad = c.kind === 'proof' ? r.flags.length > 0 : r.verdict !== 'looks_ok';
    return h('div', { class: bad ? 'alert' : 'good' }, h('b', {}, (c.kind === 'proof' ? T.aiProof : T.aiQc) + ' · ' + when(c.created_at)),
      h('div', {}, ME.role === 'owner' ? r.summary_ar : (c.kind === 'qc' ? (r.question_for_agent_en || 'Looks OK') : (r.flags.length ? 'Please clarify: ' + r.flags.join(', ').replace(/_/g, ' ') : 'OK'))));
  });

  // Specs and price offers (before buying)
  const quotesCard = (() => {
    if (it.status !== 'requested' && !it.quotes.length) return null;
    const owner = ME.role === 'owner';
    const rate = ME.settings && ME.settings.egp_per_rmb;
    const reqBox = (() => {
      if (!owner || it.status !== 'requested') return it.spec_request ? h('div', { class: 'notice' }, h('b', {}, T.specRequest + ':'), h('div', { style: 'white-space:pre-wrap' }, owner ? it.spec_request : specFor(it))) : null;
      const ta = h('textarea', { id: 'q-req', rows: 3, placeholder: T.specRequestHint }, it.spec_request || '');
      const inv = (it.invited || []).map(x => x.id);
      const [pick, picked] = agentPicker(inv.length ? inv : [curAgent()], T.sendTo);
      return h('div', { style: 'display:flex;flex-direction:column;gap:8px' },
        it.quote_requested_at ? h('div', { class: 'muted' }, T.quoteRequested + ' · ' + when(it.quote_requested_at)) : null,
        h('label', { for: 'q-req' }, T.specRequest, ta),
        ME.ai ? null : h('div', { class: 'muted' }, T.writeEnglish),
        pick,
        h('button', { class: 'btn primary', onclick: async () => { const ids = picked(); if (!ids.length) return; await api(`/api/items/${id}/quote-request`, { method: 'POST', body: { request: ta.value, agent_ids: ids } }); refresh(); } }, it.quote_requested_at ? T.askAgain : T.askQuote));
    })();
    const totalOf = (x) => { const t = x.unit_price_rmb * (it.qty || 1) + (x.domestic_ship_rmb || 0); return t + t * x.commission_rate; };
    const live = it.quotes.filter(x => x.status === 'offered' || x.status === 'approved');
    const best = live.length > 1 ? live.reduce((a, b) => totalOf(b) < totalOf(a) ? b : a) : null;
    // Side by side: one row per offer, cheapest total first
    const compare = owner && live.length > 1 ? h('div', { class: 'cmp' }, h('b', {}, T.compare),
      h('table', {}, h('thead', {}, h('tr', {}, [T.agent, T.price1, T.totalWithCom, T.daysShort].map(x => h('th', {}, x)))),
        h('tbody', {}, [...live].sort((a, b) => totalOf(a) - totalOf(b)).map(x => h('tr', { class: x === best ? 'best' : '' },
          h('td', {}, (x === best ? '★ ' : '') + x.agent_name), h('td', {}, fmt(x.unit_price_rmb, 2) + ' ¥'), h('td', {}, fmt(totalOf(x), 2) + ' ¥'), h('td', {}, x.lead_days != null ? fmt(x.lead_days) : '—')))))) : null;
    const list = it.quotes.map((x, k) => {
      const cr = x.commission_rate;
      const total = x.unit_price_rmb * (it.qty || 1) + (x.domestic_ship_rmb || 0);
      const com = total * cr;
      const rows = [
        [T.price1, fmt(x.unit_price_rmb, 2) + ' ¥'],
        [T.commission + ' ' + fmt(cr * 100) + '%', fmt(com, 2) + ' ¥'],
        x.domestic_ship_rmb != null ? [T.domShip, fmt(x.domestic_ship_rmb, 2) + ' ¥'] : null,
        [T.totalFor + ' ' + (it.qty || 1), fmt(total + com, 2) + ' ¥' + (owner && rate ? ' ≈ ' + fmt((total + com) * rate) + ' ج.م' : '')],
        x.moq != null ? [T.moq, fmt(x.moq)] : null,
        x.lead_days != null ? [T.leadDays, fmt(x.lead_days)] : null,
        x.supplier_name ? [T.supName, x.supplier_name + (x.platform ? ' · ' + x.platform : '')] : null
      ].filter(Boolean);
      const specs = owner && x.specs_ar ? x.specs_ar : x.specs;
      const cls = x.status === 'approved' ? 'good' : x.status === 'offered' ? 'card' : 'card muted';
      return h('div', { class: cls, style: 'display:flex;flex-direction:column;gap:6px;border:1px solid var(--line, #ddd);border-radius:12px;padding:10px' },
        h('div', { class: 'row between' }, h('b', {}, (owner && MULTI() ? '👤 ' + x.agent_name : T.offer + ' ' + (k + 1)) + (x === best ? ' ★' : '')), h('span', { class: 'badge', style: 'background:' + ({ offered: '#B45309', approved: '#0E7C66', rejected: '#9B2C1F' }[x.status] || '#6B7280') }, T.quoteStatus[x.status] || x.status)),
        h('div', { style: 'white-space:pre-wrap' }, specs),
        owner && x.specs_ar ? h('details', {}, h('summary', { class: 'muted' }, 'English'), h('div', { style: 'white-space:pre-wrap', dir: 'ltr' }, x.specs)) : null,
        rows.map(([l, v]) => h('div', { class: 'row between' }, h('span', {}, l), h('b', {}, v))),
        x.file ? (isImg(x.file) ? h('a', { href: fileUrl(x.file), target: '_blank' }, h('img', { loading: 'lazy', decoding: 'async', src: fileUrl(x.file), style: 'width:100%;border-radius:10px', alt: '' })) : h('a', { href: fileUrl(x.file), target: '_blank' }, '📎 ' + T.attachment)) : null,
        x.link ? h('a', { href: x.link, target: '_blank', rel: 'noopener' }, '🔗 ' + T.need.store_link) : null,
        x.decision_note ? h('div', { class: 'muted' }, T.note + ': ' + x.decision_note) : null,
        owner && x.status === 'offered' && it.status === 'requested' ? h('div', { class: 'row' },
          h('button', { class: 'btn primary grow', onclick: async () => { await api(`/api/quotes/${x.id}/decide`, { method: 'POST', body: { action: 'approve' } }); refresh(); } }, T.approve),
          h('button', { class: 'btn grow', onclick: () => { const ta = h('textarea', { id: 'q-why', rows: 2 }); const md = modal(h('b', {}, T.rejectWhy), ta, h('div', { class: 'row' }, h('button', { class: 'btn primary grow', onclick: async () => { await api(`/api/quotes/${x.id}/decide`, { method: 'POST', body: { action: 'reject', note: ta.value } }); md.remove(); refresh(); } }, T.reject), h('button', { class: 'btn grow', onclick: () => md.remove() }, T.cancel))); } }, T.reject)) : null);
    });
    const addBtn = it.status === 'requested' && (!owner || (it.quotes.length && !MULTI())) ? h('button', { class: 'btn' + (owner ? '' : ' primary'), onclick: () => quoteDialog(it, refresh) }, '+ ' + T.addOffer) : null;
    const sentTo = owner && MULTI() && (it.invited || []).length ? h('div', { class: 'muted' }, T.sentTo + ': ' + it.invited.map(x => x.name).join('، ')) : null;
    return h('div', { class: 'card' }, h('b', {}, T.quotes), sentTo, reqBox, compare, list.length ? list : (it.quote_requested_at ? h('div', { class: 'muted' }, T.noOffers) : null), addBtn);
  })();

  // Every photo of this item in one strip at the very top: original, offers, chat, proofs
  // Dr. Mahmoud can swap the product photo for a clearer one, remove it, or make any photo here the main one
  const photoStrip = (() => {
    const owner = ME.role === 'owner';
    const seen = new Set(), list = [];
    const add = (file, tag, kind) => { if (file && (isImg(file) || isVid(file)) && !seen.has(file)) { seen.add(file); list.push({ file, tag, kind }); } };
    add(it.image, T.phProduct, 'main');
    for (const f of it.media || []) add(f, T.phProduct, 'media');
    for (const x of it.quotes || []) add(x.file, T.phOffer + (MULTI() && x.agent_name && owner ? ' · ' + x.agent_name : ''));
    for (const m of it.chat_photos || []) add(m.file, T.phChat);
    for (const p of it.proofs || []) add(p.file, T.proofType[p.type] || T.phProof);
    const setMain = async (file) => { await api(`/api/items/${it.id}/image`, { method: 'POST', body: { file } }); refresh(); };
    const media = async (body) => { await api(`/api/items/${it.id}/media`, { method: 'POST', body }); refresh(); };
    const addBtn = owner ? h('button', { class: 'btn primary grow', onclick: () => pickFile('image/*,video/*', async (fs) => {
      const ed = await editImages(fs); if (!ed) return;
      const up = await uploadMany(ed, () => {});
      if (!up.length) return;
      try { await media({ add: up }); alertBox(T.phAdded); } catch { alertBox(T.upFail.replace('{n}', fmt(up.length))); }
    }, true) }, '➕ ' + T.phAddMany) : null;
    const changeBtn = owner && it.image ? h('button', { class: 'btn grow', onclick: () => pickFile('image/*', async (f) => {
      const ed = await editImage(f, ''); if (!ed) return;
      const done = await uploadMany([ed], (file) => setMain(file));
      if (done.length) alertBox(T.phChanged);
    }) }, '🔄 ' + T.phChange) : null;
    const tools = owner ? h('div', { class: 'row', style: 'flex-wrap:wrap' }, addBtn, changeBtn) : null;
    if (!list.length) return owner ? h('div', { class: 'card photos' }, h('b', {}, T.photosTitle), tools) : null;
    let at = 0;
    const rtl = document.documentElement.dir === 'rtl';
    const stage = h('div', { class: 'phstage' });
    const cap = h('div', { class: 'muted', style: 'font-size:12px' });
    const mainBtn = owner ? h('button', { class: 'btn', onclick: () => setMain(list[at].file) }, '⭐ ' + T.phMakeMain) : null;
    const delBtn = owner ? h('button', { class: 'btn', onclick: () => { const x = list[at]; const md = modal(h('b', {}, isVid(x.file) ? T.phRemoveVidQ : T.phRemoveQ),
      h('div', { class: 'row' }, h('button', { class: 'btn primary grow', onclick: async () => { md.remove(); if (x.kind === 'main') await setMain(null); else await media({ remove: x.file }); } }, '🗑️ ' + T.phRemove), h('button', { class: 'btn grow', onclick: () => md.remove() }, T.cancel))); } }, '🗑️') : null;
    const thumbs = list.length > 1 ? h('div', { class: 'phstrip' }, list.map((x, i) => mediaThumb(x.file, 'phthumb', { onclick: () => show(i) }))) : null;
    const show = (i) => {
      at = (i + list.length) % list.length;
      const x = list[at];
      stage.querySelectorAll('video').forEach(v => v.pause());
      stage.replaceChildren(isVid(x.file)
        ? h('video', { class: 'phbig', controls: true, playsinline: true, preload: 'metadata', src: fileUrl(x.file) + '#t=0.1' })
        : h('a', { href: fileUrl(x.file), target: '_blank' }, h('img', { decoding: 'async', src: fileUrl(x.file), class: 'phbig', alt: it.title })),
        // Previous sits on the reading start side (right in Arabic), next on the other side
        list.length > 1 ? h('button', { class: 'phnav ' + (rtl ? 'r' : 'l'), 'aria-label': '‹', onclick: () => show(at - 1) }, rtl ? '›' : '‹') : null,
        list.length > 1 ? h('button', { class: 'phnav ' + (rtl ? 'l' : 'r'), 'aria-label': '›', onclick: () => show(at + 1) }, rtl ? '‹' : '›') : null);
      cap.textContent = x.tag + (isVid(x.file) ? ' · 🎬' : '') + (list.length > 1 ? ' · ' + fmt(at + 1) + '/' + fmt(list.length) : '');
      if (mainBtn) mainBtn.style.display = x.kind !== 'main' && isImg(x.file) ? '' : 'none';
      if (delBtn) delBtn.style.display = x.kind === 'main' || x.kind === 'media' ? '' : 'none';
      if (thumbs) thumbs.querySelectorAll('.phthumb').forEach((n, k) => { n.classList.toggle('on', k === at); if (k === at) n.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
    };
    // Swipe left or right on the big photo to go to the next one
    let sx = null;
    stage.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; }, { passive: true });
    stage.addEventListener('touchend', (e) => { if (sx == null) return; const dx = e.changedTouches[0].clientX - sx; sx = null; if (Math.abs(dx) > 40 && list.length > 1) show(at + (dx < 0 ? 1 : -1) * (rtl ? -1 : 1)); }, { passive: true });
    const card = h('div', { class: 'card photos' }, stage, cap, thumbs, owner ? h('div', { class: 'row' }, mainBtn, delBtn) : null, tools);
    show(0);
    return card;
  })();

  // QC compare
  const qc = it.proofs.filter(p => p.type === 'qc_media' || p.type === 'warehouse_photo');

  shell('#' + it.id + ' · ' + it.title, (it.qty || 1) + ' × · ' + T.status[it.status] + (MULTI() && it.agent_name ? ' · 👤 ' + it.agent_name : ''), [
    h('a', { href: '#/items' }, '‹ ' + T.back),
    photoStrip,
    missingCard,
    quotesCard,
    paymentsCard(it, refresh),
    h('div', { class: 'card steps' }, h('b', {}, T.steps), FLOW.map((s, i) => h('div', { class: 's' }, h('span', { class: 'dot ' + (i < at ? 'done' : i === at ? 'now' : '') }), h('span', { class: 'grow' }, T.status[s]), h('span', { class: 'muted' }, when(it[{ bought: 'bought_at', arrived: 'arrived_at' }[s] || 'created_at'])))),
      canAdvance ? h('button', { class: 'btn primary', onclick: advance }, T.next[nextS]) : null, err),
    !act ? null : h('div', { class: 'card' }, h('b', {}, T.supplier), supForm, h('label', { for: 'f-pm' }, T.paymentMethod, pm),
      h('div', { class: 'grid2' }, field('unit_price_rmb', T.unitPrice, it.unit_price_rmb), field('qty', T.qty, it.qty)),
      h('div', { class: 'grid2' }, field('courier', T.courier, it.courier, 'text'), field('tracking_no', T.trackingNo, it.tracking_no, 'text')),
      field('domestic_ship_rmb', T.domShip, it.domestic_ship_rmb)),
    checks.length && act ? h('div', { class: 'card' }, h('b', {}, T.aiTitle), checks) : null,
    !act ? null : h('div', { class: 'card' }, h('b', {}, T.proofs), proofs, h('div', { class: 'row', style: 'flex-wrap:wrap' }, proofBtns)),
    qc.length && it.image ? h('div', { class: 'card' }, h('b', {}, T.proofType.qc_media), h('div', { class: 'grid2' }, h('img', { loading: 'lazy', decoding: 'async', src: fileUrl(it.image), style: 'width:100%;border-radius:10px', alt: '' }), isImg(qc[qc.length - 1].file) ? h('img', { loading: 'lazy', decoding: 'async', src: fileUrl(qc[qc.length - 1].file), style: 'width:100%;border-radius:10px', alt: '' }) : h('a', { href: fileUrl(qc[qc.length - 1].file), target: '_blank' }, '▶'))) : null,
    !act ? null : h('div', { class: 'card' }, h('b', {}, T.cost), costRows.map(([l, v]) => h('div', { class: 'row between' }, h('span', {}, l), h('b', {}, v))),
      ME.role === 'owner' ? h('div', { class: 'grid2' }, field('intl_ship_egp', T.intl, it.intl_ship_egp), field('customs_egp', T.customs, it.customs_egp), field('sell_price_egp', T.sell, it.sell_price_egp)) : null),
    ME.role === 'owner' && it.status === 'arrived' ? h('div', { class: 'card' }, h('b', {}, T.rating),
      h('div', { class: 'row' }, ['good', 'ok', 'bad'].map(r => h('button', { class: 'btn grow' + (it.rating === r ? ' primary' : ''), onclick: async () => { await api('/api/items/' + id, { method: 'PATCH', body: { rating: r } }); refresh(); } }, T[r]))),
      field('rating_note', T.note, it.rating_note, 'text')) : null,
    it.link ? h('a', { href: it.link, target: '_blank', rel: 'noopener' }, it.link) : null
  ]);
}

function quoteDialog(it, done) {
  const f = (id, label, type = 'text', extra = {}) => { const i = h(type === 'textarea' ? 'textarea' : 'input', { id, type: type === 'textarea' ? null : type, step: 'any', ...extra }); return [i, h('label', { for: id }, label, i)]; };
  const [specs, lSpecs] = f('o-specs', T.specs + ' *', 'textarea', { rows: 5, placeholder: T.specsHint });
  const [price, lPrice] = f('o-price', T.unitPrice + ' *', 'number');
  const [moq, lMoq] = f('o-moq', T.moq, 'number');
  const [ship, lShip] = f('o-ship', T.domShip, 'number');
  const [lead, lLead] = f('o-lead', T.leadDays, 'number');
  const [sup, lSup] = f('o-sup', T.supName);
  const pl = h('select', { id: 'o-pl' }, ['1688', 'Taobao', 'Alibaba', 'AliExpress', 'Pinduoduo', 'WeChat', 'Other'].map(x => h('option', {}, x)));
  const [link, lLink] = f('o-link', T.need.store_link, 'url');
  const [note, lNote] = f('o-note', T.note);
  let file = null;
  const fileLbl = h('span', { class: 'muted' });
  const err = h('div', { class: 'err' });
  const md = modal(h('b', {}, T.addOffer + ' · #' + it.id + ' ' + it.title),
    it.spec_request ? h('div', { class: 'notice', style: 'white-space:pre-wrap' }, specFor(it)) : null,
    lSpecs, h('div', { class: 'grid2' }, lPrice, lMoq), h('div', { class: 'grid2' }, lShip, lLead),
    h('div', { class: 'grid2' }, lSup, h('label', { for: 'o-pl' }, T.platform, pl)), lLink, lNote,
    h('div', { class: 'row' }, h('button', { class: 'btn small', onclick: () => pickFile('image/*,application/pdf', async (fl) => { fileLbl.textContent = '…'; [file] = await uploadMany([fl], () => {}); fileLbl.textContent = file ? '✓ ' + fl.name : ''; }) }, '+ ' + T.photoOrPdf), fileLbl),
    err,
    h('div', { class: 'row' }, h('button', { class: 'btn primary grow', onclick: async () => {
      if (!specs.value.trim() || !price.value) { err.textContent = T.specsPriceRequired; return; }
      try {
        await api(`/api/items/${it.id}/quotes`, { method: 'POST', body: { specs: specs.value, unit_price_rmb: price.value, moq: moq.value, domestic_ship_rmb: ship.value, lead_days: lead.value, supplier_name: sup.value, platform: pl.value, link: link.value, note: note.value, file } });
        md.remove(); done();
      } catch (e) { err.textContent = e.message; }
    } }, T.sendOffer), h('button', { class: 'btn grow', onclick: () => md.remove() }, T.cancel)));
}

// ---------- agent tasks ----------
async function renderTasks() {
  const items = await api('/api/items');
  const todo = items.filter(i => (i.missing.length || i.status === 'requested') && i.status !== 'arrived');
  const notes = await api('/api/notifications');
  if (notes.some(n => !n.read)) api('/api/notifications/read', { method: 'POST' }).then(() => { ALERT.unread = 0; paintBadges(); }).catch(() => {});
  const bal = await balanceStrip(null, () => renderTasks());
  shell(T.tabs.tasks, todo.length + ' items need action', [
    wechatCard(),
    notifyCard(),
    bal,
    todo.length ? todo.map(i => h('a', { href: '#/items/' + i.id, class: 'card', style: 'text-decoration:none;color:inherit' },
      h('div', { class: 'row between' }, h('b', {}, '#' + i.id + ' ' + i.title), badge(i.status)),
      i.status === 'requested' ? h('div', {}, i.quotes.some(x => x.status === 'approved') ? T.tasksHintApproved : i.quote_requested_at ? T.tasksHintQuote + (i.spec_request ? '\n' + specFor(i) : '') : T.tasksHintNew) : null,
      i.missing.length ? h('div', { class: 'err' }, T.missingTitle + ': ' + i.missing.map(k => T.need[k]).join(', ')) : null)) : h('div', { class: 'good' }, T.allDone || 'All done. Thank you!'),
    h('div', { class: 'card' }, h('b', {}, T.notifications), notes.slice(0, 15).map(n => h('div', { class: n.read ? 'muted' : 'unread', style: 'white-space:pre-wrap' }, when(n.created_at) + ' · ' + n.text)))
  ]);
}

// ---------- suppliers ----------
const safeHref = (u) => /^https?:\/\//i.test(String(u || '')) ? u : null;
const supTitle = (s) => s.name + (s.product_title || s.products ? ' — ' + (s.product_title || s.products) : '');
function supDetails(s) {
  const line = (k, v, ltr) => v ? h('div', { class: 'row', style: 'gap:6px;align-items:flex-start' }, h('span', { class: 'muted', style: 'min-width:92px' }, T.supF[k]), h('span', { dir: ltr ? 'ltr' : null, style: 'word-break:break-all' }, v)) : null;
  return h('div', { class: 'supdet' }, line('contact_name', s.contact_name), line('phone', s.phone, 1), line('wechat', s.wechat, 1), line('email', s.email, 1), line('address', s.address), line('products', s.products),
    line('bank_name', s.bank_name), line('account_name', s.account_name), line('bank_account', s.bank_account, 1), line('alipay', s.alipay, 1), line('notes', s.notes));
}
function inviteDialog(reload) {
  const label = h('input', { placeholder: T.invLabelPh, maxlength: 60 });
  const out = h('div', {});
  const md = modal(h('b', {}, '🔗 ' + T.invNew), h('label', {}, T.invLabel, label), out,
    h('button', { class: 'btn primary', onclick: async (e) => {
      e.currentTarget.remove();
      try {
        const r = await api('/api/supplier-invites', { method: 'POST', body: { label: label.value } });
        label.disabled = true;
        const box = h('input', { value: r.url, readonly: true, dir: 'ltr', onclick: (ev) => ev.target.select() });
        const copyBtn = h('button', { class: 'btn primary grow', onclick: async () => { try { await navigator.clipboard.writeText(r.url); } catch { box.select(); document.execCommand('copy'); } copyBtn.textContent = '✓ ' + T.copied; } }, '📋 ' + T.copy);
        out.replaceChildren(box, h('div', { class: 'row' }, copyBtn, h('button', { class: 'btn grow', onclick: () => { md.remove(); reload(); } }, T.done)), h('div', { class: 'muted' }, T.invHint));
      } catch (err) { out.replaceChildren(h('div', { class: 'err' }, err.message === 'too_many_open' ? T.invTooMany : err.message)); }
    } }, T.invMake));
}
async function renderSuppliers() {
  const owner = ME.role === 'owner';
  const [sups, invites] = await Promise.all([api('/api/suppliers'), owner ? api('/api/supplier-invites').catch(() => []) : []]);
  const reload = () => renderSuppliers();
  const pending = sups.filter(s => s.status === 'pending'), active = sups.filter(s => s.status !== 'pending');
  const openInv = invites.filter(i => i.status === 'open');
  const top = owner ? [
    h('button', { class: 'btn primary', onclick: () => inviteDialog(reload) }, '🔗 ' + T.invNew),
    openInv.length ? h('div', { class: 'card' }, h('b', {}, T.invOpen + ' (' + openInv.length + ')'),
      openInv.map(i => h('div', { class: 'row between' }, h('div', { class: 'grow' }, h('div', {}, i.label || '—'), h('div', { class: 'muted' }, T.invUntil + ' ' + new Date(i.expires_at).toLocaleDateString('ar-EG'))),
        h('button', { class: 'btn small', onclick: (e) => { const bt = e.currentTarget; if (!bt.dataset.sure) { bt.dataset.sure = 1; bt.textContent = T.sureRevoke; return; } api('/api/supplier-invites/' + i.id + '/revoke', { method: 'POST' }).then(reload); } }, T.revoke)))) : null,
    pending.map(s => {
      const pt = h('input', { value: s.product_title || s.products || '', maxlength: 100 });
      return h('div', { class: 'card', style: 'border-color:#E8B56A;background:#FFFBF3' },
        h('div', { class: 'row between' }, h('b', { dir: 'auto' }, supTitle(s)), h('span', { class: 'badge', style: 'background:#B45309' }, '⏳ ' + T.supPending)),
        h('div', { class: 'muted' }, T.supSent + ' ' + new Date(s.created_at).toLocaleString('ar-EG')),
        supDetails(s), safeHref(s.link) ? h('a', { href: safeHref(s.link), target: '_blank', rel: 'noopener noreferrer', dir: 'ltr' }, s.link) : null,
        h('label', {}, T.supProductTitle, pt),
        h('div', { class: 'row' },
          h('button', { class: 'btn primary grow', onclick: async () => { await api('/api/suppliers/' + s.id + '/approve', { method: 'POST', body: { product_title: pt.value } }); reload(); } }, '✓ ' + T.supApprove),
          h('button', { class: 'btn grow', onclick: (e) => { const bt = e.currentTarget; if (!bt.dataset.sure) { bt.dataset.sure = 1; bt.textContent = T.sureDelete; return; } api('/api/suppliers/' + s.id + '/reject', { method: 'POST' }).then(reload); } }, T.reject)));
    })] : [];
  const list = active.map(s => {
    const det = supDetails(s); det.style.display = 'none';
    const hasDet = det.childNodes.length > 0;
    return h('div', { class: 'card' },
      h('div', { class: 'row between' }, h('div', { class: 'grow' }, h('b', { dir: 'auto' }, supTitle(s)), h('div', { class: 'muted' }, [s.platform, s.orders + ' ' + T.orders].filter(Boolean).join(' · ') + (MULTI() && s.agents && s.agents.length ? ' · 👤 ' + s.agents.join('، ') : ''))),
        h('span', { class: 'badge', style: 'background:' + (s.score == null ? '#5C6668' : s.score >= 8 ? '#0E7C66' : s.score >= 6 ? '#2459A6' : '#9B1C1C') }, s.score == null ? '—' : fmt(s.score, 1) + '/10')),
      s.avg_domestic_days != null ? h('div', { class: 'muted' }, T.avgDays + ': ' + fmt(s.avg_domestic_days, 1)) : null,
      safeHref(s.link) ? h('a', { href: safeHref(s.link), target: '_blank', rel: 'noopener noreferrer', dir: 'ltr' }, s.link) : null,
      s.warn ? h('div', { class: 'alert' }, T.warn) : null,
      det,
      h('div', { class: 'row' },
        hasDet ? h('button', { class: 'btn small', onclick: () => { det.style.display = det.style.display === 'none' ? '' : 'none'; } }, T.supShow) : null,
        owner ? h('button', { class: 'btn small', onclick: async () => { const v = prompt(T.supProductTitle, s.product_title || s.products || ''); if (v == null) return; await api('/api/suppliers/' + s.id, { method: 'PATCH', body: { product_title: v } }); reload(); } }, '✏️ ' + T.supProductTitle) : null));
  });
  shell(T.tabs.suppliers, null, [...top, ...(list.length ? list : (pending.length ? [] : [h('div', { class: 'muted' }, T.empty)]))]);
}

// ---------- ledger ----------
// Balance with an agent, in RMB. Below zero: the agent paid from their own money and is owed that amount.
function balanceView(B, name, compact) {
  const neg = B.balance < -0.004, owner = ME.role === 'owner';
  const title = (neg ? (owner ? T.balNegOwner : T.balNegAgent) : (owner ? T.balOkOwner : T.balOkAgent)).replace('{name}', name || T.agent);
  const value = fmt(Math.abs(B.balance), 2) + ' ¥';
  const sub = neg ? (owner ? T.balNegOwnerSub : T.balNegAgentSub).replace('{x}', value) : '';
  if (compact) return h('a', { href: '#/ledger', class: 'balstrip ' + (neg ? 'neg' : 'pos') }, (neg ? '💸 ' : '💰 ') + title + ': ', h('b', { dir: 'ltr' }, value), h('span', { class: 'grow' }), '›');
  return h('div', { class: 'balcard ' + (neg ? 'neg' : 'pos') }, h('div', {}, (neg ? '💸 ' : '💰 ') + title), h('b', { dir: 'ltr' }, value), sub ? h('div', { class: 'balsub' }, sub) : null);
}
// Transfers waiting for the agent to confirm they arrived. The agent gets the buttons; Dr. Mahmoud sees the status.
function confirmBoxes(list, reload) {
  return (list || []).map(t => ME.role === 'agent'
    ? h('div', { class: 'notice confirmbox' }, h('div', { style: 'font-weight:700' }, '💰 ' + T.confirmAsk.replace('{x}', fmt(t.amount_rmb, 2) + ' ¥')),
        t.note ? h('div', { class: 'muted' }, t.note) : null, t.file ? h('a', { href: fileUrl(t.file), target: '_blank' }, '📎 ' + T.transferReceipt) : null,
        t.status === 'rejected' ? h('div', { class: 'muted' }, T.markedNotYet) : null,
        h('div', { class: 'row' }, h('button', { class: 'btn primary grow', onclick: async () => { await api('/api/ledger/' + t.id + '/confirm', { method: 'POST' }); reload(); } }, '✓ ' + T.confirmYes),
          t.status === 'rejected' ? null : h('button', { class: 'btn', onclick: async () => { await api('/api/ledger/' + t.id + '/not-received', { method: 'POST' }); reload(); } }, T.confirmNo)))
    : h('div', { class: t.status === 'rejected' ? 'alert' : 'notice' }, (t.status === 'rejected' ? '⚠️ ' + T.ownerRejected : '⏳ ' + T.ownerPending).replace('{x}', fmt(t.amount_rmb, 2) + ' ¥')));
}
async function balanceStrip(ag, reload) {
  try {
    const B = await api('/api/balance' + (ag ? '?agent=' + ag : ''));
    return h('div', { style: 'display:flex;flex-direction:column;gap:8px' }, ...confirmBoxes(B.to_confirm, reload || render), balanceView(B, ME.role === 'owner' ? agentNameOf(B.agent_id) : null, true));
  } catch { return null; }
}

// The whole account on one card: what he sent, what the agent paid, commission, and what is left (or owed)
function accountSummary(L) {
  const owner = ME.role === 'owner', y = (x) => fmt(x, 2) + ' ¥';
  const line = (icon, label, val, cls) => h('div', { class: 'acline ' + (cls || '') }, h('span', {}, icon + ' ' + label), h('b', { dir: 'ltr' }, val));
  const out = L.spent + L.commission, bal = L.balance, neg = bal < -0.004, zero = Math.abs(bal) <= 0.004;
  const dues = (L.dues || []).reduce((a, d) => a + (d.remaining || 0), 0) * (1 + (L.commission_rate || 0));
  const need = dues - bal; // what the remaining supplier payments need beyond the money already with him
  const big = h('div', { class: 'acleft big ' + (zero ? 'zero' : neg ? 'neg' : 'pos') },
    h('div', {}, zero ? '✅ ' + T.acLeftZero : neg ? '💸 ' + T.acLeftNeg : '💰 ' + T.acLeftPos),
    zero ? null : h('b', { dir: 'ltr' }, y(Math.abs(bal))));
  return h('div', { class: 'card account' },
    h('b', { style: 'font-size:16px' }, '🧾 ' + T.acTitle + (owner && MULTI() ? ' · ' + L.agent_name : '')),
    big,
    h('div', { class: 'muted', style: 'font-size:12px;margin-top:4px' }, T.acHow),
    line('💰', T.acYouSent, '+ ' + y(L.sent), 'in'),
    L.pending > 0 ? line('⏳', T.acPending, y(L.pending), 'muted') : null,
    line('🛒', T.acHePaid, '− ' + y(L.spent), 'outl'),
    line('🤝', T.acCom + ' ' + fmt(L.commission_rate * 100, 1) + '%', '− ' + y(L.commission), 'outl'),
    line('', T.acTotalOut, '− ' + y(out), 'sum'),
    line('=', zero ? T.acLeftZero : neg ? T.acLeftNeg : T.acLeftPos, y(Math.abs(bal)), 'sum ' + (neg ? 'neg' : 'pos')),
    dues > 0.004 ? h('div', { class: 'acdues' }, line('📅', T.acDues, y(dues)),
      need > 0.004 ? line('➡️', T.acNeedMore, y(need), 'need') : h('div', { class: 'muted' }, '✓ ' + T.acEnough)) : null,
    h('div', { class: 'muted', style: 'font-size:12px' }, '⬇ ' + T.acOpen));
}
// Orders with this agent, grouped: still owed to the supplier (deposit paid), not paid yet, fully paid
function ordersCard(L) {
  const os = L.orders || [];
  if (!os.length) return null;
  const y = (x) => fmt(x, 2) + ' ¥', today = new Date().toISOString().slice(0, 10);
  const row = (o) => h('a', { href: '#/items/' + o.id, class: 'ordrow ' + o.state },
    h('div', { class: 'grow' }, h('b', {}, '#' + o.id + ' ' + o.title),
      h('div', { class: 'muted' }, T.status[o.status] + (o.due ? ' · ' + (o.due < today ? '⚠️ ' + T.payLate : T.payDue) + ': ' + o.due : ''))),
    o.state === 'noprice' ? h('div', { class: 'muted' }, T.orNoPrice) : h('div', { class: 'ordnum' },
      o.left > 0.004 ? h('b', { dir: 'ltr', class: 'left' }, T.orLeft + ' ' + y(o.left)) : h('b', { class: 'ok' }, '✓ ' + T.orFull),
      h('div', { class: 'muted', dir: 'auto' }, T.orPaid + ' ' + fmt(o.paid, 2) + ' / ' + fmt(o.total, 2))));
  const group = (state, title) => { const g = os.filter(o => o.state === state); if (!g.length) return null;
    const sum = g.reduce((a, o) => a + (o.left || 0), 0);
    return h('div', { class: 'ordgrp' }, h('div', { class: 'row between' }, h('b', {}, title + ' (' + g.length + ')'), sum > 0.004 ? h('b', { dir: 'ltr', class: 'left' }, y(sum)) : null), g.map(row)); };
  return h('div', { class: 'card' }, h('b', { style: 'font-size:16px' }, '📦 ' + T.orTitle),
    group('part', '🟠 ' + T.orPart), group('none', '🔴 ' + T.orNone), group('noprice', '⚪ ' + T.orNoPriceG), group('full', '🟢 ' + T.orFullG));
}

async function renderLedger() {
  const ag = ME.role === 'owner' ? curAgent() : null;
  const L = await api('/api/ledger' + (ag ? '?agent=' + ag : ''));
  const owner = ME.role === 'owner';
  const amt = h('input', { id: 'l-amt', type: 'number', step: 'any', min: '0', inputmode: 'decimal' }), note = h('input', { id: 'l-note' });
  let file = null; const fileLbl = h('span', { class: 'muted' });
  const err = h('div', { class: 'err' });
  const save = async () => {
    if (!(Number(amt.value) > 0)) { err.textContent = T.amountNeeded; return; }
    await api('/api/ledger', { method: 'POST', body: { kind: 'transfer_in', amount_rmb: amt.value, note: note.value, file, agent_id: L.agent_id } }); renderLedger();
  };
  const rowTitle = (r) => r.kind === 'transfer_in' ? '💰 ' + T.transferArrived : '#' + r.item_id + ' ' + (r.title || '') + ' · ' + (r.pay_kind ? T.payKind[r.pay_kind] : r.note === 'domestic' ? T.domestic : r.note === 'purchase' ? T.goods : r.note);
  shell(T.tabs.ledger, MULTI() ? '👤 ' + L.agent_name + ' · ' + T.commission + ' ' + fmt(L.commission_rate * 100, 1) + '%' : null, [
    agentChips(ag, () => renderLedger()),
    ...confirmBoxes(L.rows.filter(r => r.kind === 'transfer_in' && (r.status === 'pending' || r.status === 'rejected')).reverse(), renderLedger),
    accountSummary(L),
    ordersCard(L),
    L.unproven.length ? h('div', { class: 'notice' }, T.unproven + ': ', L.unproven.map(u => h('a', { href: '#/items/' + u.id, style: 'margin-inline-end:8px' }, '#' + u.id))) : null,
    owner ? h('div', { class: 'card' }, h('b', {}, '💰 ' + T.addTransfer), h('div', { class: 'muted' }, T.addTransferHint),
      h('div', { class: 'grid2' }, h('label', { for: 'l-amt' }, T.amount, amt), h('label', { for: 'l-note' }, T.note, note)),
      h('div', { class: 'row' }, h('button', { class: 'btn small', onclick: () => pickFile('image/*,application/pdf', async (fl) => { fileLbl.textContent = '…'; [file] = await uploadMany([fl], () => {}); fileLbl.textContent = file ? '✓ ' + fl.name : ''; }) }, '📎 ' + T.transferReceipt), fileLbl),
      err, h('button', { class: 'btn primary', onclick: save }, T.save)) : null,
    L.rows.length ? null : h('div', { class: 'muted' }, T.empty),
    L.rows.map(r => h('div', { class: 'card ledrow' },
      h('div', { class: 'row between' },
        h('div', { class: 'grow' }, r.item_id ? h('a', { href: '#/items/' + r.item_id, style: 'font-weight:600' }, rowTitle(r)) : h('div', { style: 'font-weight:600' }, rowTitle(r)),
          h('div', { class: 'muted' }, (r.status === 'pending' ? '⏳ ' + T.waitConfirm + ' · ' : r.status === 'rejected' ? '⚠️ ' + T.notArrived + ' · ' : r.status === 'confirmed' ? '✓ ' + T.confirmedTag + ' · ' : '') + when(r.created_at) + (r.kind === 'transfer_in' && r.note ? ' · ' + r.note : '') + (r.kind === 'expense' && L.commission_rate ? ' · ' + T.inclCommission : ''))),
        h('div', { style: 'text-align:end' }, h('b', { dir: 'ltr', style: 'color:' + (r.kind === 'transfer_in' ? '#0E7C66' : '#1B2426') }, (r.kind === 'transfer_in' ? '+' : '−') + fmt(r.with_commission, 2) + ' ¥' + (r.status === 'pending' || r.status === 'rejected' ? ' ⏳' : '')),
          h('div', { class: 'muted', dir: 'ltr', style: 'color:' + (r.after < 0 ? '#B42318' : '') }, T.balAfter + ' ' + fmt(r.after, 2)))),
      r.file || (owner && r.kind === 'transfer_in') ? h('div', { class: 'row' },
        r.file ? h('a', { href: fileUrl(r.file), target: '_blank' }, '📎 ' + T.transferReceipt) : null, h('span', { class: 'grow' }),
        owner && r.kind === 'transfer_in' ? h('button', { class: 'btn small', onclick: (e) => { const bt = e.currentTarget; if (bt.dataset.sure) return api('/api/ledger/' + r.id, { method: 'DELETE' }).then(renderLedger); bt.dataset.sure = '1'; bt.textContent = T.sureDelete; } }, T.del) : null) : null))
  ]);
}

// ---------- report (owner) ----------
const dayLabel = (day, today) => {
  const ago = Math.round((Date.parse(today) - Date.parse(day)) / 86400000);
  return ago === 0 ? T.today : ago === 1 ? T.yesterday : new Date(day + 'T12:00:00Z').toLocaleDateString('ar-EG', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
};
const noteRows = (notes) => notes.map(n => h('div', { class: n.read ? 'muted' : 'unread', style: 'white-space:pre-wrap' }, new Date(n.created_at).toLocaleTimeString('ar-EG', { timeStyle: 'short' }) + ' · ' + n.text));
// Older days stay closed; a day's notes are only loaded when it is tapped
function previousDays(days, today) {
  const list = h('div', { style: 'display:none' });
  const PAGE = 14;
  let shown = 0;
  const more = h('button', { class: 'btn small', onclick: () => addDays() }, T.olderDays);
  const addDays = () => {
    for (const d of days.slice(shown, shown + PAGE)) {
      const body = h('div', { style: 'display:none;padding:4px 0 8px' });
      let loaded = false;
      const btn = h('button', { class: 'btn dayrow', 'aria-expanded': 'false', onclick: async () => {
        const open = body.style.display === 'none';
        body.style.display = open ? '' : 'none';
        btn.setAttribute('aria-expanded', String(open));
        if (!open || loaded) return;
        loaded = true;
        body.replaceChildren(h('div', { class: 'muted' }, '…'));
        try { body.replaceChildren(...noteRows(await api('/api/notifications?day=' + d.day))); }
        catch (e) { loaded = false; body.replaceChildren(h('div', { class: 'err' }, e.message)); }
      } }, h('span', {}, dayLabel(d.day, today)), h('span', { class: d.unread ? 'unread' : 'muted' }, d.unread ? fmt(d.unread) + ' ' + T.newNotes : fmt(d.count)));
      list.insertBefore(h('div', {}, btn, body), more);
    }
    shown += PAGE;
    if (shown >= days.length) more.remove();
  };
  list.append(more); addDays();
  const toggle = h('button', { class: 'btn', 'aria-expanded': 'false', onclick: () => {
    const open = list.style.display === 'none';
    list.style.display = open ? '' : 'none';
    toggle.setAttribute('aria-expanded', String(open));
  } }, '📅 ' + T.previousDays);
  return h('div', {}, toggle, list);
}
async function renderReport() {
  const R = await api('/api/report');
  const N = await api('/api/notifications/days');
  const latest = N.days.length ? await api('/api/notifications?day=' + N.days[0].day) : [];
  if (N.days.some(d => d.unread)) api('/api/notifications/read', { method: 'POST' }).then(() => { ALERT.unread = 0; paintBadges(); }).catch(() => {});
  const rate = h('input', { id: 'r-rate', type: 'number', step: 'any', value: ME.settings.egp_per_rmb || '' });
  shell(T.tabs.report, T.week, [
    notifyCard(),
    h('div', { class: 'card grid2', style: 'display:grid' },
      h('div', {}, h('div', { class: 'muted' }, T.newItems), h('b', { style: 'font-size:20px' }, fmt(R.new_this_week))),
      h('div', {}, h('div', { class: 'muted' }, T.status.arrived), h('b', { style: 'font-size:20px' }, fmt(R.arrived_this_week))),
      h('div', {}, h('div', { class: 'muted' }, T.weekSpent), h('b', { style: 'font-size:20px' }, fmt(R.spent_week_rmb) + ' ¥')),
      h('div', {}, h('div', { class: 'muted' }, T.commission), h('b', { style: 'font-size:20px' }, fmt(R.commission_week_rmb) + ' ¥'))),
    R.attention.length ? h('div', { class: 'alert' }, h('b', {}, T.attention), R.attention.map(a => h('div', {}, h('a', { href: '#/items/' + a.id }, '#' + a.id + ' ' + a.title), ': ' + a.missing.map(k => T.need[k]).join('، ')))) : null,
    h('div', { class: 'card' }, h('b', {}, T.notifications + (N.days.length ? ' · ' + dayLabel(N.days[0].day, N.today) : '')),
      N.days.length ? noteRows(latest) : h('div', { class: 'muted' }, T.empty),
      N.days.length > 1 ? previousDays(N.days.slice(1), N.today) : null,
      h('button', { class: 'btn', onclick: async () => { await api('/api/reminders/run', { method: 'POST' }); renderReport(); } }, T.runReminders)),
    R.per_agent.length > 1 ? h('div', { class: 'card' }, h('b', {}, T.perAgent),
      h('div', { class: 'cmp' }, h('table', {}, h('thead', {}, h('tr', {}, [T.agent, T.openOrders, T.offersN, T.approvedN, T.spent, T.score].map(x => h('th', {}, x)))),
        h('tbody', {}, R.per_agent.filter(a => a.active).map(a => h('tr', {}, h('td', {}, a.name), h('td', {}, fmt(a.open)), h('td', {}, fmt(a.offers)), h('td', {}, fmt(a.approved)), h('td', {}, fmt(a.spent_rmb) + ' ¥'), h('td', {}, a.rating == null ? '—' : fmt(a.rating, 1)))))))) : null,
    ME.pin_weak ? h('div', { class: 'alert' }, h('b', {}, '⚠️ ' + T.weakPin), h('div', {}, T.weakPinHint)) : null,
    devicesCard(),
    agentsCard(),
    pinCard(),
    updateCard(),
    h('div', { class: 'card' }, h('b', {}, T.settings), h('label', { for: 'r-rate' }, T.rate, rate),
      h('button', { class: 'btn primary', onclick: async () => { await api('/api/settings', { method: 'POST', body: { egp_per_rmb: rate.value } }); ME = await api('/api/me'); renderReport(); } }, T.save))
  ]);
}

// Dr. Mahmoud adds and edits his agents here
function agentsCard() {
  const reload = async () => { ME = await api('/api/me'); renderReport(); };
  const dialog = (a) => {
    const name = h('input', { id: 'ag-name', value: a ? a.name : '' });
    const pin = h('input', { id: 'ag-pin', type: 'text', inputmode: 'numeric', placeholder: a ? T.pinKeep : '' });
    const com = h('input', { id: 'ag-com', type: 'number', step: 'any', value: fmtPct(a ? a.commission : ME.settings.commission) });
    const err = h('div', { class: 'err' });
    const md = modal(h('b', {}, a ? T.editAgent : T.addAgent),
      h('label', { for: 'ag-name' }, T.agentName, name), h('label', { for: 'ag-pin' }, T.agentPin, pin), h('label', { for: 'ag-com' }, T.commissionPct, com),
      a ? null : h('div', { class: 'muted' }, T.agentPinHint), err,
      h('div', { class: 'row' }, h('button', { class: 'btn primary grow', onclick: async () => {
        try {
          const body = { name: name.value, commission_pct: com.value };
          if (pin.value || !a) body.pin = pin.value;
          await api(a ? '/api/agents/' + a.id : '/api/agents', { method: a ? 'PATCH' : 'POST', body });
          md.remove(); reload();
        } catch (e) { err.textContent = T.agentErr[e.message] || e.message; }
      } }, T.save), h('button', { class: 'btn grow', onclick: () => md.remove() }, T.cancel)));
  };
  return h('div', { class: 'card' }, h('b', {}, T.agents),
    (ME.agents || []).map(a => h('div', { class: 'row between', style: 'gap:8px;' + (a.active ? '' : 'opacity:.55') },
      h('div', { class: 'grow' }, h('b', {}, presenceDot(presenceText(a.last_seen).on), ' ', a.name), h('div', { class: 'muted' }, T.commission + ' ' + fmtPct(a.commission) + '%' + (a.active ? '' : ' · ' + T.inactive) + ' · ' + (a.wechat ? T.wxAgentOn : T.wxAgentOff)), h('div', { class: 'muted' }, presenceText(a.last_seen).text)),
      h('button', { class: 'btn small', onclick: () => dialog(a) }, T.edit),
      h('button', { class: 'btn small', onclick: async () => { try { await api('/api/agents/' + a.id, { method: 'PATCH', body: { active: !a.active } }); reload(); } catch (e) { alertBox(T.agentErr[e.message] || e.message); } } }, a.active ? T.stop : T.activate))),
    h('button', { class: 'btn primary', onclick: () => dialog(null) }, '+ ' + T.addAgent));
}
// Devices: approve new phones, remove old ones
function devicesCard() {
  const box = h('div', { class: 'card' }, h('b', {}, T.devices), h('div', { class: 'muted' }, '…'));
  const act = async (id, action) => { try { await api('/api/devices/' + id, { method: 'POST', body: { action } }); load(); } catch (e) { alertBox(T.devErr[e.message] || e.message); } };
  const load = async () => {
    const list = await api('/api/devices').catch(() => []);
    const row = (d) => h('div', { class: d.status === 'pending' ? 'notice' : '', style: 'display:flex;flex-direction:column;gap:4px;padding:8px 0;border-bottom:1px solid var(--line)' },
      h('div', { class: 'row between' }, h('b', {}, (d.role === 'owner' ? T.owner : d.user_name) + (d.current ? ' · ' + T.thisDevice : '')), h('span', { class: 'badge', style: 'background:' + ({ pending: '#B45309', approved: '#0E7C66', rejected: '#9B2C1F' }[d.status]) }, T.devStatus[d.status])),
      h('div', { class: 'muted', dir: 'ltr', style: 'text-align:right' }, d.name + ' · ' + (d.last_ip || d.ip)),
      h('div', { class: 'muted' }, (d.last_seen ? T.lastSeen + ' ' + when(d.last_seen) : T.requested + ' ' + when(d.created_at))),
      d.status === 'pending' ? h('div', { class: 'row' }, h('button', { class: 'btn primary grow', onclick: () => act(d.id, 'approve') }, T.approveDev), h('button', { class: 'btn grow', onclick: () => act(d.id, 'reject') }, T.rejectDev))
        : d.status === 'approved' && !d.current ? h('button', { class: 'btn small', onclick: () => act(d.id, 'remove') }, T.removeDev)
        : d.status === 'rejected' ? h('button', { class: 'btn small', onclick: () => act(d.id, 'approve') }, T.approveDev) : null);
    box.replaceChildren(h('b', {}, T.devices), h('div', { class: 'muted' }, T.devicesHint), ...list.map(row));
  };
  load();
  return box;
}
// Change my PIN (6 digits or more)
function pinCard() {
  const cur = h('input', { id: 'pc-cur', type: 'password', inputmode: 'numeric', autocomplete: 'current-password' });
  const nw = h('input', { id: 'pc-new', type: 'password', inputmode: 'numeric', autocomplete: 'new-password' });
  const nw2 = h('input', { id: 'pc-new2', type: 'password', inputmode: 'numeric', autocomplete: 'new-password' });
  const msg = h('div', {});
  return h('div', { class: 'card' }, h('b', {}, T.changePin),
    h('label', { for: 'pc-cur' }, T.curPin, cur), h('label', { for: 'pc-new' }, T.newPin, nw), h('label', { for: 'pc-new2' }, T.newPin2, nw2), msg,
    h('button', { class: 'btn primary', onclick: async () => {
      msg.className = 'err';
      if (nw.value !== nw2.value) { msg.textContent = T.pinMismatch; return; }
      try { await api('/api/me/pin', { method: 'POST', body: { current: cur.value, pin: nw.value } }); ME = await api('/api/me'); msg.className = 'good'; msg.textContent = T.pinChanged; cur.value = nw.value = nw2.value = ''; }
      catch (e) { msg.textContent = T.pinErr[e.message] || e.message; }
    } }, T.save));
}

// "Update the app" button: no terminal needed after the first install
function updateCard() {
  const box = h('div', { class: 'card' }, h('b', {}, T.updTitle), h('div', { class: 'muted' }, '…'));
  let timer = null, sawRunning = false;
  const draw = (u, err) => {
    if (!box.isConnected && timer) { clearInterval(timer); return; }
    const running = u && (u.state === 'running' || u.requested);
    if (running) sawRunning = true;
    const status = err ? (sawRunning ? T.updRestarting : T.updOffline)
      : !u.installed ? T.updNotInstalled
      : running ? T.updRunning
      : sawRunning && u.state === 'ok' ? T.updDone
      : u.state === 'failed' && sawRunning ? T.updFailed
      : u.available ? T.updAvailable : T.updLatest;
    const done = !err && sawRunning && u.state === 'ok';
    box.replaceChildren(...[h('b', {}, T.updTitle),
      h('div', {}, status),
      u && u.version ? h('div', { class: 'muted', dir: 'ltr' }, 'v ' + u.version.slice(0, 7) + (u.latest && u.available ? ' → ' + u.latest.slice(0, 7) : '')) : null,
      done ? h('button', { class: 'btn primary', onclick: () => location.reload() }, T.updReload)
        : u && u.installed && !running && !err ? h('button', { class: 'btn' + (u.available ? ' primary' : ''), onclick: start }, T.updNow) : null,
      u && u.log && (running || u.state === 'failed') ? h('details', {}, h('summary', { class: 'muted' }, T.updLog), h('pre', { dir: 'ltr', style: 'white-space:pre-wrap;font-size:11px;max-height:220px;overflow:auto' }, u.log)) : null].filter(Boolean));
    if (done || (!running && !err && sawRunning)) { clearInterval(timer); timer = null; }
  };
  const load = async () => { try { draw(await api('/api/update')); } catch (e) { draw(null, e); } };
  const start = async () => {
    try { await api('/api/update', { method: 'POST' }); sawRunning = true; } catch (e) { /* already running */ }
    load(); clearInterval(timer); timer = setInterval(load, 4000);
  };
  load();
  return box;
}
const fmtPct = (x) => x == null ? '' : String(Math.round(x * 1000) / 10);
function alertBox(text) { const md = modal(h('div', {}, text), h('button', { class: 'btn primary', onclick: () => md.remove() }, 'OK')); }

boot();
