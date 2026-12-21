// Snapshot of what the HUD shows. The engine owns it and replaces it on change.
export interface FeedItem {
  id: number;
  killer: string;
  victim: string;
  weapon: string;
  head: boolean;
  mine: boolean;
}
export interface ScoreRow {
  id: string;
  name: string;
  lvl: number;
  k: number;
  d: number;
  me: boolean;
  bot: boolean;
}
export interface Hud {
  ready: boolean;
  loadProgress: number;
  playing: boolean;
  locked: boolean;
  hp: number;
  dead: boolean;
  respawnIn: number;
  killedBy: string;
  shielded: boolean;
  weapon: number;
  ammo: number;
  mag: number;
  reloading: number; // 0..1, 0 when idle
  grenades: number;
  ads: boolean;
  scoped: boolean;
  xp: number;
  kills: number;
  deaths: number;
  streak: number;
  online: "connecting" | "online" | "offline";
  room: string;
  players: number;
  feed: FeedItem[];
  banner: { id: number; text: string; sub: string } | null;
  hitAt: number;
  hitHead: boolean;
  hitKill: boolean;
  hurtAt: number;
  hurtAngle: number; // radians, relative to view; 0 = from the front
  xpGain: { id: number; amount: number; label: string } | null;
  board: ScoreRow[];
}

export const initialHud = (): Hud => ({
  ready: false, loadProgress: 0, playing: false, locked: false, hp: 100, dead: false, respawnIn: 0, killedBy: "",
  shielded: false, weapon: 0, ammo: 30, mag: 30, reloading: 0, grenades: 2, ads: false, scoped: false,
  xp: 0, kills: 0, deaths: 0, streak: 0, online: "connecting", room: "", players: 1, feed: [], banner: null,
  hitAt: 0, hitHead: false, hitKill: false, hurtAt: 0, hurtAngle: 0, xpGain: null, board: [],
});
