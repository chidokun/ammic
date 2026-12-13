/** Kiểu dữ liệu dùng chung của ngôn ngữ Ammic. Thuần TypeScript, không DOM. */

export type Span = { readonly from: number; readonly to: number }

export type DiagCode = 'E01' | 'E02' | 'E03' | 'E04' | 'E05' | 'E06' | 'E07'

export type Diagnostic = {
  readonly code: DiagCode
  readonly message: string
  readonly span: Span
  /** Ví dụ sửa, hiển thị kèm thông báo. */
  readonly hint?: string
}

export type SourceKind = 'note' | 'chord' | 's'
export type Drum = 'bd' | 'sd' | 'hh' | 'oh' | 'cp'

export type AtomValue =
  | { readonly kind: 'note'; readonly midi: number }
  | { readonly kind: 'chord'; readonly name: string; readonly midi: readonly number[] }
  | { readonly kind: 'drum'; readonly drum: Drum }
  | { readonly kind: 'x' }

export type PatNode =
  | { readonly type: 'atom'; readonly text: string; readonly span: Span; readonly value: AtomValue }
  | { readonly type: 'rest'; readonly span: Span }
  | { readonly type: 'seq'; readonly items: readonly PatItem[]; readonly span: Span }
  | { readonly type: 'alt'; readonly items: readonly PatItem[]; readonly span: Span }

export type PatItem = {
  readonly node: PatNode
  readonly weight: number
  readonly repeat: number
  /** Vùng của cả item, gồm @n hoặc *n. */
  readonly span: Span
}

export type SpiralPlace = 'behind' | 'front'

export type TrackDef = {
  readonly name: string
  readonly index: number
  readonly kind: SourceKind
  readonly nameSpan: Span
  /** Toàn bộ câu gán. */
  readonly span: Span
  readonly pattern: PatNode
  readonly struct: PatNode | null
  readonly voicing: boolean
  readonly spiral: { readonly place: SpiralPlace } | null
  readonly gain: number
  readonly pan: number
  /** Preset ghi đè bằng .sound(), null nếu không có. */
  readonly sound: string | null
  /** Ước lượng số onset tối đa mỗi ô. */
  readonly onsetEstimate: number
}

export type Program = {
  readonly revision: number
  readonly tracks: readonly TrackDef[]
}

export type CompileResult =
  | { readonly program: Program; readonly diagnostics: readonly Diagnostic[] }
  | { readonly program: null; readonly diagnostics: readonly Diagnostic[] }

export const LIMITS = {
  maxSourceBytes: 64 * 1024,
  maxTracks: 32,
  maxDepth: 8,
  maxWeight: 64,
  maxRepeat: 32,
  maxOnsetsPerTrack: 512,
  maxOnsetsTotal: 2048,
} as const

export const SOURCES: readonly SourceKind[] = ['note', 'chord', 's']
export const METHODS = ['voicing', 'struct', 'spiral', 'gain', 'pan', 'sound'] as const
export type MethodName = (typeof METHODS)[number]
export const DRUMS: readonly Drum[] = ['bd', 'sd', 'hh', 'oh', 'cp']
export const PRESETS = ['bell', 'keys', 'bass', 'pad', 'vocal', 'lead', 'guitar', 'kit'] as const
export type PresetName = (typeof PRESETS)[number]
