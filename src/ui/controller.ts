import { EditorView } from '@codemirror/view'
import { EditorSelection } from '@codemirror/state'
import { Transport, type TransportState } from '../audio/transport'
import { AudioGraph, type SampleRef } from '../audio/graph'
import { type Mixer, cloneMixerMap, defaultMixer, emptyMixerMap, getMixer } from '../audio/mixer'
import { checkWav } from '../audio/samples'
import { CompileClient } from '../language/client'
import type { CompileResult, Diagnostic, SourceKind } from '../language/types'
import { defaultPreset } from '../music/presets'
import { createEditorState, setLineNumbers } from '../editor/setup'
import { setPlaying, type PlayingMark } from '../editor/playing'
import { dropRevisions, mapSpan, registerRevision, revisionField } from '../editor/revmap'
import { getSpiral, type SpiralInfo } from '../editor/spiral'
import { QuotaError, Repository, newId } from '../project/repository'
import { DEFAULT_BPM, DEFAULT_SETTINGS, MAX_BPM, MIN_BPM, type FileLink, type ProjectV1, type SampleRecord, type Settings } from '../project/types'
import { canOpenPicker, canSaveInPlace, downloadText, loopFileName, normalizeText, pickOpenHandle, pickSaveHandle, writeHandle } from '../project/files'
import { FIRST_LOOP, STUDIO_LOOP } from './examples'

export type TrackInfo = {
  name: string
  kind: SourceKind
  /** Preset do code (.sound) ghi đè. */
  codeSound: string | null
  defaultPreset: string
  spiral: boolean
}

export type SaveState = 'saved' | 'saving' | 'unsaved' | 'error'
export type PerformMode = null | 'full' | 'portrait'

export type AppState = {
  ready: boolean
  project: Omit<ProjectV1, 'draft' | 'lastGood'>
  transport: TransportState
  diagnostics: readonly Diagnostic[]
  /** Lỗi của lần Play/Update gần nhất (nếu có). */
  runError: boolean
  tracks: readonly TrackInfo[]
  dirty: boolean
  saveState: SaveState
  perform: PerformMode
  performZoom: number
  settings: Settings
  samples: Readonly<Record<string, { name: string }>>
  notice: string | null
  projects: readonly { id: string; title: string; updatedAt: number }[]
  /** File .loop gắn với project (null nếu chưa lưu ra file lần nào). */
  file: { name: string; inPlace: boolean } | null
  /** Code khác nội dung lần lưu file gần nhất. */
  fileDirty: boolean
}

const EMPTY_PROJECT: AppState['project'] = {
  schema: 1,
  id: '',
  title: 'First loop',
  bpm: DEFAULT_BPM,
  mixer: emptyMixerMap(),
  updatedAt: 0,
}

type Listener = () => void

export type DebugStats = {
  lateEvents: number
  maxActiveVoices: number
  activeVoices: number
  liveSources: number
  liveVoices: number
  buses: number
  visualQueue: number
  cachedCycles: number
  trackedIds: number
  stolenVoices: number
  lastSampleVoice: { track: string; midi: number; rate: number } | null
  ctxState: string | null
  sampleRate: number | null
  baseLatency: number | null
  outputLatency: number | null
}

/** Bộ điều khiển ứng dụng: nối transport, editor, IndexedDB và vòng vẽ. React chỉ đọc state thao tác. */
export class AppController {
  private st: AppState
  private readonly listeners = new Set<Listener>()
  readonly compiler = new CompileClient()
  readonly transport: Transport<AudioContext>
  view: EditorView | null = null
  private repo: Repository | null = null
  private draft = ''
  private lastGood = ''
  private saveTimer: ReturnType<typeof setTimeout> | null = null
  private raf = 0
  private lastMarkKey = ''
  private readonly onsetTimes = new Map<string, number>()
  private readonly meterEls = new Map<string, HTMLElement>()
  private posEl: HTMLElement | null = null
  private readonly meterScratch = new Float32Array(512)
  private readonly sampleBuffers = new Map<string, AudioBuffer>()
  private reducedMotion = false
  private lastLintTracks: readonly TrackInfo[] = []
  private fileLink: FileLink | null = null
  /** Chẩn đoán T14: độ lệch (giây) giữa frame đầu tiên mark sáng và mốc audio ước tính. */
  syncLog: number[] | null = null
  /** UI đăng ký: mở input file khi browser không có showOpenFilePicker. */
  onOpenFallback: (() => void) | null = null

  constructor() {
    this.st = {
      ready: false,
      project: EMPTY_PROJECT,
      transport: {
        status: 'stopped',
        pending: null,
        playingRevision: null,
        playingSource: null,
        bpm: DEFAULT_BPM,
        needsResume: false,
        loading: null,
        warning: null,
      },
      diagnostics: [],
      runError: false,
      tracks: [],
      dirty: false,
      saveState: 'saved',
      perform: null,
      performZoom: 1,
      settings: DEFAULT_SETTINGS,
      samples: {},
      notice: null,
      projects: [],
      file: null,
      fileDirty: false,
    }
    this.transport = new Transport<AudioContext>({
      createContext: () => new AudioContext({ latencyHint: 'interactive' }),
      createGraph: (ctx, hooks) => new AudioGraph(ctx, hooks),
      compile: this.compiler.compile,
      decodeSample: (ctx, id) => this.decodeSample(ctx, id),
      getMixer: () => this.st.project.mixer,
    })
    this.transport.subscribe((t) => {
      this.set({ transport: t, dirty: this.computeDirty(t) })
      this.pruneRevisions(t)
    })
    this.transport.onApplied = (source) => {
      // lastGood chỉ thay khi bản thực sự được áp dụng.
      this.lastGood = source
      this.scheduleSave()
    }
    this.transport.onRevision = (revision, source, aliasOf) => {
      this.view?.dispatch({ effects: registerRevision.of({ revision, source, aliasOf }) })
    }
    if (typeof window !== 'undefined') {
      const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)')
      this.reducedMotion = !!mq?.matches
      mq?.addEventListener?.('change', (e) => (this.reducedMotion = e.matches))
    }
  }

  // ---------- store ----------
  get state(): AppState {
    return this.st
  }
  subscribe = (fn: Listener) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  getSnapshot = () => this.st
  private set(patch: Partial<AppState>) {
    this.st = { ...this.st, ...patch }
    for (const l of this.listeners) l()
  }

  private computeDirty(t: TransportState = this.st.transport): boolean {
    if (t.status === 'stopped') return false
    return t.playingSource !== null && this.draft !== t.playingSource
  }

  // ---------- khởi động ----------
  async init(): Promise<void> {
    let project: ProjectV1 | null = null
    let settings = DEFAULT_SETTINGS
    try {
      this.repo = await Repository.open()
      settings = await this.repo.getSettings()
      if (settings.lastProjectId) project = await this.repo.getProject(settings.lastProjectId)
      if (!project) {
        const list = await this.repo.listProjects()
        project = list[0] ?? null
      }
    } catch {
      this.repo = null
      this.set({ saveState: 'unsaved', notice: 'Không mở được IndexedDB. Bài sẽ không được lưu, hãy tải .loop.' })
    }
    if (!project) project = this.newProjectRecord('First loop', FIRST_LOOP)
    await this.loadProject(project, settings)
    this.set({ ready: true })
  }

  private newProjectRecord(title: string, source: string): ProjectV1 {
    return {
      schema: 1,
      id: newId(),
      title,
      bpm: DEFAULT_BPM,
      draft: source,
      lastGood: source,
      mixer: emptyMixerMap(),
      updatedAt: Date.now(),
    }
  }

  private async loadProject(p: ProjectV1, settings: Settings = this.st.settings) {
    this.draft = p.draft
    this.lastGood = p.lastGood
    const { draft: _d, lastGood: _l, ...meta } = p
    void _d
    void _l
    const samples: Record<string, { name: string }> = Object.create(null)
    this.sampleBuffers.clear()
    if (this.repo) {
      try {
        for (const s of await this.repo.listSamples(p.id)) {
          const m = getMixer(p.mixer, s.track)
          if (m.sampleId === s.id) samples[s.track] = { name: s.name }
        }
      } catch {
        /* bỏ qua */
      }
    }
    let link: FileLink | null = null
    try {
      link = (await this.repo?.getFileLink(p.id)) ?? null
    } catch {
      link = null
    }
    this.fileLink = link
    this.set({
      file: link ? { name: link.name, inPlace: !!link.handle } : null,
      fileDirty: link ? link.savedText !== p.draft : false,
      project: { ...meta, mixer: cloneMixerMap(p.mixer) },
      settings: { ...settings, lastProjectId: p.id },
      samples,
      diagnostics: [],
      runError: false,
      dirty: false,
    })
    if (this.view) {
      this.view.setState(this.makeState(p.draft))
      setLineNumbers(this.view, settings.lineNumbers)
    }
    await this.saveNow()
    await this.refreshProjects()
  }

  private makeState(doc: string) {
    return createEditorState(doc, {
      run: () => void this.run(),
      save: () => void this.saveFile(),
      saveAs: () => void this.saveFileAs(),
      open: () => this.openFileOrFallback(),
      escape: () => (this.st.perform ? this.setPerform(null) : this.stop()),
      onDocChanged: (d) => this.onDocChanged(d),
      compile: this.compiler.compile,
      onLint: (src, r) => this.onLint(src, r),
      getBpm: () => this.st.project.bpm,
      lineNumbers: this.st.settings.lineNumbers,
    })
  }

  /** Gắn editor vào DOM. */
  mountEditor(parent: HTMLElement): () => void {
    const view = new EditorView({ state: this.makeState(this.draft), parent })
    this.view = view
    this.startLoop()
    return () => {
      cancelAnimationFrame(this.raf)
      view.destroy()
      if (this.view === view) this.view = null
    }
  }

  // ---------- văn bản và lint ----------
  private onDocChanged(doc: string) {
    this.draft = doc
    const dirty = this.computeDirty()
    if (dirty !== this.st.dirty) this.set({ dirty })
    const fileDirty = this.fileLink ? this.fileLink.savedText !== doc : false
    if (fileDirty !== this.st.fileDirty) this.set({ fileDirty })
    this.scheduleSave()
  }

  private tracksOf(result: CompileResult): TrackInfo[] | null {
    if (!result.program) return null
    return result.program.tracks.map((t) => ({
      name: t.name,
      kind: t.kind,
      codeSound: t.sound,
      defaultPreset: defaultPreset(t.name, t.kind),
      spiral: !!t.spiral,
    }))
  }

  private onLint(_source: string, result: CompileResult) {
    const tracks = this.tracksOf(result)
    if (tracks) this.lastLintTracks = tracks
    this.set({
      diagnostics: result.diagnostics,
      tracks: tracks ?? this.st.tracks,
      runError: result.diagnostics.length ? this.st.runError : false,
    })
  }

  /** Play hoặc Update toàn văn bản. */
  async run(): Promise<void> {
    const source = this.view?.state.doc.toString() ?? this.draft
    const r = await this.transport.run(source, this.st.project.bpm)
    if (r.ok === false) {
      this.set({ diagnostics: r.diagnostics, runError: true })
    } else if (r.ok === true) {
      this.set({ runError: false })
      if (this.st.tracks.length === 0 && this.lastLintTracks.length === 0) {
        const res = await this.compiler.compile(source, 0)
        const tr = this.tracksOf(res)
        if (tr) this.set({ tracks: tr })
      }
    }
  }

  stop() {
    this.transport.stop()
    this.clearVisuals()
  }

  panic() {
    this.transport.panic()
    this.clearVisuals()
  }

  async resumeAudio() {
    await this.transport.resume()
  }

  private clearVisuals() {
    this.lastMarkKey = ''
    this.onsetTimes.clear()
    this.view?.dispatch({ effects: setPlaying.of([]) })
    if (this.view) getSpiral(this.view)?.setInfos([])
    if (this.posEl) this.posEl.textContent = '–.–'
    for (const el of this.meterEls.values()) el.style.transform = 'scaleX(0)'
  }

  private pruneRevisions(t: TransportState) {
    const view = this.view
    if (!view) return
    const keep = [t.playingRevision, t.pending?.revision].filter((x): x is number => x !== null && x !== undefined)
    const have = [...view.state.field(revisionField).keys()]
    // Giữ revision đang biên dịch (lớn hơn mọi revision đã biết).
    const maxKeep = Math.max(-1, ...keep)
    const drop = have.filter((r) => !keep.includes(r) && r < maxKeep)
    if (drop.length && t.status !== 'preparing') {
      view.dispatch({ effects: dropRevisions.of({ keep: have.filter((r) => !drop.includes(r)) }) })
    }
  }

  restorePlaying() {
    const src = this.st.transport.playingSource ?? this.lastGood
    const v = this.view
    if (!v) return
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: src } })
  }

  goTo(d: Diagnostic) {
    const v = this.view
    if (!v) return
    const pos = Math.min(d.span.from, v.state.doc.length)
    v.dispatch({ selection: EditorSelection.cursor(pos), scrollIntoView: true })
    v.focus()
  }

  // ---------- BPM, mixer ----------
  setBpm(raw: number) {
    if (!Number.isFinite(raw)) return
    const bpm = Math.round(Math.min(MAX_BPM, Math.max(MIN_BPM, raw)))
    if (bpm === this.st.project.bpm) return
    this.set({ project: { ...this.st.project, bpm } })
    this.transport.setBpm(bpm)
    this.scheduleSave()
  }

  setTitle(title: string) {
    const t = title.trim() || 'Untitled'
    this.set({ project: { ...this.st.project, title: t } })
    this.scheduleSave()
  }

  updateMixer(track: string, patch: Partial<Mixer>) {
    const mixer = cloneMixerMap(this.st.project.mixer)
    mixer[track] = { ...getMixer(mixer, track), ...patch }
    this.set({ project: { ...this.st.project, mixer } })
    this.transport.applyMixer()
    this.scheduleSave()
  }

  preview(track: TrackInfo, preset: string) {
    const ctx = this.ensurePreviewCtx()
    const g = this.transport.graph instanceof AudioGraph ? this.transport.graph : this.previewGraph(ctx)
    g.preview(preset)
    void track
  }

  private previewCtx: AudioContext | null = null
  private previewG: AudioGraph | null = null
  private ensurePreviewCtx(): AudioContext {
    const ctx = this.transport.ctx ?? (this.previewCtx ??= new AudioContext())
    if (ctx.state !== 'running') void ctx.resume()
    return ctx
  }
  private previewGraph(ctx: AudioContext): AudioGraph {
    if (!this.previewG || this.previewG.ctx !== ctx) {
      this.previewG = new AudioGraph(ctx, { getMixer: emptyMixerMap, getTracks: () => [], getSample: () => null })
    }
    return this.previewG
  }

  // ---------- mẫu người dùng ----------
  private async decodeSample(ctx: BaseAudioContext, sampleId: string): Promise<AudioBuffer> {
    const cached = this.sampleBuffers.get(sampleId)
    if (cached) return cached
    if (!this.repo) throw new Error('không có kho')
    const rec = await this.repo.getSample(sampleId)
    if (!rec) throw new Error('thiếu mẫu')
    const buf = await ctx.decodeAudioData(await rec.blob.arrayBuffer())
    this.sampleBuffers.set(sampleId, buf)
    return buf
  }

  /** Import WAV: kiểm tra, decode và nghe thử trước khi thay mẫu cũ. File lỗi không thay mẫu cũ. */
  async importSample(track: string, file: File): Promise<{ ok: boolean; message: string }> {
    const fail = (m: string) => {
      const message = `E06 Không đọc được mẫu của ${track}: ${m}. Chọn WAV khác hoặc dùng preset`
      this.set({ notice: message })
      return { ok: false, message }
    }
    let bytes: ArrayBuffer
    try {
      bytes = await file.arrayBuffer()
    } catch {
      return fail('không đọc được file')
    }
    const check = checkWav(bytes)
    if (!check.ok) return fail(check.reason)
    const ctx = this.ensurePreviewCtx()
    let buffer: AudioBuffer
    try {
      buffer = await ctx.decodeAudioData(bytes.slice(0))
    } catch {
      return fail('decode thất bại')
    }
    const rootMidi = getMixer(this.st.project.mixer, track).rootMidi ?? 60
    // Nghe thử trước khi thay.
    const g = this.transport.graph instanceof AudioGraph ? this.transport.graph : this.previewGraph(ctx)
    g.preview('vocal', { sample: { buffer, rootMidi }, midi: rootMidi })
    const rec: SampleRecord = {
      id: newId(),
      projectId: this.st.project.id,
      track,
      name: file.name,
      blob: new Blob([bytes], { type: file.type || 'audio/wav' }),
      mime: file.type || 'audio/wav',
      rootMidi,
      createdAt: Date.now(),
    }
    if (this.repo) {
      try {
        await this.repo.putSample(rec)
      } catch (e) {
        this.set({ saveState: e instanceof QuotaError ? 'unsaved' : 'error' })
      }
    }
    this.sampleBuffers.set(rec.id, buffer)
    const transportBuffer =
      this.transport.ctx && this.transport.ctx !== ctx ? await this.transport.ctx.decodeAudioData(bytes.slice(0)) : buffer
    const ref: SampleRef = { buffer: transportBuffer, rootMidi }
    const B = this.transport.setSample(track, rec.id, ref)
    this.updateMixer(track, { sampleId: rec.id, rootMidi })
    this.set({
      samples: { ...this.st.samples, [track]: { name: file.name } },
      notice: B !== null ? `Mẫu mới của ${track} áp dụng ở ô ${B + 1}` : `Đã nạp mẫu ${file.name} cho ${track}`,
    })
    return { ok: true, message: 'ok' }
  }

  setSampleRoot(track: string, rootMidi: number) {
    const m = getMixer(this.st.project.mixer, track)
    this.updateMixer(track, { rootMidi })
    if (m.sampleId) {
      const buf = this.sampleBuffers.get(m.sampleId)
      if (buf) this.transport.setSample(track, m.sampleId, { buffer: buf, rootMidi })
    }
  }

  usePreset(track: string) {
    const { sampleId: _s, ...rest } = getMixer(this.st.project.mixer, track)
    void _s
    const mixer = cloneMixerMap(this.st.project.mixer)
    mixer[track] = rest
    const samples = { ...this.st.samples }
    delete samples[track]
    this.transport.setSample(track, null, null)
    this.set({ project: { ...this.st.project, mixer }, samples, notice: null })
    this.scheduleSave()
  }

  dismissNotice() {
    this.set({ notice: null })
  }

  // ---------- perform ----------
  setPerform(mode: PerformMode) {
    this.set({ perform: mode })
    requestAnimationFrame(() => this.view?.requestMeasure())
  }
  togglePerform() {
    this.setPerform(this.st.perform ? null : 'portrait')
  }
  zoomPerform(delta: number) {
    const z = Math.round(Math.min(2, Math.max(0.6, this.st.performZoom + delta)) * 100) / 100
    this.set({ performZoom: z })
  }

  setLineNumbers(on: boolean) {
    const settings = { ...this.st.settings, lineNumbers: on }
    this.set({ settings })
    if (this.view) setLineNumbers(this.view, on)
    void this.repo?.putSettings(settings).catch(() => {})
  }

  // ---------- lưu trữ ----------
  private scheduleSave() {
    if (this.saveTimer) clearTimeout(this.saveTimer)
    if (this.st.saveState !== 'unsaved') this.set({ saveState: 'saving' })
    this.saveTimer = setTimeout(() => void this.saveNow(), 500)
  }

  private snapshotProject(): ProjectV1 {
    return { ...this.st.project, draft: this.draft, lastGood: this.lastGood, updatedAt: Date.now() }
  }

  async saveNow(): Promise<void> {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer)
      this.saveTimer = null
    }
    if (!this.repo) {
      this.set({ saveState: 'unsaved' })
      return
    }
    try {
      const p = this.snapshotProject()
      await this.repo.putProject(p)
      await this.repo.putSettings({ ...this.st.settings, lastProjectId: p.id })
      this.set({ saveState: 'saved' })
    } catch (e) {
      this.set({ saveState: e instanceof QuotaError ? 'unsaved' : 'error' })
    }
  }

  async refreshProjects() {
    if (!this.repo) return
    try {
      const list = await this.repo.listProjects()
      this.set({ projects: list.map((p) => ({ id: p.id, title: p.title, updatedAt: p.updatedAt })) })
    } catch {
      /* bỏ qua */
    }
  }

  private async switchTo(p: ProjectV1) {
    await this.saveNow() // flush khi đổi project
    this.stop()
    await this.loadProject(p)
  }

  async newProject(source = FIRST_LOOP, title = 'Untitled') {
    await this.switchTo(this.newProjectRecord(title, source))
  }

  async openStudioDemo() {
    await this.newProject(STUDIO_LOOP, 'Studio demo')
  }

  async openProject(id: string) {
    if (!this.repo || id === this.st.project.id) return
    const p = await this.repo.getProject(id)
    if (p) await this.switchTo(p)
  }

  /** Import .loop mở thành project mới, không ghi đè bài hiện tại. */
  async importLoop(file: File, handle?: FileSystemFileHandle) {
    const text = normalizeText(await file.text())
    const title = file.name.replace(/\.loop$/i, '') || 'Imported'
    await this.newProject(text, title)
    await this.linkFile({ projectId: this.st.project.id, name: file.name, savedText: text, ...(handle ? { handle } : {}) })
  }

  private async linkFile(link: FileLink) {
    this.fileLink = link
    this.set({ file: { name: link.name, inPlace: !!link.handle }, fileDirty: link.savedText !== this.draft })
    try {
      await this.repo?.putFileLink(link)
    } catch {
      /* liên kết chỉ để tiện, lỗi lưu không chặn */
    }
  }

  /**
   * Mở file .loop. Có File System Access API: mở hộp thoại và nhớ file để Ctrl/⌘+S ghi đè.
   * Trả false nếu browser không hỗ trợ (UI dùng input file thay thế).
   */
  async openFile(): Promise<boolean> {
    if (!canOpenPicker()) return false
    try {
      const picked = await pickOpenHandle()
      if (picked) await this.importLoop(picked.file, picked.handle)
    } catch (e) {
      this.set({ notice: `Không mở được file: ${(e as Error).message}` })
    }
    return true
  }

  /** Mở file: hộp thoại hệ thống nếu có, không thì input file (gọi đồng bộ để giữ thao tác người dùng). */
  openFileOrFallback() {
    if (canOpenPicker()) void this.openFile()
    else this.onOpenFallback?.()
  }

  /** Ctrl/⌘+S: ghi đè file đang gắn; chưa có file thì hỏi chỗ lưu. */
  async saveFile(): Promise<void> {
    const link = this.fileLink
    if (link?.handle) {
      const text = this.draft
      try {
        await writeHandle(link.handle, text)
        await this.linkFile({ ...link, savedText: text })
        this.set({ notice: `Đã lưu ${link.name}` })
        return
      } catch (e) {
        if (!(e instanceof DOMException) || e.name !== 'NotAllowedError') {
          this.set({ notice: `Không ghi được ${link.name}: ${(e as Error).message}. Chọn chỗ lưu khác.` })
        }
      }
    }
    await this.saveFileAs()
  }

  /** Ctrl/⌘+Shift+S: chọn file mới. Browser không hỗ trợ ghi đè thì tải xuống. */
  async saveFileAs(): Promise<void> {
    const text = this.draft
    const suggested = this.fileLink?.name ?? loopFileName(this.st.project.title)
    if (canSaveInPlace()) {
      try {
        const handle = await pickSaveHandle(suggested)
        if (!handle) return
        await writeHandle(handle, text)
        await this.linkFile({ projectId: this.st.project.id, name: handle.name, savedText: text, handle })
        this.set({ notice: `Đã lưu ${handle.name} — file chỉ chứa code, không kèm sample và mixer.` })
        return
      } catch (e) {
        this.set({ notice: `Không lưu được file: ${(e as Error).message}. Đã chuyển sang tải xuống.` })
      }
    }
    downloadText(suggested, text)
    await this.linkFile({ projectId: this.st.project.id, name: suggested, savedText: text })
    this.set({ notice: `Đã tải xuống ${suggested} — file chỉ chứa code, không kèm sample và mixer.` })
  }

  /** Export .loop: luôn tải xuống một bản, không đổi file đang gắn. */
  exportLoop() {
    downloadText(loopFileName(this.st.project.title), this.draft)
    this.set({ notice: 'Đã tải .loop — file chỉ chứa code, không kèm sample và mixer.' })
  }

  async deleteCurrentProject() {
    if (!this.repo) return
    const id = this.st.project.id
    this.stop()
    await this.repo.deleteProject(id)
    const rest = (await this.repo.listProjects()).filter((p) => p.id !== id)
    await this.loadProject(rest[0] ?? this.newProjectRecord('First loop', FIRST_LOOP))
  }

  // ---------- vòng vẽ ----------
  registerMeter(track: string, el: HTMLElement | null) {
    if (el) this.meterEls.set(track, el)
    else this.meterEls.delete(track)
  }
  registerPosition(el: HTMLElement | null) {
    this.posEl = el
  }

  private startLoop() {
    const frame = () => {
      this.raf = requestAnimationFrame(frame)
      this.drawFrame()
    }
    this.raf = requestAnimationFrame(frame)
  }

  /** Mỗi frame: tính thời gian đang nghe, chọn event đang sáng, chỉ dispatch khi tập mark đổi. */
  private drawFrame() {
    const view = this.view
    if (!view) return
    const t = this.transport
    if (t.snapshot.status !== 'playing') return
    const heard = t.heardTime(this.st.settings.visualOffsetMs)
    const pos = t.position(heard)
    if (this.posEl && pos) this.posEl.textContent = `${pos.cycle + 1}.${pos.beat + 1}`
    const active = t.activeEvents(heard)
    const marks: PlayingMark[] = []
    for (const ev of active) {
      if (!this.onsetTimes.has(ev.id)) {
        this.onsetTimes.set(ev.id, ev.atSec)
        this.syncLog?.push(heard - ev.atSec)
      }
      for (const span of ev.spans) {
        const m = mapSpan(view.state, ev.revision, span)
        if (m) marks.push({ ...m, track: ev.track })
      }
    }
    if (this.onsetTimes.size > 512) {
      for (const [k, v] of this.onsetTimes) if (v < heard - 2) this.onsetTimes.delete(k)
    }
    const key = marks.map((m) => `${m.from}-${m.to}-${m.track}`).sort().join(',')
    if (key !== this.lastMarkKey) {
      this.lastMarkKey = key
      view.dispatch({ effects: setPlaying.of(marks) })
    }
    // Spiral.
    const sched = t.scheduler
    const spiral = getSpiral(view)
    if (sched && spiral) {
      const infos: SpiralInfo[] = []
      const rev = sched.currentProgram.revision
      for (const tr of sched.currentProgram.tracks) {
        if (!tr.spiral) continue
        const m = mapSpan(view.state, rev, tr.nameSpan)
        if (!m) continue
        let since = Infinity
        for (const ev of active) if (ev.track === tr.name) since = Math.min(since, heard - ev.atSec)
        infos.push({ track: tr.name, pos: m.from, place: tr.spiral.place, phase: pos ? pos.phase : 0, sinceOnset: since })
      }
      spiral.setInfos(infos)
      spiral.draw(this.reducedMotion)
    }
    // Meter.
    const g = t.graph
    if (g instanceof AudioGraph) {
      for (const [track, el] of this.meterEls) {
        const rms = g.meter(track, this.meterScratch)
        const db = rms > 0 ? 20 * Math.log10(rms) : -100
        const w = Math.max(0, Math.min(1, (db + 60) / 60))
        el.style.transform = `scaleX(${w.toFixed(3)})`
      }
    }
  }

  // ---------- debug / kiểm thử ----------
  debugStats(): DebugStats {
    const g = this.transport.graph instanceof AudioGraph ? this.transport.graph : null
    const s = this.transport.scheduler?.stats()
    return {
      lateEvents: s?.lateEvents ?? 0,
      maxActiveVoices: g?.maxActiveVoices ?? 0,
      activeVoices: g?.activeVoiceCount() ?? 0,
      liveSources: g?.liveSources ?? 0,
      liveVoices: g?.liveVoiceCount() ?? 0,
      buses: g?.busCount() ?? 0,
      visualQueue: this.transport.visualQueueSize(),
      cachedCycles: s?.cachedCycles ?? 0,
      trackedIds: s?.trackedIds ?? 0,
      stolenVoices: g?.stolenVoices ?? 0,
      lastSampleVoice: g?.lastSampleVoice ?? null,
      ctxState: this.transport.ctx?.state ?? null,
      sampleRate: this.transport.ctx?.sampleRate ?? null,
      baseLatency: this.transport.ctx?.baseLatency ?? null,
      outputLatency: this.transport.ctx?.outputLatency ?? null,
    }
  }

  mixerFor(track: string): Mixer {
    return getMixer(this.st.project.mixer, track) ?? defaultMixer()
  }

  get draftText() {
    return this.draft
  }
}
