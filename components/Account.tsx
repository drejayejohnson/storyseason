"use client";

import { useState } from "react";

export interface Me { uid: string; email: string; owner: boolean }

export function AuthCard({ onDone, onClose }: { onDone: () => void; onClose: () => void }) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [invite, setInvite] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/auth", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: mode, email, password, invite }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) setError(body.message || "That didn't work. Try again.");
      else onDone();
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
    }
    setBusy(false);
  }

  return (
    <form onSubmit={submit} className="card mb-8 space-y-4" data-testid="auth-card">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{mode === "login" ? "Sign in" : "Create your account"}</h2>
          <p className="text-sm text-muted">An account saves your seasons, recordings and images so they follow you to any device, and turns on the AI editor.</p>
        </div>
        <button type="button" className="text-sm text-muted hover:text-white" onClick={onClose}>Close</button>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label><span className="label">Email</span><input className="field" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label><span className="label">Password</span><input className="field" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
          {mode === "signup" && <span className="mt-1 block text-xs text-muted">At least 8 characters. There is no password reset yet, so keep it somewhere safe.</span>}</label>
        {mode === "signup" && (
          <label className="sm:col-span-2"><span className="label">Invite code</span><input className="field" value={invite} onChange={(e) => setInvite(e.target.value)} placeholder="Leave empty if you are the first person setting up this site" /></label>
        )}
      </div>
      {error && <p role="alert" className="rounded-lg border border-gold/40 bg-gold/10 px-3 py-2 text-sm">{error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" className="text-sm text-muted underline hover:text-white" onClick={() => { setMode(mode === "login" ? "signup" : "login"); setError(""); }}>
          {mode === "login" ? "New here? Create an account" : "Already have an account? Sign in"}
        </button>
        <button className="btn btn-gold" disabled={busy}>{busy ? "One moment…" : mode === "login" ? "Sign in" : "Create account"}</button>
      </div>
    </form>
  );
}

export function AccountMenu({ me, invite, onInvite, onSignOut, onDeleted }: { me: Me; invite: string | null; onInvite: (v: string | null) => void; onSignOut: () => void; onDeleted: () => void }) {
  const [code, setCode] = useState(invite ?? "");
  const [note, setNote] = useState("");

  async function saveInvite() {
    const res = await fetch("/api/account", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ invite: code }) });
    const body = await res.json().catch(() => ({}));
    if (res.ok) { onInvite(body.invite); setNote(body.invite ? "Saved. Share this code with the coaches you invite." : "Sign-ups are now closed."); }
    else setNote(body.message || "Couldn't save.");
  }
  async function remove() {
    if (!confirm("Delete your account and every season, recording and image in it? This can't be undone.")) return;
    const res = await fetch("/api/account", { method: "DELETE" });
    if (res.ok) onDeleted(); else setNote("Couldn't delete the account. Try again.");
  }

  return (
    <details className="relative">
      <summary className="btn btn-ghost cursor-pointer list-none !px-3 !py-1 text-xs" data-testid="account-menu">{me.email}</summary>
      <div className="absolute right-0 z-10 mt-2 w-80 space-y-3 rounded-xl border border-line bg-[#15151c] p-4 text-sm shadow-xl">
        {me.owner && (
          <div>
            <label><span className="label">Invite code for new coaches</span>
              <input className="field" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Empty = nobody else can sign up" /></label>
            <button className="btn btn-ghost mt-2 !py-1 text-xs" onClick={saveInvite}>Save invite code</button>
            <p className="mt-1 text-xs text-muted">Each account can use the AI editor on your OpenRouter key, within daily limits.</p>
          </div>
        )}
        {note && <p role="status" className="text-xs text-gold">{note}</p>}
        <div className="flex items-center justify-between gap-2 border-t border-line pt-3">
          <button className="btn btn-ghost !py-1 text-xs" onClick={onSignOut}>Sign out</button>
          <button className="text-xs text-muted hover:text-white" onClick={remove}>Delete account</button>
        </div>
      </div>
    </details>
  );
}
