import type { AtomValue, Drum } from './types'
import { DRUMS } from './types'

const PC: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }

export type Resolved = { ok: true; value: AtomValue } | { ok: false; message: string; hint?: string }

const NOTE_RE = /^([A-Ga-g])(#|b)?(-?\d+)$/

/** MIDI = 12 × (octave+1) + pitchClass + accidental. Trả null nếu không phải nốt. */
export function noteToMidi(text: string): number | null {
  const m = NOTE_RE.exec(text)
  if (!m) return null
  const octave = Number(m[3])
  if (!Number.isInteger(octave) || octave < -1 || octave > 9) return null
  const acc = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0
  const midi = 12 * (octave + 1) + PC[m[1].toLowerCase()] + acc
  if (midi < 0 || midi > 127) return null
  return midi
}

function neighborNotes(letter: string, octave: string): string {
  const l = letter.toLowerCase()
  const order = 'abcdefg'
  if (order.includes(l)) return `${l}4`
  // Chữ ngoài A–G: gợi ý hai nốt gần nhất trong bảng chữ cái.
  const code = l.charCodeAt(0)
  if (code > 'g'.charCodeAt(0)) return `g${octave} hoặc a${octave}`
  return `c${octave} hoặc d${octave}`
}

export function resolveNote(text: string): Resolved {
  const midi = noteToMidi(text)
  if (midi !== null) return { ok: true, value: { kind: 'note', midi } }
  const m = /^([A-Za-z])(#|b)?(-?\d+)?$/.exec(text)
  if (m && /[A-Ga-g]/.test(m[1]) && m[3] === undefined) {
    return { ok: false, message: `${text} thiếu quãng tám`, hint: `Thử ${text}4` }
  }
  if (m && /[A-Ga-g]/.test(m[1]) && m[3] !== undefined) {
    return { ok: false, message: `${text} nằm ngoài MIDI 0…127 hoặc quãng tám −1…9`, hint: 'Ví dụ: c4, g9, c-1' }
  }
  if (m) {
    const oct = m[3] ?? '4'
    return { ok: false, message: `${text} không phải nốt`, hint: `Thử ${neighborNotes(m[1], oct)}` }
  }
  return { ok: false, message: `${text} không phải nốt`, hint: 'Ví dụ: c4, f#3, bb2, ~' }
}

export function resolveDrum(text: string): Resolved {
  if ((DRUMS as readonly string[]).includes(text)) return { ok: true, value: { kind: 'drum', drum: text as Drum } }
  return { ok: false, message: `${text} không phải trống`, hint: 'Dùng bd, sd, hh, oh hoặc cp' }
}

export function resolveX(text: string): Resolved {
  if (text === 'x') return { ok: true, value: { kind: 'x' } }
  return { ok: false, message: `${text} không dùng được trong struct`, hint: 'struct chỉ nhận x và ~' }
}
