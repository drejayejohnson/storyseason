"use client";

import { useEffect, useRef, useState } from "react";
import type { Answer, Segment } from "@/lib/types";
import { ROLE_META, typedSegments, wordCount } from "@/lib/planner";
import { audioKey, delBlob, putBlob } from "@/lib/store";

/* eslint-disable @typescript-eslint/no-explicit-any */

export default function Interview({ index, answer, onChange }: { index: number; answer: Answer; onChange: (a: Answer) => void }) {
  const meta = ROLE_META[answer.role];
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState("");
  const [live, setLive] = useState<Segment[]>([]);
  const ref = useRef<{ rec?: MediaRecorder; sr?: any; stream?: MediaStream; t0: number; segs: Segment[]; on: boolean; timer?: ReturnType<typeof setInterval> }>({ t0: 0, segs: [], on: false });

  useEffect(() => {
    const r = ref.current;
    return () => {
      r.on = false;
      clearInterval(r.timer);
      try { r.sr?.stop(); } catch {}
      r.stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  async function start() {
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
    rec.onstop = async () => {
      const duration = now();
      const blob = new Blob(chunks, { type: rec.mimeType });
      await putBlob(audioKey(answer.role), blob);
      const segs = r.segs;
      onChange({
        ...answer,
        mode: segs.length ? "voice" : "typed",
        segments: segs.length ? segs : answer.segments,
        transcript: segs.length ? segs.map((s) => s.text).join(" ") : answer.transcript,
        hasAudio: true,
        duration,
      });
      if (!segs.length) setError("Your recording is saved, but this browser couldn't turn it into text. Type or paste what you said below. The episode will use captions without your voice clips.");
      setLive([]);
      setInterim("");
    };
    rec.start();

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
              // The recogniser reports a little after the words are spoken, so shift the cut points back.
              const startAt = Math.max(prevEnd, seen.get(key)! - 0.6, 0);
              const endAt = Math.max(startAt + 0.3, now() - 0.15);
              r.segs.push({ id: `${answer.role}-${r.segs.length}`, role: answer.role, text: text[0].toUpperCase() + text.slice(1), start: startAt, end: endAt });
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
    setRecording(true);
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
    setRecording(false);
  }

  async function clear() {
    if (answer.hasAudio && !confirm("Delete this answer and its recording?")) return;
    await delBlob(audioKey(answer.role)).catch(() => {});
    onChange({ role: answer.role, mode: "typed", transcript: "", segments: [], hasAudio: false, permission: answer.permission });
    setError("");
  }

  const words = wordCount(answer.transcript);
  const mm = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}`;
  const timed = answer.mode === "voice" && answer.segments.some((s) => s.start != null);

  return (
    <article className="card" data-testid={`q-${answer.role}`}>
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
            <button className="btn btn-gold" onClick={start}>{answer.hasAudio ? "Record again" : "Record answer"}</button>
          )}
          {(answer.transcript || answer.hasAudio) && !recording && <button className="btn btn-ghost" onClick={clear}>Clear</button>}
        </div>
      </div>

      {error && <p role="alert" className="mt-3 rounded-lg border border-gold/40 bg-gold/10 px-3 py-2 text-sm">{error}</p>}

      {recording ? (
        <div className="mt-4 min-h-20 rounded-lg border border-line bg-ink p-3 text-sm" aria-live="polite">
          {live.map((s) => <span key={s.id}>{s.text} </span>)}
          <span className="text-muted">{interim || (live.length ? "" : "Listening…")}</span>
        </div>
      ) : timed ? (
        <div className="mt-4">
          <p className="label">Your words, matched to your recording ({answer.segments.length} clips, {words} words)</p>
          <ol className="max-h-56 space-y-1 overflow-auto rounded-lg border border-line bg-ink p-3 text-sm">
            {answer.segments.map((s) => (
              <li key={s.id} className="flex gap-3"><span className="w-12 shrink-0 tabular-nums text-muted">{s.start!.toFixed(1)}s</span><span>{s.text}</span></li>
            ))}
          </ol>
        </div>
      ) : (
        <label className="mt-4 block">
          <span className="label">Or type / paste your answer{words ? ` (${words} words)` : ""}</span>
          <textarea className="field min-h-28" value={answer.transcript} placeholder="Write it the way you'd say it out loud."
            onChange={(e) => onChange({ ...answer, mode: "typed", transcript: e.target.value, segments: typedSegments(answer.role, e.target.value) })} />
          {answer.hasAudio && <span className="mt-1 block text-xs text-muted">A recording is saved for this answer, but it isn't matched to the text, so this episode will play captions only.</span>}
        </label>
      )}

      {answer.role === "proof" && (
        <label className="mt-3 flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1 accent-[#f5b84a]" checked={!!answer.permission} onChange={(e) => onChange({ ...answer, permission: e.target.checked })} />
          <span>This is a real client story, and I have their permission or I've changed the details so they can't be identified.</span>
        </label>
      )}
    </article>
  );
}
