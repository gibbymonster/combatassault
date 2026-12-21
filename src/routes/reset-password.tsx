import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/reset-password")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Choose a new password — Combat Assault" },
      { name: "description", content: "Set a new password for your Combat Assault account." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Choose a new password — Combat Assault" },
      { property: "og:description", content: "Set a new password for your Combat Assault account." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ResetPassword,
});

function ResetPassword() {
  const navigate = useNavigate();
  const [state, setState] = useState<"checking" | "ready" | "invalid">(() => (window.location.hash.includes("type=recovery") ? "ready" : "checking"));
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setState("ready");
    });
    void supabase.auth.getSession().then((r) => setState((s) => (s === "ready" ? s : r.data.session ? "ready" : "invalid")));
    return () => data.subscription.unsubscribe();
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < 6) return setError("Password must be at least 6 characters.");
    setBusy(true);
    const { error: err } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (err) return setError(err.message);
    toast.success("Password updated. You're signed in.");
    await navigate({ to: "/" });
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <main className="clip-notch w-full max-w-sm border border-border bg-card p-6">
        <p className="text-xs uppercase tracking-[0.35em] text-primary">Combat Assault</p>
        <h1 className="mt-1 font-display text-2xl font-bold uppercase tracking-wide">Choose a new password</h1>
        {state === "checking" && <p className="mt-6 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden="true" />Checking your link…</p>}
        {state === "invalid" && (
          <div className="mt-4 text-sm">
            <p className="text-muted-foreground">This reset link has expired or was already used. Ask for a new one from the sign-in screen.</p>
            <Button asChild className="mt-4"><Link to="/">Back to the game</Link></Button>
          </div>
        )}
        {state === "ready" && (
          <form onSubmit={(e) => void submit(e)} className="mt-5 grid gap-3" noValidate>
            <div className="grid gap-1.5">
              <Label htmlFor="new-password">New password</Label>
              <Input id="new-password" type="password" autoComplete="new-password" maxLength={72} value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            <p role="alert" className="min-h-5 text-sm text-destructive">{error}</p>
            <Button type="submit" disabled={busy} className="font-display uppercase tracking-wider">
              {busy && <Loader2 className="animate-spin" aria-hidden="true" />}Save password
            </Button>
          </form>
        )}
      </main>
    </div>
  );
}
