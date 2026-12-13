import type { Program } from '../language/types'
import type { RenderEvent } from '../music/types'
import { expandCycle } from '../music/expand'
import { TempoMap } from './clock'
import { plan } from './planner'

/** Đầu ra của scheduler. Web Audio thật hoặc sink giả cho test. */
export interface Sink<Bus = unknown> {
  now(): number
  createBus(revision: number): Bus
  schedule(ev: RenderEvent, bus: Bus): void
  /** Fade bus về 0 trong 8 ms trước t, ngắt voice của bus tại t. */
  fadeOutAt(bus: Bus, t: number): void
  /** Hủy automation fade, khôi phục bus. */
  cancelFade(bus: Bus): void
  /** Hủy mọi source (cả tương lai) của bus và ngắt kết nối. */
  cancelBus(bus: Bus): void
  /** Giải phóng bus sau khi đã fade (sau thời điểm t). */
  disposeBus(bus: Bus, t: number): void
}

export const LOOKAHEAD = 0.12
export const TIMER_MS = 25
export const START_DELAY = 0.08
export const SWITCH_GUARD = 0.03

type Slot<Bus> = { program: Program; bus: Bus }
type Pending<Bus> = Slot<Bus> & { B: number; tempoChanged: boolean }

export type SchedulerEvents = {
  onScheduled?: (ev: RenderEvent) => void
  onCommit?: (revision: number, cycle: number) => void
  onCancelRevision?: (revision: number) => void
}

export type SchedulerStats = { lateEvents: number; scheduledEvents: number; cachedCycles: number; trackedIds: number }

/**
 * Scheduler cửa sổ: timer 25 ms chuẩn bị [scheduledUntil, now+0,120). Mỗi id lên lịch tối đa một lần.
 * Thay bản ở biên ô B, không reset c.
 */
export class Scheduler<Bus = unknown> {
  readonly tempo: TempoMap
  private current: Slot<Bus>
  private pending: Pending<Bus> | null = null
  private scheduledUntil: number
  private readonly cache = new Map<string, RenderEvent[]>()
  private readonly done = new Map<number, Set<string>>()
  private retired: { bus: Bus; at: number }[] = []
  lateEvents = 0
  scheduledEvents = 0

  constructor(
    private readonly sink: Sink<Bus>,
    program: Program,
    bpm: number,
    private readonly hooks: SchedulerEvents = {},
    t0?: number,
  ) {
    const start = t0 ?? sink.now() + START_DELAY
    this.tempo = new TempoMap(0, start, bpm)
    this.current = { program, bus: sink.createBus(program.revision) }
    this.scheduledUntil = start
  }

  get currentProgram(): Program {
    return this.current.program
  }

  get pendingProgram(): Program | null {
    return this.pending?.program ?? null
  }

  get pendingInfo(): { revision: number; cycle: number } | null {
    return this.pending ? { revision: this.pending.program.revision, cycle: this.pending.B } : null
  }

  get scheduledUntilSec(): number {
    return this.scheduledUntil
  }

  stats(): SchedulerStats {
    let ids = 0
    for (const s of this.done.values()) ids += s.size
    return { lateEvents: this.lateEvents, scheduledEvents: this.scheduledEvents, cachedCycles: this.cache.size, trackedIds: ids }
  }

  private events(slot: Slot<Bus>, c: number): RenderEvent[] {
    const key = `${slot.program.revision}/${c}`
    let evs = this.cache.get(key)
    if (!evs) {
      evs = plan(expandCycle(slot.program, c), this.tempo)
      this.cache.set(key, evs)
    }
    return evs
  }

  /** Bản đang sở hữu ô c. */
  private owner(c: number): Slot<Bus> {
    return this.pending && c >= this.pending.B ? this.pending : this.current
  }

  private commitIfDue(now: number) {
    if (this.pending && now >= this.tempo.timeOfCycle(this.pending.B)) {
      const old = this.current
      const p = this.pending
      this.retired.push({ bus: old.bus, at: this.tempo.timeOfCycle(p.B) })
      this.current = { program: p.program, bus: p.bus }
      this.pending = null
      this.dropCache(old.program.revision)
      this.hooks.onCommit?.(p.program.revision, p.B)
    }
  }

  private dropCache(revision: number) {
    const prefix = `${revision}/`
    for (const k of [...this.cache.keys()]) if (k.startsWith(prefix)) this.cache.delete(k)
  }

  tick(): void {
    const now = this.sink.now()
    this.commitIfDue(now)
    for (const r of this.retired) this.sink.disposeBus(r.bus, r.at)
    this.retired = []
    const end = now + LOOKAHEAD
    const from = this.scheduledUntil
    if (end <= from) return
    let c = this.tempo.cycleAt(from)
    while (this.tempo.timeOfCycle(c) < end) {
      const slot = this.owner(c)
      let set = this.done.get(c)
      if (!set) {
        set = new Set()
        this.done.set(c, set)
      }
      for (const ev of this.events(slot, c)) {
        if (ev.atSec < from || ev.atSec >= end || set.has(ev.id)) continue
        set.add(ev.id)
        if (ev.atSec < now) {
          // Main thread bị treo: bỏ onset đã qua, không bắn dồn.
          this.lateEvents++
          continue
        }
        this.scheduledEvents++
        this.sink.schedule(ev, slot.bus)
        this.hooks.onScheduled?.(ev)
      }
      c++
    }
    this.scheduledUntil = end
    this.prune(now)
  }

  /** Giải phóng cache và id của các ô đã qua. */
  private prune(now: number) {
    const keepFrom = this.tempo.cycleAt(now) - 1
    for (const c of [...this.done.keys()]) if (c < keepFrom) this.done.delete(c)
    for (const k of [...this.cache.keys()]) {
      const c = Number(k.slice(k.indexOf('/') + 1))
      if (c < keepFrom) this.cache.delete(k)
    }
  }

  /** Ô biên B đầu tiên sao cho T(B) > now+0,030 và chưa có gì ở T(B) được lên lịch. */
  chooseBoundary(now: number): number {
    let B = Math.max(0, this.tempo.cycleAt(Math.max(now, this.scheduledUntil)))
    for (;;) {
      const t = this.tempo.timeOfCycle(B)
      if (t > now + SWITCH_GUARD && t >= this.scheduledUntil - 1e-9) return B
      B++
    }
  }

  /** Hủy bản đang chờ. Nếu biên của nó đã qua, coi như đã chạy. */
  cancelPending(): void {
    const now = this.sink.now()
    this.commitIfDue(now)
    const p = this.pending
    if (!p) return
    const tB = this.tempo.timeOfCycle(p.B)
    this.sink.cancelBus(p.bus)
    this.sink.cancelFade(this.current.bus)
    if (p.tempoChanged) this.tempo.removeAnchorsFrom(p.B)
    this.dropCache(p.program.revision)
    for (const [c, set] of this.done) {
      if (c < p.B) continue
      for (const id of [...set]) if (id.startsWith(`${p.program.revision}/`)) set.delete(id)
    }
    this.scheduledUntil = Math.min(this.scheduledUntil, tB)
    this.pending = null
    this.hooks.onCancelRevision?.(p.program.revision)
  }

  /**
   * Xếp lịch bản mới tại biên kế tiếp. Có bpm thì neo tempo mới tại (B, T_cũ(B)).
   * Trả về B.
   */
  update(program: Program, bpm?: number): number {
    this.cancelPending()
    const now = this.sink.now()
    const B = this.chooseBoundary(now)
    let tempoChanged = false
    if (bpm !== undefined && bpm !== this.tempo.bpmAt(B)) {
      this.tempo.setTempoAt(B, bpm)
      tempoChanged = true
    }
    const bus = this.sink.createBus(program.revision)
    this.sink.fadeOutAt(this.current.bus, this.tempo.timeOfCycle(B))
    this.pending = { program, bus, B, tempoChanged }
    return B
  }

  /** Khởi động lại từ đầu ô c với anchor mới (sau khi AudioContext bị khóa rồi mở lại). */
  restartAt(c: number, t0: number): void {
    const bpm = this.tempo.bpmAt(c)
    this.cancelPending()
    this.sink.cancelBus(this.current.bus)
    this.current = { program: this.current.program, bus: this.sink.createBus(this.current.program.revision) }
    this.tempo.reset(c, t0, bpm)
    this.cache.clear()
    this.done.clear()
    this.scheduledUntil = t0
  }

  /** Dọn mọi revision. */
  dispose(): void {
    if (this.pending) {
      this.sink.cancelBus(this.pending.bus)
      this.hooks.onCancelRevision?.(this.pending.program.revision)
    }
    this.sink.cancelBus(this.current.bus)
    for (const r of this.retired) this.sink.cancelBus(r.bus)
    this.pending = null
    this.retired = []
    this.cache.clear()
    this.done.clear()
  }
}
