// GMCA - Gibby Major's Combat Assault : server
const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const db = new Database(process.env.DB_PATH || path.join(__dirname, 'gmca.db'));
db.pragma('journal_mode = WAL');
db.exec(`
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, name TEXT UNIQUE COLLATE NOCASE NOT NULL, hash TEXT NOT NULL,
  kills INTEGER NOT NULL DEFAULT 0, deaths INTEGER NOT NULL DEFAULT 0, xp INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(
  token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created INTEGER NOT NULL);
`);
const q = {
  byName: db.prepare('SELECT * FROM users WHERE name = ?'),
  insert: db.prepare('INSERT INTO users(name,hash,created) VALUES(?,?,?)'),
  session: db.prepare('INSERT INTO sessions(token,user_id,created) VALUES(?,?,?)'),
  byToken: db.prepare('SELECT u.* , s.created AS sc FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=?'),
  addKill: db.prepare('UPDATE users SET kills=kills+1, xp=xp+100 WHERE id=?'),
  addDeath: db.prepare('UPDATE users SET deaths=deaths+1 WHERE id=?'),
  top: db.prepare('SELECT name,kills,deaths,xp FROM users ORDER BY kills DESC, xp DESC LIMIT 10'),
};
const SESSION_MS = 30 * 24 * 3600 * 1000;
const levelOf = xp => Math.floor(xp / 500) + 1;

// ---------- HTTP: accounts ----------
const app = express();
app.use(express.json({ limit: '2kb' }));
app.use('/vendor/three', express.static(path.join(__dirname, 'node_modules/three')));
app.use(express.static(path.join(__dirname, 'public')));

const hits = new Map(); // crude per-IP rate limit for auth
function limited(req) {
  const ip = req.ip, now = Date.now();
  const h = hits.get(ip) || { n: 0, reset: now + 600000 };
  if (now > h.reset) { h.n = 0; h.reset = now + 600000; }
  h.n++; hits.set(ip, h);
  return h.n > 40;
}
function newSession(uid) {
  const token = crypto.randomBytes(32).toString('hex');
  q.session.run(token, uid, Date.now());
  return token;
}
const validName = n => typeof n === 'string' && /^[A-Za-z0-9_]{3,16}$/.test(n);

app.post('/api/register', (req, res) => {
  if (limited(req)) return res.status(429).json({ error: 'Too many attempts, try later' });
  const { name, password } = req.body || {};
  if (!validName(name)) return res.status(400).json({ error: 'Name: 3-16 letters, numbers, underscore' });
  if (typeof password !== 'string' || password.length < 6 || password.length > 72)
    return res.status(400).json({ error: 'Password must be 6-72 characters' });
  if (q.byName.get(name)) return res.status(409).json({ error: 'That name is taken' });
  const info = q.insert.run(name, bcrypt.hashSync(password, 10), Date.now());
  res.json({ token: newSession(info.lastInsertRowid) });
});
app.post('/api/login', (req, res) => {
  if (limited(req)) return res.status(429).json({ error: 'Too many attempts, try later' });
  const { name, password } = req.body || {};
  const u = validName(name) && typeof password === 'string' ? q.byName.get(name) : null;
  if (!u || !bcrypt.compareSync(password, u.hash)) return res.status(401).json({ error: 'Wrong name or password' });
  res.json({ token: newSession(u.id) });
});
app.get('/api/leaderboard', (_req, res) => res.json(q.top.all()));

// ---------- Game constants ----------
const TICK = 30, HALF = 40, R = 0.4, WALK = 4, RUN = 7, SH = 0.45, EYE = 1.6, HEIGHT = 1.8, HIT_R = 0.45;
// [centerX, centerZ, width, depth, height]
const MAP = [
  [0, 0, 8, 8, 3], [-15, -10, 3, 3, 2], [15, 10, 3, 3, 2], [-12, 14, 4, 2, 2], [12, -14, 4, 2, 2],
  [-25, 0, 2, 10, 3], [25, 0, 2, 10, 3], [0, -22, 10, 2, 2.5], [0, 22, 10, 2, 2.5],
  [-28, -26, 3, 3, 2], [28, 26, 3, 3, 2], [28, -26, 3, 3, 2], [-28, 26, 3, 3, 2],
];
const SPAWNS = [[-35, -35], [35, -35], [-35, 35], [35, 35], [0, -36], [0, 36], [-36, 0], [36, 0]];
const WEAPONS = [
  { name: 'Rifle', dmg: 20, rate: 110, spread: 0.012, pellets: 1, range: 90 },
  { name: 'Pistol', dmg: 28, rate: 280, spread: 0.008, pellets: 1, range: 60 },
];

// ---------- Geometry helpers ----------
function rayBox(o, d, b) { // slab test, returns t or Infinity
  const mn = [b[0] - b[2] / 2, 0, b[1] - b[3] / 2], mx = [b[0] + b[2] / 2, b[4], b[1] + b[3] / 2];
  let t0 = 0, t1 = Infinity;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) { if (o[i] < mn[i] || o[i] > mx[i]) return Infinity; continue; }
    let a = (mn[i] - o[i]) / d[i], c = (mx[i] - o[i]) / d[i];
    if (a > c) [a, c] = [c, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, c);
    if (t0 > t1) return Infinity;
  }
  return t0;
}
function rayPlayer(o, d, p) { // vertical cylinder, returns t or Infinity
  const ex = o[0] - p.x, ez = o[2] - p.z;
  const a = d[0] * d[0] + d[2] * d[2];
  if (a < 1e-9) return Infinity;
  const b = 2 * (ex * d[0] + ez * d[2]), c = ex * ex + ez * ez - HIT_R * HIT_R;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return Infinity;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  if (t < 0) return Infinity;
  const y = o[1] + d[1] * t;
  return y >= 0 && y <= HEIGHT ? t : Infinity;
}
function collide(p) {
  const lim = HALF - 0.5;
  p.x = Math.max(-lim, Math.min(lim, p.x)); p.z = Math.max(-lim, Math.min(lim, p.z));
  for (const b of MAP) {
    const hw = b[2] / 2, hd = b[3] / 2;
    const nx = Math.max(b[0] - hw, Math.min(b[0] + hw, p.x));
    const nz = Math.max(b[1] - hd, Math.min(b[1] + hd, p.z));
    const dx = p.x - nx, dz = p.z - nz, d2 = dx * dx + dz * dz;
    if (d2 >= R * R) continue;
    if (d2 > 1e-8) { const d = Math.sqrt(d2); p.x = nx + dx / d * R; p.z = nz + dz / d * R; }
    else { // center inside box: push out through nearest side
      const l = p.x - (b[0] - hw), r = b[0] + hw - p.x, f = p.z - (b[1] - hd), k = b[1] + hd - p.z;
      const m = Math.min(l, r, f, k);
      if (m === l) p.x = b[0] - hw - R; else if (m === r) p.x = b[0] + hw + R;
      else if (m === f) p.z = b[1] - hd - R; else p.z = b[1] + hd + R;
    }
  }
}

// ---------- Players ----------
const players = new Map();
let nextId = 1;
const send = (ws, o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); };
const broadcast = o => { const s = JSON.stringify(o); for (const p of players.values()) if (p.ws.readyState === 1) p.ws.send(s); };
const info = p => ({ id: p.id, name: p.name, lvl: levelOf(p.xp) });

function spawn(p) {
  const s = SPAWNS[Math.floor(Math.random() * SPAWNS.length)];
  p.x = s[0]; p.z = s[1]; p.hp = 100;
}
function fire(p, now) {
  const W = WEAPONS[p.weapon];
  if (now - p.last < W.rate) return;
  p.last = now;
  const o = [p.x - Math.cos(p.yaw) * SH, EYE, p.z + Math.sin(p.yaw) * SH];
  const dmgTo = new Map();
  for (let i = 0; i < W.pellets; i++) {
    const yaw = p.yaw + (Math.random() - 0.5) * 2 * W.spread, pit = p.pitch + (Math.random() - 0.5) * 2 * W.spread;
    const d = [Math.sin(yaw) * Math.cos(pit), Math.sin(pit), Math.cos(yaw) * Math.cos(pit)];
    let tMax = W.range, victim = null;
    for (const b of MAP) tMax = Math.min(tMax, rayBox(o, d, b));
    if (d[1] < 0) tMax = Math.min(tMax, -o[1] / d[1]);
    for (const q2 of players.values()) {
      if (q2 === p || q2.hp <= 0) continue;
      const t = rayPlayer(o, d, q2);
      if (t < tMax) { tMax = t; victim = q2; }
    }
    if (victim) {
      const head = o[1] + d[1] * tMax > 1.45;
      dmgTo.set(victim, (dmgTo.get(victim) || 0) + W.dmg * (head ? 2 : 1));
    }
    broadcast({ t: 'shot', id: p.id, a: o, b: [o[0] + d[0] * tMax, o[1] + d[1] * tMax, o[2] + d[2] * tMax] });
  }
  for (const [v, dmg] of dmgTo) {
    v.hp = Math.max(0, v.hp - dmg);
    broadcast({ t: 'hit', v: v.id, by: p.id, hp: v.hp });
    if (v.hp === 0) kill(p, v, now);
  }
}
function kill(k, v, now) {
  v.respawnAt = now + 3000;
  k.kills++; v.deaths++;
  k.xp += 100; k.tk++; v.td++;
  q.addKill.run(k.uid); q.addDeath.run(v.uid);
  broadcast({ t: 'kill', k: k.id, v: v.id, kn: k.name, vn: v.name });
  send(k.ws, { t: 'stats', kills: k.tk, deaths: k.td, xp: k.xp, lvl: levelOf(k.xp) });
  send(v.ws, { t: 'stats', kills: v.tk, deaths: v.td, xp: v.xp, lvl: levelOf(v.xp) });
}

function tick() {
  const now = Date.now(), dt = 1 / TICK, snap = [];
  for (const p of players.values()) {
    if (p.hp <= 0) { if (now >= p.respawnAt) spawn(p); }
    else {
      const i = p.input;
      let mx = i.mx, mz = i.mz;
      const len = Math.hypot(mx, mz);
      if (len > 1) { mx /= len; mz /= len; }
      const sp = i.run ? RUN : WALK, fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
      p.x += (fx * mz - Math.cos(p.yaw) * mx) * sp * dt;
      p.z += (fz * mz + Math.sin(p.yaw) * mx) * sp * dt;
      collide(p);
      p.state = len > 0.05 ? (i.run ? 2 : 1) : 0;
      if (i.sh) fire(p, now);
    }
    snap.push([p.id, +p.x.toFixed(2), +p.z.toFixed(2), +p.yaw.toFixed(3), +p.pitch.toFixed(3), p.hp, p.state, p.weapon, p.kills, p.deaths]);
  }
  if (snap.length) broadcast({ t: 's', p: snap });
}
setInterval(tick, 1000 / TICK);

// ---------- WebSocket ----------
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 2048 });
const num = (v, lo, hi) => (typeof v === 'number' && isFinite(v) ? Math.max(lo, Math.min(hi, v)) : 0);

wss.on('connection', ws => {
  let player = null;
  const authTimer = setTimeout(() => { if (!player) ws.close(4000, 'auth timeout'); }, 5000);
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!player) {
      if (m.t !== 'auth' || typeof m.token !== 'string') return ws.close(4000, 'auth required');
      const u = q.byToken.get(m.token);
      if (!u || Date.now() - u.sc > SESSION_MS) return ws.close(4000, 'bad session');
      for (const o of players.values()) if (o.uid === u.id) { o.ws.close(4001, 'Logged in elsewhere'); players.delete(o.id); broadcast({ t: 'leave', id: o.id }); }
      clearTimeout(authTimer);
      player = { id: nextId++, uid: u.id, name: u.name, ws, tk: u.kills, td: u.deaths, xp: u.xp,
        kills: 0, deaths: 0, x: 0, z: 0, yaw: 0, pitch: 0, hp: 100, state: 0, weapon: 0, last: 0, respawnAt: 0,
        input: { mx: 0, mz: 0, run: false, sh: false } };
      spawn(player);
      players.set(player.id, player);
      send(ws, { t: 'welcome', id: player.id, map: MAP, half: HALF, weapons: WEAPONS.map(w => w.name),
        stats: { kills: u.kills, deaths: u.deaths, xp: u.xp, lvl: levelOf(u.xp) }, players: [...players.values()].map(info) });
      broadcast({ t: 'join', p: info(player) });
      return;
    }
    if (m.t === 'in') {
      player.input = { mx: num(m.mx, -1, 1), mz: num(m.mz, -1, 1), run: !!m.run, sh: !!m.sh };
      player.yaw = num(m.yaw, -1e6, 1e6); player.pitch = num(m.pitch, -1.2, 1.2);
    } else if (m.t === 'w' && (m.w === 0 || m.w === 1)) player.weapon = m.w;
  });
  ws.on('close', () => {
    clearTimeout(authTimer);
    if (player && players.get(player.id) === player) { players.delete(player.id); broadcast({ t: 'leave', id: player.id }); }
  });
});

server.listen(PORT, () => console.log(`GMCA running on http://localhost:${PORT}`));
