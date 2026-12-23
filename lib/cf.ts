import { env } from "cloudflare:workers";

export interface KV {
  get(key: string, type: "json"): Promise<unknown>;
  get(key: string, type: "arrayBuffer"): Promise<ArrayBuffer | null>;
  getWithMetadata(key: string, type: "arrayBuffer"): Promise<{ value: ArrayBuffer | null; metadata: Record<string, string> | null }>;
  put(key: string, value: string | ArrayBuffer, opts?: { expirationTtl?: number; metadata?: Record<string, unknown> }): Promise<void>;
  delete(key: string): Promise<void>;
  list(opts: { prefix: string; cursor?: string }): Promise<{ keys: { name: string; metadata?: Record<string, unknown> }[]; list_complete: boolean; cursor?: string }>;
}
export interface WorkersAI {
  run(model: string, input: Record<string, unknown>): Promise<Record<string, unknown>>;
}

/** Cloud storage for accounts, seasons and recordings. Missing when the app runs without Cloudflare. */
export const store = () => (env.STORE as KV | undefined) ?? null;
export const workersAi = () => (env.AI as WorkersAI | undefined) ?? null;

export async function listAll(kv: KV, prefix: string) {
  const out: { name: string; metadata?: Record<string, unknown> }[] = [];
  let cursor: string | undefined;
  do {
    const page = await kv.list({ prefix, cursor });
    out.push(...page.keys);
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return out;
}
