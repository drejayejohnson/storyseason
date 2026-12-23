import type { MusicKind, Word } from "./types";

const TARGET_RATE = 16000;

/** Decodes any recording the browser can play into mono 16 kHz samples. */
export async function decodeToMono(blob: Blob): Promise<Float32Array> {
  const ctx = new AudioContext();
  let decoded: AudioBuffer;
  try {
    decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
  } finally {
    await ctx.close();
  }
  const frames = Math.max(1, Math.ceil(decoded.duration * TARGET_RATE));
  const off = new OfflineAudioContext(1, frames, TARGET_RATE);
  const src = off.createBufferSource();
  src.buffer = decoded;
  src.connect(off.destination);
  src.start();
  return (await off.startRendering()).getChannelData(0);
}

function wav(samples: Float32Array): Blob {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF"); v.setUint32(4, 36 + samples.length * 2, true); str(8, "WAVE"); str(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, TARGET_RATE, true); v.setUint32(28, TARGET_RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, "data"); v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 0x7fff, true);
  return new Blob([buf], { type: "audio/wav" });
}

/** Splits long audio into pieces of at most ~75 seconds, cutting at the quietest moment near each boundary so no word is split. */
function splitPoints(samples: Float32Array): number[] {
  const max = 75 * TARGET_RATE;
  const search = 15 * TARGET_RATE;
  const win = Math.round(0.25 * TARGET_RATE);
  const cuts = [0];
  while (samples.length - cuts[cuts.length - 1] > max) {
    const from = cuts[cuts.length - 1] + max - search;
    let best = from;
    let bestEnergy = Infinity;
    for (let i = from; i + win < from + search; i += win >> 1) {
      let e = 0;
      for (let j = i; j < i + win; j += 4) e += samples[j] * samples[j];
      if (e < bestEnergy) { bestEnergy = e; best = i + (win >> 1); }
    }
    cuts.push(best);
  }
  cuts.push(samples.length);
  return cuts;
}

/** Sends a recording for transcription and returns every word with its time in the recording. */
export async function transcribe(blob: Blob, onProgress?: (done: number, of: number) => void): Promise<{ words: Word[]; duration: number }> {
  const samples = await decodeToMono(blob);
  const cuts = splitPoints(samples);
  const words: Word[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    onProgress?.(i, cuts.length - 1);
    const offset = cuts[i] / TARGET_RATE;
    const res = await fetch("/api/transcribe", { method: "POST", headers: { "content-type": "audio/wav" }, body: wav(samples.subarray(cuts[i], cuts[i + 1])) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.message || body.error || `Transcription failed (${res.status})`);
    for (const w of body.words as Word[]) words.push({ t: w.t, s: w.s + offset, e: w.e + offset });
  }
  return { words, duration: samples.length / TARGET_RATE };
}

/* ---------- music beds, synthesised in the browser so there is nothing to license ---------- */

const BEDS: Record<Exclude<MusicKind, "none" | "upload">, { chords: number[][]; bar: number; wave: OscillatorType; cutoff: number; pulse: number }> = {
  calm: { chords: [[220, 261.63, 329.63], [174.61, 220, 261.63], [130.81, 196, 261.63], [196, 246.94, 293.66]], bar: 4, wave: "sine", cutoff: 900, pulse: 0 },
  hopeful: { chords: [[261.63, 329.63, 392], [196, 246.94, 392], [220, 261.63, 329.63], [174.61, 261.63, 349.23]], bar: 3, wave: "triangle", cutoff: 1600, pulse: 2 },
  tense: { chords: [[146.83, 174.61, 220], [146.83, 174.61, 233.08], [130.81, 155.56, 196], [146.83, 164.81, 220]], bar: 3.5, wave: "sawtooth", cutoff: 520, pulse: 4 },
};

export async function synthMusic(kind: Exclude<MusicKind, "none" | "upload">, seconds: number, sampleRate = 48000): Promise<AudioBuffer> {
  const bed = BEDS[kind];
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * sampleRate), sampleRate);
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = bed.cutoff;
  const master = ctx.createGain();
  master.gain.value = 0.5;
  filter.connect(master).connect(ctx.destination);
  for (let bar = 0; bar * bed.bar < seconds; bar++) {
    const t = bar * bed.bar;
    const chord = bed.chords[bar % bed.chords.length];
    chord.forEach((f, i) => {
      for (const detune of [-5, 5]) {
        const osc = ctx.createOscillator();
        osc.type = bed.wave;
        osc.frequency.value = f;
        osc.detune.value = detune;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.09, t + bed.bar * 0.3);
        g.gain.linearRampToValueAtTime(0, t + bed.bar * 1.15);
        const pan = ctx.createStereoPanner();
        pan.pan.value = (i - 1) * 0.4 + detune / 25;
        osc.connect(g).connect(pan).connect(filter);
        osc.start(t);
        osc.stop(t + bed.bar * 1.2);
      }
    });
    // A soft low pulse gives the hopeful and tense beds some forward motion.
    for (let p = 0; p < bed.pulse; p++) {
      const at = t + (p * bed.bar) / bed.pulse;
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = chord[0] / 2;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(0.16, at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.45);
      osc.connect(g).connect(master);
      osc.start(at);
      osc.stop(at + 0.5);
    }
  }
  return ctx.startRendering();
}
