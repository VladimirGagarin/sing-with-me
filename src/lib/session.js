const DB_NAME = 'bouncing-ball'
const STORE = 'session'
const KEY = 'current'
const VERSION = 1

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error || new Error('Failed to open session storage'))
  })
}

function reqToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error || new Error('IndexedDB request failed'))
  })
}

export async function loadSession() {
  try {
    const db = await openDb()
    const tx = db.transaction(STORE, 'readonly')
    const value = await reqToPromise(tx.objectStore(STORE).get(KEY))
    db.close()
    return value || null
  } catch (error) {
    console.warn('Could not load saved session', error)
    return null
  }
}

export async function saveSession(patch) {
  const db = await openDb()
  try {
    const tx = db.transaction(STORE, 'readwrite')
    const store = tx.objectStore(STORE)
    const existing = (await reqToPromise(store.get(KEY))) || {}
    const next = { ...existing, ...patch, savedAt: Date.now() }
    await reqToPromise(store.put(next, KEY))
    await new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error || new Error('Failed to save session'))
      tx.onabort = () => reject(tx.error || new Error('Failed to save session'))
    })
  } finally {
    db.close()
  }
}

export async function clearSession() {
  try {
    const db = await openDb()
    const tx = db.transaction(STORE, 'readwrite')
    await reqToPromise(tx.objectStore(STORE).delete(KEY))
    await new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
    })
    db.close()
  } catch (error) {
    console.warn('Could not clear saved session', error)
  }
}
