import { expect, test } from '@playwright/test'
import { docText, fresh, mod, setDoc } from './helpers'

/** Giả lập File System Access API (headless không mở được hộp thoại hệ thống). */
const fakeFs = () => {
  const w = window as any
  w.__fs = { saves: [] as { name: string; text: string }[], pickers: 0, suggested: [] as string[] }
  const handle = (name: string, initial = '') => {
    let content = initial
    return {
      kind: 'file',
      name,
      async getFile() {
        return new File([content], name, { type: 'text/plain' })
      },
      async createWritable() {
        let buf = ''
        return {
          async write(t: string) {
            buf += t
          },
          async close() {
            content = buf
            w.__fs.saves.push({ name, text: buf })
          },
        }
      },
    }
  }
  w.showSaveFilePicker = async (o: { suggestedName: string }) => {
    w.__fs.pickers++
    w.__fs.suggested.push(o.suggestedName)
    return handle(o.suggestedName)
  }
  w.showOpenFilePicker = async () => [handle('mo-tu-may.loop', 'drums = s("bd sd")\r\nbass = note("c2")\r\n')]
}

test.describe('Lưu script thành file', () => {
  test('Ctrl/⌘+S: lần đầu hỏi chỗ lưu, lần sau ghi đè đúng file; chấm vàng khi chưa lưu', async ({ page }) => {
    await page.addInitScript(fakeFs)
    await fresh(page)
    await expect(page.getByTestId('file')).toContainText('Lưu file')
    await page.locator('.cm-content').click()
    await page.keyboard.press(`${mod}+s`)
    await expect(page.getByTestId('file')).toContainText('First loop.loop')
    let fs = await page.evaluate(() => (window as any).__fs)
    expect(fs.pickers).toBe(1)
    expect(fs.suggested).toEqual(['First loop.loop'])
    expect(fs.saves.at(-1).text).toBe(await docText(page))
    await expect(page.getByTestId('file-dirty')).toHaveCount(0)
    // Sửa code → chấm "chưa lưu"; Ctrl+S ghi đè, không hỏi lại.
    await page.keyboard.press(`${mod}+End`)
    await page.keyboard.type('\nbass = note("c2")')
    await expect(page.getByTestId('file-dirty')).toBeVisible()
    await page.keyboard.press(`${mod}+s`)
    await expect(page.getByTestId('file-dirty')).toHaveCount(0)
    fs = await page.evaluate(() => (window as any).__fs)
    expect(fs.pickers).toBe(1)
    expect(fs.saves).toHaveLength(2)
    expect(fs.saves[1].text.endsWith('bass = note("c2")')).toBe(true)
    // Ctrl+S ngoài editor cũng lưu file, không để browser lưu cả trang.
    await page.locator('.title').click()
    await page.keyboard.press(`${mod}+s`)
    await expect.poll(() => page.evaluate(() => (window as any).__fs.saves.length)).toBe(3)
    // Lưu thành… luôn hỏi lại.
    await page.locator('.cm-content').click()
    await page.keyboard.press(`${mod}+Shift+S`)
    await expect.poll(() => page.evaluate(() => (window as any).__fs.pickers)).toBe(2)
  })

  test('liên kết file còn sau reload: tên file và trạng thái chưa lưu', async ({ page }) => {
    await page.addInitScript(fakeFs)
    await fresh(page)
    await page.getByTestId('file').click()
    await expect(page.getByTestId('file')).toContainText('First loop.loop')
    await setDoc(page, (await docText(page)) + '# sửa sau khi lưu\n')
    await expect(page.getByTestId('save')).toHaveText('Đã lưu', { timeout: 3000 })
    await page.reload()
    await page.waitForFunction(() => (window as any).__ammic?.controller?.state?.ready === true)
    await expect(page.getByTestId('file')).toContainText('First loop.loop')
    await expect(page.getByTestId('file-dirty')).toBeVisible()
  })

  test('Ctrl/⌘+O mở file thành project mới, Ctrl/⌘+S ghi về đúng file đó', async ({ page }) => {
    await page.addInitScript(fakeFs)
    await fresh(page)
    await page.locator('.cm-content').click()
    await page.keyboard.press(`${mod}+o`)
    await expect(page.locator('.title')).toHaveValue('mo-tu-may')
    expect(await docText(page)).toBe('drums = s("bd sd")\nbass = note("c2")\n')
    await expect(page.getByTestId('file')).toContainText('mo-tu-may.loop')
    await page.locator('.cm-content').click()
    await page.keyboard.press(`${mod}+End`)
    await page.keyboard.type('# x')
    await page.keyboard.press(`${mod}+s`)
    await expect.poll(() => page.evaluate(() => (window as any).__fs.saves.length)).toBe(1)
    const fs = await page.evaluate(() => (window as any).__fs)
    expect(fs.pickers).toBe(0)
    expect(fs.saves[0]).toEqual({ name: 'mo-tu-may.loop', text: 'drums = s("bd sd")\nbass = note("c2")\n# x' })
    // Bài cũ vẫn còn, không bị ghi đè.
    expect((await page.evaluate(() => (window as any).__ammic.controller.state.projects)).length).toBe(2)
  })

  test('browser không hỗ trợ ghi đè: Ctrl/⌘+S tải xuống file .loop UTF-8', async ({ page }) => {
    await page.addInitScript(() => {
      delete (window as any).showSaveFilePicker
      delete (window as any).showOpenFilePicker
    })
    await fresh(page)
    await setDoc(page, 'bells = note("c5 e5") # chuông\n')
    await page.locator('.cm-content').click()
    const [dl] = await Promise.all([page.waitForEvent('download'), page.keyboard.press(`${mod}+s`)])
    expect(dl.suggestedFilename()).toBe('First loop.loop')
    const path = await dl.path()
    const { readFileSync } = await import('node:fs')
    expect(readFileSync(path!, 'utf8')).toBe('bells = note("c5 e5") # chuông\n')
    await expect(page.getByTestId('notice')).toContainText('không kèm sample và mixer')
  })
})
