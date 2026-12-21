import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Crosshair, Link2, Loader2, LogOut, Pencil, Trophy, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { supabase } from "@/integrations/supabase/client";
import { levelOf, levelProgress, rankOf } from "@/game/sim";
import { useLeaderboard, usePlayer, type Profile } from "@/hooks/use-player";
import { AuthPanel } from "./AuthPanel";

export const CONTROLS: Array<[string, string]> = [
  ["W A S D", "Move"], ["Shift", "Sprint"], ["Space", "Jump"], ["Left click", "Fire"], ["Right click", "Aim / scope"],
  ["1 – 4 or wheel", "Switch weapon"], ["R", "Reload"], ["G", "Grenade"], ["Tab", "Scoreboard"], ["Esc", "Pause"],
];

export function ControlsList() {
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
      {CONTROLS.map(([k, v]) => (
        <div key={k} className="contents">
          <dt><kbd className="rounded-sm border border-border bg-secondary px-1.5 py-0.5 font-display text-xs">{k}</kbd></dt>
          <dd className="text-muted-foreground">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="border-l-2 border-primary/60 pl-3">
      <div className="font-display text-2xl font-semibold tabular-nums">{value}</div>
      <div className="text-xs uppercase tracking-widest text-muted-foreground">{label}</div>
    </div>
  );
}

function Callsign({ profile }: { profile: Profile }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(profile.name);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (value === profile.name) return setEditing(false);
    setBusy(true);
    const { data, error } = await supabase.rpc("set_callsign", { new_name: value });
    setBusy(false);
    if (error) return void toast.error("Couldn't save your callsign. Try again.");
    if (data === "taken") return void toast.error("That callsign is taken.");
    if (data === "invalid") return void toast.error("Use 3–16 letters, numbers or underscores.");
    if (data !== "ok") return void toast.error("Sign in again to change your callsign.");
    queryClient.setQueryData<Profile>(["profile", profile.id], (p) => (p ? { ...p, name: value } : p));
    void queryClient.invalidateQueries({ queryKey: ["leaderboard"] });
    setEditing(false);
    toast.success("Callsign updated.");
  };

  if (!editing) {
    return (
      <div className="flex min-w-0 items-center gap-2">
        <h2 className="truncate font-display text-2xl font-bold uppercase tracking-wide">{profile.name}</h2>
        <Button size="icon-sm" variant="ghost" aria-label="Change callsign" onClick={() => { setValue(profile.name); setEditing(true); }}>
          <Pencil aria-hidden="true" />
        </Button>
      </div>
    );
  }
  return (
    <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <Input aria-label="Callsign" autoFocus value={value} maxLength={16} onChange={(e) => setValue(e.target.value)} className="h-9 w-44" />
      <Button size="icon" type="submit" disabled={busy} aria-label="Save callsign">
        {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Check aria-hidden="true" />}
      </Button>
      <Button size="icon" type="button" variant="ghost" aria-label="Cancel" onClick={() => setEditing(false)}><X aria-hidden="true" /></Button>
    </form>
  );
}

function Leaderboard({ meId }: { meId: string | null }) {
  const q = useLeaderboard(true);
  if (q.isPending) return <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden="true" />Loading rankings…</p>;
  if (q.isError) return (
    <div className="py-4 text-sm">
      <p className="text-destructive">Couldn't load the rankings.</p>
      <Button variant="secondary" size="sm" className="mt-2" onClick={() => void q.refetch()}>Try again</Button>
    </div>
  );
  if (q.data.length === 0) return <p className="py-6 text-sm text-muted-foreground">No one has enlisted yet. Create an account and be the first on the board.</p>;
  return (
    <div className="max-h-[46vh] overflow-y-auto">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-card text-left text-xs uppercase tracking-widest text-muted-foreground">
          <tr><th className="py-2 pr-2 font-medium">#</th><th className="py-2 font-medium">Player</th><th className="py-2 text-right font-medium">Lv</th><th className="py-2 text-right font-medium">Kills</th><th className="py-2 text-right font-medium">K/D</th><th className="py-2 text-right font-medium">Best streak</th></tr>
        </thead>
        <tbody>
          {q.data.map((p, i) => (
            <tr key={p.id} className={p.id === meId ? "bg-primary/15 text-primary" : "border-t border-border/60"}>
              <td className="py-1.5 pr-2 font-display tabular-nums text-muted-foreground">{i + 1}</td>
              <td className="max-w-40 truncate py-1.5 font-medium">{p.name}</td>
              <td className="py-1.5 text-right tabular-nums">{levelOf(p.xp)}</td>
              <td className="py-1.5 text-right tabular-nums">{p.kills}</td>
              <td className="py-1.5 text-right tabular-nums">{(p.kills / Math.max(1, p.deaths)).toFixed(2)}</td>
              <td className="py-1.5 text-right tabular-nums">{p.best_streak}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface MenuProps {
  ready: boolean;
  room: string | null;
  onInvite(): void;
  onDeploy(info: { id: string; name: string; xp: number; guest: boolean }): void;
}

export function Menu({ ready, room, onInvite, onDeploy }: MenuProps) {
  const { loading, user, profile, profileError, retryProfile, signOut } = usePlayer();
  const [tab, setTab] = useState("play");
  const [guestId] = useState(() => `guest-${crypto.randomUUID().slice(0, 8)}`);
  const invite = (
    <Button variant="secondary" className="w-full" onClick={onInvite}>
      <Link2 aria-hidden="true" />{room ? `Private match ${room} · copy invite link` : "Create a private match"}
    </Button>
  );

  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center overflow-y-auto bg-background/55 p-4 backdrop-blur-[2px]">
      <main className="clip-notch w-full max-w-xl border border-border bg-card/95 shadow-2xl">
        <div className="hazard h-1.5 w-full" aria-hidden="true" />
        <div className="p-6 sm:p-8">
          <header className="mb-6">
            <p className="text-xs uppercase tracking-[0.35em] text-primary">Gibby Major's</p>
            <h1 className="font-display text-4xl font-bold uppercase leading-none tracking-wide sm:text-5xl">Combat Assault</h1>
          </header>

          <Tabs value={tab} onValueChange={setTab}>
            <TabsList className="mb-5 grid w-full grid-cols-3">
              <TabsTrigger value="play"><Crosshair aria-hidden="true" className="mr-1.5 size-4" />Play</TabsTrigger>
              <TabsTrigger value="ranks"><Trophy aria-hidden="true" className="mr-1.5 size-4" />Rankings</TabsTrigger>
              <TabsTrigger value="controls">Controls</TabsTrigger>
            </TabsList>

            <TabsContent value="play">
              {loading ? (
                <p className="flex items-center gap-2 py-10 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden="true" />Checking your account…</p>
              ) : user && profile ? (
                <div className="grid gap-6">
                  <div>
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                      <Callsign profile={profile} />
                      <Button variant="ghost" size="sm" onClick={() => void signOut()}><LogOut aria-hidden="true" />Sign out</Button>
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">{rankOf(levelOf(profile.xp))} · Level {levelOf(profile.xp)}</p>
                    <div className="mt-2 h-1.5 w-full bg-secondary" role="progressbar" aria-label="Progress to next level" aria-valuenow={Math.round(levelProgress(profile.xp) * 100)} aria-valuemin={0} aria-valuemax={100}>
                      <div className="h-full bg-primary" style={{ width: `${levelProgress(profile.xp) * 100}%` }} />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                    <Stat label="Kills" value={profile.kills} />
                    <Stat label="K/D" value={(profile.kills / Math.max(1, profile.deaths)).toFixed(2)} />
                    <Stat label="Headshots" value={profile.headshots} />
                    <Stat label="Best streak" value={profile.best_streak} />
                  </div>
                  <div className="grid gap-2">
                    <Button size="lg" disabled={!ready} className="h-14 font-display text-xl uppercase tracking-[0.2em]" onClick={() => onDeploy({ id: profile.id, name: profile.name, xp: profile.xp, guest: false })}>
                      {ready ? "Deploy" : "Loading arena…"}
                    </Button>
                    {invite}
                  </div>
                </div>
              ) : user ? (
                <div className="py-6 text-sm">
                  <p className="text-destructive">{profileError ?? "We couldn't load your profile."}</p>
                  <div className="mt-3 flex gap-2">
                    <Button variant="secondary" size="sm" onClick={retryProfile}>Try again</Button>
                    <Button variant="ghost" size="sm" onClick={() => void signOut()}>Sign out</Button>
                  </div>
                </div>
              ) : (
                <div className="grid gap-5">
                  <AuthPanel />
                  <div className="grid gap-2 border-t border-border pt-4">
                    <Button variant="secondary" className="w-full" disabled={!ready} onClick={() => onDeploy({ id: guestId, name: `Guest_${guestId.slice(6, 10)}`, xp: 0, guest: true })}>
                      {ready ? "Play as guest" : "Loading arena…"}
                    </Button>
                    <p className="text-xs text-muted-foreground">Guests can play right away, but kills, XP and rank aren't saved.</p>
                    {room && invite}
                  </div>
                </div>
              )}
            </TabsContent>

            <TabsContent value="ranks"><Leaderboard meId={user?.id ?? null} /></TabsContent>
            <TabsContent value="controls">
              <ControlsList />
              <p className="mt-4 text-sm text-muted-foreground">Headshots deal double damage. Green crates heal, orange crates refill grenades. Chain kills for bonus XP.</p>
            </TabsContent>
          </Tabs>
        </div>
      </main>
    </div>
  );
}
