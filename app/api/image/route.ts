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
    const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({
        model: imageModelId(),
        modalities: ["image", "text"],
        image_config: { aspect_ratio: "9:16" },
        messages: [{ role: "user", content: `Create one vertical 9:16 image with no text, captions, watermarks or logos: ${prompt.slice(0, 1500)}` }],
      }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: { message?: string }; choices?: { message?: { images?: { image_url?: { url?: string } }[] } }[] };
    const dataUrl = body.choices?.[0]?.message?.images?.[0]?.image_url?.url;
    if (!res.ok || !dataUrl) return json({ error: "image_failed", message: body.error?.message || `The image model returned no image (status ${res.status}).` }, 502);
    return json({ dataUrl });
  } catch (err) {
    console.error("image failed", err);
    return json({ error: "image_failed", message: err instanceof Error ? err.message : String(err) }, 502);
  }
}
