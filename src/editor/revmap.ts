import { ChangeSet, StateEffect, StateField, type EditorState } from '@codemirror/state'
import type { Span } from '../language/types'

type Rev = { changes: ChangeSet; source: string }
export type RevMaps = ReadonlyMap<number, Rev>

export const registerRevision = StateEffect.define<{ revision: number; source: string; aliasOf?: number }>()
export const dropRevisions = StateEffect.define<{ keep: readonly number[] }>()

/**
 * Với mỗi revision đang sống, giữ ChangeSet từ snapshot văn bản lúc nhấn Update tới hiện tại,
 * để map span của event sang tài liệu đang sửa.
 */
export const revisionField = StateField.define<RevMaps>({
  create: () => new Map(),
  update(value, tr) {
    let next: Map<number, Rev> | null = null
    if (tr.docChanged) {
      next = new Map()
      for (const [k, v] of value) next.set(k, { changes: v.changes.compose(tr.changes), source: v.source })
    }
    for (const e of tr.effects) {
      if (e.is(registerRevision)) {
        next ??= new Map(value)
        const base = e.value.aliasOf !== undefined ? next.get(e.value.aliasOf) : undefined
        next.set(e.value.revision, base ?? { changes: ChangeSet.empty(tr.state.doc.length), source: e.value.source })
      } else if (e.is(dropRevisions)) {
        next ??= new Map(value)
        for (const k of [...next.keys()]) if (!e.value.keep.includes(k)) next.delete(k)
      }
    }
    return next ?? value
  },
})

const DELIM = /[\s[\]<>"@*]/

/**
 * Map span của revision sang tài liệu hiện tại. Trả null nếu token đã bị sửa
 * (ẩn mark tới khi áp dụng bản mới) hoặc revision không còn.
 */
export function mapSpan(state: EditorState, revision: number, span: Span): Span | null {
  const rev = state.field(revisionField, false)?.get(revision)
  if (!rev) return null
  const { changes, source } = rev
  if (span.to > changes.length) return null
  let touched = false
  changes.iterChangedRanges((fromA, toA) => {
    if (touched) return
    if (fromA < span.to && toA > span.from) touched = true // sửa/xóa trong token
    else if (fromA === toA && fromA > span.from && fromA < span.to) touched = true // chèn giữa token
  })
  if (touched) return null
  const from = changes.mapPos(span.from, 1)
  const to = changes.mapPos(span.to, -1)
  if (to - from !== span.to - span.from) return null
  const doc = state.doc
  if (doc.sliceString(from, to) !== source.slice(span.from, span.to)) return null
  // Chèn/xóa sát biên làm dính token khác (vd "c4" → "c4x").
  const before = from > 0 ? doc.sliceString(from - 1, from) : ' '
  const after = to < doc.length ? doc.sliceString(to, to + 1) : ' '
  const origBefore = span.from > 0 ? source[span.from - 1] : ' '
  const origAfter = span.to < source.length ? source[span.to] : ' '
  if (DELIM.test(origBefore) && !DELIM.test(before)) return null
  if (DELIM.test(origAfter) && !DELIM.test(after)) return null
  return { from, to }
}
