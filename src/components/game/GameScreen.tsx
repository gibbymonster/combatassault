import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Engine, type PlayerInfo } from "@/game/engine";
import { initialHud, type Hud as HudState } from "@/game/hud";
import type { Profile } from "@/hooks/use-player";
import { supabase } from "@/integrations/supabase/client";
import { Hud } from "./Hud";
import { ControlsList, Menu } from "./Menu";

const idleHud = initialHud();
const noop = () => () => undefined;

interface Props {
  room: string | null;
  onInvite(): void;
}

export function GameScreen({ room, onInvite }: Props) {
  const queryClient = useQueryClient();
  const container = useRef<HTMLDivElement>(null);
  const dmgLayer = useRef<HTMLDivElement>(null);
  const minimap = useRef<HTMLCanvasElement>(null);
  const [engine, setEngine] = useState<Engine | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [sens, setSens] = useState(1);
  const [volume, setVolume] = useState(0.7);
  const player = useRef<PlayerInfo | null>(null);
  const hud: HudState = useSyncExternalStore(engine?.subscribe ?? noop, engine?.getHud ?? (() => idleHud));

  useEffect(() => {
    const el = container.current;
    const layer = dmgLayer.current;
    const map = minimap.current;
    if (!el || !layer || !map) return;
    let warned = false;
    const e = new Engine({
      container: el, dmgLayer: layer, minimap: map,
      onStats: (k, d, x, h, s) => {
        const p = player.current;
        if (!p || p.guest) return;
        queryClient.setQueryData<Profile>(["profile", p.id], (prev) =>
          prev ? { ...prev, kills: prev.kills + k, deaths: prev.deaths + d, xp: prev.xp + x, headshots: prev.headshots + h, best_streak: Math.max(prev.best_streak, s) } : prev,
        );
        void supabase.rpc("add_stats", { k, d, x, h, s }).then((r) => {
          if (r.error && !warned) {
            warned = true;
            toast.error("Your progress isn't saving right now. Check your connection.");
          }
        });
      },
    });
    setEngine(e);
    e.load().catch((err: unknown) => {
      console.error(err);
      setLoadError(true);
    });
    return () => {
      e.dispose();
      setEngine(null);
    };
  }, [queryClient]);

  const deploy = useCallback((info: PlayerInfo) => {
    player.current = info;
    engine?.deploy(info, room);
  }, [engine, room]);

  const leave = () => {
    engine?.leave();
    player.current = null;
    void queryClient.invalidateQueries({ queryKey: ["leaderboard"] });
  };

  return (
    <div ref={container} className="fixed inset-0 overflow-hidden bg-background">
      <div ref={dmgLayer} className="pointer-events-none absolute inset-0 z-10 overflow-hidden" />
      <canvas ref={minimap} width={180} height={180} aria-hidden="true" className={hud.playing ? "pointer-events-none absolute left-4 top-4 z-10 size-[180px] border border-border" : "hidden"} />

      {hud.playing && <Hud hud={hud} guest={player.current?.guest ?? false} />}

      {hud.playing && !hud.locked && (
        <div className="absolute inset-0 z-20 flex items-center justify-center overflow-y-auto bg-background/70 p-4 backdrop-blur-sm">
          <div className="clip-notch w-full max-w-md border border-border bg-card p-6">
            <h2 className="font-display text-3xl font-bold uppercase tracking-wide">Paused</h2>
            <p className="mt-1 text-sm text-muted-foreground">The match keeps running while you're here.</p>
            <Button className="mt-5 h-12 w-full font-display text-lg uppercase tracking-[0.2em]" onClick={() => engine?.requestLock()}>Resume</Button>
            <div className="mt-6 grid gap-5">
              <div className="grid gap-2">
                <Label id="sens-label">Mouse sensitivity</Label>
                <Slider aria-labelledby="sens-label" min={0.3} max={2.5} step={0.05} value={[sens]} onValueChange={(v) => { const n = v[0] ?? 1; setSens(n); engine?.setSensitivity(n); }} />
              </div>
              <div className="grid gap-2">
                <Label id="vol-label">Sound volume</Label>
                <Slider aria-labelledby="vol-label" min={0} max={1} step={0.05} value={[volume]} onValueChange={(v) => { const n = v[0] ?? 0.7; setVolume(n); engine?.setVolume(n); }} />
              </div>
              <ControlsList />
            </div>
            <Button variant="secondary" className="mt-6 w-full" onClick={leave}>Leave match</Button>
          </div>
        </div>
      )}

      {!hud.playing && !loadError && <Menu ready={hud.ready} room={room} onInvite={onInvite} onDeploy={deploy} />}

      {!hud.ready && !loadError && (
        <div className="absolute inset-x-0 bottom-0 z-30 p-4" role="status">
          <div className="mx-auto max-w-xl">
            <div className="mb-1 flex justify-between font-display text-xs uppercase tracking-widest text-muted-foreground">
              <span>Loading arena</span><span>{Math.round(hud.loadProgress * 100)}%</span>
            </div>
            <div className="h-1 bg-secondary"><div className="h-full bg-primary transition-[width] duration-200" style={{ width: `${hud.loadProgress * 100}%` }} /></div>
          </div>
        </div>
      )}

      {loadError && (
        <div className="absolute inset-0 z-30 flex items-center justify-center p-4">
          <div className="max-w-md border border-border bg-card p-6 text-center">
            <h1 className="font-display text-2xl font-bold uppercase">The arena didn't load</h1>
            <p className="mt-2 text-sm text-muted-foreground">Your browser may have 3D graphics turned off, or the connection dropped while loading.</p>
            <Button className="mt-4" onClick={() => window.location.reload()}>Try again</Button>
          </div>
        </div>
      )}
    </div>
  );
}
