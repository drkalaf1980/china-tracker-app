// China purchase tracking app: server (zero dependencies, Node 22+)
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const ai = require('./ai');
const webpush = require('./push');
const { readSheet } = require('./sheet');

const PORT = Number(process.env.PORT || 8080);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const PUBLIC_DIR = path.join(__dirname, 'public');
const REMINDER_HOUR = Number(process.env.REMINDER_HOUR || 9); // local hour in TZ below
const TZ = process.env.APP_TZ || 'Africa/Cairo';
const STALL_DAYS = Number(process.env.STALL_DAYS || 2);
const MAX_UPLOAD = 25 * 1024 * 1024;
const MAX_VIDEO = 200 * 1024 * 1024; // videos go straight to disk, never held in memory

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'app.db'));
const q1sql = (sql) => db.prepare(sql).get();
db.exec(`
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, role TEXT, name TEXT, pin_hash TEXT, token TEXT, commission REAL, active INTEGER DEFAULT 1, created_at TEXT);
CREATE TABLE IF NOT EXISTS devices(id INTEGER PRIMARY KEY, user_id INTEGER, dev_hash TEXT, name TEXT, ip TEXT, status TEXT, created_at TEXT, decided_at TEXT, last_seen TEXT, last_ip TEXT);
CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY, user_id INTEGER, device_id INTEGER, created_at TEXT, expires_at TEXT);
CREATE TABLE IF NOT EXISTS item_agents(item_id INTEGER, agent_id INTEGER, created_at TEXT, PRIMARY KEY(item_id, agent_id));
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS push_subs(id INTEGER PRIMARY KEY, user_id INTEGER, endpoint TEXT UNIQUE, p256dh TEXT, auth TEXT, ua TEXT, created_at TEXT, last_ok TEXT, fails INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS suppliers(id INTEGER PRIMARY KEY, name TEXT, platform TEXT, link TEXT, contact TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS items(
  id INTEGER PRIMARY KEY, title TEXT, qty INTEGER DEFAULT 1, image TEXT, link TEXT,
  status TEXT DEFAULT 'requested', supplier_id INTEGER, payment_method TEXT,
  unit_price_rmb REAL, domestic_ship_rmb REAL, intl_ship_egp REAL, customs_egp REAL, sell_price_egp REAL,
  courier TEXT, tracking_no TEXT, tracking_status TEXT, tracking_updated_at TEXT,
  rating TEXT, rating_note TEXT, created_at TEXT, updated_at TEXT,
  bought_at TEXT, domestic_at TEXT, warehouse_at TEXT, photos_at TEXT, qc_at TEXT, shipped_at TEXT, arrived_at TEXT, rated_at TEXT);
CREATE TABLE IF NOT EXISTS proofs(id INTEGER PRIMARY KEY, item_id INTEGER, type TEXT, value TEXT, file TEXT, by_role TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY, by_role TEXT, kind TEXT, body TEXT, body_ar TEXT, file TEXT, item_id INTEGER, created_at TEXT);
CREATE TABLE IF NOT EXISTS ledger(id INTEGER PRIMARY KEY, kind TEXT, item_id INTEGER, amount_rmb REAL, note TEXT, file TEXT, by_role TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS ai_checks(id INTEGER PRIMARY KEY, item_id INTEGER, proof_id INTEGER, kind TEXT, result TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS quotes(id INTEGER PRIMARY KEY, item_id INTEGER, supplier_name TEXT, platform TEXT, link TEXT, specs TEXT, specs_ar TEXT,
  unit_price_rmb REAL, moq INTEGER, domestic_ship_rmb REAL, lead_days INTEGER, file TEXT, note TEXT, status TEXT DEFAULT 'offered', decision_note TEXT, by_role TEXT, created_at TEXT, decided_at TEXT);
CREATE TABLE IF NOT EXISTS supplier_invites(id INTEGER PRIMARY KEY, token_hash TEXT UNIQUE, label TEXT, status TEXT DEFAULT 'open', created_at TEXT, expires_at TEXT, used_at TEXT, used_ip TEXT, supplier_id INTEGER);
CREATE TABLE IF NOT EXISTS notifications(id INTEGER PRIMARY KEY, role TEXT, item_id INTEGER, text TEXT, read INTEGER DEFAULT 0, created_at TEXT);
`);

// Version 1 had one agent: users.role was UNIQUE. Rebuild the table so there can be several agents.
if (/role TEXT UNIQUE/.test((q1sql("SELECT sql FROM sqlite_master WHERE name='users'") || {}).sql || '')) {
  db.exec(`BEGIN;
    CREATE TABLE users_v2(id INTEGER PRIMARY KEY, role TEXT, name TEXT, pin_hash TEXT, token TEXT, commission REAL, active INTEGER DEFAULT 1, created_at TEXT);
    INSERT INTO users_v2(id,role,name,pin_hash,token,active) SELECT id,role,name,pin_hash,token,1 FROM users;
    DROP TABLE users; ALTER TABLE users_v2 RENAME TO users; COMMIT;`);
}
// Columns added after the first release
for (const [t, c] of [['items', 'agent_id INTEGER'], ['messages', 'agent_id INTEGER'], ['ledger', 'agent_id INTEGER'], ['quotes', 'agent_id INTEGER'], ['notifications', 'user_id INTEGER'], ['users', 'last_seen TEXT'], ['users', 'pin_weak INTEGER'], ['users', 'lang TEXT'], ['users', 'wx_token TEXT'], ['ledger', 'pay_kind TEXT'], ['ledger', 'status TEXT'], ['ledger', 'confirmed_at TEXT'], ['items', 'pay_due TEXT'], ['messages', 'body_zh TEXT'], ['quotes', 'specs_zh TEXT'], ['items', 'spec_request_zh TEXT'], ['messages', 'body_en TEXT'], ['messages', 'body_ar TEXT'], ['items', 'spec_request TEXT'], ['items', 'quote_requested_at TEXT'], ['items', 'spec_request_en TEXT'], ...['contact_name', 'phone', 'wechat', 'email', 'address', 'bank_name', 'bank_account', 'account_name', 'alipay', 'products', 'notes', 'status', 'source', 'submitted_ip', 'approved_at'].map(c => ['suppliers', c + ' TEXT']), ['suppliers', 'invite_id INTEGER'], ['suppliers', 'product_title TEXT'], ...['delivered_at', 'read_at', 'edited_at', 'updated_at', 'body_orig'].map(c => ['messages', c + ' TEXT'])]) {
  try { db.exec(`ALTER TABLE ${t} ADD COLUMN ${c}`); } catch { /* already there */ }
}
// Product photos Dr. Mahmoud replaced (JSON list), so they stop showing on the item page
try { db.exec('ALTER TABLE items ADD COLUMN image_old TEXT'); } catch { /* already there */ }
// More photos and videos of the product, after the main photo (JSON list, in order)
try { db.exec('ALTER TABLE items ADD COLUMN media TEXT'); } catch { /* already there */ }
const now = () => new Date().toISOString();
const q = (sql, ...a) => db.prepare(sql).all(...a);
const q1 = (sql, ...a) => db.prepare(sql).get(...a);
const run = (sql, ...a) => db.prepare(sql).run(...a);
const getSetting = (k, d) => { const r = q1('SELECT value FROM settings WHERE key=?', k); return r ? r.value : d; };
const setSetting = (k, v) => run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v));
if (!getSetting('commission')) setSetting('commission', '0.05');
if (!getSetting('egp_per_rmb')) setSetting('egp_per_rmb', '0');

// ---------- auth ----------
// PINs are stored with scrypt and a random salt per user ("s1$salt$hash").
// Hashes from version 1 (sha256) still work and are upgraded at the next login.
const SCRYPT = { N: 16384, r: 8, p: 1 };
const MIN_PIN = 6;
const sha = (x) => crypto.createHash('sha256').update(String(x)).digest('hex');
function hashPin(pin) {
  const salt = crypto.randomBytes(16);
  return `s1$${salt.toString('hex')}$${crypto.scryptSync(String(pin), salt, 32, SCRYPT).toString('hex')}`;
}
function checkPin(stored, pin) {
  if (!stored) return false;
  pin = String(pin == null ? '' : pin);
  if (stored.startsWith('s1$')) {
    const [, salt, h] = stored.split('$');
    return crypto.timingSafeEqual(crypto.scryptSync(pin, Buffer.from(salt, 'hex'), 32, SCRYPT), Buffer.from(h, 'hex'));
  }
  const a = Buffer.from(sha('cat-salt:' + pin)), b = Buffer.from(stored);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const pinWeak = (pin) => (String(pin).length < MIN_PIN ? 1 : 0);
const pinTaken = (pin, exceptId = 0) => q('SELECT id,pin_hash FROM users WHERE id!=?', exceptId).some(u => checkPin(u.pin_hash, pin));

// A PIN in the settings file (/etc/china-tracker.env) is applied only when that value changes,
// so a PIN changed later in the app is not overwritten on every restart or update.
function applyEnvPin(userId, pin, key) {
  if (!pin || !userId) return;
  const marker = getSetting(key);
  if (marker && checkPin(marker, pin)) return;
  run('UPDATE users SET pin_hash=?, pin_weak=? WHERE id=?', hashPin(pin), pinWeak(pin), userId);
  setSetting(key, hashPin(pin));
}
(function seedUsers() {
  const oPin = process.env.OWNER_PIN, aPin = process.env.AGENT_PIN;
  let owner = q1("SELECT id FROM users WHERE role='owner' ORDER BY id LIMIT 1");
  if (!owner && oPin) { run("INSERT INTO users(role,name,pin_hash,pin_weak,active,created_at) VALUES('owner',?,?,?,1,?)", process.env.OWNER_NAME || 'Dr. Mahmoud', hashPin(oPin), pinWeak(oPin), now()); setSetting('owner_env_pin', hashPin(oPin)); }
  else if (owner) applyEnvPin(owner.id, oPin, 'owner_env_pin');
  const first = q1("SELECT id FROM users WHERE role='agent' ORDER BY id LIMIT 1");
  if (!first && aPin) { run("INSERT INTO users(role,name,pin_hash,pin_weak,active,created_at) VALUES('agent',?,?,?,1,?)", process.env.AGENT_NAME || 'Agent', hashPin(aPin), pinWeak(aPin), now()); setSetting('agent_env_pin', hashPin(aPin)); }
  else if (first) applyEnvPin(first.id, aPin, 'agent_env_pin');
})();
const OWNER_ID = () => (q1("SELECT id FROM users WHERE role='owner' ORDER BY id LIMIT 1") || {}).id;
const agentList = () => q("SELECT id,name,commission,active,last_seen FROM users WHERE role='agent' ORDER BY id");
const activeAgents = () => agentList().filter(a => a.active);
const agentById = (id) => id ? q1("SELECT id,name,commission,active FROM users WHERE role='agent' AND id=?", id) : null;
const agentName = (id) => (agentById(id) || {}).name || 'Agent';
const defaultCommission = () => Number(getSetting('commission', '0.05'));
const commissionFor = (agentId) => { const a = agentById(agentId); return a && a.commission != null ? a.commission : defaultCommission(); };

// One-time: put goods and domestic shipping of every ordered item into the account (runs after startup)
setImmediate(() => { if (getSetting('ledger_sync_v2')) return; QUIET_MONEY = true; for (const it of q("SELECT id FROM items WHERE status!='requested'")) { try { syncItemMoney(it.id); } catch (e) { console.error('[ledger sync]', e.message); } } setSetting('ledger_sync_v2', '1'); QUIET_MONEY = false; });

// One-time move of version-1 data to the first agent
if (!getSetting('multi_agent_migrated')) {
  const first = q1("SELECT id FROM users WHERE role='agent' ORDER BY id LIMIT 1");
  if (first) {
    for (const t of ['items', 'messages', 'ledger', 'quotes']) run(`UPDATE ${t} SET agent_id=? WHERE agent_id IS NULL`, first.id);
    run("UPDATE notifications SET user_id=? WHERE user_id IS NULL AND role='agent'", first.id);
    run("UPDATE notifications SET user_id=? WHERE user_id IS NULL AND role='owner'", OWNER_ID());
    run('INSERT OR IGNORE INTO item_agents(item_id,agent_id,created_at) SELECT id,?,? FROM items', first.id, now());
    setSetting('multi_agent_migrated', now());
  }
}

// ---------- sessions and approved devices ----------
// Each browser gets a device id (cookie "dev"). A login from a new device stays "pending" until
// Dr. Mahmoud approves it in the app, so a shared PIN alone is not enough to get in.
const SESSION_DAYS = 180;
function cookies(req) {
  const o = {};
  for (const part of String(req.headers.cookie || '').split(';')) { const i = part.indexOf('='); if (i > 0) o[part.slice(0, i).trim()] = part.slice(i + 1).trim(); }
  return o;
}
const isHttps = (req) => String(req.headers['x-forwarded-proto'] || '') === 'https';
function setCookie(req, res, name, val, maxAge) {
  res.cookies = [...(res.cookies || []), `${name}=${val}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isHttps(req) ? '; Secure' : ''}`];
}
// Caddy (on this server) adds the visitor's address as the last X-Forwarded-For entry
function clientIp(req) {
  const ra = String(req.socket.remoteAddress || '');
  const xff = String(req.headers['x-forwarded-for'] || '').split(',').map(x => x.trim()).filter(Boolean);
  return ((/^(::ffff:)?127\.|^::1$/.test(ra) && xff.length) ? xff[xff.length - 1] : ra).replace(/^::ffff:/, '');
}
function deviceName(ua) {
  ua = String(ua || '');
  const model = (/Android [\d.]+; (?:[a-z]{2}-[a-z]{2}; )?([^;)]+)/i.exec(ua) || [])[1];
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' + (model && model !== 'K' ? ' ' + model.trim() : '') : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Unknown';
  const br = /MicroMessenger/.test(ua) ? 'WeChat' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  return (br + ' · ' + os).slice(0, 80);
}
const token = () => crypto.randomBytes(32).toString('hex');
function newSession(req, res, userId, deviceId) {
  const t = token();
  run('INSERT INTO sessions(token_hash,user_id,device_id,created_at,expires_at) VALUES(?,?,?,?,?)', sha(t), userId, deviceId, now(), new Date(Date.now() + SESSION_DAYS * 86400000).toISOString());
  setCookie(req, res, 'tok', t, SESSION_DAYS * 86400);
}
// The device id is kept twice: in the "dev" cookie and in the browser's localStorage (sent with the login).
// Some browsers/cleaners wipe cookies when closed; the localStorage copy then still recognizes the device.
const isDevId = (x) => /^[a-f0-9]{64}$/.test(String(x || ''));
function deviceFor(req, res, user, bodyDev) {
  let dev = isDevId(cookies(req).dev) ? cookies(req).dev : isDevId(bodyDev) ? String(bodyDev) : token();
  setCookie(req, res, 'dev', dev, 400 * 86400); // refreshed on every login (browsers cap cookies at 400 days)
  res.devId = dev;
  const d = q1('SELECT * FROM devices WHERE user_id=? AND dev_hash=?', user.id, sha(dev));
  if (d) return d;
  // Both copies lost (cookies and site data cleared): the same person, with the same browser and computer
  // and from the same internet address as an already-approved device, is that device again.
  const ip = clientIp(req), name = deviceName(req.headers['user-agent']);
  const same = q1("SELECT * FROM devices WHERE user_id=? AND status='approved' AND name=? AND (ip=? OR last_ip=?) ORDER BY COALESCE(last_seen,created_at) DESC LIMIT 1", user.id, name, ip, ip);
  if (same) { run('UPDATE devices SET dev_hash=?, last_ip=? WHERE id=?', sha(dev), ip, same.id); return q1('SELECT * FROM devices WHERE id=?', same.id); }
  // Dr. Mahmoud's first device is approved automatically (nobody else could approve it)
  const auto = user.role === 'owner' && !q1("SELECT 1 FROM devices WHERE user_id=? AND status='approved'", user.id);
  const info = run('INSERT INTO devices(user_id,dev_hash,name,ip,status,created_at,last_ip) VALUES(?,?,?,?,?,?,?)', user.id, sha(dev), deviceName(req.headers['user-agent']), clientIp(req), auto ? 'approved' : 'pending', now(), clientIp(req));
  return q1('SELECT * FROM devices WHERE id=?', Number(info.lastInsertRowid));
}
function userFrom(req, res) {
  const tok = cookies(req).tok;
  if (!/^[a-f0-9]{48,64}$/.test(tok || '')) return null;
  let s = q1('SELECT s.*, d.status FROM sessions s LEFT JOIN devices d ON d.id=s.device_id WHERE s.token_hash=?', sha(tok));
  if (!s) {
    // A login from before this update (token kept in users.token): keep that phone logged in as an approved device
    const legacy = q1('SELECT * FROM users WHERE token=? AND active=1', tok);
    if (!legacy || !res) return null;
    const dev = token();
    const di = run("INSERT INTO devices(user_id,dev_hash,name,ip,status,created_at,decided_at,last_ip) VALUES(?,?,?,?,'approved',?,?,?)", legacy.id, sha(dev), deviceName(req.headers['user-agent']), clientIp(req), now(), now(), clientIp(req));
    run('INSERT INTO sessions(token_hash,user_id,device_id,created_at,expires_at) VALUES(?,?,?,?,?)', sha(tok), legacy.id, Number(di.lastInsertRowid), now(), new Date(Date.now() + SESSION_DAYS * 86400000).toISOString());
    run('UPDATE users SET token=NULL WHERE id=?', legacy.id);
    setCookie(req, res, 'dev', dev, 2 * 365 * 86400);
    setCookie(req, res, 'tok', tok, SESSION_DAYS * 86400);
    s = q1('SELECT s.*, d.status FROM sessions s LEFT JOIN devices d ON d.id=s.device_id WHERE s.token_hash=?', sha(tok));
  }
  if (!s || s.expires_at < now() || !s.status) { if (s) run('DELETE FROM sessions WHERE token_hash=?', s.token_hash); return null; }
  const u = q1('SELECT id,role,name,last_seen,pin_weak,lang FROM users WHERE id=? AND active=1', s.user_id);
  if (!u) return null;
  u.pending = s.status !== 'approved';
  u.rejected = s.status === 'rejected';
  u.device_id = s.device_id;
  u.session = s.token_hash;
  // Presence: remember when each person last used the app (written at most every 20 seconds)
  if (!u.pending && (!u.last_seen || Date.now() - Date.parse(u.last_seen) > 20000)) {
    run('UPDATE users SET last_seen=? WHERE id=?', now(), u.id);
    run('UPDATE devices SET last_seen=?, last_ip=? WHERE id=?', now(), clientIp(req), s.device_id);
    markDelivered(u);
  }
  delete u.last_seen;
  return u;
}
// Version 1 could leave two agents with the same PIN (old sha256 hashes are equal); warn Dr. Mahmoud once
(function warnDuplicatePins() {
  const legacy = q("SELECT id,name,pin_hash FROM users WHERE role='agent' AND pin_hash NOT LIKE 's1$%'");
  const dup = legacy.filter(a => legacy.some(b => b.id !== a.id && b.pin_hash === a.pin_hash));
  if (dup.length && !getSetting('dup_pin_warned')) {
    setSetting('dup_pin_warned', now());
    setTimeout(() => notifyOwner('⚠️ الوكلاء دول ليهم نفس الرقم السري: ' + dup.map(a => a.name).join('، ') + '. غيّر رقم كل واحد من «التقرير» ثم «الوكلاء».'), 0);
  }
})();
const endSessions = (userId, exceptHash = '') => run('DELETE FROM sessions WHERE user_id=? AND token_hash!=?', userId, exceptHash);

// ---------- login lockout ----------
// 5 wrong PINs from one address, or 20 for one role from anywhere, within 15 minutes lock login for 15 minutes.
const FAILS = new Map();
const WINDOW = 15 * 60 * 1000;
function recent(key) { const t = Date.now(); const a = (FAILS.get(key) || []).filter(x => t - x < WINDOW); FAILS.set(key, a); return a; }
function lockedFor(ip, role) {
  const a = recent('ip:' + ip), b = recent('role:' + role);
  if (a.length >= 5) return Math.ceil((a[0] + WINDOW - Date.now()) / 1000);
  if (b.length >= 20) return Math.ceil((b[0] + WINDOW - Date.now()) / 1000);
  return 0;
}
function recordFail(ip, role) {
  recent('ip:' + ip).push(Date.now()); recent('role:' + role).push(Date.now());
  const n = recent('ip:' + ip).length, r = recent('role:' + role).length;
  if (n === 5 || r === 20) notifyOwner(`🔒 محاولات دخول غلط كتير (${role === 'owner' ? 'حسابك' : 'حساب وكيل'}) من ${ip}. الدخول اتقفل ١٥ دقيقة.`);
}

// ---------- supplier self-registration links ----------
// Dr. Mahmoud makes a link and sends it on WeChat. The supplier fills in their own details once.
// The link is a 256-bit random secret; only its hash is stored. It works once, expires, can be revoked,
// and the page behind it can only send one new supplier, which stays "pending" until he approves it.
const INVITE_DAYS = 7;
const MAX_OPEN_INVITES = 30;
const HITS = new Map();
function tooMany(key, limit, windowMs) { // true once a key went over its limit in the window
  const t = Date.now(); const a = (HITS.get(key) || []).filter(x => t - x < windowMs); a.push(t); HITS.set(key, a);
  return a.length > limit;
}
setInterval(() => { const t = Date.now(); for (const [k, a] of HITS) if (!a.length || t - a[a.length - 1] > 3600000) HITS.delete(k); }, 600000).unref();
const inviteToken = () => crypto.randomBytes(32).toString('base64url'); // 43 characters
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
function openInvite(tok) {
  if (!TOKEN_RE.test(tok || '')) return null;
  run("UPDATE supplier_invites SET status='expired' WHERE status='open' AND expires_at<?", now());
  return q1("SELECT * FROM supplier_invites WHERE token_hash=? AND status='open' AND expires_at>=?", sha(tok), now()) || null;
}
// Every field: text only, trimmed, no control characters, with a length limit and a pattern
const SUP_FIELDS = {
  name: { max: 100, req: true },
  contact_name: { max: 60 },
  phone: { max: 30, req: true, re: /^[+0-9 ()\-]{5,30}$/ },
  wechat: { max: 50, re: /^[A-Za-z0-9_\-+.@ ]{2,50}$/ },
  email: { max: 100, re: /^[^\s@<>"']{1,64}@[^\s@<>"']{1,60}\.[A-Za-z]{2,24}$/ },
  address: { max: 300 },
  link: { max: 500, re: /^https?:\/\/[^\s<>"']{3,490}$/i },
  products: { max: 300, req: true },
  bank_name: { max: 100 },
  account_name: { max: 100 },
  bank_account: { max: 40, re: /^[0-9A-Za-z \-]{4,40}$/ },
  alipay: { max: 100, re: /^[^\s<>"']{3,100}$/ },
  notes: { max: 500 },
};
function cleanSupplier(b) {
  const out = {}, bad = [];
  for (const [k, f] of Object.entries(SUP_FIELDS)) {
    const v = b[k];
    if (v != null && typeof v !== 'string') { bad.push(k); continue; }
    const t = String(v || '').normalize('NFC').replace(/[\u0000-\u0008\u000B-\u001F\u007F​-‏‪-‮⁦-⁩]/g, '').trim();
    if (!t) { if (f.req) bad.push(k); out[k] = ''; continue; }
    if (t.length > f.max || (f.re && !f.re.test(t))) { bad.push(k); continue; }
    out[k] = t;
  }
  return { out, bad };
}
async function publicInvite(req, res, url) {
  const ip = clientIp(req), m = req.method;
  const tok = url.pathname.slice('/api/invite/'.length);
  // Limits: 30 requests per address per 15 minutes; 10 wrong links per address; 200 wrong links in all
  if (tooMany('inv:' + ip, 30, WINDOW)) return send(res, 429, { error: 'slow_down' });
  if ((HITS.get('invbad:' + ip) || []).filter(x => Date.now() - x < WINDOW).length >= 10) return send(res, 429, { error: 'slow_down' });
  if ((HITS.get('invbad:all') || []).filter(x => Date.now() - x < WINDOW).length >= 200) return send(res, 429, { error: 'slow_down' });
  const inv = openInvite(tok);
  if (!inv) {
    tooMany('invbad:' + ip, 1e9, WINDOW);
    if (tooMany('invbad:all', 199, WINDOW) && !getSetting('inv_alarm_' + new Date().toISOString().slice(0, 10))) {
      setSetting('inv_alarm_' + new Date().toISOString().slice(0, 10), now());
      notifyOwner('🔒 محاولات كتير بلينكات موردين غلط. اتقفلت ١٥ دقيقة، ولا حاجة اتأثرت.');
    }
    return send(res, 404, { error: 'invalid_link' });
  }
  if (m === 'GET') return send(res, 200, { ok: true, expires_at: inv.expires_at });
  if (m !== 'POST') return send(res, 405, { error: 'method' });
  let b;
  try { const raw = await readBody(req, 16 * 1024); b = JSON.parse(raw.toString('utf8') || '{}'); } catch (e) { return send(res, e.code === 413 ? 413 : 400, { error: 'bad_request' }); }
  if (!b || typeof b !== 'object' || Array.isArray(b)) return send(res, 400, { error: 'bad_request' });
  const { out, bad } = cleanSupplier(b);
  if (bad.length) return send(res, 400, { error: 'invalid_fields', fields: bad });
  if (!out.bank_account && !out.alipay && !out.wechat) return send(res, 400, { error: 'invalid_fields', fields: ['bank_account'] });
  // Use the link up once, in one step, so two quick submits cannot both get through
  db.exec('BEGIN IMMEDIATE');
  try {
    const used = run("UPDATE supplier_invites SET status='used', used_at=?, used_ip=? WHERE id=? AND status='open' AND expires_at>=?", now(), ip, inv.id, now());
    if (used.changes !== 1) { db.exec('ROLLBACK'); return send(res, 404, { error: 'invalid_link' }); }
    const cols = Object.keys(SUP_FIELDS);
    const info = run(`INSERT INTO suppliers(${cols.join(',')},platform,contact,status,source,invite_id,submitted_ip,created_at) VALUES(${cols.map(() => '?').join(',')},?,?,?,?,?,?,?)`,
      ...cols.map(c => out[c]), '', out.phone, 'pending', 'invite', inv.id, ip, now());
    run('UPDATE supplier_invites SET supplier_id=? WHERE id=?', Number(info.lastInsertRowid), inv.id);
    run('UPDATE suppliers SET product_title=? WHERE id=?', inv.label || out.products.slice(0, 100), Number(info.lastInsertRowid));
    db.exec('COMMIT');
  } catch (e) { try { db.exec('ROLLBACK'); } catch { /* already closed */ } throw e; }
  notifyOwner(`🏭 مورد جديد سجّل بياناته: ${out.name}${inv.label ? ' (' + inv.label + ')' : ''}. راجعها ووافق من «الموردين».`);
  return send(res, 200, { ok: true });
}

// ---------- workflow ----------
const FLOW = ['requested', 'bought', 'domestic', 'warehouse', 'photos', 'qc_ok', 'shipped', 'arrived', 'rated'];
const STAMP = { bought: 'bought_at', domestic: 'domestic_at', warehouse: 'warehouse_at', photos: 'photos_at', qc_ok: 'qc_at', shipped: 'shipped_at', arrived: 'arrived_at', rated: 'rated_at' };
const DIRECT = ['wechat_pay', 'alipay_direct', 'bank_direct'];

function proofsOf(id) { return q('SELECT * FROM proofs WHERE item_id=? ORDER BY id', id); }
function has(proofs, type) { return proofs.some(p => p.type === type); }
function quotesOf(id) { return q('SELECT * FROM quotes WHERE item_id=? ORDER BY id', id); }
const invitedOf = (id) => q('SELECT agent_id FROM item_agents WHERE item_id=? ORDER BY agent_id', id).map(r => r.agent_id);
// Who does the buying: the agent of the approved offer, or the only agent the request went to
function syncAssign(itemId) {
  const ok = q1("SELECT agent_id FROM quotes WHERE item_id=? AND status='approved' ORDER BY id DESC LIMIT 1", itemId);
  const inv = invitedOf(itemId);
  const item = q1('SELECT status, agent_id FROM items WHERE id=?', itemId);
  let a = ok ? ok.agent_id : (inv.length === 1 ? inv[0] : null);
  if (item.status !== 'requested' && item.agent_id) a = item.agent_id; // never move an order that is already bought
  run('UPDATE items SET agent_id=? WHERE id=?', a, itemId);
  return a;
}
function canSee(user, item) {
  if (user.role === 'owner') return true;
  if (item.agent_id === user.id) return true;
  return item.agent_id == null && item.status === 'requested' && invitedOf(item.id).includes(user.id);
}
const canAct = (user, item) => user.role === 'owner' || item.agent_id === user.id;
function invite(itemId, agentIds) {
  for (const a of agentIds) run('INSERT OR IGNORE INTO item_agents(item_id,agent_id,created_at) VALUES(?,?,?)', itemId, a, now());
  return syncAssign(itemId);
}
// Valid active agent ids from a request body, or a fallback
function pickAgents(ids, fallback) {
  const act = activeAgents().map(a => a.id);
  const v = (Array.isArray(ids) ? ids : ids != null ? [ids] : []).map(Number).filter(x => act.includes(x));
  return v.length ? [...new Set(v)] : (fallback && act.includes(fallback) ? [fallback] : act.slice(0, 1));
}

// What is still required from the agent for an item, given its status.
function missing(item, proofs = proofsOf(item.id), quotes = quotesOf(item.id)) {
  const m = [];
  const at = FLOW.indexOf(item.status);
  if (item.status === 'requested' && item.quote_requested_at && !quotes.length) m.push('quote');
  if (at >= 1) {
    if (!item.supplier_id) m.push('supplier');
    if (!has(proofs, 'store_link')) m.push('store_link');
    if (!has(proofs, 'payment')) m.push('payment');
    if (DIRECT.includes(item.payment_method) && !has(proofs, 'supplier_card')) m.push('supplier_card');
    if (item.unit_price_rmb == null) m.push('price');
    if (!item.tracking_no && at < FLOW.indexOf('warehouse')) m.push('tracking_no');
  }
  if (item.status === 'warehouse' && !has(proofs, 'warehouse_photo')) m.push('warehouse_photo');
  if (item.status === 'photos' && !has(proofs, 'qc_media')) m.push('qc_media');
  return m;
}

// Gate checks before moving to a status. Returns list of missing requirements.
function gate(item, to, proofs) {
  const need = [];
  if (to === 'bought') {
    if (!quotesOf(item.id).some(x => x.status === 'approved')) need.push('approved_quote');
    if (!item.supplier_id) need.push('supplier');
    if (!has(proofs, 'store_link')) need.push('store_link');
    if (!has(proofs, 'payment')) need.push('payment');
    if (DIRECT.includes(item.payment_method) && !has(proofs, 'supplier_card')) need.push('supplier_card');
    if (item.unit_price_rmb == null) need.push('price');
  }
  if (to === 'domestic' && !item.tracking_no) need.push('tracking_no');
  if (to === 'photos' && !has(proofs, 'warehouse_photo')) need.push('warehouse_photo');
  if (to === 'qc_ok' && !has(proofs, 'qc_media')) need.push('qc_media');
  if (to === 'rated' && !item.rating) need.push('rating');
  return need;
}

function costs(item) {
  const c = commissionFor(item.agent_id);
  const rate = Number(getSetting('egp_per_rmb', '0')) || null;
  const qty = item.qty || 1;
  const goods = item.unit_price_rmb != null ? item.unit_price_rmb * qty : null;
  const dom = item.domestic_ship_rmb || 0;
  const commission = goods != null ? (goods + dom) * c : null;
  const totalRmb = goods != null ? goods + dom + commission : null;
  const totalEgp = totalRmb != null && rate ? totalRmb * rate + (item.intl_ship_egp || 0) + (item.customs_egp || 0) : null;
  const unitEgp = totalEgp != null ? totalEgp / qty : null;
  const margin = unitEgp != null && item.sell_price_egp ? (item.sell_price_egp - unitEgp) / item.sell_price_egp : null;
  return { commission_rate: c, egp_per_rmb: rate, goods_rmb: goods, domestic_rmb: dom, commission_rmb: commission, total_rmb: totalRmb, total_egp: totalEgp, unit_cost_egp: unitEgp, margin };
}

// Payments to the supplier for one item: deposit / down payment / final / full. What is left and when it is due.
const PAY_KINDS = ['deposit', 'final', 'full'];
function itemGoodsTotal(item) {
  let price = item.unit_price_rmb;
  if (price == null) { const qa = q1("SELECT unit_price_rmb FROM quotes WHERE item_id=? AND status='approved'", item.id); price = qa ? qa.unit_price_rmb : null; }
  return price != null ? r2(price * (item.qty || 1)) : null;
}
function paymentsOf(item) {
  const list = q("SELECT id,pay_kind kind,amount_rmb,note,file,by_role,created_at FROM ledger WHERE item_id=? AND kind='expense' AND pay_kind IS NOT NULL ORDER BY id", item.id);
  const total = itemGoodsTotal(item);
  const paid = r2(list.reduce((a, x) => a + x.amount_rmb, 0));
  const remaining = total != null ? r2(Math.max(0, total - paid)) : null;
  return { list, total, paid, remaining, due: remaining > 0 && list.length ? item.pay_due : null };
}
const oldImages = (item) => { try { return JSON.parse(item.image_old || '[]'); } catch { return []; } };
function itemView(item, user) {
  const proofs = proofsOf(item.id);
  const owner = !user || user.role === 'owner';
  const quotes = quotesOf(item.id).filter(x => owner || x.agent_id === user.id)
    .map(x => ({ ...x, agent_name: agentName(x.agent_id), commission_rate: commissionFor(x.agent_id) }));
  const supplier = item.supplier_id ? q1('SELECT * FROM suppliers WHERE id=?', item.supplier_id) : null;
  const checks = q('SELECT * FROM ai_checks WHERE item_id=? ORDER BY id DESC', item.id).map(c => ({ ...c, result: JSON.parse(c.result) }));
  return { ...item, proofs, supplier, missing: missing(item, proofs, quotes), costs: costs(item), ai_checks: checks, quotes,
    agent_name: item.agent_id ? agentName(item.agent_id) : null,
    invited: owner ? invitedOf(item.id).map(id => ({ id, name: agentName(id) })) : undefined,
    payments: paymentsOf(item),
    // Photos sent in the chat about this item (shown at the top of the item page)
    chat_photos: q("SELECT file,by_role,created_at FROM messages WHERE item_id=? AND kind='image' AND file IS NOT NULL" + (owner ? '' : ' AND agent_id=?') + ' ORDER BY id', ...(owner ? [item.id] : [item.id, user.id]))
      .filter(x => !oldImages(item).includes(x.file)),
    image_old: undefined,
    media: mediaOf(item),
    can_act: !user || canAct(user, item) };
}

// Search ignores case, Arabic diacritics and letter variants (أ/إ/آ = ا, ة = ه, ى = ي) and Arabic digits
const normSearch = (s) => String(s || '').toLowerCase().replace(/[\u064B-\u0652\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/[ىئ]/g, 'ي').replace(/ؤ/g, 'و').replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660));
// Each agent has their own conversation with Dr. Mahmoud (messages.agent_id)
function sysMsg(body, item_id = null, body_ar = null, agent_id = null, body_zh = null) {
  if (agent_id == null && item_id) agent_id = (q1('SELECT agent_id FROM items WHERE id=?', item_id) || {}).agent_id;
  if (agent_id == null && item_id) { for (const a of invitedOf(item_id)) sysMsg(body, item_id, body_ar, a, body_zh); return; }
  run('INSERT INTO messages(by_role,kind,body,body_ar,body_zh,item_id,agent_id,created_at) VALUES(?,?,?,?,?,?,?,?)', 'system', 'system', body, body_ar, body_zh, item_id, agent_id, now());
}
function notify(userId, text, item_id = null) {
  if (!userId) return;
  const u = q1('SELECT role FROM users WHERE id=?', userId);
  const n = run('INSERT INTO notifications(role,user_id,item_id,text,created_at) VALUES(?,?,?,?,?)', u ? u.role : 'agent', userId, item_id, text, now());
  pushTo(userId, { body: text, url: item_id ? '#/items/' + item_id : '', tag: 'ct-n' + n.lastInsertRowid });
}

// ---------- real phone notifications (Web Push), also when the app is closed ----------
let VAPID = null;
const vapid = () => VAPID || (VAPID = webpush.vapidKeys(getSetting, setSetting));
const pushSubject = () => 'mailto:admin@' + (process.env.PUSH_DOMAIN || (() => { try { return fs.readFileSync('/etc/china-tracker.domain', 'utf8').trim(); } catch { return 'localhost'; } })());
// WeChat notifications through PushPlus (pushplus.plus): browser push does not work inside WeChat
// or on most phones in China (no Google services), so agents get a WeChat message instead.
const appDomain = () => process.env.PUSH_DOMAIN || (() => { try { return fs.readFileSync('/etc/china-tracker.domain', 'utf8').trim(); } catch { return ''; } })();
const WX_LAST = new Map();
async function wechatSend(token, title, body, url) {
  const link = appDomain() ? `https://${appDomain()}/${url || ''}` : '';
  const esc = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const content = `<p style="font-size:16px">${esc(body).replace(/\n/g, '<br>')}</p>` + (link ? `<p><a href="${esc(link)}">👉 打开 / Open</a></p>` : '');
  try {
    const r = await fetch('https://www.pushplus.plus/send', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token, title: String(title).slice(0, 90), content, template: 'html', channel: 'wechat' }), signal: AbortSignal.timeout(15000) });
    const j = await r.json().catch(() => ({}));
    if (j.code !== 200) console.error('[wechat]', r.status, j.code, j.msg);
    return { ok: j.code === 200, msg: j.msg || String(r.status) };
  } catch (e) { console.error('[wechat]', e.message); return { ok: false, msg: e.message }; }
}
function pushTo(userId, data, opts = {}) {
  const subs = q('SELECT * FROM push_subs WHERE user_id=?', userId);
  const u = q1('SELECT role,lang,wx_token FROM users WHERE id=?', userId) || {};
  if (u.wx_token) {
    // Chat: at most one WeChat message per 3 minutes per person, to stay inside the free daily limit
    const quiet = opts.chat && Date.now() - (WX_LAST.get(userId) || 0) < 180000;
    if (!quiet) { WX_LAST.set(userId, Date.now()); wechatSend(u.wx_token, (u.role === 'owner' ? 'متابعة الشحن: ' : '采购跟踪: ') + data.body, data.body, data.url); }
  }
  if (!subs.length) return Promise.resolve([]);
  const title = u.role === 'owner' ? 'متابعة الشحن' : (u.lang === 'en' ? 'China Tracker' : '采购跟踪');
  return Promise.all(subs.map(s => webpush.sendOne(s, { title, ...data }, vapid(), pushSubject()).then(st => {
    if (st === 404 || st === 410) run('DELETE FROM push_subs WHERE id=?', s.id); // the phone unsubscribed
    else if (st >= 200 && st < 300) run('UPDATE push_subs SET last_ok=?, fails=0 WHERE id=?', now(), s.id);
    else { run('UPDATE push_subs SET fails=COALESCE(fails,0)+1 WHERE id=?', s.id); console.error('[push]', st, s.endpoint.slice(0, 60)); }
    return st;
  }).catch(e => { console.error('[push]', e.message); return 0; })));
}
// A new chat message: push to the other side, unless they are looking at the app right now
// VISIBLE is set only by /api/ping, which the app sends every 30 s while it is on screen (and with ?hidden=1 when it goes to the background)
const VISIBLE = new Map();
const activeNow = (id) => Date.now() - (VISIBLE.get(id) || 0) < 35000;
function pushChat(fromUser, toId, msg) {
  if (!toId || activeNow(toId)) return;
  const to = q1('SELECT role,lang FROM users WHERE id=?', toId) || {};
  const zh = to.role === 'agent' && to.lang !== 'en';
  const what = msg.kind === 'voice' ? (to.role === 'owner' ? '🎤 رسالة صوتية' : zh ? '🎤 语音消息' : '🎤 Voice message')
    : msg.kind === 'image' ? (to.role === 'owner' ? '📷 صورة' : zh ? '📷 图片' : '📷 Photo')
    : to.role === 'owner' ? String(msg.body || '').slice(0, 140) : (zh ? '新消息' : 'New message') + (/[\u0600-\u06ff]/.test(msg.body || '') ? '' : ': ' + String(msg.body || '').slice(0, 140));
  pushTo(toId, { body: '💬 ' + (fromUser.role === 'owner' ? (to.role === 'agent' ? 'Dr. Mahmoud' : '') : fromUser.name) + ': ' + what, url: msg.item_id ? '#/items/' + msg.item_id : '#/chat', tag: 'ct-chat' + (fromUser.id) }, { chat: true });
}
const notifyOwner = (text, item_id = null) => notify(OWNER_ID(), text, item_id);

// ---------- money with each agent (in RMB) ----------
// balance = transfers that arrived - (purchases + domestic shipping) - commission on them.
// Below zero means the agent paid from their own money and Dr. Mahmoud owes them that amount.
const r2 = (x) => Math.round(x * 100) / 100;
function balanceOf(agentId) {
  const t = q1("SELECT COALESCE(SUM(CASE WHEN kind='transfer_in' AND COALESCE(status,'confirmed')='confirmed' THEN amount_rmb END),0) sent, COALESCE(SUM(CASE WHEN kind='transfer_in' AND status='pending' THEN amount_rmb END),0) pending, COALESCE(SUM(CASE WHEN kind='expense' THEN amount_rmb END),0) spent FROM ledger WHERE agent_id=?", agentId);
  const commission = t.spent * commissionFor(agentId);
  return { sent: r2(t.sent), pending: r2(t.pending), spent: r2(t.spent), commission: r2(commission), balance: r2(t.sent - t.spent - commission) };
}
// Tell both sides when the agent starts paying from their own money
let QUIET_MONEY = false;
function balanceChanged(agentId, before) {
  if (QUIET_MONEY) return;
  const after = balanceOf(agentId).balance;
  if (after < 0 && after < before - 0.005) {
    const owed = fmtRmb(-after);
    notifyOwner(`💸 ${agentName(agentId)} دفع من جيبه، ليه عندك ${owed} ¥. محتاج تحوّل له.`);
    sysMsg(`💸 Balance is below zero: you paid ${owed} ¥ from your own money. Dr. Mahmoud owes you ${owed} ¥.`, null, `💸 الرصيد خلص: ${agentName(agentId)} دفع ${owed} ¥ من جيبه. ليه عندك ${owed} ¥.`, agentId, `💸 余额不足：你自己垫付了 ${owed} ¥。Mahmoud 医生欠你 ${owed} ¥。`);
  }
}
const fmtRmb = (x) => r2(x).toLocaleString('en-US');
// Keep an ordered item's money in the account: goods (price x qty) and domestic shipping, one entry each, updated when they change
function syncItemMoney(itemId) {
  const it = q1('SELECT * FROM items WHERE id=?', itemId);
  if (!it || !it.agent_id) return;
  const before = balanceOf(it.agent_id).balance;
  const ordered = it.status !== 'requested';
  const hasPays = !!q1("SELECT 1 x FROM ledger WHERE item_id=? AND kind='expense' AND pay_kind IS NOT NULL", itemId);
  const want = { purchase: !hasPays && ordered && it.unit_price_rmb != null ? r2(it.unit_price_rmb * (it.qty || 1)) : 0, domestic: ordered && it.domestic_ship_rmb ? r2(it.domestic_ship_rmb) : 0 };
  let changed = false;
  for (const [note, amount] of Object.entries(want)) {
    const rows = q("SELECT * FROM ledger WHERE kind='expense' AND item_id=? AND note=? ORDER BY id", itemId, note);
    if (!amount) { if (rows.length) { run("DELETE FROM ledger WHERE kind='expense' AND item_id=? AND note=?", itemId, note); changed = true; } continue; }
    if (!rows.length) { run('INSERT INTO ledger(kind,item_id,amount_rmb,note,by_role,agent_id,created_at) VALUES(?,?,?,?,?,?,?)', 'expense', itemId, amount, note, 'system', it.agent_id, now()); changed = true; continue; }
    if (rows.length > 1) run("DELETE FROM ledger WHERE kind='expense' AND item_id=? AND note=? AND id!=?", itemId, note, rows[0].id);
    if (Math.abs(rows[0].amount_rmb - amount) > 0.001 || rows[0].agent_id !== it.agent_id || rows.length > 1) { run('UPDATE ledger SET amount_rmb=?, agent_id=? WHERE id=?', amount, it.agent_id, rows[0].id); changed = true; }
  }
  if (changed) balanceChanged(it.agent_id, before);
}

// ---------- daily reminders ----------
const LABEL_EN = { quote: 'specifications and price offer', approved_quote: "Dr. Mahmoud's approval of an offer", supplier: 'supplier details', store_link: 'supplier store link', payment: 'order page or payment receipt', supplier_card: "supplier's shop page / business card (direct transfer)", price: 'unit price', tracking_no: 'domestic tracking number', warehouse_photo: 'warehouse photos', qc_media: 'photos/video from all sides before shipping' };
const LABEL_AR = { quote: 'المواصفات وعرض السعر', approved_quote: 'موافقتك على عرض', supplier: 'بيانات المورد', store_link: 'لينك محل المورد', payment: 'إيصال الدفع', supplier_card: 'كارت المورد', price: 'السعر', tracking_no: 'رقم الشحنة المحلية', warehouse_photo: 'صور المخزن', qc_media: 'صور/فيديو فحص الجودة' };
const STATUS_AR = { requested: 'لم يُشترَ', bought: 'اشتُري', domestic: 'بدأ الشحن المحلي', warehouse: 'وصل المخزن', photos: 'الصور مرفوعة', qc_ok: 'الجودة سليمة', shipped: 'شُحن دولياً', arrived: 'وصل لك', rated: 'تم التقييم' };
const daysSince = (iso) => iso ? Math.floor((Date.now() - Date.parse(iso)) / 86400000) : 0;

function runReminders() {
  const allOwner = [];
  let agentsReminded = 0;
  for (const ag of activeAgents()) {
    const r = remindAgent(ag);
    if (r.agentLines.length) agentsReminded++;
    if (r.ownerLines.length) allOwner.push((activeAgents().length > 1 ? `【${ag.name}】\n` : '') + r.ownerLines.join('\n'));
  }
  // Supplier balances that are due soon or overdue
  const today = localDateHour().date, soon = new Date(Date.parse(today) + 3 * 86400000).toISOString().slice(0, 10);
  for (const i of q("SELECT DISTINCT i.* FROM items i JOIN ledger l ON l.item_id=i.id AND l.pay_kind IS NOT NULL WHERE i.pay_due IS NOT NULL AND i.pay_due<=?", soon)) {
    const P = paymentsOf(i); if (!(P.remaining > 0)) continue;
    const late = i.pay_due < today;
    allOwner.push(`${late ? '⚠️ متأخر' : '⏰'} #${i.id} ${i.title}: متبقي ${fmtRmb(P.remaining)} ¥ للمورد، ميعاده ${i.pay_due}`);
    notify(i.agent_id, `${late ? '⚠️ Overdue' : '⏰ Due soon'} #${i.id} ${i.title}: ${fmtRmb(P.remaining)} ¥ due ${i.pay_due}`, i.id);
  }
  if (allOwner.length) notifyOwner('ملخص اليوم:\n' + allOwner.join('\n'));
  setSetting('last_reminder', now());
  return { agents: agentsReminded, owner: allOwner.length };
}
function remindAgent(ag) {
  const items = q("SELECT * FROM items WHERE status NOT IN ('arrived','rated')").filter(it => canSee({ role: 'agent', id: ag.id }, it));
  const agentLines = [], ownerLines = [];
  for (const it of items) {
    const mine = quotesOf(it.id).filter(x => x.agent_id === ag.id);
    const miss = missing(it, proofsOf(it.id), mine);
    if (it.agent_id !== ag.id) { // still competing for this order: only the offer is asked for
      if (miss.includes('quote')) { agentLines.push(`#${it.id} ${it.title}: please send your specifications and price offer.`); ownerLines.push(`#${it.id} ${it.title}: لسه ما بعتش عرض`); }
      continue;
    }
    const waiting = it.status === 'requested' ? mine.filter(x => x.status === 'offered').length : 0;
    const approved = mine.find(x => x.status === 'approved');
    if (it.status === 'requested' && approved && daysSince(approved.decided_at || it.updated_at) >= 1) {
      agentLines.push(`#${it.id} ${it.title}: offer approved ${daysSince(approved.decided_at || it.updated_at)} day(s) ago but not bought yet. Please buy it.`);
      ownerLines.push(`#${it.id} ${it.title}: وافقت على العرض ولسه ما اتشراش`);
    }
    if (it.status === 'bought' && daysSince(it.bought_at) >= STALL_DAYS && !it.tracking_no) {
      agentLines.push(`#${it.id} ${it.title}: bought ${daysSince(it.bought_at)} days ago and not shipped yet. Please add the tracking number.`);
      ownerLines.push(`#${it.id} ${it.title}: اتشرى من ${daysSince(it.bought_at)} يوم ولسه ما اتشحنش`);
    }
    if (waiting) ownerLines.push(`#${it.id} ${it.title}: ${waiting} عرض سعر مستني موافقتك`);
    if (it.status === 'requested' && daysSince(it.created_at) >= 1 && !waiting && !approved) {
      agentLines.push(`#${it.id} ${it.title}: new request waiting ${daysSince(it.created_at)} day(s). Please reply with an offer.`);
      ownerLines.push(`#${it.id} ${it.title}: لم يُشترَ بعد (${daysSince(it.created_at)} يوم)`);
    }
    if (miss.length) {
      agentLines.push(`#${it.id} ${it.title}: please upload ${miss.map(k => LABEL_EN[k]).join(', ')}.`);
      ownerLines.push(`#${it.id} ${it.title}: ناقص ${miss.map(k => LABEL_AR[k]).join('، ')}`);
    }
    if (it.status === 'domestic' && daysSince(it.tracking_updated_at || it.domestic_at) >= STALL_DAYS) {
      ownerLines.push(`#${it.id} ${it.title}: الشحنة المحلية بدون تحديث منذ ${daysSince(it.tracking_updated_at || it.domestic_at)} يوم`);
      agentLines.push(`#${it.id} ${it.title}: domestic shipment has no update for ${daysSince(it.tracking_updated_at || it.domestic_at)} days. Please check with the supplier.`);
    }
  }
  for (const l of agentLines) notify(ag.id, '⏰ ' + l, Number((/^#(\d+)/.exec(l) || [])[1]) || null);
  if (agentLines.length) sysMsg('Daily reminder:\n' + agentLines.map(l => '• ' + l).join('\n'), null, 'تذكير يومي أُرسل للوكيل:\n' + ownerLines.map(l => '• ' + l).join('\n'), ag.id);
  return { agentLines, ownerLines };
}
function localDateHour() {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false });
  const p = Object.fromEntries(f.formatToParts(new Date()).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24 };
}
setInterval(() => {
  const { date, hour } = localDateHour();
  if (hour >= REMINDER_HOUR && getSetting('last_reminder_date') !== date) { setSetting('last_reminder_date', date); runReminders(); }
}, 60 * 1000).unref();

// ---------- AI hooks (run in the background; the app works without them) ----------
// Read receipts like WhatsApp: delivered once the other side's app is open, read once they look at the chat
const otherSide = (u) => u.role === 'owner' ? "by_role='agent'" : "by_role='owner' AND agent_id=" + Number(u.id);
function markDelivered(u) {
  if (!['owner', 'agent'].includes(u.role)) return;
  const t = now();
  run(`UPDATE messages SET delivered_at=?, updated_at=? WHERE delivered_at IS NULL AND ${otherSide(u)}`, t, t);
}
function markRead(u, agentId) {
  if (!['owner', 'agent'].includes(u.role)) return;
  const t = now();
  run(`UPDATE messages SET read_at=?, delivered_at=COALESCE(delivered_at,?), updated_at=? WHERE read_at IS NULL AND agent_id=? AND ${otherSide(u)}`, t, t, t, agentId);
}
const AI_PREFIX = /^\s*@(ai|مساعد|المساعد)(?=[\s:,،]|$)[:,،]?\s*/i;
function bg(label, fn) { if (!ai.enabled) return; fn().catch(e => console.error('[ai]', label, e.message)); }
// Translation runs with or without the AI key (free service when there is no key)
function tr(label, fn) { fn().catch(e => console.error('[translate]', label, e.message)); }
const langOf = (userId) => ((q1('SELECT lang FROM users WHERE id=?', userId) || {}).lang === 'en' ? 'english' : 'chinese');

function aiOnMessage(msgId, role, text, agentId = null, user = null) {
  if (ai.enabled && AI_PREFIX.test(text)) {
    return bg('answer', async () => {
      const snapshot = q('SELECT * FROM items ORDER BY id DESC LIMIT 200').filter(i => !user || canSee(user, i)).map(i => itemView(i, user)).map(i => ({ agent: i.agent_name, id: i.id, title: i.title, qty: i.qty, status: i.status, missing: i.missing, supplier: i.supplier && i.supplier.name, unit_price_rmb: i.unit_price_rmb, costs: i.costs, created_at: i.created_at, bought_at: i.bought_at, warehouse_at: i.warehouse_at, rating: i.rating }));
      const lang = role === 'owner' ? 'ar' : 'en';
      const reply = await ai.answer(text.replace(AI_PREFIX, ''), snapshot, lang);
      if (lang === 'ar') sysMsg(reply, null, reply, agentId); else sysMsg(reply, null, null, agentId);
    });
  }
  // Dr. Mahmoud's Arabic goes to the agent in their language; the agent's Chinese or English comes to him in Arabic
  translateMsg(msgId, role, text, agentId);
}
function translateMsg(msgId, role, text, agentId) {
  const want = role === 'owner' ? [langOf(agentId)] : ['arabic'];
  tr('message', async () => {
    const t = await ai.translate(text, want);
    const cur = q1('SELECT body FROM messages WHERE id=?', msgId);
    if (!cur || cur.body !== text) return; // edited again meanwhile
    if (t) run('UPDATE messages SET body_ar=COALESCE(?,body_ar), body_en=COALESCE(?,body_en), body_zh=COALESCE(?,body_zh), updated_at=? WHERE id=?', t.arabic || null, t.english || null, t.chinese || null, now(), msgId);
  });
}

function aiOnProof(itemId, proofId) {
  bg('proof', async () => {
    const proof = q1('SELECT * FROM proofs WHERE id=?', proofId);
    const item = q1('SELECT * FROM items WHERE id=?', itemId);
    if (!proof || !item || !proof.file) return;
    if (['payment', 'supplier_card', 'chat_screenshot'].includes(proof.type)) {
      const supplier = item.supplier_id ? q1('SELECT * FROM suppliers WHERE id=?', item.supplier_id) : null;
      const r = await ai.checkProof(UPLOAD_DIR, item, proof, supplier);
      if (!r) return;
      run('INSERT INTO ai_checks(item_id,proof_id,kind,result,created_at) VALUES(?,?,?,?,?)', itemId, proofId, 'proof', JSON.stringify(r), now());
      const warn = r.flags.length ? '⚠️ ' : '✓ ';
      sysMsg(`#${itemId}: assistant checked the ${LABEL_EN[proof.type] || proof.type}.` + (r.flags.length ? ` Please clarify: ${r.flags.join(', ').replace(/_/g, ' ')}.` : ''), itemId, `${warn}#${itemId} مراجعة المساعد: ${r.summary_ar}`);
      if (r.flags.length) notifyOwner(`⚠️ #${itemId} ${item.title}: ${r.summary_ar}`, itemId);
    }
    if (['warehouse_photo', 'qc_media'].includes(proof.type) && item.image) {
      const r = await ai.compareQC(UPLOAD_DIR, item, proof.file);
      if (!r) return;
      run('INSERT INTO ai_checks(item_id,proof_id,kind,result,created_at) VALUES(?,?,?,?,?)', itemId, proofId, 'qc', JSON.stringify(r), now());
      sysMsg(r.question_for_agent_en ? `#${itemId} quality check: ${r.question_for_agent_en}` : `#${itemId}: warehouse photo checked against the original.`, itemId, `${r.verdict === 'looks_ok' ? '✓' : '⚠️'} #${itemId} فحص الجودة: ${r.summary_ar}`);
      if (r.verdict !== 'looks_ok') notifyOwner(`⚠️ #${itemId} ${item.title}: ${r.summary_ar}`, itemId);
    }
  });
}

// ---------- in-app update ----------
const UPDATE_REPO = process.env.UPDATE_REPO || 'drkalaf1980/china-tracker-app';
const readText = (f) => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return ''; } };
let LATEST = { at: 0, sha: null };
async function latestSha() {
  if (Date.now() - LATEST.at < 10 * 60 * 1000) return LATEST.sha;
  try {
    const r = await fetch(`https://api.github.com/repos/${UPDATE_REPO}/commits/main`, { headers: { accept: 'application/vnd.github.sha', 'user-agent': 'china-tracker' }, signal: AbortSignal.timeout(5000) });
    LATEST = { at: Date.now(), sha: r.ok ? (await r.text()).trim() : LATEST.sha };
  } catch { LATEST.at = Date.now(); }
  return LATEST.sha;
}
async function updateInfo() {
  const version = readText(path.join(__dirname, 'VERSION')) || null;
  const latest = await latestSha();
  const log = readText(path.join(DATA_DIR, 'update.log')).split('\n').slice(-25).join('\n');
  return {
    installed: fs.existsSync('/usr/local/bin/china-tracker-update'),
    version, latest, available: !!(latest && latest !== version),
    state: readText(path.join(DATA_DIR, 'update-state')) || null,
    requested: fs.existsSync(path.join(DATA_DIR, 'update-request')), log
  };
}

// ---------- http helpers ----------
function send(res, code, obj, headers = {}) {
  const body = JSON.stringify(obj);
  if (res.cookies) headers['set-cookie'] = [...res.cookies, ...(headers['set-cookie'] ? [].concat(headers['set-cookie']) : [])];
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(body);
}
function readBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0;
    req.on('data', c => { n += c.length; if (n > limit) { reject(Object.assign(new Error('too large'), { code: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
async function json(req) {
  const b = await readBody(req);
  try { const v = b.length ? JSON.parse(b.toString('utf8')) : {}; return v && typeof v === 'object' ? v : {}; } catch { throw Object.assign(new Error('bad json'), { code: 400 }); }
}
// Check the first bytes so a file cannot pretend to be an image
function fileLooksLike(ext, b) {
  if (b.length < 12) return false;
  const at = (i, str) => b.subarray(i, i + str.length).toString('latin1') === str;
  switch (ext) {
    case '.jpg': return b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF;
    case '.png': return b[0] === 0x89 && at(1, 'PNG');
    case '.gif': return at(0, 'GIF8');
    case '.webp': return at(0, 'RIFF') && at(8, 'WEBP');
    case '.pdf': return at(0, '%PDF-');
    case '.heic': case '.mp4': case '.m4a': return at(4, 'ftyp');
    case '.weba': case '.webm': return b[0] === 0x1A && b[1] === 0x45 && b[2] === 0xDF && b[3] === 0xA3; // WebM / Matroska
    case '.ogg': return at(0, 'OggS');
    case '.mov': return ['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip', 'pnot'].some(x => at(4, x));
    default: return false;
  }
}
// A video: write it to disk as it arrives (up to MAX_VIDEO), check its first bytes, then keep it
function saveVideo(req, res, ext) {
  return new Promise((done) => {
    const day = now().slice(0, 10);
    fs.mkdirSync(path.join(UPLOAD_DIR, day), { recursive: true });
    const name = `${day}/${crypto.randomBytes(16).toString('hex')}${ext}`;
    const full = path.join(UPLOAD_DIR, name), tmp = full + '.part';
    const out = fs.createWriteStream(tmp);
    let n = 0, head = Buffer.alloc(0), failed = false;
    const fail = (code, error) => { if (failed) return; failed = true; out.destroy(); fs.rm(tmp, { force: true }, () => {}); if (!res.headersSent) send(res, code, { error }); req.destroy(); done(); };
    req.on('data', (c) => {
      n += c.length;
      if (n > MAX_VIDEO) return fail(413, 'too_large');
      if (head.length < 16) head = Buffer.concat([head, c.subarray(0, 16)]);
      if (!out.write(c)) { req.pause(); out.once('drain', () => req.resume()); }
    });
    req.on('error', () => fail(400, 'bad_request'));
    req.on('aborted', () => fail(400, 'bad_request'));
    req.on('end', () => {
      if (failed) return;
      if (!fileLooksLike(ext, head)) return fail(415, 'unsupported_type');
      out.end(() => fs.rename(tmp, full, (e) => { if (e) return fail(500, 'server_error'); send(res, 200, { file: name }); done(); }));
    });
  });
}
// ---------- Excel / CSV shopping lists ----------
const IMPORT_MAX = 500; // rows in one file
const safeLink = (u) => { const s = String(u || '').trim().slice(0, 1000); return /^https?:\/\/\S+$/i.test(s) ? s : null; };
// Only a picture this app saved itself (no paths from elsewhere)
const ownUpload = (f) => { const s = String(f || ''); return /^\d{4}-\d{2}-\d{2}\/[0-9a-f]{32}\.(jpg|png|webp|gif)$/.test(s) && fs.existsSync(path.join(UPLOAD_DIR, s)) ? s : null; };
// A photo or video that was uploaded to this app (for the product's photo/video list)
const ownMedia = (f) => { const s = String(f || ''); return /^\d{4}-\d{2}-\d{2}\/[0-9a-f]{32}\.(jpg|png|webp|gif|heic|mp4|mov|webm)$/.test(s) && fs.existsSync(path.join(UPLOAD_DIR, s)) ? s : null; };
const MEDIA_MAX = 40;
const mediaOf = (item) => { try { const v = JSON.parse(item.media || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
const cleanMedia = (list, skip) => [...new Set((Array.isArray(list) ? list : []).map(ownMedia).filter(f => f && f !== skip))].slice(0, MEDIA_MAX);
async function mapLimit(list, n, fn) {
  const out = new Array(list.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) { const k = i++; out[k] = await fn(list[k]); } }));
  return out;
}
// A picture link inside the sheet: download it (public web only, small, with a time limit)
async function fetchImage(u) {
  try {
    const url = new URL(u);
    if (!/^https?:$/.test(url.protocol) || /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.|\[)/i.test(url.hostname) || /^\d+$/.test(url.hostname)) return Buffer.alloc(0);
    const r = await fetch(url, { signal: AbortSignal.timeout(10000), redirect: 'follow', headers: { 'user-agent': 'Mozilla/5.0' } });
    if (!r.ok || Number(r.headers.get('content-length') || 0) > 8 * 1024 * 1024) return Buffer.alloc(0);
    const b = Buffer.from(await r.arrayBuffer());
    return b.length <= 8 * 1024 * 1024 ? b : Buffer.alloc(0);
  } catch { return Buffer.alloc(0); }
}

const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'image/heic': '.heic', 'video/mp4': '.mp4', 'video/quicktime': '.mov', 'video/webm': '.webm', 'application/pdf': '.pdf', 'audio/webm': '.weba', 'audio/ogg': '.ogg', 'audio/mp4': '.m4a', 'audio/x-m4a': '.m4a', 'audio/aac': '.m4a' };
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.heic': 'image/heic', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.pdf': 'application/pdf', '.weba': 'audio/webm', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4' };

// Phones keep a copy and only ask "has it changed?" (304, no body) instead of downloading again
function serveFile(res, file, cache = 'no-cache', req = null) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('not found'); }
    const etag = `W/"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
    const head = { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': cache, etag, 'last-modified': st.mtime.toUTCString(), 'x-content-type-options': 'nosniff' };
    if (req && req.headers['if-none-match'] === etag) { res.writeHead(304, head); return res.end(); }
    head['accept-ranges'] = 'bytes';
    // Phones (iPhone above all) only play a video when they can ask for parts of it
    const rg = req && /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (rg && (rg[1] || rg[2])) {
      let start = rg[1] ? Number(rg[1]) : Math.max(0, st.size - Number(rg[2]));
      let end = rg[1] && rg[2] ? Math.min(Number(rg[2]), st.size - 1) : st.size - 1;
      if (start >= st.size || start > end) { res.writeHead(416, { 'content-range': `bytes */${st.size}` }); return res.end(); }
      res.writeHead(206, { ...head, 'content-range': `bytes ${start}-${end}/${st.size}`, 'content-length': end - start + 1 });
      return fs.createReadStream(file, { start, end }).pipe(res);
    }
    res.writeHead(200, { ...head, 'content-length': st.size });
    fs.createReadStream(file).pipe(res);
  });
}

const num = (v) => (v === '' || v == null ? null : Number(v));
const OWNER_ONLY = new Set(['qc_ok', 'rated']);

// ---------- routes ----------
async function api(req, res, url, user) {
  const p = url.pathname, m = req.method;
  let r, mm;

  if (p === '/api/login' && m === 'POST') {
    const b = await json(req);
    const r0 = b.role === 'owner' ? 'owner' : 'agent', pin = String(b.pin || '');
    const ip = clientIp(req);
    const wait = lockedFor(ip, r0);
    if (wait) return send(res, 429, { error: 'locked', retry_after: wait });
    // Several agents: the PIN tells which one is logging in
    const u = /^\d{4,12}$/.test(pin) ? q('SELECT * FROM users WHERE role=? AND active=1 ORDER BY id', r0).find(x => checkPin(x.pin_hash, pin)) : null;
    if (!u) { recordFail(ip, r0); return send(res, 401, { error: 'bad_pin' }); }
    FAILS.delete('ip:' + ip);
    if (!u.pin_hash.startsWith('s1$') || u.pin_weak == null) run('UPDATE users SET pin_hash=?, pin_weak=? WHERE id=?', hashPin(pin), pinWeak(pin), u.id);
    let d = deviceFor(req, res, u, b.dev);
    if (d.status === 'rejected' || d.status === 'removed') { run("UPDATE devices SET status='pending', decided_at=NULL, last_ip=? WHERE id=?", ip, d.id); d = { ...d, status: 'pending' }; }
    if (d.status === 'pending') notifyOwner(`📱 جهاز جديد بيطلب يدخل: ${u.role === 'owner' ? 'حسابك' : u.name} · ${d.name} · ${ip}. وافق أو ارفض من «التقرير».`);
    newSession(req, res, u.id, d.id);
    return send(res, 200, { role: u.role, name: u.name, pending: d.status !== 'approved', dev: res.devId });
  }
  if (!user) return send(res, 401, { error: 'login' });
  const role = user.role;
  if (p === '/api/logout' && m === 'POST') { run('DELETE FROM sessions WHERE token_hash=?', user.session); return send(res, 200, {}, { 'set-cookie': 'tok=; Path=/; Max-Age=0' }); }
  // A device waiting for approval can only ask whether it has been approved
  if (user.pending) {
    if (p === '/api/me') return send(res, 200, { role, name: user.name, pending: true, rejected: user.rejected });
    return send(res, 403, { error: 'pending_approval' });
  }
  const pubUser = { id: user.id, role, name: user.name, pin_weak: !!user.pin_weak, lang: user.lang || (role === 'agent' ? 'zh' : 'ar') };

  if (p === '/api/me') return send(res, 200, { ...pubUser, wechat: !!(q1('SELECT wx_token FROM users WHERE id=?', user.id) || {}).wx_token, dev: isDevId(cookies(req).dev) ? cookies(req).dev : undefined, ai: ai.enabled,
    pending_devices: role === 'owner' ? q1("SELECT COUNT(*) n FROM devices WHERE status='pending'").n : undefined, commission: role === 'agent' ? commissionFor(user.id) : undefined,
    agents: role === 'owner' ? agentList().map(a => ({ ...a, commission: commissionFor(a.id), wechat: !!(q1('SELECT wx_token FROM users WHERE id=?', a.id) || {}).wx_token })) : undefined,
    settings: { commission: defaultCommission(), egp_per_rmb: Number(getSetting('egp_per_rmb')) } });

  // ---- change my own PIN ----
  if (p === '/api/me/wechat' && m === 'POST') { // save the PushPlus token and send a test message to WeChat
    const t = String((await json(req)).token || '').trim();
    if (!t) { run('UPDATE users SET wx_token=NULL WHERE id=?', user.id); return send(res, 200, { ok: true, off: true }); }
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(t)) return send(res, 400, { error: 'bad_token' });
    const r = await wechatSend(t, role === 'owner' ? '✅ إشعارات ويتشات شغالة' : '✅ 微信通知已开启', role === 'owner' ? '✅ إشعارات ويتشات شغالة' : '✅ 微信通知已开启 / WeChat notifications are on', '');
    if (!r.ok) return send(res, 400, { error: 'wechat_failed', msg: r.msg });
    run('UPDATE users SET wx_token=? WHERE id=?', t, user.id);
    return send(res, 200, { ok: true });
  }
  if (p === '/api/me/lang' && m === 'POST') { // an agent picks Chinese or English for the app
    const { lang } = await json(req);
    if (role !== 'agent' || !['zh', 'en'].includes(lang)) return send(res, 400, { error: 'bad_lang' });
    run('UPDATE users SET lang=? WHERE id=?', lang, user.id);
    return send(res, 200, { lang });
  }
  if (p === '/api/me/pin' && m === 'POST') {
    const b = await json(req);
    const ip = clientIp(req);
    if (lockedFor(ip, role)) return send(res, 429, { error: 'locked' });
    const me = q1('SELECT * FROM users WHERE id=?', user.id);
    if (!checkPin(me.pin_hash, b.current)) { recordFail(ip, role); return send(res, 403, { error: 'bad_pin' }); }
    const pin = String(b.pin || '').trim();
    if (!new RegExp(`^\\d{${MIN_PIN},12}$`).test(pin)) return send(res, 400, { error: 'pin_short' });
    if (pinTaken(pin, user.id)) return send(res, 409, { error: 'pin_taken' });
    run('UPDATE users SET pin_hash=?, pin_weak=0 WHERE id=?', hashPin(pin), user.id);
    endSessions(user.id, user.session); // other phones must log in again
    return send(res, 200, { ok: true });
  }

  // ---- devices (owner approves new ones and can remove any) ----
  if (p === '/api/devices' && m === 'GET' && role === 'owner') {
    return send(res, 200, q("SELECT d.id,d.user_id,d.name,d.ip,d.last_ip,d.status,d.created_at,d.decided_at,d.last_seen,u.name user_name,u.role FROM devices d JOIN users u ON u.id=d.user_id WHERE d.status!='removed' ORDER BY CASE d.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, COALESCE(d.last_seen,d.created_at) DESC LIMIT 100")
      .map(d => ({ ...d, current: d.id === user.device_id })));
  }
  if ((r = /^\/api\/devices\/(\d+)$/.exec(p)) && m === 'POST' && role === 'owner') {
    const d = q1('SELECT * FROM devices WHERE id=?', Number(r[1]));
    if (!d) return send(res, 404, { error: 'not_found' });
    const { action } = await json(req);
    if (action === 'approve') run("UPDATE devices SET status='approved', decided_at=? WHERE id=?", now(), d.id);
    else if (action === 'reject' || action === 'remove') {
      if (d.id === user.device_id) return send(res, 409, { error: 'current_device' });
      run('UPDATE devices SET status=?, decided_at=? WHERE id=?', action === 'reject' ? 'rejected' : 'removed', now(), d.id);
      run('DELETE FROM sessions WHERE device_id=?', d.id);
    } else return send(res, 400, { error: 'bad_action' });
    return send(res, 200, { ok: true });
  }

  // ---- agents (owner manages them) ----
  if (p === '/api/agents' && m === 'POST' && role === 'owner') {
    const b = await json(req);
    const pin = String(b.pin || '').trim(), name = String(b.name || '').trim().slice(0, 60);
    if (!name || !new RegExp(`^\\d{${MIN_PIN},12}$`).test(pin)) return send(res, 400, { error: 'name_pin' });
    if (pinTaken(pin)) return send(res, 409, { error: 'pin_taken' });
    const c = num(b.commission_pct);
    run("INSERT INTO users(role,name,pin_hash,pin_weak,commission,active,created_at) VALUES('agent',?,?,0,?,1,?)", name, hashPin(pin), c == null ? null : c / 100, now());
    return send(res, 200, { agents: agentList().map(a => ({ ...a, commission: commissionFor(a.id) })) });
  }
  if ((r = /^\/api\/agents\/(\d+)$/.exec(p)) && m === 'PATCH' && role === 'owner') {
    const a = agentById(Number(r[1]));
    if (!a) return send(res, 404, { error: 'not_found' });
    const b = await json(req);
    if (b.name != null && String(b.name).trim()) run('UPDATE users SET name=? WHERE id=?', String(b.name).trim().slice(0, 60), a.id);
    if (b.commission_pct != null && b.commission_pct !== '') run('UPDATE users SET commission=? WHERE id=?', Number(b.commission_pct) / 100, a.id);
    if (b.pin) {
      const pin = String(b.pin).trim();
      if (!new RegExp(`^\\d{${MIN_PIN},12}$`).test(pin)) return send(res, 400, { error: 'name_pin' });
      if (pinTaken(pin, a.id)) return send(res, 409, { error: 'pin_taken' });
      run('UPDATE users SET pin_hash=?, pin_weak=0 WHERE id=?', hashPin(pin), a.id);
      endSessions(a.id);
    }
    if (b.active != null) {
      if (!b.active && activeAgents().length <= 1 && a.active) return send(res, 409, { error: 'last_agent' });
      run('UPDATE users SET active=? WHERE id=?', b.active ? 1 : 0, a.id);
      if (!b.active) endSessions(a.id);
    }
    return send(res, 200, { agents: agentList().map(x => ({ ...x, commission: commissionFor(x.id) })) });
  }
  if (p === '/api/ping') { if (url.searchParams.get('hidden')) VISIBLE.delete(user.id); else VISIBLE.set(user.id, Date.now()); return send(res, 200, { ok: true }); }
  if (p === '/api/presence' && m === 'GET') {
    const rows = role === 'owner' ? agentList().map(a => ({ id: a.id, last_seen: a.last_seen })) : q("SELECT id,last_seen FROM users WHERE role='owner'");
    return send(res, 200, { now: now(), people: rows });
  }

  if (p === '/api/upload' && m === 'POST') {
    const type = (req.headers['content-type'] || '').split(';')[0].trim();
    const ext = EXT[type];
    if (!ext) return send(res, 415, { error: 'unsupported_type' });
    if (/^video\//.test(type)) return saveVideo(req, res, ext);
    const buf = await readBody(req, MAX_UPLOAD);
    if (!fileLooksLike(ext, buf)) return send(res, 415, { error: 'unsupported_type' });
    const day = now().slice(0, 10);
    fs.mkdirSync(path.join(UPLOAD_DIR, day), { recursive: true });
    const name = `${day}/${crypto.randomBytes(16).toString('hex')}${ext}`; // unguessable file names
    fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
    return send(res, 200, { file: name });
  }

  // An Excel (or CSV) shopping list: read it and show Dr. Mahmoud the rows before anything is created
  if (p === '/api/import/sheet' && m === 'POST' && role === 'owner') {
    const buf = await readBody(req, MAX_UPLOAD);
    let sheet;
    try { sheet = readSheet(buf, String(url.searchParams.get('name') || '')); }
    catch (e) { return send(res, 422, { error: e.code === 'old_xls' ? 'old_xls' : 'bad_sheet' }); }
    const rows = sheet.rows.slice(0, IMPORT_MAX);
    const saveImage = (b) => {
      const ext = ['.jpg', '.png', '.webp', '.gif'].find(x => fileLooksLike(x, b));
      if (!ext) return null;
      const day = now().slice(0, 10);
      fs.mkdirSync(path.join(UPLOAD_DIR, day), { recursive: true });
      const name = `${day}/${crypto.randomBytes(16).toString('hex')}${ext}`;
      fs.writeFileSync(path.join(UPLOAD_DIR, name), b);
      return name;
    };
    let fetched = 0;
    const out = await mapLimit(rows, 4, async (r) => {
      let image = r.picture ? saveImage(r.picture) : null;
      if (!image && r.photo_url && fetched++ < 100) image = saveImage(await fetchImage(r.photo_url));
      return { row: r.row, title: r.title, qty: r.qty, link: r.link, image };
    });
    return send(res, 200, { rows: out, total: sheet.rows.length, header_row: sheet.header_row, columns: Object.keys(sheet.columns) });
  }
  // The conversation: an agent always gets their own; Dr. Mahmoud picks the agent
  const convo = (asked) => role === 'agent' ? user.id : (agentById(Number(asked)) ? Number(asked) : (activeAgents()[0] || agentList()[0] || {}).id);
  // Create many items at once from the checked rows, and tell each agent once (not once per row)
  if (p === '/api/items/bulk' && m === 'POST' && role === 'owner') {
    const b = await json(req);
    const rows = (Array.isArray(b.rows) ? b.rows : []).slice(0, IMPORT_MAX)
      .map(r => ({ title: String(r.title || '').trim().slice(0, 120), qty: Math.max(1, Math.min(10_000_000, Math.round(Number(r.qty) || 1))), link: safeLink(r.link), image: ownUpload(r.image) }))
      .filter(r => r.title || r.image);
    if (!rows.length) return send(res, 400, { error: 'empty' });
    const to = pickAgents(b.agent_ids, convo(b.agent_id));
    const ids = [];
    db.exec('BEGIN');
    try {
      for (const r of rows) {
        const info = run('INSERT INTO items(title,qty,image,link,created_at,updated_at) VALUES(?,?,?,?,?,?)', r.title || 'Product', r.qty, r.image, r.link, now(), now());
        const id = Number(info.lastInsertRowid);
        ids.push(id);
        invite(id, to);
      }
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    const range = ids.length > 1 ? `#${ids[0]} – #${ids[ids.length - 1]}` : `#${ids[0]}`;
    const many = to.length > 1;
    for (const a of to) {
      sysMsg(`New list from Dr. Mahmoud: ${ids.length} items (${range}). Open "Items" and add your best offer on each one (specs and price).${many ? ' Other agents may also send offers.' : ''}`, null,
        `قائمة جديدة من الإكسل: ${ids.length} صنف (${range}). اتبعتت ${many ? 'لـ ' + to.map(agentName).join(' و') : 'للوكيل'} عشان يبعت أفضل عرض لكل صنف.`, a,
        `Mahmoud 博士的新清单：${ids.length} 个商品（${range}）。请打开「商品」，为每个商品填写最优报价（规格和价格）。${many ? '其他代理也可能报价。' : ''}`);
      notify(a, `New list: ${ids.length} items (${range})`);
    }
    return send(res, 200, { ok: true, item_ids: ids });
  }

  // Search inside the chats: original text and every translation. Dr. Mahmoud can search one agent or all of them.
  if (p === '/api/messages/search' && m === 'GET') {
    const words = normSearch(String(url.searchParams.get('q') || '').slice(0, 100)).split(/\s+/).filter(Boolean);
    if (!words.length) return send(res, 200, []);
    const ids = role === 'agent' ? [user.id] : url.searchParams.get('agent') === 'all' ? agentList().map(a => a.id) : [convo(url.searchParams.get('agent'))];
    const out = [];
    for (const msg of q(`SELECT id,agent_id,by_role,kind,body,body_ar,body_en,body_zh,body_orig,item_id,created_at FROM messages WHERE agent_id IN (${ids.map(() => '?').join(',') || 'NULL'}) AND by_role!='system' ORDER BY id DESC`, ...ids)) {
      const texts = [msg.body, msg.body_ar, msg.body_en, msg.body_zh, msg.body_orig].filter(Boolean);
      const hit = texts.find(t => { const n = normSearch(t); return words.every(w => n.includes(w)); }) || (words.every(w => texts.some(t => normSearch(t).includes(w))) ? texts[0] : null);
      if (!hit) continue;
      out.push({ ...msg, hit });
      if (out.length >= 100) break;
    }
    return send(res, 200, out);
  }
  if (p === '/api/messages' && m === 'GET' && url.searchParams.get('before')) {
    // Older messages for scrolling back or jumping to a search result
    const here = convo(url.searchParams.get('agent'));
    const before = Number(url.searchParams.get('before')), from = Number(url.searchParams.get('from') || 0);
    const rows = from ? q('SELECT * FROM messages WHERE agent_id=? AND id<? AND id>=? ORDER BY id DESC LIMIT 2000', here, before, from)
      : q('SELECT * FROM messages WHERE agent_id=? AND id<? ORDER BY id DESC LIMIT 100', here, before);
    return send(res, 200, rows.reverse());
  }
  if (p === '/api/messages' && m === 'GET') {
    const after = Number(url.searchParams.get('after') || 0);
    const since = String(url.searchParams.get('since') || '9');
    const here = convo(url.searchParams.get('agent'));
    markDelivered(user);
    if (url.searchParams.get('seen') === '1') markRead(user, here);
    // New messages, plus older ones that changed since the last look (ticks, edits, translations)
    return send(res, 200, q('SELECT * FROM messages WHERE agent_id=? AND (id>? OR updated_at>=?) ORDER BY id DESC LIMIT 200', here, after, since).reverse());
  }
  if ((r = /^\/api\/messages\/(\d+)$/.exec(p)) && m === 'PATCH') {
    // Only the sender can fix their own text message; the first version is kept
    const msg = q1('SELECT * FROM messages WHERE id=?', Number(r[1]));
    if (!msg || msg.by_role !== role || (role === 'agent' && msg.agent_id !== user.id) || msg.kind !== 'text') return send(res, 403, { error: 'not_yours' });
    const b = await json(req);
    const body = String(b.body || '').trim().slice(0, 4000);
    if (!body) return send(res, 400, { error: 'empty' });
    if (body === msg.body) return send(res, 200, { ok: true });
    run('UPDATE messages SET body_orig=COALESCE(body_orig,body), body=?, body_ar=NULL, body_en=NULL, body_zh=NULL, edited_at=?, updated_at=? WHERE id=?', body, now(), now(), msg.id);
    translateMsg(msg.id, role, body, msg.agent_id);
    return send(res, 200, { ok: true });
  }
  if (p === '/api/messages' && m === 'POST') {
    const b = await json(req);
    let itemId = b.item_id || null;
    const here = convo(b.agent_id);
    if (b.new_item && role === 'owner') {
      // A photo or product name from Dr. Mahmoud becomes a new tracked item, sent to one or more agents
      const to = pickAgents(b.agent_ids, here);
      const extra = cleanMedia(b.media, b.file);
      const info = run('INSERT INTO items(title,qty,image,media,link,created_at,updated_at) VALUES(?,?,?,?,?,?,?)', String(b.title || b.body || 'Product').slice(0, 120), Number(b.qty) || 1, b.file || null, extra.length ? JSON.stringify(extra) : null, b.link || null, now(), now());
      itemId = Number(info.lastInsertRowid);
      invite(itemId, to);
      const title = b.title || b.body || '';
      const many = to.length > 1;
      for (const a of to) {
        const mi = run('INSERT INTO messages(by_role,kind,body,file,item_id,agent_id,created_at) VALUES(?,?,?,?,?,?,?)', role, b.file ? 'image' : 'text', b.body || '', b.file || null, itemId, a, now());
        if (b.body) aiOnMessage(Number(mi.lastInsertRowid), role, String(b.body), a, user);
        sysMsg(`New request #${itemId}: ${title}. Please find the best offer and add it on the item page (specs and price).${many ? ' Other agents may also send offers.' : ''}`, itemId,
          `طلب جديد #${itemId}: ${title}. اتبعت ${many ? 'لـ ' + to.map(agentName).join(' و') : 'للوكيل'} عشان يبعت أفضل عرض.`, a);
        notify(a, `New request #${itemId}`, itemId);
      }
      return send(res, 200, { ok: true, item_id: itemId });
    }
    if (itemId) { const it = q1('SELECT * FROM items WHERE id=?', itemId); if (!it || !canSee(user, it)) itemId = null; }
    const mi = run('INSERT INTO messages(by_role,kind,body,file,item_id,agent_id,created_at) VALUES(?,?,?,?,?,?,?)', role, b.file ? (/\.(weba|ogg|m4a)$/.test(b.file) ? 'voice' : 'image') : 'text', b.body || '', b.file || null, itemId, here, now());
    if (b.body) aiOnMessage(Number(mi.lastInsertRowid), role, String(b.body), here, user);
    const sent = q1('SELECT kind,body,item_id FROM messages WHERE id=?', Number(mi.lastInsertRowid));
    pushChat(user, role === 'agent' ? OWNER_ID() : here, sent);
    return send(res, 200, { ok: true, item_id: itemId });
  }

  if (p === '/api/items' && m === 'GET') {
    return send(res, 200, q('SELECT * FROM items ORDER BY id DESC').filter(i => canSee(user, i)).map(i => itemView(i, user)));
  }
  if ((r = /^\/api\/items\/(\d+)$/.exec(p))) {
    const id = Number(r[1]);
    const item = q1('SELECT * FROM items WHERE id=?', id);
    if (!item || !canSee(user, item)) return send(res, 404, { error: 'not_found' });
    if (m === 'GET') return send(res, 200, itemView(item, user));
    if (m === 'PATCH') {
      if (!canAct(user, item)) return send(res, 403, { error: 'not_your_order' });
      const b = await json(req);
      const agentFields = ['supplier_id', 'payment_method', 'unit_price_rmb', 'domestic_ship_rmb', 'courier', 'tracking_no', 'qty'];
      const ownerFields = ['title', 'qty', 'link', 'intl_ship_egp', 'customs_egp', 'sell_price_egp', 'rating', 'rating_note', 'supplier_id', 'unit_price_rmb'];
      const allowed = role === 'owner' ? new Set([...ownerFields, ...agentFields]) : new Set(agentFields);
      const numeric = new Set(['supplier_id', 'unit_price_rmb', 'domestic_ship_rmb', 'intl_ship_egp', 'customs_egp', 'sell_price_egp', 'qty']);
      for (const [k, v] of Object.entries(b)) {
        if (!allowed.has(k)) continue;
        run(`UPDATE items SET ${k}=?, updated_at=? WHERE id=?`, numeric.has(k) ? num(v) : (v === '' ? null : String(v)), now(), id);
        if (k === 'tracking_no' && v) run('UPDATE items SET tracking_updated_at=? WHERE id=?', now(), id);
      }
      if (['unit_price_rmb', 'qty', 'domestic_ship_rmb'].some(k => k in b)) syncItemMoney(id);
      if (b.supplier && (role === 'agent' || role === 'owner')) {
        const s = b.supplier;
        const info = run('INSERT INTO suppliers(name,platform,link,contact,created_at) VALUES(?,?,?,?,?)', s.name || '', s.platform || '', s.link || '', s.contact || '', now());
        run('UPDATE items SET supplier_id=? WHERE id=?', Number(info.lastInsertRowid), id);
        if (s.link) run('INSERT INTO proofs(item_id,type,value,by_role,created_at) VALUES(?,?,?,?,?)', id, 'store_link', s.link, role, now());
      }
      return send(res, 200, itemView(q1('SELECT * FROM items WHERE id=?', id), user));
    }
  }
  // More photos and videos of the product: Dr. Mahmoud adds several at once, or removes one
  if ((r = /^\/api\/items\/(\d+)\/media$/.exec(p)) && m === 'POST' && role === 'owner') {
    const id = Number(r[1]);
    const item = q1('SELECT * FROM items WHERE id=?', id);
    if (!item) return send(res, 404, { error: 'not_found' });
    const b = await json(req);
    let list = mediaOf(item);
    const add = cleanMedia(b.add, item.image).filter(f => !list.includes(f));
    if (b.remove) list = list.filter(f => f !== b.remove);
    if (add.length && list.length + add.length > MEDIA_MAX) return send(res, 400, { error: 'too_many' });
    list = list.concat(add);
    run('UPDATE items SET media=?, updated_at=? WHERE id=?', list.length ? JSON.stringify(list) : null, now(), id);
    // If there was no main photo yet, the first new photo becomes it
    if (!item.image) { const pic = list.find(f => /\.(jpg|png|webp|gif)$/.test(f)); if (pic) run('UPDATE items SET image=?, media=? WHERE id=?', pic, JSON.stringify(list.filter(f => f !== pic)), id); }
    if (add.length) {
      const vids = add.filter(f => /\.(mp4|mov|webm)$/.test(f)).length, pics = add.length - vids;
      const en = [pics ? `${pics} photo${pics > 1 ? 's' : ''}` : '', vids ? `${vids} video${vids > 1 ? 's' : ''}` : ''].filter(Boolean).join(' and ');
      const ar = [pics ? `${pics} صورة` : '', vids ? `${vids} فيديو` : ''].filter(Boolean).join(' و');
      const zh = [pics ? `${pics} 张图片` : '', vids ? `${vids} 个视频` : ''].filter(Boolean).join('和');
      sysMsg(`#${id} ${item.title}: Dr. Mahmoud added ${en} of the product. Open the item to see them.`, id,
        `#${id}: ضفت ${ar} للمنتج`, null, `#${id} ${item.title}：Mahmoud 医生添加了 ${zh}，请打开该商品查看。`);
      const agents = item.agent_id ? [item.agent_id] : invitedOf(id);
      for (const a of agents) notify(a, `📷 #${id} ${item.title}: ${en} added`, id);
    }
    return send(res, 200, itemView(q1('SELECT * FROM items WHERE id=?', id), user));
  }
  // Dr. Mahmoud replaces (or removes) the product photo with a clearer one; the old one leaves the item page
  if ((r = /^\/api\/items\/(\d+)\/image$/.exec(p)) && m === 'POST' && role === 'owner') {
    const id = Number(r[1]);
    const item = q1('SELECT * FROM items WHERE id=?', id);
    if (!item) return send(res, 404, { error: 'not_found' });
    const b = await json(req);
    const file = b.file == null ? null : ownUpload(b.file);
    if (b.file != null && !file) return send(res, 400, { error: 'bad_file' });
    if (file === item.image) return send(res, 200, itemView(item, user));
    const media = mediaOf(item);
    if (file && media.includes(file)) {
      // One of the product's own photos becomes the main one: the old main photo stays in the list in its place
      const list = media.map(f => f === file ? item.image : f).filter(Boolean);
      run('UPDATE items SET image=?, media=?, updated_at=? WHERE id=?', file, JSON.stringify(list), now(), id);
      return send(res, 200, itemView(q1('SELECT * FROM items WHERE id=?', id), user));
    }
    const old = oldImages(item).filter(f => f !== file);
    if (item.image && !old.includes(item.image)) old.push(item.image);
    run('UPDATE items SET image=?, image_old=?, updated_at=? WHERE id=?', file, JSON.stringify(old.slice(-50)), now(), id);
    if (!file) { // the main photo was removed: the next photo of the product takes its place
      const pic = media.find(f => /\.(jpg|png|webp|gif)$/.test(f));
      if (pic) run('UPDATE items SET image=?, media=? WHERE id=?', pic, JSON.stringify(media.filter(f => f !== pic)), id);
    }
    if (file) {
      sysMsg(`#${id} ${item.title}: Dr. Mahmoud changed the product photo. Please use the new photo (open the item).`, id,
        `#${id}: غيّرت صورة المنتج`, null, `#${id} ${item.title}：Mahmoud 医生更换了产品图片，请以新图片为准（打开该商品查看）。`);
      const agents = item.agent_id ? [item.agent_id] : invitedOf(id);
      for (const a of agents) notify(a, `📷 #${id} ${item.title}: new product photo`, id);
    }
    return send(res, 200, itemView(q1('SELECT * FROM items WHERE id=?', id), user));
  }
  if ((r = /^\/api\/items\/(\d+)\/proofs$/.exec(p)) && m === 'POST') {
    const id = Number(r[1]);
    const b = await json(req);
    const types = ['store_link', 'payment', 'supplier_card', 'warehouse_photo', 'qc_media', 'chat_screenshot', 'tracking'];
    if (!types.includes(b.type)) return send(res, 400, { error: 'bad_type' });
    const it0 = q1('SELECT * FROM items WHERE id=?', id);
    if (!it0 || !canSee(user, it0)) return send(res, 404, { error: 'not_found' });
    if (!canAct(user, it0)) return send(res, 403, { error: 'not_your_order' });
    const pi = run('INSERT INTO proofs(item_id,type,value,file,by_role,created_at) VALUES(?,?,?,?,?,?)', id, b.type, b.value || null, b.file || null, role, now());
    const it = q1('SELECT * FROM items WHERE id=?', id);
    sysMsg(`#${id}: ${role === 'agent' ? user.name : 'Dr. Mahmoud'} uploaded ${LABEL_EN[b.type] || b.type}.`, id, `#${id}: ${role === 'agent' ? user.name : 'د. محمود'} رفع ${LABEL_AR[b.type] || b.type}`);
    if (role === 'agent') notifyOwner(`#${id} ${it.title}: ${user.name} رفع ${LABEL_AR[b.type] || b.type}`, id);
    aiOnProof(id, Number(pi.lastInsertRowid));
    return send(res, 200, itemView(it, user));
  }
  if ((r = /^\/api\/items\/(\d+)\/status$/.exec(p)) && m === 'POST') {
    const id = Number(r[1]);
    const { to } = await json(req);
    const item = q1('SELECT * FROM items WHERE id=?', id);
    if (!item || !FLOW.includes(to) || !canSee(user, item)) return send(res, 400, { error: 'bad_status' });
    if (!canAct(user, item)) return send(res, 403, { error: 'not_your_order' });
    if (OWNER_ONLY.has(to) && role !== 'owner') return send(res, 403, { error: 'owner_only' });
    if (FLOW.indexOf(to) !== FLOW.indexOf(item.status) + 1) return send(res, 409, { error: 'not_next_step' });
    const need = gate(item, to, proofsOf(id));
    if (need.length) return send(res, 409, { error: 'missing', missing: need });
    run(`UPDATE items SET status=?, updated_at=?${STAMP[to] ? `, ${STAMP[to]}=?` : ''} WHERE id=?`, ...(STAMP[to] ? [to, now(), now(), id] : [to, now(), id]));
    if (to === 'bought') syncItemMoney(id);
    sysMsg(`#${id} ${item.title}: status → ${to}`, id, `#${id} ${item.title}: ${STATUS_AR[to]}`);
    if (role === 'agent') notifyOwner(`#${id} ${item.title}: ${STATUS_AR[to]} (${user.name})`, id);
    return send(res, 200, itemView(q1('SELECT * FROM items WHERE id=?', id), user));
  }

  if ((r = /^\/api\/items\/(\d+)\/payments$/.exec(p)) && m === 'POST') {
    const id = Number(r[1]);
    const item = q1('SELECT * FROM items WHERE id=?', id);
    if (!item || !canSee(user, item)) return send(res, 404, { error: 'not_found' });
    if (!canAct(user, item) || !item.agent_id) return send(res, 403, { error: 'not_your_order' });
    const b = await json(req);
    const kind = b.kind === 'down' ? 'deposit' : PAY_KINDS.includes(b.kind) ? b.kind : null; // deposit = down payment (عربون / مقدم)
    const amount = r2(Number(b.amount_rmb));
    if (!kind || !(amount > 0) || amount > 10000000) return send(res, 400, { error: 'bad_payment' });
    const due = /^\d{4}-\d{2}-\d{2}$/.test(b.due_date || '') ? b.due_date : null;
    const before = balanceOf(item.agent_id).balance;
    run('INSERT INTO ledger(kind,item_id,amount_rmb,note,file,by_role,agent_id,pay_kind,created_at) VALUES(?,?,?,?,?,?,?,?,?)', 'expense', id, amount, String(b.note || '').slice(0, 300), b.file || null, role, item.agent_id, kind, now());
    if (due || kind === 'full' || kind === 'final') run('UPDATE items SET pay_due=? WHERE id=?', due, id);
    syncItemMoney(id);
    const P = paymentsOf(q1('SELECT * FROM items WHERE id=?', id));
    const KIND = { deposit: ['deposit / down payment', 'عربون / مقدم', '定金/首付款'], final: ['remaining balance', 'سداد المتبقي', '尾款'], full: ['full payment', 'دفع كامل', '全款'] }[kind];
    const left = P.remaining > 0 ? { en: ` Remaining ${fmtRmb(P.remaining)} ¥${P.due ? ' due ' + P.due : ''}.`, ar: ` المتبقي ${fmtRmb(P.remaining)} ¥${P.due ? ' ميعاده ' + P.due : ''}.`, zh: ` 剩余 ${fmtRmb(P.remaining)} ¥${P.due ? '，到期 ' + P.due : ''}。` } : { en: ' Fully paid.', ar: ' اتدفع بالكامل ✓', zh: ' 已全部付清。' };
    sysMsg(`#${id} ${item.title}: ${KIND[0]} ${fmtRmb(amount)} ¥ paid.${left.en}`, id, `#${id} ${item.title}: ${KIND[1]} ${fmtRmb(amount)} ¥.${left.ar}`, item.agent_id, `#${id} ${item.title}：已付${KIND[2]} ${fmtRmb(amount)} ¥。${left.zh}`);
    if (role === 'agent') notifyOwner(`#${id} ${item.title}: ${KIND[1]} ${fmtRmb(amount)} ¥.${left.ar}`, id);
    balanceChanged(item.agent_id, before);
    return send(res, 200, itemView(q1('SELECT * FROM items WHERE id=?', id), user));
  }
  if ((r = /^\/api\/items\/(\d+)\/payments\/(\d+)$/.exec(p)) && m === 'DELETE' && role === 'owner') {
    const row = q1("SELECT * FROM ledger WHERE id=? AND item_id=? AND pay_kind IS NOT NULL", Number(r[2]), Number(r[1]));
    if (!row) return send(res, 404, { error: 'not_found' });
    run('DELETE FROM ledger WHERE id=?', row.id);
    syncItemMoney(row.item_id);
    return send(res, 200, itemView(q1('SELECT * FROM items WHERE id=?', row.item_id), user));
  }
  if ((r = /^\/api\/items\/(\d+)\/pay-due$/.exec(p)) && m === 'POST') {
    const item = q1('SELECT * FROM items WHERE id=?', Number(r[1]));
    if (!item || !canAct(user, item)) return send(res, 403, { error: 'not_your_order' });
    const { due_date } = await json(req);
    run('UPDATE items SET pay_due=? WHERE id=?', /^\d{4}-\d{2}-\d{2}$/.test(due_date || '') ? due_date : null, item.id);
    return send(res, 200, itemView(q1('SELECT * FROM items WHERE id=?', item.id), user));
  }
  if ((r = /^\/api\/items\/(\d+)\/quote-request$/.exec(p)) && m === 'POST' && role === 'owner') {
    const id = Number(r[1]);
    const item = q1('SELECT * FROM items WHERE id=?', id);
    if (!item) return send(res, 404, { error: 'not_found' });
    const qb = await json(req);
    const text = String(qb.request || '').slice(0, 2000).trim();
    if (item.status !== 'requested') return send(res, 409, { error: 'already_bought' });
    // Which agents: the ones picked now, else the ones the request already went to
    const to = qb.agent_ids && qb.agent_ids.length ? pickAgents(qb.agent_ids) : (invitedOf(id).length ? invitedOf(id) : pickAgents(null));
    invite(id, to);
    run('UPDATE items SET spec_request=?, spec_request_en=NULL, spec_request_zh=NULL, quote_requested_at=?, updated_at=? WHERE id=?', text || null, now(), now(), id);
    if (text) tr('request', async () => { const t = await ai.translate(text, ['chinese', 'english']); if (t) run('UPDATE items SET spec_request_en=?, spec_request_zh=? WHERE id=?', t.english || null, t.chinese || null, id); });
    for (const a of to) {
      if (text) {
        const mi = run('INSERT INTO messages(by_role,kind,body,item_id,agent_id,created_at) VALUES(?,?,?,?,?,?)', role, 'text', text, id, a, now());
        aiOnMessage(Number(mi.lastInsertRowid), role, text, a, user);
      }
      sysMsg(`#${id} ${item.title}: Dr. Mahmoud asks for specifications and a price quote${text ? ' (see his message above)' : ''}. Open the item and press "Add offer". You can add more than one offer.`, id,
        `#${id} ${item.title}: طلبت من ${agentName(a)} المواصفات وعرض السعر.`, a);
      notify(a, `#${id}: specifications and price quote requested`, id);
    }
    return send(res, 200, itemView(q1('SELECT * FROM items WHERE id=?', id), user));
  }
  if ((r = /^\/api\/items\/(\d+)\/quotes$/.exec(p)) && m === 'POST') {
    const id = Number(r[1]);
    const item = q1('SELECT * FROM items WHERE id=?', id);
    if (!item || !canSee(user, item)) return send(res, 404, { error: 'not_found' });
    if (item.status !== 'requested') return send(res, 409, { error: 'already_bought' });
    const b = await json(req);
    const qAgent = role === 'agent' ? user.id : (pickAgents(b.agent_id, item.agent_id)[0]);
    if (num(b.unit_price_rmb) == null || !String(b.specs || '').trim()) return send(res, 400, { error: 'missing', missing: ['specs', 'price'] });
    const qi = run('INSERT INTO quotes(agent_id,item_id,supplier_name,platform,link,specs,unit_price_rmb,moq,domestic_ship_rmb,lead_days,file,note,by_role,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      qAgent, id, String(b.supplier_name || '').slice(0, 200), String(b.platform || '').slice(0, 40), String(b.link || '').slice(0, 1000), String(b.specs).slice(0, 4000),
      num(b.unit_price_rmb), num(b.moq), num(b.domestic_ship_rmb), num(b.lead_days), b.file || null, String(b.note || '').slice(0, 1000), role, now());
    const qid = Number(qi.lastInsertRowid);
    const n = quotesOf(id).length;
    sysMsg(`#${id} ${item.title}: your offer was sent (¥${b.unit_price_rmb}). Waiting for Dr. Mahmoud's approval.`, id, `#${id} ${item.title}: وصل عرض سعر رقم ${n} من ${agentName(qAgent)} (¥${b.unit_price_rmb}). افتح المنتج ووافق أو ارفض.`, qAgent);
    if (role === 'agent') notifyOwner(`#${id} ${item.title}: عرض سعر جديد من ${user.name} ¥${b.unit_price_rmb}`, id);
    tr('quote', async () => {
      const t = await ai.translate(String(b.specs) + (b.note ? '\n' + b.note : ''), ['arabic']);
      if (t) run('UPDATE quotes SET specs_ar=? WHERE id=?', t.arabic, qid);
    });
    return send(res, 200, itemView(q1('SELECT * FROM items WHERE id=?', id), user));
  }
  if ((r = /^\/api\/quotes\/(\d+)\/decide$/.exec(p)) && m === 'POST' && role === 'owner') {
    const quote = q1('SELECT * FROM quotes WHERE id=?', Number(r[1]));
    if (!quote) return send(res, 404, { error: 'not_found' });
    const item = q1('SELECT * FROM items WHERE id=?', quote.item_id);
    const { action, note } = await json(req);
    const n = quotesOf(item.id).findIndex(x => x.id === quote.id) + 1;
    if (action === 'approve') {
      if (item.status !== 'requested') return send(res, 409, { error: 'already_bought' });
      run("UPDATE quotes SET status='not_chosen', decided_at=? WHERE item_id=? AND status IN ('offered','approved') AND id!=?", now(), item.id, quote.id);
      run("UPDATE quotes SET status='approved', decision_note=?, decided_at=? WHERE id=?", note || null, now(), quote.id);
      if (quote.agent_id) invite(item.id, [quote.agent_id]);
      syncAssign(item.id);
      // Tell the other agents that this order went elsewhere
      for (const a of invitedOf(item.id).filter(a => a !== quote.agent_id)) {
        sysMsg(`#${item.id} ${item.title}: Dr. Mahmoud chose another offer for this item. Thank you for your offer.`, item.id, `#${item.id} ${item.title}: اتبلغ ${agentName(a)} إن عرض تاني اتختار.`, a);
        notify(a, `#${item.id}: another offer was chosen`, item.id);
      }
      let supplierId = item.supplier_id;
      if (quote.supplier_name || quote.link) {
        const si = run('INSERT INTO suppliers(name,platform,link,contact,created_at) VALUES(?,?,?,?,?)', quote.supplier_name || '', quote.platform || '', quote.link || '', '', now());
        supplierId = Number(si.lastInsertRowid);
        if (quote.link) run('INSERT INTO proofs(item_id,type,value,by_role,created_at) VALUES(?,?,?,?,?)', item.id, 'store_link', quote.link, 'agent', now());
      }
      run('UPDATE items SET unit_price_rmb=?, domestic_ship_rmb=COALESCE(?, domestic_ship_rmb), supplier_id=?, updated_at=? WHERE id=?', quote.unit_price_rmb, quote.domestic_ship_rmb, supplierId, now(), item.id);
      sysMsg(`#${item.id} ${item.title}: Dr. Mahmoud APPROVED your offer (¥${quote.unit_price_rmb}). Please buy it and upload the payment receipt.${note ? ' Note: ' + note : ''}`, item.id, `#${item.id} ${item.title}: وافقت على عرض ${agentName(quote.agent_id)} (¥${quote.unit_price_rmb}). هو اللي هيشتري ويرفع إيصال الدفع.`, quote.agent_id);
      notify(quote.agent_id, `#${item.id}: your offer was approved. Please buy it.`, item.id);
    } else if (action === 'reject') {
      run("UPDATE quotes SET status='rejected', decision_note=?, decided_at=? WHERE id=?", note || null, now(), quote.id);
      sysMsg(`#${item.id} ${item.title}: Dr. Mahmoud rejected your offer (¥${quote.unit_price_rmb}).${note ? ' Reason: ' + note : ''} You can send another offer.`, item.id, `#${item.id} ${item.title}: رفضت عرض ${agentName(quote.agent_id)} (¥${quote.unit_price_rmb}).`, quote.agent_id);
      notify(quote.agent_id, `#${item.id}: offer rejected`, item.id);
    } else return send(res, 400, { error: 'bad_action' });
    return send(res, 200, itemView(q1('SELECT * FROM items WHERE id=?', item.id), user));
  }

  // ---- supplier links (owner only) ----
  if (p === '/api/supplier-invites' && m === 'GET' && role === 'owner') {
    run("UPDATE supplier_invites SET status='expired' WHERE status='open' AND expires_at<?", now());
    return send(res, 200, q("SELECT i.id,i.label,i.status,i.created_at,i.expires_at,i.used_at,i.supplier_id,s.name supplier_name FROM supplier_invites i LEFT JOIN suppliers s ON s.id=i.supplier_id WHERE i.status='open' OR i.created_at>=? ORDER BY i.id DESC LIMIT 50", new Date(Date.now() - 30 * 86400000).toISOString()));
  }
  if (p === '/api/supplier-invites' && m === 'POST' && role === 'owner') {
    const b = await json(req);
    run("UPDATE supplier_invites SET status='expired' WHERE status='open' AND expires_at<?", now());
    if (q1("SELECT COUNT(*) n FROM supplier_invites WHERE status='open'").n >= MAX_OPEN_INVITES) return send(res, 409, { error: 'too_many_open' });
    const t = inviteToken();
    const label = String(b.label || '').replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 60);
    run("INSERT INTO supplier_invites(token_hash,label,status,created_at,expires_at) VALUES(?,?,'open',?,?)", sha(t), label, now(), new Date(Date.now() + INVITE_DAYS * 86400000).toISOString());
    const host = String(req.headers.host || '').replace(/[^A-Za-z0-9.\-:]/g, '');
    return send(res, 200, { url: `https://${host}/s/${t}`, expires_days: INVITE_DAYS });
  }
  if ((mm = p.match(/^\/api\/supplier-invites\/(\d+)\/revoke$/)) && m === 'POST' && role === 'owner') {
    run("UPDATE supplier_invites SET status='revoked' WHERE id=? AND status='open'", Number(mm[1]));
    return send(res, 200, { ok: true });
  }
  if ((mm = p.match(/^\/api\/suppliers\/(\d+)\/(approve|reject)$/)) && m === 'POST' && role === 'owner') {
    const s = q1("SELECT * FROM suppliers WHERE id=? AND status='pending'", Number(mm[1]));
    if (!s) return send(res, 404, { error: 'not_found' });
    if (mm[2] === 'approve') {
      // He can set the product title (e.g. "فلاش لامب") shown next to the supplier's name
      const b = await json(req);
      const title = String(b.product_title || '').replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 100);
      run("UPDATE suppliers SET status='active', approved_at=?, product_title=COALESCE(NULLIF(?,''),product_title) WHERE id=?", now(), title, s.id);
    }
    else { run('DELETE FROM suppliers WHERE id=?', s.id); run('UPDATE supplier_invites SET supplier_id=NULL WHERE supplier_id=?', s.id); }
    return send(res, 200, { ok: true });
  }

  if ((mm = p.match(/^\/api\/suppliers\/(\d+)$/)) && m === 'PATCH' && role === 'owner') {
    const b = await json(req);
    const title = String(b.product_title || '').replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 100);
    run('UPDATE suppliers SET product_title=? WHERE id=?', title, Number(mm[1]));
    return send(res, 200, { ok: true });
  }
  if (p === '/api/suppliers' && m === 'GET') {
    const sups = q("SELECT * FROM suppliers WHERE COALESCE(status,'active')='active' OR ?='owner' ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, id DESC", role);
    return send(res, 200, sups.map(s => {
      const its = q('SELECT * FROM items WHERE supplier_id=?', s.id).filter(i => role === 'owner' || i.agent_id === user.id);
      if (!its.length && role !== 'owner') return null;
      if (role !== 'owner') { delete s.submitted_ip; delete s.invite_id; }
      const rated = its.filter(i => i.rating);
      const score = rated.length ? rated.reduce((a, i) => a + ({ good: 10, ok: 6, bad: 2 }[i.rating] || 5), 0) / rated.length : null;
      const domesticDays = its.filter(i => i.domestic_at && i.warehouse_at).map(i => (Date.parse(i.warehouse_at) - Date.parse(i.domestic_at)) / 86400000);
      const avgDays = domesticDays.length ? domesticDays.reduce((a, b) => a + b, 0) / domesticDays.length : null;
      return { ...s, orders: its.length, bad: its.filter(i => i.rating === 'bad').length, score, avg_domestic_days: avgDays, warn: (score != null && score < 6) || its.filter(i => i.rating === 'bad').length >= 2,
        agents: role === 'owner' ? [...new Set(its.map(i => i.agent_id).filter(Boolean))].map(agentName) : undefined };
    }).filter(Boolean));
  }

  if (p === '/api/balance' && m === 'GET') {
    const ag = convo(url.searchParams.get('agent'));
    return send(res, 200, { agent_id: ag, ...balanceOf(ag), to_confirm: q("SELECT id,amount_rmb,note,file,status,created_at FROM ledger WHERE kind='transfer_in' AND agent_id=? AND status IN ('pending','rejected') ORDER BY id", ag) });
  }
  if (p === '/api/ledger' && m === 'GET') {
    // Each agent has their own account; each line also shows the balance right after it
    const ag = convo(url.searchParams.get('agent'));
    const c = commissionFor(ag);
    const rows = q('SELECT l.*, i.title FROM ledger l LEFT JOIN items i ON i.id=l.item_id WHERE l.agent_id=? ORDER BY l.created_at, l.id', ag);
    let run_ = 0;
    for (const x of rows) { run_ += x.kind === 'transfer_in' ? (x.status && x.status !== 'confirmed' ? 0 : x.amount_rmb) : -x.amount_rmb * (1 + c); x.after = r2(run_); x.with_commission = x.kind === 'expense' ? r2(x.amount_rmb * (1 + c)) : x.amount_rmb; }
    rows.reverse();
    const unproven = q("SELECT i.id, i.title FROM items i WHERE i.agent_id=? AND i.status!='requested' AND NOT EXISTS (SELECT 1 FROM proofs p WHERE p.item_id=i.id AND p.type='payment')", ag);
    const dues = q("SELECT DISTINCT i.* FROM items i JOIN ledger l ON l.item_id=i.id AND l.pay_kind IS NOT NULL WHERE i.agent_id=?", ag)
      .map(i => ({ id: i.id, title: i.title, ...paymentsOf(i) })).filter(x => x.remaining > 0).map(({ list, ...x }) => x)
      .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
    // Every order given to this agent: what it costs, what was paid to the supplier, and what is still left
    const orders = q("SELECT * FROM items WHERE agent_id=? AND status!='requested' ORDER BY id DESC", ag).map(i => {
      const P = paymentsOf(i);
      const paid = P.list.length ? P.paid : (P.total != null ? P.total : 0); // no supplier payments recorded: the full price was taken at "bought"
      const left = P.total != null ? r2(Math.max(0, P.total - paid)) : null;
      return { id: i.id, title: i.title, status: i.status, total: P.total, paid: r2(paid), left, due: left > 0 ? i.pay_due : null, partial: P.list.length > 0 && left > 0,
        domestic: i.domestic_ship_rmb || 0, state: P.total == null ? 'noprice' : left > 0.004 ? (paid > 0.004 ? 'part' : 'none') : 'full' };
    });
    return send(res, 200, { agent_id: ag, agent_name: agentName(ag), commission_rate: c, rows, ...balanceOf(ag), unproven, dues, orders });
  }
  if (p === '/api/ledger' && m === 'POST') {
    const b = await json(req);
    const amount = r2(Number(b.amount_rmb));
    if (!(amount > 0) || amount > 10000000) return send(res, 400, { error: 'bad_amount' });
    const kind = role === 'owner' && b.kind === 'transfer_in' ? 'transfer_in' : 'expense';
    let ag = convo(b.agent_id);
    if (b.item_id) { const it = q1('SELECT * FROM items WHERE id=?', b.item_id); if (!it || !canAct(user, it)) return send(res, 403, { error: 'not_your_order' }); ag = it.agent_id || ag; }
    const before = balanceOf(ag).balance;
    const note = String(b.note || '').slice(0, 300);
    run('INSERT INTO ledger(kind,item_id,amount_rmb,note,file,by_role,agent_id,created_at) VALUES(?,?,?,?,?,?,?,?)', kind, b.item_id || null, amount, note, b.file || null, role, ag, now());
    if (kind === 'transfer_in') {
      const lid = Number(q1('SELECT MAX(id) id FROM ledger').id);
      run("UPDATE ledger SET status='pending' WHERE id=?", lid);
      sysMsg(`💰 Dr. Mahmoud says he sent you ${fmtRmb(amount)} ¥.${note ? ' Note: ' + note : ''} Please open "Account" and press "Received" once it reaches you.`, null, `💰 سجّلت تحويل ${fmtRmb(amount)} ¥ لـ ${agentName(ag)}. مستني يأكد إنه استلمه.`, ag, `💰 Mahmoud 医生说给你转了 ${fmtRmb(amount)} ¥。${note ? '备注：' + note + '。' : ''}到账后请打开“账户”并点击“已收到”。`);
      notify(ag, `💰 ${fmtRmb(amount)} ¥: please confirm when received`);
    } else balanceChanged(ag, before);
    return send(res, 200, { ok: true });
  }
  // The agent confirms that a transfer reached them (only then it counts), or says it did not arrive
  if ((r = /^\/api\/ledger\/(\d+)\/(confirm|not-received)$/.exec(p)) && m === 'POST' && role === 'agent') {
    const row = q1("SELECT * FROM ledger WHERE id=? AND kind='transfer_in' AND agent_id=?", Number(r[1]), user.id);
    if (!row) return send(res, 404, { error: 'not_found' });
    if (row.status !== 'pending' && row.status !== 'rejected') return send(res, 409, { error: 'already_confirmed' });
    if (r[2] === 'confirm') {
      run("UPDATE ledger SET status='confirmed', confirmed_at=? WHERE id=?", now(), row.id);
      const bal = balanceOf(user.id).balance;
      const after = bal < 0 ? `لسه ليه عندك ${fmtRmb(-bal)} ¥` : `الرصيد عنده دلوقتي ${fmtRmb(bal)} ¥`;
      sysMsg(`✓ You confirmed receiving ${fmtRmb(row.amount_rmb)} ¥. Balance now ${fmtRmb(bal)} ¥.`, null, `✓ ${user.name} أكّد إنه استلم ${fmtRmb(row.amount_rmb)} ¥ (${after}).`, user.id, `✓ 你已确认收到 ${fmtRmb(row.amount_rmb)} ¥。当前余额 ${fmtRmb(bal)} ¥。`);
      notifyOwner(`✓ ${user.name} أكّد استلام ${fmtRmb(row.amount_rmb)} ¥ (${after}).`);
    } else {
      run("UPDATE ledger SET status='rejected' WHERE id=?", row.id);
      sysMsg(`You said the transfer of ${fmtRmb(row.amount_rmb)} ¥ has not arrived yet.`, null, `⚠️ ${user.name} بيقول إن تحويل ${fmtRmb(row.amount_rmb)} ¥ لسه ماوصلش.`, user.id, `你表示 ${fmtRmb(row.amount_rmb)} ¥ 的转账还没到账。`);
      notifyOwner(`⚠️ ${user.name}: تحويل ${fmtRmb(row.amount_rmb)} ¥ لسه ماوصلش.`);
    }
    return send(res, 200, { ok: true });
  }
  // Dr. Mahmoud can delete a transfer he entered by mistake
  if ((r = /^\/api\/ledger\/(\d+)$/.exec(p)) && m === 'DELETE' && role === 'owner') {
    const row = q1("SELECT * FROM ledger WHERE id=? AND kind='transfer_in'", Number(r[1]));
    if (!row) return send(res, 404, { error: 'not_found' });
    run('DELETE FROM ledger WHERE id=?', row.id);
    sysMsg(`Dr. Mahmoud removed a transfer entry of ${fmtRmb(row.amount_rmb)} ¥ (entered by mistake).`, null, `اتمسح تحويل ${fmtRmb(row.amount_rmb)} ¥ من حساب ${agentName(row.agent_id)}.`, row.agent_id, `Mahmoud 医生删除了一笔 ${fmtRmb(row.amount_rmb)} ¥ 的转账记录（录入错误）。`);
    return send(res, 200, { ok: true });
  }

  if (p === '/api/alerts' && m === 'GET') { // small, polled often: unread notifications and items waiting for Dr. Mahmoud
    const unread = q1('SELECT COUNT(*) n, MAX(id) last FROM notifications WHERE user_id=? AND COALESCE(read,0)=0', user.id);
    const latest = unread.last ? q1('SELECT text,item_id FROM notifications WHERE id=?', unread.last) : null;
    const awaiting = role === 'owner' ? q1("SELECT COUNT(DISTINCT i.id) n FROM items i JOIN quotes x ON x.item_id=i.id AND x.status='offered' WHERE i.status='requested' AND NOT EXISTS (SELECT 1 FROM quotes y WHERE y.item_id=i.id AND y.status='approved')").n : 0;
    const pending_suppliers = role === 'owner' ? q1("SELECT COUNT(*) n FROM suppliers WHERE status='pending'").n : 0;
    return send(res, 200, { unread: unread.n, last_id: unread.last || 0, latest, awaiting, pending_suppliers });
  }
  if (p === '/api/push/key' && m === 'GET') return send(res, 200, { key: vapid().publicKey });
  if (p === '/api/push/subscribe' && m === 'POST') {
    const b = await json(req);
    const ep = String(b.endpoint || ''), k = b.keys || {};
    if (!/^https:\/\//.test(ep) || ep.length > 1000 || typeof k.p256dh !== 'string' || typeof k.auth !== 'string' || k.p256dh.length > 200 || k.auth.length > 100) return send(res, 400, { error: 'bad_subscription' });
    run('INSERT INTO push_subs(user_id,endpoint,p256dh,auth,ua,created_at) VALUES(?,?,?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id, p256dh=excluded.p256dh, auth=excluded.auth, ua=excluded.ua, fails=0',
      user.id, ep, k.p256dh, k.auth, String(req.headers['user-agent'] || '').slice(0, 200), now());
    return send(res, 200, { ok: true });
  }
  if (p === '/api/push/test' && m === 'POST') {
    const st = await pushTo(user.id, { body: user.role === 'owner' ? '✅ الإشعارات شغالة' : (user.lang === 'en' ? '✅ Notifications work' : '✅ 通知正常'), url: '', tag: 'ct-test' });
    return send(res, 200, { sent: st.filter(x => x >= 200 && x < 300).length, total: st.length, statuses: st });
  }
  if (p === '/api/notifications' && m === 'GET') return send(res, 200, q('SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 100', user.id));
  if (p === '/api/notifications/read' && m === 'POST') { run('UPDATE notifications SET read=1 WHERE user_id=?', user.id); return send(res, 200, {}); }

  if (p === '/api/report' && m === 'GET' && role === 'owner') {
    const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
    const items = q('SELECT * FROM items');
    const spentWeek = q1("SELECT COALESCE(SUM(amount_rmb),0) s FROM ledger WHERE kind='expense' AND created_at>=?", weekAgo).s;
    const attention = items.map(i => itemView(i)).filter(i => i.missing.length && !['arrived', 'rated'].includes(i.status)).map(i => ({ id: i.id, title: i.title, missing: i.missing, status: i.status }));
    const ready = items.filter(i => i.status === 'qc_ok').map(i => ({ id: i.id, title: i.title }));
    const soon = items.filter(i => ['bought', 'domestic', 'warehouse', 'photos'].includes(i.status)).map(i => ({ id: i.id, title: i.title, status: i.status }));
    return send(res, 200, {
      new_this_week: items.filter(i => i.created_at >= weekAgo).length,
      to_warehouse_this_week: items.filter(i => i.warehouse_at && i.warehouse_at >= weekAgo).length,
      spent_week_rmb: spentWeek, commission_week_rmb: spentWeek * Number(getSetting('commission', '0.05')),
      counts: Object.fromEntries(FLOW.map(s => [s, items.filter(i => i.status === s).length])),
      attention, consolidation: ready.length >= 2 || (ready.length >= 1 && soon.length) ? { ready, soon } : null,
      per_agent: agentList().map(a => {
        const mine = items.filter(i => i.agent_id === a.id);
        const qs = q('SELECT * FROM quotes WHERE agent_id=?', a.id);
        const spent = q1("SELECT COALESCE(SUM(amount_rmb),0) s FROM ledger WHERE kind='expense' AND agent_id=?", a.id).s;
        const rated = mine.filter(i => i.rating);
        return { id: a.id, name: a.name, active: a.active, commission: commissionFor(a.id), open: mine.filter(i => !['arrived', 'rated'].includes(i.status)).length,
          offers: qs.length, approved: qs.filter(x => x.status === 'approved').length, spent_rmb: spent,
          rating: rated.length ? rated.reduce((s, i) => s + ({ good: 10, ok: 6, bad: 2 }[i.rating] || 5), 0) / rated.length : null };
      })
    });
  }

  if (p === '/api/settings' && m === 'POST' && role === 'owner') {
    const b = await json(req);
    if (b.egp_per_rmb != null) setSetting('egp_per_rmb', Number(b.egp_per_rmb));
    if (b.commission != null) setSetting('commission', Number(b.commission));
    if (b.commission_pct != null && b.commission_pct !== '') setSetting('commission', Number(b.commission_pct) / 100);
    return send(res, 200, { ok: true });
  }
  if (p === '/api/reminders/run' && m === 'POST' && role === 'owner') return send(res, 200, runReminders());

  // ---- in-app update (owner): the app only drops a request file; a root systemd unit does the work ----
  if (p === '/api/update' && m === 'GET' && role === 'owner') return send(res, 200, await updateInfo());
  if (p === '/api/update' && m === 'POST' && role === 'owner') {
    const info = await updateInfo();
    if (!info.installed) return send(res, 409, { error: 'not_installed' });
    if (info.state === 'running' || info.requested) return send(res, 409, { error: 'running' });
    fs.writeFileSync(path.join(DATA_DIR, 'update-request'), now());
    return send(res, 200, { ok: true });
  }

  return send(res, 404, { error: 'no_route' });
}

// A path inside base, or null if it tries to leave it
function inside(base, rel) {
  const f = path.resolve(base, '.' + path.sep + rel);
  return f.startsWith(path.resolve(base) + path.sep) ? f : null;
}
const CSP = "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'";

const server = http.createServer(async (req, res) => {
  try {
    // Security headers on every answer
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(self), camera=(), payment=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', CSP);
    if (isHttps(req)) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/api/')) {
      // Changes must come from this site's own pages (blocks cross-site form tricks)
      if (req.method !== 'GET' && req.headers.origin) {
        let host = ''; try { host = new URL(req.headers.origin).host; } catch { /* bad origin */ }
        if (host !== req.headers.host) return send(res, 403, { error: 'bad_origin' });
      }
      // The supplier form link: no login, no cookies, only this one link's data
      if (url.pathname.startsWith('/api/invite/')) return await publicInvite(req, res, url);
      return await api(req, res, url, userFrom(req, res));
    }
    if (url.pathname.startsWith('/files/')) {
      const u = userFrom(req, res);
      if (!u || u.pending) { res.writeHead(401); return res.end(); }
      const file = inside(UPLOAD_DIR, decodeURIComponent(url.pathname.slice(7)));
      if (!file) { res.writeHead(400); return res.end(); }
      if (!/\.pdf$/i.test(file)) res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox");
      return serveFile(res, file, 'private, max-age=31536000, immutable', req);
    }
    if (/^\/s\/[A-Za-z0-9_-]{43}$/.test(url.pathname)) { // supplier form page (the link itself is checked by the API)
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      return serveFile(res, path.join(PUBLIC_DIR, 'supplier.html'), 'no-store', req);
    }
    const rel = decodeURIComponent(url.pathname).replace(/^[/\\]+/, '') || 'index.html';
    const file = inside(PUBLIC_DIR, rel);
    if (!file || !fs.existsSync(file)) return serveFile(res, path.join(PUBLIC_DIR, 'index.html'), 'no-cache', req);
    return serveFile(res, file, 'no-cache', req);
  } catch (e) {
    if (e.code !== 400 && e.code !== 413) console.error(e);
    if (!res.headersSent) send(res, e.code === 413 ? 413 : e.code === 400 ? 400 : 500, { error: e.code === 413 ? 'too_large' : e.code === 400 ? 'bad_request' : 'server_error' });
  }
});

// Only reachable through Caddy (HTTPS) on the same server, never directly from the internet
if (require.main === module) server.listen(PORT, process.env.HOST || '127.0.0.1', () => console.log(`App on http://localhost:${PORT}`));
module.exports = { server, runReminders, db };
