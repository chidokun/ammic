import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Transport, type CtxLike } from '../../src/audio/transport'
import { compile } from '../../src/language/compile'
import type { CompileResult } from '../../src/language/types'
import { emptyMixerMap, isAudible, type MixerMap } from '../../src/audio/mixer'
import { FakeGraph } from './fakes'

const FIRST = readFileSync(resolve(__dirname, '../../examples/first.loop'), 'utf8')
const STUDIO = readFileSync(resolve(__dirname, '../../examples/studio.loop'), 'utf8')

class FakeCtx implements CtxLike {
  currentTime = 0
  state = 'running'
  onstatechange: CtxLike['onstatechange'] = null
  async resume() {
    this.state = 'running'
  }
}

type Deferred = { source: string; revision: number; resolve: () => void }

function setup(opts: { manual?: boolean } = {}) {
  const ctx = new FakeCtx()
  const graphs: FakeGraph[] = []
  const queue: Deferred[] = []
  let contexts = 0
  const mixer: MixerMap = emptyMixerMap()
  const t = new Transport<FakeCtx>({
    createContext: () => {
      contexts++
      return ctx
    },
    createGraph: () => {
      const g = new FakeGraph()
      Object.defineProperty(g, 't', { get: () => ctx.currentTime, set: (v) => (ctx.currentTime = v) })
      graphs.push(g)
      return g
    },
    compile: (source, revision) =>
      new Promise<CompileResult>((res) => {
        const go = () => res(compile(source, revision))
        if (opts.manual) queue.push({ source, revision, resolve: go })
        else go()
      }),
    getMixer: () => mixer,
    setInterval: () => 1,
    clearInterval: () => {},
  })
  const advance = (to: number) => {
    while (ctx.currentTime < to) {
      ctx.currentTime = Math.min(to, ctx.currentTime + 0.025)
      t.tick()
    }
  }
  return { t, ctx, graphs, queue, mixer, advance, contexts: () => contexts }
}

describe('Transport', () => {
  it('Play không tự gọi khi khởi tạo; Play mở AudioContext và chạy', async () => {
    const s = setup()
    expect(s.contexts()).toBe(0)
    expect((await s.t.play(FIRST, 108)).ok).toBe(true)
    expect(s.contexts()).toBe(1)
    expect(s.t.snapshot.status).toBe('playing')
    s.advance(1)
    expect(s.graphs[0].scheduled.length).toBeGreaterThan(0)
  })

  it('T07: hai update liên tiếp, worker trả lần đầu về sau → chỉ revision mới được dùng', async () => {
    const s = setup({ manual: true })
    const p = s.t.play(FIRST, 120)
    s.queue.shift()!.resolve()
    await p
    s.advance(0.5)
    const u1 = s.t.update(FIRST + '\nbass = note("c2")', 120)
    const u2 = s.t.update(FIRST + '\nlead = note("c5")', 120)
    const [q1, q2] = s.queue.splice(0)
    q2.resolve()
    expect((await u2).ok).toBe(true)
    q1.resolve() // về sau
    expect((await u1).ok).toBe('stale')
    expect(s.t.snapshot.pending?.revision).toBe(q2.revision)
    s.advance(5)
    const tracks = new Set(s.graphs[0].audible().map((e) => e.track))
    expect(tracks.has('lead')).toBe(true)
    expect(tracks.has('bass')).toBe(false)
    expect(s.t.snapshot.playingRevision).toBe(q2.revision)
  })

  it('T07: lỗi không tắt bản đang nghe, và hủy pending trước', async () => {
    const s = setup()
    await s.t.play(FIRST, 120)
    s.advance(0.5)
    await s.t.update(FIRST + '\nbass = note("c2")', 120)
    expect(s.t.snapshot.pending).not.toBeNull()
    const r = await s.t.update(FIRST + '\nbad = note("[c4")', 120)
    expect(r.ok).toBe(false)
    if (r.ok === false) expect(r.diagnostics[0].code).toBe('E01')
    expect(s.t.snapshot.status).toBe('playing')
    expect(s.t.snapshot.pending).toBeNull()
    s.advance(6)
    const heard = s.graphs[0].audible()
    expect(heard.some((e) => e.track === 'bass')).toBe(false)
    expect(heard.filter((e) => e.atSec > 5).length).toBeGreaterThan(0)
  })

  it('T07: Stop khi đang load không làm nhạc tự chạy lại', async () => {
    const s = setup({ manual: true })
    const p = s.t.play(FIRST, 120)
    expect(s.t.snapshot.status).toBe('preparing')
    s.t.stop()
    s.queue.shift()!.resolve()
    expect((await p).ok).toBe('stale')
    expect(s.t.snapshot.status).toBe('stopped')
    expect(s.graphs).toHaveLength(0)
  })

  it('Update khi đang stopped = Play; Play lỗi giữ stopped', async () => {
    const s = setup()
    const r = await s.t.run('a = note("h4")', 108)
    expect(r.ok).toBe(false)
    expect(s.t.snapshot.status).toBe('stopped')
  })

  it('commit gọi onApplied để cập nhật lastGood đúng lúc áp dụng', async () => {
    const s = setup()
    const applied: string[] = []
    s.t.onApplied = (src) => applied.push(src)
    await s.t.play(FIRST, 120)
    s.advance(0.5)
    const next = FIRST + '\nbass = note("c2")'
    await s.t.update(next, 120)
    expect(applied).toEqual([FIRST])
    s.advance(2.5)
    expect(applied).toEqual([FIRST, next])
    expect(s.t.snapshot.playingSource).toBe(next)
  })

  it('đổi BPM khi đang phát neo ở biên', async () => {
    const s = setup()
    await s.t.play(FIRST, 120)
    s.advance(3.2)
    const B = s.t.setBpm(60)
    expect(B).toBe(2)
    expect(s.t.scheduler!.tempo.timeOfCycle(3)).toBeCloseTo(8.08)
  })

  it('T11: Panic và Play/Stop 20 lần không nhân đôi âm', async () => {
    const s = setup()
    for (let i = 0; i < 20; i++) {
      await s.t.play(FIRST, 120)
      s.advance(s.ctx.currentTime + 0.3)
      if (i % 5 === 4) s.t.panic()
      else s.t.stop()
    }
    expect(s.t.snapshot.status).toBe('stopped')
    expect(s.t.scheduler).toBeNull()
    await s.t.play(FIRST, 120)
    const g = s.t.graph as unknown as FakeGraph
    const start = s.ctx.currentTime
    s.advance(start + 2.3)
    // Đúng một bản đang phát: mỗi id một lần, mỗi onset trống một lần.
    const ids = g.scheduled.map((x) => x.ev.id)
    expect(new Set(ids).size).toBe(ids.length)
    const bd = g.scheduled.filter((x) => x.ev.drum === 'bd' && x.ev.cycle === 0)
    expect(bd).toHaveLength(3) // first.loop có 3 kick mỗi ô
    expect(s.t.visualQueueSize()).toBeLessThan(200)
  })

  it('E07: AudioContext suspended → cần Resume, khởi động lại từ đầu ô đang dở', async () => {
    const s = setup()
    await s.t.play(FIRST, 120)
    s.advance(3)
    s.t.heardTime()
    s.ctx.state = 'suspended'
    ;(s.ctx.onstatechange as unknown as () => void)()
    expect(s.t.snapshot.needsResume).toBe(true)
    expect(s.t.snapshot.warning?.code).toBe('E07')
    await s.t.resume()
    expect(s.t.snapshot.needsResume).toBe(false)
    expect(s.t.scheduler!.tempo.getAnchors()[0].c0).toBe(1)
  })
})

describe('T09 — solo/mute', () => {
  const tracks = ['bells', 'piano', 'drums', 'bass', 'synth', 'chop', 'lead', 'bells_hook', 'strum']
  it('solo drums + bass, mute bass, rồi bỏ solo', () => {
    const m = emptyMixerMap()
    const on = () => tracks.filter((t) => isAudible(m, t, tracks))
    expect(on()).toEqual(tracks)
    m.drums = { mute: false, solo: true, db: -12, pan: 0 }
    m.bass = { mute: false, solo: true, db: -12, pan: 0 }
    expect(on()).toEqual(['drums', 'bass'])
    m.bass.mute = true // Mute thắng Solo
    expect(on()).toEqual(['drums'])
    m.drums.solo = false
    m.bass.solo = false
    expect(on()).toEqual(tracks.filter((t) => t !== 'bass'))
  })
  it('mute không dừng lịch: bật lại vẫn đúng pha', async () => {
    const s = setup()
    await s.t.play(STUDIO, 120)
    s.advance(1)
    s.mixer.bass = { mute: true, solo: false, db: -12, pan: 0 }
    s.t.applyMixer()
    s.advance(3)
    s.mixer.bass.mute = false
    s.t.applyMixer()
    s.advance(5)
    const bass = s.graphs[0].scheduled.filter((x) => x.ev.track === 'bass').map((x) => x.ev)
    // Bass vẫn được lên lịch suốt thời gian mute, onset luôn trùng lưới ô.
    expect(bass.some((e) => e.atSec > 1 && e.atSec < 3)).toBe(true)
    for (const e of bass) {
      const pos = (e.atSec - 0.08) / 2
      expect(Math.abs(pos - (e.cycle + e.start))).toBeLessThan(1e-9)
    }
    expect(s.graphs[0].mixerCalls).toBe(2)
    // Highlight bỏ track không nghe được.
    s.mixer.bass.mute = true
    const act = s.t.activeEvents(4.2)
    expect(act.some((e) => e.track === 'bass')).toBe(false)
  })
})
