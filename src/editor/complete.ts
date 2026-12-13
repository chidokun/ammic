import { autocompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete'
import { CHORD_SUFFIXES } from '../language/chords'
import { DRUMS, METHODS } from '../language/types'
import { cursorContext } from './context'

const NOTES: Completion[] = []
for (const oct of [2, 3, 4, 5]) for (const n of ['c', 'd', 'e', 'f', 'g', 'a', 'b']) NOTES.push({ label: `${n}${oct}`, type: 'constant' })
NOTES.push({ label: '~', type: 'keyword', info: 'Dấu nghỉ' })

const ROOTS = ['C', 'D', 'E', 'F', 'G', 'A', 'B', 'Bb', 'Eb', 'F#']
const CHORDS: Completion[] = []
for (const r of ROOTS) for (const s of CHORD_SUFFIXES) CHORDS.push({ label: r + s, type: 'constant' })

const DRUM_INFO: Record<string, string> = { bd: 'kick', sd: 'snare', hh: 'closed hat', oh: 'open hat', cp: 'clap' }
const DRUM_C: Completion[] = DRUMS.map((d) => ({ label: d, type: 'constant', info: DRUM_INFO[d] }))

const SOURCES_C: Completion[] = [
  { label: 'note', type: 'function', apply: 'note("")', info: 'Giai điệu: note("c4 e4 g4")' },
  { label: 'chord', type: 'function', apply: 'chord("")', info: 'Hợp âm: chord("<C Am F G>")' },
  { label: 's', type: 'function', apply: 's("")', info: 'Trống: s("bd hh sd hh")' },
]

const METHOD_INFO: Record<string, [string, string]> = {
  voicing: ['voicing()', 'Tự sinh cao độ hợp âm'],
  struct: ['struct("x ~ x x")', 'Nhịp đánh hợp âm bằng x và ~'],
  spiral: ['spiral(place="behind")', 'Vòng đồng tâm theo track'],
  gain: ['gain(0.5)', 'Nhân âm lượng 0…2'],
  pan: ['pan(0)', 'Pan −1…1'],
  sound: ['sound("bell")', 'Ghi đè preset'],
}
const METHOD_C: Completion[] = METHODS.map((m) => ({ label: m, type: 'method', apply: METHOD_INFO[m][0], info: METHOD_INFO[m][1] }))

/** Gợi ý note, chord, s, method và drum token theo vị trí. */
export function ammicCompletion(ctx: CompletionContext): CompletionResult | null {
  const doc = ctx.state.doc.toString()
  const c = cursorContext(doc, ctx.pos)
  if (c.in === 'comment') return null
  if (c.in === 'string') {
    if (!c.word && !ctx.explicit) return null
    const options = c.fn === 's' ? DRUM_C : c.fn === 'chord' ? CHORDS : c.fn === 'struct' ? [{ label: 'x' }, { label: '~' }] : NOTES
    return { from: c.wordFrom, options, validFor: /^[A-Za-z0-9#^~]*$/ }
  }
  if (!c.word && !ctx.explicit) return null
  const from = ctx.pos - c.word.length
  if (c.afterDot) return { from, options: METHOD_C, validFor: /^\w*$/ }
  const before = doc.slice(0, from).trimEnd()
  if (before.endsWith('=')) return { from, options: SOURCES_C, validFor: /^\w*$/ }
  return null
}

export const ammicAutocomplete = () => autocompletion({ override: [ammicCompletion], activateOnTyping: true })
