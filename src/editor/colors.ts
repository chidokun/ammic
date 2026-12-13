/** Màu track: piano đỏ gạch, drums và bass hổ phách, strum xanh lá (§4.3). */
const FIXED: Record<string, string> = Object.assign(Object.create(null) as Record<string, string>, {
  piano: '#c8553d',
  drums: '#d99a2b',
  bass: '#d99a2b',
  strum: '#3f9c4a',
  bells: '#3b87c9',
  bells_hook: '#3aa6b9',
  synth: '#8f6bd1',
  chop: '#c25a95',
  lead: '#2f9f8f',
})

const PALETTE = ['#3b87c9', '#c25a95', '#8f6bd1', '#2f9f8f', '#b7813a', '#5b8f3c', '#c8553d', '#4f7fb8']

export function trackColor(name: string): string {
  const fixed = FIXED[name]
  if (fixed) return fixed
  let h = 0
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0
  return PALETTE[h % PALETTE.length]
}

export function withAlpha(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`
}
