import type { Project } from "./types";
import { emptyProject, normalizeProject } from "./planner";

const KEY = "storyseason.project.v1";

/* ---------- cloud switch ---------- */

let cloudOn = false;
let pending = 0;
let failed = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());

export function setCloud(on: boolean) {
  cloudOn = on;
  failed = false;
  notify();
}
export const onSync = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
export const syncState = (): "local" | "saving" | "saved" | "error" => (!cloudOn ? "local" : pending ? "saving" : failed ? "error" : "saved");

async function track<T>(job: () => Promise<T>): Promise<T | undefined> {
  pending++;
  notify();
  try {
    const out = await job();
    failed = false;
    return out;
  } catch {
    failed = true;
    return undefined;
  } finally {
    pending--;
    notify();
  }
}

async function api(path: string, init?: RequestInit) {
  const res = await fetch(path, init);
  if (!res.ok) throw new Error(`${res.status}`);
  return res;
}

/* ---------- project (this device) ---------- */

export function loadProject(): Project {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return normalizeProject(JSON.parse(raw));
  } catch {}
  return emptyProject();
}

export function saveProject(p: Project) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {}
}

/* ---------- projects (account) ---------- */

export interface SeasonInfo { id: string; name: string; updatedAt: number }

export const cloudList = async (): Promise<SeasonInfo[]> => (await (await api("/api/projects")).json()).projects;
export const cloudLoad = async (id: string): Promise<Project> => normalizeProject((await (await api(`/api/projects?id=${id}`)).json()).project);
export const cloudSave = (p: Project, keepalive = false) =>
  track(() => api(`/api/projects?id=${p.id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(p), keepalive }));
export const cloudDelete = (id: string) => track(() => api(`/api/projects?id=${id}`, { method: "DELETE" }));

/* ---------- files (recordings, images, music) ---------- */

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("storyseason", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("blobs");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const req = fn(d.transaction("blobs", mode).objectStore("blobs"));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

const k = (pid: string, key: string) => `${pid}:${key}`;
const blobUrl = (pid: string, key: string) => `/api/blobs?pid=${pid}&key=${encodeURIComponent(key)}`;
const range = (pid: string) => IDBKeyRange.bound(`${pid}:`, `${pid}:\uffff`);

const upload = (pid: string, key: string, blob: Blob) =>
  track(() => api(blobUrl(pid, key), { method: "PUT", headers: { "content-type": blob.type || "application/octet-stream" }, body: blob }));

export async function putBlob(pid: string, key: string, blob: Blob) {
  await tx("readwrite", (s) => s.put(blob, k(pid, key)));
  if (cloudOn) void upload(pid, key, blob);
}

export async function getBlob(pid: string, key: string): Promise<Blob | undefined> {
  const local = await tx<Blob | undefined>("readonly", (s) => s.get(k(pid, key))).catch(() => undefined);
  if (local || !cloudOn) return local;
  try {
    const res = await fetch(blobUrl(pid, key));
    if (!res.ok || res.status === 204) return undefined;
    const blob = await res.blob();
    await tx("readwrite", (s) => s.put(blob, k(pid, key))).catch(() => {});
    return blob;
  } catch {
    return undefined;
  }
}

export async function delBlob(pid: string, key: string) {
  await tx("readwrite", (s) => s.delete(k(pid, key))).catch(() => {});
  if (cloudOn) void track(() => api(blobUrl(pid, key), { method: "DELETE" }));
}

export const clearProjectBlobs = (pid: string) => tx("readwrite", (s) => s.delete(range(pid))).catch(() => {});

/** Sends any files that exist on this device but not in the account yet. */
export async function uploadMissingBlobs(pid: string) {
  if (!cloudOn) return;
  const localKeys = ((await tx<IDBValidKey[]>("readonly", (s) => s.getAllKeys(range(pid))).catch(() => [])) as string[]).map((x) => x.slice(pid.length + 1));
  if (!localKeys.length) return;
  const remote: string[] = await api(`/api/blobs?pid=${pid}`).then((r) => r.json()).then((b) => b.keys).catch(() => []);
  for (const key of localKeys.filter((x) => !remote.includes(x))) {
    const blob = await tx<Blob | undefined>("readonly", (s) => s.get(k(pid, key)));
    if (blob) await upload(pid, key, blob);
  }
}

/** Copies recordings from another season, used when an answer is reused from the story bank. */
export const cloudCopyBlobs = (fromPid: string, toPid: string, keys: string[]) =>
  track(() => api("/api/blobs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ fromPid, toPid, keys }) }));

/** Files saved by the first version had no season prefix. Move them under this season once. */
export async function migrateLegacyBlobs(pid: string) {
  const keys = ((await tx<IDBValidKey[]>("readonly", (s) => s.getAllKeys()).catch(() => [])) as string[]).filter((x) => /^(audio:[a-z]+|img:.+)$/.test(x));
  for (const old of keys) {
    const blob = await tx<Blob | undefined>("readonly", (s) => s.get(old));
    if (blob) await tx("readwrite", (s) => s.put(blob, k(pid, old.startsWith("audio:") ? `${old}:0` : old)));
    await tx("readwrite", (s) => s.delete(old));
  }
}

export const audioKey = (role: string, take = 0) => `audio:${role}:${take}`;
export const imageKey = (sceneId: string) => `img:${sceneId}`;
export const lineKey = (beatId: string) => `line:${beatId}`;
export const MUSIC_KEY = "music";
