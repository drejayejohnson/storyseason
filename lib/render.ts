import type { Answer, Beat, Episode, Offer, Role, Segment } from "./types";
import { STYLES, keywordOf, wordCount } from "./planner";

export const W = 720;
export const H = 1280;

export interface TimelineItem {
  beat: Beat;
  start: number;
  dur: number;
  audio?: { role: Role; start: number; end: number };
}
export interface Timeline {
  items: TimelineItem[];
  total: number;
  voiced: number;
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
    if (found && found.answer.hasAudio && found.seg.start != null && found.seg.end != null && found.seg.end > found.seg.start) {
      audio = { role: found.seg.role, start: found.seg.start, end: found.seg.end };
      dur = found.seg.end - found.seg.start + 0.12;
      voiced++;
    }
    if (beat.kind === "cta") dur = 3.5;
    const item = { beat, start: t, dur, audio };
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

function chunks(text: string, size: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < words.length; i += size) out.push(words.slice(i, i + size).join(" "));
  return out.length ? out : [""];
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
    } else {
      const bridge = item.beat.kind === "bridge";
      const parts = chunks(item.beat.text, bridge ? 9 : 6);
      const idx = Math.min(parts.length - 1, Math.floor(((t - item.start) / item.dur) * parts.length));
      ctx.font = bridge ? "italic 600 46px Georgia, serif" : "800 56px system-ui, sans-serif";
      const lines = wrap(ctx, parts[Math.max(0, idx)], W - 120);
      const lh = bridge ? 60 : 70;
      const y0 = H * 0.7 - ((lines.length - 1) * lh) / 2;
      lines.forEach((l, i) => {
        ctx.lineWidth = 10;
        ctx.strokeStyle = "rgba(0,0,0,0.75)";
        ctx.lineJoin = "round";
        ctx.strokeText(l, W / 2, y0 + i * lh);
        ctx.fillStyle = bridge ? "#f5b84a" : "#fff";
        ctx.fillText(l, W / 2, y0 + i * lh);
      });
    }
  }

  if (offer.coachName) {
    ctx.textAlign = "center";
    ctx.font = "500 26px system-ui, sans-serif";
    ctx.fillStyle = "rgba(255,255,255,0.8)";
    ctx.fillText(offer.coachName, W / 2, H - 70);
  }
}

export type Buffers = Partial<Record<Role, AudioBuffer>>;

export function scheduleAudio(ctx: AudioContext, dest: AudioNode, tl: Timeline, buffers: Buffers, t0: number): AudioBufferSourceNode[] {
  const out: AudioBufferSourceNode[] = [];
  for (const it of tl.items) {
    if (!it.audio) continue;
    const buf = buffers[it.audio.role];
    if (!buf) continue;
    const from = Math.max(0, Math.min(it.audio.start, buf.duration - 0.05));
    const len = Math.max(0.05, Math.min(it.audio.end, buf.duration) - from);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const gain = ctx.createGain();
    const at = t0 + it.start;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(1, at + 0.03);
    gain.gain.setValueAtTime(1, at + Math.max(0.04, len - 0.04));
    gain.gain.linearRampToValueAtTime(0, at + len);
    src.connect(gain).connect(dest);
    src.start(at, from, len);
    out.push(src);
  }
  return out;
}

export async function exportVideo(
  canvas: HTMLCanvasElement,
  tl: Timeline,
  buffers: Buffers,
  draw: (t: number) => void,
  onProgress: (p: number) => void,
): Promise<Blob> {
  const actx = new AudioContext();
  const dest = actx.createMediaStreamDestination();
  const stream = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const mime = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find((m) => MediaRecorder.isTypeSupported(m)) ?? "";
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
  const sources = scheduleAudio(actx, dest, tl, buffers, t0);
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
  return new Blob(parts, { type: "video/webm" });
}
