import { generateText, Output } from "ai";
import { z } from "zod";
import { allow, capped, json, requireUser } from "@/lib/auth";
import { hasAiKey, storyModel } from "@/lib/ai";
import { ROLE_META } from "@/lib/planner";
import type { Role } from "@/lib/types";

const SYSTEM = `You are interviewing a coach to collect a true story for a short video. You have their answer to one question.
Suggest follow-up questions that would pull out what a good short story needs and this answer lacks: a concrete moment (where, when), what they felt, exact words someone said, a number that shows the stakes, or what changed afterwards.
Rules:
- Return at most 2 questions, each under 18 words, spoken the way a friendly interviewer would ask.
- Refer to details they actually mentioned. Never suggest facts or put words in their mouth.
- If the answer already has a clear moment, a feeling and a result, return an empty list.`;

export async function POST(req: Request) {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  if (!hasAiKey()) return json({ error: "no_key" }, 501);
  const { role, transcript } = (await req.json().catch(() => ({}))) as { role?: Role; transcript?: string };
  if (!role || !ROLE_META[role] || !transcript?.trim()) return json({ error: "bad_request" }, 400);
  if (!(await allow(user, "followup"))) return capped();
  try {
    const { output } = await generateText({
      model: storyModel(),
      system: SYSTEM,
      prompt: `Question asked: ${ROLE_META[role].question}\n\nTheir answer:\n${transcript.slice(0, 8000)}`,
      output: Output.object({ schema: z.object({ questions: z.array(z.string()) }) }),
    });
    return json({ questions: output.questions.map((q) => q.trim()).filter(Boolean).slice(0, 2) });
  } catch (err) {
    console.error("followup failed", err);
    return json({ error: "ai_failed", message: err instanceof Error ? err.message : String(err) }, 502);
  }
}
