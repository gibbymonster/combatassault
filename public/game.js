import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const $ = id => document.getElementById(id);
// animation clip per state: 0 idle, 1 walk, 2 run, 3 dead
const CLIPS = ['Idle_Loop', 'Walk_Loop', 'Sprint_Loop', 'Death01'];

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
sun.position.set(30, 50, 20);
sun.castShadow = true;
Object.assign(sun.shadow.camera, { left: -50, right: 50, top: 50, bottom: -50, near: 1, far: 140 });
sun.shadow.mapSize.set(2048, 2048);
scene.add(sun);
function resize() { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();

const loader = new GLTFLoader();
const [gltf, rifleG, pistolG] = await Promise.all(['character.glb', 'rifle.gltf', 'pistol.gltf'].map(f => loader.loadAsync('/assets/models/' + f)));

// ---------- State ----------
let ws, myId = null, half = 40, weaponNames = [], stats = null;
const players = new Map();
const tracers = [];
const input = { yaw: 0, pitch: 0, keys: new Set(), shoot: false, weapon: 0 };
const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardMaterial({ color: 0x5a6b4a }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
scene.add(new THREE.GridHelper(80, 40, 0x445544, 0x445544));

function buildMap(map) {
  map.forEach((b, i) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(b[2], b[4], b[3]), new THREE.MeshStandardMaterial({ color: i === 0 ? 0x6b6b72 : 0x8a6d3b }));
    m.position.set(b[0], b[4] / 2, b[1]); m.castShadow = m.receiveShadow = true; scene.add(m);
  });
}

function label(text) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d'); g.font = 'bold 30px sans-serif'; g.textAlign = 'center';
  g.fillStyle = '#000a'; g.fillRect(0, 8, 256, 48); g.fillStyle = '#fff'; g.fillText(text, 128, 44);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
  s.scale.set(1.6, 0.4, 1); s.position.y = 2.2; return s;
}
function addPlayer(i) {
  if (players.has(i.id)) return;
  const model = SkeletonUtils.clone(gltf.scene);
  const tint = new THREE.Color().setHSL((i.id * 0.17) % 1, 0.55, 0.55); // each player gets their own color
  model.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = true; o.frustumCulled = false;
    o.material = o.material.clone(); o.material.color.multiply(tint);
  });
  // weapon models (barrels point +X in the files, so turn them to face forward)
  const gunPivot = new THREE.Group(); gunPivot.position.set(-0.2, 1.22, 0.35); gunPivot.rotation.y = -Math.PI / 2;
  const guns = [[rifleG, 0.42], [pistolG, 0.5]].map(([g, sc]) => {
    const m = g.scene.clone(true); m.scale.setScalar(sc); m.traverse(o => { if (o.isMesh) o.castShadow = true; });
    gunPivot.add(m); return m;
  });
  const group = new THREE.Group(); group.add(model, gunPivot);
  if (i.id !== myId) group.add(label(`${i.name} [${i.lvl}]`));
  const mixer = new THREE.AnimationMixer(model), actions = {};
  for (const c of gltf.animations) if (CLIPS.includes(c.name)) actions[c.name] = mixer.clipAction(c);
  actions.Death01.setLoop(THREE.LoopOnce, 1); actions.Death01.clampWhenFinished = true;
  actions.Idle_Loop.play();
  scene.add(group);
  players.set(i.id, { ...i, group, model, mixer, actions, guns, gunPivot, state: 0, x: 0, z: 0, yaw: 0, pitch: 0, hp: 100, kills: 0, deaths: 0, weapon: 0, init: false });
}
function removePlayer(id) { const p = players.get(id); if (p) { scene.remove(p.group); players.delete(id); } }
function setAnim(p, s) {
  if (p.cur === s) return;
  const next = p.actions[CLIPS[s]], prev = p.actions[CLIPS[p.cur ?? 0]];
  next.reset().fadeIn(0.2).play(); if (prev && prev !== next) prev.fadeOut(0.2);
  p.cur = s;
}

// ---------- Audio / feedback ----------
let ac;
function bang(heavy) {
  try {
    ac = ac || new AudioContext();
    const n = ac.sampleRate * (heavy ? 0.18 : 0.07), buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const s = ac.createBufferSource(), g = ac.createGain(); g.gain.value = 0.15;
    s.buffer = buf; s.connect(g).connect(ac.destination); s.start();
  } catch {}
}
function feed(text) {
  const d = document.createElement('div'); d.textContent = text; $('feed').append(d);
  setTimeout(() => d.remove(), 5000);
  while ($('feed').children.length > 6) $('feed').firstChild.remove();
}
function updateHud() {
  const me = players.get(myId); if (!me) return;
  $('hpfill').style.width = me.hp + '%';
  $('hpfill').style.background = me.hp > 50 ? '#3fb950' : me.hp > 25 ? '#d29922' : '#f85149';
  $('dead').style.display = me.hp <= 0 ? 'flex' : 'none';
  $('weapon').innerHTML = `${weaponNames[me.weapon] || ''}<small>press 1 / 2 to switch</small>`;
  if (stats) $('info').textContent = `Lv ${stats.lvl} - XP ${stats.xp} - Career K/D ${stats.kills}/${stats.deaths}`;
}
function updateBoard() {
  const rows = [...players.values()].sort((a, b) => b.kills - a.kills);
  const t = document.createElement('table');
  t.innerHTML = '<tr><th>Player</th><th>Lv</th><th>K</th><th>D</th></tr>';
  for (const p of rows) {
    const tr = t.insertRow();
    [p.name, p.lvl, p.kills, p.deaths].forEach(v => { tr.insertCell().textContent = v; });
  }
  $('board').replaceChildren(t);
}

// ---------- Networking ----------
function connect(token) {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => ws.send(JSON.stringify({ t: 'auth', token }));
  ws.onclose = e => {
    $('hud').style.display = 'none';
    if (e.code === 4000) { localStorage.removeItem('gmca_token'); $('login').style.display = 'flex'; return; }
    $('msgP').textContent = e.reason || 'Connection lost.'; $('msg').style.display = 'flex';
    if (document.pointerLockElement) document.exitPointerLock();
  };
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.t === 'welcome') {
      myId = m.id; half = m.half; weaponNames = m.weapons; stats = m.stats; buildMap(m.map);
      m.players.forEach(addPlayer);
      $('login').style.display = 'none'; $('hud').style.display = 'block';
    } else if (m.t === 'join') addPlayer(m.p);
    else if (m.t === 'leave') removePlayer(m.id);
    else if (m.t === 's') {
      for (const a of m.p) {
        const p = players.get(a[0]); if (!p) continue;
        p.tx = a[1]; p.tz = a[2]; p.tyaw = a[3]; p.pitch = a[4];
        p.hp = a[5]; p.state = a[6]; p.weapon = a[7]; p.kills = a[8]; p.deaths = a[9];
        if (!p.init) { p.x = p.tx; p.z = p.tz; p.yaw = p.tyaw; p.init = true; }
      }
      updateHud();
    } else if (m.t === 'shot') {
      const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...m.a), new THREE.Vector3(...m.b)]);
      const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xffe066 })); scene.add(l);
      tracers.push({ l, until: performance.now() + 70 }); bang(false);
    } else if (m.t === 'hit') {
      if (m.by === myId) { $('cross').classList.add('hit'); setTimeout(() => $('cross').classList.remove('hit'), 120); }
      if (m.v === myId) { $('flash').style.opacity = 1; setTimeout(() => $('flash').style.opacity = 0, 120); }
    } else if (m.t === 'kill') feed(`${m.kn}  >  ${m.vn}`);
    else if (m.t === 'stats') { stats = m; updateHud(); }
  };
}

// ---------- Login ----------
async function auth(kind) {
  $('err').textContent = '';
  try {
    const r = await fetch('/api/' + kind, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: $('name').value.trim(), password: $('pass').value }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Request failed');
    localStorage.setItem('gmca_token', j.token); connect(j.token);
  } catch (e) { $('err').textContent = e.message; }
}
$('loginBtn').onclick = () => auth('login');
$('registerBtn').onclick = () => auth('register');
$('pass').addEventListener('keydown', e => { if (e.key === 'Enter') auth('login'); });
const saved = localStorage.getItem('gmca_token');
if (saved) connect(saved);

// ---------- Input ----------
renderer.domElement.addEventListener('click', () => { if (myId) renderer.domElement.requestPointerLock(); });
addEventListener('mousemove', e => {
  if (document.pointerLockElement !== renderer.domElement) return;
  input.yaw -= e.movementX * 0.0025;
  input.pitch = Math.max(-1.1, Math.min(1.1, input.pitch - e.movementY * 0.0025));
});
addEventListener('mousedown', e => { if (e.button === 0 && document.pointerLockElement) input.shoot = true; });
addEventListener('mouseup', e => { if (e.button === 0) input.shoot = false; });
addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  input.keys.add(e.code);
  if (e.code === 'Tab') { e.preventDefault(); updateBoard(); $('board').style.display = 'block'; }
  if ((e.code === 'Digit1' || e.code === 'Digit2') && ws?.readyState === 1) {
    input.weapon = e.code === 'Digit1' ? 0 : 1; ws.send(JSON.stringify({ t: 'w', w: input.weapon }));
  }
});
addEventListener('keyup', e => { input.keys.delete(e.code); if (e.code === 'Tab') $('board').style.display = 'none'; });
addEventListener('blur', () => { input.keys.clear(); input.shoot = false; });
setInterval(() => {
  if (ws?.readyState !== 1 || myId === null) return;
  const k = input.keys;
  ws.send(JSON.stringify({ t: 'in', mx: (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0), mz: (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0),
    run: k.has('ShiftLeft') || k.has('ShiftRight'), sh: input.shoot, yaw: input.yaw, pitch: input.pitch }));
}, 33);

// ---------- Render loop ----------
const clock = new THREE.Clock();
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1), k = 1 - Math.exp(-15 * dt), now = performance.now();
  for (const p of players.values()) {
    if (!p.init) continue;
    p.x += (p.tx - p.x) * k; p.z += (p.tz - p.z) * k;
    p.yaw += wrap(p.tyaw - p.yaw) * k;
    const mine = p.id === myId, dead = p.hp <= 0;
    p.group.position.set(p.x, 0, p.z);
    p.group.rotation.y = mine ? input.yaw : p.yaw;
    p.gunPivot.visible = !dead; p.guns.forEach((g, n) => { g.visible = n === p.weapon; });
    setAnim(p, dead ? 3 : p.state); p.mixer.update(dt);
  }
  for (let i = tracers.length - 1; i >= 0; i--) if (now > tracers[i].until) { scene.remove(tracers[i].l); tracers[i].l.geometry.dispose(); tracers.splice(i, 1); }
  const me = players.get(myId);
  if (me?.init) { // over-the-shoulder camera, aimed along the same line the server uses for bullets
    const cp = Math.cos(input.pitch), dir = new THREE.Vector3(Math.sin(input.yaw) * cp, Math.sin(input.pitch), Math.cos(input.yaw) * cp);
    const right = new THREE.Vector3(-Math.cos(input.yaw), 0, Math.sin(input.yaw));
    camera.position.set(me.x, 1.6, me.z).addScaledVector(right, 0.45).addScaledVector(dir, -3.2);
    camera.position.y = Math.max(0.3, camera.position.y);
    camera.rotation.set(input.pitch, input.yaw + Math.PI, 0);
  } else camera.position.set(0, 25, 45), camera.lookAt(0, 0, 0);
  renderer.render(scene, camera);
});
