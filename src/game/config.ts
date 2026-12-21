// Tunable rules and feel constants for Combat Assault. Pure data: no three.js, no React.

export type BoxKind = "concrete" | "crate" | "container";
export interface Box {
  x: number; // center
  z: number;
  w: number; // size on x
  d: number; // size on z
  h: number; // height
  kind: BoxKind;
}

export const HALF = 44; // arena half-size
export const PLAYER_R = 0.4;
export const HIT_R = 0.45;
export const HEIGHT = 1.8;
export const HEAD_Y = 1.45; // hits above this (relative to feet) are headshots
export const EYE = 1.6;

// Movement feel
export const WALK = 4.6;
export const RUN = 7.6;
export const ADS_MOVE = 3.0;
export const JUMP = 6.8;
export const GRAVITY = 19;
export const STEP_UP = 0.35;

export const MAX_HP = 100;
export const REGEN_DELAY = 5; // seconds without damage before regen
export const REGEN_RATE = 12; // hp per second
export const RESPAWN_MS = 3500;
export const SPAWN_SHIELD_MS = 2000;

const b = (x: number, z: number, w: number, d: number, h: number, kind: BoxKind): Box => ({ x, z, w, d, h, kind });

export const MAP: Box[] = [
  // central bunker with steps
  b(0, 0, 8, 8, 3, "concrete"),
  b(-5.2, 3, 2.4, 2, 2, "crate"),
  b(-7.4, 3, 2, 2, 1, "crate"),
  b(5.2, -3, 2.4, 2, 2, "crate"),
  b(7.4, -3, 2, 2, 1, "crate"),
  // shipping containers
  b(-25, 0, 2.6, 12, 2.8, "container"),
  b(25, 0, 2.6, 12, 2.8, "container"),
  b(0, -24, 12, 2.6, 2.8, "container"),
  b(0, 24, 12, 2.6, 2.8, "container"),
  b(-14, -30, 6, 2.6, 2.8, "container"),
  b(14, 30, 6, 2.6, 2.8, "container"),
  // mid cover
  b(-15, -10, 3, 3, 2, "crate"),
  b(-12.5, -10, 2, 2, 1, "crate"),
  b(15, 10, 3, 3, 2, "crate"),
  b(12.5, 10, 2, 2, 1, "crate"),
  b(-12, 14, 4, 2, 1.2, "concrete"),
  b(12, -14, 4, 2, 1.2, "concrete"),
  b(-8, -16, 1.2, 5, 1.2, "concrete"),
  b(8, 16, 1.2, 5, 1.2, "concrete"),
  b(18, -6, 5, 1.2, 1.2, "concrete"),
  b(-18, 6, 5, 1.2, 1.2, "concrete"),
  // corners
  b(-30, -28, 3, 3, 2, "crate"),
  b(30, 28, 3, 3, 2, "crate"),
  b(30, -28, 3, 3, 2, "crate"),
  b(-30, 28, 3, 3, 2, "crate"),
  b(-33, -24, 2, 2, 1, "crate"),
  b(33, 24, 2, 2, 1, "crate"),
  b(34, -32, 6, 1.2, 1.2, "concrete"),
  b(-34, 32, 6, 1.2, 1.2, "concrete"),
  // outer lanes
  b(-36, -8, 2, 2, 1, "crate"),
  b(36, 8, 2, 2, 1, "crate"),
  b(-20, 34, 2, 2, 2, "crate"),
  b(20, -34, 2, 2, 2, "crate"),
  b(22, 20, 1.2, 6, 1.2, "concrete"),
  b(-22, -20, 1.2, 6, 1.2, "concrete"),
];

export const SPAWNS: ReadonlyArray<readonly [number, number]> = [
  [-39, -39], [39, -39], [-39, 39], [39, 39], [0, -39], [0, 39], [-39, 0], [39, 0],
  [-20, -38], [20, 38], [38, -18], [-38, 18],
];

export interface PickupSpot {
  x: number;
  z: number;
  kind: "health" | "grenade";
}
export const PICKUPS: PickupSpot[] = [
  { x: -18, z: 18, kind: "health" },
  { x: 18, z: -18, kind: "health" },
  { x: 0, z: 12, kind: "health" },
  { x: 0, z: -12, kind: "health" },
  { x: -32, z: 0, kind: "grenade" },
  { x: 32, z: 0, kind: "grenade" },
  { x: 0, z: 34, kind: "grenade" },
  { x: 0, z: -34, kind: "grenade" },
];
export const PICKUP_RESPAWN_MS = 20000;
export const HEALTH_PACK = 50;
export const MAX_GRENADES = 3;

export interface Weapon {
  name: string;
  short: string;
  dmg: number;
  rate: number; // ms between shots
  spread: number; // radians, hip fire
  adsSpread: number;
  pellets: number;
  range: number;
  mag: number;
  reload: number; // ms
  auto: boolean;
  recoil: number; // radians of pitch kick per shot
  adsFov: number;
  model: 0 | 1; // 0 rifle model, 1 pistol model
}

export const WEAPONS: Weapon[] = [
  { name: "VX-9 Rifle", short: "RIFLE", dmg: 20, rate: 105, spread: 0.018, adsSpread: 0.005, pellets: 1, range: 95, mag: 30, reload: 1700, auto: true, recoil: 0.007, adsFov: 48, model: 0 },
  { name: "Hammer .50", short: "PISTOL", dmg: 34, rate: 260, spread: 0.012, adsSpread: 0.004, pellets: 1, range: 65, mag: 9, reload: 1100, auto: false, recoil: 0.016, adsFov: 52, model: 1 },
  { name: "Breacher", short: "SHOTGUN", dmg: 11, rate: 780, spread: 0.07, adsSpread: 0.05, pellets: 8, range: 32, mag: 6, reload: 2100, auto: false, recoil: 0.04, adsFov: 56, model: 0 },
  { name: "Longshot", short: "MARKSMAN", dmg: 75, rate: 1100, spread: 0.03, adsSpread: 0.0008, pellets: 1, range: 130, mag: 5, reload: 2300, auto: false, recoil: 0.05, adsFov: 20, model: 0 },
];
export const HEADSHOT_MULT = 2;

export const GRENADE = { speed: 17, fuse: 1.9, radius: 6.5, dmg: 120, bounce: 0.38 };

export const XP = { botKill: 50, playerKill: 100, headshot: 25, streakStep: 10, streakCap: 100 };
export const XP_PER_LEVEL = 500;

export const BOT_NAMES = ["Viper", "Ghost", "Rook", "Jinx", "Bishop", "Havoc"];
export const NET_TICK = 1 / 8;
export const ROOM_CAP = 8;

const T = 1.2; // perimeter wall thickness
export const WALL_H = 4.5;
export const WALLS: Box[] = [
  b(0, -(HALF + T / 2), HALF * 2 + T * 2, T, WALL_H, "concrete"),
  b(0, HALF + T / 2, HALF * 2 + T * 2, T, WALL_H, "concrete"),
  b(-(HALF + T / 2), 0, T, HALF * 2, WALL_H, "concrete"),
  b(HALF + T / 2, 0, T, HALF * 2, WALL_H, "concrete"),
];
/** Everything a bullet or the camera can hit. */
export const SOLIDS: Box[] = [...MAP, ...WALLS];
export const WEAPON_LABELS = [...WEAPONS.map((w) => w.short), "GRENADE"];
