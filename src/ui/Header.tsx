import { useEffect, useRef, useState } from 'react'
import type { AppController, AppState } from './controller'
import { MAX_BPM, MIN_BPM } from '../project/types'
import { ProjectMenu } from './ProjectMenu'

export function Header({ c, s, onToggleMixer }: { c: AppController; s: AppState; onToggleMixer: () => void }) {
  const t = s.transport
  const pos = useRef<HTMLSpanElement>(null)
  const [bpm, setBpm] = useState(String(s.project.bpm))
  const [title, setTitle] = useState(s.project.title)
  useEffect(() => setBpm(String(s.project.bpm)), [s.project.bpm])
  useEffect(() => setTitle(s.project.title), [s.project.title, s.project.id])
  useEffect(() => {
    c.registerPosition(pos.current)
    return () => c.registerPosition(null)
  }, [c])

  const playing = t.status === 'playing'
  const commitBpm = () => {
    const n = Number(bpm)
    if (Number.isFinite(n)) c.setBpm(n)
    else setBpm(String(s.project.bpm))
  }

  let status = 'Dừng'
  if (t.status === 'preparing') status = t.loading ?? 'Đang chuẩn bị…'
  else if (playing) status = 'Đang phát'

  return (
    <header className="header">
      <div className="h-left">
        <span className="brand" aria-hidden="true">
          <svg viewBox="0 0 32 32" width="22" height="22">
            <circle cx="16" cy="16" r="10" fill="none" stroke="#666" strokeWidth="1.5" />
            <path d="M16 6a10 10 0 0 1 10 10" fill="none" stroke="#e8634a" strokeWidth="3" strokeLinecap="round" />
          </svg>
          <span className="brand-text">Ammic</span>
        </span>
        <input
          className="title"
          aria-label="Tên project"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => c.setTitle(title)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          }}
        />
      </div>
      <div className="h-transport">
        <button
          className={`btn primary ${playing ? 'update' : ''}`}
          onClick={() => void c.run()}
          title={`${playing ? 'Update' : 'Play'} (Ctrl/⌘ + Enter)`}
          data-testid="play"
        >
          {playing ? '⟳ Update' : '▶ Play'}
        </button>
        <button className="btn" onClick={() => c.stop()} title="Stop (Esc)" data-testid="stop" disabled={t.status === 'stopped'}>
          ■ Stop
        </button>
        <label className="bpm" title="BPM 40–240">
          <span>BPM</span>
          <input
            type="number"
            min={MIN_BPM}
            max={MAX_BPM}
            value={bpm}
            aria-label="BPM"
            data-testid="bpm"
            onChange={(e) => setBpm(e.target.value)}
            onBlur={commitBpm}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitBpm()
            }}
          />
        </label>
        <span className="pos" title="Ô.phách" aria-label="Vị trí ô.phách">
          <span ref={pos} data-testid="position">
            –.–
          </span>
        </span>
        <span className="status" role="status" aria-live="polite" data-testid="status">
          <span className={`dot ${t.status}`} />
          {status}
          {t.pending && <span className="pill pending" data-testid="pending">Áp dụng ở ô {t.pending.cycle + 1}</span>}
          {s.dirty && <span className="pill dirty" data-testid="dirty">Đã sửa</span>}
        </span>
      </div>
      <div className="h-right">
        <button
          className="btn ghost file-btn"
          onClick={() => void c.saveFile()}
          data-testid="file"
          title={
            s.file
              ? `${s.file.name}${s.fileDirty ? ' — có thay đổi chưa lưu vào file' : ' — đã lưu'}. Lưu (Ctrl/⌘+S)`
              : 'Lưu code thành file .loop (Ctrl/⌘+S)'
          }
        >
          <span className="fname">{s.file ? s.file.name : 'Lưu file'}</span>
          {s.file && s.fileDirty && (
            <span className="fdot" aria-label="chưa lưu vào file" data-testid="file-dirty">
              ●
            </span>
          )}
        </button>
        <ProjectMenu c={c} s={s} />
        <button className="btn ghost mixer-toggle" onClick={onToggleMixer} title="Mixer">
          Mixer
        </button>
        <button className="btn ghost" onClick={() => c.togglePerform()} title="Perform (Ctrl/⌘ + Shift + P)" data-testid="perform">
          Perform
        </button>
      </div>
    </header>
  )
}
