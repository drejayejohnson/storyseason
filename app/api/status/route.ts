import { connection } from "next/server";
import { hasAiKey, imageModel } from "@/lib/ai";

export async function GET() {
  await connection(); // read the keys at request time, not at build time
  return Response.json({ ai: hasAiKey(), images: hasAiKey() && Boolean(imageModel()) });
}
