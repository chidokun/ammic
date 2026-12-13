import type { SourceKind } from '../language/types'

/** Mặc định theo tên track (§6.2). Track lạ dùng keys cho note/chord và kit cho s. */
const BY_NAME: Record<string, string> = Object.assign(Object.create(null) as Record<string, string>, {
  bells: 'bell',
  bells_hook: 'bell',
  piano: 'keys',
  bass: 'bass',
  synth: 'pad',
  chop: 'vocal',
  lead: 'lead',
  strum: 'guitar',
})

export function defaultPreset(trackName: string, kind: SourceKind): string {
  if (kind === 's') return 'kit'
  return BY_NAME[trackName] ?? 'keys'
}

export const PRESET_LABELS: Record<string, string> = Object.assign(Object.create(null) as Record<string, string>, {
  bell: 'Bell',
  keys: 'Keys (piano tổng hợp)',
  bass: 'Bass',
  pad: 'Pad',
  vocal: 'Vocal synth',
  lead: 'Lead',
  guitar: 'Guitar pluck',
  kit: 'Kit',
})
