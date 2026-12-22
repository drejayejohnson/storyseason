import type { Project } from "./types";
import { emptyProject } from "./planner";

const KEY = "storyseason.project.v1";

export function loadProject(): Project {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...emptyProject(), ...JSON.parse(raw) };
  } catch {}
  return emptyProject();
}

export function saveProject(p: Project) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {}
}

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

export const putBlob = (key: string, blob: Blob) => tx("readwrite", (s) => s.put(blob, key));
export const getBlob = (key: string) => tx<Blob | undefined>("readonly", (s) => s.get(key));
export const delBlob = (key: string) => tx("readwrite", (s) => s.delete(key));
export const clearBlobs = () => tx("readwrite", (s) => s.clear());

export const audioKey = (role: string) => `audio:${role}`;
export const imageKey = (sceneId: string) => `img:${sceneId}`;
