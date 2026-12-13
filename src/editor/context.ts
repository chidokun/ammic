/** Ngữ cảnh con trỏ: trong chuỗi của note/chord/s/struct hay ngoài chuỗi. Thuần, không DOM. */
export type CursorContext =
  | { in: 'code'; afterDot: boolean; word: string }
  | { in: 'string'; fn: string; word: string; wordFrom: number }
  | { in: 'comment' }

export function cursorContext(doc: string, pos: number): CursorContext {
  let i = 0
  let lastIdent = ''
  let lastCallee = ''
  while (i < pos) {
    const ch = doc[i]
    if (ch === '#') {
      const nl = doc.indexOf('\n', i)
      if (nl < 0 || nl >= pos) return { in: 'comment' }
      i = nl + 1
      continue
    }
    if (ch === '"') {
      const triple = doc.startsWith('"""', i)
      const open = i + (triple ? 3 : 1)
      const close = triple ? doc.indexOf('"""', open) : (() => {
        let j = open
        while (j < doc.length && doc[j] !== '"' && doc[j] !== '\n') j++
        return j < doc.length && doc[j] === '"' ? j : -1
      })()
      if (close < 0 || close >= pos) {
        if (pos < open) return { in: 'code', afterDot: false, word: '' }
        let ws = pos
        while (ws > open && !/[\s[\]<>@*"]/.test(doc[ws - 1])) ws--
        return { in: 'string', fn: lastCallee, word: doc.slice(ws, pos), wordFrom: ws }
      }
      i = close + (triple ? 3 : 1)
      continue
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i
      while (j < doc.length && /[A-Za-z_0-9]/.test(doc[j])) j++
      if (j >= pos) {
        const before = doc.slice(0, i).trimEnd()
        return { in: 'code', afterDot: before.endsWith('.'), word: doc.slice(i, pos) }
      }
      lastIdent = doc.slice(i, j)
      i = j
      continue
    }
    if (ch === '(') lastCallee = lastIdent
    i++
  }
  const before = doc.slice(0, pos).trimEnd()
  return { in: 'code', afterDot: before.endsWith('.'), word: '' }
}
