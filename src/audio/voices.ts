import { midiToFreq as tonalMidiToFreq } from '@tonaljs/midi'
import type { Drum } from '../language/types'

/** Kết quả dựng một voice: các source cần start/stop và node cuối (env). */
/** Source kèm thời điểm start/stop. stop = null nghĩa là dừng khi voice kết thúc. */
export type Src = { node: AudioScheduledSourceNode; start: number; stop: number | null }

export type Built = {
  sources: Src[]
  nodes: AudioNode[]
  out: AudioNode
  /** Thời điểm voice im hẳn. */
  end: number
  /** Thời điểm bắt đầu release (dùng cho ưu tiên cướp voice). */
  releaseAt: number
}

export type VoiceCtx = {
  ctx: BaseAudioContext
  noise: AudioBuffer
}

export const midiToFreq = (m: number) => tonalMidiToFreq(m)

/** PRNG có seed cố định để noise giống nhau giữa các lần render. */
export function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const NOISE_SEED = 0x5eed

export function makeNoise(ctx: BaseAudioContext): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * 1)
  const buf = ctx.createBuffer(1, len, ctx.sampleRate)
  const d = buf.getChannelData(0)
  const rnd = mulberry32(NOISE_SEED)
  for (let i = 0; i < len; i++) d[i] = rnd() * 2 - 1
  return buf
}

type Env = { attack: number; decay: number; sustain: number; release: number; peak: number }

/**
 * Envelope ADSR theo thời gian audio tuyệt đối. Trả về node gain và thời điểm im hẳn.
 * decay/release được hiểu là thời gian giảm xuống khoảng −40 dB.
 */
function envelope(ctx: BaseAudioContext, at: number, gateEnd: number, e: Env): { g: GainNode; end: number } {
  const g = ctx.createGain()
  const gate = Math.max(gateEnd, at + 0.004)
  const attack = Math.min(e.attack, (gate - at) * 0.5)
  const p = g.gain
  p.setValueAtTime(0, at)
  p.linearRampToValueAtTime(e.peak, at + attack)
  const decayEnd = at + attack + e.decay
  if (e.sustain <= 0) {
    p.setTargetAtTime(0, at + attack, e.decay / 4.6)
  } else {
    p.setTargetAtTime(e.peak * e.sustain, at + attack, e.decay / 4.6)
  }
  const rel = Math.min(e.release, 0.25)
  p.setTargetAtTime(0, gate, rel / 5)
  const end = e.sustain <= 0 ? Math.min(gate + rel, Math.max(decayEnd, at + attack + 0.01) + 0.02) : gate + rel
  return { g, end: Math.max(end, gate) + 0.01 }
}

function osc(ctx: BaseAudioContext, type: OscillatorType, freq: number, detune = 0): OscillatorNode {
  const o = ctx.createOscillator()
  o.type = type
  o.frequency.value = freq
  if (detune) o.detune.value = detune
  return o
}

function gainNode(ctx: BaseAudioContext, v: number): GainNode {
  const g = ctx.createGain()
  g.gain.value = v
  return g
}

function filter(ctx: BaseAudioContext, type: BiquadFilterType, freq: number, Q = 0.707): BiquadFilterNode {
  const f = ctx.createBiquadFilter()
  f.type = type
  f.frequency.value = freq
  f.Q.value = Q
  return f
}

function noiseSrc(v: VoiceCtx): AudioBufferSourceNode {
  const s = v.ctx.createBufferSource()
  s.buffer = v.noise
  return s
}

/** Tạo một nhóm oscillator partial, bỏ partial vượt Nyquist. */
function partials(
  v: VoiceCtx,
  dest: AudioNode,
  freq: number,
  list: readonly (readonly [OscillatorType, number, number])[],
  sources: Src[],
  nodes: AudioNode[],
  at: number,
) {
  const nyq = v.ctx.sampleRate / 2
  for (const [type, mult, level] of list) {
    if (freq * mult >= nyq) continue
    const o = osc(v.ctx, type, freq * mult)
    const g = gainNode(v.ctx, level)
    o.connect(g).connect(dest)
    sources.push({ node: o, start: at, stop: null })
    nodes.push(o, g)
  }
}

export type NoteOpts = { at: number; gateEnd: number; midi: number; level: number }

/** Preset tổng hợp cho note/chord (§6.2). */
export function buildNote(v: VoiceCtx, preset: string, o: NoteOpts): Built {
  const { ctx } = v
  const freq = midiToFreq(o.midi)
  const sources: Src[] = []
  const nodes: AudioNode[] = []
  let e: { g: GainNode; end: number }
  switch (preset) {
    case 'bell': {
      e = envelope(ctx, o.at, o.gateEnd, { attack: 0.003, decay: 0.45, sustain: 0, release: 0.25, peak: 0.55 * o.level })
      partials(v, e.g, freq, [['sine', 1, 1], ['sine', 2.01, 0.35], ['sine', 3.98, 0.15]], sources, nodes, o.at)
      break
    }
    case 'bass': {
      e = envelope(ctx, o.at, o.gateEnd, { attack: 0.008, decay: 0.3, sustain: 0.85, release: 0.06, peak: 0.9 * o.level })
      const lp = filter(ctx, 'lowpass', 420)
      lp.connect(e.g)
      nodes.push(lp)
      partials(v, lp, freq, [['triangle', 1, 0.85], ['sawtooth', 1, 0.18]], sources, nodes, o.at)
      break
    }
    case 'pad': {
      e = envelope(ctx, o.at, o.gateEnd, { attack: 0.06, decay: 0.4, sustain: 0.8, release: 0.22, peak: 0.45 * o.level })
      const lp = filter(ctx, 'lowpass', 1800)
      lp.connect(e.g)
      nodes.push(lp)
      for (const det of [-6, 6]) {
        if (freq >= ctx.sampleRate / 2) continue
        const s = osc(ctx, 'sawtooth', freq, det)
        const g = gainNode(ctx, 0.5)
        s.connect(g).connect(lp)
        sources.push({ node: s, start: o.at, stop: null })
        nodes.push(s, g)
      }
      break
    }
    case 'vocal': {
      e = envelope(ctx, o.at, o.gateEnd, { attack: 0.006, decay: 0.14, sustain: 0, release: 0.08, peak: 1.6 * o.level })
      const b1 = filter(ctx, 'bandpass', 750, 5)
      const b2 = filter(ctx, 'bandpass', 1200, 7)
      b1.connect(e.g)
      b2.connect(e.g)
      nodes.push(b1, b2)
      if (freq < ctx.sampleRate / 2) {
        const s = osc(ctx, 'sawtooth', freq)
        s.connect(b1)
        s.connect(b2)
        sources.push({ node: s, start: o.at, stop: null })
        nodes.push(s)
      }
      break
    }
    case 'lead': {
      e = envelope(ctx, o.at, o.gateEnd, { attack: 0.008, decay: 0.2, sustain: 0.7, release: 0.12, peak: 0.5 * o.level })
      const lp = filter(ctx, 'lowpass', 2400)
      lp.connect(e.g)
      nodes.push(lp)
      partials(v, lp, freq, [['square', 1, 0.3], ['triangle', 1, 0.6]], sources, nodes, o.at)
      break
    }
    case 'guitar': {
      e = envelope(ctx, o.at, o.gateEnd, { attack: 0.002, decay: 0.26, sustain: 0, release: 0.1, peak: 0.75 * o.level })
      const lp = filter(ctx, 'lowpass', 3200)
      lp.connect(e.g)
      nodes.push(lp)
      partials(v, lp, freq, [['triangle', 1, 0.8], ['sine', 2, 0.2]], sources, nodes, o.at)
      // Transient noise ngắn.
      const n = noiseSrc(v)
      const hp = filter(ctx, 'highpass', 2000)
      const ng = ctx.createGain()
      ng.gain.setValueAtTime(0.35 * o.level, o.at)
      ng.gain.setTargetAtTime(0, o.at, 0.004)
      n.connect(hp).connect(ng).connect(e.g)
      sources.push({ node: n, start: o.at, stop: o.at + 0.03 })
      nodes.push(n, hp, ng)
      break
    }
    case 'keys':
    default: {
      e = envelope(ctx, o.at, o.gateEnd, { attack: 0.005, decay: 0.65, sustain: 0.18, release: 0.2, peak: 0.6 * o.level })
      partials(v, e.g, freq, [['triangle', 1, 0.7], ['sine', 2, 0.25], ['sine', 3, 0.1]], sources, nodes, o.at)
      // Transient 5 ms.
      const n = noiseSrc(v)
      const bp = filter(ctx, 'bandpass', 2500, 1.2)
      const ng = ctx.createGain()
      ng.gain.setValueAtTime(0.12 * o.level, o.at)
      ng.gain.linearRampToValueAtTime(0, o.at + 0.005)
      n.connect(bp).connect(ng).connect(e.g)
      sources.push({ node: n, start: o.at, stop: o.at + 0.01 })
      nodes.push(n, bp, ng)
      break
    }
  }
  return { sources, nodes: [...nodes, e.g], out: e.g, end: e.end, releaseAt: Math.min(e.end, o.gateEnd) }
}

/** Kit tổng hợp. */
export function buildDrum(v: VoiceCtx, drum: Drum, at: number, level: number): Built {
  const { ctx } = v
  const sources: Src[] = []
  const nodes: AudioNode[] = []
  const out = ctx.createGain()
  nodes.push(out)
  let end = at + 0.1
  const noiseHit = (t: number, filt: BiquadFilterNode, peak: number, tau: number, dur: number) => {
    const n = noiseSrc(v)
    const g = ctx.createGain()
    g.gain.setValueAtTime(peak, t)
    g.gain.setTargetAtTime(0, t, tau)
    n.connect(filt)
    filt.connect(g).connect(out)
    sources.push({ node: n, start: t, stop: t + dur })
    nodes.push(n, filt, g)
    end = Math.max(end, t + dur)
  }
  switch (drum) {
    case 'bd': {
      // Sine giảm 140→48 Hz trong 80 ms, không fade-in.
      const o = osc(ctx, 'sine', 140)
      o.frequency.setValueAtTime(140, at)
      o.frequency.exponentialRampToValueAtTime(48, at + 0.08)
      const g = ctx.createGain()
      g.gain.setValueAtTime(1.0 * level, at)
      g.gain.setTargetAtTime(0, at + 0.02, 0.09)
      o.connect(g).connect(out)
      sources.push({ node: o, start: at, stop: at + 0.45 })
      nodes.push(o, g)
      end = at + 0.45
      break
    }
    case 'sd': {
      noiseHit(at, filter(ctx, 'highpass', 1200), 0.5 * level, 0.045, 0.22)
      const o = osc(ctx, 'sine', 180)
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.55 * level, at)
      g.gain.setTargetAtTime(0, at, 0.03)
      o.connect(g).connect(out)
      sources.push({ node: o, start: at, stop: at + 0.18 })
      nodes.push(o, g)
      break
    }
    case 'hh':
      noiseHit(at, filter(ctx, 'highpass', 7000), 0.35 * level, 0.055 / 4.6, 0.07)
      break
    case 'oh':
      noiseHit(at, filter(ctx, 'highpass', 7000), 0.32 * level, 0.3 / 4.6, 0.33)
      break
    case 'cp':
      for (let k = 0; k < 3; k++) noiseHit(at + k * 0.012, filter(ctx, 'bandpass', 1500, 1.5), 0.6 * level, 0.008, 0.03)
      noiseHit(at + 0.036, filter(ctx, 'bandpass', 1500, 1.5), 0.35 * level, 0.04, 0.2)
      break
  }
  return { sources, nodes, out, end, releaseAt: at }
}

/** Voice phát từ mẫu người dùng. */
export function buildSample(v: VoiceCtx, buffer: AudioBuffer, o: NoteOpts & { rootMidi: number }): Built {
  const { ctx } = v
  const rate = Math.pow(2, (o.midi - o.rootMidi) / 12)
  const src = ctx.createBufferSource()
  src.buffer = buffer
  src.playbackRate.value = rate
  const natural = o.at + buffer.duration / rate
  const end = Math.min(natural, Math.max(o.gateEnd, o.at + 0.02))
  const g = ctx.createGain()
  const fade = 0.005
  g.gain.setValueAtTime(0, o.at)
  g.gain.linearRampToValueAtTime(o.level, o.at + fade)
  g.gain.setValueAtTime(o.level, Math.max(o.at + fade, end - fade))
  g.gain.linearRampToValueAtTime(0, end)
  src.connect(g)
  return { sources: [{ node: src, start: o.at, stop: end }], nodes: [src, g], out: g, end, releaseAt: end - fade }
}
