import { describe, expect, it } from 'vitest'
import { EditorState, type Transaction, type TransactionSpec } from '@codemirror/state'
import { history, undo } from '@codemirror/commands'
import { mapSpan, registerRevision, revisionField } from '../../src/editor/revmap'
import { playingField, setPlaying } from '../../src/editor/playing'
import { cursorContext } from '../../src/editor/context'
import { expandCycle } from '../../src/music/expand'
import { mustCompile } from './helpers'

const SRC = 'bells = note("c5 ~ e5")\nbass = note("<c2 [a1 d2] f2 g1>")\n'

function mk(doc = SRC) {
  let state = EditorState.create({ doc, extensions: [history(), revisionField, playingField] })
  const apply = (spec: TransactionSpec | Transaction) => {
    state = 'startState' in (spec as Transaction) ? (spec as Transaction).state : state.update(spec as TransactionSpec).state
  }
  apply({ effects: registerRevision.of({ revision: 1, source: doc }) })
  return { get: () => state, apply }
}

const bassF2 = () => {
  const ev = expandCycle(mustCompile(SRC, 1), 2).find((e) => e.track === 'bass')!
  return ev.spans[0]
}

describe('T08 — map offset qua ChangeDesc', () => {
  it('chèn dòng trống trước bass: mark bass dịch xuống đúng chữ', () => {
    const s = mk()
    const span = bassF2()
    expect(SRC.slice(span.from, span.to)).toBe('f2')
    const lineStart = SRC.indexOf('bass')
    s.apply({ changes: { from: lineStart, insert: '\n' } })
    const m = mapSpan(s.get(), 1, span)!
    expect(m.from).toBe(span.from + 1)
    expect(s.get().doc.sliceString(m.from, m.to)).toBe('f2')
  })
  it('sửa token đang sáng: ẩn mark, không tô nhầm token kế bên', () => {
    const s = mk()
    const span = bassF2()
    s.apply({ changes: { from: span.from, to: span.to, insert: 'e2' } })
    expect(mapSpan(s.get(), 1, span)).toBeNull()
    const s2 = mk()
    s2.apply({ changes: { from: span.to, insert: 'x' } }) // "f2x"
    expect(mapSpan(s2.get(), 1, span)).toBeNull()
    const s3 = mk()
    s3.apply({ changes: { from: span.from, to: span.from + 1, insert: 'g' } })
    expect(mapSpan(s3.get(), 1, span)).toBeNull()
  })
  it('chèn khoảng trắng sát biên không ẩn mark', () => {
    const s = mk()
    const span = bassF2()
    s.apply({ changes: { from: span.from, insert: ' ' } })
    const m = mapSpan(s.get(), 1, span)!
    expect(s.get().doc.sliceString(m.from, m.to)).toBe('f2')
  })
  it('undo bỏ thay đổi văn bản; mark là effect nên không vào lịch sử undo', () => {
    const s = mk()
    const span = bassF2()
    s.apply({ changes: { from: span.from, to: span.to, insert: 'e2' } })
    // Mark animation: effect thuần, không thêm sự kiện undo.
    s.apply({ effects: setPlaying.of([{ from: 0, to: 5, track: 'bells' }]) })
    s.apply({ effects: setPlaying.of([]) })
    let st = s.get()
    undo({ state: st, dispatch: (tr) => (st = tr.state) })
    expect(st.doc.toString()).toBe(SRC)
    // Sau undo chữ giống hệt nhưng token đã bị sửa: ẩn tới khi Update tạo revision mới.
    expect(mapSpan(st, 1, span)).toBeNull()
    const st2 = st.update({ effects: registerRevision.of({ revision: 2, source: st.doc.toString() }) }).state
    expect(mapSpan(st2, 2, span)).toEqual(span)
    // Không còn gì để undo nữa (mark không tạo lịch sử).
    let changed = false
    undo({ state: st2, dispatch: () => (changed = true) })
    expect(changed).toBe(false)
  })
  it('revision không còn thì không tô', () => {
    expect(mapSpan(mk().get(), 99, { from: 0, to: 1 })).toBeNull()
  })
  it('playingField coalesce span trùng', () => {
    const s = mk()
    s.apply({ effects: setPlaying.of([{ from: 0, to: 5, track: 'a' }, { from: 0, to: 5, track: 'b' }, { from: 8, to: 12, track: 'a' }]) })
    expect(s.get().field(playingField).size).toBe(2)
  })
})

describe('cursorContext (gợi ý theo vị trí)', () => {
  const at = (doc: string) => cursorContext(doc.replace('|', ''), doc.indexOf('|'))
  it('trong chuỗi s → trống, chord → hợp âm, struct → x', () => {
    expect(at('d = s("bd h|')).toMatchObject({ in: 'string', fn: 's', word: 'h' })
    expect(at('p = chord("<C A|')).toMatchObject({ in: 'string', fn: 'chord', word: 'A' })
    expect(at('p = chord("C").struct("x |')).toMatchObject({ in: 'string', fn: 'struct' })
    expect(at('a = note("""c4\nd|')).toMatchObject({ in: 'string', fn: 'note', word: 'd' })
  })
  it('sau dấu chấm → method; comment → không gợi ý', () => {
    expect(at('p = chord("C").vo|')).toMatchObject({ in: 'code', afterDot: true, word: 'vo' })
    expect(at('# c#4 |')).toEqual({ in: 'comment' })
    expect(at('a = note("c#4") # x|')).toEqual({ in: 'comment' })
  })
})
