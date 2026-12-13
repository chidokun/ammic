/**
 * Lưu/mở file .loop trên máy người dùng. Dùng File System Access API khi browser hỗ trợ
 * (Chromium): Ctrl/⌘+S ghi đè đúng file đã chọn. Browser khác: tải xuống file mới.
 * Nội dung chỉ là code UTF-8, không kèm sample và mixer. Không gửi đi đâu.
 */

type PermissionMode = { mode: 'read' | 'readwrite' }
type HandleWithPermission = FileSystemFileHandle & {
  queryPermission?: (d: PermissionMode) => Promise<PermissionState>
  requestPermission?: (d: PermissionMode) => Promise<PermissionState>
}
type PickerType = { description: string; accept: Record<string, string[]> }
type FsWindow = Window & {
  showSaveFilePicker?: (o: { suggestedName?: string; types?: PickerType[]; id?: string }) => Promise<FileSystemFileHandle>
  showOpenFilePicker?: (o: { types?: PickerType[]; multiple?: boolean; id?: string }) => Promise<FileSystemFileHandle[]>
}

const TYPES: PickerType[] = [{ description: 'Ammic loop', accept: { 'text/plain': ['.loop'] } }]

export const canSaveInPlace = () => typeof window !== 'undefined' && typeof (window as FsWindow).showSaveFilePicker === 'function'
export const canOpenPicker = () => typeof window !== 'undefined' && typeof (window as FsWindow).showOpenFilePicker === 'function'

/** Tên file an toàn, luôn có đuôi .loop. */
export function loopFileName(title: string): string {
  const base = title.replace(/\.loop$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').trim() || 'ammic'
  return `${base}.loop`
}

/** Chuẩn hóa xuống dòng về LF. */
export const normalizeText = (t: string) => t.replace(/\r\n?/g, '\n')

const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError'

/** Hộp thoại "Lưu thành". Trả null nếu người dùng hủy. */
export async function pickSaveHandle(suggestedName: string): Promise<FileSystemFileHandle | null> {
  try {
    return await (window as FsWindow).showSaveFilePicker!({ suggestedName, types: TYPES, id: 'ammic-loop' })
  } catch (e) {
    if (isAbort(e)) return null
    throw e
  }
}

/** Hộp thoại mở file. Trả null nếu người dùng hủy. */
export async function pickOpenHandle(): Promise<{ handle: FileSystemFileHandle; file: File } | null> {
  try {
    const [handle] = await (window as FsWindow).showOpenFilePicker!({ types: TYPES, multiple: false, id: 'ammic-loop' })
    if (!handle) return null
    return { handle, file: await handle.getFile() }
  } catch (e) {
    if (isAbort(e)) return null
    throw e
  }
}

/** Ghi đè nội dung file; xin quyền ghi nếu cần (phải gọi trong thao tác người dùng). */
export async function writeHandle(handle: FileSystemFileHandle, text: string): Promise<void> {
  const h = handle as HandleWithPermission
  if (h.queryPermission && (await h.queryPermission({ mode: 'readwrite' })) !== 'granted') {
    if (!h.requestPermission || (await h.requestPermission({ mode: 'readwrite' })) !== 'granted') {
      throw new DOMException('Không có quyền ghi file', 'NotAllowedError')
    }
  }
  const w = await handle.createWritable()
  await w.write(text)
  await w.close()
}

/** Tải xuống file văn bản UTF-8 (fallback khi không ghi đè được). */
export function downloadText(name: string, text: string): void {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
