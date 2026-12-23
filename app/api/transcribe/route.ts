import { allow, capped, json, requireUser } from "@/lib/auth";
import { workersAi } from "@/lib/cf";

export const maxDuration = 120;

interface W { word?: string; start?: number; end?: number }

function toBase64(buf: ArrayBuffer) {
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function wordsOf(out: Record<string, unknown>): W[] {
  const top = (out.words as W[] | undefined) ?? [];
  if (top.length) return top;
  const segs = (out.segments as { words?: W[] }[] | undefined) ?? [];
  return segs.flatMap((s) => s.words ?? []);
}

/** Speech to text with a start and end time for every word. */
export async function POST(req: Request) {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  const ai = workersAi();
  if (!ai) return json({ error: "no_transcriber", message: "Transcription isn't available here." }, 501);
  const audio = await req.arrayBuffer();
  if (!audio.byteLength) return json({ error: "empty" }, 400);
  if (audio.byteLength > 20 * 1024 * 1024) return json({ error: "too_large", message: "That recording is over 20 MB. Keep answers under about 10 minutes." }, 413);
  if (!(await allow(user, "transcribe"))) return capped();
  try {
    let out = await ai.run("@cf/openai/whisper-large-v3-turbo", { audio: toBase64(audio) });
    let words = wordsOf(out);
    if (!words.length) {
      out = await ai.run("@cf/openai/whisper", { audio: [...new Uint8Array(audio)] });
      words = wordsOf(out);
    }
    const clean = words
      .filter((w) => w.word?.trim() && typeof w.start === "number" && typeof w.end === "number")
      .map((w) => ({ t: w.word!.trim(), s: Math.round(w.start! * 1000) / 1000, e: Math.round(Math.max(w.end!, w.start! + 0.05) * 1000) / 1000 }));
    return json({ text: String(out.text ?? "").trim(), words: clean });
  } catch (err) {
    console.error("transcribe failed", err);
    return json({ error: "transcribe_failed", message: err instanceof Error ? err.message : String(err) }, 502);
  }
}
