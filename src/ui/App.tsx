import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import type { AppController } from './controller'
import { Header } from './Header'
import { MixerPanel } from './Mixer'
import { Footer } from './Footer'
import { PerformBar } from './PerformBar'

const isMod = (e: KeyboardEvent) => e.metaKey || e.ctrlKey

export function App({ controller: c }: { controller: AppController }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot)
  const host = useRef<HTMLDivElement>(null)
  const [drawer, setDrawer] = useState(false)

  useEffect(() => {
    if (!host.current) return
    return c.mountEditor(host.current)
  }, [c])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isMod(e) && e.key === '.') {
        // Panic luôn chạy.
        e.preventDefault()
        c.panic()
        return
      }
      if (isMod(e) && e.shiftKey && (e.key === 'P' || e.key === 'p')) {
        e.preventDefault()
        c.togglePerform()
        return
      }
      if (e.defaultPrevented) return
      const k = e.key.toLowerCase()
      if (isMod(e) && k === 's') {
        // Không để browser lưu cả trang web.
        e.preventDefault()
        void (e.shiftKey ? c.saveFileAs() : c.saveFile())
        return
      }
      if (isMod(e) && !e.shiftKey && k === 'o') {
        e.preventDefault()
        c.openFileOrFallback()
        return
      }
      if (isMod(e) && e.key === 'Enter') {
        e.preventDefault()
        void c.run()
        return
      }
      if (e.key === 'Escape' && !(e.target instanceof Element && e.target.closest('.cm-editor'))) {
        if (c.state.perform) c.setPerform(null)
        else c.stop()
      }
    }
    const onHide = () => {
      if (document.visibilityState === 'hidden') void c.saveNow()
    }
    window.addEventListener('keydown', onKey)
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', onHide)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', onHide)
    }
  }, [c])

  const cls = ['app', s.perform ? `perform perform-${s.perform}` : '', drawer ? 'drawer-open' : ''].join(' ')
  return (
    <div className={cls} style={{ '--perform-zoom': String(s.performZoom) } as CSSProperties} data-status={s.transport.status}>
      <Header c={c} s={s} onToggleMixer={() => setDrawer((d) => !d)} />
      <div className="body">
        <main className="stage" aria-label="Editor">
          <div className="frame">
            <div className="frame-top" />
            <div className="editor-host" ref={host} />
            <div className="frame-bottom" />
          </div>
        </main>
        <MixerPanel c={c} s={s} onClose={() => setDrawer(false)} />
      </div>
      <Footer c={c} s={s} />
      {s.perform && <PerformBar c={c} s={s} />}
    </div>
  )
}
