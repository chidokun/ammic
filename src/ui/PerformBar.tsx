import { useEffect, useState } from 'react'
import type { AppController, AppState } from './controller'

/** Nút thoát nổi, hiện khi di chuột. */
export function PerformBar({ c, s }: { c: AppController; s: AppState }) {
  const [visible, setVisible] = useState(true)
  useEffect(() => {
    let id = setTimeout(() => setVisible(false), 1800)
    const move = () => {
      setVisible(true)
      clearTimeout(id)
      id = setTimeout(() => setVisible(false), 1800)
    }
    window.addEventListener('mousemove', move)
    return () => {
      clearTimeout(id)
      window.removeEventListener('mousemove', move)
    }
  }, [])
  return (
    <div className={`perform-bar ${visible ? 'show' : ''}`} data-testid="perform-bar">
      <button className={s.perform === 'portrait' ? 'on' : ''} onClick={() => c.setPerform('portrait')}>
        9:16
      </button>
      <button className={s.perform === 'full' ? 'on' : ''} onClick={() => c.setPerform('full')}>
        Full
      </button>
      <button onClick={() => c.zoomPerform(-0.1)} aria-label="Thu nhỏ">
        A−
      </button>
      <button onClick={() => c.zoomPerform(0.1)} aria-label="Phóng to">
        A+
      </button>
      <button onClick={() => void c.run()} title="Ctrl/⌘ + Enter">
        {s.transport.status === 'playing' ? 'Update' : 'Play'}
      </button>
      <button onClick={() => c.setPerform(null)} title="Esc" data-testid="perform-exit">
        Thoát
      </button>
    </div>
  )
}
