/// <reference lib="webworker" />
import { compile } from './compile'

type Req = { id: number; source: string; revision: number }

self.onmessage = (e: MessageEvent<Req>) => {
  const { id, source, revision } = e.data
  // AST là dữ liệu thuần nên clone được qua postMessage.
  const result = compile(source, revision)
  ;(self as unknown as Worker).postMessage({ id, result })
}
