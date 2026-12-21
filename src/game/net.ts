// Realtime arena channel: one shared room, client-authoritative state sync.
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export interface NetState {
  id: string; n: string; lv: number;
  x: number; y: number; z: number; yaw: number; pt: number;
  hp: number; st: number; w: number; k: number; d: number;
}
export interface NetShot { a: [number, number, number]; b: [number, number, number]; w: number }
export interface NetHit { v: string; dmg: number; by: string; bn: string; hs: boolean; w: number }
export interface NetKill { kid: string; kn: string; vn: string; w: number; hs: boolean }
export interface NetNade { id: string; p: [number, number, number]; v: [number, number, number] }

export interface NetHandlers {
  onState(s: NetState): void;
  onShot(s: NetShot): void;
  onHit(h: NetHit): void;
  onKill(k: NetKill): void;
  onNade(n: NetNade): void;
  onStatus(s: "connecting" | "online" | "offline"): void;
}

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const vec = (v: unknown): v is [number, number, number] => Array.isArray(v) && v.length === 3 && v.every(num);
const str = (v: unknown, max = 40): string => String(v ?? "").slice(0, max);

export class ArenaNet {
  private ch: RealtimeChannel | null = null;
  room = "";

  join(room: string, h: NetHandlers): void {
    this.leave();
    this.room = room;
    h.onStatus("connecting");
    const ch = supabase.channel(`combat-assault:${room}`, { config: { broadcast: { self: false } } });
    const on = (event: string, fn: (p: Record<string, unknown>) => void) =>
      ch.on("broadcast", { event }, ({ payload }) => {
        try {
          if (payload && typeof payload === "object") fn(payload as Record<string, unknown>);
        } catch (e) {
          console.warn("[net] bad message", e);
        }
      });
    on("p", (m) => {
      if (typeof m["id"] !== "string" || !num(m["x"]) || !num(m["z"])) return;
      h.onState({
        id: m["id"], n: str(m["n"], 16), lv: num(m["lv"]) ? Math.floor(m["lv"]) : 1,
        x: m["x"], y: num(m["y"]) ? m["y"] : 0, z: m["z"],
        yaw: num(m["yaw"]) ? m["yaw"] : 0, pt: num(m["pt"]) ? m["pt"] : 0,
        hp: num(m["hp"]) ? m["hp"] : 100, st: num(m["st"]) ? Math.floor(m["st"]) : 0,
        w: num(m["w"]) ? Math.floor(m["w"]) : 0, k: num(m["k"]) ? Math.floor(m["k"]) : 0, d: num(m["d"]) ? Math.floor(m["d"]) : 0,
      });
    });
    on("shot", (m) => {
      if (vec(m["a"]) && vec(m["b"])) h.onShot({ a: m["a"], b: m["b"], w: num(m["w"]) ? m["w"] : 0 });
    });
    on("hit", (m) => {
      if (typeof m["v"] !== "string" || !num(m["dmg"])) return;
      h.onHit({ v: m["v"], dmg: m["dmg"], by: str(m["by"]), bn: str(m["bn"], 16), hs: m["hs"] === true, w: num(m["w"]) ? m["w"] : 0 });
    });
    on("kill", (m) => {
      h.onKill({ kid: str(m["kid"]), kn: str(m["kn"], 16), vn: str(m["vn"], 16), w: num(m["w"]) ? m["w"] : 0, hs: m["hs"] === true });
    });
    on("nade", (m) => {
      if (vec(m["p"]) && vec(m["v"])) h.onNade({ id: str(m["id"]), p: m["p"], v: m["v"] });
    });
    ch.subscribe((s) => {
      console.log("[net] channel:", s);
      h.onStatus(s === "SUBSCRIBED" ? "online" : s === "CHANNEL_ERROR" || s === "TIMED_OUT" || s === "CLOSED" ? "offline" : "connecting");
    });
    this.ch = ch;
  }

  send(event: "p" | "shot" | "hit" | "kill" | "nade", payload: object): void {
    if (!this.ch || document.hidden) return;
    void this.ch.send({ type: "broadcast", event, payload });
  }

  leave(): void {
    if (this.ch) void supabase.removeChannel(this.ch);
    this.ch = null;
  }
}
