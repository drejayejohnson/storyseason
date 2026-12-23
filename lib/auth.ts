import { store, type KV } from "./cf";

export interface User { uid: string; email: string; owner: boolean }
interface UserRecord extends User { salt: string; hash: string; createdAt: number }
interface OwnerMeta { uid: string; invite: string | null }

const COOKIE = "ss_session";
const SESSION_DAYS = 30;
const hex = (buf: ArrayBuffer | Uint8Array) => [...new Uint8Array(buf as ArrayBuffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
const random = (n: number) => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha256 = async (s: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));

async function hashPassword(password: string, salt: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(salt), iterations: 100_000 }, key, 256));
}

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });

function cookie(token: string, maxAge: number, secure: boolean) {
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}

async function startSession(kv: KV, user: User, req: Request) {
  const token = random(32);
  await kv.put(`sess:${await sha256(token)}`, JSON.stringify(user), { expirationTtl: SESSION_DAYS * 86400 });
  return cookie(token, SESSION_DAYS * 86400, new URL(req.url).protocol === "https:");
}

function sessionToken(req: Request) {
  const m = (req.headers.get("cookie") || "").match(new RegExp(`(?:^|; )${COOKIE}=([a-f0-9]{64})`));
  return m ? m[1] : null;
}

export async function getUser(req: Request): Promise<User | null> {
  const kv = store();
  const token = sessionToken(req);
  if (!kv || !token) return null;
  return ((await kv.get(`sess:${await sha256(token)}`, "json")) as User | null) ?? null;
}

/**
 * Who may call a paid endpoint. With cloud storage configured a signed-in user is required;
 * without it (plain local run) the call is allowed as an anonymous local user.
 */
export async function requireUser(req: Request): Promise<User | Response> {
  if (!store()) return { uid: "local", email: "", owner: false };
  return (await getUser(req)) ?? json({ error: "sign_in", message: "Sign in to use this." }, 401);
}

const LIMITS = { plan: 40, followup: 120, image: 45, transcribe: 80 } as const;

/** Counts one use of a paid feature today. Returns false once the daily cap is reached. */
export async function allow(user: User, kind: keyof typeof LIMITS): Promise<boolean> {
  const kv = store();
  if (!kv || user.uid === "local") return true;
  const key = `use:${user.uid}:${new Date().toISOString().slice(0, 10)}`;
  const counts = ((await kv.get(key, "json")) as Record<string, number> | null) ?? {};
  if ((counts[kind] ?? 0) >= LIMITS[kind]) return false;
  counts[kind] = (counts[kind] ?? 0) + 1;
  await kv.put(key, JSON.stringify(counts), { expirationTtl: 3 * 86400 });
  return true;
}
export const capped = () => json({ error: "daily_limit", message: "You've reached today's limit for this feature. It resets tomorrow." }, 429);

const normEmail = (e: unknown) => String(e ?? "").trim().toLowerCase();

export async function signup(req: Request, body: { email?: string; password?: string; invite?: string }) {
  const kv = store();
  if (!kv) return json({ error: "no_cloud", message: "Accounts aren't available here." }, 501);
  const email = normEmail(body.email);
  const password = String(body.password ?? "");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: "bad_email", message: "Enter a valid email address." }, 400);
  if (password.length < 8) return json({ error: "weak_password", message: "Use a password of at least 8 characters." }, 400);
  if (await kv.get(`user:${email}`, "json")) return json({ error: "exists", message: "An account with that email already exists. Sign in instead." }, 409);
  const meta = (await kv.get("meta:owner", "json")) as OwnerMeta | null;
  if (meta && (!meta.invite || String(body.invite ?? "").trim() !== meta.invite)) {
    return json({ error: "invite", message: "New accounts need a valid invite code from the site owner." }, 403);
  }
  const salt = random(16);
  const user: UserRecord = { uid: random(12), email, owner: !meta, salt, hash: await hashPassword(password, salt), createdAt: Date.now() };
  await kv.put(`user:${email}`, JSON.stringify(user));
  if (!meta) await kv.put("meta:owner", JSON.stringify({ uid: user.uid, invite: null } satisfies OwnerMeta));
  const pub = { uid: user.uid, email, owner: user.owner };
  return json({ user: pub }, 200, { "set-cookie": await startSession(kv, pub, req) });
}

export async function login(req: Request, body: { email?: string; password?: string }) {
  const kv = store();
  if (!kv) return json({ error: "no_cloud", message: "Accounts aren't available here." }, 501);
  const email = normEmail(body.email);
  // Slow down password guessing: ten wrong tries locks sign-in for that email for 15 minutes.
  const failKey = `fail:${await sha256(email)}`;
  const fails = Number((await kv.get(failKey, "json")) ?? 0);
  if (fails >= 10) return json({ error: "locked", message: "Too many wrong passwords. Wait 15 minutes and try again." }, 429);
  const rec = (await kv.get(`user:${email}`, "json")) as UserRecord | null;
  const ok = rec && (await hashPassword(String(body.password ?? ""), rec.salt)) === rec.hash;
  if (!rec || !ok) {
    await kv.put(failKey, JSON.stringify(fails + 1), { expirationTtl: 900 });
    return json({ error: "bad_login", message: "That email and password don't match an account." }, 401);
  }
  const pub = { uid: rec.uid, email, owner: rec.owner };
  return json({ user: pub }, 200, { "set-cookie": await startSession(kv, pub, req) });
}

export async function logout(req: Request) {
  const kv = store();
  const token = sessionToken(req);
  if (kv && token) await kv.delete(`sess:${await sha256(token)}`);
  return json({ ok: true }, 200, { "set-cookie": cookie("", 0, new URL(req.url).protocol === "https:") });
}

export async function getInvite(user: User) {
  const kv = store();
  if (!kv || !user.owner) return null;
  return ((await kv.get("meta:owner", "json")) as OwnerMeta | null)?.invite ?? null;
}

export async function setInvite(user: User, invite: string | null) {
  const kv = store();
  if (!kv || !user.owner) return json({ error: "forbidden", message: "Only the site owner can change the invite code." }, 403);
  const clean = invite ? invite.trim().slice(0, 64) : null;
  await kv.put("meta:owner", JSON.stringify({ uid: user.uid, invite: clean || null } satisfies OwnerMeta));
  return json({ invite: clean || null });
}

export async function deleteAccount(req: Request, user: User) {
  const kv = store();
  if (!kv) return json({ error: "no_cloud" }, 501);
  const { listAll } = await import("./cf");
  for (const prefix of [`proj:${user.uid}:`, `blob:${user.uid}:`, `use:${user.uid}:`]) {
    for (const k of await listAll(kv, prefix)) await kv.delete(k.name);
  }
  await kv.delete(`user:${user.email}`);
  // If the owner leaves, the next person to sign up becomes the owner.
  if (user.owner) await kv.delete("meta:owner");
  return logout(req);
}
