import type { MixerMap } from '../audio/mixer'

export type ProjectV1 = {
  schema: 1
  id: string
  title: string
  bpm: number
  draft: string
  lastGood: string
  mixer: MixerMap
  updatedAt: number
}

export type SampleRecord = {
  id: string
  projectId: string
  track: string
  name: string
  blob: Blob
  mime: string
  rootMidi: number
  createdAt: number
}

/** Liên kết project với file .loop trên máy. savedText: nội dung lần ghi file gần nhất. */
export type FileLink = {
  projectId: string
  name: string
  savedText: string
  /** Chỉ có khi browser hỗ trợ File System Access API. */
  handle?: FileSystemFileHandle
}

export type Settings = {
  lastProjectId: string | null
  theme: 'dark'
  visualOffsetMs: number
  lineNumbers: boolean
}

export const DEFAULT_SETTINGS: Settings = { lastProjectId: null, theme: 'dark', visualOffsetMs: 0, lineNumbers: false }
export const DEFAULT_BPM = 108
export const MIN_BPM = 40
export const MAX_BPM = 240
