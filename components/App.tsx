"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { BankEntry, Episode, Features, Project, Role } from "@/lib/types";
import { ROLES, ROLE_META, SAMPLE, STYLES, answeredRoles, assemble, draftPlan, emptyProject, keywordOf, typedSegments } from "@/lib/planner";
import {
  SeasonInfo, audioKey, clearProjectBlobs, cloudCopyBlobs, cloudDelete, cloudList, cloudLoad, cloudSave, delBlob, lineKey, loadProject, migrateLegacyBlobs,
  onSync, saveProject, setCloud, syncState, uploadMissingBlobs,
} from "@/lib/store";
import { AccountMenu, AuthCard, Me } from "./Account";
import Interview from "./Interview";
import Studio from "./Studio";

const STEPS = ["Offer", "Interview", "Story bank", "Season"] as const;
const NO_FEATURES: Features = { cloud: false, ai: false, images: false, transcribe: false, aiConfigured: false };
const SYNC_LABEL = { local: "Saved on this device only", saving: "Saving…", saved: "Saved to your account", error: "Couldn't save to your account. Check your connection." };
const hasContent = (p: Project) => Boolean(p.offer.offerName.trim() || answeredRoles(p.answers).length);

export default function App() {
  const [project, setProject] = useState<Project | null>(null);
  const [step, setStep] = useState(0);
  const [me, setMe] = useState<Me | null>(null);
  const [invite, setInvite] = useState<string | null>(null);
  const [features, setFeatures] = useState<Features>(NO_FEATURES);
  const [ready, setReady] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [seasons, setSeasons] = useState<SeasonInfo[]>([]);
  const [bank, setBank] = useState<BankEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [open, setOpen] = useState(0);
  const sync = useSyncExternalStore(onSync, syncState, () => "local" as const);
  const cloud = useRef({ synced: false, timer: 0 as unknown as ReturnType<typeof setTimeout>, dirty: false });
  const current = useRef<Project | null>(null);
  useEffect(() => { current.current = project; }, [project]);

  const refreshLists = useCallback(async () => {
    setSeasons(await cloudList().catch(() => []));
    setBank(await fetch("/api/bank").then((r) => (r.ok ? r.json() : { entries: [] })).then((b) => b.entries).catch(() => []));
  }, []);

  /** Decides which copy of the work wins when someone signs in, then keeps the account up to date. */
  const syncOnLogin = useCallback(async (local: Project) => {
    const list = await cloudList().catch(() => [] as SeasonInfo[]);
    const match = list.find((s) => s.id === local.id);
    let next = local;
    if (match && match.updatedAt > local.updatedAt) next = await cloudLoad(local.id).catch(() => local);
    else if (!match && !hasContent(local) && list.length) next = await cloudLoad(list[0].id).catch(() => local);
    else if (hasContent(local)) {
      await cloudSave(local);
      await uploadMissingBlobs(local.id);
    }
    if (next !== local) { setProject(next); setStep(0); }
    cloud.current.synced = true;
    await refreshLists();
  }, [refreshLists]);

  const loadMe = useCallback(async (local: Project) => {
    const body = await fetch("/api/me").then((r) => r.json()).catch(() => null);
    if (body) {
      setFeatures(body.features);
      setMe(body.user);
      setInvite(body.invite);
      setCloud(Boolean(body.user));
      if (body.user) await syncOnLogin(local);
    }
    setReady(true);
  }, [syncOnLogin]);

  useEffect(() => {
    const p = loadProject();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setProject(p);
    void migrateLegacyBlobs(p.id).then(() => loadMe(p));
  }, [loadMe]);

  useEffect(() => {
    if (!project) return;
    saveProject(project);
    if (!me || !cloud.current.synced) return;
    cloud.current.dirty = true;
    clearTimeout(cloud.current.timer);
    cloud.current.timer = setTimeout(() => { cloud.current.dirty = false; void cloudSave(project); }, 4000);
  }, [project, me]);

  const flush = useCallback(async (keepalive = false) => {
    clearTimeout(cloud.current.timer);
    if (cloud.current.dirty && current.current) { cloud.current.dirty = false; await cloudSave(current.current, keepalive); }
  }, []);
  useEffect(() => {
    const onHide = () => void flush(true);
    window.addEventListener("pagehide", onHide);
    return () => window.removeEventListener("pagehide", onHide);
  }, [flush]);

  if (!project) return <main className="p-10 text-muted">Loading…</main>;

  const update = (fn: (p: Project) => Project) => setProject((p) => (p ? { ...fn(p), updatedAt: Date.now() } : p));
  const { offer, answers } = project;
  const answered = answeredRoles(answers);
  const offerReady = offer.offerName.trim() && offer.audience.trim();
  const setOffer = (k: keyof Project["offer"], v: string) => update((p) => ({ ...p, offer: { ...p.offer, [k]: v } }));
  const otherBank = bank.filter((b) => b.projectId !== project.id);

  async function planSeason() {
    setBusy(true);
    setNotice("");
    let result: { stories: Project["stories"]; season: Episode[] } | null = null;
    let engine: Project["engine"] = "draft";
    if (features.ai) try {
      const res = await fetch("/api/plan", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ offer, answers }) });
      if (res.ok) {
        result = await res.json();
        engine = "ai";
      } else if (res.status !== 501) {
        const body = await res.json().catch(() => ({}));
        setNotice(`The AI editor failed (${body.message || body.error || res.status}), so this season was cut with the basic draft rules instead.`);
      }
    } catch {
      setNotice("Couldn't reach the AI editor, so this season was cut with the basic draft rules instead.");
    }
    if (!result) result = assemble(offer, answers, draftPlan(offer, answers));
    for (const b of (project!.season ?? []).flatMap((e) => e.beats)) if (b.lineAudio) void delBlob(project!.id, lineKey(b.id));
    update((p) => ({ ...p, stories: result!.stories, season: result!.season, engine }));
    setOpen(0);
    setBusy(false);
    setStep(2);
    if (me) setTimeout(() => void flush().then(refreshLists), 100);
  }

  /** Recuts one episode around a different opening line and leaves the rest of the season alone. */
  async function newHook(role: Role): Promise<string> {
    const ep = project!.season!.find((e) => e.role === role)!;
    const tried = ep.hooksTried?.length ? ep.hooksTried : ep.beats[0].segmentId ? [ep.beats[0].segmentId] : [];
    let result: { season: Episode[] } | null = null;
    let note = "";
    if (features.ai) try {
      const res = await fetch("/api/plan", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ offer, answers, only: role, avoid: tried }) });
      if (res.ok) result = await res.json();
      else note = " (The AI editor was unavailable, so this was recut with the basic draft rules.)";
    } catch {
      note = " (The AI editor was unavailable, so this was recut with the basic draft rules.)";
    }
    if (!result) result = assemble(offer, answers, draftPlan(offer, answers, role, tried));
    const next = result.season.find((e) => e.role === role);
    if (!next) return "Couldn't recut this part. Try again.";
    const hook = next.beats[0].segmentId ?? "";
    const wrapped = tried.includes(hook);
    for (const b of ep.beats) if (b.lineAudio) void delBlob(project!.id, lineKey(b.id));
    const merged: Episode = { ...next, scenes: ep.scenes, hooksTried: wrapped ? [hook] : [...tried, hook] };
    update((p) => ({ ...p, season: p.season!.map((x) => (x.role === role ? merged : x)) }));
    return (wrapped ? "You've tried every strong opening in this answer, so this is the first one again. " : "") + `New hook: "${next.beats[0].text}"${note}`;
  }

  async function reuse(entry: BankEntry) {
    const src = await cloudLoad(entry.projectId);
    const a = src.answers[entry.role];
    const keys = Array.from({ length: a.takes ?? (a.hasAudio ? 1 : 0) }, (_, t) => audioKey(entry.role, t));
    if (keys.length) await cloudCopyBlobs(src.id, project!.id, keys);
    update((p) => ({ ...p, answers: { ...p.answers, [entry.role]: { ...a, followUps: [] } } }));
  }

  function loadSample() {
    update((p) => ({
      ...p,
      offer: SAMPLE.offer,
      answers: Object.fromEntries(
        ROLES.map((r) => [r, { role: r, mode: "typed", transcript: SAMPLE.answers[r], segments: typedSegments(r, SAMPLE.answers[r]), hasAudio: false, permission: r === "proof" ? true : undefined }]),
      ) as Project["answers"],
      stories: [],
      season: null,
      engine: null,
    }));
  }

  async function reset() {
    if (!confirm(me ? `Delete "${project!.name}", including all its recordings and images? This can't be undone.` : "Delete this project, including all recordings and images? This can't be undone.")) return;
    clearTimeout(cloud.current.timer);
    cloud.current.dirty = false;
    await clearProjectBlobs(project!.id);
    let next = emptyProject();
    if (me) {
      await cloudDelete(project!.id);
      const rest = seasons.filter((s) => s.id !== project!.id);
      if (rest.length) next = await cloudLoad(rest[0].id).catch(() => next);
      setSeasons(rest);
      setBank((b) => b.filter((x) => x.projectId !== project!.id));
    }
    setProject(next);
    setStep(0);
  }

  async function switchSeason(id: string) {
    if (id === project!.id) return;
    await flush();
    const next = await cloudLoad(id).catch(() => null);
    if (!next) { setNotice("Couldn't open that season. Check your connection and try again."); return; }
    setProject(next);
    setStep(0);
    setOpen(0);
    void refreshLists();
  }

  async function newSeason() {
    await flush();
    if (hasContent(project!)) await cloudSave(project!);
    const next = emptyProject(`Season ${seasons.length + 1}`);
    next.offer = { ...next.offer, coachName: offer.coachName };
    setProject({ ...next, updatedAt: Date.now() });
    setSeasons((s) => [{ id: next.id, name: next.name, updatedAt: Date.now() }, ...s.filter((x) => x.id !== next.id)]);
    setStep(0);
    setOpen(0);
    void fetch("/api/bank").then((r) => r.json()).then((b) => setBank(b.entries)).catch(() => {});
  }

  async function signOut() {
    await flush();
    await fetch("/api/auth", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "logout" }) }).catch(() => {});
    leave();
  }
  function leave() {
    // On a shared computer, nothing from the account should stay behind.
    void clearProjectBlobs(project!.id);
    cloud.current.synced = false;
    setCloud(false);
    setMe(null);
    setSeasons([]);
    setBank([]);
    const fresh = emptyProject();
    setProject(fresh);
    setStep(0);
    void loadMe(fresh);
  }

  const seasonOptions = seasons.some((s) => s.id === project.id) ? seasons : [{ id: project.id, name: project.name, updatedAt: project.updatedAt }, ...seasons];
  const badge = features.ai ? "AI editor on" : features.cloud && features.aiConfigured && !me ? "Sign in to turn on the AI editor" : "Draft mode (no AI key)";

  return (
    <main className="mx-auto max-w-5xl px-5 pb-24 pt-8">
      <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Story<span className="text-gold">Season</span></h1>
          <p className="text-sm text-muted">Talk for 20 minutes. Get a five-part story series in your own voice.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span data-testid="engine-badge" className={`rounded-full border px-3 py-1 ${features.ai ? "border-gold text-gold" : "border-line text-muted"}`}>{ready ? badge : "Checking…"}</span>
          {me ? <AccountMenu me={me} invite={invite} onInvite={setInvite} onSignOut={signOut} onDeleted={leave} />
            : features.cloud && <button className="btn btn-gold !px-3 !py-1 text-xs" onClick={() => setAuthOpen(true)}>Sign in</button>}
          <button className="btn btn-ghost !px-3 !py-1 text-xs" onClick={reset}>{me ? "Delete season" : "Start over"}</button>
        </div>
      </header>

      {authOpen && !me && <AuthCard onClose={() => setAuthOpen(false)} onDone={() => { setAuthOpen(false); void loadMe(current.current!); }} />}

      {me ? (
        <div className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-line px-4 py-3 text-sm" data-testid="season-bar">
          <label className="flex items-center gap-2"><span className="text-muted">Season</span>
            <select className="field !w-auto !py-1" value={project.id} onChange={(e) => switchSeason(e.target.value)} aria-label="Choose a season">
              {seasonOptions.map((s) => <option key={s.id} value={s.id}>{s.id === project.id ? project.name : s.name}</option>)}
            </select></label>
          <label className="flex items-center gap-2"><span className="text-muted">Name</span>
            <input className="field !w-44 !py-1" value={project.name} onChange={(e) => update((p) => ({ ...p, name: e.target.value }))} aria-label="Season name" /></label>
          <button className="btn btn-ghost !py-1 text-xs" onClick={newSeason}>New season</button>
          <span className="ml-auto text-xs text-muted" role="status" data-testid="sync">{SYNC_LABEL[sync]}</span>
        </div>
      ) : features.cloud && ready && (
        <p className="mb-6 rounded-xl border border-line px-4 py-3 text-sm text-muted" data-testid="sync">
          Your work is saved in this browser only. <button className="text-gold underline" onClick={() => setAuthOpen(true)}>Sign in</button> to keep it across devices{features.aiConfigured ? ", get clean voice cuts in any browser and use the AI editor" : ""}.
        </p>
      )}

      <nav className="mb-8 grid grid-cols-4 gap-2" aria-label="Steps">
        {STEPS.map((s, i) => {
          const locked = (i === 1 && !offerReady) || (i >= 2 && !project.season);
          return (
            <button key={s} disabled={locked} onClick={() => setStep(i)} aria-current={step === i ? "step" : undefined}
              className={`rounded-xl border px-3 py-3 text-left text-sm transition disabled:opacity-40 ${step === i ? "border-gold bg-gold/10" : "border-line hover:bg-white/5"}`}>
              <span className="block text-xs text-muted">Step {i + 1}</span>
              <span className="font-semibold">{s}</span>
            </button>
          );
        })}
      </nav>

      {notice && <p role="status" className="mb-6 rounded-lg border border-gold/40 bg-gold/10 px-4 py-3 text-sm">{notice}</p>}

      {step === 0 && (
        <section className="card space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">What are you selling?</h2>
              <p className="text-sm text-muted">This shapes the series and the final invitation. The stories come from you in the next step.</p>
            </div>
            <button className="btn btn-ghost" onClick={loadSample}>Fill with sample data</button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label><span className="label">Your name</span><input className="field" value={offer.coachName} onChange={(e) => setOffer("coachName", e.target.value)} placeholder="As it should appear on screen" /></label>
            <label><span className="label">Offer name</span><input className="field" value={offer.offerName} onChange={(e) => setOffer("offerName", e.target.value)} placeholder="The Calm Launch" /></label>
            <label><span className="label">Who it's for</span><input className="field" value={offer.audience} onChange={(e) => setOffer("audience", e.target.value)} placeholder="First-time course creators with a day job" /></label>
            <label><span className="label">Price</span><input className="field" value={offer.price} onChange={(e) => setOffer("price", e.target.value)} placeholder="$2,000" /></label>
            <label className="sm:col-span-2"><span className="label">Benefits</span><textarea className="field min-h-20" value={offer.benefits} onChange={(e) => setOffer("benefits", e.target.value)} placeholder="What changes for the client" /></label>
            <label><span className="label">Comment keyword</span><input className="field uppercase" value={offer.keyword} onChange={(e) => setOffer("keyword", e.target.value)} placeholder="READY" />
              <span className="mt-1 block text-xs text-muted">The last episode ends with "Comment {keywordOf(offer)}".</span></label>
            <fieldset><legend className="label">Visual style</legend>
              <div className="flex flex-wrap gap-2">
                {(Object.keys(STYLES) as (keyof typeof STYLES)[]).map((id) => (
                  <button key={id} type="button" aria-pressed={offer.style === id} onClick={() => setOffer("style", id)}
                    className={`rounded-lg border px-3 py-2 text-sm ${offer.style === id ? "border-gold bg-gold/10 text-gold" : "border-line text-muted hover:bg-white/5"}`}>{STYLES[id].label}</button>
                ))}
              </div></fieldset>
          </div>
          <div className="flex justify-end"><button className="btn btn-gold" disabled={!offerReady} onClick={() => setStep(1)}>Start the interview</button></div>
        </section>
      )}

      {step === 1 && (
        <section className="space-y-5">
          <div>
            <h2 className="text-lg font-semibold">The story interview</h2>
            <p className="text-sm text-muted">Five questions, one per episode. Answer out loud as if you were telling a friend, for 2 to 3 minutes each. After each answer you'll get one or two follow-up questions that pull out the details a good story needs.{" "}
              {features.transcribe ? "Recording works in any current browser, including Safari on iPhone; you can also type or paste." : "Voice capture works in Chrome and Edge; you can also type or paste."}</p>
          </div>
          {ROLES.map((r, i) => (
            <Interview key={`${project.id}-${r}`} index={i} pid={project.id} answer={answers[r]} features={features} bank={otherBank.filter((b) => b.role === r)}
              onReuse={reuse} onChange={(a) => update((p) => ({ ...p, answers: { ...p.answers, [r as Role]: a } }))} />
          ))}
          <div className="card flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted">{answered.length} of 5 answered. {answered.length < 5 ? "You can plan a shorter season, but five works best." : "Ready to plan."}
              {answers.proof.segments.length > 0 && !answers.proof.permission && <span className="block text-gold">Confirm the client permission box on question 3 to continue.</span>}</p>
            <button className="btn btn-gold" disabled={busy || !ready || answered.length === 0 || (answers.proof.segments.length > 0 && !answers.proof.permission)} onClick={planSeason}>
              {busy ? "Planning…" : project.season ? "Re-plan the season" : "Plan my season"}
            </button>
          </div>
        </section>
      )}

      {step === 2 && project.season && (
        <section className="space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">Your story bank</h2>
              <p className="text-sm text-muted">The stories found in your interview. {project.engine === "draft" ? "Cut with the basic draft rules." : "Selected by the AI editor."} Every quote is word for word.</p>
            </div>
            <button className="btn btn-gold" onClick={() => setStep(3)}>See the season</button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {project.stories.map((s) => (
              <article key={s.role} className="card">
                <p className="text-xs font-semibold uppercase tracking-wide text-gold">{ROLE_META[s.role].job}</p>
                <h3 className="mt-1 font-semibold">{s.title}</h3>
                <p className="mt-2 text-sm text-muted">{s.summary}</p>
                <blockquote className="mt-3 border-l-2 border-gold pl-3 text-sm italic">"{s.quote}"</blockquote>
              </article>
            ))}
          </div>
          {me && (
            <div data-testid="bank-other">
              <h3 className="mt-6 font-semibold">From your other seasons</h3>
              {otherBank.length === 0 ? (
                <p className="mt-1 text-sm text-muted">Every interview you record is kept here. When you start your next season, you can reuse any of these answers instead of recording them again.</p>
              ) : (
                <>
                  <p className="mt-1 text-sm text-muted">Start a new season and you can reuse any of these from the interview step, without recording them again.</p>
                  <div className="mt-3 grid gap-4 sm:grid-cols-2">
                    {otherBank.map((b) => (
                      <article key={`${b.projectId}-${b.role}`} className="card">
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted">{b.projectName} · {ROLE_META[b.role].label}</p>
                        <h4 className="mt-1 font-semibold">{b.title}</h4>
                        <p className="mt-2 text-sm text-muted">{b.summary}</p>
                        <blockquote className="mt-3 border-l-2 border-line pl-3 text-sm italic">"{b.quote}"</blockquote>
                      </article>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </section>
      )}

      {step === 3 && project.season && (
        <section className="space-y-5">
          <div>
            <h2 className="text-lg font-semibold">Your season</h2>
            <p className="text-sm text-muted">Post one part a day. Each part ends on an open question, and the last one asks for the comment "{keywordOf(offer)}".</p>
          </div>
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Episodes">
            {project.season.map((e, i) => (
              <button key={e.number} role="tab" aria-selected={open === i} onClick={() => setOpen(i)}
                className={`rounded-xl border px-4 py-2 text-left text-sm ${open === i ? "border-gold bg-gold/10" : "border-line hover:bg-white/5"}`}>
                <span className="block text-xs text-muted">Part {e.number}</span><span className="font-semibold">{e.title}</span>
              </button>
            ))}
          </div>
          {project.season[open] && (
            <Studio key={`${project.id}-${project.season[open].role}`} episode={project.season[open]} project={project} features={features}
              onLook={(look) => update((p) => ({ ...p, look }))}
              onNewHook={() => newHook(project.season![open].role)}
              onChange={(ep) => update((p) => ({ ...p, season: p.season!.map((x) => (x.role === ep.role ? ep : x)) }))} />
          )}
        </section>
      )}
    </main>
  );
}
