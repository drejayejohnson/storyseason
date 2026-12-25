import { allow, capped, json, requireUser } from "@/lib/auth";
import { hasAiKey, imageModelId } from "@/lib/ai";

export const maxDuration = 120;

/** Generates one 9:16 B-roll image through OpenRouter and returns it as a data URL. */
export async function POST(req: Request) {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  if (!hasAiKey()) return json({ error: "no_key" }, 501);
  const { prompt } = (await req.json().catch(() => ({}))) as { prompt?: string };
  if (!prompt?.trim()) return json({ error: "no_prompt" }, 400);
  if (!(await allow(user, "image"))) return capped();
  try {
    const res = await fetch("https://openrouter.ai/api/v1/images", {
      method: "POST",
      headers: { authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({
        model: imageModelId(),
        prompt: `One vertical image with no text, captions, watermarks or logos: ${prompt.slice(0, 1500)}`,
        aspect_ratio: "9:16",
      }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: { message?: string }; data?: { b64_json?: string; url?: string; media_type?: string }[] };
    const image = body.data?.[0];
    let dataUrl = image?.b64_json ? `data:${image.media_type || "image/png"};base64,${image.b64_json}` : "";
    if (!dataUrl && image?.url) {
      // Some providers answer with a download link instead of the image itself.
      const file = await fetch(image.url);
      const bytes = new Uint8Array(await file.arrayBuffer());
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      dataUrl = `data:${file.headers.get("content-type") || "image/png"};base64,${btoa(bin)}`;
    }
    if (!res.ok || !dataUrl) return json({ error: "image_failed", message: body.error?.message || `The image model returned no image (status ${res.status}).` }, 502);
    return json({ dataUrl });
  } catch (err) {
    console.error("image failed", err);
    return json({ error: "image_failed", message: err instanceof Error ? err.message : String(err) }, 502);
  }
}
