import type { Diagnostic, PatItem, PatNode, Span } from './types'
import { LIMITS } from './types'
import { formatPos } from './position'
import type { Resolved } from './pitch'

export type Resolver = (text: string) => Resolved

type Ctx = {
  readonly doc: string
  /** Vị trí kết thúc nội dung chuỗi (không gồm dấu nháy). */
  readonly end: number
  readonly resolve: Resolver
  readonly diags: Diagnostic[]
  pos: number
}

const WS = /\s/
const isSpecial = (ch: string) => ch === '[' || ch === ']' || ch === '<' || ch === '>' || ch === '@' || ch === '*'

class Abort extends Error {}

function fail(ctx: Ctx, d: Diagnostic): never {
  ctx.diags.push(d)
  throw new Abort()
}

function skipWs(ctx: Ctx) {
  while (ctx.pos < ctx.end && WS.test(ctx.doc[ctx.pos])) ctx.pos++
}

/**
 * Parse mini-notation trong khoảng [from,to) của văn bản gốc. Offset trong AST là offset tuyệt đối
 * của tài liệu. Trả null và ghi diagnostic khi lỗi.
 */
export function parsePattern(
  doc: string,
  from: number,
  to: number,
  resolve: Resolver,
  diags: Diagnostic[],
): PatNode | null {
  const ctx: Ctx = { doc, end: to, resolve, diags, pos: from }
  try {
    skipWs(ctx)
    if (ctx.pos >= ctx.end) {
      fail(ctx, {
        code: 'E02',
        message: 'Pattern rỗng',
        span: { from, to },
        hint: 'Ví dụ: "c4 e4 g4" hoặc "~" để im lặng',
      })
    }
    const items = parseItems(ctx, null, 0)
    const first = items[0].span.from
    const last = items[items.length - 1].span.to
    return { type: 'seq', items, span: { from: first, to: last } }
  } catch (e) {
    if (e instanceof Abort) return null
    throw e
  }
}

function parseItems(ctx: Ctx, opener: { ch: '[' | '<'; at: number } | null, depth: number): PatItem[] {
  const items: PatItem[] = []
  const closer = opener ? (opener.ch === '[' ? ']' : '>') : null
  for (;;) {
    skipWs(ctx)
    if (ctx.pos >= ctx.end) {
      if (opener) {
        fail(ctx, {
          code: 'E01',
          message: `Thiếu ${closer} cho nhóm mở ở ${formatPos(ctx.doc, opener.at)}`,
          span: { from: opener.at, to: opener.at + 1 },
          hint: `Thêm ${closer} để đóng nhóm`,
        })
      }
      return items
    }
    const ch = ctx.doc[ctx.pos]
    if (ch === ']' || ch === '>') {
      if (ch === closer) return items
      if (opener) {
        fail(ctx, {
          code: 'E01',
          message: `Thiếu ${closer} cho nhóm mở ở ${formatPos(ctx.doc, opener.at)}, gặp ${ch}`,
          span: { from: opener.at, to: ctx.pos + 1 },
          hint: `Đổi ${ch} thành ${closer}`,
        })
      }
      fail(ctx, {
        code: 'E02',
        message: `Dấu ${ch} thừa, không có nhóm nào đang mở`,
        span: { from: ctx.pos, to: ctx.pos + 1 },
        hint: `Xóa ${ch} hoặc thêm ${ch === ']' ? '[' : '<'} phía trước`,
      })
    }
    items.push(parseItem(ctx, depth, opener?.ch === '<'))
  }
}

function parseUint(ctx: Ctx, op: '@' | '*', opAt: number): number {
  let p = ctx.pos
  while (p < ctx.end && ctx.doc[p] >= '0' && ctx.doc[p] <= '9') p++
  const digits = ctx.doc.slice(ctx.pos, p)
  const max = op === '@' ? LIMITS.maxWeight : LIMITS.maxRepeat
  const span = { from: opAt, to: Math.max(p, opAt + 1) }
  if (!digits || digits[0] === '0') {
    fail(ctx, {
      code: 'E02',
      message: `${op}${digits} không hợp lệ, cần số nguyên ${op}1…${op}${max}`,
      span,
      hint: op === '@' ? 'Ví dụ: c4@3 d4' : 'Ví dụ: hh*4',
    })
  }
  const n = Number(digits)
  if (n > max) {
    fail(ctx, {
      code: 'E05',
      message: `${op}${digits} vượt giới hạn ${op}1…${op}${max}`,
      span,
      hint: `Giảm xuống tối đa ${op}${max}`,
    })
  }
  ctx.pos = p
  return n
}

function parseItem(ctx: Ctx, depth: number, inAlt: boolean): PatItem {
  const start = ctx.pos
  const node = parseAtom(ctx, depth)
  let weight = 1
  let repeat = 1
  let usedAt = false
  let usedStar = false
  while (ctx.pos < ctx.end && (ctx.doc[ctx.pos] === '@' || ctx.doc[ctx.pos] === '*')) {
    const op = ctx.doc[ctx.pos] as '@' | '*'
    const opAt = ctx.pos
    ctx.pos++
    if ((op === '@' && usedAt) || (op === '*' && usedStar)) {
      fail(ctx, { code: 'E02', message: `Lặp lại ${op} trên cùng atom`, span: { from: opAt, to: opAt + 1 } })
    }
    if ((op === '@' && usedStar) || (op === '*' && usedAt)) {
      fail(ctx, {
        code: 'E02',
        message: 'Không ghép * và @ trên cùng atom',
        span: { from: start, to: ctx.pos },
        hint: 'Bọc trong nhóm: [c4*2]@3',
      })
    }
    const n = parseUint(ctx, op, opAt)
    if (op === '@') {
      if (inAlt) {
        fail(ctx, {
          code: 'E02',
          message: 'Không dùng @ trực tiếp trong nhóm < >',
          span: { from: opAt, to: ctx.pos },
          hint: 'Bọc bằng nhóm vuông: <[c2@3 g2] f2>',
        })
      }
      usedAt = true
      weight = n
    } else {
      usedStar = true
      repeat = n
    }
  }
  if (ctx.pos < ctx.end && !WS.test(ctx.doc[ctx.pos]) && !isSpecial(ctx.doc[ctx.pos])) {
    // vd: "[a b]c" — dính token ngay sau nhóm.
    fail(ctx, {
      code: 'E02',
      message: 'Thiếu khoảng trắng giữa hai phần tử',
      span: { from: ctx.pos, to: ctx.pos + 1 },
      hint: 'Thêm dấu cách',
    })
  }
  return { node, weight, repeat, span: { from: start, to: ctx.pos } }
}

function parseAtom(ctx: Ctx, depth: number): PatNode {
  const ch = ctx.doc[ctx.pos]
  if (ch === '[' || ch === '<') {
    const at = ctx.pos
    if (depth + 1 > LIMITS.maxDepth) {
      fail(ctx, {
        code: 'E05',
        message: `Nhóm lồng quá ${LIMITS.maxDepth} cấp`,
        span: { from: at, to: at + 1 },
        hint: 'Gộp bớt nhóm [ ] hoặc < >',
      })
    }
    ctx.pos++
    const items = parseItems(ctx, { ch, at }, depth + 1)
    ctx.pos++ // closer
    const span = { from: at, to: ctx.pos }
    if (items.length === 0) {
      fail(ctx, { code: 'E02', message: 'Nhóm rỗng', span, hint: ch === '[' ? 'Ví dụ: [c4 e4] hoặc [~]' : 'Ví dụ: <C Am>' })
    }
    return ch === '[' ? { type: 'seq', items, span } : { type: 'alt', items, span }
  }
  if (ch === '@' || ch === '*') {
    fail(ctx, {
      code: 'E02',
      message: `${ch} cần đứng sau một nốt hoặc nhóm`,
      span: { from: ctx.pos, to: ctx.pos + 1 },
      hint: ch === '@' ? 'Ví dụ: c4@3' : 'Ví dụ: hh*4',
    })
  }
  const start = ctx.pos
  while (ctx.pos < ctx.end && !WS.test(ctx.doc[ctx.pos]) && !isSpecial(ctx.doc[ctx.pos])) ctx.pos++
  const text = ctx.doc.slice(start, ctx.pos)
  const span: Span = { from: start, to: ctx.pos }
  if (text === '~') return { type: 'rest', span }
  const r = ctx.resolve(text)
  if (!r.ok) fail(ctx, { code: 'E02', message: r.message, span, hint: r.hint })
  return { type: 'atom', text, span, value: r.value }
}

/** Ước lượng đệ quy số onset tối đa mỗi ô: sum sequence, max alternate, nhân repeat. */
export function estimateOnsets(node: PatNode): number {
  switch (node.type) {
    case 'atom':
      return 1
    case 'rest':
      return 0
    case 'seq': {
      let s = 0
      for (const it of node.items) s += estimateOnsets(it.node) * it.repeat
      return s
    }
    case 'alt': {
      let m = 0
      for (const it of node.items) m = Math.max(m, estimateOnsets(it.node) * it.repeat)
      return m
    }
  }
}
