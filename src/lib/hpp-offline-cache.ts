'use client'

/**
 * Cache offline minimal (Phase 2 §3.1) — IndexedDB pour les 20 premiers clients.
 * Lecture seule hors ligne : aucune écriture CRM en avion mode.
 */
const DB_NAME = 'hpp-crm'
const STORE = 'clients-list'

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function cacheClientsList(items: unknown[]): Promise<void> {
  try {
    const db = await openDb()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put({ items, at: Date.now() }, 'first20')
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
  } catch {
    // cache best-effort
  }
}

export async function readClientsCache(): Promise<{ items: unknown[]; at: number } | null> {
  try {
    const db = await openDb()
    const result = await new Promise<{ items: unknown[]; at: number } | null>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly')
      const req = tx.objectStore(STORE).get('first20')
      req.onsuccess = () => resolve((req.result as { items: unknown[]; at: number }) ?? null)
      req.onerror = () => reject(req.error)
    })
    db.close()
    return result
  } catch {
    return null
  }
}
