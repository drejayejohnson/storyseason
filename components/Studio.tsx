"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CaptionStyle, Episode, Features, Look, MusicKind, Project, Role } from "@/lib/types";
import { Buffers, H, Music, SceneImage, W, buildTimeline, canExportMp4, drawFrame, exportMp4, exportRecorded, lineBufferKey, scheduleAudio } from "@/lib/render";
import { synthMusic } from "@/lib/audio";
import { MUSIC_KEY, audioKey, delBlob, getBlob, imageKey, lineKey, putBlob } from "@/lib/store";

const CAPTIONS: { id: CaptionStyle; label: string }[] = [
  { id: "bold", label: "Bold" },
  { id: "karaoke", label: "Word by word" },
  { id: "boxed", label: "Boxed" },
  { id: "minimal", label: "Minimal" },
];
const MUSIC: { id: MusicKind; label: string }[] = [
  { id: "none", label: "No music" },
  { id: "calm", label: "Calm" },
  { id: "hopeful", label: "Hopeful" },
  { id: "tense", label: "Tense" },
  { id: "upload", label: "My own track" },
];

function loadImage(blob: Blob): Promise<SceneImage> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ img, w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = () => resolve(null);
    img.src = URL.createObjectURL(blob);
  });
}

async function decode(blob: Blob): Promise<AudioBuffer | null> {
  const ctx = new AudioContext();
  try { return await ctx.decodeAudioData(await blob.arrayBuffer()); } catch { return null; } finally { await ctx.close(); }
}

/** Finds where speech starts and ends in a short recording, so a recorded line has no dead air around it. */
function speechBounds(buf: AudioBuffer): { from: number; dur: number } {
  const d = buf.getChannelData(0);
  let peak = 0;
  for (let i = 0; i < d.length; i += 8) peak = Math.max(peak, Math.abs(d[i]));
  const gate = Math.max(0.01, peak * 0.08);
  let a = 0;
  let b = d.length - 1;
  while (a < d.length && Math.abs(d[a]) < gate) a++;
  while (b > a && Math.abs(d[b]) < gate) b--;
  const from = Math.max(0, a / buf.sampleRate - 0.08);
  const to = Math.min(buf.duration, b / buf.sampleRate + 0.2);
  return to - from > 0.3 ? { from, dur: to - from } : { from: 0, dur: buf.duration };
}

interface Props {
  episode: Episode;
  project: Project;
  features: Features;
  onChange: (e: Episode) => void;
  onLook: (l: Look) => void;
  onNewHook: () => Promise<string>;
}

export default function Studio({ episode, project, features, onChange, onLook, onNewHook }: Props) {
  const pid = project.id;
  const look = project.look;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [images, setImages] = useState<SceneImage[]>([]);
  const [buffers, setBuffers] = useState<Buffers>({});
  const [music, setMusic] = useState<AudioBuffer | null>(null);
  const [musicVersion, setMusicVersion] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [scrub, setScrub] = useState(0);
  const [exporting, setExporting] = useState<number | null>(null);
  const [download, setDownload] = useState<{ url: string; size: number; ext: string } | null>(null);
  const [genBusy, setGenBusy] = useState<string | null>(null);
  const [hookBusy, setHookBusy] = useState(false);
  const [lineRec, setLineRec] = useState<string | null>(null);
  const [lineVersion, setLineVersion] = useState(0);
  const [msg, setMsg] = useState("");
  const play = useRef<{ ctx?: AudioContext; raf?: number }>({});
  const mic = useRef<{ rec?: MediaRecorder; stream?: MediaStream }>({});

  const tl = useMemo(() => buildTimeline(episode, project.answers), [episode, project.answers]);
  const seasonLength = project.season?.length ?? 5;
  const sceneIds = episode.scenes.map((s) => s.id).join("|");
  const audioKeys = [...new Set(tl.items.filter((i) => i.audio).map((i) => i.audio!.key))].sort().join("|");
  const musicLen = Math.ceil(tl.total);
  const mix: Music | null = useMemo(() => (music && look.music !== "none" ? { buffer: music, volume: look.musicVolume } : null), [music, look.music, look.musicVolume]);

  const draw = useCallback(
    (t: number) => {
      const ctx = canvasRef.current?.getContext("2d");
      if (ctx) drawFrame(ctx, t, tl, episode, project.offer, seasonLength, images, look.caption);
    },
    [tl, episode, project.offer, seasonLength, images, look.caption],
  );

  useEffect(() => {
    let live = true;
    Promise.all(episode.scenes.map((s) => getBlob(pid, imageKey(s.id)).then((b) => (b ? loadImage(b) : null)).catch(() => null))).then((x) => live && setImages(x));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sceneIds, pid]);

  useEffect(() => {
    let live = true;
    (async () => {
      const out: Buffers = {};
      for (const key of audioKeys ? audioKeys.split("|") : []) {
        const [a, b] = key.split(":");
        const blob = await (a === "line" ? getBlob(pid, lineKey(b)) : getBlob(pid, audioKey(a as Role, Number(b)))).catch(() => undefined);
        const buf = blob ? await decode(blob) : null;
        if (buf) out[key] = buf;
      }
      if (live) setBuffers(out);
    })();
    return () => { live = false; };
  }, [audioKeys, pid, lineVersion]);

  useEffect(() => {
    let live = true;
    (async () => {
      let buf: AudioBuffer | null = null;
      if (look.music === "upload") {
        const blob = await getBlob(pid, MUSIC_KEY).catch(() => undefined);
        buf = blob ? await decode(blob) : null;
      } else if (look.music !== "none") buf = await synthMusic(look.music, musicLen + 1).catch(() => null);
      if (live) setMusic(buf);
    })();
    return () => { live = false; };
  }, [look.music, musicLen, pid, musicVersion]);

  useEffect(() => { if (!playing && exporting === null) draw(scrub); }, [draw, scrub, playing, exporting]);

  const stop = useCallback(() => {
    cancelAnimationFrame(play.current.raf ?? 0);
    play.current.ctx?.close().catch(() => {});
    play.current = {};
    setPlaying(false);
  }, []);
  useEffect(() => stop, [stop]);
  useEffect(() => () => mic.current.stream?.getTracks().forEach((t) => t.stop()), []);

  function start() {
    const ctx = new AudioContext();
    const t0 = ctx.currentTime + 0.05;
    scheduleAudio(ctx, ctx.destination, tl, buffers, t0, mix);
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
    setMsg("");
    setExporting(0);
    try {
      const blob = canExportMp4()
        ? await exportMp4(canvasRef.current, tl, buffers, mix, draw, setExporting)
        : await exportRecorded(canvasRef.current, tl, buffers, mix, draw, setExporting);
      const ext = blob.type === "video/mp4" ? "mp4" : "webm";
      setDownload({ url: URL.createObjectURL(blob), size: blob.size, ext });
      if (ext === "webm") setMsg("This browser can't make MP4 files, so this is a WebM. Export from Chrome, Edge or a recent Safari to get an MP4 you can post directly.");
    } catch (e) {
      setMsg(`Export failed: ${e instanceof Error ? e.message : e}`);
    }
    setExporting(null);
  }

  async function setSceneImage(i: number, blob: Blob | null) {
    const id = episode.scenes[i].id;
    if (blob) await putBlob(pid, imageKey(id), blob); else await delBlob(pid, imageKey(id));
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

  async function newHook() {
    stop();
    setHookBusy(true);
    setMsg(await onNewHook());
    setScrub(0);
    setHookBusy(false);
  }

  const setBeats = (beats: Episode["beats"]) => onChange({ ...episode, beats });

  async function recordLine(beatId: string) {
    setMsg("");
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { setMsg("The microphone is blocked. Allow it in your browser to record this line."); return; }
    const rec = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(chunks, { type: rec.mimeType });
      const buf = await decode(blob);
      if (!buf || buf.duration < 0.3) { setMsg("That recording was too short. Try again."); return; }
      await putBlob(pid, lineKey(beatId), blob);
      setBeats(episode.beats.map((x) => (x.id === beatId ? { ...x, lineAudio: speechBounds(buf) } : x)));
      setLineVersion((v) => v + 1);
    };
    mic.current = { rec, stream };
    rec.start();
    setLineRec(beatId);
  }
  function stopLine() {
    try { mic.current.rec?.stop(); } catch {}
    setLineRec(null);
  }
  async function removeLineVoice(beatId: string) {
    await delBlob(pid, lineKey(beatId));
    setBeats(episode.beats.map((x) => (x.id === beatId ? { ...x, lineAudio: undefined } : x)));
  }
  async function removeBeat(beatId: string) {
    const b = episode.beats.find((x) => x.id === beatId);
    if (b?.lineAudio) await delBlob(pid, lineKey(beatId));
    setBeats(episode.beats.filter((x) => x.id !== beatId));
  }

  async function uploadMusic(file: File) {
    if (file.size > 20 * 1024 * 1024) { setMsg("That track is over 20 MB. Use a shorter clip or an MP3."); return; }
    await putBlob(pid, MUSIC_KEY, file);
    onLook({ ...look, music: "upload" });
    setMusicVersion((v) => v + 1);
  }

  const copy = (text: string, what: string) => navigator.clipboard.writeText(text).then(() => setMsg(`${what} copied.`), () => setMsg("Couldn't copy. Select the text and copy it by hand."));
  const voiceBeats = tl.items.filter((i) => i.beat.kind === "voice").length;
  const spokenLines = tl.items.filter((i) => i.beat.kind !== "voice" && i.audio && buffers[lineBufferKey(i.beat.id)]).length;
  const mp4 = canExportMp4();

  return (
    <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
      <div className="space-y-3">
        <canvas ref={canvasRef} width={W} height={H} className="w-full rounded-2xl border border-line bg-black" aria-label={`Preview of part ${episode.number}`} />
        <input type="range" min={0} max={tl.total} step={0.05} value={scrub} disabled={playing || exporting !== null} onChange={(e) => setScrub(Number(e.target.value))} className="w-full accent-[#f5b84a]" aria-label="Scrub through the episode" />
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-gold flex-1" disabled={exporting !== null} onClick={playing ? stop : start}>{playing ? "Stop" : "Play"}</button>
          <button className="btn btn-ghost flex-1" disabled={exporting !== null} onClick={doExport}>{exporting !== null ? `Exporting ${Math.round(exporting * 100)}%` : mp4 ? "Export MP4" : "Export video"}</button>
        </div>
        <p className="text-xs text-muted" data-testid="episode-meta">
          {Math.round(tl.total)} seconds · {tl.voiced} of {voiceBeats} lines in your recorded voice{tl.voiced < voiceBeats ? " (the rest play as captions)" : ""}{spokenLines ? ` · ${spokenLines} on-screen line${spokenLines > 1 ? "s" : ""} voiced` : ""}. {mp4 ? "Exports an MP4 ready for Instagram, TikTok and YouTube Shorts." : "This browser exports by recording the preview, which takes as long as the episode."}
        </p>
        {download && <a className="btn btn-gold w-full" href={download.url} download={`part-${episode.number}.${download.ext}`} data-testid="download">Download part {episode.number} ({download.ext.toUpperCase()}, {(download.size / 1e6).toFixed(1)} MB)</a>}
        {msg && <p role="status" className="text-xs text-gold">{msg}</p>}
      </div>

      <div className="space-y-5">
        <section className="card">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="font-semibold">The cut</h3>
              <p className="mb-3 text-sm text-muted">The first line is the hook. White lines are your words; gold lines are on-screen text you can edit and record.</p>
            </div>
            <button className="btn btn-ghost !py-1 text-xs" disabled={hookBusy || exporting !== null} onClick={newHook} data-testid="new-hook">{hookBusy ? "Recutting…" : "Try a different hook"}</button>
          </div>
          <ol className="space-y-2">
            {episode.beats.map((b, i) => (
              <li key={b.id} className="flex flex-wrap items-start gap-2 text-sm">
                <span className="mt-1 w-14 shrink-0 text-xs uppercase text-muted">{i === 0 ? "Hook" : b.kind === "voice" ? "Voice" : b.kind === "cta" ? "CTA" : "Text"}</span>
                {b.kind === "bridge" ? (
                  <input className="field min-w-40 flex-1 !text-gold" value={b.text} aria-label="On-screen text" onChange={(e) => setBeats(episode.beats.map((x) => (x.id === b.id ? { ...x, text: e.target.value } : x)))} />
                ) : (
                  <span className={`flex-1 ${b.kind === "cta" ? "font-semibold text-gold" : ""}`}>{b.text}{b.kind === "voice" && tl.items[i]?.audio && <span className="ml-2 text-xs text-gold">● voice</span>}</span>
                )}
                {b.kind !== "voice" && (
                  lineRec === b.id ? <button className="btn btn-danger !py-1 text-xs" onClick={stopLine}>Stop recording</button>
                    : b.lineAudio ? <button className="mt-1 text-xs text-gold hover:text-white" onClick={() => removeLineVoice(b.id)} aria-label={`Remove your voice from line ${i + 1}`}>● voice · remove</button>
                    : <button className="btn btn-ghost !py-1 text-xs" disabled={lineRec !== null || !b.text.trim()} onClick={() => recordLine(b.id)} aria-label={`Record line ${i + 1} in your voice`}>Record in my voice</button>
                )}
                {b.kind !== "cta" && episode.beats.filter((x) => x.kind === "voice").length > (b.kind === "voice" ? 1 : 0) && (
                  <button className="mt-1 text-xs text-muted hover:text-white" aria-label={`Remove line ${i + 1}`} onClick={() => removeBeat(b.id)}>Remove</button>
                )}
              </li>
            ))}
          </ol>
          <p className="mt-3 text-xs text-muted">Gold lines are silent until you record them. Press "Record in my voice", read the line out loud, then stop.</p>
        </section>

        <section className="card">
          <h3 className="font-semibold">Look and sound</h3>
          <p className="mb-3 text-sm text-muted">These apply to every part of this season.</p>
          <fieldset><legend className="label">Caption style</legend>
            <div className="flex flex-wrap gap-2">
              {CAPTIONS.map((c) => (
                <button key={c.id} type="button" aria-pressed={look.caption === c.id} onClick={() => onLook({ ...look, caption: c.id })}
                  className={`rounded-lg border px-3 py-2 text-sm ${look.caption === c.id ? "border-gold bg-gold/10 text-gold" : "border-line text-muted hover:bg-white/5"}`}>{c.label}</button>
              ))}
            </div></fieldset>
          <fieldset className="mt-4"><legend className="label">Background music</legend>
            <div className="flex flex-wrap items-center gap-2">
              {MUSIC.filter((m) => m.id !== "upload").map((m) => (
                <button key={m.id} type="button" aria-pressed={look.music === m.id} onClick={() => onLook({ ...look, music: m.id })}
                  className={`rounded-lg border px-3 py-2 text-sm ${look.music === m.id ? "border-gold bg-gold/10 text-gold" : "border-line text-muted hover:bg-white/5"}`}>{m.label}</button>
              ))}
              <label className={`cursor-pointer rounded-lg border px-3 py-2 text-sm ${look.music === "upload" ? "border-gold bg-gold/10 text-gold" : "border-line text-muted hover:bg-white/5"}`}>{look.music === "upload" ? "My own track (replace)" : "Upload my own track"}
                <input type="file" accept="audio/*" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadMusic(f); e.target.value = ""; }} />
              </label>
            </div>
            {look.music !== "none" && (
              <label className="mt-3 flex items-center gap-3 text-sm text-muted">Volume
                <input type="range" min={0} max={1} step={0.05} value={look.musicVolume} onChange={(e) => onLook({ ...look, musicVolume: Number(e.target.value) })} className="w-48 accent-[#f5b84a]" aria-label="Music volume" />
              </label>
            )}
            <p className="mt-2 text-xs text-muted">The built-in beds are generated in your browser, so there is nothing to license. Music drops under your voice. Only upload tracks you have the rights to use.</p>
          </fieldset>
        </section>

        <section className="card">
          <h3 className="font-semibold">B-roll</h3>
          <p className="mb-3 text-sm text-muted">Three scenes play behind the captions. Upload your own image for each, {features.images ? "generate one in your chosen visual style," : "copy the prompt into an image tool,"} or keep the animated backdrop.</p>
          <ul className="space-y-3">
            {episode.scenes.map((s, i) => (
              <li key={s.id} className="rounded-lg border border-line p-3 text-sm">
                <p className="text-muted"><span className="font-semibold text-[#f3efe7]">Scene {i + 1}.</span> {s.prompt}</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <label className="btn btn-ghost cursor-pointer !py-1 text-xs">{images[i] ? "Replace image" : "Upload image"}
                    <input type="file" accept="image/*" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) setSceneImage(i, f); e.target.value = ""; }} />
                  </label>
                  {features.images && <button className="btn btn-ghost !py-1 text-xs" disabled={genBusy !== null} onClick={() => generate(i)}>{genBusy === s.id ? "Generating…" : images[i] ? "Generate another" : "Generate image"}</button>}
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
