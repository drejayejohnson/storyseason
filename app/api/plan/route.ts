import { generateText, Output } from "ai";
import { z } from "zod";
import { allow, capped, requireUser } from "@/lib/auth";
import { hasAiKey, storyModel } from "@/lib/ai";
import { ROLES, ROLE_META, STYLES, assemble, keywordOf } from "@/lib/planner";
import type { Answer, Offer, Role } from "@/lib/types";

export const maxDuration = 120;

const role = z.enum(["origin", "enemy", "proof", "objection", "invitation"]);

const schema = z.object({
  stories: z.array(z.object({ role, title: z.string(), summary: z.string(), quote: z.string() })),
  episodes: z.array(
    z.object({
      role,
      title: z.string().describe("Short episode title, under 8 words, no clickbait"),
      hookSegmentId: z.string().describe("The id of the single segment that should open the episode"),
      segmentIds: z.array(z.string()).describe("Ids of the other segments to keep, in the order they should be heard"),
      bridge: z.string().describe("Optional on-screen line of at most 10 words placed right after the hook. Empty string if not needed"),
      cliffhanger: z.string().describe("On-screen closing line of at most 18 words that opens a loop for the next part. Empty string for the last episode"),
      postCaption: z.string().describe("Caption for the post, 2 to 4 short lines"),
      scenePrompts: z.array(z.string()).describe("Exactly 3 B-roll image descriptions that illustrate the story, without any text in the image and without showing the coach's face"),
    }),
  ),
});

const SYSTEM = `You are a story editor for short vertical videos. A coach has recorded answers to five interview questions. You cut each answer into one episode of a five-part series.

Rules:
- You may only use the coach's own words. You select whole segments by id. Never rewrite, merge or invent spoken words.
- Each episode opens with its strongest single segment (the hook): a concrete moment, a number, or a turning point. Never open on a generic statement.
- After the hook, keep the segments that tell the story in an order a listener can follow. Cut filler, repetition and throat-clearing. Aim for 70 to 110 spoken words per episode, counting the hook.
- Only use segments from the answer that matches the episode's role.
- The cliffhanger is on-screen text, not speech. It must raise a real question that the next episode answers. Do not exaggerate or promise anything the transcript does not support.
- Do not invent facts, results, client names or numbers. Stories, titles and captions must stay within what the coach said.
- The final episode (invitation) ends with a call to comment a keyword, added by the app. Its caption should invite the comment plainly.
- Write in plain, natural language. No hype words, no emoji, no hashtags.`;

export async function POST(req: Request) {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  if (!hasAiKey()) return Response.json({ error: "no_key" }, { status: 501 });
  const { offer, answers, only, avoid } = (await req.json()) as { offer: Offer; answers: Record<Role, Answer>; only?: Role; avoid?: string[] };
  const all = ROLES.filter((r) => answers[r]?.segments?.length);
  const answered = only ? all.filter((r) => r === only) : all;
  if (!answered.length) return Response.json({ error: "no_answers" }, { status: 400 });
  if (!(await allow(user, "plan"))) return capped();

  const interview = answered
    .map((r) => {
      const lines = answers[r].segments.map((s) => `[${s.id}] ${s.text}`).join("\n");
      return `## Episode role: ${r} (${ROLE_META[r].job})\nQuestion: ${ROLE_META[r].question}\nSegments:\n${lines}`;
    })
    .join("\n\n");

  const prompt = `Coach: ${offer.coachName || "(not given)"}
Offer: ${offer.offerName} (${offer.price})
Audience: ${offer.audience}
Benefits: ${offer.benefits}
Comment keyword: ${keywordOf(offer)}
Visual style for B-roll: ${STYLES[offer.style].label}

${interview}

This is a ${all.length}-part series in this order: ${all.join(", ")}.
Plan one episode for each of these roles, in this order: ${answered.join(", ")}.${only && avoid?.length ? `\nThe coach wants a different opening for this episode. Do not use any of these segments as the hook: ${avoid.join(", ")}. Pick the next strongest hook and rebuild the episode around it.` : ""}
Also return one story-bank entry per role: a title, a two-sentence summary, and the best verbatim quote.`;

  try {
    const { output } = await generateText({
      model: storyModel(),
      system: SYSTEM,
      prompt,
      output: Output.object({ schema }),
    });
    const { stories, season } = assemble(offer, answers, output);
    if (!season.length) return Response.json({ error: "empty_plan" }, { status: 502 });
    return Response.json({ stories, season });
  } catch (err) {
    console.error("plan failed", err);
    return Response.json({ error: "ai_failed", message: err instanceof Error ? err.message : String(err) }, { status: 502 });
  }
}
