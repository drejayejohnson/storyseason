import type { Answer, Beat, CaptionStyle, Episode, Offer, Role, Segment } from "./types";
import { STYLES, keywordOf, wordCount } from "./planner";

export const W = 720;
export const H = 1280;

export interface TimedWord { t: string; at: number; end: number }
export interface TimelineItem {
  beat: Beat;
  start: number;
  dur: number;
  /** Which decoded recording to play, and the part of it to use. */
  audio?: { key: string; start: number; end: number };
  /** Caption words with times relative to the start of this item. */
  words: TimedWord[];
}
export interface Timeline {
  items: TimelineItem[];
  total: number;
  voiced: number;
}

export const takeKey = (role: Role, take = 0) => `${role}:${take}`;
export const lineBufferKey = (beatId: string) => `line:${beatId}`;

function evenWords(text: string, dur: number): TimedWord[] {
  const ws = text.split(/\s+/).filter(Boolean);
  const step = dur / Math.max(1, ws.length);
  return ws.map((t, i) => ({ t, at: i * step, end: (i + 1) * step }));
}

export function buildTimeline(ep: Episode, answers: Record<Role, Answer>): Timeline {
  const segs = new Map<string, { seg: Segment; answer: Answer }>();
  (Object.values(answers) as Answer[]).forEach((a) => a.segments.forEach((seg) => segs.set(seg.id, { seg, answer: a })));
  let t = 0.3;
  let voiced = 0;
  const items: TimelineItem[] = ep.beats.map((beat) => {
    const found = beat.segmentId ? segs.get(beat.segmentId) : undefined;
    let dur = Math.max(1.6, wordCount(beat.text) / 2.7);
    let audio: TimelineItem["audio"];
    let words: TimedWord[] | undefined;
    if (found && found.answer.hasAudio && found.seg.start != null && found.seg.end != null && found.seg.end > found.seg.start) {
      const seg = found.seg;
      // A little air before the first word and after the last one keeps the cut from sounding clipped.
      const from = Math.max(0, seg.start! - (seg.words ? 0.06 : 0));
      const to = seg.end! + (seg.words ? 0.14 : 0);
      audio = { key: takeKey(seg.role, seg.take ?? 0), start: from, end: to };
      dur = to - from + 0.1;
      if (seg.words?.length) words = seg.words.map((w) => ({ t: w.t, at: Math.max(0, w.s - from), end: w.e - from }));
      voiced++;
    } else if (beat.lineAudio) {
      audio = { key: lineBufferKey(beat.id), start: beat.lineAudio.from, end: beat.lineAudio.from + beat.lineAudio.dur };
      dur = beat.lineAudio.dur + 0.25;
    }
    if (beat.kind === "cta" && !beat.lineAudio) dur = 3.5;
    const item = { beat, start: t, dur, audio, words: words ?? evenWords(beat.text, dur) };
    t += dur;
    return item;
  });
  return { items, total: t + 0.8, voiced };
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const w of text.split(/\s+/)) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width > maxW && line) {
      lines.push(line);
      line = w;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

function cover(ctx: CanvasRenderingContext2D, img: CanvasImageSource, iw: number, ih: number, zoom: number, panX: number) {
  const s = Math.max(W / iw, H / ih) * zoom;
  const dw = iw * s;
  const dh = ih * s;
  ctx.drawImage(img, (W - dw) / 2 + panX, (H - dh) / 2, dw, dh);
}

function backdrop(ctx: CanvasRenderingContext2D, t: number, style: Offer["style"], scene: number) {
  const [c0, c1, c2] = STYLES[style].colors;
  const g = ctx.createLinearGradient(0, 0, W * 0.3, H);
  g.addColorStop(0, c0);
  g.addColorStop(1, c1);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 3; i++) {
    const a = t * 0.12 + i * 2.1 + scene * 1.3;
    const x = W / 2 + Math.cos(a) * W * 0.35;
    const y = H * (0.3 + 0.2 * i) + Math.sin(a * 1.3) * 120;
    const r = 340 + i * 60;
    const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, c2 + "55");
    rg.addColorStop(1, c2 + "00");
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, W, H);
  }
}

export type SceneImage = { img: HTMLImageElement; w: number; h: number } | null;

export function drawFrame(
  ctx: CanvasRenderingContext2D,
  t: number,
  tl: Timeline,
  ep: Episode,
  offer: Offer,
  seasonLength: number,
  images: SceneImage[],
  style: CaptionStyle = "bold",
) {
  const n = Math.max(1, ep.scenes.length);
  const sceneLen = tl.total / n;
  const scene = Math.min(n - 1, Math.floor(t / sceneLen));
  const p = (t - scene * sceneLen) / sceneLen;
  const im = images[scene];
  if (im) cover(ctx, im.img, im.w, im.h, 1.04 + p * 0.1, (scene % 2 ? 1 : -1) * p * 24);
  else backdrop(ctx, t, offer.style, scene);

  const shade = ctx.createLinearGradient(0, 0, 0, H);
  shade.addColorStop(0, "rgba(0,0,0,0.55)");
  shade.addColorStop(0.3, "rgba(0,0,0,0.1)");
  shade.addColorStop(0.55, "rgba(0,0,0,0.35)");
  shade.addColorStop(1, "rgba(0,0,0,0.85)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, W, H);

  // progress
  ctx.fillStyle = "rgba(255,255,255,0.25)";
  ctx.fillRect(40, 44, W - 80, 6);
  ctx.fillStyle = "#f5b84a";
  ctx.fillRect(40, 44, (W - 80) * Math.min(1, t / tl.total), 6);

  // episode badge and title
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.font = "700 26px system-ui, sans-serif";
  ctx.fillStyle = "#f5b84a";
  ctx.fillText(`PART ${ep.number} OF ${seasonLength}`, 40, 104);
  ctx.font = "600 34px system-ui, sans-serif";
  ctx.fillStyle = "#fff";
  wrap(ctx, ep.title, W - 80).slice(0, 2).forEach((l, i) => ctx.fillText(l, 40, 148 + i * 42));

  const item = tl.items.find((it) => t >= it.start && t < it.start + it.dur) ?? (t >= tl.total - 0.8 ? tl.items[tl.items.length - 1] : undefined);
  if (item) {
    ctx.textAlign = "center";
    if (item.beat.kind === "cta") {
      const kw = keywordOf(offer);
      ctx.font = "600 40px system-ui, sans-serif";
      ctx.fillStyle = "#fff";
      ctx.fillText("Want the details?", W / 2, H * 0.6);
      ctx.font = "800 64px system-ui, sans-serif";
      const label = `Comment ${kw}`;
      const bw = ctx.measureText(label).width + 80;
      ctx.fillStyle = "#f5b84a";
      ctx.beginPath();
      ctx.roundRect((W - bw) / 2, H * 0.64, bw, 110, 24);
      ctx.fill();
      ctx.fillStyle = "#1a1206";
      ctx.fillText(label, W / 2, H * 0.64 + 76);
    } else caption(ctx, item, t - item.start, style);
  }

  if (offer.coachName) {
    ctx.textAlign = "center";
    ctx.font = "500 26px system-ui, sans-serif";
    ctx.fillStyle = "rgba(255,255,255,0.8)";
    ctx.fillText(offer.coachName, W / 2, H - 70);
  }
}

export type Buffers = Record<string, AudioBuffer>;

/** Draws the words on screen for one line, in the chosen caption style. */
function caption(ctx: CanvasRenderingContext2D, item: TimelineItem, rel: number, style: CaptionStyle) {
  const bridge = item.beat.kind === "bridge";
  const size = bridge ? 9 : style === "minimal" ? 8 : 6;
  let active = -1;
  item.words.forEach((w, i) => { if (w.at <= rel) active = i; });
  const group = Math.floor(Math.max(0, active) / size);
  const words = item.words.slice(group * size, group * size + size);
  const activeInGroup = active - group * size;

  ctx.textAlign = "left";
  ctx.font = bridge ? "italic 600 46px Georgia, serif" : style === "minimal" ? "500 40px system-ui, sans-serif" : style === "boxed" ? "700 50px system-ui, sans-serif" : "800 56px system-ui, sans-serif";
  const lh = bridge ? 60 : style === "minimal" ? 52 : style === "boxed" ? 78 : 70;
  const space = ctx.measureText(" ").width;
  const maxW = W - 120;
  const lines: { i: number; w: number; text: string }[][] = [[]];
  let lineW = 0;
  words.forEach((word, i) => {
    const w = ctx.measureText(word.t).width;
    if (lineW + w > maxW && lines[lines.length - 1].length) { lines.push([]); lineW = 0; }
    lines[lines.length - 1].push({ i, w, text: word.t });
    lineW += w + space;
  });
  const yMid = style === "minimal" && !bridge ? H * 0.8 : H * 0.7;
  const y0 = yMid - ((lines.length - 1) * lh) / 2;
  lines.forEach((line, li) => {
    const total = line.reduce((a, x) => a + x.w, 0) + space * (line.length - 1);
    let x = (W - total) / 2;
    const y = y0 + li * lh;
    if (style === "boxed" && !bridge) {
      ctx.fillStyle = "rgba(0,0,0,0.78)";
      ctx.beginPath();
      ctx.roundRect(x - 22, y - 52, total + 44, 70, 14);
      ctx.fill();
    }
    for (const word of line) {
      if (style !== "boxed" || bridge) {
        ctx.lineWidth = style === "minimal" && !bridge ? 6 : 10;
        ctx.strokeStyle = "rgba(0,0,0,0.75)";
        ctx.lineJoin = "round";
        ctx.strokeText(word.text, x, y);
      }
      const spokenNow = style === "karaoke" && !bridge && word.i === activeInGroup;
      ctx.fillStyle = bridge || spokenNow ? "#f5b84a" : "#fff";
      ctx.fillText(word.text, x, y);
      x += word.w + space;
    }
  });
}

export interface Music { buffer: AudioBuffer; volume: number }

/** Schedules every voice clip and the music bed. Works for live playback and for offline rendering. */
export function scheduleAudio(ctx: BaseAudioContext, dest: AudioNode, tl: Timeline, buffers: Buffers, t0: number, music?: Music | null): AudioScheduledSourceNode[] {
  const out: AudioScheduledSourceNode[] = [];
  for (const it of tl.items) {
    if (!it.audio) continue;
    const buf = buffers[it.audio.key];
    if (!buf) continue;
    const from = Math.max(0, Math.min(it.audio.start, buf.duration - 0.05));
    const len = Math.max(0.05, Math.min(it.audio.end, buf.duration) - from);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const gain = ctx.createGain();
    const at = t0 + it.start;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(1, at + 0.03);
    gain.gain.setValueAtTime(1, at + Math.max(0.04, len - 0.05));
    gain.gain.linearRampToValueAtTime(0, at + len);
    src.connect(gain).connect(dest);
    src.start(at, from, len);
    out.push(src);
  }
  if (music && music.volume > 0) {
    const src = ctx.createBufferSource();
    src.buffer = music.buffer;
    src.loop = true;
    const gain = ctx.createGain();
    const full = music.volume * 0.5;
    const ducked = music.volume * 0.16;
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(full, t0 + 0.4);
    // The music drops under every spoken line and comes back up between them.
    let level = full;
    for (const it of tl.items) {
      const want = it.audio && buffers[it.audio.key] ? ducked : full;
      if (want === level) continue;
      const at = t0 + Math.max(0.45, it.start - 0.15);
      gain.gain.setValueAtTime(level, at);
      gain.gain.linearRampToValueAtTime(want, at + 0.3);
      level = want;
    }
    gain.gain.setValueAtTime(level, t0 + tl.total - 0.9);
    gain.gain.linearRampToValueAtTime(0, t0 + tl.total);
    src.connect(gain).connect(dest);
    src.start(t0);
    src.stop(t0 + tl.total);
    out.push(src);
  }
  return out;
}

export const canExportMp4 = () => typeof VideoEncoder !== "undefined";

/** Renders the episode to an MP4 (H.264 video, AAC audio) frame by frame, faster than real time. */
export async function exportMp4(canvas: HTMLCanvasElement, tl: Timeline, buffers: Buffers, music: Music | null, draw: (t: number) => void, onProgress: (p: number) => void): Promise<Blob> {
  const { Output, Mp4OutputFormat, BufferTarget, CanvasSource, AudioBufferSource, canEncodeAudio } = await import("mediabunny");
  if (!(await canEncodeAudio("aac"))) {
    const { registerAacEncoder } = await import("@mediabunny/aac-encoder");
    registerAacEncoder();
  }
  const rate = 48000;
  const off = new OfflineAudioContext(2, Math.ceil(tl.total * rate), rate);
  scheduleAudio(off, off.destination, tl, buffers, 0, music);
  const mix = await off.startRendering();

  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target: new BufferTarget() });
  const video = new CanvasSource(canvas, { codec: "avc", bitrate: 5_000_000, keyFrameInterval: 2 });
  const audio = new AudioBufferSource({ codec: "aac", bitrate: 128_000 });
  output.addVideoTrack(video, { frameRate: 30 });
  output.addAudioTrack(audio);
  await output.start();
  const frames = Math.ceil(tl.total * 30);
  for (let i = 0; i < frames; i++) {
    draw(Math.min(i / 30, tl.total));
    await video.add(i / 30, 1 / 30);
    if (i % 15 === 0) {
      onProgress((i / frames) * 0.95);
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  await audio.add(mix);
  await output.finalize();
  onProgress(1);
  return new Blob([output.target.buffer!], { type: "video/mp4" });
}

/** Fallback for browsers without a video encoder: records the preview in real time. */
export async function exportRecorded(
  canvas: HTMLCanvasElement,
  tl: Timeline,
  buffers: Buffers,
  music: Music | null,
  draw: (t: number) => void,
  onProgress: (p: number) => void,
): Promise<Blob> {
  const actx = new AudioContext();
  const dest = actx.createMediaStreamDestination();
  const stream = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const mime = ["video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find((m) => MediaRecorder.isTypeSupported(m)) ?? "";
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 4_000_000 } : undefined);
  const parts: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  const done = new Promise<void>((r) => (rec.onstop = () => r()));
  // A silent oscillator keeps the audio track alive for episodes with no voice clips.
  const osc = actx.createOscillator();
  const mute = actx.createGain();
  mute.gain.value = 0;
  osc.connect(mute).connect(dest);
  osc.start();
  const t0 = actx.currentTime + 0.1;
  const sources = scheduleAudio(actx, dest, tl, buffers, t0, music);
  draw(0);
  rec.start(250);
  await new Promise<void>((resolve) => {
    const tick = () => {
      const t = actx.currentTime - t0;
      draw(Math.max(0, Math.min(t, tl.total)));
      onProgress(Math.min(1, t / tl.total));
      if (t >= tl.total) resolve();
      else setTimeout(tick, 1000 / 30);
    };
    tick();
  });
  rec.stop();
  await done;
  sources.forEach((s) => s.disconnect());
  osc.stop();
  await actx.close();
  return new Blob(parts, { type: mime.startsWith("video/mp4") ? "video/mp4" : "video/webm" });
}
