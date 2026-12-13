import type { AppController, AppState } from './controller'
import { lineCol } from '../language/position'

const SAVE: Record<AppState['saveState'], string> = {
  saved: 'Đã lưu',
  saving: 'Đang lưu…',
  unsaved: 'Chưa lưu',
  error: 'Lỗi lưu',
}

export function Footer({ c, s }: { c: AppController; s: AppState }) {
  const t = s.transport
  const d = s.diagnostics[0]
  const pos = d ? lineCol(c.draftText, d.span.from) : null
  return (
    <footer className="footer">
      <span className={`save ${s.saveState}`} data-testid="save">
        {SAVE[s.saveState]}
        {s.saveState === 'unsaved' && (
          <button className="link" onClick={() => c.exportLoop()}>
            tải .loop
          </button>
        )}
      </span>
      {d && pos && (
        <button className="diag" onClick={() => c.goTo(d)} title={d.hint ?? ''} data-testid="diag">
          <b>{d.code}</b> {d.message} · dòng {pos.line}, cột {pos.col}
          {d.hint ? ` — ${d.hint}` : ''}
          {s.diagnostics.length > 1 && <span className="more"> (+{s.diagnostics.length - 1})</span>}
        </button>
      )}
      {d && t.status === 'playing' && (
        <button className="link" onClick={() => c.restorePlaying()} title="Thay văn bản bằng bản đang phát (có thể undo)">
          khôi phục bản đang phát
        </button>
      )}
      {t.loading && <span className="loading">{t.loading}</span>}
      {t.warning && (
        <span className={`warn ${t.warning.code}`} data-testid="warning">
          <b>{t.warning.code}</b> {t.warning.message}
          {t.warning.code === 'E07' && (
            <button className="btn small" onClick={() => void c.resumeAudio()}>
              Tiếp tục
            </button>
          )}
          {t.warning.code === 'E06' && t.warning.track && (
            <button className="btn small" onClick={() => c.usePreset(t.warning!.track!)}>
              Dùng preset
            </button>
          )}
        </span>
      )}
      {s.notice && (
        <span className="notice" data-testid="notice">
          {s.notice}
          <button className="link" onClick={() => c.dismissNotice()} aria-label="Đóng">
            ✕
          </button>
        </span>
      )}
      <span className="spacer" />
      <span className="keys" title="Phím tắt">
        ⌘/Ctrl+Enter chạy · ⌘/Ctrl+S lưu file · Esc dừng · ⌘/Ctrl+. panic · ⌘/Ctrl+Shift+P perform
      </span>
    </footer>
  )
}
