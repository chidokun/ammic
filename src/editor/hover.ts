import { hoverTooltip } from '@codemirror/view'
import { compile } from '../language/compile'
import type { PatItem, PatNode } from '../language/types'
import { itemDurations } from '../music/expand'
import { toString, toNumber } from '../music/fraction'

function findItem(node: PatNode, pos: number, out: PatItem[]) {
  if (node.type !== 'seq' && node.type !== 'alt') return
  for (const it of node.items) {
    if (it.span.from <= pos && pos <= it.span.to) {
      out.push(it)
      findItem(it.node, pos, out)
    }
  }
}

/** Hover ký hiệu @ hiện phân số độ dài thật của nốt. */
export function weightHover(getBpm: () => number) {
  return hoverTooltip((view, pos) => {
    const doc = view.state.doc.toString()
    // Chỉ khi trỏ vào @n.
    let at = pos
    while (at > 0 && /[0-9]/.test(doc[at - 1] ?? '') && doc[at] !== '@') at--
    if (doc[at] !== '@' && doc[at - 1] === '@') at--
    if (doc[at] !== '@') return null
    const r = compile(doc, 0)
    if (!r.program) return null
    for (const t of r.program.tracks) {
      const items: PatItem[] = []
      findItem(t.pattern, at, items)
      if (t.struct) findItem(t.struct, at, items)
      const item = items.reverse().find((i) => i.weight > 1 && i.span.from < at && at < i.span.to)
      if (!item) continue
      const durs = itemDurations(t.pattern)
      if (t.struct) for (const [k, v] of itemDurations(t.struct)) durs.set(k, v)
      const d = durs.get(item)
      if (!d) continue
      const secs = toNumber(d) * (240 / getBpm())
      return {
        pos: item.span.from,
        end: item.span.to,
        above: true,
        create() {
          const dom = document.createElement('div')
          dom.className = 'cm-weight-tip'
          dom.textContent = `${doc.slice(item.span.from, item.span.to)} = ${toString(d)} ô · ${secs.toFixed(3)} s`
          return { dom }
        },
      }
    }
    return null
  })
}
