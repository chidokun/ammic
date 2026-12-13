import type { Page } from '@playwright/test'

export async function fresh(page: Page) {
  await page.goto('/')
  // Xóa IndexedDB để mỗi test bắt đầu như lần mở đầu.
  await page.evaluate(
    () =>
      new Promise<void>((res) => {
        const r = indexedDB.deleteDatabase('ammic')
        r.onsuccess = r.onerror = r.onblocked = () => res()
      }),
  )
  await page.reload()
  await page.waitForFunction(() => (window as any).__ammic?.controller?.state?.ready === true)
}

export const ctl = (page: Page, fn: string) => page.evaluate(`(${fn})(window.__ammic.controller)`)

export async function setDoc(page: Page, text: string) {
  await page.evaluate((t) => {
    const v = (window as any).__ammic.controller.view
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: t } })
  }, text)
}

export async function docText(page: Page): Promise<string> {
  return page.evaluate(() => (window as any).__ammic.controller.view.state.doc.toString())
}

export async function stats(page: Page) {
  return page.evaluate(() => (window as any).__ammic.controller.debugStats())
}

export async function playingTracks(page: Page, ms: number): Promise<string[]> {
  return page.evaluate(async (ms) => {
    const seen = new Set<string>()
    const end = performance.now() + ms
    while (performance.now() < end) {
      document.querySelectorAll('.cm-playing').forEach((el) => seen.add(el.getAttribute('data-track') ?? ''))
      await new Promise((r) => requestAnimationFrame(r))
    }
    return [...seen].sort()
  }, ms)
}

export const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
