import { RangeSetBuilder, StateEffect, StateField } from '@codemirror/state'
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view'
import type { Span } from '../language/types'
import { trackColor, withAlpha } from './colors'

export type PlayingMark = Span & { track: string }

export const setPlaying = StateEffect.define<readonly PlayingMark[]>()

const markCache = new Map<string, Decoration>()
function markFor(track: string): Decoration {
  let d = markCache.get(track)
  if (!d) {
    const c = trackColor(track)
    d = Decoration.mark({
      class: 'cm-playing',
      attributes: { style: `background-color:${withAlpha(c, 0.65)}`, 'data-track': track },
    })
    markCache.set(track, d)
  }
  return d
}

/** Mark đang phát. Không đi vào lịch sử undo (chỉ là effect). */
export const playingField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    for (const e of tr.effects) {
      if (e.is(setPlaying)) {
        const sorted = [...e.value].sort((a, b) => a.from - b.from || a.to - b.to)
        const b = new RangeSetBuilder<Decoration>()
        let last = ''
        for (const m of sorted) {
          if (m.to <= m.from || m.to > tr.state.doc.length) continue
          const key = `${m.from}:${m.to}`
          if (key === last) continue // coalesce span trùng
          last = key
          b.add(m.from, m.to, markFor(m.track))
        }
        return b.finish()
      }
    }
    return tr.docChanged ? deco.map(tr.changes) : deco
  },
  provide: (f) => EditorView.decorations.from(f),
})

export const playingTheme = EditorView.baseTheme({
  '.cm-playing': { color: '#ffffff !important', borderRadius: '3px', boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone' },
  '.cm-playing *': { color: '#ffffff !important' },
})
