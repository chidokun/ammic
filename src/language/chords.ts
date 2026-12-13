import type { Resolved } from './pitch'

/** Bảng hậu tố bắt buộc (§5.1). Không tự sửa hợp âm lạ thành trưởng. */
export const CHORD_TABLE: Readonly<Record<string, readonly number[]>> = Object.freeze(
  Object.assign(Object.create(null) as Record<string, readonly number[]>, {
    '': [0, 4, 7],
    m: [0, 3, 7],
    aug: [0, 4, 8],
    dim: [0, 3, 6],
    '7': [0, 4, 7, 10],
    '^7': [0, 4, 7, 11],
    maj7: [0, 4, 7, 11],
    m7: [0, 3, 7, 10],
    sus: [0, 5, 7],
    sus4: [0, 5, 7],
    sus2: [0, 2, 7],
    add9: [0, 4, 7, 14],
    m9: [0, 3, 7, 10, 14],
    '9': [0, 4, 7, 10, 14],
    '13': [0, 4, 7, 10, 14, 21],
  }),
)

export const CHORD_SUFFIXES = Object.keys(CHORD_TABLE)

const ROOT_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
const CHORD_RE = /^([A-G])(#|b)?(.*)$/

export function parseChord(text: string): { rootPc: number; intervals: readonly number[] } | null {
  const m = CHORD_RE.exec(text)
  if (!m) return null
  const intervals = CHORD_TABLE[m[3]]
  if (!intervals) return null
  const acc = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0
  const rootPc = (((ROOT_PC[m[1]] + acc) % 12) + 12) % 12
  return { rootPc, intervals }
}

/** Voicing v1: root MIDI trong 48…59 rồi cộng interval, thứ tự tăng. */
export function voiceChord(rootPc: number, intervals: readonly number[]): number[] {
  const root = 48 + rootPc
  return intervals.map((i) => root + i)
}

export function resolveChord(text: string): Resolved {
  const parsed = parseChord(text)
  if (parsed) {
    return { ok: true, value: { kind: 'chord', name: text, midi: voiceChord(parsed.rootPc, parsed.intervals) } }
  }
  const lower = /^([a-g])(#|b)?(.*)$/.exec(text)
  if (lower && (lower[3] === '' || CHORD_TABLE[lower[3]])) {
    const fixed = lower[1].toUpperCase() + (lower[2] ?? '') + lower[3]
    return { ok: false, message: `${text}: gốc hợp âm phải viết hoa`, hint: `Thử ${fixed}` }
  }
  const m = CHORD_RE.exec(text)
  if (m) {
    const root = m[1] + (m[2] ?? '')
    return {
      ok: false,
      message: `${text} không phải hợp âm được hỗ trợ`,
      hint: `Thử ${root}, ${root}m, ${root}dim hoặc ${root}7. Hậu tố: ${CHORD_SUFFIXES.filter((s) => s).join(' ')}`,
    }
  }
  return { ok: false, message: `${text} không phải hợp âm`, hint: 'Ví dụ: C, Am7, F^7, G7, Dsus' }
}
