import type { RenderEvent } from '../music/types'
import type { Sink } from './scheduler'
import { type MixerMap, clamp, getMixer, isAudible } from './mixer'
import { buildDrum, buildNote, buildSample, makeNoise, type Built, type Src, type VoiceCtx } from './voices'
import { GATE_RATIO, dbToGain, strumOffset } from './planner'

export const MAX_VOICES = 96
const MUTE_RAMP = 0.008
const STEAL_FADE = 0.005
const MASTER_DB = -6
/**
 * Độ trễ cố định của DynamicsCompressorNode (lookahead). Đo trên Chromium 153 bằng render offline:
 * 289 sample @ 48 kHz ≈ 6,0 ms. Dùng để bù đồng hồ highlight, không ảnh hưởng nhịp giữa các track.
 */
export const COMPRESSOR_DELAY = 0.006

type Channel = { gain: GainNode; pan: StereoPannerNode; codeGain: number; codePan: number; track: string }

type Voice = {
  bus: Bus
  srcs: Src[]
  nodes: AudioNode[]
  kill: GainNode
  start: number
  end: number
  origEnd: number
  releaseAt: number
  remaining: number
  alive: boolean
  /** Đã bị cướp, đang fade 5 ms: không còn tính vào trần voice. */
  stolen: boolean
}

export type Bus = {
  readonly revision: number
  readonly gain: GainNode
  readonly channels: Map<string, Channel>
  readonly voices: Set<Voice>
  cutAt: number | null
  disposed: boolean
}

export type SampleRef = { buffer: AudioBuffer; rootMidi: number }

export type GraphHooks = {
  getMixer: () => MixerMap
  getTracks: () => readonly string[]
  getSample: (track: string, cycle: number) => SampleRef | null
}

export type GraphOptions = { compressor?: boolean }

/** Đồ thị Web Audio: voice → envelope → gain/pan track → bus revision → master compressor → master −6 dB. */
export class AudioGraph implements Sink<Bus> {
  readonly master: GainNode
  readonly input: AudioNode
  /** Độ trễ cố định giữa lịch phát và đầu ra master (giây). */
  readonly outputDelay: number
  private readonly comp: DynamicsCompressorNode | null
  private readonly meterSink: GainNode
  private readonly analysers = new Map<string, AnalyserNode>()
  private readonly v: VoiceCtx
  private readonly buses = new Set<Bus>()
  private readonly active = new Set<Voice>()
  private readonly timers = new Set<ReturnType<typeof setTimeout>>()
  maxActiveVoices = 0
  liveSources = 0
  stolenVoices = 0
  disposed = false
  /** Chẩn đoán: voice mẫu gần nhất (midi, playbackRate). */
  lastSampleVoice: { track: string; midi: number; rate: number } | null = null

  constructor(
    readonly ctx: BaseAudioContext,
    private readonly hooks: GraphHooks,
    opts: GraphOptions = {},
  ) {
    this.master = ctx.createGain()
    this.master.gain.value = dbToGain(MASTER_DB)
    this.master.connect(ctx.destination)
    if (opts.compressor !== false) {
      const c = ctx.createDynamicsCompressor()
      c.threshold.value = -10
      c.knee.value = 6
      c.ratio.value = 4
      c.attack.value = 0.003
      c.release.value = 0.25
      c.connect(this.master)
      this.comp = c
      this.input = c
      this.outputDelay = COMPRESSOR_DELAY
    } else {
      this.comp = null
      this.input = this.master
      this.outputDelay = 0
    }
    this.meterSink = ctx.createGain()
    this.meterSink.gain.value = 0
    this.meterSink.connect(ctx.destination)
    this.v = { ctx, noise: makeNoise(ctx) }
  }

  now(): number {
    return this.ctx.currentTime
  }

  createBus(revision: number): Bus {
    const gain = this.ctx.createGain()
    gain.gain.value = 1
    gain.connect(this.input)
    const bus: Bus = { revision, gain, channels: new Map(), voices: new Set(), cutAt: null, disposed: false }
    this.buses.add(bus)
    return bus
  }

  private analyser(track: string): AnalyserNode {
    let a = this.analysers.get(track)
    if (!a) {
      a = this.ctx.createAnalyser()
      a.fftSize = 512
      a.connect(this.meterSink)
      this.analysers.set(track, a)
    }
    return a
  }

  private channelGainValue(ch: Channel): number {
    const mixers = this.hooks.getMixer()
    const audible = isAudible(mixers, ch.track, this.hooks.getTracks())
    return audible ? dbToGain(getMixer(mixers, ch.track).db) * ch.codeGain : 0
  }

  private channel(bus: Bus, ev: RenderEvent): Channel {
    let ch = bus.channels.get(ev.track)
    if (!ch) {
      const gain = this.ctx.createGain()
      const pan = this.ctx.createStereoPanner()
      ch = { gain, pan, codeGain: ev.gain, codePan: ev.pan, track: ev.track }
      gain.gain.value = this.channelGainValue(ch)
      pan.pan.value = clamp(getMixer(this.hooks.getMixer(), ev.track).pan + ev.pan, -1, 1)
      gain.connect(pan)
      pan.connect(bus.gain)
      pan.connect(this.analyser(ev.track))
      bus.channels.set(ev.track, ch)
    }
    return ch
  }

  /** Cập nhật mixer: gain về giá trị mới trong 8 ms. Voice vẫn chạy nên bật lại vẫn đúng pha. */
  applyMixer(): void {
    const now = this.ctx.currentTime
    for (const bus of this.buses) {
      for (const ch of bus.channels.values()) {
        const g = ch.gain.gain
        g.cancelScheduledValues(now)
        g.setValueAtTime(g.value, now)
        g.linearRampToValueAtTime(this.channelGainValue(ch), now + MUTE_RAMP)
        const p = clamp(getMixer(this.hooks.getMixer(), ch.track).pan + ch.codePan, -1, 1)
        ch.pan.pan.setTargetAtTime(p, now, 0.01)
      }
    }
  }

  /** Thứ tự chọn âm: .sound rõ ràng → sample người dùng → preset mixer → mặc định theo tên. */
  resolveSound(ev: RenderEvent): { kind: 'preset'; preset: string } | { kind: 'sample'; sample: SampleRef } {
    if (ev.presetFromCode || ev.drum) return { kind: 'preset', preset: ev.preset }
    const s = this.hooks.getSample(ev.track, ev.cycle)
    if (s) return { kind: 'sample', sample: s }
    const mp = getMixer(this.hooks.getMixer(), ev.track).preset
    return { kind: 'preset', preset: mp ?? ev.preset }
  }

  schedule(ev: RenderEvent, bus: Bus): void {
    if (bus.disposed || this.disposed) return
    const ch = this.channel(bus, ev)
    const slot = ev.endSec - ev.atSec
    const gateEnd = ev.atSec + GATE_RATIO * slot
    if (ev.drum) {
      this.addVoice(buildDrum(this.v, ev.drum, ev.atSec, 1), bus, ch, ev.atSec)
      return
    }
    const notes = ev.midi ?? []
    const level = 1 / Math.sqrt(Math.max(1, notes.length))
    const sound = this.resolveSound(ev)
    notes.forEach((midi, k) => {
      const at = ev.strum ? ev.atSec + strumOffset(k, notes.length, slot) : ev.atSec
      const opts = { at, gateEnd: Math.max(gateEnd, at + 0.01), midi, level }
      if (sound.kind === 'sample') {
        this.lastSampleVoice = { track: ev.track, midi, rate: Math.pow(2, (midi - sound.sample.rootMidi) / 12) }
      }
      const built =
        sound.kind === 'sample'
          ? buildSample(this.v, sound.sample.buffer, { ...opts, rootMidi: sound.sample.rootMidi })
          : buildNote(this.v, sound.preset, opts)
      this.addVoice(built, bus, ch, at)
    })
  }

  private overlapping(t: number): Voice[] {
    const out: Voice[] = []
    for (const v of this.active) if (!v.stolen && v.start <= t && t < v.end) out.push(v)
    return out
  }

  private stopVoiceAt(v: Voice, t: number) {
    for (const s of v.srcs) {
      try {
        s.node.stop(Math.max(t, 0))
      } catch {
        /* đã dừng */
      }
    }
  }

  private steal(v: Voice, t: number) {
    v.stolen = true
    const g = v.kill.gain
    g.cancelScheduledValues(t)
    g.setValueAtTime(1, t)
    g.linearRampToValueAtTime(0, t + STEAL_FADE)
    v.end = Math.min(v.end, t + STEAL_FADE + 0.001)
    this.stopVoiceAt(v, v.end)
    this.stolenVoices++
  }

  /** Giới hạn 96 voice: ưu tiên giải phóng voice đang release rồi voice lâu nhất, fade 5 ms. */
  private enforceLimit(t: number) {
    let over = this.overlapping(t)
    while (over.length >= MAX_VOICES) {
      const releasing = over.filter((v) => v.releaseAt <= t).sort((a, b) => a.releaseAt - b.releaseAt)
      const victim = releasing[0] ?? over.sort((a, b) => a.start - b.start)[0]
      this.steal(victim, t)
      over = over.filter((v) => v !== victim)
    }
  }

  private addVoice(b: Built, bus: Bus, ch: Channel, start: number) {
    this.enforceLimit(start)
    const kill = this.ctx.createGain()
    b.out.connect(kill)
    kill.connect(ch.gain)
    const end = bus.cutAt !== null ? Math.min(b.end, bus.cutAt) : b.end
    const voice: Voice = {
      bus,
      srcs: b.sources,
      nodes: [...b.nodes, kill],
      kill,
      start,
      end,
      origEnd: b.end,
      releaseAt: b.releaseAt,
      remaining: b.sources.length,
      alive: true,
      stolen: false,
    }
    for (const s of b.sources) {
      const stopAt = Math.max(s.start, Math.min(s.stop ?? end, end))
      s.node.onended = () => this.sourceEnded(voice)
      s.node.start(s.start)
      s.node.stop(stopAt)
      this.liveSources++
    }
    if (b.sources.length === 0) {
      this.cleanup(voice)
      return
    }
    this.active.add(voice)
    bus.voices.add(voice)
    this.maxActiveVoices = Math.max(this.maxActiveVoices, this.overlapping(start).length)
  }

  private sourceEnded(v: Voice) {
    if (!v.alive) return
    this.liveSources--
    v.remaining--
    if (v.remaining <= 0) this.cleanup(v, false)
  }

  private cleanup(v: Voice, countSources = true) {
    if (!v.alive) return
    v.alive = false
    if (countSources) this.liveSources -= v.remaining
    v.remaining = 0
    for (const s of v.srcs) s.node.onended = null
    for (const n of v.nodes) n.disconnect()
    this.active.delete(v)
    v.bus.voices.delete(v)
  }

  fadeOutAt(bus: Bus, t: number): void {
    bus.cutAt = t
    const g = bus.gain.gain
    const from = Math.max(this.ctx.currentTime, t - MUTE_RAMP)
    g.cancelScheduledValues(from)
    g.setValueAtTime(1, from)
    g.linearRampToValueAtTime(0, t)
    for (const v of bus.voices) {
      if (v.end > t) {
        v.end = t
        this.stopVoiceAt(v, t)
      }
    }
  }

  cancelFade(bus: Bus): void {
    if (bus.cutAt === null) return
    const now = this.ctx.currentTime
    bus.cutAt = null
    const g = bus.gain.gain
    g.cancelScheduledValues(now)
    g.setValueAtTime(1, now)
    for (const v of bus.voices) {
      if (v.origEnd > v.end) {
        v.end = v.origEnd
        for (const s of v.srcs) {
          try {
            s.node.stop(Math.max(s.start, Math.min(s.stop ?? v.end, v.end)))
          } catch {
            /* bỏ qua */
          }
        }
      }
    }
  }

  private later(fn: () => void, ms: number) {
    const id = setTimeout(() => {
      this.timers.delete(id)
      fn()
    }, ms)
    this.timers.add(id)
  }

  cancelBus(bus: Bus): void {
    if (bus.disposed) return
    bus.disposed = true
    const now = this.ctx.currentTime
    const g = bus.gain.gain
    g.cancelScheduledValues(now)
    g.setValueAtTime(g.value, now)
    g.linearRampToValueAtTime(0, now + MUTE_RAMP)
    const voices = [...bus.voices]
    for (const v of voices) {
      v.end = now + MUTE_RAMP + 0.002
      this.stopVoiceAt(v, v.end)
    }
    this.later(() => this.teardown(bus), 60)
  }

  disposeBus(bus: Bus, t: number): void {
    if (bus.disposed) return
    bus.disposed = true
    const ms = Math.max(0, (t - this.ctx.currentTime) * 1000) + 60
    this.later(() => this.teardown(bus), ms)
  }

  private teardown(bus: Bus) {
    for (const v of [...bus.voices]) this.cleanup(v)
    for (const ch of bus.channels.values()) {
      ch.gain.disconnect()
      ch.pan.disconnect()
    }
    bus.channels.clear()
    bus.gain.disconnect()
    this.buses.delete(bus)
  }

  /** Mức meter (RMS, tuyến tính 0…1) của track. */
  meter(track: string, scratch: Float32Array<ArrayBuffer>): number {
    const a = this.analysers.get(track)
    if (!a) return 0
    a.getFloatTimeDomainData(scratch)
    let s = 0
    for (let i = 0; i < scratch.length; i++) s += scratch[i] * scratch[i]
    return Math.sqrt(s / scratch.length)
  }

  activeVoiceCount(): number {
    return this.overlapping(this.ctx.currentTime).length
  }

  liveVoiceCount(): number {
    return this.active.size
  }

  busCount(): number {
    return this.buses.size
  }

  /** Nghe thử preset 0,5 s ở mức nhỏ, tách khỏi transport. */
  preview(preset: string, opts: { midi?: number; sample?: SampleRef } = {}): void {
    const ctx = this.ctx
    const out = ctx.createGain()
    out.gain.value = 0.2
    out.connect(ctx.destination)
    const at = ctx.currentTime + 0.02
    const builts: Built[] = []
    if (preset === 'kit') {
      builts.push(buildDrum(this.v, 'bd', at, 1), buildDrum(this.v, 'hh', at + 0.25, 1))
    } else if (opts.sample) {
      builts.push(buildSample(this.v, opts.sample.buffer, { at, gateEnd: at + 0.5, midi: opts.midi ?? 60, level: 1, rootMidi: opts.sample.rootMidi }))
    } else {
      builts.push(buildNote(this.v, preset, { at, gateEnd: at + 0.4, midi: opts.midi ?? (preset === 'bass' ? 40 : 64), level: 1 }))
    }
    let remaining = 0
    for (const b of builts) {
      b.out.connect(out)
      for (const s of b.sources) {
        remaining++
        s.node.onended = () => {
          if (--remaining === 0) {
            for (const bb of builts) for (const n of bb.nodes) n.disconnect()
            out.disconnect()
          }
        }
        s.node.start(s.start)
        s.node.stop(Math.min(s.stop ?? at + 0.5, at + 0.5))
      }
    }
  }

  /** Stop: dừng mọi voice, dọn bus. */
  stopAll(): void {
    for (const bus of [...this.buses]) this.cancelBus(bus)
  }

  /** Panic: ngắt master ngay, hủy voice và timer. Lần Play sau dựng lại graph. */
  panic(): void {
    this.disposed = true
    const now = this.ctx.currentTime
    this.master.gain.cancelScheduledValues(now)
    this.master.gain.setValueAtTime(0, now)
    for (const v of [...this.active]) this.stopVoiceAt(v, now)
    for (const id of this.timers) clearTimeout(id)
    this.timers.clear()
    for (const v of [...this.active]) this.cleanup(v)
    for (const bus of [...this.buses]) {
      bus.disposed = true
      this.teardown(bus)
    }
    this.master.disconnect()
    this.comp?.disconnect()
    this.meterSink.disconnect()
    for (const a of this.analysers.values()) a.disconnect()
    this.analysers.clear()
  }
}
