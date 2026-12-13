/** Kiểm tra file WAV PCM 16 bit mono/stereo, tối đa 10 MB, dài tối đa 20 s (§6.2). */
export const MAX_SAMPLE_BYTES = 10 * 1024 * 1024
export const MAX_SAMPLE_SECONDS = 20

export type WavInfo = { channels: number; sampleRate: number; bitsPerSample: number; dataBytes: number; duration: number }
export type WavCheck = { ok: true; info: WavInfo } | { ok: false; reason: string }

const ascii = (v: DataView, o: number, n: number) => {
  let s = ''
  for (let i = 0; i < n; i++) s += String.fromCharCode(v.getUint8(o + i))
  return s
}

export function checkWav(buf: ArrayBuffer): WavCheck {
  if (buf.byteLength > MAX_SAMPLE_BYTES) return { ok: false, reason: 'File lớn hơn 10 MB' }
  if (buf.byteLength < 44) return { ok: false, reason: 'File quá ngắn, không phải WAV' }
  const v = new DataView(buf)
  if (ascii(v, 0, 4) !== 'RIFF' || ascii(v, 8, 4) !== 'WAVE') return { ok: false, reason: 'Không phải file WAV (thiếu RIFF/WAVE)' }
  let off = 12
  let fmt: { format: number; channels: number; sampleRate: number; bits: number } | null = null
  let dataBytes = -1
  while (off + 8 <= buf.byteLength) {
    const id = ascii(v, off, 4)
    const size = v.getUint32(off + 4, true)
    const body = off + 8
    if (id === 'fmt ') {
      if (size < 16 || body + 16 > buf.byteLength) return { ok: false, reason: 'Chunk fmt hỏng' }
      let format = v.getUint16(body, true)
      const channels = v.getUint16(body + 2, true)
      const sampleRate = v.getUint32(body + 4, true)
      const bits = v.getUint16(body + 14, true)
      if (format === 0xfffe && size >= 40 && body + 26 <= buf.byteLength) format = v.getUint16(body + 24, true)
      fmt = { format, channels, sampleRate, bits }
    } else if (id === 'data') {
      dataBytes = Math.min(size, buf.byteLength - body)
      break
    }
    off = body + size + (size % 2)
  }
  if (!fmt) return { ok: false, reason: 'Thiếu chunk fmt' }
  if (fmt.format !== 1) return { ok: false, reason: 'Chỉ nhận WAV PCM (không nén)' }
  if (fmt.bits !== 16) return { ok: false, reason: `Cần PCM 16 bit, file là ${fmt.bits} bit` }
  if (fmt.channels !== 1 && fmt.channels !== 2) return { ok: false, reason: 'Chỉ nhận mono hoặc stereo' }
  if (!fmt.sampleRate) return { ok: false, reason: 'Sample rate không hợp lệ' }
  if (dataBytes <= 0) return { ok: false, reason: 'WAV không có dữ liệu âm thanh' }
  const duration = dataBytes / (fmt.sampleRate * fmt.channels * 2)
  if (duration > MAX_SAMPLE_SECONDS) return { ok: false, reason: `Mẫu dài ${duration.toFixed(1)} s, tối đa 20 s` }
  return { ok: true, info: { channels: fmt.channels, sampleRate: fmt.sampleRate, bitsPerSample: 16, dataBytes, duration } }
}

/** Tạo WAV PCM16 (dùng cho test và mẫu thử). */
export function encodeWav16(channels: Float32Array[], sampleRate: number): ArrayBuffer {
  const n = channels[0].length
  const ch = channels.length
  const dataBytes = n * ch * 2
  const buf = new ArrayBuffer(44 + dataBytes)
  const v = new DataView(buf)
  const w = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i))
  }
  w(0, 'RIFF')
  v.setUint32(4, 36 + dataBytes, true)
  w(8, 'WAVE')
  w(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, ch, true)
  v.setUint32(24, sampleRate, true)
  v.setUint32(28, sampleRate * ch * 2, true)
  v.setUint16(32, ch * 2, true)
  v.setUint16(34, 16, true)
  w(36, 'data')
  v.setUint32(40, dataBytes, true)
  let o = 44
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < ch; c++) {
      const x = Math.max(-1, Math.min(1, channels[c][i]))
      v.setInt16(o, Math.round(x * 32767), true)
      o += 2
    }
  }
  return buf
}
