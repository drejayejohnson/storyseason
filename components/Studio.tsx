"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Episode, Project, Role } from "@/lib/types";
import { Buffers, H, SceneImage, W, buildTimeline, drawFrame, exportVideo, scheduleAudio } from "@/lib/render";
import { audioKey, delBlob, getBlob, imageKey, putBlob } from "@/lib/store";

function loadImage(blob: Blob): Promise<SceneImage> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ img, w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = () => resolve(null);
    img.src = URL.createObjectURL(blob);
  });
}

export default function Studio({ episode, project, canGenerate, onChange }: { episode: Episode; project: Project; canGenerate: boolean; onChange: (e: Episode) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [images, setImages] = useState<SceneImage[]>([]);
  const [buffers, setBuffers] = useState<Buffers>({});
  const [playing, setPlaying] = useState(false);
  const [scrub, setScrub] = useState(0);
  const [exporting, setExporting] = useState<number | null>(null);
  const [download, setDownload] = useState<{ url: string; size: number } | null>(null);
  const [genBusy, setGenBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const play = useRef<{ ctx?: AudioContext; raf?: number }>({});

  const tl = useMemo(() => buildTimeline(episode, project.answers), [episode, project.answers]);
  const seasonLength = project.season?.length ?? 5;
  const sceneIds = episode.scenes.map((s) => s.id).join("|");

  const draw = useCallback(
    (t: number) => {
      const ctx = canvasRef.current?.getContext("2d");
      if (ctx) drawFrame(ctx, t, tl, episode, project.offer, seasonLength, images);
    },
    [tl, episode, project.offer, seasonLength, images],
  );

  useEffect(() => {
    let live = true;
    Promise.all(episode.scenes.map((s) => getBlob(imageKey(s.id)).then((b) => (b ? loadImage(b) : null)).catch(() => null))).then((x) => live && setImages(x));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sceneIds]);

  useEffect(() => {
    let live = true;
    const roles = [...new Set(tl.items.filter((i) => i.audio).map((i) => i.audio!.role))] as Role[];
    (async () => {
      const out: Buffers = {};
      if (roles.length) {
        const ctx = new AudioContext();
        for (const r of roles) {
          const blob = await getBlob(audioKey(r)).catch(() => undefined);
          if (!blob) continue;
          try { out[r] = await ctx.decodeAudioData(await blob.arrayBuffer()); } catch {}
        }
        await ctx.close();
      }
      if (live) setBuffers(out);
    })();
    return () => { live = false; };
  }, [tl]);

  useEffect(() => { if (!playing && exporting === null) draw(scrub); }, [draw, scrub, playing, exporting]);

  const stop = useCallback(() => {
    cancelAnimationFrame(play.current.raf ?? 0);
    play.current.ctx?.close().catch(() => {});
    play.current = {};
    setPlaying(false);
  }, []);
  useEffect(() => stop, [stop]);

  function start() {
    const ctx = new AudioContext();
    const t0 = ctx.currentTime + 0.05;
    scheduleAudio(ctx, ctx.destination, tl, buffers, t0);
    play.current.ctx = ctx;
    setPlaying(true);
    const tick = () => {
      const t = ctx.currentTime - t0;
      if (t >= tl.total) { setScrub(0); stop(); return; }
      draw(Math.max(0, t));
      play.current.raf = requestAnimationFrame(tick);
    };
    tick();
  }

  async function doExport() {
    if (!canvasRef.current) return;
    stop();
    setDownload(null);
    setExporting(0);
    try {
      const blob = await exportVideo(canvasRef.current, tl, buffers, draw, setExporting);
      setDownload({ url: URL.createObjectURL(blob), size: blob.size });
    } catch (e) {
      setMsg(`Export failed: ${e instanceof Error ? e.message : e}`);
    }
    setExporting(null);
  }

  async function setSceneImage(i: number, blob: Blob | null) {
    const id = episode.scenes[i].id;
    if (blob) await putBlob(imageKey(id), blob); else await delBlob(imageKey(id));
    const loaded = blob ? await loadImage(blob) : null;
    setImages((prev) => { const next = [...prev]; next[i] = loaded; return next; });
  }

  async function generate(i: number) {
    const scene = episode.scenes[i];
    setGenBusy(scene.id);
    setMsg("");
    try {
      const res = await fetch("/api/image", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt: scene.prompt }) });
      const body = await res.json();
      if (!res.ok) throw new Error(body.message || body.error);
      await setSceneImage(i, await (await fetch(body.dataUrl)).blob());
    } catch (e) {
      setMsg(`Couldn't generate that image: ${e instanceof Error ? e.message : e}`);
    }
    setGenBusy(null);
  }

  const copy = (text: string, what: string) => navigator.clipboard.writeText(text).then(() => setMsg(`${what} copied.`), () => setMsg("Couldn't copy. Select the text and copy it by hand."));
  const setBeats = (beats: Episode["beats"]) => onChange({ ...episode, beats });
  const voiceBeats = tl.items.filter((i) => i.beat.kind === "voice").length;

  return (
    <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
      <div className="space-y-3">
        <canvas ref={canvasRef} width={W} height={H} className="w-full rounded-2xl border border-line bg-black" aria-label={`Preview of part ${episode.number}`} />
        <input type="range" min={0} max={tl.total} step={0.05} value={scrub} disabled={playing || exporting !== null} onChange={(e) => setScrub(Number(e.target.value))} className="w-full accent-[#f5b84a]" aria-label="Scrub through the episode" />
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-gold flex-1" disabled={exporting !== null} onClick={playing ? stop : start}>{playing ? "Stop" : "Play"}</button>
          <button className="btn btn-ghost flex-1" disabled={exporting !== null} onClick={doExport}>{exporting !== null ? `Exporting ${Math.round(exporting * 100)}%` : "Export video"}</button>
        </div>
        <p className="text-xs text-muted" data-testid="episode-meta">
          {Math.round(tl.total)} seconds · {tl.voiced} of {voiceBeats} lines in your recorded voice{tl.voiced < voiceBeats ? " (the rest play as captions)" : ""}. Export takes as long as the episode and saves a WebM file.
        </p>
        {download && <a className="btn btn-gold w-full" href={download.url} download={`part-${episode.number}.webm`} data-testid="download">Download part {episode.number} ({(download.size / 1e6).toFixed(1)} MB)</a>}
        {msg && <p role="status" className="text-xs text-gold">{msg}</p>}
      </div>

      <div className="space-y-5">
        <section className="card">
          <h3 className="font-semibold">The cut</h3>
          <p className="mb-3 text-sm text-muted">The first line is the hook. White lines are your words; gold lines are on-screen text you can edit.</p>
          <ol className="space-y-2">
            {episode.beats.map((b, i) => (
              <li key={i} className="flex items-start gap-2 text-sm">
                <span className="mt-1 w-14 shrink-0 text-xs uppercase text-muted">{i === 0 ? "Hook" : b.kind === "voice" ? "Voice" : b.kind === "cta" ? "CTA" : "Text"}</span>
                {b.kind === "bridge" ? (
                  <input className="field !text-gold" value={b.text} aria-label="On-screen text" onChange={(e) => setBeats(episode.beats.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
                ) : (
                  <span className={`flex-1 ${b.kind === "cta" ? "font-semibold text-gold" : ""}`}>{b.text}{b.kind === "voice" && tl.items[i]?.audio && <span className="ml-2 text-xs text-gold">● voice</span>}</span>
                )}
                {b.kind !== "cta" && episode.beats.filter((x) => x.kind === "voice").length > (b.kind === "voice" ? 1 : 0) && (
                  <button className="mt-1 text-xs text-muted hover:text-white" aria-label={`Remove line ${i + 1}`} onClick={() => setBeats(episode.beats.filter((_, j) => j !== i))}>Remove</button>
                )}
              </li>
            ))}
          </ol>
        </section>

        <section className="card">
          <h3 className="font-semibold">B-roll</h3>
          <p className="mb-3 text-sm text-muted">Three scenes play behind the captions. Upload your own image for each, {canGenerate ? "generate one," : "or copy the prompt into an image tool,"} or keep the animated backdrop.</p>
          <ul className="space-y-3">
            {episode.scenes.map((s, i) => (
              <li key={s.id} className="rounded-lg border border-line p-3 text-sm">
                <p className="text-muted"><span className="font-semibold text-[#f3efe7]">Scene {i + 1}.</span> {s.prompt}</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <label className="btn btn-ghost cursor-pointer !py-1 text-xs">{images[i] ? "Replace image" : "Upload image"}
                    <input type="file" accept="image/*" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) setSceneImage(i, f); e.target.value = ""; }} />
                  </label>
                  {canGenerate && <button className="btn btn-ghost !py-1 text-xs" disabled={genBusy !== null} onClick={() => generate(i)}>{genBusy === s.id ? "Generating…" : "Generate image"}</button>}
                  <button className="btn btn-ghost !py-1 text-xs" onClick={() => copy(s.prompt, "Prompt")}>Copy prompt</button>
                  {images[i] && <button className="text-xs text-muted hover:text-white" onClick={() => setSceneImage(i, null)}>Remove image</button>}
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="card">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-semibold">Post caption</h3>
            <button className="btn btn-ghost !py-1 text-xs" onClick={() => copy(episode.postCaption, "Caption")}>Copy caption</button>
          </div>
          <textarea className="field mt-3 min-h-28" value={episode.postCaption} aria-label="Post caption" onChange={(e) => onChange({ ...episode, postCaption: e.target.value })} />
          <p className="mt-2 text-xs text-muted">If you use AI-generated images, check whether the platform asks you to label the post as AI-assisted.</p>
        </section>
      </div>
    </div>
  );
}
