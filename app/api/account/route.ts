import { deleteAccount, getUser, json, setInvite } from "@/lib/auth";

export async function POST(req: Request) {
  const user = await getUser(req);
  if (!user) return json({ error: "sign_in" }, 401);
  const body = await req.json().catch(() => ({}));
  return setInvite(user, body.invite ?? null);
}

export async function DELETE(req: Request) {
  const user = await getUser(req);
  if (!user) return json({ error: "sign_in" }, 401);
  return deleteAccount(req, user);
}
