import type { RenderEvent } from '../../src/music/types'
import type { EngineGraph } from '../../src/audio/transport'

export type FakeBus = { revision: number; cutAt: number | null; cancelled: boolean; events: RenderEvent[]; fades: number[] }

/** Sink giả: ghi lại mọi event được lên lịch, đồng hồ điều khiển tay. */
export class FakeGraph implements EngineGraph<FakeBus> {
  t = 0
  buses: FakeBus[] = []
  scheduled: { ev: RenderEvent; bus: FakeBus }[] = []
  disposed = false
  stopAllCalls = 0
  panicCalls = 0
  mixerCalls = 0
  now() {
    return this.t
  }
  createBus(revision: number): FakeBus {
    const b: FakeBus = { revision, cutAt: null, cancelled: false, events: [], fades: [] }
    this.buses.push(b)
    return b
  }
  schedule(ev: RenderEvent, bus: FakeBus) {
    if (bus.cancelled) throw new Error('lên lịch vào bus đã hủy')
    bus.events.push(ev)
    this.scheduled.push({ ev, bus })
  }
  fadeOutAt(bus: FakeBus, t: number) {
    bus.cutAt = t
    bus.fades.push(t)
  }
  cancelFade(bus: FakeBus) {
    bus.cutAt = null
  }
  cancelBus(bus: FakeBus) {
    bus.cancelled = true
    // Hủy source tương lai.
    this.scheduled = this.scheduled.filter((s) => s.bus !== bus || s.ev.atSec < this.t)
  }
  disposeBus() {}
  applyMixer() {
    this.mixerCalls++
  }
  stopAll() {
    this.stopAllCalls++
    this.scheduled = []
  }
  panic() {
    this.panicCalls++
    this.disposed = true
    this.scheduled = []
  }
  /** Các event sẽ thực sự phát (bus không bị cắt trước onset). */
  audible(): RenderEvent[] {
    return this.scheduled.filter((s) => s.bus.cutAt === null || s.ev.atSec < s.bus.cutAt).map((s) => s.ev)
  }
}

/** Chạy đồng hồ giả với timer 25 ms. */
export function runUntil(g: FakeGraph, tick: () => void, until: number, step = 0.025) {
  while (g.t < until) {
    g.t = Math.min(until, g.t + step)
    tick()
  }
}
