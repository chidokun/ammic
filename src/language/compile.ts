import type { CompileResult, Diagnostic, MethodName, PatNode, SourceKind, Span, SpiralPlace, TrackDef } from './types'
import { LIMITS, METHODS, PRESETS, SOURCES } from './types'
import { lex, type Tok } from './lexer'
import { lineCol } from './position'
import { estimateOnsets, parsePattern, type Resolver } from './pattern'
import { resolveDrum, resolveNote, resolveX } from './pitch'
import { resolveChord } from './chords'

const RESOLVERS: Record<SourceKind, Resolver> = { note: resolveNote, chord: resolveChord, s: resolveDrum }

class Stop extends Error {}

type Arg =
  | { kind: 'string'; tok: Extract<Tok, { t: 'string' }> }
  | { kind: 'number'; value: number; span: Span }
  | { kind: 'named'; name: string; value: Extract<Tok, { t: 'string' }>; span: Span }

type MethodCall = { name: string; nameSpan: Span; args: Arg[]; span: Span }

/**
 * Biên dịch toàn văn bản. Kết quả lỗi có program=null. Không thực thi bất kỳ đoạn mã nào:
 * nguồn chỉ được đọc như dữ liệu theo grammar ràng buộc ở §5.1.
 */
export function compile(source: string, revision: number): CompileResult {
  const diags: Diagnostic[] = []
  const bytes = new TextEncoder().encode(source).length
  if (bytes > LIMITS.maxSourceBytes) {
    diags.push({
      code: 'E05',
      message: `Mã nguồn ${Math.ceil(bytes / 1024)} KiB vượt giới hạn 64 KiB`,
      span: { from: 0, to: Math.min(source.length, 1) },
      hint: 'Tách bớt track hoặc rút gọn pattern',
    })
    return { program: null, diagnostics: diags }
  }
  const toks = lex(source, diags)
  const p = new Parser(source, toks, diags)
  const tracks = p.program()
  if (diags.length > 0) return { program: null, diagnostics: sortDiags(diags) }
  return { program: Object.freeze({ revision, tracks: Object.freeze(tracks) }), diagnostics: [] }
}

function sortDiags(d: Diagnostic[]): Diagnostic[] {
  return [...d].sort((a, b) => a.span.from - b.span.from)
}

class Parser {
  private i = 0
  private depth = 0
  private readonly names = new Map<string, Span>()
  private totalOnsets = 0

  constructor(
    private readonly src: string,
    private readonly toks: Tok[],
    private readonly diags: Diagnostic[],
  ) {}

  private peek(): Tok {
    // Trong ngoặc hàm cho phép xuống dòng.
    while (this.depth > 0 && this.toks[this.i].t === 'newline') this.i++
    return this.toks[this.i]
  }

  private next(): Tok {
    const t = this.peek()
    if (t.t !== 'eof') this.i++
    return t
  }

  private err(d: Diagnostic): never {
    this.diags.push(d)
    throw new Stop()
  }

  private describe(t: Tok): string {
    switch (t.t) {
      case 'eof':
        return 'cuối tệp'
      case 'newline':
        return 'xuống dòng'
      case 'ident':
        return t.text
      case 'number':
        return t.text
      case 'string':
        return 'chuỗi'
      case 'punct':
        return t.ch
    }
  }

  private expectPunct(ch: '(' | ')' | '.' | ',' | '=', what: string, hint?: string, opener?: Span): Tok {
    const t = this.peek()
    if (t.t === 'punct' && t.ch === ch) {
      this.next()
      return t
    }
    if (opener && ch === ')') {
      const { line, col } = lineCol(this.src, opener.from)
      this.err({
        code: 'E01',
        message: `Thiếu ) cho ngoặc mở ở dòng ${line}, cột ${col}`,
        span: opener,
        hint: hint ?? 'Thêm ) để đóng lời gọi',
      })
    }
    this.err({
      code: 'E02',
      message: `Cần ${what}, gặp ${this.describe(t)}`,
      span: t.span.from === t.span.to ? { from: t.span.from, to: Math.min(this.src.length, t.span.from + 1) } : t.span,
      hint,
    })
  }

  program(): TrackDef[] {
    const tracks: TrackDef[] = []
    for (;;) {
      this.depth = 0
      const t = this.toks[this.i]
      if (t.t === 'eof') break
      if (t.t === 'newline') {
        this.i++
        continue
      }
      try {
        const tr = this.assignment(tracks.length)
        if (tr) tracks.push(tr)
      } catch (e) {
        if (!(e instanceof Stop)) throw e
        this.recover()
      }
    }
    return tracks
  }

  /** Bỏ qua tới hết câu hiện tại (newline ngoài ngoặc). */
  private recover() {
    let depth = this.depth
    this.depth = 0
    while (this.i < this.toks.length) {
      const t = this.toks[this.i]
      if (t.t === 'eof') return
      if (t.t === 'punct' && t.ch === '(') depth++
      if (t.t === 'punct' && t.ch === ')') depth = Math.max(0, depth - 1)
      this.i++
      if (t.t === 'newline' && depth === 0) {
        // Dòng kế bắt đầu bằng ident + "=" thì chắc chắn là câu mới.
        return
      }
      if (t.t === 'newline' && depth > 0) {
        const n1 = this.toks[this.i]
        const n2 = this.toks[this.i + 1]
        if (n1?.t === 'ident' && n2?.t === 'punct' && n2.ch === '=') return
      }
    }
  }

  private assignment(index: number): TrackDef | null {
    const idTok = this.next()
    if (idTok.t !== 'ident') {
      this.err({
        code: 'E02',
        message: `Câu phải bắt đầu bằng tên track, gặp ${this.describe(idTok)}`,
        span: idTok.span,
        hint: 'Ví dụ: bass = note("c2 g2")',
      })
    }
    this.expectPunct('=', 'dấu =', `Ví dụ: ${idTok.text} = note("c4")`)
    const srcTok = this.next()
    if (srcTok.t !== 'ident') {
      this.err({
        code: 'E02',
        message: `Cần note, chord hoặc s, gặp ${this.describe(srcTok)}`,
        span: srcTok.span,
        hint: `Ví dụ: ${idTok.text} = note("c4")`,
      })
    }
    if (!(SOURCES as readonly string[]).includes(srcTok.text)) {
      this.err({
        code: 'E04',
        message: `${srcTok.text} không phải nguồn hợp lệ. Dùng note, chord hoặc s`,
        span: srcTok.span,
        hint: `Ví dụ: ${idTok.text} = note("c4 e4")`,
      })
    }
    const kind = srcTok.text as SourceKind
    const open = this.expectPunct('(', '(', `Ví dụ: ${kind}("…")`)
    this.depth++
    const strTok = this.peek()
    if (strTok.t !== 'string') {
      this.err({
        code: 'E02',
        message: `${kind} cần một chuỗi pattern, gặp ${this.describe(strTok)}`,
        span: strTok.span.from === strTok.span.to ? open.span : strTok.span,
        hint: `Ví dụ: ${kind}(${kind === 's' ? '"bd hh sd hh"' : kind === 'chord' ? '"<C Am F G>"' : '"c4 e4 g4"'})`,
      })
    }
    this.next()
    this.expectPunct(')', ')', undefined, open.span)
    this.depth--

    const calls: MethodCall[] = []
    for (;;) {
      const t = this.peek()
      if (!(t.t === 'punct' && t.ch === '.')) break
      this.next()
      const m = this.next()
      if (m.t !== 'ident') {
        this.err({ code: 'E02', message: `Cần tên method sau dấu chấm, gặp ${this.describe(m)}`, span: m.span })
      }
      const mOpen = this.expectPunct('(', '(', `Ví dụ: .${m.text}()`)
      this.depth++
      const args: Arg[] = []
      for (;;) {
        const a = this.peek()
        if (a.t === 'punct' && a.ch === ')') break
        if (args.length > 0) this.expectPunct(',', 'dấu , hoặc )', undefined, mOpen.span)
        args.push(this.arg())
      }
      const close = this.expectPunct(')', ')', undefined, mOpen.span)
      this.depth--
      calls.push({ name: m.text, nameSpan: m.span, args, span: { from: t.span.from, to: close.span.to } })
    }
    const end = this.peek()
    if (end.t !== 'newline' && end.t !== 'eof') {
      this.err({
        code: 'E02',
        message: `Cần xuống dòng sau câu gán, gặp ${this.describe(end)}`,
        span: end.span,
        hint: 'Mỗi track nằm trên một câu riêng',
      })
    }
    const stmtEnd = this.toks[this.i - 1].span.to

    // ---- Ngữ nghĩa ----
    const name = idTok.text
    const prev = this.names.get(name)
    if (prev) {
      const { line } = lineCol(this.src, prev.from)
      this.diags.push({
        code: 'E03',
        message: `${name} đã được khai báo ở dòng ${line}`,
        span: idTok.span,
        hint: `Đổi tên, ví dụ ${name}2`,
      })
      return null
    }
    this.names.set(name, idTok.span)
    if (index >= LIMITS.maxTracks) {
      this.diags.push({
        code: 'E05',
        message: `Vượt giới hạn ${LIMITS.maxTracks} track`,
        span: idTok.span,
        hint: 'Gộp hoặc xóa bớt track',
      })
      return null
    }

    const methods = new Map<MethodName, MethodCall>()
    for (const c of calls) {
      if (!(METHODS as readonly string[]).includes(c.name)) {
        this.diags.push({
          code: 'E04',
          message: `${c.name} không phải method hợp lệ`,
          span: c.nameSpan,
          hint: `Dùng ${METHODS.join(', ')}`,
        })
        continue
      }
      if (methods.has(c.name as MethodName)) {
        this.diags.push({ code: 'E04', message: `.${c.name}() chỉ dùng tối đa một lần`, span: c.nameSpan, hint: 'Xóa lời gọi trùng' })
        continue
      }
      methods.set(c.name as MethodName, c)
    }

    const pattern = parsePattern(this.src, strTok.contentFrom, strTok.contentTo, RESOLVERS[kind], this.diags)

    let struct: PatNode | null = null
    let voicing = false
    let spiral: { place: SpiralPlace } | null = null
    let gain = 1
    let pan = 0
    let sound: string | null = null
    const bad = (c: MethodCall, message: string, hint?: string) =>
      this.diags.push({ code: 'E04', message, span: c.nameSpan, hint })

    const v = methods.get('voicing')
    if (v) {
      if (kind !== 'chord') bad(v, '.voicing() chỉ dùng cho chord')
      else if (v.args.length) bad(v, '.voicing() không nhận đối số', 'Viết .voicing()')
      else voicing = true
    }
    const st = methods.get('struct')
    if (st) {
      const a = st.args[0]
      if (kind !== 'chord' || st.args.length !== 1 || a.kind !== 'string') {
        bad(st, 'struct cần chord và một chuỗi nhịp x, ~', 'Ví dụ: chord("C G").struct("x ~ x x")')
      } else {
        struct = parsePattern(this.src, a.tok.contentFrom, a.tok.contentTo, resolveX, this.diags)
      }
    }
    const sp = methods.get('spiral')
    if (sp) {
      if (sp.args.length === 0) spiral = { place: 'behind' }
      else {
        const a = sp.args[0]
        const val = a.kind === 'named' ? this.src.slice(a.value.contentFrom, a.value.contentTo) : ''
        if (sp.args.length !== 1 || a.kind !== 'named' || a.name !== 'place' || (val !== 'behind' && val !== 'front')) {
          bad(sp, '.spiral() nhận place="behind" hoặc place="front"', 'Ví dụ: .spiral(place="behind")')
        } else spiral = { place: val }
      }
    }
    const g = methods.get('gain')
    if (g) {
      const a = g.args[0]
      if (g.args.length !== 1 || a.kind !== 'number' || a.value < 0 || a.value > 2) {
        bad(g, '.gain() cần một số từ 0 đến 2', 'Ví dụ: .gain(0.5)')
      } else gain = a.value
    }
    const pn = methods.get('pan')
    if (pn) {
      const a = pn.args[0]
      if (pn.args.length !== 1 || a.kind !== 'number' || a.value < -1 || a.value > 1) {
        bad(pn, '.pan() cần một số từ -1 đến 1', 'Ví dụ: .pan(-0.3)')
      } else pan = a.value
    }
    const so = methods.get('sound')
    if (so) {
      const a = so.args[0]
      const val = a?.kind === 'string' ? this.src.slice(a.tok.contentFrom, a.tok.contentTo) : ''
      const allowed: readonly string[] = kind === 's' ? ['kit'] : PRESETS.filter((x) => x !== 'kit')
      if (so.args.length !== 1 || a.kind !== 'string' || !allowed.includes(val)) {
        bad(so, `.sound() cần tên preset: ${allowed.join(', ')}`, `Ví dụ: .sound("${allowed[0]}")`)
      } else sound = val
    }

    if (!pattern || (st && !struct && kind === 'chord' && st.args[0]?.kind === 'string')) return null
    const onsetEstimate = struct ? Math.max(estimateOnsets(pattern), estimateOnsets(struct)) : estimateOnsets(pattern)
    if (onsetEstimate > LIMITS.maxOnsetsPerTrack) {
      this.diags.push({
        code: 'E05',
        message: `Pattern vượt ${LIMITS.maxOnsetsPerTrack} lần đánh mỗi ô (ước lượng ${onsetEstimate}). Giảm số lần lặp`,
        span: { from: strTok.contentFrom, to: strTok.contentTo },
      })
      return null
    }
    this.totalOnsets += onsetEstimate
    if (this.totalOnsets > LIMITS.maxOnsetsTotal) {
      this.diags.push({
        code: 'E05',
        message: `Toàn bài vượt ${LIMITS.maxOnsetsTotal} lần đánh mỗi ô. Giảm số lần lặp`,
        span: { from: strTok.contentFrom, to: strTok.contentTo },
      })
      return null
    }
    return Object.freeze({
      name,
      index,
      kind,
      nameSpan: idTok.span,
      span: { from: idTok.span.from, to: stmtEnd },
      pattern,
      struct,
      voicing,
      spiral,
      gain,
      pan,
      sound,
      onsetEstimate,
    })
  }

  private arg(): Arg {
    const t = this.next()
    if (t.t === 'string') return { kind: 'string', tok: t }
    if (t.t === 'number') return { kind: 'number', value: t.value, span: t.span }
    if (t.t === 'ident') {
      this.expectPunct('=', 'dấu = sau tên đối số', `Ví dụ: ${t.text}="behind"`)
      const v = this.next()
      if (v.t !== 'string') {
        this.err({ code: 'E02', message: `Đối số ${t.text} cần một chuỗi`, span: v.span, hint: `Ví dụ: ${t.text}="behind"` })
      }
      return { kind: 'named', name: t.text, value: v, span: { from: t.span.from, to: v.span.to } }
    }
    this.err({ code: 'E02', message: `Đối số không hợp lệ: ${this.describe(t)}`, span: t.span })
  }
}
