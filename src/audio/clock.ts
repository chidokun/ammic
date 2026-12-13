/** Bản đồ tempo thuần: mỗi đoạn có anchor (c0, t0, bpm). T(c) = t0 + (c − c0) × 240/bpm. */
export type Anchor = { readonly c0: number; readonly t0: number; readonly bpm: number }

export const cycleSeconds = (bpm: number) => 240 / bpm

export class TempoMap {
  private anchors: Anchor[]

  constructor(c0: number, t0: number, bpm: number) {
    this.anchors = [{ c0, t0, bpm }]
  }

  getAnchors(): readonly Anchor[] {
    return this.anchors
  }

  private anchorForCycle(c: number): Anchor {
    let a = this.anchors[0]
    for (const x of this.anchors) if (x.c0 <= c) a = x
    return a
  }

  private anchorForTime(t: number): Anchor {
    let a = this.anchors[0]
    for (const x of this.anchors) if (x.t0 <= t) a = x
    return a
  }

  /** Thời điểm bắt đầu ô c (có thể là số thực). Tính trực tiếp từ anchor nên không trôi tích lũy. */
  timeOfCycle(c: number): number {
    const a = this.anchorForCycle(Math.floor(c))
    return a.t0 + (c - a.c0) * cycleSeconds(a.bpm)
  }

  cycleDuration(c: number): number {
    return cycleSeconds(this.anchorForCycle(c).bpm)
  }

  bpmAt(c: number): number {
    return this.anchorForCycle(c).bpm
  }

  /** Vị trí (số ô thực) tại thời điểm t. */
  positionAt(t: number): number {
    const a = this.anchorForTime(t)
    return a.c0 + (t - a.t0) / cycleSeconds(a.bpm)
  }

  /** Ô nguyên chứa t. */
  cycleAt(t: number): number {
    const p = this.positionAt(t)
    // Chống sai số dấu phẩy động sát biên.
    const r = Math.round(p)
    if (Math.abs(p - r) < 1e-9) return r
    return Math.floor(p)
  }

  /** Neo tempo mới tại (B, T_cũ(B)). Xóa các anchor từ B trở đi. */
  setTempoAt(B: number, bpm: number): void {
    const t = this.timeOfCycle(B)
    this.anchors = this.anchors.filter((a) => a.c0 < B)
    this.anchors.push({ c0: B, t0: t, bpm })
  }

  removeAnchorsFrom(B: number): void {
    const keep = this.anchors.filter((a) => a.c0 < B)
    if (keep.length) this.anchors = keep
  }

  /** Đặt lại toàn bộ với anchor mới (Resume sau khi bị khóa âm). */
  reset(c0: number, t0: number, bpm: number): void {
    this.anchors = [{ c0, t0, bpm }]
  }
}
