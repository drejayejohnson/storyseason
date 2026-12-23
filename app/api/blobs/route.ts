import { getUser, json } from "@/lib/auth";
import { listAll, store } from "@/lib/cf";

const okId = (s: string | null): s is string => !!s && /^[a-z0-9]{6,24}$/.test(s);
const okKey = (s: string | null): s is string => !!s && /^[a-zA-Z0-9:_-]{1,80}$/.test(s);
const MAX = 20 * 1024 * 1024;

async function ctx(req: Request) {
  const user = await getUser(req);
  const kv = store();
  const q = new URL(req.url).searchParams;
  return { user, kv, pid: q.get("pid"), key: q.get("key") };
}

export async function GET(req: Request) {
  const { user, kv, pid, key } = await ctx(req);
  if (!user || !kv) return json({ error: "sign_in" }, 401);
  if (!okId(pid)) return json({ error: "bad_request" }, 400);
  if (!key) {
    const prefix = `blob:${user.uid}:${pid}:`;
    return json({ keys: (await listAll(kv, prefix)).map((k) => k.name.slice(prefix.length)) });
  }
  if (!okKey(key)) return json({ error: "bad_request" }, 400);
  const { value, metadata } = await kv.getWithMetadata(`blob:${user.uid}:${pid}:${key}`, "arrayBuffer");
  // Missing files are normal (a scene with no image yet), so this is an empty answer rather than an error.
  if (!value) return new Response(null, { status: 204 });
  return new Response(value, { headers: { "content-type": metadata?.type || "application/octet-stream", "cache-control": "private, no-store", "x-content-type-options": "nosniff", "content-security-policy": "sandbox", "content-disposition": "attachment" } });
}

export async function PUT(req: Request) {
  const { user, kv, pid, key } = await ctx(req);
  if (!user || !kv) return json({ error: "sign_in" }, 401);
  if (!okId(pid) || !okKey(key)) return json({ error: "bad_request" }, 400);
  const body = await req.arrayBuffer();
  if (body.byteLength > MAX) return json({ error: "too_large", message: "That file is over 20 MB." }, 413);
  await kv.put(`blob:${user.uid}:${pid}:${key}`, body, { metadata: { type: req.headers.get("content-type") || "application/octet-stream" } });
  return json({ ok: true });
}

export async function DELETE(req: Request) {
  const { user, kv, pid, key } = await ctx(req);
  if (!user || !kv) return json({ error: "sign_in" }, 401);
  if (!okId(pid) || !okKey(key)) return json({ error: "bad_request" }, 400);
  await kv.delete(`blob:${user.uid}:${pid}:${key}`);
  return json({ ok: true });
}

/** Copies recordings from one season to another, for reusing a story-bank answer. */
export async function POST(req: Request) {
  const user = await getUser(req);
  const kv = store();
  if (!user || !kv) return json({ error: "sign_in" }, 401);
  const { fromPid, toPid, keys } = (await req.json().catch(() => ({}))) as { fromPid?: string; toPid?: string; keys?: string[] };
  if (!okId(fromPid ?? null) || !okId(toPid ?? null) || !Array.isArray(keys) || keys.length > 20 || !keys.every(okKey)) return json({ error: "bad_request" }, 400);
  let copied = 0;
  for (const key of keys) {
    const { value, metadata } = await kv.getWithMetadata(`blob:${user.uid}:${fromPid}:${key}`, "arrayBuffer");
    if (!value) continue;
    await kv.put(`blob:${user.uid}:${toPid}:${key}`, value, { metadata: metadata ?? {} });
    copied++;
  }
  return json({ copied });
}
