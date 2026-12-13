import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { Repository } from '../../src/project/repository'
import { migrateProject } from '../../src/project/migration'
import { checkWav, encodeWav16 } from '../../src/audio/samples'
import type { ProjectV1 } from '../../src/project/types'
import { emptyMixerMap } from '../../src/audio/mixer'

const proj = (id: string, over: Partial<ProjectV1> = {}): ProjectV1 => ({
  schema: 1,
  id,
  title: 'First loop',
  bpm: 108,
  draft: 'a = note("c4")',
  lastGood: 'a = note("c4")',
  mixer: emptyMixerMap(),
  updatedAt: 1,
  ...over,
})

describe('IndexedDB repository', () => {
  it('lưu/đọc project, settings, sample; xóa project dọn sample', async () => {
    const repo = await Repository.open(new IDBFactory())
    const mixer = emptyMixerMap()
    mixer.chop = { mute: false, solo: false, db: -12, pan: 0, sampleId: 's1', rootMidi: 60 }
    await repo.putProject(proj('p1', { mixer }))
    await repo.putProject(proj('p2', { updatedAt: 5, title: 'Studio' }))
    expect((await repo.listProjects()).map((p) => p.id)).toEqual(['p2', 'p1'])
    const p1 = (await repo.getProject('p1'))!
    expect(p1.mixer.chop.sampleId).toBe('s1')
    expect(Object.getPrototypeOf(p1.mixer)).toBeNull()
    const blob = new Blob([encodeWav16([new Float32Array(100)], 44100)], { type: 'audio/wav' })
    await repo.putSample({ id: 's1', projectId: 'p1', track: 'chop', name: 'v.wav', blob, mime: 'audio/wav', rootMidi: 60, createdAt: 1 })
    expect((await repo.listSamples('p1')).map((s) => s.id)).toEqual(['s1'])
    await repo.putSettings({ lastProjectId: 'p1', theme: 'dark', visualOffsetMs: 0, lineNumbers: true })
    expect((await repo.getSettings()).lastProjectId).toBe('p1')
    await repo.deleteProject('p1')
    expect(await repo.getProject('p1')).toBeNull()
    expect(await repo.getSample('s1')).toBeNull()
    expect((await repo.listProjects()).map((p) => p.id)).toEqual(['p2'])
  })
  it('migration chuẩn hóa bản ghi hỏng, tên track là dữ liệu', () => {
    expect(migrateProject(null)).toBeNull()
    expect(migrateProject({ id: 'x', schema: 2 })).toBeNull()
    const p = migrateProject({ id: 'x', bpm: 999, draft: 'a', mixer: { ['__proto__']: { db: 50 }, ok: { mute: true } } })!
    expect(p.bpm).toBe(240)
    expect(p.lastGood).toBe('a')
    expect(p.mixer.ok.mute).toBe(true)
    expect(Object.getPrototypeOf(p.mixer)).toBeNull()
  })
})

describe('T10 — kiểm tra WAV', () => {
  it('nhận PCM16 mono/stereo ≤ 20 s', () => {
    const r = checkWav(encodeWav16([new Float32Array(44100), new Float32Array(44100)], 44100))
    expect(r.ok && r.info).toMatchObject({ channels: 2, sampleRate: 44100, duration: 1 })
  })
  it('từ chối file lỗi, không phải PCM16, quá dài, quá lớn', () => {
    expect(checkWav(new TextEncoder().encode('not a wav file at all, definitely not').buffer as ArrayBuffer).ok).toBe(false)
    const w = encodeWav16([new Float32Array(10)], 8000)
    new DataView(w).setUint16(34, 24, true)
    expect(checkWav(w)).toMatchObject({ ok: false })
    const long = encodeWav16([new Float32Array(8000 * 21)], 8000)
    expect(checkWav(long)).toMatchObject({ ok: false, reason: expect.stringContaining('20 s') })
    expect(checkWav(new ArrayBuffer(11 * 1024 * 1024))).toMatchObject({ ok: false, reason: 'File lớn hơn 10 MB' })
  })
})
