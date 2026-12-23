"use client";

import { useEffect, useRef, useState } from "react";
import type { Answer, BankEntry, Features, Segment } from "@/lib/types";
import { ROLE_META, draftFollowUps, segmentsFromWords, typedSegments, wordCount } from "@/lib/planner";
import { transcribe } from "@/lib/audio";
import { audioKey, delBlob, putBlob } from "@/lib/store";

/* eslint-disable @typescript-eslint/no-explicit-any */

interface Props {
  index: number;
  pid: string;
  answer: Answer;
  features: Features;
  bank: BankEntry[];
  onChange: (a: Answer) => void;
  onReuse: (entry: BankEntry) => Promise<void>;
}

export default function Interview({ index, pid, answer, features, bank, onChange, onReuse }: Props) {
  const meta = ROLE_META[answer.role];
  const role = answer.role;
  const [recording, setRecording] = useState<null | { follow: string | null }>(null);
  const [elapsed, setElapsed] = useState(0);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState("");
  const [working, setWorking] = useState("");
  const [live, setLive] = useState<Segment[]>([]);
  const ref = useRef<{ rec?: MediaRecorder; sr?: any; stream?: MediaStream; t0: number; segs: Segment[]; on: boolean; timer?: ReturnType<typeof setInterval> }>({ t0: 0, segs: [], on: false });
  const latest = useRef(answer);
  useEffect(() => { latest.current = answer; }, [answer]);
  // Saves an answer and remembers it straight away, so later async steps build on it instead of an older copy.
  const commit = (a: Answer) => { latest.current = a; onChange(a); };

  useEffect(() => {
    const r = ref.current;
    return () => {
      r.on = false;
      clearInterval(r.timer);
      try { r.sr?.stop(); } catch {}
      r.stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  async function suggest(transcript: string): Promise<string[]> {
    if (features.ai) {
      try {
        const res = await fetch("/api/followup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ role, transcript }) });
        if (res.ok) return (await res.json()).questions;
      } catch {}
    }
    return draftFollowUps(role, transcript);
  }

  async function finish(blob: Blob, duration: number, follow: string | null, liveSegs: Segment[]) {
    const prev = latest.current;
    const take = follow === null ? 0 : prev.takes ?? 0;
    if (follow === null) for (let t = 0; t < (prev.takes ?? 0); t++) await delBlob(pid, audioKey(role, t));
    await putBlob(pid, audioKey(role, take), blob);

    let segs: Segment[] = [];
    if (features.transcribe) {
      setWorking("Matching your words to the recording…");
      try {
        const out = await transcribe(blob, (done, of) => of > 1 && setWorking(`Matching your words to the recording… part ${done + 1} of ${of}`));
        segs = segmentsFromWords(role, take, out.words);
        if (!segs.length) setError("No speech was found in that recording. Check your microphone and try again, or type your answer.");
      } catch (e) {
        setError(`The recording is saved, but it couldn't be transcribed (${e instanceof Error ? e.message : e}).`);
      }
    }
    if (!segs.length) segs = liveSegs.map((s, i) => ({ ...s, id: `${role}-${take}-${i}`, take }));
    if (!segs.length && !features.transcribe) setError("Your recording is saved, but this browser couldn't turn it into text. Type or paste what you said below. The episode will use captions without your voice clips.");

    const base = latest.current;
    const kept = follow === null ? [] : base.segments;
    const segments = segs.length ? [...kept, ...segs] : base.segments;
    const transcript = segs.length ? segments.map((s) => s.text).join(" ") : base.transcript;
    let followUps = (base.followUps ?? []).filter((q) => q !== follow);
    const next: Answer = { ...base, mode: segs.length ? "voice" : base.mode, segments, transcript, hasAudio: true, takes: take + 1, duration: (follow === null ? 0 : base.duration ?? 0) + duration, followUps };
    commit(next);
    if (segs.length && follow === null) {
      setWorking("Looking for what would make this story stronger…");
      followUps = await suggest(transcript);
      commit({ ...latest.current, followUps });
    }
    setWorking("");
    setLive([]);
    setInterim("");
  }

  async function start(follow: string | null) {
    setError("");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setError("The microphone is blocked. Allow it in your browser, or type your answer instead.");
      return;
    }
    const r = ref.current;
    r.stream = stream;
    r.segs = [];
    r.on = true;
    r.t0 = performance.now();
    const now = () => (performance.now() - r.t0) / 1000;
    const chunks: Blob[] = [];
    const rec = new MediaRecorder(stream);
    r.rec = rec;
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => void finish(new Blob(chunks, { type: rec.mimeType }), now(), follow, r.segs);
    rec.start();

    // The browser's own recogniser shows words while you talk. Where the server transcribes, it is only a live preview.
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SR) {
      let session = 0;
      const seen = new Map<string, number>();
      const boot = () => {
        const sr = new SR();
        r.sr = sr;
        sr.continuous = true;
        sr.interimResults = true;
        sr.lang = "en-US";
        sr.onresult = (e: any) => {
          let pending = "";
          for (let i = e.resultIndex; i < e.results.length; i++) {
            const key = `${session}-${i}`;
            if (!seen.has(key)) seen.set(key, now());
            const res = e.results[i];
            const text = String(res[0].transcript).trim();
            if (res.isFinal) {
              if (!text) continue;
              const prevEnd = r.segs.length ? r.segs[r.segs.length - 1].end! : 0;
              const startAt = Math.max(prevEnd, seen.get(key)! - 0.6, 0);
              const endAt = Math.max(startAt + 0.3, now() - 0.15);
              r.segs.push({ id: `live-${r.segs.length}`, role, text: text[0].toUpperCase() + text.slice(1), start: startAt, end: endAt });
              setLive([...r.segs]);
            } else pending += text + " ";
          }
          setInterim(pending.trim());
        };
        sr.onerror = () => {};
        sr.onend = () => {
          if (r.on) { session++; try { boot(); } catch {} }
        };
        sr.start();
      };
      try { boot(); } catch {}
    }
    setElapsed(0);
    r.timer = setInterval(() => setElapsed(Math.floor(now())), 500);
    setRecording({ follow });
  }

  function stop() {
    const r = ref.current;
    r.on = false;
    clearInterval(r.timer);
    try { r.sr?.stop(); } catch {}
    // Give the recogniser a moment to deliver its last phrase before the recording closes.
    setTimeout(() => {
      try { r.rec?.stop(); } catch {}
      r.stream?.getTracks().forEach((t) => t.stop());
    }, 700);
    setRecording(null);
  }

  async function clear() {
    if (answer.hasAudio && !confirm("Delete this answer and its recording?")) return;
    for (let t = 0; t < (answer.takes ?? 1); t++) await delBlob(pid, audioKey(role, t));
    onChange({ role, mode: "typed", transcript: "", segments: [], hasAudio: false, permission: answer.permission });
    setError("");
  }

  async function suggestTyped() {
    setWorking("Looking for what would make this story stronger…");
    const followUps = await suggest(answer.transcript);
    commit({ ...latest.current, followUps });
    setWorking("");
    if (!followUps.length) setError("This answer already has a clear moment, a feeling and a result. Nothing to add.");
  }

  async function reuse(entry: BankEntry) {
    if ((answer.transcript || answer.hasAudio) && !confirm("Replace your current answer with this one?")) return;
    setWorking(`Bringing in your answer from ${entry.projectName}…`);
    try { await onReuse(entry); } catch { setError("Couldn't load that answer. Try again."); }
    setWorking("");
  }

  const words = wordCount(answer.transcript);
  const mm = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}`;
  const timed = answer.segments.some((s) => s.start != null);
  const busy = !!working || !!recording;
  const followUps = answer.followUps ?? [];

  return (
    <article className="card" data-testid={`q-${role}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-wide text-gold">Question {index + 1} · {meta.label}</p>
          <h3 className="mt-1 text-base font-semibold">{meta.question}</h3>
          <p className="mt-1 text-sm text-muted">{meta.hint}</p>
        </div>
        <div className="flex items-center gap-2">
          {recording ? (
            <button className="btn btn-danger" onClick={stop}><span className="h-2 w-2 animate-pulse rounded-full bg-white" /> Stop · {mm}</button>
          ) : (
            <button className="btn btn-gold" disabled={busy} onClick={() => start(null)}>{answer.hasAudio ? "Record again" : "Record answer"}</button>
          )}
          {(answer.transcript || answer.hasAudio) && !busy && <button className="btn btn-ghost" onClick={clear}>Clear</button>}
        </div>
      </div>

      {error && <p role="alert" className="mt-3 rounded-lg border border-gold/40 bg-gold/10 px-3 py-2 text-sm">{error}</p>}
      {working && <p role="status" className="mt-3 text-sm text-gold">{working}</p>}

      {recording ? (
        <div className="mt-4 min-h-20 rounded-lg border border-line bg-ink p-3 text-sm" aria-live="polite">
          {recording.follow && <p className="mb-2 font-semibold text-gold">{recording.follow}</p>}
          {live.map((s) => <span key={s.id}>{s.text} </span>)}
          <span className="text-muted">{interim || (live.length ? "" : "Listening…")}</span>
        </div>
      ) : timed ? (
        <div className="mt-4">
          <p className="label">Your words, matched to your recording ({answer.segments.length} clips, {words} words)</p>
          <ol className="max-h-56 space-y-1 overflow-auto rounded-lg border border-line bg-ink p-3 text-sm">
            {answer.segments.map((s) => (
              <li key={s.id} className="flex gap-3"><span className="w-12 shrink-0 tabular-nums text-muted">{s.start != null ? `${s.start.toFixed(1)}s` : "text"}</span><span>{s.text}</span></li>
            ))}
          </ol>
        </div>
      ) : (
        <label className="mt-4 block">
          <span className="label">Or type / paste your answer{words ? ` (${words} words)` : ""}</span>
          <textarea className="field min-h-28" value={answer.transcript} placeholder="Write it the way you'd say it out loud."
            onChange={(e) => onChange({ ...answer, mode: "typed", transcript: e.target.value, segments: typedSegments(role, e.target.value) })} />
          {answer.hasAudio && <span className="mt-1 block text-xs text-muted">A recording is saved for this answer, but it isn't matched to the text, so this episode will play captions only.</span>}
          {words >= 12 && !followUps.length && !busy && <button type="button" className="btn btn-ghost mt-2 !py-1 text-xs" onClick={suggestTyped}>Suggest follow-up questions</button>}
        </label>
      )}

      {followUps.length > 0 && !recording && (
        <div className="mt-4 rounded-lg border border-gold/40 bg-gold/5 p-3" data-testid={`followups-${role}`}>
          <p className="text-sm font-semibold">To make this story stronger</p>
          <ul className="mt-2 space-y-2">
            {followUps.map((q) => (
              <li key={q} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="max-w-xl">{q}</span>
                <span className="flex items-center gap-2">
                  <button className="btn btn-ghost !py-1 text-xs" disabled={busy} onClick={() => start(q)}>Answer out loud</button>
                  <button className="text-xs text-muted hover:text-white" onClick={() => onChange({ ...answer, followUps: followUps.filter((x) => x !== q) })}>Skip</button>
                </span>
              </li>
            ))}
          </ul>
          {!timed && <p className="mt-2 text-xs text-muted">Typing? Add your answers to the text above.</p>}
        </div>
      )}

      {bank.length > 0 && !recording && (
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer text-muted hover:text-white">Reuse an answer from another season ({bank.length})</summary>
          <ul className="mt-2 space-y-2">
            {bank.map((b) => (
              <li key={b.projectId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-3">
                <span className="max-w-xl"><span className="font-semibold">{b.title}</span> <span className="text-muted">· {b.projectName} · {b.words} words{b.hasVoice ? " · recorded" : ""}</span>
                  <span className="mt-1 block italic text-muted">"{b.quote}"</span></span>
                <button className="btn btn-ghost !py-1 text-xs" disabled={busy} onClick={() => reuse(b)}>Use this answer</button>
              </li>
            ))}
          </ul>
        </details>
      )}

      {role === "proof" && (
        <label className="mt-3 flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1 accent-[#f5b84a]" checked={!!answer.permission} onChange={(e) => onChange({ ...answer, permission: e.target.checked })} />
          <span>This is a real client story, and I have their permission or I've changed the details so they can't be identified.</span>
        </label>
      )}
    </article>
  );
}
