import { useState, type FormEvent } from "react";
import { LovableMark } from "@lovable.dev/cloud-auth-js/react";
import { Loader2, MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { lovable } from "@/integrations/lovable";
import { supabase } from "@/integrations/supabase/client";

type Mode = "signin" | "signup" | "forgot";
const CALLSIGN = /^[A-Za-z0-9_]{3,16}$/;

function GoogleLogo() {
  return (
    <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" style={{ width: 18, height: 18 }}>
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
      <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
    </svg>
  );
}

export function AuthPanel() {
  const [mode, setMode] = useState<Mode>("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState<"confirm" | "reset" | null>(null);

  const oauth = async (provider: "google" | "lovable") => {
    setError("");
    setBusy(true);
    const result = await lovable.auth.signInWithOAuth(provider, { redirect_uri: window.location.origin });
    if (result.error) setError(result.error.message || "Sign-in did not complete. Try again.");
    if (!result.redirected) setBusy(false);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (mode === "signup" && !CALLSIGN.test(name)) return setError("Callsign: 3–16 letters, numbers or underscores.");
    if (mode !== "forgot" && password.length < 6) return setError("Password must be at least 6 characters.");
    setBusy(true);
    try {
      if (mode === "signup") {
        const r = await supabase.auth.signUp({
          email: email.trim(), password,
          options: { emailRedirectTo: window.location.origin, data: { name } },
        });
        if (r.error) setError(/already|registered/i.test(r.error.message) ? "That email already has an account. Sign in instead." : r.error.message);
        else if (!r.data.session) setSent("confirm");
      } else if (mode === "signin") {
        const r = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (r.error) setError(/confirm/i.test(r.error.message) ? "Confirm your email first: open the link we sent you." : "Wrong email or password.");
      } else {
        const r = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/reset-password` });
        if (r.error) setError(r.error.message);
        else setSent("reset");
      }
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <div className="flex flex-col items-start gap-3">
        <MailCheck className="size-8 text-primary" aria-hidden="true" />
        <h2 className="font-display text-xl font-semibold uppercase tracking-wide">Check your email</h2>
        <p className="text-sm text-muted-foreground">
          {sent === "confirm"
            ? `We sent a confirmation link to ${email}. Open it to activate your account, then come back and sign in.`
            : `If ${email} has an account, a link to choose a new password is on its way.`}
        </p>
        <Button variant="secondary" onClick={() => { setSent(null); setMode("signin"); }}>Back to sign in</Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {mode !== "forgot" && (
        <>
          <div className="grid gap-2">
            <Button
              type="button" variant="outline" disabled={busy} onClick={() => void oauth("google")}
              className="h-10 w-full gap-[10px] border-[#8E918F] bg-[#131314] px-3 text-sm font-medium text-[#E3E3E3] hover:bg-[#1f1f20] hover:text-[#E3E3E3]"
            >
              <GoogleLogo />
              Continue with Google
            </Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => void oauth("lovable")} className="h-10 w-full gap-[10px]">
              <LovableMark className="size-[18px]" />
              Continue with Lovable
            </Button>
          </div>
          <div className="flex items-center gap-3 text-xs uppercase tracking-widest text-muted-foreground">
            <span className="h-px flex-1 bg-border" />or with email<span className="h-px flex-1 bg-border" />
          </div>
        </>
      )}
      <form onSubmit={(e) => void submit(e)} className="grid gap-3" noValidate>
        {mode === "forgot" && <p className="text-sm text-muted-foreground">Enter your email and we'll send a link to choose a new password.</p>}
        {mode === "signup" && (
          <div className="grid gap-1.5">
            <Label htmlFor="callsign">Callsign</Label>
            <Input id="callsign" value={name} onChange={(e) => setName(e.target.value)} maxLength={16} autoComplete="nickname" placeholder="e.g. GibbyMajor" />
          </div>
        )}
        <div className="grid gap-1.5">
          <Label htmlFor="email">Email</Label>
          <Input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} maxLength={100} autoComplete="email" />
        </div>
        {mode !== "forgot" && (
          <div className="grid gap-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="password">Password</Label>
              {mode === "signin" && (
                <button type="button" className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" onClick={() => { setMode("forgot"); setError(""); }}>
                  Forgot password?
                </button>
              )}
            </div>
            <Input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} maxLength={72} autoComplete={mode === "signup" ? "new-password" : "current-password"} />
          </div>
        )}
        <p role="alert" className="min-h-5 text-sm text-destructive">{error}</p>
        <Button type="submit" disabled={busy || !email} className="h-10 font-display uppercase tracking-wider">
          {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
          {mode === "signin" ? "Sign in" : mode === "signup" ? "Create account" : "Send reset link"}
        </Button>
      </form>
      <p className="text-sm text-muted-foreground">
        {mode === "signin" ? "New here? " : "Already enlisted? "}
        <button type="button" className="font-medium text-primary underline-offset-4 hover:underline" onClick={() => { setMode(mode === "signin" ? "signup" : "signin"); setError(""); }}>
          {mode === "signin" ? "Create an account" : "Sign in"}
        </button>
      </p>
    </div>
  );
}
