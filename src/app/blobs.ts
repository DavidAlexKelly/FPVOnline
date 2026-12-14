/** A tiny IndexedDB key-value store for ghosts and replays (falls back to memory where IndexedDB is missing). */
const memory = new Map<string, Uint8Array>();
let dbPromise: Promise<IDBDatabase | null> | null = null;

function db(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === "undefined") return resolve(null);
    const req = indexedDB.open("fpvonline", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("blobs");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
  return dbPromise;
}

export async function putBlob(key: string, data: Uint8Array): Promise<void> {
  const d = await db();
  if (!d) return void memory.set(key, data);
  await new Promise<void>((resolve, reject) => {
    const tx = d.transaction("blobs", "readwrite");
    tx.objectStore("blobs").put(data, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getBlob(key: string): Promise<Uint8Array | null> {
  const d = await db();
  if (!d) return memory.get(key) ?? null;
  return new Promise((resolve) => {
    const req = d.transaction("blobs").objectStore("blobs").get(key);
    req.onsuccess = () => resolve((req.result as Uint8Array | undefined) ?? null);
    req.onerror = () => resolve(null);
  });
}

export async function deleteBlob(key: string): Promise<void> {
  const d = await db();
  if (!d) return void memory.delete(key);
  await new Promise<void>((resolve) => {
    const tx = d.transaction("blobs", "readwrite");
    tx.objectStore("blobs").delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

/** Keys starting with a prefix. */
export async function listBlobs(prefix: string): Promise<string[]> {
  const d = await db();
  if (!d) return [...memory.keys()].filter((k) => k.startsWith(prefix));
  return new Promise((resolve) => {
    const req = d
      .transaction("blobs")
      .objectStore("blobs")
      .getAllKeys(IDBKeyRange.bound(prefix, prefix + "￿"));
    req.onsuccess = () => resolve(req.result.map(String));
    req.onerror = () => resolve([]);
  });
}
