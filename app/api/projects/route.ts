import { getUser, json } from "@/lib/auth";
import { listAll, store } from "@/lib/cf";

const okId = (s: string | null): s is string => !!s && /^[a-z0-9]{6,24}$/.test(s);

export async function GET(req: Request) {
  const user = await getUser(req);
  const kv = store();
  if (!user || !kv) return json({ error: "sign_in" }, 401);
  const id = new URL(req.url).searchParams.get("id");
  if (id) {
    if (!okId(id)) return json({ error: "bad_id" }, 400);
    const project = await kv.get(`proj:${user.uid}:${id}`, "json");
    return project ? json({ project }) : json({ error: "not_found" }, 404);
  }
  const keys = await listAll(kv, `proj:${user.uid}:`);
  const projects = keys
    .map((k) => ({ id: k.name.split(":")[2], name: String(k.metadata?.name ?? "Season"), updatedAt: Number(k.metadata?.updatedAt ?? 0) }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
  return json({ projects });
}

export async function PUT(req: Request) {
  const user = await getUser(req);
  const kv = store();
  if (!user || !kv) return json({ error: "sign_in" }, 401);
  const id = new URL(req.url).searchParams.get("id");
  if (!okId(id)) return json({ error: "bad_id" }, 400);
  const text = await req.text();
  if (text.length > 4_000_000) return json({ error: "too_large" }, 413);
  let project: { id?: string; name?: string; updatedAt?: number };
  try { project = JSON.parse(text); } catch { return json({ error: "bad_json" }, 400); }
  if (project.id !== id) return json({ error: "id_mismatch" }, 400);
  await kv.put(`proj:${user.uid}:${id}`, text, { metadata: { name: String(project.name ?? "Season").slice(0, 80), updatedAt: Number(project.updatedAt ?? Date.now()) } });
  return json({ ok: true });
}

export async function DELETE(req: Request) {
  const user = await getUser(req);
  const kv = store();
  if (!user || !kv) return json({ error: "sign_in" }, 401);
  const id = new URL(req.url).searchParams.get("id");
  if (!okId(id)) return json({ error: "bad_id" }, 400);
  await kv.delete(`proj:${user.uid}:${id}`);
  for (const k of await listAll(kv, `blob:${user.uid}:${id}:`)) await kv.delete(k.name);
  return json({ ok: true });
}
