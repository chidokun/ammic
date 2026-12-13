import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Scheduler, LOOKAHEAD } from '../../src/audio/scheduler'
import { FakeGraph, runUntil } from './fakes'
import { mustCompile } from './helpers'

const FIRST = readFileSync(resolve(__dirname, '../../examples/first.loop'), 'utf8')
const STUDIO = readFileSync(resolve(__dirname, '../../examples/studio.loop'), 'utf8')

function setup(src: string, bpm = 120) {
  const g = new FakeGraph()
  const commits: [number, number][] = []
  const s = new Scheduler(g, mustCompile(src, 1), bpm, { onCommit: (r, c) => commits.push([r, c]) }, 0)
  return { g, s, commits }
}

describe('Scheduler', () => {
  it('cửa sổ 120 ms, mỗi id lên lịch đúng một lần', () => {
    const { g, s } = setup('d = s("bd*8")')
    s.tick()
    expect(g.scheduled.map((x) => x.ev.atSec)).toEqual([0])
    runUntil(g, () => s.tick(), 4)
    const ids = g.scheduled.map((x) => x.ev.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(g.scheduled.length).toBe(16 + 1) // 0..4 s gồm cả onset 4,0 (trong lookahead)
    for (const x of g.scheduled) expect(x.ev.atSec).toBeLessThan(4 + LOOKAHEAD)
  })

  it('T06: Update ở ô 2 lúc 3,20 s → bass vào ở 4 s với phần tử thứ ba; BPM 60 → ô kế nữa ở 8 s', () => {
    const { g, s, commits } = setup(FIRST)
    runUntil(g, () => s.tick(), 3.2)
    expect(s.tempo.cycleAt(3.2)).toBe(1) // ô 2 trên UI
    const withBass = FIRST.trimEnd() + '\nbass = note("<c2 [a1 d2] f2 g1>")\n'
    const B = s.update(mustCompile(withBass, 2), 60)
    expect(B).toBe(2)
    expect(s.tempo.timeOfCycle(2)).toBe(4)
    expect(s.tempo.timeOfCycle(3)).toBe(8)
    runUntil(g, () => s.tick(), 8.5)
    const bass = g.audible().filter((e) => e.track === 'bass')
    expect(Math.min(...bass.map((e) => e.atSec))).toBe(4)
    expect(bass[0].midi).toEqual([41]) // f2
    expect(bass.find((e) => e.atSec === 8)?.midi).toEqual([31]) // ô 4 → g1
    expect(commits).toEqual([[2, 2]])
    // Không phát hai kick trùng tại B.
    const kicksAtB = g.audible().filter((e) => e.drum === 'bd' && Math.abs(e.atSec - 4) < 1e-9)
    expect(kicksAtB).toHaveLength(1)
    // Bản cũ chỉ nhận onset trước B, bản mới từ B, không reset c.
    for (const e of g.audible()) {
      if (e.revision === 1) expect(e.atSec).toBeLessThan(4)
      if (e.revision === 2) expect(e.cycle).toBeGreaterThanOrEqual(2)
    }
    // Nhịp cũ bị fade tại B.
    expect(g.buses[0].fades).toEqual([4])
  })

  it('đã lên lịch sát biên thì lùi sang ô sau', () => {
    const { g, s } = setup(FIRST)
    runUntil(g, () => s.tick(), 3.9) // scheduledUntil = 4.02 > T(2)
    const B = s.update(mustCompile(FIRST, 2))
    expect(B).toBe(3)
  })

  it('Update khác tới trước B: hủy pending, khôi phục bus cũ, lập lại từ B', () => {
    const { g, s, commits } = setup('d = s("bd*4")')
    runUntil(g, () => s.tick(), 1.85)
    const B1 = s.update(mustCompile('d = s("hh*4")', 2))
    expect(B1).toBe(1)
    runUntil(g, () => s.tick(), 1.95) // đã lên lịch một phần pending (hh ở 2,0)
    expect(g.scheduled.some((x) => x.ev.revision === 2)).toBe(true)
    const B2 = s.update(mustCompile('d = s("cp*4")', 3))
    expect(g.buses[1].cancelled).toBe(true)
    expect(B2).toBe(1)
    runUntil(g, () => s.tick(), 4)
    const heard = g.audible()
    expect(heard.some((e) => e.drum === 'hh')).toBe(false)
    expect(heard.filter((e) => e.atSec >= 2).every((e) => e.drum === 'cp')).toBe(true)
    expect(heard.filter((e) => e.atSec < 2).every((e) => e.drum === 'bd')).toBe(true)
    expect(heard.filter((e) => e.atSec === 2)).toHaveLength(1)
    expect(commits).toEqual([[3, 1]])
  })

  it('B đã qua thì coi như bản đó đã chạy', () => {
    const { g, s, commits } = setup('d = s("bd*4")')
    runUntil(g, () => s.tick(), 1.5)
    s.update(mustCompile('d = s("hh*4")', 2))
    g.t = 2.01 // không tick, B=1 đã qua
    s.update(mustCompile('d = s("cp*4")', 3))
    expect(commits[0]).toEqual([2, 1])
  })

  it('main thread treo: bỏ onset đã qua, đếm lateEvents, không bắn dồn', () => {
    const { g, s } = setup('d = s("hh*8")')
    s.tick()
    g.t = 1.0 // treo 1 s
    s.tick()
    expect(s.lateEvents).toBe(3) // 0.25, 0.5, 0.75 (trong [0.12, 1.0))
    expect(g.scheduled.every((x) => x.ev.atSec === 0 || x.ev.atSec >= 1)).toBe(true)
  })

  it('T11: 10 phút studio.loop không tăng vô hạn cache/id', () => {
    const { g, s } = setup(STUDIO, 108)
    let maxCache = 0
    let maxIds = 0
    let n = 0
    s.tick()
    while (g.t < 600) {
      g.t += 0.025
      s.tick()
      if (++n % 40 === 0) {
        const st = s.stats()
        maxCache = Math.max(maxCache, st.cachedCycles)
        maxIds = Math.max(maxIds, st.trackedIds)
        g.scheduled = [] // nguồn đã phát xong
      }
    }
    expect(maxCache).toBeLessThanOrEqual(3)
    expect(maxIds).toBeLessThan(200)
    expect(s.lateEvents).toBe(0)
  })

  it('T13: scheduler fake clock 1000 ô không trôi', () => {
    const { g, s } = setup('k = s("bd")', 120)
    const step = 0.025
    while (g.t < 2000 + 0.1) {
      g.t += step
      s.tick()
      g.scheduled = g.scheduled.slice(-4)
    }
    const last = g.scheduled.filter((x) => x.ev.cycle === 1000)[0].ev
    expect(Math.abs(last.atSec - 2000)).toBeLessThan(1e-9)
  })
})
