import { HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language'
import { tags as t } from '@lezer/highlight'

type St = { inTriple: boolean }

/** Tô cú pháp Ammic: biến #9CDCFE, hàm #DCDCAA, chuỗi #CE9178, toán tử #D4D4D4. */
const ammicStream = StreamLanguage.define<St>({
  name: 'ammic',
  startState: () => ({ inTriple: false }),
  copyState: (s) => ({ ...s }),
  token(stream, state) {
    if (state.inTriple) {
      while (!stream.eol()) {
        if (stream.match('"""')) {
          state.inTriple = false
          return 'string'
        }
        stream.next()
      }
      return 'string'
    }
    if (stream.eatSpace()) return null
    if (stream.match('"""')) {
      state.inTriple = true
      while (!stream.eol()) {
        if (stream.match('"""')) {
          state.inTriple = false
          break
        }
        stream.next()
      }
      return 'string'
    }
    if (stream.peek() === '"') {
      stream.next()
      while (!stream.eol() && stream.peek() !== '"') stream.next()
      stream.eat('"')
      return 'string'
    }
    if (stream.peek() === '#') {
      stream.skipToEnd()
      return 'comment'
    }
    if (stream.match(/^-?[0-9]+(\.[0-9]+)?/)) return 'number'
    if (stream.match(/^[A-Za-z_][A-Za-z_0-9]*/)) {
      if (stream.match(/^\s*=(?!=)/, false)) {
        // tên track hoặc đối số đặt tên
        return 'variableName'
      }
      if (stream.match(/^\s*\(/, false)) return 'function'
      return 'variableName'
    }
    stream.next()
    return 'operator'
  },
  languageData: { commentTokens: { line: '#' } },
  tokenTable: { function: t.function(t.variableName) },
})

export const ammicHighlight = HighlightStyle.define([
  { tag: t.variableName, color: '#9CDCFE' },
  { tag: t.function(t.variableName), color: '#DCDCAA' },
  { tag: t.string, color: '#CE9178' },
  { tag: t.operator, color: '#D4D4D4' },
  { tag: t.number, color: '#B5CEA8' },
  { tag: t.comment, color: '#6A9955', fontStyle: 'italic' },
])

export function ammicLanguage() {
  return [ammicStream, syntaxHighlighting(ammicHighlight)]
}
