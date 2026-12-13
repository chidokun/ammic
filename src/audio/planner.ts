import type { MusicEvent, RenderEvent } from '../music/types'
import type { TempoMap } from './clock'

/** plan(events, clock) → RenderEvent[]: tỷ lệ ô → giây tuyệt đối theo bản đồ tempo. */
export function plan(events: readonly MusicEvent[], clock: TempoMap): RenderEvent[] {
  return events.map((e) => {
    const t = clock.timeOfCycle(e.cycle)
    const cyc = clock.cycleDuration(e.cycle)
    return { ...e, atSec: t + e.start * cyc, endSec: t + (e.start + e.length) * cyc }
  })
}

export const GATE_RATIO = 0.85
export const MAX_RELEASE = 0.25

/** Độ trễ rải dây của nốt thứ k (track strum). */
export function strumOffset(k: number, noteCount: number, slotSec: number): number {
  if (noteCount <= 1) return 0
  return k * Math.min(0.012, (0.25 * slotSec) / noteCount)
}

export const dbToGain = (db: number) => (db <= -60 ? 0 : Math.pow(10, db / 20))

/** playbackRate = 2^((midi − rootMidi)/12) */
export const playbackRate = (midi: number, rootMidi: number) => Math.pow(2, (midi - rootMidi) / 12)
