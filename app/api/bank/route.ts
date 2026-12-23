import { getUser, json } from "@/lib/auth";
import { listAll, store } from "@/lib/cf";
import { ROLES, ROLE_META, wordCount } from "@/lib/planner";
import type { Project } from "@/lib/types";

/** Every answered interview question across all of the user's seasons. */
export async function GET(req: Request) {
  const user = await getUser(req);
  const kv = store();
  if (!user || !kv) return json({ error: "sign_in" }, 401);
  const keys = (await listAll(kv, `proj:${user.uid}:`)).slice(0, 40);
  const entries = [];
  for (const k of keys) {
    const p = (await kv.get(k.name, "json")) as Project | null;
    if (!p?.answers) continue;
    for (const role of ROLES) {
      const a = p.answers[role];
      if (!a?.segments?.length) continue;
      const story = p.stories?.find((s) => s.role === role);
      entries.push({
        projectId: p.id,
        projectName: p.name,
        updatedAt: p.updatedAt,
        role,
        title: story?.title || ROLE_META[role].label,
        summary: story?.summary || a.segments.slice(0, 2).map((s) => s.text).join(" "),
        quote: story?.quote || a.segments[0].text,
        words: wordCount(a.transcript),
        hasVoice: a.segments.some((s) => s.start != null),
      });
    }
  }
  entries.sort((a, b) => b.updatedAt - a.updatedAt);
  return json({ entries });
}
