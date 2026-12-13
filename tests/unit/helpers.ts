import { compile } from '../../src/language/compile'
import type { Program } from '../../src/language/types'

export function mustCompile(src: string, revision = 1): Program {
  const r = compile(src, revision)
  if (!r.program) throw new Error('compile lỗi: ' + JSON.stringify(r.diagnostics))
  return r.program
}

export function diagsOf(src: string) {
  return compile(src, 1).diagnostics
}
