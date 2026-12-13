import { EditorView, ViewPlugin, type PluginValue, type ViewUpdate } from '@codemirror/view'
import { trackColor, withAlpha } from './colors'

export type SpiralInfo = {
  track: string
  /** Vị trí đầu câu gán trong tài liệu hiện tại. */
  pos: number
  place: 'behind' | 'front'
  /** Pha trong ô, 0…1. */
  phase: number
  /** Giây kể từ onset gần nhất của track (Infinity nếu chưa có). */
  sinceOnset: number
}

type Geo = { x: number; y: number; size: number } | null

const BASE = 72

/**
 * Spiral là Canvas trong layer riêng, pointer-events none, neo theo tọa độ document trong vùng cuộn.
 * Visual không quyết định khi phát âm.
 */
class SpiralLayer implements PluginValue {
  private infos: SpiralInfo[] = []
  private readonly geo = new Map<string, Geo>()
  private readonly canvases = new Map<string, HTMLCanvasElement>()
  private dirty = true

  constructor(private readonly view: EditorView) {}

  update(u: ViewUpdate) {
    if (u.docChanged || u.geometryChanged || u.viewportChanged) this.dirty = true
  }

  setInfos(infos: SpiralInfo[]) {
    const keyA = this.infos.map((i) => `${i.track}:${i.pos}:${i.place}`).join('|')
    const keyB = infos.map((i) => `${i.track}:${i.pos}:${i.place}`).join('|')
    if (keyA !== keyB) this.dirty = true
    this.infos = infos
    const live = new Set(infos.map((i) => i.track))
    for (const [k, c] of this.canvases) {
      if (!live.has(k)) {
        c.remove()
        this.canvases.delete(k)
      }
    }
  }

  private canvasFor(track: string): HTMLCanvasElement {
    let c = this.canvases.get(track)
    if (!c) {
      c = document.createElement('canvas')
      c.className = 'cm-spiral-layer'
      c.setAttribute('aria-hidden', 'true')
      c.dataset.track = track
      this.view.scrollDOM.appendChild(c)
      this.canvases.set(track, c)
    }
    return c
  }

  private measure() {
    const v = this.view
    const scroller = v.scrollDOM
    const sRect = scroller.getBoundingClientRect()
    const font = parseFloat(getComputedStyle(v.contentDOM).fontSize) || 16
    const size0 = (BASE * font) / 16
    this.geo.clear()
    for (const info of this.infos) {
      if (info.pos > v.state.doc.length) continue
      const line = v.state.doc.lineAt(info.pos)
      const start = v.coordsAtPos(line.from)
      const end = v.coordsAtPos(line.to, -1)
      if (!start || !end) {
        this.geo.set(info.track, null)
        continue
      }
      const right = scroller.clientWidth - 8 + scroller.scrollLeft
      // Gần mép phải dòng đầu; thu nhỏ nếu che chữ.
      const textRight = end.right - sRect.left + scroller.scrollLeft
      const room = right - textRight - 6
      let size = size0
      if (room < size) size = Math.max(size0 * 0.5, room)
      const lineMid = (start.top + start.bottom) / 2 - sRect.top + scroller.scrollTop
      this.geo.set(info.track, { x: right - size / 2, y: lineMid + size * 0.2, size })
    }
    this.dirty = false
  }

  /** Vẽ một frame. Gọi từ vòng requestAnimationFrame chung. */
  draw(reducedMotion: boolean) {
    if (!this.infos.length) return
    if (this.dirty) this.measure()
    const dpr = window.devicePixelRatio || 1
    for (const info of this.infos) {
      const geo = this.geo.get(info.track)
      const c = this.canvasFor(info.track)
      if (!geo) {
        c.style.display = 'none'
        continue
      }
      const box = Math.ceil(geo.size + 8)
      if (c.width !== Math.round(box * dpr)) {
        c.width = Math.round(box * dpr)
        c.height = Math.round(box * dpr)
        c.style.width = `${box}px`
        c.style.height = `${box}px`
      }
      c.style.display = 'block'
      c.style.left = `${geo.x - box / 2}px`
      c.style.top = `${geo.y - box / 2}px`
      c.style.zIndex = info.place === 'behind' ? '0' : '3'
      const g = c.getContext('2d')
      if (!g) continue
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      g.clearRect(0, 0, box, box)
      const cx = box / 2
      const cy = box / 2
      const color = trackColor(info.track)
      const flash = info.sinceOnset < 0.18 ? 1 - info.sinceOnset / 0.18 : 0
      const r0 = geo.size / 2
      c.style.opacity = String(info.place === 'behind' ? 0.45 : 0.9)
      g.lineWidth = Math.max(1, geo.size / 72)
      g.strokeStyle = 'rgba(170,170,170,0.8)'
      for (let k = 0; k < 3; k++) {
        g.beginPath()
        g.arc(cx, cy, r0 * (1 - k * 0.22), 0, Math.PI * 2)
        g.stroke()
      }
      // Cung sáng quét theo pha ô nhịp; reduced motion: vòng tĩnh, chỉ đổi độ sáng.
      const a0 = -Math.PI / 2
      g.lineCap = 'round'
      g.lineWidth = Math.max(2, geo.size / 16)
      g.strokeStyle = withAlpha(color, 0.6 + 0.4 * flash)
      g.shadowColor = color
      g.shadowBlur = 8 * flash
      g.beginPath()
      if (reducedMotion) g.arc(cx, cy, r0 * 0.78, 0, Math.PI * 2)
      else g.arc(cx, cy, r0 * 0.78, a0, a0 + Math.max(0.04, info.phase) * Math.PI * 2)
      g.stroke()
      g.shadowBlur = 0
    }
  }

  destroy() {
    for (const c of this.canvases.values()) c.remove()
    this.canvases.clear()
  }
}

export const spiralPlugin = ViewPlugin.fromClass(SpiralLayer)

export function getSpiral(view: EditorView): SpiralLayer | null {
  return view.plugin(spiralPlugin)
}

export const spiralTheme = EditorView.baseTheme({
  '.cm-scroller': { position: 'relative', zIndex: '0' },
  '.cm-spiral-layer': { position: 'absolute', pointerEvents: 'none' },
  '.cm-content': { position: 'relative', zIndex: '1' },
})
