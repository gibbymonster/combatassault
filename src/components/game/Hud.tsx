import { Shield, Skull, Wifi, WifiOff } from "lucide-react";
import { WEAPONS } from "@/game/config";
import type { Hud as HudState } from "@/game/hud";
import { levelOf, levelProgress } from "@/game/sim";
import { cn } from "@/lib/utils";

const panel = "bg-panel border border-border backdrop-blur-sm";

export function Hud({ hud, guest }: { hud: HudState; guest: boolean }) {
  const W = WEAPONS[hud.weapon];
  const low = hud.hp <= 30 && !hud.dead;
  const gap = hud.ads ? 3 : 7;
  return (
    <div className="pointer-events-none absolute inset-0 z-10 select-none overflow-hidden font-display" aria-live="off">
      {/* low health and damage */}
      {low && <div className="anim-pulse absolute inset-0 bg-[radial-gradient(transparent_45%,var(--destructive))]" />}
      {hud.hurtAt > 0 && (
        <div key={hud.hurtAt} className="anim-fade absolute inset-0">
          <div className="absolute inset-0 bg-[radial-gradient(transparent_50%,var(--destructive))] opacity-60" />
          <div className="absolute left-1/2 top-1/2 size-56 -translate-x-1/2 -translate-y-1/2" style={{ rotate: `${-hud.hurtAngle}rad` }}>
            <div className="mx-auto h-3 w-20 rounded-full bg-destructive shadow-[0_0_18px_var(--destructive)]" />
          </div>
        </div>
      )}

      {/* scope */}
      {hud.scoped && (
        <div className="absolute inset-0">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_0,transparent_min(34vh,34vw),black_calc(min(34vh,34vw)+2px))]" />
          <div className="absolute left-1/2 top-0 h-full w-px bg-foreground/70" />
          <div className="absolute left-0 top-1/2 h-px w-full bg-foreground/70" />
        </div>
      )}

      {/* crosshair */}
      {!hud.scoped && !hud.dead && (
        <div className="absolute left-1/2 top-1/2">
          <span className="absolute size-[3px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground shadow-[0_0_2px_black]" />
          {[0, 90, 180, 270].map((r) => (
            <span key={r} className="absolute left-0 top-0 h-[2px] w-[9px] origin-left bg-foreground shadow-[0_0_2px_black] transition-transform duration-100" style={{ transform: `translateY(-1px) rotate(${r}deg) translateX(${gap}px)` }} />
          ))}
        </div>
      )}
      {hud.hitAt > 0 && (
        <div key={hud.hitAt} className={cn("anim-hit absolute left-1/2 top-1/2 size-7", hud.hitKill ? "text-destructive" : hud.hitHead ? "text-primary" : "text-foreground")}>
          <span className="absolute left-1/2 top-0 h-full w-[2px] -translate-x-1/2 bg-current [mask-image:linear-gradient(black_30%,transparent_30%,transparent_70%,black_70%)]" />
          <span className="absolute left-0 top-1/2 h-[2px] w-full -translate-y-1/2 bg-current [mask-image:linear-gradient(90deg,black_30%,transparent_30%,transparent_70%,black_70%)]" />
        </div>
      )}

      {/* announcer */}
      {hud.banner && (
        <div key={hud.banner.id} className="anim-banner hud-text absolute left-1/2 top-[18%] text-center">
          <div className="whitespace-nowrap text-5xl font-bold uppercase text-primary sm:text-6xl">{hud.banner.text}</div>
          <div className="mt-1 text-sm uppercase tracking-[0.3em] text-foreground">{hud.banner.sub}</div>
        </div>
      )}
      {hud.xpGain && (
        <div key={hud.xpGain.id} className="anim-xp hud-text absolute left-1/2 top-[58%] whitespace-nowrap text-center">
          <span className="text-xs uppercase tracking-[0.3em] text-foreground">{hud.xpGain.label}</span>
          <span className="ml-2 text-xl font-bold text-primary">+{hud.xpGain.amount} XP</span>
        </div>
      )}

      {/* status, top left (the minimap canvas sits above this) */}
      <div className="hud-text absolute left-4 top-[204px] flex items-center gap-2 text-xs uppercase tracking-wider">
        {hud.online === "online" ? <Wifi className="size-3.5 text-success" aria-hidden="true" /> : <WifiOff className="size-3.5 text-muted-foreground" aria-hidden="true" />}
        <span>
          {hud.online === "online" ? `${hud.room} · ${hud.players} ${hud.players === 1 ? "player" : "players"} + bots` : hud.online === "connecting" ? "Connecting…" : "Offline · solo with bots"}
        </span>
      </div>
      {guest && <div className="hud-text absolute left-4 top-[226px] text-xs uppercase tracking-wider text-muted-foreground">Guest · progress not saved</div>}

      {/* kill feed */}
      <ul className="absolute right-4 top-4 flex flex-col items-end gap-1 text-sm">
        {hud.feed.map((f) => (
          <li key={f.id} className={cn("anim-feed flex items-center gap-2 px-2.5 py-1", panel, f.mine && "border-primary/70")}>
            <span className={cn("font-semibold", f.mine && "text-primary")}>{f.killer}</span>
            <span className="text-[10px] tracking-widest text-muted-foreground">{f.weapon}</span>
            {f.head && <Skull className="size-3.5 text-primary" aria-label="headshot" />}
            <span className="font-semibold">{f.victim}</span>
          </li>
        ))}
      </ul>

      {/* health */}
      <div className={cn("absolute bottom-4 left-4 w-64 p-3", panel)}>
        <div className="flex items-end justify-between">
          <span className={cn("text-4xl font-bold leading-none tabular-nums", low && "text-destructive")}>{hud.hp}</span>
          <span className="flex items-center gap-2 text-xs uppercase tracking-wider text-muted-foreground">
            {hud.shielded && <Shield className="size-4 text-primary" aria-label="Spawn shield" />}
            {hud.streak >= 2 && <span className="text-primary">{hud.streak} streak</span>}
            <span>{hud.kills} K / {hud.deaths} D</span>
          </span>
        </div>
        <div className="mt-2 h-2 bg-secondary">
          <div className={cn("h-full transition-[width] duration-150", low ? "bg-destructive" : hud.hp < 60 ? "bg-primary" : "bg-success")} style={{ width: `${hud.hp}%` }} />
        </div>
        <div className="mt-2 flex items-center gap-2 text-[11px] uppercase tracking-wider text-muted-foreground">
          <span className="text-foreground">LV {levelOf(hud.xp)}</span>
          <div className="h-1 flex-1 bg-secondary"><div className="h-full bg-primary/80" style={{ width: `${levelProgress(hud.xp) * 100}%` }} /></div>
        </div>
      </div>

      {/* weapon */}
      <div className={cn("absolute bottom-4 right-4 w-64 p-3 text-right", panel)}>
        <div className="text-xs uppercase tracking-[0.25em] text-muted-foreground">{W?.name}</div>
        <div className="mt-0.5 flex items-baseline justify-end gap-1.5">
          <span className={cn("text-4xl font-bold leading-none tabular-nums", hud.ammo === 0 && "text-destructive")}>{hud.ammo}</span>
          <span className="text-lg text-muted-foreground tabular-nums">/ {hud.mag}</span>
        </div>
        <div className="mt-2 h-1 bg-secondary">
          {hud.reloading > 0 && <div className="h-full bg-primary" style={{ width: `${Math.min(100, hud.reloading * 100)}%` }} />}
        </div>
        <div className="mt-2 flex items-center justify-between gap-2">
          <span className="flex items-center gap-1 text-xs text-muted-foreground" aria-label={`${hud.grenades} grenades`}>
            G
            {[0, 1, 2].map((i) => <span key={i} className={cn("size-2.5 rounded-full border border-primary", i < hud.grenades && "bg-primary")} />)}
          </span>
          <span className="flex gap-1">
            {WEAPONS.map((w, i) => (
              <span key={w.short} className={cn("border px-1.5 py-0.5 text-[10px] tracking-wider", i === hud.weapon ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground")}>{i + 1}</span>
            ))}
          </span>
        </div>
        {hud.reloading > 0 && <div className="mt-1 text-[10px] uppercase tracking-[0.3em] text-primary">Reloading</div>}
      </div>

      {/* death */}
      {hud.dead && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-destructive/25">
          <div className="hud-text text-5xl font-bold uppercase tracking-[0.2em]">Eliminated</div>
          <div className="hud-text mt-2 text-sm uppercase tracking-[0.3em]">by {hud.killedBy}</div>
          <div className="hud-text mt-6 text-lg tabular-nums text-primary">Redeploying in {Math.ceil(hud.respawnIn)}</div>
        </div>
      )}

      {/* scoreboard */}
      {hud.board.length > 0 && (
        <div className={cn("absolute left-1/2 top-24 w-[min(92vw,28rem)] -translate-x-1/2 p-4", panel)}>
          <table className="w-full text-sm">
            <thead className="text-left text-[11px] uppercase tracking-widest text-muted-foreground">
              <tr><th className="pb-2 font-medium">Player</th><th className="pb-2 text-right font-medium">Lv</th><th className="pb-2 text-right font-medium">K</th><th className="pb-2 text-right font-medium">D</th></tr>
            </thead>
            <tbody>
              {hud.board.map((r) => (
                <tr key={r.id} className={cn("border-t border-border/60", r.me && "text-primary")}>
                  <td className="py-1">{r.name}{r.bot && <span className="ml-2 text-[10px] tracking-widest text-muted-foreground">BOT</span>}</td>
                  <td className="py-1 text-right tabular-nums">{r.lvl}</td>
                  <td className="py-1 text-right tabular-nums">{r.k}</td>
                  <td className="py-1 text-right tabular-nums">{r.d}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
