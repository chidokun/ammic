import { useEffect, useRef, useState } from 'react'
import type { AppController, AppState } from './controller'

export function ProjectMenu({ c, s }: { c: AppController; s: AppState }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const file = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!open) return
    void c.refreshProjects()
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open, c])
  const act = (fn: () => unknown) => () => {
    setOpen(false)
    void fn()
  }
  return (
    <div className="menu" ref={ref}>
      <button className="btn ghost" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)} data-testid="menu">
        Bài ▾
      </button>
      <input
        ref={file}
        type="file"
        accept=".loop,text/plain"
        hidden
        data-testid="import-loop"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void c.importLoop(f)
        }}
      />
      {open && (
        <div className="menu-pop" role="menu">
          <button role="menuitem" onClick={act(() => c.newProject())}>
            Bài mới
          </button>
          <button role="menuitem" onClick={act(() => c.openStudioDemo())} data-testid="open-studio">
            Mở demo studio (9 track)
          </button>
          <button role="menuitem" onClick={act(() => file.current?.click())}>
            Import .loop…
          </button>
          <button role="menuitem" onClick={act(() => c.exportLoop())} title="Chỉ chứa code, không kèm sample và mixer">
            Export .loop (chỉ code)
          </button>
          <label className="menu-check">
            <input type="checkbox" checked={s.settings.lineNumbers} onChange={(e) => c.setLineNumbers(e.target.checked)} /> Số dòng
          </label>
          {s.projects.length > 0 && <div className="menu-sep">Bài đã lưu</div>}
          <div className="menu-list">
            {s.projects.map((p) => (
              <button
                key={p.id}
                role="menuitem"
                className={p.id === s.project.id ? 'current' : ''}
                onClick={act(() => c.openProject(p.id))}
              >
                {p.title}
                <small>{new Date(p.updatedAt).toLocaleString()}</small>
              </button>
            ))}
          </div>
          <div className="menu-sep" />
          <button
            role="menuitem"
            className="danger"
            onClick={act(() => {
              if (window.confirm(`Xóa “${s.project.title}” cùng mọi sample và mixer? Không thể hoàn tác.`)) return c.deleteCurrentProject()
            })}
          >
            Xóa bài hiện tại…
          </button>
        </div>
      )}
    </div>
  )
}
