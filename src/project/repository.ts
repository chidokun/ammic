import { DEFAULT_SETTINGS, type FileLink, type ProjectV1, type SampleRecord, type Settings } from './types'
import { migrateProject } from './migration'

const DB_NAME = 'ammic'
const DB_VERSION = 2

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((res, rej) => {
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((res, rej) => {
    tx.oncomplete = () => res()
    tx.onerror = () => rej(tx.error)
    tx.onabort = () => rej(tx.error ?? new DOMException('aborted', 'AbortError'))
  })
}

export class QuotaError extends Error {}

/** IndexedDB: projects (id), samples (id, chỉ mục projectId), settings (key). */
export class Repository {
  private constructor(private readonly db: IDBDatabase) {}

  static async open(factory: IDBFactory = indexedDB): Promise<Repository> {
    const open = factory.open(DB_NAME, DB_VERSION)
    open.onupgradeneeded = () => {
      const db = open.result
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('samples')) {
        const s = db.createObjectStore('samples', { keyPath: 'id' })
        s.createIndex('projectId', 'projectId')
      }
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings')
      // v2: liên kết project ↔ file .loop trên máy.
      if (!db.objectStoreNames.contains('files')) db.createObjectStore('files', { keyPath: 'projectId' })
    }
    return new Repository(await req(open))
  }

  private async write(stores: string[], fn: (tx: IDBTransaction) => void): Promise<void> {
    try {
      const tx = this.db.transaction(stores, 'readwrite')
      fn(tx)
      await txDone(tx)
    } catch (e) {
      if (e instanceof DOMException && e.name === 'QuotaExceededError') throw new QuotaError('Hết dung lượng lưu trữ')
      throw e
    }
  }

  async getProject(id: string): Promise<ProjectV1 | null> {
    const raw = await req(this.db.transaction('projects').objectStore('projects').get(id))
    return migrateProject(raw)
  }

  async listProjects(): Promise<ProjectV1[]> {
    const all = await req(this.db.transaction('projects').objectStore('projects').getAll())
    return all
      .map(migrateProject)
      .filter((p): p is ProjectV1 => p !== null)
      .sort((a, b) => b.updatedAt - a.updatedAt)
  }

  async putProject(p: ProjectV1): Promise<void> {
    // Lưu bản sao thuần (mixer không prototype vẫn clone được).
    const rec = { ...p, mixer: { ...p.mixer } }
    await this.write(['projects'], (tx) => tx.objectStore('projects').put(rec))
  }

  /** Xóa project, mọi sample và liên kết file của nó (file trên máy không bị xóa). */
  async deleteProject(id: string): Promise<void> {
    const samples = await this.listSamples(id)
    await this.write(['projects', 'samples', 'files'], (tx) => {
      tx.objectStore('projects').delete(id)
      tx.objectStore('files').delete(id)
      for (const s of samples) tx.objectStore('samples').delete(s.id)
    })
  }

  async getFileLink(projectId: string): Promise<FileLink | null> {
    return ((await req(this.db.transaction('files').objectStore('files').get(projectId))) as FileLink | undefined) ?? null
  }

  /** Lưu liên kết file. Handle không clone được (browser cũ) thì lưu không kèm handle. */
  async putFileLink(link: FileLink): Promise<void> {
    try {
      await this.write(['files'], (tx) => tx.objectStore('files').put(link))
    } catch (e) {
      if (!link.handle || e instanceof QuotaError) throw e
      const { handle: _h, ...rest } = link
      void _h
      await this.write(['files'], (tx) => tx.objectStore('files').put(rest))
    }
  }

  async putSample(s: SampleRecord): Promise<void> {
    await this.write(['samples'], (tx) => tx.objectStore('samples').put(s))
  }

  async getSample(id: string): Promise<SampleRecord | null> {
    return ((await req(this.db.transaction('samples').objectStore('samples').get(id))) as SampleRecord | undefined) ?? null
  }

  async listSamples(projectId: string): Promise<SampleRecord[]> {
    const idx = this.db.transaction('samples').objectStore('samples').index('projectId')
    return (await req(idx.getAll(projectId))) as SampleRecord[]
  }

  async getSettings(): Promise<Settings> {
    const raw = (await req(this.db.transaction('settings').objectStore('settings').get('settings'))) as Partial<Settings> | undefined
    return { ...DEFAULT_SETTINGS, ...(raw ?? {}) }
  }

  async putSettings(s: Settings): Promise<void> {
    await this.write(['settings'], (tx) => tx.objectStore('settings').put(s, 'settings'))
  }

  close() {
    this.db.close()
  }
}

export function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}
