import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { loopFileName, normalizeText } from '../../src/project/files'
import { Repository } from '../../src/project/repository'
import { emptyMixerMap } from '../../src/audio/mixer'

describe('file .loop', () => {
  it('tên file an toàn, luôn có đuôi .loop', () => {
    expect(loopFileName('First loop')).toBe('First loop.loop')
    expect(loopFileName('a/b:c?')).toBe('a_b_c_.loop')
    expect(loopFileName('demo.loop')).toBe('demo.loop')
    expect(loopFileName('   ')).toBe('ammic.loop')
  })
  it('chuẩn hóa xuống dòng về LF', () => {
    expect(normalizeText('a\r\nb\rc\n')).toBe('a\nb\nc\n')
  })
  it('liên kết project ↔ file lưu trong IndexedDB và bị xóa cùng project', async () => {
    const repo = await Repository.open(new IDBFactory())
    await repo.putProject({ schema: 1, id: 'p', title: 't', bpm: 108, draft: 'x', lastGood: 'x', mixer: emptyMixerMap(), updatedAt: 1 })
    await repo.putFileLink({ projectId: 'p', name: 't.loop', savedText: 'x' })
    expect(await repo.getFileLink('p')).toEqual({ projectId: 'p', name: 't.loop', savedText: 'x' })
    // Handle không clone được → vẫn lưu tên và nội dung.
    await repo.putFileLink({ projectId: 'p', name: 't2.loop', savedText: 'y', handle: { kind: 'file', f: () => 1 } as unknown as FileSystemFileHandle })
    expect(await repo.getFileLink('p')).toEqual({ projectId: 'p', name: 't2.loop', savedText: 'y' })
    await repo.deleteProject('p')
    expect(await repo.getFileLink('p')).toBeNull()
  })
})
