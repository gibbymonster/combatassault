import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

// Publishable key: safe to be public. Data is protected by the row-level security in supabase-setup.sql.
const sb = createClient('https://xfhillkrpadabwtsmxaa.supabase.co', 'sb_publishable_h-Wldp4BNux3El5uTKtvAg_eXh37Pgf');

const $ = id => document.getElementById(id);
const CLIPS = ['Idle_Loop', 'Walk_Loop', 'Sprint_Loop', 'Death01']; // state 0 idle, 1 walk, 2 run, 3 dead
const HALF = 40, R = 0.4, WALK = 4, RUN = 7, SH = 0.45, EYE = 1.6, HEIGHT = 1.8, HIT_R = 0.45;
const MAP = [ // [centerX, centerZ, width, depth, height]
  [0, 0, 8, 8, 3], [-15, -10, 3, 3, 2], [15, 10, 3, 3, 2], [-12, 14, 4, 2, 2], [12, -14, 4, 2, 2],
  [-25, 0, 2, 10, 3], [25, 0, 2, 10, 3], [0, -22, 10, 2, 2.5], [0, 22, 10, 2, 2.5],
  [-28, -26, 3, 3, 2], [28, 26, 3, 3, 2], [28, -26, 3, 3, 2], [-28, 26, 3, 3, 2],
];
const SPAWNS = [[-35, -35], [35, -35], [-35, 35], [35, 35], [0, -36], [0, 36], [-36, 0], [36, 0]];
const WEAPONS = [
  { name: 'Rifle', dmg: 20, rate: 110, spread: 0.012, pellets: 1, range: 90 },
  { name: 'Pistol', dmg: 28, rate: 280, spread: 0.008, pellets: 1, range: 60 },
];
const levelOf = xp => Math.floor(xp / 500) + 1;

// ---------- Scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8fb8e8);
scene.fog = new THREE.Fog(0x8fb8e8, 40, 110);
const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 200);
camera.rotation.order = 'YXZ';
scene.add(new THREE.HemisphereLight(0xffffff, 0x556655, 1.1));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(30, 50, 20); sun.castShadow = true;
Object.assign(sun.shadow.camera, { left: -50, right: 50, top: 50, bottom: -50, near: 1, far: 140 });
sun.shadow.mapSize.set(2048, 2048);
scene.add(sun);
function resize() { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();
const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardMaterial({ color: 0x5a6b4a }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
scene.add(new THREE.GridHelper(80, 40, 0x445544, 0x445544));
MAP.forEach((b, i) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(b[2], b[4], b[3]), new THREE.MeshStandardMaterial({ color: i === 0 ? 0x6b6b72 : 0x8a6d3b }));
  m.position.set(b[0], b[4] / 2, b[1]); m.castShadow = m.receiveShadow = true; scene.add(m);
});
camera.position.set(0, 25, 45); camera.lookAt(0, 0, 0);

const loader = new GLTFLoader();
const [gltf, rifleG, pistolG] = await Promise.all(['character.glb', 'rifle.gltf', 'pistol.gltf']
  .map(f => loader.loadAsync('public/assets/models/' + f)));
$('loginBtn').disabled = $('registerBtn').disabled = false; $('loginBtn').textContent = 'Log in';

// ---------- Geometry helpers (same math the Node version used) ----------
function rayBox(o, d, b) {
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
function rayPlayer(o, d, p) {
  const ex = o[0] - p.x, ez = o[2] - p.z, a = d[0] * d[0] + d[2] * d[2];
  if (a < 1e-9) return Infinity;
  const b = 2 * (ex * d[0] + ez * d[2]), c = ex * ex + ez * ez - HIT_R * HIT_R, disc = b * b - 4 * a * c;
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
    const nx = Math.max(b[0] - hw, Math.min(b[0] + hw, p.x)), nz = Math.max(b[1] - hd, Math.min(b[1] + hd, p.z));
    const dx = p.x - nx, dz = p.z - nz, d2 = dx * dx + dz * dz;
    if (d2 >= R * R) continue;
    if (d2 > 1e-8) { const d = Math.sqrt(d2); p.x = nx + dx / d * R; p.z = nz + dz / d * R; }
    else {
      const l = p.x - (b[0] - hw), r = b[0] + hw - p.x, f = p.z - (b[1] - hd), k = b[1] + hd - p.z, m = Math.min(l, r, f, k);
      if (m === l) p.x = b[0] - hw - R; else if (m === r) p.x = b[0] + hw + R; else if (m === f) p.z = b[1] - hd - R; else p.z = b[1] + hd + R;
    }
  }
}

// ---------- Entities (me, remote players, bots) ----------
const ents = new Map(), tracers = [];
const me = { id: null, name: '', x: 0, z: 0, hp: 100, weapon: 0, last: 0, respawnAt: 0, state: 0, sk: 0, sd: 0, stats: { kills: 0, deaths: 0, xp: 0 } };
const input = { yaw: 0, pitch: 0, keys: new Set(), shoot: false };
let joined = false, ch = null, online = 'connecting...';

function label(text) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d'); g.font = 'bold 30px sans-serif'; g.textAlign = 'center';
  g.fillStyle = '#000a'; g.fillRect(0, 8, 256, 48); g.fillStyle = '#fff'; g.fillText(text, 128, 44);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
  s.scale.set(1.6, 0.4, 1); s.position.y = 2.2; return s;
}
const hueOf = id => { let h = 0; for (const ch2 of String(id)) h = (h * 31 + ch2.charCodeAt(0)) % 997; return h / 997; };
function makeEnt(id, name, lvl, bot) {
  if (ents.has(id)) return ents.get(id);
  const model = SkeletonUtils.clone(gltf.scene);
  const tint = new THREE.Color().setHSL(bot ? 0.02 : hueOf(id), 0.55, 0.55);
  model.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = true; o.frustumCulled = false;
    o.material = o.material.clone(); o.material.color.multiply(tint);
  });
  const gunPivot = new THREE.Group(); gunPivot.position.set(-0.2, 1.22, 0.35); gunPivot.rotation.y = -Math.PI / 2;
  const guns = [[rifleG, 0.42], [pistolG, 0.5]].map(([g, sc]) => {
    const m = g.scene.clone(true); m.scale.setScalar(sc); m.traverse(o => { if (o.isMesh) o.castShadow = true; }); gunPivot.add(m); return m;
  });
  const group = new THREE.Group(); group.add(model, gunPivot);
  if (id !== me.id) group.add(label(`${name} [${lvl}]`));
  const mixer = new THREE.AnimationMixer(model), actions = {};
  for (const c of gltf.animations) if (CLIPS.includes(c.name)) actions[c.name] = mixer.clipAction(c);
  actions.Death01.setLoop(THREE.LoopOnce, 1); actions.Death01.clampWhenFinished = true;
  actions.Idle_Loop.play();
  scene.add(group);
  const e = { id, name, lvl, bot, group, mixer, actions, guns, gunPivot, x: 0, z: 0, yaw: 0, tx: 0, tz: 0, tyaw: 0,
    hp: 100, state: 0, weapon: 0, k: 0, d: 0, init: !!bot, seen: performance.now(), cur: undefined };
  ents.set(id, e); return e;
}
function removeEnt(id) { const e = ents.get(id); if (e) { scene.remove(e.group); ents.delete(id); } }
function setAnim(e, s) {
  if (e.cur === s) return;
  const next = e.actions[CLIPS[s]], prev = e.actions[CLIPS[e.cur ?? 0]];
  next.reset().fadeIn(0.2).play(); if (prev && prev !== next) prev.fadeOut(0.2);
  e.cur = s;
}

// ---------- HUD / feedback ----------
let ac;
function bang() {
  try {
    ac = ac || new AudioContext();
    const n = ac.sampleRate * 0.07, buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const s = ac.createBufferSource(), g = ac.createGain(); g.gain.value = 0.12; s.buffer = buf; s.connect(g).connect(ac.destination); s.start();
  } catch {}
}
function feed(text) {
  const d = document.createElement('div'); d.textContent = text; $('feed').append(d);
  setTimeout(() => d.remove(), 5000);
  while ($('feed').children.length > 6) $('feed').firstChild.remove();
}
function updateHud() {
  $('hpfill').style.width = me.hp + '%';
  $('hpfill').style.background = me.hp > 50 ? '#3fb950' : me.hp > 25 ? '#d29922' : '#f85149';
  $('dead').style.display = me.hp <= 0 ? 'flex' : 'none';
  $('weapon').innerHTML = `${WEAPONS[me.weapon].name}<small>press 1 / 2 to switch</small>`;
  const s = me.stats; $('info').textContent = `Lv ${levelOf(s.xp)} - XP ${s.xp} - Career K/D ${s.kills}/${s.deaths}`;
  const n = [...ents.values()].filter(e => !e.bot).length;
  $('net').textContent = `${me.name} - ${online} - ${n} player${n === 1 ? '' : 's'} + bots`;
}
function updateBoard() {
  const rows = [{ name: me.name, lvl: levelOf(me.stats.xp), k: me.sk, d: me.sd }, ...[...ents.values()].filter(e => e.id !== me.id)].sort((a, b) => b.k - a.k);
  const t = document.createElement('table'); t.innerHTML = '<tr><th>Player</th><th>Lv</th><th>K</th><th>D</th></tr>';
  for (const p of rows) { const tr = t.insertRow(); [p.name, p.lvl, p.k, p.d].forEach(v => { tr.insertCell().textContent = v; }); }
  $('board').replaceChildren(t);
}
const flash = () => { $('flash').style.opacity = 1; setTimeout(() => $('flash').style.opacity = 0, 120); };
function tracer(a, b) {
  const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...a), new THREE.Vector3(...b)]);
  const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xffe066 })); scene.add(l);
  tracers.push({ l, until: performance.now() + 70 });
}

// ---------- Stats (saved in Supabase through a capped RPC) ----------
function addStats(k, d, x) {
  me.stats.kills += k; me.stats.deaths += d; me.stats.xp += x;
  sb.rpc('add_stats', { k, d, x }).then(r => { if (r.error) console.warn('stats save failed', r.error.message); });
}

// ---------- Combat ----------
function spawnMe() {
  const s = SPAWNS[Math.floor(Math.random() * SPAWNS.length)]; me.x = s[0]; me.z = s[1]; me.hp = 100;
}
function hitMe(dmg, killerId, killerName) {
  if (me.hp <= 0) return;
  me.hp = Math.max(0, me.hp - dmg); flash();
  if (me.hp === 0) {
    me.respawnAt = performance.now() + 3000; me.sd++; addStats(0, 1, 0);
    feed(`${killerName} > ${me.name}`);
    ch?.send({ type: 'broadcast', event: 'kill', payload: { kid: killerId, kn: killerName, vn: me.name } });
    const b = ents.get(killerId); if (b?.bot) b.k++;
  }
}
function fire(now) {
  const W = WEAPONS[me.weapon];
  if (now - me.last < W.rate) return;
  me.last = now;
  const o = [me.x - Math.cos(input.yaw) * SH, EYE, me.z + Math.sin(input.yaw) * SH];
  const targets = [...ents.values()].filter(e => e.id !== me.id && e.hp > 0 && e.init), dmgTo = new Map();
  for (let i = 0; i < W.pellets; i++) {
    const yaw = input.yaw + (Math.random() - 0.5) * 2 * W.spread, pit = input.pitch + (Math.random() - 0.5) * 2 * W.spread;
    const d = [Math.sin(yaw) * Math.cos(pit), Math.sin(pit), Math.cos(yaw) * Math.cos(pit)];
    let tMax = W.range, victim = null;
    for (const b of MAP) tMax = Math.min(tMax, rayBox(o, d, b));
    if (d[1] < 0) tMax = Math.min(tMax, -o[1] / d[1]);
    for (const e of targets) { const t = rayPlayer(o, d, e); if (t < tMax) { tMax = t; victim = e; } }
    if (victim) dmgTo.set(victim, (dmgTo.get(victim) || 0) + W.dmg * (o[1] + d[1] * tMax > 1.45 ? 2 : 1));
    const b = [o[0] + d[0] * tMax, o[1] + d[1] * tMax, o[2] + d[2] * tMax];
    tracer(o, b); bang();
    ch?.send({ type: 'broadcast', event: 'shot', payload: { a: o, b } });
  }
  for (const [v, dmg] of dmgTo) {
    $('cross').classList.add('hit'); setTimeout(() => $('cross').classList.remove('hit'), 120);
    if (v.bot) {
      v.hp = Math.max(0, v.hp - dmg);
      if (v.hp === 0) { v.respawnAt = now + 4000; me.sk++; feed(`${me.name} > ${v.name}`); addStats(1, 0, 50); }
    } else ch?.send({ type: 'broadcast', event: 'hit', payload: { v: v.id, dmg, by: me.id, bn: me.name } });
  }
}

// ---------- Bots (run only in your own browser so you can always play solo) ----------
function spawnBots() {
  ['Bot Alpha', 'Bot Bravo', 'Bot Charlie'].forEach((n, i) => {
    const b = makeEnt('bot' + i, n, 1, true); const s = SPAWNS[(i * 3 + 1) % SPAWNS.length];
    Object.assign(b, { x: s[0], z: s[1], dir: 1, turnAt: 0, nextShot: 0, respawnAt: 0, weapon: 0 });
  });
}
function tickBots(dt, now) {
  for (const b of ents.values()) {
    if (!b.bot) continue;
    if (b.hp <= 0) { if (now >= b.respawnAt) { const s = SPAWNS[Math.floor(Math.random() * SPAWNS.length)]; b.x = s[0]; b.z = s[1]; b.hp = 100; } b.state = 0; continue; }
    const dx = me.x - b.x, dz = me.z - b.z, dist = Math.hypot(dx, dz) || 1, fx = dx / dist, fz = dz / dist;
    b.yaw = Math.atan2(dx, dz);
    if (now > b.turnAt) { b.dir = Math.random() < 0.5 ? -1 : 1; b.turnAt = now + 1500 + Math.random() * 1500; }
    if (me.hp > 0 && dist > 10) { b.x += fx * 3.5 * dt; b.z += fz * 3.5 * dt; b.state = 1; }
    else if (me.hp > 0) { b.x += -fz * b.dir * 2.5 * dt; b.z += fx * b.dir * 2.5 * dt; b.state = 1; }
    else b.state = 0;
    collide(b);
    if (me.hp > 0 && dist < 35 && now > b.nextShot) {
      const o = [b.x, EYE, b.z], d = [fx, 0, fz]; let clear = true;
      for (const m of MAP) if (rayBox(o, d, m) < dist) { clear = false; break; }
      if (clear) {
        b.nextShot = now + 900 + Math.random() * 700;
        tracer([b.x, 1.4, b.z], [me.x, 1.3, me.z]); bang();
        if (Math.random() < 0.35) hitMe(8, b.id, b.name);
      }
    }
  }
}

// ---------- Multiplayer (Supabase Realtime broadcast) ----------
function joinChannel() {
  ch = sb.channel('gmca-arena', { config: { broadcast: { self: false } } });
  const on = (ev, fn) => ch.on('broadcast', { event: ev }, ({ payload }) => { try { fn(payload || {}); } catch (e) { console.warn(e); } });
  on('p', m => {
    if (typeof m.id !== 'string' || m.id === me.id || !isFinite(m.x) || !isFinite(m.z)) return;
    const e = makeEnt(m.id, String(m.n).slice(0, 16), m.lv | 0, false);
    e.tx = m.x; e.tz = m.z; e.tyaw = m.yaw; e.hp = m.hp; e.state = m.st | 0; e.weapon = m.w === 1 ? 1 : 0; e.k = m.k | 0; e.d = m.d | 0; e.seen = performance.now();
    if (!e.init) { e.x = e.tx; e.z = e.tz; e.yaw = e.tyaw; e.init = true; }
  });
  on('shot', m => { if (Array.isArray(m.a) && Array.isArray(m.b)) { tracer(m.a, m.b); bang(); } });
  on('hit', m => { if (m.v === me.id && isFinite(m.dmg)) hitMe(Math.min(60, Math.max(0, m.dmg)), String(m.by), String(m.bn).slice(0, 16)); });
  on('kill', m => {
    feed(`${String(m.kn).slice(0, 16)} > ${String(m.vn).slice(0, 16)}`);
    if (m.kid === me.id) { me.sk++; addStats(1, 0, 100); }
  });
  ch.subscribe(s => { online = s === 'SUBSCRIBED' ? 'online' : s === 'CHANNEL_ERROR' || s === 'TIMED_OUT' ? 'offline (solo + bots)' : 'connecting...'; });
}
setInterval(() => {
  if (!joined || !ch) return;
  ch.send({ type: 'broadcast', event: 'p', payload: { id: me.id, n: me.name, lv: levelOf(me.stats.xp), x: +me.x.toFixed(2), z: +me.z.toFixed(2),
    yaw: +input.yaw.toFixed(3), hp: me.hp, st: me.hp > 0 ? me.state : 0, w: me.weapon, k: me.sk, d: me.sd } });
}, 100);
setInterval(() => {
  if (!joined) return;
  const now = performance.now();
  for (const e of [...ents.values()]) if (!e.bot && e.id !== me.id && now - e.seen > 3500) removeEnt(e.id);
  updateHud();
}, 500);

// ---------- Login / accounts ----------
const err = t => { $('err').textContent = t; };
async function doAuth(kind) {
  err('');
  const id = $('name').value.trim(), pass = $('pass').value;
  if (pass.length < 6) return err('Password must be at least 6 characters');
  let r;
  if (kind === 'register') {
    if (!/^[A-Za-z0-9_]{3,16}$/.test(id)) return err('Pick a username: 3-16 letters, numbers, underscore');
    const mail = $('email').value.trim() || `${id.toLowerCase()}@gmca-game.com`; // no email? use a placeholder
    r = await sb.auth.signUp({ email: mail, password: pass, options: { data: { name: id } } });
    if (!r.error && !r.data.session) return err('Turn OFF "Confirm email" in Supabase (Authentication > Sign In / Providers > Email), then try again.');
  } else {
    // log in with a real email, or with a username (mapped to its placeholder email)
    const mail = id.includes('@') ? id : `${id.toLowerCase()}@gmca-game.com`;
    r = await sb.auth.signInWithPassword({ email: mail, password: pass });
  }
  if (r.error) return err(/already|registered/i.test(r.error.message) ? 'That email or name is already used' : r.error.message);
  start(r.data.user);
}
$('loginBtn').onclick = () => doAuth('login');
$('registerBtn').onclick = () => doAuth('register');
$('pass').addEventListener('keydown', e => { if (e.key === 'Enter') doAuth('login'); });
$('logout').onclick = async () => { await sb.auth.signOut(); location.reload(); };

async function start(user) {
  if (joined) return;
  let { data: prof, error } = await sb.from('profiles').select('*').eq('id', user.id).maybeSingle();
  if (error) return err('Database not set up yet: run supabase-setup.sql in Supabase. (' + error.message + ')');
  if (!prof) {
    const ins = await sb.from('profiles').insert({ id: user.id, name: user.user_metadata?.name || user.email.split('@')[0] }).select().single();
    if (ins.error) return err('Could not create profile: ' + ins.error.message);
    prof = ins.data;
  }
  me.id = user.id; me.name = prof.name; me.stats = { kills: prof.kills, deaths: prof.deaths, xp: prof.xp };
  makeEnt(me.id, me.name, levelOf(prof.xp), false);
  spawnMe(); spawnBots(); joinChannel(); joined = true;
  $('login').style.display = 'none'; $('hud').style.display = 'block'; updateHud();
}
const { data: sess } = await sb.auth.getSession();
if (sess.session) start(sess.session.user);

// ---------- Input ----------
renderer.domElement.addEventListener('click', () => { if (joined) renderer.domElement.requestPointerLock(); });
addEventListener('mousemove', e => {
  if (document.pointerLockElement !== renderer.domElement) return;
  input.yaw -= e.movementX * 0.0025; input.pitch = Math.max(-1.1, Math.min(1.1, input.pitch - e.movementY * 0.0025));
});
addEventListener('mousedown', e => { if (e.button === 0 && document.pointerLockElement) input.shoot = true; });
addEventListener('mouseup', e => { if (e.button === 0) input.shoot = false; });
addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  input.keys.add(e.code);
  if (e.code === 'Tab') { e.preventDefault(); updateBoard(); $('board').style.display = 'block'; }
  if (e.code === 'Digit1') me.weapon = 0; if (e.code === 'Digit2') me.weapon = 1;
});
addEventListener('keyup', e => { input.keys.delete(e.code); if (e.code === 'Tab') $('board').style.display = 'none'; });
addEventListener('blur', () => { input.keys.clear(); input.shoot = false; });

function tickMe(dt, now) {
  if (me.hp <= 0) { me.state = 0; if (now >= me.respawnAt) spawnMe(); return; }
  const k = input.keys;
  let mx = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0), mz = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0);
  const len = Math.hypot(mx, mz); if (len > 1) { mx /= len; mz /= len; }
  const run = k.has('ShiftLeft') || k.has('ShiftRight'), sp = run ? RUN : WALK, y = input.yaw;
  me.x += (Math.sin(y) * mz - Math.cos(y) * mx) * sp * dt; me.z += (Math.cos(y) * mz + Math.sin(y) * mx) * sp * dt;
  collide(me); me.state = len > 0.05 ? (run ? 2 : 1) : 0;
  if (input.shoot) fire(now);
}

// ---------- Render loop ----------
const clock = new THREE.Clock();
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1), now = performance.now(), k = 1 - Math.exp(-12 * dt);
  if (joined) { tickMe(dt, now); tickBots(dt, now); }
  for (const e of ents.values()) {
    if (e.id === me.id) { e.x = me.x; e.z = me.z; e.yaw = input.yaw; e.hp = me.hp; e.state = me.state; e.weapon = me.weapon; }
    else if (!e.bot && e.init) { e.x += (e.tx - e.x) * k; e.z += (e.tz - e.z) * k; e.yaw += wrap(e.tyaw - e.yaw) * k; }
    if (!e.init) continue;
    const dead = e.hp <= 0;
    e.group.position.set(e.x, 0, e.z); e.group.rotation.y = e.yaw;
    e.gunPivot.visible = !dead; e.guns.forEach((g, n) => { g.visible = n === e.weapon; });
    setAnim(e, dead ? 3 : e.state); e.mixer.update(dt);
  }
  for (let i = tracers.length - 1; i >= 0; i--) if (now > tracers[i].until) { scene.remove(tracers[i].l); tracers[i].l.geometry.dispose(); tracers.splice(i, 1); }
  if (joined) {
    const cp = Math.cos(input.pitch), dir = new THREE.Vector3(Math.sin(input.yaw) * cp, Math.sin(input.pitch), Math.cos(input.yaw) * cp);
    const right = new THREE.Vector3(-Math.cos(input.yaw), 0, Math.sin(input.yaw));
    camera.position.set(me.x, 1.6, me.z).addScaledVector(right, 0.45).addScaledVector(dir, -3.2);
    camera.position.y = Math.max(0.3, camera.position.y);
    camera.rotation.set(input.pitch, input.yaw + Math.PI, 0);
  }
  renderer.render(scene, camera);
});
