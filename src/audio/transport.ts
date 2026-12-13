import type { CompileResult, Diagnostic, Program } from '../language/types'
import type { RenderEvent } from '../music/types'
import { Scheduler, TIMER_MS } from './scheduler'
import type { SampleRef } from './graph'
import { type MixerMap, emptyMixerMap, isAudible } from './mixer'

export type Status = 'stopped' | 'preparing' | 'playing'

export type TransportState = {
  readonly status: Status
  /** Bản đang chờ áp dụng ở biên ô (cycle tính từ 0). */
  readonly pending: { readonly revision: number; readonly cycle: number } | null
  readonly playingRevision: number | null
  readonly playingSource: string | null
  readonly bpm: number
  readonly needsResume: boolean
  readonly loading: string | null
  readonly warning: { readonly code: 'E06' | 'E07'; readonly message: string; readonly track?: string } | null
}

/** Đồ thị âm thanh mà transport điều khiển (AudioGraph thật hoặc giả trong test). */
export interface EngineGraph<Bus = unknown> {
  now(): number
  createBus(revision: number): Bus
  schedule(ev: RenderEvent, bus: Bus): void
  fadeOutAt(bus: Bus, t: number): void
  cancelFade(bus: Bus): void
  cancelBus(bus: Bus): void
  disposeBus(bus: Bus, t: number): void
  applyMixer(): void
  stopAll(): void
  panic(): void
  readonly disposed: boolean
  readonly outputDelay?: number
}

export interface CtxLike {
  readonly currentTime: number
  readonly state: string
  resume(): Promise<void>
  getOutputTimestamp?(): AudioTimestamp
  readonly outputLatency?: number
  readonly baseLatency?: number
  onstatechange: ((this: never, ev: Event) => unknown) | null
}

export type GraphHooksT = {
  getMixer: () => MixerMap
  getTracks: () => readonly string[]
  getSample: (track: string, cycle: number) => SampleRef | null
}

export type SampleLoad = { track: string; sampleId: string; rootMidi: number }

export type TransportDeps<C extends CtxLike = CtxLike> = {
  createContext: () => C
  createGraph: (ctx: C, hooks: GraphHooksT) => EngineGraph
  compile: (source: string, revision: number) => Promise<CompileResult>
  /** Decode mẫu (Blob từ IndexedDB). Lỗi thì throw. */
  decodeSample?: (ctx: C, sampleId: string) => Promise<AudioBuffer>
  getMixer: () => MixerMap
  setInterval?: (fn: () => void, ms: number) => unknown
  clearInterval?: (id: unknown) => void
  now?: () => number
}

type Listener = (s: TransportState) => void

export type Outcome = { ok: true } | { ok: false; diagnostics: readonly Diagnostic[] } | { ok: 'stale' }

const INITIAL: TransportState = {
  status: 'stopped',
  pending: null,
  playingRevision: null,
  playingSource: null,
  bpm: 108,
  needsResume: false,
  loading: null,
  warning: null,
}

const VISUAL_KEEP = 2

/**
 * Transport: stopped → preparing → playing → stopped. requestId tăng mỗi Play, Update, Stop, Panic;
 * kết quả async cũ bị bỏ.
 */
export class Transport<C extends CtxLike = CtxLike> {
  private state: TransportState = INITIAL
  private readonly listeners = new Set<Listener>()
  private requestId = 0
  private revision = 0
  ctx: C | null = null
  graph: EngineGraph | null = null
  scheduler: Scheduler | null = null
  private timer: unknown = null
  private readonly sourceByRevision = new Map<number, string>()
  private visual: RenderEvent[] = []
  private readonly samples = new Map<string, { sampleId: string; ref: SampleRef; fromCycle: number }[]>()
  private lastHeard = 0
  onApplied: ((source: string, revision: number) => void) | null = null
  /** Gọi đồng bộ khi một revision được tạo (snapshot văn bản lúc nhấn). aliasOf: dùng lại span của revision cũ. */
  onRevision: ((revision: number, source: string, aliasOf?: number) => void) | null = null

  constructor(private readonly deps: TransportDeps<C>) {}

  get snapshot(): TransportState {
    return this.state
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private set(patch: Partial<TransportState>) {
    this.state = { ...this.state, ...patch }
    for (const l of this.listeners) l(this.state)
  }

  /** Mở AudioContext — phải gọi đồng bộ trong thao tác người dùng. */
  private ensureContext(): C {
    if (!this.ctx) {
      this.ctx = this.deps.createContext()
      this.ctx.onstatechange = () => {
        if (this.ctx && this.ctx.state !== 'running' && this.state.status === 'playing') {
          this.set({ needsResume: true, warning: { code: 'E07', message: 'Nhấn Tiếp tục để mở lại âm thanh' } })
        }
      }
    }
    if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => {})
    return this.ctx
  }

  private trackNames(): string[] {
    const s = this.scheduler
    if (!s) return []
    const names = s.currentProgram.tracks.map((t) => t.name)
    return names
  }

  private ensureGraph(ctx: C): EngineGraph {
    if (!this.graph || this.graph.disposed) {
      this.graph = this.deps.createGraph(ctx, {
        getMixer: this.deps.getMixer,
        getTracks: () => this.trackNames(),
        getSample: (track, cycle) => this.sampleFor(track, cycle),
      })
    }
    return this.graph
  }

  private sampleFor(track: string, cycle: number): SampleRef | null {
    const list = this.samples.get(track)
    if (!list) return null
    let best: SampleRef | null = null
    for (const s of list) if (s.fromCycle <= cycle) best = s.ref
    return best
  }

  /** Nạp mẫu cho các track có sampleId trong mixer. Lỗi một mẫu không chặn Play: dùng preset và cảnh báo E06. */
  private async loadSamples(ctx: C, program: Program): Promise<TransportState['warning']> {
    const decode = this.deps.decodeSample
    if (!decode) return null
    const mixer = this.deps.getMixer()
    let warning: TransportState['warning'] = null
    for (const t of program.tracks) {
      const m = Object.prototype.hasOwnProperty.call(mixer, t.name) ? mixer[t.name] : undefined
      if (!m?.sampleId) {
        this.samples.delete(t.name)
        continue
      }
      const have = this.samples.get(t.name)
      if (have && have.length && have[have.length - 1].sampleId === m.sampleId) continue
      this.set({ loading: `Đang tải mẫu ${t.name}…` })
      try {
        const buffer = await decode(ctx, m.sampleId)
        this.samples.set(t.name, [{ sampleId: m.sampleId, ref: { buffer, rootMidi: m.rootMidi ?? 60 }, fromCycle: -Infinity }])
      } catch {
        this.samples.delete(t.name)
        warning = {
          code: 'E06',
          track: t.name,
          message: `Không đọc được mẫu của ${t.name}. Chọn WAV khác hoặc dùng preset`,
        }
      }
    }
    this.set({ loading: null })
    return warning
  }

  /** Thay mẫu của track. Đang phát thì chuyển ở biên ô kế tiếp như Update. */
  setSample(track: string, sampleId: string | null, ref: SampleRef | null): number | null {
    if (!sampleId || !ref) {
      this.samples.delete(track)
      return null
    }
    const s = this.scheduler
    const ctx = this.ctx
    if (s && ctx && this.state.status === 'playing') {
      const B = s.chooseBoundary(ctx.currentTime)
      const list = (this.samples.get(track) ?? []).filter((x) => x.fromCycle < B)
      list.push({ sampleId, ref, fromCycle: B })
      this.samples.set(track, list)
      return B
    }
    this.samples.set(track, [{ sampleId, ref, fromCycle: -Infinity }])
    return null
  }

  private startTimer() {
    this.stopTimer()
    const si = this.deps.setInterval ?? ((fn: () => void, ms: number) => setInterval(fn, ms))
    this.timer = si(() => this.tick(), TIMER_MS)
  }

  private stopTimer() {
    if (this.timer !== null) {
      const ci = this.deps.clearInterval ?? ((id: unknown) => clearInterval(id as ReturnType<typeof setInterval>))
      ci(this.timer)
      this.timer = null
    }
  }

  tick() {
    this.scheduler?.tick()
  }

  private hooks() {
    return {
      onScheduled: (ev: RenderEvent) => {
        this.visual.push(ev)
      },
      onCommit: (revision: number) => {
        const source = this.sourceByRevision.get(revision) ?? null
        for (const r of [...this.sourceByRevision.keys()]) if (r < revision) this.sourceByRevision.delete(r)
        this.set({ playingRevision: revision, playingSource: source, pending: null })
        if (source !== null) this.onApplied?.(source, revision)
      },
      onCancelRevision: (revision: number) => {
        this.visual = this.visual.filter((e) => e.revision !== revision)
        this.sourceByRevision.delete(revision)
      },
    }
  }

  /** Play hoặc Update toàn bài (Cmd/Ctrl + Enter). */
  run(source: string, bpm: number): Promise<Outcome> {
    return this.state.status === 'playing' ? this.update(source, bpm) : this.play(source, bpm)
  }

  async play(source: string, bpm: number): Promise<Outcome> {
    const req = ++this.requestId
    const ctx = this.ensureContext()
    this.clearPlayback()
    this.set({ status: 'preparing', pending: null, bpm, warning: null, needsResume: false })
    const rev = ++this.revision
    this.onRevision?.(rev, source)
    const result = await this.deps.compile(source, rev)
    if (req !== this.requestId) return { ok: 'stale' }
    if (!result.program) {
      this.set({ status: 'stopped' })
      return { ok: false, diagnostics: result.diagnostics }
    }
    const warning = await this.loadSamples(ctx, result.program)
    if (req !== this.requestId) return { ok: 'stale' }
    const graph = this.ensureGraph(ctx)
    this.sourceByRevision.set(rev, source)
    this.scheduler = new Scheduler(graph, result.program, bpm, this.hooks())
    this.scheduler.tick()
    this.startTimer()
    this.set({ status: 'playing', playingRevision: rev, playingSource: source, pending: null, bpm, warning })
    this.onApplied?.(source, rev)
    return { ok: true }
  }

  async update(source: string, bpm: number): Promise<Outcome> {
    if (this.state.status !== 'playing' || !this.scheduler) return this.play(source, bpm)
    const req = ++this.requestId
    // Update mới hủy lần chờ trước, cả khi lần mới bị lỗi.
    this.scheduler.cancelPending()
    this.set({ pending: null })
    const rev = ++this.revision
    this.onRevision?.(rev, source)
    const result = await this.deps.compile(source, rev)
    if (req !== this.requestId || !this.scheduler) return { ok: 'stale' }
    if (!result.program) return { ok: false, diagnostics: result.diagnostics }
    const warning = await this.loadSamples(this.ctx!, result.program)
    if (req !== this.requestId || !this.scheduler) return { ok: 'stale' }
    this.sourceByRevision.set(rev, source)
    const B = this.scheduler.update(result.program, bpm)
    this.set({ pending: { revision: rev, cycle: B }, bpm, ...(warning ? { warning } : {}) })
    return { ok: true }
  }

  /** Đổi BPM khi đang phát: neo tempo mới ở biên B với chương trình mới nhất. */
  setBpm(bpm: number): number | null {
    if (this.state.status !== 'playing' || !this.scheduler) {
      this.set({ bpm })
      return null
    }
    const s = this.scheduler
    const pendingSource = this.state.pending ? this.sourceByRevision.get(this.state.pending.revision) : undefined
    const base: Program = s.currentProgram
    const program = s.pendingProgram ?? base
    const source = pendingSource ?? this.state.playingSource ?? ''
    this.requestId++
    const rev = ++this.revision
    this.onRevision?.(rev, source, program.revision)
    this.sourceByRevision.set(rev, source)
    const B = s.update({ ...program, revision: rev }, bpm)
    this.set({ pending: { revision: rev, cycle: B }, bpm })
    return B
  }

  private clearPlayback() {
    this.stopTimer()
    this.scheduler?.dispose()
    this.scheduler = null
    this.visual = []
    this.sourceByRevision.clear()
  }

  /** Stop dừng tất cả, bỏ pending, reset vị trí, giữ code và mixer. */
  stop() {
    this.requestId++
    this.clearPlayback()
    this.graph?.stopAll()
    this.set({ status: 'stopped', pending: null, playingRevision: null, loading: null, needsResume: false, warning: null })
  }

  /** Panic: ngắt master ngay, hủy voice, timer và pending. Lần Play sau dựng lại bus. */
  panic() {
    this.requestId++
    this.stopTimer()
    this.scheduler = null
    this.visual = []
    this.sourceByRevision.clear()
    this.graph?.panic()
    this.graph = null
    this.set({ status: 'stopped', pending: null, playingRevision: null, loading: null, needsResume: false, warning: null })
  }

  /** Mở lại âm thanh sau khi bị khóa: khởi động lại từ đầu ô đang dở với anchor mới. */
  async resume() {
    const ctx = this.ctx
    if (!ctx) return
    await ctx.resume().catch(() => {})
    const s = this.scheduler
    if (s && ctx.state === 'running') {
      const c = Math.max(0, s.tempo.cycleAt(this.lastHeard))
      s.restartAt(c, ctx.currentTime + 0.08)
      this.visual = []
    }
    this.set({ needsResume: false, warning: null })
  }

  applyMixer() {
    this.graph?.applyMixer()
  }

  /** Thời gian đang nghe ước lượng (giây audio). */
  heardTime(offsetMs = 0): number {
    const ctx = this.ctx
    if (!ctx) return 0
    const perfNow = this.deps.now?.() ?? performance.now()
    const ts = ctx.getOutputTimestamp?.()
    let t: number
    if (ts && ts.contextTime !== undefined && ts.performanceTime !== undefined && ts.contextTime > 0 && ts.performanceTime > 0) {
      t = ts.contextTime + (perfNow - ts.performanceTime) / 1000
    } else {
      t = ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0)
    }
    t -= this.graph?.outputDelay ?? 0
    t += Math.max(-200, Math.min(200, offsetMs)) / 1000
    this.lastHeard = t
    return t
  }

  /** Event đang sáng: atSec ≤ heard < endSec, bỏ track không nghe được. */
  activeEvents(heard: number): RenderEvent[] {
    const s = this.scheduler
    if (!s) return []
    // Dọn event đã qua.
    if (this.visual.length > 4096 || (this.visual.length && this.visual[0].endSec < heard - VISUAL_KEEP)) {
      this.visual = this.visual.filter((e) => e.endSec >= heard - VISUAL_KEEP)
    }
    const mixer = this.deps.getMixer()
    const names = this.trackNames()
    const out: RenderEvent[] = []
    for (const e of this.visual) {
      if (e.atSec <= heard && heard < e.endSec && isAudible(mixer, e.track, names)) out.push(e)
    }
    return out
  }

  /** Vị trí ô.phách (từ 1) để hiển thị. */
  position(heard: number): { cycle: number; beat: number; phase: number } | null {
    const s = this.scheduler
    if (!s || this.state.status !== 'playing') return null
    const p = s.tempo.positionAt(heard)
    if (p < 0) return { cycle: 0, beat: 0, phase: 0 }
    const c = Math.floor(p)
    const phase = p - c
    return { cycle: c, beat: Math.floor(phase * 4), phase }
  }

  visualQueueSize(): number {
    return this.visual.length
  }

  dispose() {
    this.panic()
  }
}

export const noMixer = () => emptyMixerMap()
