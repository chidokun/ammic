import { expect, test } from '@playwright/test'
import { fresh, mod, playingTracks, setDoc, stats } from './helpers'
import { mkdirSync } from 'node:fs'

const SHOTS = 'test-results/screens'
mkdirSync(SHOTS, { recursive: true })

const noHScroll = (page: import('@playwright/test').Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && document.body.scrollWidth <= window.innerWidth)

test.describe('Studio, mixer, perform', () => {
  test('T09: studio.loop — solo drums+bass, mute bass, bỏ solo', async ({ page }) => {
    await fresh(page)
    await page.getByTestId('menu').click()
    await page.getByTestId('open-studio').click()
    await expect(page.locator('li.track')).toHaveCount(9)
    await page.getByTestId('play').click()
    await expect(page.getByTestId('status')).toContainText('Đang phát')
    const all = ['bass', 'bells', 'bells_hook', 'chop', 'drums', 'lead', 'piano', 'strum', 'synth']
    // 4 ô ở 108 BPM ≈ 8,9 s: đủ để mọi lớp luân phiên đều vang lên.
    expect(await playingTracks(page, 9200)).toEqual(all)
    await page.getByTestId('solo-drums').click()
    await page.getByTestId('solo-bass').click()
    await page.waitForTimeout(100)
    expect(await playingTracks(page, 2300)).toEqual(['bass', 'drums'])
    await page.getByTestId('mute-bass').click()
    await page.waitForTimeout(100)
    expect(await playingTracks(page, 2300)).toEqual(['drums'])
    await page.getByTestId('solo-drums').click()
    await page.getByTestId('solo-bass').click()
    await page.waitForTimeout(100)
    expect(await playingTracks(page, 9200)).toEqual(all.filter((t) => t !== 'bass'))
    // Bật bass lại: vẫn đúng pha (event bass vẫn được lên lịch theo lưới ô suốt lúc mute).
    await page.getByTestId('mute-bass').click()
    expect(await playingTracks(page, 2300)).toContain('bass')
    const phaseOk = await page.evaluate(() => {
      const c = (window as any).__ammic.controller
      const evs = c.transport.activeEvents(c.transport.heardTime()) as any[]
      const s = c.transport.scheduler
      return evs.every((e) => Math.abs(e.atSec - (s.tempo.timeOfCycle(e.cycle) + e.start * s.tempo.cycleDuration(e.cycle))) < 1e-6)
    })
    expect(phaseOk).toBe(true)
    await page.screenshot({ path: `${SHOTS}/studio-1440x900.png` })
  })

  test('T12: 1440×900, 576×1024, 390×844 — không tràn ngang, Perform ẩn chrome, code vẫn sửa được, Esc thoát', async ({ page }) => {
    await fresh(page)
    await page.getByTestId('menu').click()
    await page.getByTestId('open-studio').click()
    await page.getByTestId('play').click()
    await expect(page.getByTestId('status')).toContainText('Đang phát')
    for (const [w, h] of [
      [1440, 900],
      [576, 1024],
      [390, 844],
    ]) {
      await page.setViewportSize({ width: w, height: h })
      await page.waitForTimeout(300)
      expect(await noHScroll(page), `${w}x${h}`).toBe(true)
      await page.screenshot({ path: `${SHOTS}/studio-${w}x${h}.png` })
      await page.keyboard.press(`${mod}+Shift+P`)
      await expect(page.locator('.header')).toBeHidden()
      await expect(page.locator('.footer')).toBeHidden()
      await expect(page.locator('.mixer')).toBeHidden()
      expect(await noHScroll(page)).toBe(true)
      await page.waitForTimeout(900)
      await page.screenshot({ path: `${SHOTS}/perform-portrait-${w}x${h}.png` })
      // Spiral không chặn click: click vào vị trí spiral đặt caret vào editor.
      const spiral = page.locator('.cm-spiral-layer').first()
      await expect(spiral).toBeVisible()
      expect(await spiral.evaluate((e) => getComputedStyle(e).pointerEvents)).toBe('none')
      const box = (await spiral.boundingBox())!
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
      expect(await page.evaluate(() => document.activeElement?.classList.contains('cm-content'))).toBe(true)
      // Code vẫn sửa được.
      await page.keyboard.press(`${mod}+End`)
      await page.keyboard.type('\n# perform')
      expect(await page.evaluate(() => (window as any).__ammic.controller.view.state.doc.toString().endsWith('# perform'))).toBe(true)
      // Font đọc được: ≥ 13 px.
      const fs = await page.locator('.cm-content').evaluate((e) => parseFloat(getComputedStyle(e).fontSize))
      expect(fs).toBeGreaterThanOrEqual(13)
      await page.keyboard.press('Escape')
      await expect(page.locator('.header')).toBeVisible()
      expect(await page.evaluate(() => (window as any).__ammic.controller.transport.snapshot.status)).toBe('playing')
      await page.keyboard.press(`${mod}+z`)
    }
  })

  test('Perform portrait ở khung chuẩn 576×1024 khớp bố cục tham chiếu', async ({ page }) => {
    await page.setViewportSize({ width: 576, height: 1024 })
    await fresh(page)
    await page.keyboard.press(`${mod}+Shift+P`)
    await page.waitForTimeout(300)
    const host = (await page.locator('.editor-host').boundingBox())!
    expect(Math.abs(host.y - 133)).toBeLessThanOrEqual(2)
    expect(Math.abs(host.y + host.height - 890)).toBeLessThanOrEqual(2)
    const first = (await page.locator('.cm-line').first().boundingBox())!
    expect(Math.abs(first.x - 57)).toBeLessThanOrEqual(2)
    expect(Math.abs(first.y - 149)).toBeLessThanOrEqual(2)
    const fs = await page.locator('.cm-content').evaluate((e) => getComputedStyle(e).fontSize)
    expect(parseFloat(fs)).toBeCloseTo(16, 0)
    const bg = await page.locator('.editor-host').evaluate((e) => getComputedStyle(e).backgroundColor)
    expect(bg).toBe('rgb(30, 30, 30)')
    await page.keyboard.press('Escape')
    await expect(page.locator('.header')).toBeVisible()
  })

  test('T13: render offline 8 ô 120 BPM, kick không fade-in lệch ≤ 1 sample', async ({ page }) => {
    await fresh(page)
    const r = await page.evaluate(async () => {
      const { renderOffline } = (window as any).__ammic
      const out: any = {}
      for (const compressor of [false, true]) {
        const { buffer, events } = await renderOffline('kick = s("bd ~ ~ ~")', { bpm: 120, cycles: 8, sampleRate: 48000, compressor })
        const d = buffer.getChannelData(0)
        let finite = true
        let peak = 0
        for (let i = 0; i < d.length; i++) {
          if (!Number.isFinite(d[i])) finite = false
          peak = Math.max(peak, Math.abs(d[i]))
        }
        const offsets: number[] = []
        for (const ev of events) {
          const planned = ev.atSec * 48000
          let i = Math.max(0, Math.floor(planned) - 2000)
          while (i < d.length && Math.abs(d[i]) < 1e-6) i++
          offsets.push(i - planned)
        }
        out[compressor ? 'comp' : 'dry'] = { frames: buffer.length, finite, peak, offsets, n: events.length }
      }
      return out
    })
    console.log('T13:', JSON.stringify(r))
    for (const k of ['dry', 'comp']) {
      expect(r[k].frames).toBe(16 * 48000)
      expect(r[k].finite).toBe(true)
      expect(r[k].peak).toBeGreaterThan(0.01)
      expect(r[k].n).toBe(8)
    }
    for (const o of r.dry.offsets) expect(Math.abs(o)).toBeLessThanOrEqual(1)
  })

  test('render offline studio.loop: tín hiệu hữu hạn, không NaN', async ({ page }) => {
    await fresh(page)
    await page.getByTestId('menu').click()
    await page.getByTestId('open-studio').click()
    const r = await page.evaluate(async () => {
      const { renderOffline, controller } = (window as any).__ammic
      const { buffer } = await renderOffline(controller.draftText, { bpm: 108, cycles: 8 })
      let bad = 0
      let peak = 0
      let sum = 0
      for (let c = 0; c < 2; c++) {
        const d = buffer.getChannelData(c)
        for (let i = 0; i < d.length; i++) {
          if (!Number.isFinite(d[i])) bad++
          peak = Math.max(peak, Math.abs(d[i]))
          sum += d[i] * d[i]
        }
      }
      return { bad, peak, rms: Math.sqrt(sum / (buffer.length * 2)), seconds: buffer.duration }
    })
    console.log('studio offline:', JSON.stringify(r))
    expect(r.bad).toBe(0)
    expect(r.peak).toBeGreaterThan(0.05)
    expect(r.peak).toBeLessThanOrEqual(1.0)
    expect(r.rms).toBeGreaterThan(0.005)
  })

  test('T14: highlight lệch so với mốc audio đầu ra ước tính (p95 ≤ 50 ms)', async ({ page }) => {
    await fresh(page)
    await setDoc(page, 'drums = s("hh*8")\nbells = note("c5 e5 g5 e5")\n')
    await page.evaluate(() => ((window as any).__ammic.controller.syncLog = []))
    await page.getByTestId('play').click()
    await expect(page.getByTestId('status')).toContainText('Đang phát')
    await page.waitForFunction(() => (window as any).__ammic.controller.syncLog.length >= 110, null, { timeout: 30000 })
    const r = await page.evaluate(() => {
      const c = (window as any).__ammic.controller
      const log = (c.syncLog as number[]).slice(5, 105).map((x) => Math.abs(x) * 1000).sort((a, b) => a - b)
      const ts = c.transport.ctx.getOutputTimestamp()
      return { n: log.length, p50: log[50], p95: log[94], max: log[99], ua: navigator.userAgent, stats: c.debugStats(), ts }
    })
    console.log('T14:', JSON.stringify(r))
    expect(r.n).toBe(100)
    expect(r.p95).toBeLessThanOrEqual(50)
  })

  test('T10: import WAV root C4, phát C5 → playbackRate 2; reload còn mẫu; file lỗi không thay mẫu cũ', async ({ page }) => {
    await fresh(page)
    await setDoc(page, 'chop = note("c5 ~ ~ ~")\n')
    await expect(page.locator('li.track[data-track=chop]')).toBeVisible()
    const wav = await page.evaluate(() => {
      const { encodeWav16 } = (window as any).__ammic
      const n = 44100 * 0.5
      const a = new Float32Array(n)
      for (let i = 0; i < n; i++) a[i] = 0.4 * Math.sin((2 * Math.PI * 261.63 * i) / 44100) * (1 - i / n)
      return Array.from(new Uint8Array(encodeWav16([a], 44100)))
    })
    await page.getByTestId('import-chop').setInputFiles({ name: 'vox.wav', mimeType: 'audio/wav', buffer: Buffer.from(wav) })
    await expect(page.locator('li.track[data-track=chop] .plabel')).toContainText('vox.wav')
    await page.getByTestId('play').click()
    await expect(page.getByTestId('status')).toContainText('Đang phát')
    await page.waitForTimeout(500)
    expect((await stats(page)).lastSampleVoice).toMatchObject({ track: 'chop', midi: 72, rate: 2 })
    await page.getByTestId('stop').click()
    await expect(page.getByTestId('save')).toHaveText('Đã lưu', { timeout: 3000 })
    // Reload rồi Play: còn đúng sample và source.
    await page.reload()
    await page.waitForFunction(() => (window as any).__ammic?.controller?.state?.ready === true)
    await expect(page.locator('li.track[data-track=chop] .plabel')).toContainText('vox.wav')
    await page.getByTestId('play').click()
    await expect(page.getByTestId('status')).toContainText('Đang phát')
    await page.waitForTimeout(500)
    expect((await stats(page)).lastSampleVoice).toMatchObject({ track: 'chop', midi: 72, rate: 2 })
    const sampleId = await page.evaluate(() => (window as any).__ammic.controller.state.project.mixer.chop.sampleId)
    // File lỗi: báo E06, giữ mẫu cũ.
    await page.getByTestId('import-chop').setInputFiles({ name: 'broken.wav', mimeType: 'audio/wav', buffer: Buffer.from('RIFF....WAVEjunkjunkjunkjunkjunkjunkjunkjunkjunk') })
    await expect(page.getByTestId('notice')).toContainText('E06')
    expect(await page.evaluate(() => (window as any).__ammic.controller.state.project.mixer.chop.sampleId)).toBe(sampleId)
    await expect(page.locator('li.track[data-track=chop] .plabel')).toContainText('vox.wav')
  })

  test('preset: danh sách có nghe thử, chọn preset đổi mixer; .sound trong code ghi đè có lý do', async ({ page }) => {
    await fresh(page)
    await setDoc(page, 'bells = note("c5 e5")\nlead = note("c4").sound("bell")\n')
    await expect(page.locator('li.track')).toHaveCount(2)
    await page.locator('li.track[data-track=bells] .preset').click()
    await page.getByRole('button', { name: 'Nghe thử pad' }).click()
    await page.getByRole('option', { name: /Pad/ }).click()
    expect(await page.evaluate(() => (window as any).__ammic.controller.state.project.mixer.bells.preset)).toBe('pad')
    await expect(page.locator('li.track[data-track=lead] .preset')).toHaveAttribute('title', /ghi đè/)
  })
})
