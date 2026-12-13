import { expect, test } from '@playwright/test'
import { docText, fresh, mod, playingTracks, setDoc, stats } from './helpers'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const FIRST = readFileSync(resolve(process.cwd(), 'examples/first.loop'), 'utf8')

test.describe('Luồng chính', () => {
  test('lần đầu nạp first.loop, không tự phát; Play → nghe ngay, token sáng', async ({ page }) => {
    await fresh(page)
    expect(await docText(page)).toBe(FIRST)
    await expect(page.locator('.title')).toHaveValue('First loop')
    await expect(page.getByTestId('status')).toContainText('Dừng')
    expect(await page.evaluate(() => (window as any).__ammic.controller.transport.ctx)).toBeNull()
    await page.getByTestId('play').click()
    await expect(page.getByTestId('status')).toContainText('Đang phát')
    await expect(page.getByTestId('position')).not.toHaveText('–.–')
    const tracks = await playingTracks(page, 2500)
    expect(tracks).toEqual(['bells', 'drums', 'piano'])
    // Mark chỉ tô token, không tô cả hàng; dấu nghỉ không sáng.
    const texts = await page.locator('.cm-playing').allTextContents()
    for (const t of texts) expect(t).toMatch(/^[A-Za-z0-9#^]+$/)
    expect((await stats(page)).lateEvents).toBe(0)
  })

  test('Update giữa bài: bass vào ở đầu ô kế tiếp, nhạc không đứt', async ({ page }) => {
    await fresh(page)
    await page.getByTestId('play').click()
    await expect(page.getByTestId('status')).toContainText('Đang phát')
    await page.waitForTimeout(600)
    await page.locator('.cm-content').click()
    await page.keyboard.press(`${mod}+End`)
    await page.keyboard.type('\nbass = note("<c2 [a1 d2] f2 g1>")')
    await expect(page.getByTestId('dirty')).toBeVisible()
    const before = await page.evaluate(() => (window as any).__ammic.controller.transport.snapshot.playingRevision)
    await page.keyboard.press(`${mod}+Enter`)
    await expect(page.getByTestId('pending')).toContainText(/Áp dụng ở ô \d+/)
    const pending = await page.evaluate(() => (window as any).__ammic.controller.transport.snapshot.pending)
    // Trong lúc chờ: chưa có nốt bass nào sáng.
    const early = await page.evaluate(() => {
      const c = (window as any).__ammic.controller
      const B = c.transport.snapshot.pending.cycle
      return c.transport.scheduler.tempo.timeOfCycle(B) - c.transport.ctx.currentTime
    })
    expect(early).toBeGreaterThan(0.03)
    await expect(page.getByTestId('pending')).toHaveCount(0, { timeout: 6000 })
    const after = await page.evaluate(() => (window as any).__ammic.controller.transport.snapshot)
    expect(after.playingRevision).toBe(pending.revision)
    expect(after.playingRevision).not.toBe(before)
    expect(await playingTracks(page, 2400)).toContain('bass')
    await expect(page.getByTestId('dirty')).toHaveCount(0)
  })

  test('T07/T15: gõ sai không tắt bản đang nghe, chỉ rõ vị trí; mã JS tùy ý không chạy', async ({ page }) => {
    await fresh(page)
    await page.getByTestId('play').click()
    await expect(page.getByTestId('status')).toContainText('Đang phát')
    await page.evaluate(() => ((window as any).__pwned = false))
    const bad = [
      FIRST + 'bass = note("<c2 [a1 d2 f2 g1>")',
      FIRST + 'x = note("' + '['.repeat(9) + 'c4' + ']'.repeat(9) + '")',
      FIRST + 'y = note("c4*0")',
      FIRST + 'bells = note("c4")',
      'window.__pwned = true\n' + FIRST,
      FIRST + 'z = eval("window.__pwned = true")',
    ]
    for (const src of bad) {
      await setDoc(page, src)
      await page.keyboard.press(`${mod}+Enter`)
      await expect(page.getByTestId('diag')).toBeVisible()
      await expect(page.getByTestId('diag')).toContainText(/E0[1-5].*dòng \d+, cột \d+/)
      expect(await page.evaluate(() => (window as any).__ammic.controller.transport.snapshot.status)).toBe('playing')
      expect(await page.evaluate(() => (window as any).__ammic.controller.transport.snapshot.pending)).toBeNull()
    }
    expect(await page.evaluate(() => (window as any).__pwned)).toBe(false)
    // Lỗi gạch chân trong editor; click lỗi đưa caret tới vùng lỗi.
    await setDoc(page, FIRST + 'bass = note("<c2 [a1 d2 f2 g1>")')
    await expect(page.locator('.cm-lintRange-error')).toHaveCount(1)
    await page.getByTestId('diag').click()
    const caret = await page.evaluate(() => (window as any).__ammic.controller.view.state.selection.main.head)
    expect(caret).toBe((FIRST + 'bass = note("<c2 ').length)
    // Nhạc cũ vẫn chạy: vị trí vẫn tăng.
    const p1 = await page.getByTestId('position').textContent()
    await page.waitForTimeout(2300)
    expect(await page.getByTestId('position').textContent()).not.toBe(p1)
    // Khôi phục bản đang phát.
    await page.getByText('khôi phục bản đang phát').click()
    expect(await docText(page)).toBe(FIRST)
  })

  test('T08: chèn dòng khi đang phát, mark dịch đúng chữ, undo không đụng animation', async ({ page }) => {
    await fresh(page)
    await setDoc(page, FIRST + 'bass = note("<c2 [a1 d2] f2 g1>")\n')
    await page.getByTestId('play').click()
    await expect(page.getByTestId('status')).toContainText('Đang phát')
    await page.waitForTimeout(500)
    // Chèn dòng trống trước bass.
    await page.evaluate(() => {
      const v = (window as any).__ammic.controller.view
      const pos = v.state.doc.toString().indexOf('bass')
      v.dispatch({ changes: { from: pos, insert: '\n\n' } })
    })
    const okTokens = /^(c5|e5|g5|d5|C\^7|Am7|Dm7|Fadd9|G7|bd|hh|sd|c2|a1|d2|f2|g1)$/
    for (let i = 0; i < 30; i++) {
      const marks = await page.locator('.cm-playing').evaluateAll((els) =>
        els.map((e) => ({ t: e.textContent, track: e.getAttribute('data-track'), line: e.closest('.cm-line')?.textContent ?? '' })),
      )
      const wrong = marks.filter((m) => !okTokens.test(m.t ?? '') || !m.line.startsWith(m.track!))
      expect(wrong).toEqual([])
      await page.waitForTimeout(80)
    }
    // Undo bỏ thay đổi văn bản, caret vẫn ở trong editor.
    await page.locator('.cm-content').focus()
    await page.keyboard.press(`${mod}+z`)
    expect(await docText(page)).toBe(FIRST + 'bass = note("<c2 [a1 d2] f2 g1>")\n')
    // Redo đưa lại đúng thay đổi văn bản: lịch sử chỉ chứa sửa chữ, không có animation.
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Shift+KeyZ' : 'Control+KeyY')
    expect((await docText(page)).includes('\n\n\nbass')).toBe(true)
    await page.keyboard.press(`${mod}+z`)
  })

  test('Stop/Esc/Panic: dừng, reset vị trí, giữ code; Space trong editor chèn dấu cách', async ({ page }) => {
    await fresh(page)
    await page.getByTestId('play').click()
    await expect(page.getByTestId('status')).toContainText('Đang phát')
    await page.locator('.cm-content').click()
    await page.keyboard.press('End')
    await page.keyboard.press('Space')
    expect(await page.evaluate(() => (window as any).__ammic.controller.transport.snapshot.status)).toBe('playing')
    expect(await docText(page)).not.toBe(FIRST)
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('status')).toContainText('Dừng')
    await page.getByTestId('play').click()
    await expect(page.getByTestId('status')).toContainText('Đang phát')
    await page.keyboard.press(`${mod}+.`)
    await expect(page.getByTestId('status')).toContainText('Dừng')
    expect(await page.evaluate(() => (window as any).__ammic.controller.transport.graph)).toBeNull()
    await page.getByTestId('play').click()
    await expect(page.getByTestId('status')).toContainText('Đang phát')
  })

  test('T11: Panic và Play/Stop 20 lần; sau Stop 300 ms không còn source live', async ({ page }) => {
    await fresh(page)
    for (let i = 0; i < 20; i++) {
      await page.getByTestId('play').click()
      await expect(page.getByTestId('status')).toContainText('Đang phát')
      await page.waitForTimeout(60)
      if (i % 5 === 4) await page.keyboard.press(`${mod}+.`)
      else await page.getByTestId('stop').click()
    }
    await page.getByTestId('play').click()
    await expect(page.getByTestId('status')).toContainText('Đang phát')
    await page.waitForTimeout(8000)
    const s = await stats(page)
    console.log('T11 stats (8 s sau 20 vòng):', JSON.stringify(s))
    expect(s.buses).toBe(1)
    expect(s.maxActiveVoices).toBeLessThanOrEqual(96)
    expect(s.cachedCycles).toBeLessThanOrEqual(3)
    expect(s.visualQueue).toBeLessThan(200)
    await page.getByTestId('stop').click()
    await page.waitForTimeout(300)
    const after = await stats(page)
    expect(after.liveSources).toBe(0)
    expect(after.liveVoices).toBe(0)
  })

  test('reload không tự gây tiếng, mở bản nháp gần nhất', async ({ page }) => {
    await fresh(page)
    await setDoc(page, FIRST + '# ghi chú\n')
    await expect(page.getByTestId('save')).toHaveText('Đã lưu', { timeout: 3000 })
    await page.reload()
    await page.waitForFunction(() => (window as any).__ammic?.controller?.state?.ready === true)
    expect(await docText(page)).toBe(FIRST + '# ghi chú\n')
    await expect(page.getByTestId('status')).toContainText('Dừng')
    expect(await page.evaluate(() => (window as any).__ammic.controller.transport.ctx)).toBeNull()
  })
})

test.describe('Editor và giới hạn', () => {
  test('hover @ hiện phân số độ dài thật', async ({ page }) => {
    await fresh(page)
    await setDoc(page, 'bass = note("<[c2@3 g2] f2>")\n')
    const at = await page.evaluate(() => {
      const v = (window as any).__ammic.controller.view
      const pos = v.state.doc.toString().indexOf('@')
      const r = v.coordsAtPos(pos)
      return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 }
    })
    await page.mouse.move(at.x, at.y)
    await expect(page.locator('.cm-weight-tip')).toHaveText(/c2@3 = 3\/4 ô · 1\.667 s/)
  })

  test('giới hạn 96 voice: cướp voice, không vượt trần', async ({ page }) => {
    await fresh(page)
    // 6 track × hợp âm 6 nốt × 32 lần/ô với release pad 220 ms → hơn 96 voice chồng nhau.
    await setDoc(page, ['C13', 'D13', 'E13', 'F13', 'G13', 'A13'].map((ch, i) => `t${i} = chord("${ch}*32").sound("pad")`).join('\n'))
    await page.getByTestId('play').click()
    await expect(page.getByTestId('status')).toContainText('Đang phát')
    await page.waitForTimeout(3000)
    const s = await stats(page)
    console.log('voice limit:', JSON.stringify({ max: s.maxActiveVoices, stolen: s.stolenVoices, late: s.lateEvents }))
    expect(s.maxActiveVoices).toBeLessThanOrEqual(96)
    expect(s.stolenVoices).toBeGreaterThan(0)
    await page.getByTestId('stop').click()
    await page.waitForTimeout(300)
    expect((await stats(page)).liveSources).toBe(0)
  })

  test('Ctrl/⌘ + / bật tắt comment toàn dòng', async ({ page }) => {
    await fresh(page)
    await page.locator('.cm-content').click()
    await page.keyboard.press(`${mod}+Home`)
    await page.keyboard.press(`${mod}+/`)
    expect((await docText(page)).startsWith('# bells')).toBe(true)
    await page.keyboard.press(`${mod}+/`)
    expect((await docText(page)).startsWith('bells')).toBe(true)
  })
})
