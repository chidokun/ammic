import type { Diagnostic, Span } from './types'
import { formatPos } from './position'

export type Tok =
  | { t: 'ident'; text: string; span: Span }
  | { t: 'number'; value: number; text: string; span: Span }
  /** contentFrom/contentTo: nội dung không gồm dấu nháy. */
  | { t: 'string'; span: Span; contentFrom: number; contentTo: number; triple: boolean }
  | { t: 'punct'; ch: '(' | ')' | '.' | ',' | '='; span: Span }
  | { t: 'newline'; span: Span }
  | { t: 'eof'; span: Span }

const IDENT_START = /[A-Za-z_]/
const IDENT = /[A-Za-z_0-9]/

/**
 * Lexer có offset. Comment bắt đầu bằng # ngoài string tới hết dòng. Chuỗi nháy kép một dòng
 * hoặc ba nháy kép đa dòng, không escape, không interpolation.
 */
export function lex(src: string, diags: Diagnostic[]): Tok[] {
  const toks: Tok[] = []
  let i = 0
  const n = src.length
  while (i < n) {
    const ch = src[i]
    if (ch === '\n') {
      toks.push({ t: 'newline', span: { from: i, to: i + 1 } })
      i++
      continue
    }
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      i++
      continue
    }
    if (ch === '#') {
      while (i < n && src[i] !== '\n') i++
      continue
    }
    if (ch === '"') {
      const start = i
      if (src.startsWith('"""', i)) {
        const close = src.indexOf('"""', i + 3)
        if (close < 0) {
          diags.push({
            code: 'E01',
            message: `Thiếu """ đóng chuỗi mở ở ${formatPos(src, start)}`,
            span: { from: start, to: start + 3 },
            hint: 'Kết thúc chuỗi nhiều dòng bằng """',
          })
          return finish(toks, n)
        }
        toks.push({ t: 'string', span: { from: start, to: close + 3 }, contentFrom: start + 3, contentTo: close, triple: true })
        i = close + 3
        continue
      }
      let j = i + 1
      while (j < n && src[j] !== '"' && src[j] !== '\n') j++
      if (j >= n || src[j] === '\n') {
        diags.push({
          code: 'E01',
          message: `Thiếu " đóng chuỗi mở ở ${formatPos(src, start)}`,
          span: { from: start, to: j },
          hint: 'Đóng chuỗi trên cùng dòng, hoặc dùng """ cho chuỗi nhiều dòng',
        })
        // Bỏ qua tới hết dòng để tiếp tục tìm lỗi khác.
        i = j
        continue
      }
      toks.push({ t: 'string', span: { from: start, to: j + 1 }, contentFrom: start + 1, contentTo: j, triple: false })
      i = j + 1
      continue
    }
    if (IDENT_START.test(ch)) {
      const start = i
      while (i < n && IDENT.test(src[i])) i++
      toks.push({ t: 'ident', text: src.slice(start, i), span: { from: start, to: i } })
      continue
    }
    if ((ch >= '0' && ch <= '9') || (ch === '-' && i + 1 < n && src[i + 1] >= '0' && src[i + 1] <= '9')) {
      const m = /^-?[0-9]+(\.[0-9]+)?/.exec(src.slice(i, i + 64))!
      const text = m[0]
      toks.push({ t: 'number', value: Number(text), text, span: { from: i, to: i + text.length } })
      i += text.length
      continue
    }
    if (ch === '(' || ch === ')' || ch === '.' || ch === ',' || ch === '=') {
      toks.push({ t: 'punct', ch, span: { from: i, to: i + 1 } })
      i++
      continue
    }
    // Ký tự lạ: gom cả cụm để báo một lỗi.
    const start = i
    while (i < n && !/[\sA-Za-z_0-9"#().,=]/.test(src[i])) i++
    if (i === start) i++
    diags.push({
      code: 'E02',
      message: `Ký tự không hợp lệ: ${src.slice(start, i)}`,
      span: { from: start, to: i },
      hint: 'Mỗi dòng có dạng ten = note("c4 e4")',
    })
  }
  return finish(toks, n)
}

function finish(toks: Tok[], n: number): Tok[] {
  toks.push({ t: 'eof', span: { from: n, to: n } })
  return toks
}
