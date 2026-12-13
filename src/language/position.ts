/** Chuyển offset UTF-16 (từ 0) sang dòng/cột hiển thị (từ 1). */
export function lineCol(source: string, offset: number): { line: number; col: number } {
  let line = 1
  let lineStart = 0
  const end = Math.min(offset, source.length)
  for (let i = 0; i < end; i++) {
    if (source.charCodeAt(i) === 10) {
      line++
      lineStart = i + 1
    }
  }
  return { line, col: end - lineStart + 1 }
}

export function formatPos(source: string, offset: number): string {
  const { line, col } = lineCol(source, offset)
  return `dòng ${line}, cột ${col}`
}
