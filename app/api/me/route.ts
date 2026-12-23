import { getInvite, getUser, json } from "@/lib/auth";
import { hasAiKey } from "@/lib/ai";
import { store, workersAi } from "@/lib/cf";

export async function GET(req: Request) {
  const user = await getUser(req);
  const cloud = Boolean(store());
  // With accounts on, AI features need a signed-in user.
  const open = !cloud || Boolean(user);
  return json({
    user,
    invite: user ? await getInvite(user) : null,
    features: { cloud, ai: hasAiKey() && open, images: hasAiKey() && open, transcribe: Boolean(workersAi()) && open, aiConfigured: hasAiKey() },
  });
}
