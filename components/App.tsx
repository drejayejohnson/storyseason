"use client";

import { useEffect, useState } from "react";
import type { Episode, Project, Role } from "@/lib/types";
import { ROLES, ROLE_META, SAMPLE, STYLES, answeredRoles, assemble, draftPlan, emptyProject, keywordOf, typedSegments } from "@/lib/planner";
import { clearBlobs, loadProject, saveProject } from "@/lib/store";
import Interview from "./Interview";
import Studio from "./Studio";

const STEPS = ["Offer", "Interview", "Story bank", "Season"] as const;

export default function App() {
  const [project, setProject] = useState<Project | null>(null);
  const [step, setStep] = useState(0);
  const [status, setStatus] = useState({ ai: false, images: false });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [open, setOpen] = useState(0);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setProject(loadProject());
    fetch("/api/status").then((r) => r.json()).then(setStatus).catch(() => {});
  }, []);
  useEffect(() => {
    if (project) saveProject(project);
  }, [project]);

  if (!project) return <main className="p-10 text-muted">Loading…</main>;

  const update = (fn: (p: Project) => Project) => setProject((p) => (p ? fn(p) : p));
  const { offer, answers } = project;
  const answered = answeredRoles(answers);
  const offerReady = offer.offerName.trim() && offer.audience.trim();
  const setOffer = (k: keyof Project["offer"], v: string) => update((p) => ({ ...p, offer: { ...p.offer, [k]: v } }));

  async function planSeason() {
    setBusy(true);
    setNotice("");
    let result: { stories: Project["stories"]; season: Episode[] } | null = null;
    let engine: Project["engine"] = "draft";
    if (status.ai) try {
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
    update((p) => ({ ...p, stories: result!.stories, season: result!.season, engine }));
    setOpen(0);
    setBusy(false);
    setStep(2);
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
    if (!confirm("Delete this project, including all recordings and images? This can't be undone.")) return;
    await clearBlobs().catch(() => {});
    setProject(emptyProject());
    setStep(0);
  }

  return (
    <main className="mx-auto max-w-5xl px-5 pb-24 pt-8">
      <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Story<span className="text-gold">Season</span></h1>
          <p className="text-sm text-muted">Talk for 20 minutes. Get a five-part story series in your own voice.</p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span data-testid="engine-badge" className={`rounded-full border px-3 py-1 ${status.ai ? "border-gold text-gold" : "border-line text-muted"}`}>
            {status.ai ? "AI editor on" : "Draft mode (no AI key)"}
          </span>
          <button className="btn btn-ghost !px-3 !py-1 text-xs" onClick={reset}>Start over</button>
        </div>
      </header>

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
            <p className="text-sm text-muted">Five questions, one per episode. Answer out loud as if you were telling a friend, for 2 to 3 minutes each. Voice capture works in Chrome and Edge; you can also type or paste.</p>
          </div>
          {ROLES.map((r, i) => (
            <Interview key={r} index={i} answer={answers[r]} onChange={(a) => update((p) => ({ ...p, answers: { ...p.answers, [r as Role]: a } }))} />
          ))}
          <div className="card flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted">{answered.length} of 5 answered. {answered.length < 5 ? "You can plan a shorter season, but five works best." : "Ready to plan."}
              {answers.proof.segments.length > 0 && !answers.proof.permission && <span className="block text-gold">Confirm the client permission box on question 3 to continue.</span>}</p>
            <button className="btn btn-gold" disabled={busy || answered.length === 0 || (answers.proof.segments.length > 0 && !answers.proof.permission)} onClick={planSeason}>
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
            <Studio key={project.season[open].role} episode={project.season[open]} project={project} canGenerate={status.images}
              onChange={(ep) => update((p) => ({ ...p, season: p.season!.map((x) => (x.role === ep.role ? ep : x)) }))} />
          )}
        </section>
      )}
    </main>
  );
}
