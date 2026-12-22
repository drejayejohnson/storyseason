import { generateImage } from "ai";
import { hasAiKey, imageModel } from "@/lib/ai";

export const maxDuration = 120;

export async function POST(req: Request) {
  if (!hasAiKey() || !imageModel()) return Response.json({ error: "no_image_model" }, { status: 501 });
  const { prompt } = (await req.json()) as { prompt: string };
  if (!prompt?.trim()) return Response.json({ error: "no_prompt" }, { status: 400 });
  try {
    const { image } = await generateImage({ model: imageModel(), prompt, aspectRatio: "9:16" });
    return Response.json({ dataUrl: `data:${image.mediaType};base64,${image.base64}` });
  } catch (err) {
    console.error("image failed", err);
    return Response.json({ error: "image_failed", message: err instanceof Error ? err.message : String(err) }, { status: 502 });
  }
}
