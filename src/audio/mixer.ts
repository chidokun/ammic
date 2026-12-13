export type Mixer = {
  mute: boolean
  solo: boolean
  db: number
  pan: number
  preset?: string
  sampleId?: string
  rootMidi?: number
}

export const DEFAULT_DB = -12

export function defaultMixer(): Mixer {
  return { mute: false, solo: false, db: DEFAULT_DB, pan: 0 }
}

/** Dictionary không prototype: tên track là dữ liệu. */
export type MixerMap = Record<string, Mixer>

export function emptyMixerMap(): MixerMap {
  return Object.create(null) as MixerMap
}

export function cloneMixerMap(m: MixerMap): MixerMap {
  const out = emptyMixerMap()
  for (const k of Object.keys(m)) out[k] = { ...m[k] }
  return out
}

export function getMixer(m: MixerMap, track: string): Mixer {
  return Object.prototype.hasOwnProperty.call(m, track) ? m[track] : defaultMixer()
}

/** Solo nhiều hàng được, Mute thắng Solo. */
export function isAudible(m: MixerMap, track: string, tracks: readonly string[]): boolean {
  const mx = getMixer(m, track)
  if (mx.mute) return false
  const anySolo = tracks.some((t) => getMixer(m, t).solo)
  return !anySolo || mx.solo
}

export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))
