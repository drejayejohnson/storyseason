import { json, login, logout, signup } from "@/lib/auth";

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  if (body.action === "signup") return signup(req, body);
  if (body.action === "login") return login(req, body);
  if (body.action === "logout") return logout(req);
  return json({ error: "bad_action" }, 400);
}
