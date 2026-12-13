import { linter, type Diagnostic as CmDiagnostic } from '@codemirror/lint'
import type { EditorView } from '@codemirror/view'
import type { CompileResult, Diagnostic } from '../language/types'

export type LintSink = (source: string, result: CompileResult) => void

export function toCm(d: Diagnostic, docLength: number): CmDiagnostic {
  let from = Math.min(d.span.from, docLength)
  let to = Math.min(Math.max(d.span.to, from), docLength)
  if (from === to) {
    if (to < docLength) to++
    else if (from > 0) from--
  }
  return {
    from,
    to,
    severity: 'error',
    source: d.code,
    message: `${d.code} ${d.message}${d.hint ? `. ${d.hint}` : ''}`,
  }
}

/**
 * Lint sau 150 ms bằng worker, tách requestId khỏi lệnh thực thi: kết quả cũ bị bỏ.
 * Không bao giờ chạy nhạc.
 */
export function ammicLinter(compile: (src: string, rev: number) => Promise<CompileResult>, onResult: LintSink) {
  let seq = 0
  return linter(
    async (view: EditorView) => {
      const id = ++seq
      const source = view.state.doc.toString()
      const result = await compile(source, -id)
      if (id !== seq) return []
      onResult(source, result)
      return result.diagnostics.map((d) => toCm(d, view.state.doc.length))
    },
    { delay: 150 },
  )
}
