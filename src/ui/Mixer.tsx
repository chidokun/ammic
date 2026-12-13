import { useEffect, useRef, useState } from 'react'
import type { AppController, AppState, TrackInfo } from './controller'
import { getMixer } from '../audio/mixer'
import { PRESETS } from '../language/types'
import { PRESET_LABELS } from '../music/presets'
import { trackColor } from '../editor/colors'

const ROOTS = Array.from({ length: 37 }, (_, i) => 36 + i)
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const midiName = (m: number) => `${NAMES[m % 12]}${Math.floor(m / 12) - 1}`

export function MixerPanel({ c, s, onClose }: { c: AppController; s: AppState; onClose: () => void }) {
  return (
    <aside className="mixer" aria-label="Mixer">
      <div className="mixer-head">
        <span>Mixer</span>
        <button className="btn ghost drawer-close" onClick={onClose} aria-label="Đóng mixer">
          ✕
        </button>
      </div>
      {s.tracks.length === 0 && <p className="empty">Chưa có track. Viết ví dụ: bells = note("c5 e5 g5")</p>}
      <ul>
        {s.tracks.map((t) => (
          <MixerRow key={t.name} c={c} s={s} t={t} />
        ))}
      </ul>
    </aside>
  )
}

function MixerRow({ c, s, t }: { c: AppController; s: AppState; t: TrackInfo }) {
  const m = getMixer(s.project.mixer, t.name)
  const meter = useRef<HTMLDivElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const pop = useRef<HTMLDivElement>(null)
  useEffect(() => {
    c.registerMeter(t.name, meter.current)
    return () => c.registerMeter(t.name, null)
  }, [c, t.name])
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      if (!pop.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open])

  const sample = s.samples[t.name]
  let presetLabel: string
  let reason = ''
  if (t.codeSound) {
    presetLabel = t.codeSound
    reason = `Bị .sound("${t.codeSound}") trong code ghi đè`
  } else if (sample && t.kind !== 's') {
    presetLabel = `♪ ${sample.name}`
    reason = 'Đang dùng mẫu người dùng'
  } else presetLabel = m.preset ?? t.defaultPreset
  const options = t.kind === 's' ? ['kit'] : PRESETS.filter((p) => p !== 'kit')
  const color = trackColor(t.name)

  return (
    <li className="track" data-track={t.name} style={{ borderLeftColor: color }}>
      <div className="row1">
        <span className="swatch" style={{ background: color }} aria-hidden="true" />
        <span className="tname">{t.name}</span>
        <button
          className={`tog ${m.mute ? 'on mute' : ''}`}
          aria-pressed={m.mute}
          title="Mute"
          data-testid={`mute-${t.name}`}
          onClick={() => c.updateMixer(t.name, { mute: !m.mute })}
        >
          M
        </button>
        <button
          className={`tog ${m.solo ? 'on solo' : ''}`}
          aria-pressed={m.solo}
          title="Solo"
          data-testid={`solo-${t.name}`}
          onClick={() => c.updateMixer(t.name, { solo: !m.solo })}
        >
          S
        </button>
      </div>
      <div className="row2" ref={pop}>
        <button className="preset" onClick={() => setOpen((o) => !o)} title={reason || 'Chọn preset'} aria-haspopup="listbox">
          <span className="plabel">{presetLabel}</span> ▾
        </button>
        {t.kind === 'note' && (
          <>
            <button className="btn small" onClick={() => file.current?.click()} title="Import WAV PCM 16 bit, ≤10 MB, ≤20 s">
              Import
            </button>
            <input
              ref={file}
              type="file"
              accept=".wav,audio/wav,audio/x-wav"
              hidden
              data-testid={`import-${t.name}`}
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) void c.importSample(t.name, f)
              }}
            />
          </>
        )}
        {open && (
          <div className="preset-pop" role="listbox">
            {reason && <div className="reason">{reason}</div>}
            {sample && t.kind !== 's' && (
              <div className="sample-box">
                <div>Mẫu: {sample.name}</div>
                <label>
                  Root{' '}
                  <select value={m.rootMidi ?? 60} onChange={(e) => c.setSampleRoot(t.name, Number(e.target.value))}>
                    {ROOTS.map((r) => (
                      <option key={r} value={r}>
                        {midiName(r)}
                      </option>
                    ))}
                  </select>
                </label>
                <button className="btn small" onClick={() => c.usePreset(t.name)}>
                  Dùng preset
                </button>
              </div>
            )}
            {options.map((p) => (
              <div key={p} className={`opt ${(m.preset ?? t.defaultPreset) === p ? 'sel' : ''}`}>
                <button className="pv" title="Nghe thử 0,5 s" aria-label={`Nghe thử ${p}`} onClick={() => c.preview(t, p)}>
                  ▶
                </button>
                <button
                  role="option"
                  aria-selected={(m.preset ?? t.defaultPreset) === p}
                  className="pick"
                  onClick={() => {
                    c.updateMixer(t.name, { preset: p })
                    setOpen(false)
                  }}
                >
                  {PRESET_LABELS[p] ?? p}
                  {p === t.defaultPreset && <small> · mặc định</small>}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="row3">
        <label title="Âm lượng −60…+6 dB">
          <span className="lbl">{m.db <= -60 ? '−∞' : `${m.db > 0 ? '+' : ''}${m.db.toFixed(1)}`} dB</span>
          <input
            type="range"
            min={-60}
            max={6}
            step={0.5}
            value={m.db}
            aria-label={`Âm lượng ${t.name}`}
            onChange={(e) => c.updateMixer(t.name, { db: Number(e.target.value) })}
            onDoubleClick={() => c.updateMixer(t.name, { db: -12 })}
          />
        </label>
        <label title="Pan −1…1">
          <span className="lbl">P {m.pan.toFixed(2)}</span>
          <input
            type="range"
            min={-1}
            max={1}
            step={0.05}
            value={m.pan}
            aria-label={`Pan ${t.name}`}
            onChange={(e) => c.updateMixer(t.name, { pan: Number(e.target.value) })}
            onDoubleClick={() => c.updateMixer(t.name, { pan: 0 })}
          />
        </label>
      </div>
      <div className="meter" aria-hidden="true">
        <div ref={meter} style={{ background: color }} />
      </div>
    </li>
  )
}
