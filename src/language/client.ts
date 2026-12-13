import type { CompileResult } from './types'
import { compile } from './compile'

export type CompileFn = (source: string, revision: number) => Promise<CompileResult>

/** Client gọi worker phân tích. Không có Worker thì biên dịch đồng bộ. */
export class CompileClient {
  private worker: Worker | null = null
  private seq = 0
  private readonly waiting = new Map<number, (r: CompileResult) => void>()

  constructor() {
    if (typeof Worker !== 'undefined') {
      try {
        this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
        this.worker.onmessage = (e: MessageEvent<{ id: number; result: CompileResult }>) => {
          const cb = this.waiting.get(e.data.id)
          this.waiting.delete(e.data.id)
          cb?.(e.data.result)
        }
        this.worker.onerror = () => {
          // Worker hỏng: chuyển sang biên dịch đồng bộ cho các lần sau.
          this.worker?.terminate()
          this.worker = null
          for (const [id, cb] of this.waiting) {
            this.waiting.delete(id)
            cb({ program: null, diagnostics: [{ code: 'E02', message: 'Worker phân tích lỗi, thử lại', span: { from: 0, to: 0 } }] })
          }
        }
      } catch {
        this.worker = null
      }
    }
  }

  compile: CompileFn = (source, revision) => {
    if (!this.worker) return Promise.resolve(compile(source, revision))
    const id = ++this.seq
    return new Promise((res) => {
      this.waiting.set(id, res)
      this.worker!.postMessage({ id, source, revision })
    })
  }

  dispose() {
    this.worker?.terminate()
    this.worker = null
  }
}
