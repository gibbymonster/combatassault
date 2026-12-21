// The game: entities, the local player, bots, combat, multiplayer and the one loop that steps them.
// Runs as an attract-mode battle behind the menu until a player deploys.
import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import characterAsset from "@/assets/game/character.glb.asset.json";
import rifleAsset from "@/assets/game/rifle.gltf.asset.json";
import pistolAsset from "@/assets/game/pistol.gltf.asset.json";
import {
  ADS_MOVE, BOT_NAMES, EYE, GRAVITY, GRENADE, HALF, HEADSHOT_MULT, HEALTH_PACK, JUMP, MAP, MAX_GRENADES, MAX_HP,
  NET_TICK, PICKUPS, PICKUP_RESPAWN_MS, REGEN_DELAY, REGEN_RATE, RESPAWN_MS, ROOM_CAP, RUN, SOLIDS, SPAWNS,
  SPAWN_SHIELD_MS, WALK, WEAPONS, WEAPON_LABELS,
} from "./config";
import { blastDamage, collide, groundAt, killBanner, killXp, levelOf, rayPlayer, rayWorld, wrapAngle, type Vec3 } from "./sim";
import { GameAudio, type Sfx } from "./audio";
import { Fx } from "./fx";
import { initialHud, type Hud, type ScoreRow } from "./hud";
import { ArenaNet } from "./net";
import { buildWorld, type World } from "./world";

const CLIPS = ["Idle_Loop", "Jog_Fwd_Loop", "Sprint_Loop", "Death01", "Jump_Loop"] as const; // state 0..4
const SHOT_SFX: Sfx[] = ["rifle", "pistol", "shotgun", "marksman"];
const GUN_SCALES: Array<[number, number, number]> = [[0.42, 0.42, 0.42], [0.5, 0.5, 0.5], [0.34, 0.5, 0.56], [0.6, 0.4, 0.38]];
const CAM_DIST = 3.2;
const CAM_SIDE = 0.55;

type Kind = "me" | "bot" | "remote";
interface BotBrain {
  wx: number; wz: number; strafe: number; thinkAt: number; nextShot: number; respawnAt: number;
  lastX: number; lastZ: number; stuck: number; burst: number;
}
interface Ent {
  id: string; name: string; lvl: number; kind: Kind;
  group: THREE.Group; gunAim: THREE.Group; guns: THREE.Object3D[]; mixer: THREE.AnimationMixer;
  actions: Array<THREE.AnimationAction | undefined>; cur: number;
  x: number; y: number; z: number; yaw: number; pitch: number;
  tx: number; ty: number; tz: number; tyaw: number; tpitch: number;
  hp: number; state: number; weapon: number; k: number; d: number; init: boolean; seen: number;
  brain?: BotBrain;
}
interface Nade { mesh: THREE.Mesh; vx: number; vy: number; vz: number; fuse: number; mine: boolean; active: boolean }
interface Pickup { mesh: THREE.Mesh; x: number; z: number; kind: "health" | "grenade"; backAt: number }

export interface PlayerInfo { id: string; name: string; xp: number; guest: boolean }
export interface EngineOptions {
  container: HTMLElement;
  dmgLayer: HTMLElement;
  minimap: HTMLCanvasElement;
  /** Called when career stats change: kills, deaths, xp, headshots, current streak. */
  onStats(k: number, d: number, x: number, h: number, s: number): void;
}

export class Engine {
  private o: EngineOptions;
  private world!: World;
  private fx!: Fx;
  private audio = new GameAudio();
  private net = new ArenaNet();
  private gltf!: GLTF;
  private gunModels: THREE.Object3D[] = [];
  private ents = new Map<string, Ent>();
  private nades: Nade[] = [];
  private pickups: Pickup[] = [];
  private disposed = false;
  private raf = 0;
  private last = 0;
  private listeners = new Set<() => void>();
  private hud: Hud = initialHud();
  private snap: Hud = this.hud;
  private hudTimer = 0;
  private attractT = 0;
  private uid = 1;

  // local player
  private me: Ent | null = null;
  private info: PlayerInfo | null = null;
  private yaw = 0;
  private pitch = 0;
  private vy = 0;
  private grounded = true;
  private keys = new Set<string>();
  private firing = false;
  private fireLatch = false;
  private ads = false;
  private lastShot = 0;
  private ammo: number[] = WEAPONS.map((w) => w.mag);
  private reloadStart = 0;
  private reloadEnd = 0;
  private grenades = 2;
  private respawnAt = 0;
  private shieldUntil = 0;
  private lastHurt = -1e9;
  private streak = 0;
  private multi = 0;
  private lastKillAt = -1e9;
  private xp = 0;
  private shake = 0;
  private kick = 0;
  private fov = 70;
  private showBoard = false;
  private sens = 1;
  private netAcc = 0;
  private netLast = { x: 0, y: 0, z: 0, yaw: 0, pt: 0, hp: 0, st: 0, w: 0, at: 0 };
  private lastShotSent = 0;
  private roomChecked = false;
  private joinedAt = 0;
  private publicRoom = true;

  private v1 = new THREE.Vector3();
  private v2 = new THREE.Vector3();

  constructor(o: EngineOptions) {
    this.o = o;
  }

  // ---------- public API ----------
  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getHud = (): Hud => this.snap;

  async load(): Promise<void> {
    const loader = new GLTFLoader();
    let extra = 0;
    const [world, gltf, rifle, pistol] = await Promise.all([
      buildWorld(this.o.container, (p) => this.patch({ loadProgress: Math.min(0.99, p) })),
      loader.loadAsync(characterAsset.url).then((g) => (extra++, g)),
      loader.loadAsync(rifleAsset.url).then((g) => (extra++, g)),
      loader.loadAsync(pistolAsset.url).then((g) => (extra++, g)),
    ]);
    if (this.disposed) {
      world.dispose();
      return;
    }
    this.world = world;
    this.gltf = gltf;
    this.gunModels = [rifle.scene, pistol.scene];
    this.fx = new Fx(world.scene);
    this.buildPickups();
    this.buildNades();
    BOT_NAMES.forEach((n, i) => this.spawnBot(i, n));

    window.addEventListener("resize", this.onResize);
    document.addEventListener("pointerlockchange", this.onLock);
    document.addEventListener("mousemove", this.onMouseMove);
    window.addEventListener("mousedown", this.onMouseDown);
    window.addEventListener("mouseup", this.onMouseUp);
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    window.addEventListener("wheel", this.onWheel, { passive: true });
    this.world.renderer.domElement.addEventListener("contextmenu", this.onContext);

    // First frame draws every pooled effect once so its shader is compiled before play.
    this.updateCamera(0.016, performance.now());
    const warmAt = this.v1.set(0, 2, 0);
    this.fx.warm(true, warmAt);
    this.nades.forEach((n) => { n.mesh.visible = true; n.mesh.position.set(0, 2.5, 0); });
    try {
      await world.renderer.compileAsync(world.scene, world.camera);
    } catch {
      /* compileAsync is an optimisation only */
    }
    if (this.disposed) return;
    world.composer.render();
    this.fx.warm(false, warmAt);
    this.nades.forEach((n) => { n.mesh.visible = false; });
    if (import.meta.env.DEV) {
      (window as unknown as { __three: unknown }).__three = { gl: world.renderer, scene: world.scene, camera: world.camera };
    }
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
    requestAnimationFrame(() => {
      this.o.container.dataset["sceneReady"] = "1";
      this.patch({ ready: true, loadProgress: 1 });
    });
  }

  deploy(info: PlayerInfo, room: string | null): void {
    if (!this.world || this.me) return;
    this.audio.unlock();
    this.info = info;
    this.xp = info.xp;
    const me = this.makeEnt(info.id, info.name, levelOf(info.xp), "me");
    this.me = me;
    this.ammo = WEAPONS.map((w) => w.mag);
    this.grenades = 2;
    this.streak = 0;
    this.multi = 0;
    this.spawnMe(performance.now());
    for (const e of this.ents.values()) { e.k = 0; e.d = 0; }
    this.publicRoom = !room;
    this.joinRoom(room ?? "arena-1");
    this.patch({ playing: true, kills: 0, deaths: 0, streak: 0, xp: this.xp, feed: [], banner: null, dead: false });
    this.requestLock();
  }

  /** Back to the menu. */
  leave(): void {
    this.net.leave();
    if (this.me) this.removeEnt(this.me.id);
    for (const e of [...this.ents.values()]) if (e.kind === "remote") this.removeEnt(e.id);
    this.me = null;
    this.info = null;
    this.keys.clear();
    this.firing = false;
    this.ads = false;
    if (document.pointerLockElement) document.exitPointerLock();
    this.patch({ playing: false, locked: false, dead: false, scoped: false, ads: false, board: [] });
  }

  requestLock(): void {
    this.audio.unlock();
    const el = this.world?.renderer.domElement;
    if (!el || document.pointerLockElement === el) return;
    try {
      const p = el.requestPointerLock() as unknown;
      if (p instanceof Promise) p.catch(() => undefined);
    } catch {
      /* the browser refused; the pause screen stays up */
    }
  }

  setSensitivity(v: number): void { this.sens = v; }
  setVolume(v: number): void { this.audio.setVolume(v); }
  /** Keeps the lobby's callsign in sync after a rename. */
  setXp(xp: number): void { if (!this.me) this.xp = xp; }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.net.leave();
    this.audio.dispose();
    window.removeEventListener("resize", this.onResize);
    document.removeEventListener("pointerlockchange", this.onLock);
    document.removeEventListener("mousemove", this.onMouseMove);
    window.removeEventListener("mousedown", this.onMouseDown);
    window.removeEventListener("mouseup", this.onMouseUp);
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    window.removeEventListener("wheel", this.onWheel);
    if (this.world) {
      this.world.renderer.domElement.removeEventListener("contextmenu", this.onContext);
      for (const id of [...this.ents.keys()]) this.removeEnt(id);
      this.fx.dispose();
      this.world.dispose();
    }
    delete this.o.container.dataset["sceneReady"];
    this.listeners.clear();
  }

  // ---------- HUD ----------
  private patch(p: Partial<Hud>): void {
    Object.assign(this.hud, p);
    this.snap = { ...this.hud };
    this.listeners.forEach((fn) => fn());
  }

  private feed(killer: string, victim: string, weapon: number, head: boolean, mine: boolean): void {
    const item = { id: this.uid++, killer, victim, weapon: WEAPON_LABELS[weapon] ?? "RIFLE", head, mine };
    this.patch({ feed: [...this.hud.feed, item].slice(-5) });
    window.setTimeout(() => {
      if (!this.disposed) this.patch({ feed: this.hud.feed.filter((f) => f.id !== item.id) });
    }, 6000);
  }

  private board(): ScoreRow[] {
    const rows: ScoreRow[] = [];
    for (const e of this.ents.values()) {
      rows.push({ id: e.id, name: e.name, lvl: e.kind === "me" ? levelOf(this.xp) : e.lvl, k: e.k, d: e.d, me: e.kind === "me", bot: e.kind === "bot" });
    }
    return rows.sort((a, b) => b.k - a.k || a.d - b.d);
  }

  private dmgNumber(x: number, y: number, z: number, dmg: number, head: boolean): void {
    const cam = this.world.camera;
    const p = this.v2.set(x, y, z).project(cam);
    if (p.z > 1) return;
    const el = document.createElement("span");
    el.className = head ? "dmg-num dmg-head" : "dmg-num";
    el.textContent = String(Math.round(dmg));
    el.style.left = `${(p.x * 0.5 + 0.5) * 100 + (Math.random() - 0.5) * 3}%`;
    el.style.top = `${(-p.y * 0.5 + 0.5) * 100}%`;
    this.o.dmgLayer.append(el);
    window.setTimeout(() => el.remove(), 700);
  }

  private drawMinimap(): void {
    const c = this.o.minimap;
    const g = c.getContext("2d");
    const me = this.me;
    if (!g || !me) return;
    const S = c.width;
    const k = S / (HALF * 2 + 4);
    const px = (x: number) => S / 2 + x * k;
    const pz = (z: number) => S / 2 + z * k;
    g.clearRect(0, 0, S, S);
    g.fillStyle = "rgba(12,15,18,0.72)";
    g.fillRect(0, 0, S, S);
    g.fillStyle = "rgba(190,196,205,0.55)";
    for (const b of MAP) g.fillRect(px(b.x - b.w / 2), pz(b.z - b.d / 2), b.w * k, b.d * k);
    const now = performance.now();
    for (const p of this.pickups) {
      if (now < p.backAt) continue;
      g.fillStyle = p.kind === "health" ? "#4ade80" : "#fb923c";
      g.fillRect(px(p.x) - 2, pz(p.z) - 2, 4, 4);
    }
    for (const e of this.ents.values()) {
      if (e === me || e.hp <= 0 || !e.init) continue;
      g.fillStyle = e.kind === "bot" ? "#f87171" : "#f43f5e";
      g.beginPath();
      g.arc(px(e.x), pz(e.z), e.kind === "bot" ? 2.6 : 3.2, 0, Math.PI * 2);
      g.fill();
    }
    g.save();
    g.translate(px(me.x), pz(me.z));
    g.rotate(-this.yaw);
    g.fillStyle = "#fbbf24";
    g.beginPath();
    g.moveTo(0, 7); g.lineTo(4.5, -5); g.lineTo(0, -2.5); g.lineTo(-4.5, -5);
    g.closePath();
    g.fill();
    g.restore();
  }

  // ---------- entities ----------
  private label(text: string, color: string): THREE.Sprite {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 64;
    const g = c.getContext("2d");
    if (g) {
      g.font = "bold 28px sans-serif";
      g.textAlign = "center";
      g.fillStyle = "rgba(0,0,0,0.6)";
      g.fillRect(0, 10, 256, 44);
      g.fillStyle = color;
      g.fillText(text, 128, 42);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, fog: false }));
    s.scale.set(1.6, 0.4, 1);
    s.position.y = 2.2;
    return s;
  }

  private makeEnt(id: string, name: string, lvl: number, kind: Kind): Ent {
    const have = this.ents.get(id);
    if (have) return have;
    const model = SkeletonUtils.clone(this.gltf.scene);
    let h = 0;
    for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 997;
    const tint = new THREE.Color().setHSL(kind === "bot" ? 0.0 + (h % 60) / 1000 : kind === "me" ? 0.11 : 0.5 + (h / 997) * 0.3, 0.55, 0.6);
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      m.frustumCulled = false;
      const mat = (m.material as THREE.MeshStandardMaterial).clone();
      mat.color.multiply(tint);
      m.material = mat;
    });
    const gunAim = new THREE.Group();
    gunAim.position.set(-0.2, 1.22, 0.1);
    const pivot = new THREE.Group();
    pivot.position.set(0, 0, 0.25);
    pivot.rotation.y = -Math.PI / 2;
    gunAim.add(pivot);
    const guns = WEAPONS.map((w, i) => {
      const src = this.gunModels[w.model] ?? this.gunModels[0];
      const g = (src as THREE.Object3D).clone(true);
      const s = GUN_SCALES[i] ?? [0.42, 0.42, 0.42];
      g.scale.set(s[0], s[1], s[2]);
      g.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
      g.visible = i === 0;
      pivot.add(g);
      return g;
    });
    const group = new THREE.Group();
    group.add(model, gunAim);
    if (kind !== "me") group.add(this.label(`${name}  LV ${lvl}`, kind === "bot" ? "#fca5a5" : "#ffffff"));
    const mixer = new THREE.AnimationMixer(model);
    const actions = CLIPS.map((n) => {
      const clip = this.gltf.animations.find((c) => c.name === n);
      return clip ? mixer.clipAction(clip) : undefined;
    });
    const death = actions[3];
    if (death) {
      death.setLoop(THREE.LoopOnce, 1);
      death.clampWhenFinished = true;
    }
    actions[0]?.play();
    group.visible = false;
    this.world.scene.add(group);
    const e: Ent = {
      id, name, lvl, kind, group, gunAim, guns, mixer, actions, cur: 0,
      x: 0, y: 0, z: 0, yaw: 0, pitch: 0, tx: 0, ty: 0, tz: 0, tyaw: 0, tpitch: 0,
      hp: MAX_HP, state: 0, weapon: 0, k: 0, d: 0, init: kind !== "remote", seen: performance.now(),
    };
    this.ents.set(id, e);
    return e;
  }

  private removeEnt(id: string): void {
    const e = this.ents.get(id);
    if (!e) return;
    this.world.scene.remove(e.group);
    e.mixer.stopAllAction();
    e.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && e.group.children[0] && m.material && !Array.isArray(m.material) && (m as unknown as THREE.SkinnedMesh).isSkinnedMesh) m.material.dispose();
      const s = o as THREE.Sprite;
      if (s.isSprite) {
        s.material.map?.dispose();
        s.material.dispose();
      }
    });
    this.ents.delete(id);
  }

  private setAnim(e: Ent, s: number): void {
    if (e.cur === s) return;
    const next = e.actions[s] ?? e.actions[0];
    const prev = e.actions[e.cur];
    if (next) next.reset().fadeIn(0.15).play();
    if (prev && prev !== next) prev.fadeOut(0.15);
    e.cur = s;
  }

  private randomSpawn(avoid: boolean): readonly [number, number] {
    let best: readonly [number, number] = SPAWNS[0] ?? [0, -39];
    let bestScore = -1;
    for (let i = 0; i < 6; i++) {
      const s = SPAWNS[Math.floor(Math.random() * SPAWNS.length)];
      if (!s) continue;
      if (!avoid) return s;
      let near = 1e9;
      for (const e of this.ents.values()) if (e.hp > 0 && e.init) near = Math.min(near, Math.hypot(e.x - s[0], e.z - s[1]));
      if (near > bestScore) { bestScore = near; best = s; }
    }
    return best;
  }

  // ---------- pickups & grenades ----------
  private buildPickups(): void {
    const geo = new THREE.BoxGeometry(0.6, 0.6, 0.6);
    for (const p of PICKUPS) {
      const mat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.4 });
      if (p.kind === "health") mat.emissive.setRGB(0.1, 2.2, 0.5);
      else mat.emissive.setRGB(2.4, 0.9, 0.1);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(p.x, 0.8, p.z);
      mesh.castShadow = true;
      this.world.scene.add(mesh);
      this.pickups.push({ mesh, x: p.x, z: p.z, kind: p.kind, backAt: 0 });
    }
  }

  private buildNades(): void {
    const geo = new THREE.SphereGeometry(0.13, 10, 8);
    const mat = new THREE.MeshStandardMaterial({ color: 0x2d3a22, roughness: 0.5, emissive: 0xff3300, emissiveIntensity: 0.6 });
    for (let i = 0; i < 6; i++) {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.visible = false;
      this.world.scene.add(mesh);
      this.nades.push({ mesh, vx: 0, vy: 0, vz: 0, fuse: 0, mine: false, active: false });
    }
  }

  private launchNade(p: Vec3, v: Vec3, mine: boolean): void {
    const n = this.nades.find((x) => !x.active);
    if (!n) return;
    n.mesh.position.set(p[0], p[1], p[2]);
    n.vx = v[0]; n.vy = v[1]; n.vz = v[2];
    n.fuse = GRENADE.fuse;
    n.mine = mine;
    n.active = true;
    n.mesh.visible = true;
  }

  private tickNades(dt: number, now: number): void {
    for (const n of this.nades) {
      if (!n.active) continue;
      const p = n.mesh.position;
      n.vy -= GRAVITY * dt;
      const o: Vec3 = [p.x, p.y, p.z];
      const sp = Math.hypot(n.vx, n.vy, n.vz) || 1;
      const d: Vec3 = [n.vx / sp, n.vy / sp, n.vz / sp];
      const step = sp * dt;
      let hitWall = false;
      for (const b of SOLIDS) {
        const dx = Math.abs(p.x - b.x) - b.w / 2;
        const dz = Math.abs(p.z - b.z) - b.d / 2;
        if (dx > step + 0.3 || dz > step + 0.3) continue;
        if (rayWorld(o, d, [b], step + 0.15) < step + 0.15 && p.y < b.h + 0.1) { hitWall = true; break; }
      }
      if (hitWall) {
        n.vx *= -GRENADE.bounce;
        n.vz *= -GRENADE.bounce;
        n.vy *= 0.6;
      } else {
        p.x += n.vx * dt;
        p.z += n.vz * dt;
      }
      p.y += n.vy * dt;
      if (p.y < 0.13) {
        p.y = 0.13;
        n.vy = Math.abs(n.vy) * GRENADE.bounce;
        n.vx *= 0.7;
        n.vz *= 0.7;
      }
      n.fuse -= dt;
      if (n.fuse > 0) continue;
      n.active = false;
      n.mesh.visible = false;
      this.fx.explode(p.x, p.y, p.z, GRENADE.radius);
      const me = this.me;
      const dist = me ? Math.hypot(me.x - p.x, me.z - p.z) : Math.hypot(this.world.camera.position.x - p.x, this.world.camera.position.z - p.z);
      this.audio.play("explosion", dist);
      if (me && dist < 18) this.shake = Math.max(this.shake, 0.5 * (1 - dist / 18));
      if (!n.mine || !me) continue;
      for (const e of [...this.ents.values()]) {
        if (e.hp <= 0 || !e.init) continue;
        const dmg = blastDamage(Math.hypot(e.x - p.x, e.y + 0.9 - p.y, e.z - p.z), GRENADE.radius, GRENADE.dmg);
        if (dmg <= 0) continue;
        if (e === me) this.hurtMe(Math.round(dmg * 0.6), me.id, me.name, 4, false, p.x, p.z, now);
        else this.damage(e, dmg, false, 4, now);
      }
    }
  }

  private tickPickups(dt: number, now: number): void {
    const me = this.me;
    for (const p of this.pickups) {
      const up = now >= p.backAt;
      p.mesh.visible = up;
      if (!up) continue;
      p.mesh.rotation.y += dt * 1.8;
      p.mesh.position.y = 0.8 + Math.sin(now / 400 + p.x) * 0.12;
      if (!me || me.hp <= 0 || me.y > 1 || Math.hypot(me.x - p.x, me.z - p.z) > 1.1) continue;
      if (p.kind === "health") {
        if (me.hp >= MAX_HP) continue;
        me.hp = Math.min(MAX_HP, me.hp + HEALTH_PACK);
      } else {
        if (this.grenades >= MAX_GRENADES) continue;
        this.grenades = Math.min(MAX_GRENADES, this.grenades + 2);
      }
      p.backAt = now + PICKUP_RESPAWN_MS;
      this.audio.play("pickup");
    }
  }

  // ---------- combat ----------
  private muzzleOf(e: Ent): Vec3 {
    return [e.x + Math.sin(e.yaw) * 0.7 + Math.cos(e.yaw) * 0.2, e.y + 1.3, e.z + Math.cos(e.yaw) * 0.7 - Math.sin(e.yaw) * 0.2];
  }

  /** Damage dealt by the local player to a bot or a remote player. */
  private damage(v: Ent, dmg: number, head: boolean, weapon: number, now: number): void {
    const me = this.me;
    if (!me) return;
    this.dmgNumber(v.x, v.y + 1.9, v.z, dmg, head);
    this.audio.play(head ? "headshot" : "hit");
    let kill = false;
    if (v.kind === "bot") {
      v.hp = Math.max(0, v.hp - dmg);
      if (v.hp === 0) {
        kill = true;
        this.killBot(v, now);
        this.myKill(v.name, true, head, weapon, now);
      }
    } else {
      this.net.send("hit", { v: v.id, dmg: Math.round(dmg), by: me.id, bn: me.name, hs: head, w: weapon });
    }
    this.patch({ hitAt: now, hitHead: head, hitKill: kill });
  }

  private killBot(b: Ent, now: number): void {
    b.hp = 0;
    b.d++;
    if (b.brain) b.brain.respawnAt = now + 4000;
  }

  private myKill(victim: string, bot: boolean, head: boolean, weapon: number, now: number): void {
    const me = this.me;
    if (!me) return;
    me.k++;
    this.streak++;
    this.multi = now - this.lastKillAt < 3500 ? this.multi + 1 : 1;
    this.lastKillAt = now;
    const gain = killXp(bot, head, this.streak);
    const before = levelOf(this.xp);
    this.xp += gain;
    this.o.onStats(1, 0, gain, head ? 1 : 0, this.streak);
    this.feed(me.name, victim, weapon, head, true);
    this.audio.play("kill");
    const text = killBanner(this.streak, this.multi);
    const leveled = levelOf(this.xp) > before;
    if (leveled) this.audio.play("levelup");
    else if (text) this.audio.play("banner");
    this.patch({
      kills: me.k, streak: this.streak, xp: this.xp,
      xpGain: { id: this.uid++, amount: gain, label: head ? "HEADSHOT" : bot ? "ELIMINATED" : "PLAYER DOWN" },
      ...(leveled
        ? { banner: { id: this.uid++, text: "LEVEL UP", sub: `You reached level ${levelOf(this.xp)}` } }
        : text ? { banner: { id: this.uid++, text, sub: `${this.streak} kill streak` } } : {}),
    });
  }

  private hurtMe(dmg: number, killerId: string, killerName: string, weapon: number, head: boolean, fromX: number, fromZ: number, now: number): void {
    const me = this.me;
    if (!me || me.hp <= 0 || now < this.shieldUntil) return;
    me.hp = Math.max(0, me.hp - dmg);
    this.lastHurt = now;
    this.shake = Math.max(this.shake, 0.18);
    const ang = wrapAngle(Math.atan2(fromX - me.x, fromZ - me.z) - this.yaw);
    this.audio.play("hurt");
    if (me.hp > 0) {
      this.patch({ hp: me.hp, hurtAt: now, hurtAngle: ang });
      return;
    }
    me.d++;
    this.streak = 0;
    this.multi = 0;
    this.respawnAt = now + RESPAWN_MS;
    this.ads = false;
    this.reloadEnd = 0;
    this.audio.play("death");
    this.o.onStats(0, 1, 0, 0, 0);
    const self = killerId === me.id;
    this.feed(self ? me.name : killerName, me.name, weapon, head, false);
    if (!self) this.net.send("kill", { kid: killerId, kn: killerName, vn: me.name, w: weapon, hs: head });
    const killer = this.ents.get(killerId);
    if (killer && killer.kind === "bot") killer.k++;
    this.patch({ hp: 0, dead: true, deaths: me.d, streak: 0, killedBy: self ? "yourself" : killerName, hurtAt: now, hurtAngle: ang, scoped: false, ads: false });
  }

  private spawnMe(now: number): void {
    const me = this.me;
    if (!me) return;
    const s = this.randomSpawn(true);
    me.x = s[0]; me.z = s[1]; me.y = 0; me.hp = MAX_HP;
    this.vy = 0;
    this.yaw = Math.atan2(-s[0], -s[1]);
    this.pitch = 0;
    this.shieldUntil = now + SPAWN_SHIELD_MS;
    this.ammo = WEAPONS.map((w) => w.mag);
    this.reloadEnd = 0;
    this.grenades = Math.max(this.grenades, 2);
    this.patch({ hp: MAX_HP, dead: false });
  }

  private reload(now: number): void {
    const me = this.me;
    if (!me || me.hp <= 0 || this.reloadEnd > now) return;
    const W = WEAPONS[me.weapon];
    if (!W || (this.ammo[me.weapon] ?? 0) >= W.mag) return;
    this.reloadStart = now;
    this.reloadEnd = now + W.reload;
    this.ads = false;
    this.audio.play("reload");
  }

  private switchWeapon(i: number): void {
    const me = this.me;
    if (!me || me.hp <= 0 || i === me.weapon || !WEAPONS[i]) return;
    me.weapon = i;
    this.reloadEnd = 0;
    this.lastShot = performance.now() - 150;
    this.audio.play("empty");
  }

  private throwNade(): void {
    const me = this.me;
    if (!me || me.hp <= 0 || this.grenades <= 0) return;
    this.grenades--;
    const cp = Math.cos(this.pitch + 0.18);
    const v: Vec3 = [Math.sin(this.yaw) * cp * GRENADE.speed, Math.sin(this.pitch + 0.18) * GRENADE.speed, Math.cos(this.yaw) * cp * GRENADE.speed];
    const p: Vec3 = [me.x + Math.sin(this.yaw) * 0.6, me.y + 1.5, me.z + Math.cos(this.yaw) * 0.6];
    this.launchNade(p, v, true);
    this.audio.play("throw");
    this.net.send("nade", { id: me.id, p: p.map((n) => +n.toFixed(2)), v: v.map((n) => +n.toFixed(2)) });
  }

  private fire(now: number): void {
    const me = this.me;
    if (!me) return;
    const W = WEAPONS[me.weapon];
    if (!W || now - this.lastShot < W.rate || this.reloadEnd > now) return;
    if (!W.auto && this.fireLatch) return;
    this.fireLatch = true;
    if ((this.ammo[me.weapon] ?? 0) <= 0) {
      this.lastShot = now;
      this.audio.play("empty");
      this.reload(now);
      return;
    }
    this.lastShot = now;
    this.ammo[me.weapon] = (this.ammo[me.weapon] ?? 1) - 1;
    const cam = this.world.camera;
    const o: Vec3 = [cam.position.x, cam.position.y, cam.position.z];
    const camDist = Math.hypot(cam.position.x - me.x, cam.position.z - me.z);
    const moving = me.state === 1 || me.state === 2;
    const spread = (this.ads ? W.adsSpread : W.spread) * (this.grounded ? (moving ? 1.5 : 1) : 2.2);
    const muzzle = this.muzzleOf(me);
    const dmgTo = new Map<Ent, { dmg: number; head: boolean }>();
    for (let i = 0; i < W.pellets; i++) {
      const yaw = this.yaw + (Math.random() - 0.5) * 2 * spread;
      const pit = this.pitch + (Math.random() - 0.5) * 2 * spread;
      const d: Vec3 = [Math.sin(yaw) * Math.cos(pit), Math.sin(pit), Math.cos(yaw) * Math.cos(pit)];
      let tMax = rayWorld(o, d, SOLIDS, W.range + camDist);
      let victim: Ent | null = null;
      let head = false;
      for (const e of this.ents.values()) {
        if (e === me || e.hp <= 0 || !e.init) continue;
        const h = rayPlayer(o, d, e);
        if (h && h.t < tMax && h.t > camDist * 0.5) { tMax = h.t; victim = e; head = h.head; }
      }
      const end: Vec3 = [o[0] + d[0] * tMax, o[1] + d[1] * tMax, o[2] + d[2] * tMax];
      if (victim) {
        const prev = dmgTo.get(victim);
        const dmg = W.dmg * (head ? HEADSHOT_MULT : 1);
        dmgTo.set(victim, { dmg: (prev?.dmg ?? 0) + dmg, head: head || (prev?.head ?? false) });
        this.fx.sparksAt(end[0], end[1], end[2], 3, 3);
      } else if (tMax < W.range + camDist - 0.01) {
        this.fx.sparksAt(end[0], end[1], end[2], 5, 4);
      }
      this.fx.tracer(muzzle, end);
      if (i === 0 && now - this.lastShotSent > 140) {
        this.lastShotSent = now;
        this.net.send("shot", { a: muzzle.map((n) => +n.toFixed(1)), b: end.map((n) => +n.toFixed(1)), w: me.weapon });
      }
    }
    this.fx.muzzle(muzzle[0], muzzle[1], muzzle[2]);
    this.audio.play(SHOT_SFX[me.weapon] ?? "rifle");
    this.kick += W.recoil;
    this.pitch = Math.min(1.2, this.pitch + W.recoil * 0.35);
    this.yaw += (Math.random() - 0.5) * W.recoil * 0.5;
    this.shake = Math.max(this.shake, W.recoil * 1.6);
    for (const [v, h] of dmgTo) this.damage(v, h.dmg, h.head, me.weapon, now);
    if ((this.ammo[me.weapon] ?? 0) <= 0) this.reload(now);
  }

  // ---------- bots ----------
  private spawnBot(i: number, name: string): void {
    const b = this.makeEnt(`bot${i}`, name, 1 + ((i * 3) % 7), "bot");
    const s = SPAWNS[(i * 5 + 1) % SPAWNS.length] ?? [0, 0];
    b.x = s[0]; b.z = s[1];
    b.weapon = i % 2 === 0 ? 0 : i % 3 === 0 ? 2 : 1;
    b.brain = { wx: 0, wz: 0, strafe: 1, thinkAt: 0, nextShot: 1500 + i * 300, respawnAt: 0, lastX: b.x, lastZ: b.z, stuck: 0, burst: 0 };
  }

  private losClear(ax: number, az: number, bx: number, bz: number): boolean {
    const dx = bx - ax;
    const dz = bz - az;
    const dist = Math.hypot(dx, dz) || 1;
    return rayWorld([ax, EYE, az], [dx / dist, 0, dz / dist], MAP, dist) >= dist - 0.01;
  }

  private tickBots(dt: number, now: number): void {
    const me = this.me;
    for (const b of this.ents.values()) {
      const br = b.brain;
      if (!br) continue;
      if (b.hp <= 0) {
        b.state = 3;
        if (now >= br.respawnAt) {
          const s = this.randomSpawn(true);
          b.x = s[0]; b.z = s[1]; b.hp = MAX_HP; b.state = 0;
          br.thinkAt = 0;
        }
        continue;
      }
      // pick the nearest visible enemy: the local player first, then other bots
      let target: Ent | null = null;
      let best = 60;
      for (const e of this.ents.values()) {
        if (e === b || e.hp <= 0 || e.kind === "remote") continue;
        if (e.kind === "me" && now < this.shieldUntil) continue;
        const dist = Math.hypot(e.x - b.x, e.z - b.z) * (e.kind === "me" ? 0.75 : 1);
        if (dist < best && this.losClear(b.x, b.z, e.x, e.z)) { best = dist; target = e; }
      }
      let mvx = 0;
      let mvz = 0;
      let speed = 3.6;
      if (now > br.thinkAt) {
        br.thinkAt = now + 1200 + Math.random() * 1800;
        br.strafe = Math.random() < 0.5 ? -1 : 1;
        if (!target) {
          const hunt = me && me.hp > 0 && Math.random() < 0.6;
          br.wx = hunt && me ? me.x + (Math.random() - 0.5) * 16 : (Math.random() - 0.5) * 2 * (HALF - 6);
          br.wz = hunt && me ? me.z + (Math.random() - 0.5) * 16 : (Math.random() - 0.5) * 2 * (HALF - 6);
        }
      }
      if (target) {
        const dx = target.x - b.x;
        const dz = target.z - b.z;
        const dist = Math.hypot(dx, dz) || 1;
        const fx = dx / dist;
        const fz = dz / dist;
        b.yaw += wrapAngle(Math.atan2(dx, dz) - b.yaw) * (1 - Math.exp(-9 * dt));
        b.pitch = Math.atan2(target.y - b.y, dist);
        if (dist > 16) { mvx = fx; mvz = fz; }
        else if (dist < 7) { mvx = -fx * 0.6 - fz * br.strafe; mvz = -fz * 0.6 + fx * br.strafe; speed = 3; }
        else { mvx = -fz * br.strafe; mvz = fx * br.strafe; speed = 2.8; }
        if (now > br.nextShot) {
          const shotgun = b.weapon === 2;
          br.burst = br.burst > 0 ? br.burst - 1 : shotgun ? 0 : 2 + Math.floor(Math.random() * 3);
          br.nextShot = now + (br.burst > 0 ? 130 : 700 + Math.random() * 900);
          const vsMe = target.kind === "me";
          const chance = Math.max(0.12, Math.min(0.5, 0.55 - dist * 0.011)) * (vsMe ? 1 : 0.8);
          const hit = Math.random() < chance;
          const m = this.muzzleOf(b);
          const miss = hit ? 0 : 0.5 + Math.random() * 1.2;
          const sgn = Math.random() < 0.5 ? -1 : 1;
          const end: Vec3 = [target.x - fz * miss * sgn + fx * (hit ? 0 : 6), target.y + 1.1 + (hit ? 0 : (Math.random() - 0.3) * 1.2), target.z + fx * miss * sgn + fz * (hit ? 0 : 6)];
          this.fx.tracer(m, end);
          this.fx.muzzle(m[0], m[1], m[2]);
          const listener = me ?? null;
          const ld = listener ? Math.hypot(b.x - listener.x, b.z - listener.z) : Math.hypot(b.x - this.world.camera.position.x, b.z - this.world.camera.position.z) + 10;
          this.audio.play(SHOT_SFX[b.weapon] ?? "rifle", ld);
          if (hit) {
            const dmg = shotgun ? (dist < 12 ? 26 : 10) : b.weapon === 1 ? 13 : 9;
            if (vsMe) this.hurtMe(dmg, b.id, b.name, b.weapon, false, b.x, b.z, now);
            else {
              target.hp = Math.max(0, target.hp - dmg * 1.6);
              if (target.hp === 0) {
                this.killBot(target, now);
                b.k++;
                if (!me || Math.hypot(target.x - me.x, target.z - me.z) < 45) this.feed(b.name, target.name, b.weapon, false, false);
              }
            }
          }
        }
      } else {
        const dx = br.wx - b.x;
        const dz = br.wz - b.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 1.5) {
          mvx = dx / dist;
          mvz = dz / dist;
          b.yaw += wrapAngle(Math.atan2(dx, dz) - b.yaw) * (1 - Math.exp(-6 * dt));
          speed = 4.4;
        } else br.thinkAt = 0;
        b.pitch *= 0.9;
      }
      const ml = Math.hypot(mvx, mvz);
      if (ml > 0.01) {
        b.x += (mvx / ml) * speed * dt;
        b.z += (mvz / ml) * speed * dt;
        collide(b, MAP);
        b.state = speed > 4 ? 2 : 1;
        const moved = Math.hypot(b.x - br.lastX, b.z - br.lastZ);
        br.stuck = moved < speed * dt * 0.35 ? br.stuck + dt : 0;
        if (br.stuck > 0.5) {
          br.stuck = 0;
          br.strafe *= -1;
          br.wx = b.x + (Math.random() - 0.5) * 24;
          br.wz = b.z + (Math.random() - 0.5) * 24;
          br.thinkAt = now + 1500;
        }
      } else b.state = 0;
      br.lastX = b.x;
      br.lastZ = b.z;
    }
  }

  // ---------- multiplayer ----------
  private joinRoom(room: string): void {
    this.roomChecked = false;
    this.joinedAt = performance.now();
    this.patch({ room });
    this.net.join(room, {
      onStatus: (s) => this.patch({ online: s }),
      onState: (m) => {
        const me = this.me;
        if (!me || m.id === me.id) return;
        const e = this.makeEnt(m.id, m.n || "Player", m.lv, "remote");
        e.tx = m.x; e.ty = m.y; e.tz = m.z; e.tyaw = m.yaw; e.tpitch = m.pt;
        e.hp = m.hp; e.state = Math.max(0, Math.min(4, m.st)); e.weapon = WEAPONS[m.w] ? m.w : 0;
        e.k = m.k; e.d = m.d; e.seen = performance.now();
        if (!e.init || Math.hypot(e.tx - e.x, e.tz - e.z) > 8) { e.x = e.tx; e.y = e.ty; e.z = e.tz; e.yaw = e.tyaw; e.init = true; }
      },
      onShot: (m) => {
        this.fx.tracer(m.a, m.b);
        this.fx.muzzle(m.a[0], m.a[1], m.a[2]);
        const me = this.me;
        this.audio.play(SHOT_SFX[m.w] ?? "rifle", me ? Math.hypot(m.a[0] - me.x, m.a[2] - me.z) : 30);
      },
      onHit: (m) => {
        const me = this.me;
        if (!me || m.v !== me.id) return;
        const from = this.ents.get(m.by);
        this.hurtMe(Math.min(160, Math.max(0, m.dmg)), m.by, m.bn || "Player", m.w, m.hs, from?.x ?? me.x, from?.z ?? me.z, performance.now());
      },
      onKill: (m) => {
        const me = this.me;
        if (me && m.kid === me.id) this.myKill(m.vn, false, m.hs, m.w, performance.now());
        else this.feed(m.kn, m.vn, m.w, m.hs, false);
      },
      onNade: (m) => this.launchNade(m.p, m.v, false),
    });
  }

  private tickNet(dt: number, now: number): void {
    const me = this.me;
    if (!me) return;
    let remotes = 0;
    for (const e of [...this.ents.values()]) {
      if (e.kind !== "remote") continue;
      if (now - e.seen > 4000) this.removeEnt(e.id);
      else remotes++;
    }
    // A full public arena sends late joiners to the next one.
    if (!this.roomChecked && now - this.joinedAt > 2500) {
      this.roomChecked = true;
      const m = /^arena-(\d)$/.exec(this.net.room);
      if (this.publicRoom && m && remotes >= ROOM_CAP - 1 && Number(m[1]) < 6) {
        for (const e of [...this.ents.values()]) if (e.kind === "remote") this.removeEnt(e.id);
        this.joinRoom(`arena-${Number(m[1]) + 1}`);
        return;
      }
    }
    this.netAcc += dt;
    if (this.netAcc < NET_TICK) return;
    this.netAcc = 0;
    const st = me.hp > 0 ? me.state : 3;
    const s = { x: +me.x.toFixed(2), y: +me.y.toFixed(2), z: +me.z.toFixed(2), yaw: +this.yaw.toFixed(2), pt: +this.pitch.toFixed(2), hp: Math.round(me.hp), st, w: me.weapon };
    const l = this.netLast;
    const changed = s.x !== l.x || s.y !== l.y || s.z !== l.z || s.yaw !== l.yaw || s.pt !== l.pt || s.hp !== l.hp || s.st !== l.st || s.w !== l.w;
    if (!changed && now - l.at < 1000) return;
    this.netLast = { ...s, at: now };
    this.net.send("p", { id: me.id, n: me.name, lv: levelOf(this.xp), ...s, k: me.k, d: me.d });
  }

  // ---------- local player ----------
  private tickMe(dt: number, now: number): void {
    const me = this.me;
    if (!me) return;
    if (me.hp <= 0) {
      me.state = 3;
      if (now >= this.respawnAt) this.spawnMe(now);
      return;
    }
    const k = this.keys;
    let mx = (k.has("KeyD") ? 1 : 0) - (k.has("KeyA") ? 1 : 0);
    let mz = (k.has("KeyW") ? 1 : 0) - (k.has("KeyS") ? 1 : 0);
    const len = Math.hypot(mx, mz);
    if (len > 1) { mx /= len; mz /= len; }
    const run = (k.has("ShiftLeft") || k.has("ShiftRight")) && mz > 0 && !this.ads;
    const sp = this.ads ? ADS_MOVE : run ? RUN : WALK;
    const y = this.yaw;
    me.x += (Math.sin(y) * mz - Math.cos(y) * mx) * sp * dt;
    me.z += (Math.cos(y) * mz + Math.sin(y) * mx) * sp * dt;
    collide(me, MAP);
    const ground = groundAt(me.x, me.z, me.y, MAP);
    if (this.grounded && k.has("Space")) {
      this.vy = JUMP;
      this.grounded = false;
      this.audio.play("jump");
    }
    if (!this.grounded || me.y > ground + 0.001) {
      this.vy -= GRAVITY * dt;
      me.y += this.vy * dt;
      if (me.y <= ground) {
        if (this.vy < -6) { this.audio.play("land"); this.shake = Math.max(this.shake, 0.08); }
        me.y = ground;
        this.vy = 0;
        this.grounded = true;
      } else this.grounded = false;
    } else {
      me.y = ground;
      this.grounded = true;
    }
    me.state = !this.grounded ? 4 : len > 0.05 ? (run ? 2 : 1) : 0;
    if (this.reloadEnd && now >= this.reloadEnd) {
      const W = WEAPONS[me.weapon];
      if (W) this.ammo[me.weapon] = W.mag;
      this.reloadEnd = 0;
    }
    if (this.firing && this.hud.locked) this.fire(now);
    if (me.hp < MAX_HP && now - this.lastHurt > REGEN_DELAY * 1000) me.hp = Math.min(MAX_HP, me.hp + REGEN_RATE * dt);
  }

  private updateCamera(dt: number, now: number): void {
    const cam = this.world.camera;
    const me = this.me;
    if (!me) {
      this.attractT += dt * 0.06;
      const r = 36;
      cam.position.set(Math.sin(this.attractT) * r, 11 + Math.sin(this.attractT * 1.7) * 2, Math.cos(this.attractT) * r);
      cam.lookAt(0, 1.5, 0);
      this.fov += (58 - this.fov) * (1 - Math.exp(-6 * dt));
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
      this.world.focus(0, 0);
      return;
    }
    const W = WEAPONS[me.weapon];
    const scoped = this.ads && me.weapon === 3 && me.hp > 0;
    const run = me.state === 2;
    const targetFov = this.ads && W ? W.adsFov : run ? 78 : 70;
    this.fov += (targetFov - this.fov) * (1 - Math.exp(-14 * dt));
    cam.fov = this.fov;
    cam.updateProjectionMatrix();
    this.kick *= Math.exp(-10 * dt);
    this.shake *= Math.exp(-9 * dt);
    const pitch = this.pitch + this.kick;
    const cp = Math.cos(pitch);
    const dir = this.v1.set(Math.sin(this.yaw) * cp, Math.sin(pitch), Math.cos(this.yaw) * cp);
    const hx = me.x;
    const hy = me.y + EYE;
    const hz = me.z;
    if (scoped) {
      cam.position.set(hx + dir.x * 0.3, hy, hz + dir.z * 0.3);
    } else {
      const side = this.ads ? 0.42 : CAM_SIDE;
      const back = me.hp <= 0 ? 5 : this.ads ? 1.7 : CAM_DIST;
      const ox = -Math.cos(this.yaw) * side - dir.x * back;
      const oy = -dir.y * back + (me.hp <= 0 ? 1.2 : 0.15);
      const oz = Math.sin(this.yaw) * side - dir.z * back;
      const dist = Math.hypot(ox, oy, oz) || 1;
      const d: Vec3 = [ox / dist, oy / dist, oz / dist];
      const t = Math.min(dist, rayWorld([hx, hy, hz], d, SOLIDS, dist + 0.3) - 0.3);
      const tt = Math.max(0.35, t);
      cam.position.set(hx + d[0] * tt, Math.max(0.3, hy + d[1] * tt), hz + d[2] * tt);
    }
    const sh = this.shake;
    cam.rotation.set(pitch + (Math.random() - 0.5) * sh * 0.25, this.yaw + Math.PI + (Math.random() - 0.5) * sh * 0.25, 0);
    me.group.visible = !scoped;
    this.world.focus(me.x, me.z);
  }

  // ---------- the stepper ----------
  private frame = (t: number): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min((t - this.last) / 1000, 0.05);
    this.last = t;
    if (dt <= 0) return;
    const now = performance.now();
    const me = this.me;
    this.tickMe(dt, now);
    this.tickBots(dt, now);
    this.tickNades(dt, now);
    this.tickPickups(dt, now);
    this.tickNet(dt, now);
    const k = 1 - Math.exp(-12 * dt);
    for (const e of this.ents.values()) {
      if (e === me) { e.yaw = this.yaw; e.pitch = this.pitch; }
      else if (e.kind === "remote" && e.init) {
        e.x += (e.tx - e.x) * k; e.y += (e.ty - e.y) * k; e.z += (e.tz - e.z) * k;
        e.yaw += wrapAngle(e.tyaw - e.yaw) * k;
        e.pitch += (e.tpitch - e.pitch) * k;
      }
      if (!e.init) continue;
      const dead = e.hp <= 0;
      if (e !== me) e.group.visible = true;
      e.group.position.set(e.x, e.y, e.z);
      e.group.rotation.y = e.yaw;
      e.gunAim.visible = !dead;
      e.gunAim.rotation.x = -e.pitch;
      for (let i = 0; i < e.guns.length; i++) {
        const g = e.guns[i];
        if (g) g.visible = i === e.weapon;
      }
      this.setAnim(e, dead ? 3 : e.state);
      e.mixer.update(dt);
    }
    this.updateCamera(dt, now);
    if (me && me.hp > 0) me.group.visible = !(this.ads && me.weapon === 3);
    else if (me) me.group.visible = true;
    this.fx.update(dt);
    const dust = this.world.dust;
    dust.rotation.y += dt * 0.01;
    dust.position.y = Math.sin(now / 5000) * 0.4;
    this.world.composer.render();

    this.hudTimer += dt;
    if (this.hudTimer >= 0.1) {
      this.hudTimer = 0;
      if (me) {
        const W = WEAPONS[me.weapon];
        this.patch({
          hp: Math.round(me.hp), weapon: me.weapon, ammo: this.ammo[me.weapon] ?? 0, mag: W?.mag ?? 0,
          reloading: this.reloadEnd > now ? Math.max(0.01, (now - this.reloadStart) / (this.reloadEnd - this.reloadStart)) : 0,
          grenades: this.grenades, ads: this.ads, scoped: this.ads && me.weapon === 3 && me.hp > 0,
          respawnIn: me.hp <= 0 ? Math.max(0, (this.respawnAt - now) / 1000) : 0,
          shielded: now < this.shieldUntil && me.hp > 0,
          players: 1 + [...this.ents.values()].filter((e) => e.kind === "remote").length,
          board: this.showBoard ? this.board() : [],
        });
        this.drawMinimap();
      }
    }
  };

  // ---------- input ----------
  private onResize = (): void => this.world.resize();
  private onLock = (): void => {
    const locked = document.pointerLockElement === this.world.renderer.domElement;
    if (!locked) { this.keys.clear(); this.firing = false; this.ads = false; }
    this.patch({ locked });
  };
  private onMouseMove = (e: MouseEvent): void => {
    if (!this.me || !this.hud.locked) return;
    const s = 0.0022 * this.sens * (this.ads ? this.fov / 70 : 1);
    this.yaw -= e.movementX * s;
    this.pitch = Math.max(-1.2, Math.min(1.2, this.pitch - e.movementY * s));
  };
  private onMouseDown = (e: MouseEvent): void => {
    if (!this.me || !this.hud.locked) return;
    if (e.button === 0) { this.firing = true; this.fireLatch = false; }
    if (e.button === 2 && this.me.hp > 0 && this.reloadEnd <= performance.now()) this.ads = true;
  };
  private onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) { this.firing = false; this.fireLatch = false; }
    if (e.button === 2) this.ads = false;
  };
  private onContext = (e: Event): void => e.preventDefault();
  private onWheel = (e: WheelEvent): void => {
    const me = this.me;
    if (!me || !this.hud.locked) return;
    this.switchWeapon((me.weapon + (e.deltaY > 0 ? 1 : WEAPONS.length - 1)) % WEAPONS.length);
  };
  private onKeyDown = (e: KeyboardEvent): void => {
    const el = e.target as HTMLElement | null;
    if (!this.me || (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA"))) return;
    if (e.code === "Tab") {
      e.preventDefault();
      if (!this.showBoard) { this.showBoard = true; this.patch({ board: this.board() }); }
      return;
    }
    if (e.code === "Space") e.preventDefault();
    if (e.repeat) return;
    this.keys.add(e.code);
    if (e.code.startsWith("Digit")) this.switchWeapon(Number(e.code.slice(5)) - 1);
    else if (e.code === "KeyR") this.reload(performance.now());
    else if (e.code === "KeyG") this.throwNade();
  };
  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
    if (e.code === "Tab") { this.showBoard = false; this.patch({ board: [] }); }
  };
  private onBlur = (): void => { this.keys.clear(); this.firing = false; this.ads = false; };
}
