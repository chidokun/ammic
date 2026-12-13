import type { AtomValue, PatItem, PatNode, Program, Span, TrackDef } from '../language/types'
import type { MusicEvent } from './types'
import { defaultPreset } from './presets'
import { type Frac, ZERO, ONE, add, cmp, divInt, min, mul, frac, sub, toNumber } from './fraction'

export type Leaf = {
  readonly value: AtomValue
  readonly span: Span
  readonly start: Frac
  readonly end: Frac
}

/** Truy vấn pattern trong ô c, trả các lá theo thứ tự thời gian của cây. */
export function queryPattern(node: PatNode, cycle: number): Leaf[] {
  const out: Leaf[] = []
  walk(node, cycle, ZERO, ONE, out)
  return out
}

function walk(node: PatNode, cycle: number, start: Frac, dur: Frac, out: Leaf[]) {
  switch (node.type) {
    case 'atom':
      out.push({ value: node.value, span: node.span, start, end: add(start, dur) })
      return
    case 'rest':
      return
    case 'seq': {
      let total = 0
      for (const it of node.items) total += it.weight
      let acc = 0
      for (const it of node.items) {
        const s = add(start, mul(dur, frac(acc, total)))
        const d = mul(dur, frac(it.weight, total))
        renderItem(it, cycle, s, d, out)
        acc += it.weight
      }
      return
    }
    case 'alt': {
      const n = node.items.length
      const idx = ((cycle % n) + n) % n
      renderItem(node.items[idx], cycle, start, dur, out)
      return
    }
  }
}

function renderItem(it: PatItem, cycle: number, start: Frac, dur: Frac, out: Leaf[]) {
  if (it.repeat === 1) {
    walk(it.node, cycle, start, dur, out)
    return
  }
  const d = divInt(dur, it.repeat)
  for (let k = 0; k < it.repeat; k++) {
    walk(it.node, cycle, add(start, mul(d, frac(k))), d, out)
  }
}

type Raw = { start: Frac; end: Frac; midi?: readonly number[]; drum?: MusicEvent['drum']; spans: Span[] }

function trackEvents(track: TrackDef, cycle: number): Raw[] {
  const leaves = queryPattern(track.pattern, cycle)
  const toRaw = (l: Leaf): Raw => {
    const v = l.value
    if (v.kind === 'drum') return { start: l.start, end: l.end, drum: v.drum, spans: [l.span] }
    if (v.kind === 'note') return { start: l.start, end: l.end, midi: [v.midi], spans: [l.span] }
    if (v.kind === 'chord') return { start: l.start, end: l.end, midi: v.midi, spans: [l.span] }
    throw new Error('x không phải âm')
  }
  if (!track.struct) return leaves.map(toRaw)
  // Harmony và mask biên dịch độc lập trên cùng ô.
  const mask = queryPattern(track.struct, cycle)
  const out: Raw[] = []
  for (const x of mask) {
    // Hợp âm chứa onset của x theo khoảng nửa mở [start, end).
    const h = leaves.find((l) => cmp(l.start, x.start) <= 0 && cmp(x.start, l.end) < 0)
    if (!h || h.value.kind !== 'chord') continue
    out.push({ start: x.start, end: min(x.end, h.end), midi: h.value.midi, spans: [h.span, x.span] })
  }
  return out
}

/** expandCycle(program, c) → MusicEvent[] sắp theo start, thứ tự khai báo rồi ordinal. */
export function expandCycle(program: Program, cycle: number): MusicEvent[] {
  const all: { ev: MusicEvent; startF: Frac; ordinal: number }[] = []
  for (const track of program.tracks) {
    const raws = trackEvents(track, cycle)
    const preset = track.sound ?? defaultPreset(track.name, track.kind)
    raws.forEach((r, ordinal) => {
      const ev: MusicEvent = {
        id: `${program.revision}/${cycle}/${track.name}/${ordinal}`,
        revision: program.revision,
        track: track.name,
        trackIndex: track.index,
        cycle,
        start: toNumber(r.start),
        length: toNumber(sub(r.end, r.start)),
        ...(r.drum ? { drum: r.drum } : { midi: r.midi }),
        spans: r.spans,
        preset,
        presetFromCode: track.sound !== null,
        gain: track.gain,
        pan: track.pan,
        strum: track.name === 'strum',
      }
      all.push({ ev, startF: r.start, ordinal })
    })
  }
  all.sort((a, b) => cmp(a.startF, b.startF) || a.ev.trackIndex - b.ev.trackIndex || a.ordinal - b.ordinal)
  return all.map((x) => x.ev)
}

/** Độ dài thật (phân số của ô) của từng item, dùng cho hover @. */
export function itemDurations(node: PatNode): Map<PatItem, Frac> {
  const out = new Map<PatItem, Frac>()
  const visit = (n: PatNode, dur: Frac) => {
    if (n.type === 'seq') {
      let total = 0
      for (const it of n.items) total += it.weight
      for (const it of n.items) {
        const d = mul(dur, frac(it.weight, total))
        out.set(it, d)
        visit(it.node, divInt(d, it.repeat))
      }
    } else if (n.type === 'alt') {
      for (const it of n.items) {
        out.set(it, dur)
        visit(it.node, divInt(dur, it.repeat))
      }
    }
  }
  visit(node, ONE)
  return out
}
