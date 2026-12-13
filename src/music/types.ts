import type { Drum, Span } from '../language/types'

export type MusicEvent = {
  readonly id: string
  readonly revision: number
  readonly track: string
  readonly trackIndex: number
  readonly cycle: number
  /** Tỷ lệ của ô, 0 <= start < 1. */
  readonly start: number
  readonly length: number
  readonly midi?: readonly number[]
  readonly drum?: Drum
  readonly spans: readonly Span[]
  /** Preset theo code (.sound) hoặc mặc định theo tên track. */
  readonly preset: string
  /** true khi preset đến từ .sound() trong code. */
  readonly presetFromCode: boolean
  readonly gain: number
  readonly pan: number
  /** Track tên strum: rải nốt hợp âm. */
  readonly strum: boolean
}

export type RenderEvent = MusicEvent & { readonly atSec: number; readonly endSec: number }
