import { emptyMixerMap, type MixerMap } from '../audio/mixer'
import { DEFAULT_BPM, MAX_BPM, MIN_BPM, type ProjectV1 } from './types'

const num = (x: unknown, d: number) => (typeof x === 'number' && Number.isFinite(x) ? x : d)

function sanitizeMixer(raw: unknown): MixerMap {
  const out = emptyMixerMap()
  if (!raw || typeof raw !== 'object') return out
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!v || typeof v !== 'object') continue
    const m = v as Record<string, unknown>
    out[k] = {
      mute: m.mute === true,
      solo: m.solo === true,
      db: Math.min(6, Math.max(-60, num(m.db, -12))),
      pan: Math.min(1, Math.max(-1, num(m.pan, 0))),
      ...(typeof m.preset === 'string' ? { preset: m.preset } : {}),
      ...(typeof m.sampleId === 'string' ? { sampleId: m.sampleId } : {}),
      ...(typeof m.rootMidi === 'number' ? { rootMidi: m.rootMidi } : {}),
    }
  }
  return out
}

/** Chuẩn hóa bản ghi đọc từ IndexedDB về ProjectV1. Trả null nếu không dùng được. */
export function migrateProject(raw: unknown): ProjectV1 | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.id !== 'string') return null
  const schema = r.schema ?? 1
  if (schema !== 1) return null
  const draft = typeof r.draft === 'string' ? r.draft : ''
  return {
    schema: 1,
    id: r.id,
    title: typeof r.title === 'string' && r.title.trim() ? r.title : 'Untitled',
    bpm: Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(num(r.bpm, DEFAULT_BPM)))),
    draft,
    lastGood: typeof r.lastGood === 'string' ? r.lastGood : draft,
    mixer: sanitizeMixer(r.mixer),
    updatedAt: num(r.updatedAt, Date.now()),
  }
}
