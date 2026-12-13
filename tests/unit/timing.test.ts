import { describe, expect, it } from 'vitest'
import { expandCycle } from '../../src/music/expand'
import { plan, strumOffset, playbackRate, dbToGain } from '../../src/audio/planner'
import { TempoMap } from '../../src/audio/clock'
import { mustCompile } from './helpers'

const at120 = (src: string, cycle = 0) => plan(expandCycle(mustCompile(src), cycle), new TempoMap(0, 0, 120))

describe('T01–T05', () => {
  it('T01: 120 BPM s("bd hh sd [hh bd]")', () => {
    const ev = at120('kit = s("bd hh sd [hh bd]")')
    expect(ev.map((e) => e.atSec)).toEqual([0, 0.5, 1, 1.5, 1.75])
    expect(ev.slice(3).map((e) => e.endSec - e.atSec)).toEqual([0.25, 0.25])
    expect(ev.map((e) => e.drum)).toEqual(['bd', 'hh', 'sd', 'hh', 'bd'])
  })
  it('T02: note("c4@2 ~ d4")', () => {
    const ev = at120('a = note("c4@2 ~ d4")')
    expect(ev).toHaveLength(2)
    expect([ev[0].midi, ev[0].atSec, ev[0].endSec]).toEqual([[60], 0, 1])
    expect([ev[1].midi, ev[1].atSec, ev[1].endSec]).toEqual([[62], 1.5, 2])
  })
  it('T03: chord luân phiên', () => {
    const p = mustCompile('p = chord("<C^7 [Baug B7] Em9 [Dm G]>").voicing()')
    const c0 = expandCycle(p, 0)
    expect(c0).toHaveLength(1)
    expect(c0[0].midi).toHaveLength(4)
    const c1 = expandCycle(p, 1)
    expect(c1.map((e) => [e.start, e.length])).toEqual([[0, 0.5], [0.5, 0.5]])
    expect(c1[0].midi).toEqual([59, 63, 67])
    expect(expandCycle(p, 2)[0].midi).toHaveLength(5)
    expect(expandCycle(p, 4)[0].midi).toEqual([48, 52, 55, 59])
  })
  it('T04: struct sáng tên hợp âm và đúng x', () => {
    const src = 'p = chord("[C G]").voicing().struct("x ~ x x")'
    const ev = expandCycle(mustCompile(src), 0)
    expect(ev.map((e) => e.start)).toEqual([0, 0.5, 0.75])
    const xs = [...src.matchAll(/x/g)].map((m) => m.index!)
    for (const [i, e] of ev.entries()) {
      expect(e.spans).toHaveLength(2)
      expect(src.slice(e.spans[0].from, e.spans[0].to)).toBe(i === 0 ? 'C' : 'G')
      expect(e.spans[1].from).toBe([xs[0], xs[1], xs[2]][i])
    }
  })
  it('struct: không onset mới khi hợp âm đổi giữa slot x, không event khi harmony nghỉ', () => {
    const ev = expandCycle(mustCompile('p = chord("[C ~ G G]").struct("[x x]")'), 0)
    // x1 [0,.5) chứa C ở 0 → C tới min(.5, .25); x2 [.5,1) onset .5 thuộc G [.5,.75)
    expect(ev.map((e) => [e.start, e.length])).toEqual([[0, 0.25], [0.5, 0.25]])
    const rest = expandCycle(mustCompile('p = chord("~ C").struct("x x")'), 0)
    expect(rest.map((e) => e.start)).toEqual([0.5])
  })
  it('T05: c#4*4 và comment cuối dòng', () => {
    const src = 'a = note("c#4*4") # test'
    const ev = expandCycle(mustCompile(src), 0)
    expect(ev.map((e) => e.midi)).toEqual([[61], [61], [61], [61]])
    for (const e of ev) expect(src.slice(e.spans[0].from, e.spans[0].to)).toBe('c#4')
  })
  it('nhóm góc dùng cùng chỉ số c cho mọi cấp, kể cả lặp', () => {
    const p = mustCompile('a = note("<c4 d4>*2 <[e4 <f4 g4>]>")')
    expect(expandCycle(p, 1).map((e) => e.midi![0])).toEqual([62, 62, 64, 67])
    expect(expandCycle(p, 2).map((e) => e.midi![0])).toEqual([60, 60, 64, 65])
  })
  it('id = revision/cycle/track/ordinal, sắp theo start, thứ tự khai báo, ordinal', () => {
    const p = mustCompile('a = note("c4 d4")\nb = s("bd")', 7)
    const ev = expandCycle(p, 3)
    expect(ev.map((e) => e.id)).toEqual(['7/3/a/0', '7/3/b/0', '7/3/a/1'])
    for (const e of ev) expect(Number(!!e.midi) + Number(!!e.drum)).toBe(1)
  })
  it('không có bar ngầm ở newline trong chuỗi', () => {
    const p = mustCompile('a = note("""c4 d4\ne4 f4""")')
    expect(expandCycle(p, 0).map((e) => e.start)).toEqual([0, 0.25, 0.5, 0.75])
  })
  it('studio.loop: bass ô 1 c2@3 g2', () => {
    const p = mustCompile('bass = note("<[c2@3 g2] [a1 d2] f2 [g1@3 d2] e2 [a1 d2] g1 g1>")')
    expect(expandCycle(p, 0).map((e) => [e.midi![0], e.start, e.length])).toEqual([[36, 0, 0.75], [43, 0.75, 0.25]])
    expect(expandCycle(p, 8).map((e) => e.midi![0])).toEqual([36, 43])
  })
})

describe('planner helpers', () => {
  it('strum: mỗi nốt trễ min(12 ms, 0,25 × slot / số nốt)', () => {
    expect(strumOffset(0, 4, 1)).toBe(0)
    expect(strumOffset(2, 4, 1)).toBeCloseTo(0.024)
    expect(strumOffset(1, 4, 0.1)).toBeCloseTo(0.00625)
  })
  it('T10: playbackRate root C4 phát C5 = 2', () => {
    expect(playbackRate(72, 60)).toBe(2)
    expect(playbackRate(60, 60)).toBe(1)
  })
  it('dB → gain, −60 dB là im', () => {
    expect(dbToGain(-60)).toBe(0)
    expect(dbToGain(0)).toBe(1)
    expect(dbToGain(-6)).toBeCloseTo(0.501, 3)
  })
})

describe('TempoMap', () => {
  it('T(c) = t0 + (c − c0) × 240/bpm', () => {
    const t = new TempoMap(0, 0.08, 120)
    expect(t.timeOfCycle(3)).toBeCloseTo(6.08)
    expect(t.cycleAt(6.08)).toBe(3)
    expect(t.cycleAt(6.07)).toBe(2)
  })
  it('neo tempo mới tại (B, T_cũ(B))', () => {
    const t = new TempoMap(0, 0, 120)
    t.setTempoAt(2, 60)
    expect(t.timeOfCycle(2)).toBe(4)
    expect(t.timeOfCycle(3)).toBe(8)
    expect(t.timeOfCycle(1)).toBe(2)
    expect(t.cycleAt(7.9)).toBe(2)
  })
  it('T13: 1000 ô không trôi tích lũy', () => {
    const t = new TempoMap(0, 0.08, 108)
    const cyc = 240 / 108
    let accumulated = 0.08
    for (let c = 0; c < 1000; c++) accumulated += cyc
    expect(Math.abs(t.timeOfCycle(1000) - (0.08 + 1000 * cyc))).toBeLessThan(1e-9)
    // Cộng dồn dấu phẩy động có sai số; TempoMap tính trực tiếp nên không phụ thuộc số bước.
    expect(Math.abs(t.timeOfCycle(1000) - accumulated)).toBeLessThan(1e-6)
  })
})
