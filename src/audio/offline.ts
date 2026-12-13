import { compile } from '../language/compile'
import { expandCycle } from '../music/expand'
import type { RenderEvent } from '../music/types'
import { TempoMap } from './clock'
import { AudioGraph } from './graph'
import { emptyMixerMap, type MixerMap } from './mixer'
import { plan } from './planner'

export type OfflineOptions = { bpm?: number; cycles?: number; sampleRate?: number; compressor?: boolean; mixer?: MixerMap; tail?: number }

/** Render offline bằng cùng planner, graph và seed với bản live. */
export async function renderOffline(source: string, o: OfflineOptions = {}): Promise<{ buffer: AudioBuffer; events: RenderEvent[] }> {
  const bpm = o.bpm ?? 120
  const cycles = o.cycles ?? 8
  const sampleRate = o.sampleRate ?? 48000
  const r = compile(source, 1)
  if (!r.program) throw new Error(r.diagnostics.map((d) => `${d.code} ${d.message}`).join('; '))
  const program = r.program
  const seconds = (cycles * 240) / bpm + (o.tail ?? 0)
  const ctx = new OfflineAudioContext(2, Math.round(seconds * sampleRate), sampleRate)
  const mixer = o.mixer ?? emptyMixerMap()
  const names = program.tracks.map((t) => t.name)
  const graph = new AudioGraph(ctx, { getMixer: () => mixer, getTracks: () => names, getSample: () => null }, { compressor: o.compressor })
  const tempo = new TempoMap(0, 0, bpm)
  const bus = graph.createBus(program.revision)
  const events: RenderEvent[] = []
  for (let c = 0; c < cycles; c++) {
    for (const ev of plan(expandCycle(program, c), tempo)) {
      graph.schedule(ev, bus)
      events.push(ev)
    }
  }
  const buffer = await ctx.startRendering()
  return { buffer, events }
}
