// Pure game rules and geometry: no three.js, no React, no DOM.
import { HEAD_Y, HEIGHT, HIT_R, HALF, PLAYER_R, STEP_UP, XP, XP_PER_LEVEL, type Box } from "./config";

export type Vec3 = [number, number, number];

export const levelOf = (xp: number): number => Math.floor(Math.max(0, xp) / XP_PER_LEVEL) + 1;
export const levelProgress = (xp: number): number => (Math.max(0, xp) % XP_PER_LEVEL) / XP_PER_LEVEL;

const RANKS = ["Recruit", "Private", "Corporal", "Sergeant", "Lieutenant", "Captain", "Major", "Colonel", "General", "Warlord"];
export function rankOf(level: number): string {
  const i = Math.min(RANKS.length - 1, Math.floor((Math.max(1, level) - 1) / 3));
  return RANKS[i] ?? "Recruit";
}

/** XP for a kill: base by victim type, headshot bonus, and a capped bonus that grows with the streak. */
export function killXp(victimIsBot: boolean, headshot: boolean, streak: number): number {
  const base = victimIsBot ? XP.botKill : XP.playerKill;
  const bonus = Math.min(XP.streakCap, Math.max(0, streak - 1) * XP.streakStep);
  return base + (headshot ? XP.headshot : 0) + bonus;
}

/** Announcer line for a kill, or null. Multi-kills (quick succession) win over streak milestones. */
export function killBanner(streak: number, multi: number): string | null {
  if (multi >= 4) return "OVERKILL";
  if (multi === 3) return "TRIPLE KILL";
  if (multi === 2) return "DOUBLE KILL";
  if (streak === 3) return "KILLING SPREE";
  if (streak === 5) return "RAMPAGE";
  if (streak === 7) return "UNSTOPPABLE";
  if (streak === 10) return "GODLIKE";
  if (streak > 10 && streak % 5 === 0) return "BEYOND GODLIKE";
  return null;
}

/** Distance along the ray to the box, or Infinity. */
export function rayBox(o: Vec3, d: Vec3, b: Box): number {
  const mn: Vec3 = [b.x - b.w / 2, 0, b.z - b.d / 2];
  const mx: Vec3 = [b.x + b.w / 2, b.h, b.z + b.d / 2];
  let t0 = 0;
  let t1 = Infinity;
  for (let i = 0; i < 3; i++) {
    const oi = o[i] as number;
    const di = d[i] as number;
    const lo = mn[i] as number;
    const hi = mx[i] as number;
    if (Math.abs(di) < 1e-9) {
      if (oi < lo || oi > hi) return Infinity;
      continue;
    }
    let a = (lo - oi) / di;
    let c = (hi - oi) / di;
    if (a > c) [a, c] = [c, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, c);
    if (t0 > t1) return Infinity;
  }
  return t0;
}

export interface Target {
  x: number;
  y: number;
  z: number;
}

/** Ray against a standing player (vertical cylinder from feet y to y + HEIGHT). */
export function rayPlayer(o: Vec3, d: Vec3, p: Target): { t: number; head: boolean } | null {
  const ex = o[0] - p.x;
  const ez = o[2] - p.z;
  const a = d[0] * d[0] + d[2] * d[2];
  if (a < 1e-9) return null;
  const b = 2 * (ex * d[0] + ez * d[2]);
  const c = ex * ex + ez * ez - HIT_R * HIT_R;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  if (t < 0) return null;
  const y = o[1] + d[1] * t - p.y;
  if (y < 0 || y > HEIGHT) return null;
  return { t, head: y > HEAD_Y };
}

/** Nearest world hit (boxes, ground, range) along a ray. */
export function rayWorld(o: Vec3, d: Vec3, map: Box[], range: number): number {
  let t = range;
  for (const b of map) t = Math.min(t, rayBox(o, d, b));
  if (d[1] < 0) t = Math.min(t, -o[1] / d[1]);
  return t;
}

/** Height of the surface a body at (x, z) with feet at y can stand on. */
export function groundAt(x: number, z: number, y: number, map: Box[]): number {
  let g = 0;
  for (const b of map) {
    if (b.h > y + STEP_UP) continue;
    if (Math.abs(x - b.x) <= b.w / 2 + PLAYER_R * 0.5 && Math.abs(z - b.z) <= b.d / 2 + PLAYER_R * 0.5) g = Math.max(g, b.h);
  }
  return g;
}

/** Push a body out of walls and keep it in the arena. Boxes at or below the feet don't block. */
export function collide(p: Target, map: Box[]): void {
  const lim = HALF - 0.6;
  p.x = Math.max(-lim, Math.min(lim, p.x));
  p.z = Math.max(-lim, Math.min(lim, p.z));
  for (const b of map) {
    if (b.h <= p.y + STEP_UP) continue;
    const hw = b.w / 2;
    const hd = b.d / 2;
    const nx = Math.max(b.x - hw, Math.min(b.x + hw, p.x));
    const nz = Math.max(b.z - hd, Math.min(b.z + hd, p.z));
    const dx = p.x - nx;
    const dz = p.z - nz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= PLAYER_R * PLAYER_R) continue;
    if (d2 > 1e-8) {
      const dist = Math.sqrt(d2);
      p.x = nx + (dx / dist) * PLAYER_R;
      p.z = nz + (dz / dist) * PLAYER_R;
    } else {
      const l = p.x - (b.x - hw);
      const r = b.x + hw - p.x;
      const f = p.z - (b.z - hd);
      const k = b.z + hd - p.z;
      const m = Math.min(l, r, f, k);
      if (m === l) p.x = b.x - hw - PLAYER_R;
      else if (m === r) p.x = b.x + hw + PLAYER_R;
      else if (m === f) p.z = b.z - hd - PLAYER_R;
      else p.z = b.z + hd + PLAYER_R;
    }
  }
}

/** Grenade damage at a distance from the blast: full at the center, zero at the edge. */
export function blastDamage(dist: number, radius: number, max: number): number {
  if (dist >= radius) return 0;
  return Math.round(max * (1 - dist / radius));
}

export const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
