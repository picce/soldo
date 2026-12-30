import type { Page } from '@playwright/test'
import { expect, pageSettled, test } from './fixtures'

/** Five years, the last day being 7 November 2026. */
const DAYS = 1826

/** Straight into the database: typing them is out of the question. */
async function seedYears(page: Page, perDay: number) {
  await page.evaluate(({ days, perDay }) => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('soldo')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const tx = request.result.transaction(['categories', 'accounts', 'transactions'], 'readwrite')
      const categories = tx.objectStore('categories').getAll()
      const accounts = tx.objectStore('accounts').getAll()
      accounts.onsuccess = () => {
        const expenses = categories.result.filter((item: { kind: string }) => item.kind === 'expense')
        for (let index = 0; index < days * perDay; index++) {
          const date = new Date(Date.UTC(2026, 10, 7 - Math.floor(index / perDay))).toISOString().slice(0, 10)
          tx.objectStore('transactions').put({
            id: `seed-${index}`,
            createdAt: `${date}T10:00:0${9 - index % perDay}.000Z`,
            updatedAt: `${date}T10:00:00.000Z`,
            deletedAt: null,
            kind: 'expense',
            amountCents: 1000,
            currency: 'EUR',
            date,
            accountId: accounts.result[0].id,
            categoryId: expenses[index % expenses.length].id,
            source: 'manual',
            note: `Spesa ${index % perDay + 1} del ${date}`,
          })
        }
      }
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    }
  }), { days: DAYS, perDay })
}

function rows(page: Page) {
  return page.locator('main li')
}

/** The first day that starts on the screen, and how far from its top. */
function dayOnTop(page: Page) {
  return page.evaluate(() => {
    const day = [
      ...document.querySelectorAll<HTMLElement>('main [data-date]'),
    ].find(element => element.getBoundingClientRect().top >= 0)
    return day && {
      date: day.dataset.date,
      top: Math.round(day.getBoundingClientRect().top),
    }
  })
}

/** Drags the handle to a month, `steps` months before the newest, and lets go. */
async function dragTo(page: Page, month: string, steps: number) {
  const handle = page.getByRole('slider', { name: 'Vai al mese' })
  await page.mouse.move(200, 400)
  await page.mouse.wheel(0, 1500)
  const track = (await page.locator('.month-index').boundingBox())!
  const box = (await handle.boundingBox())!
  const x = box.x + box.width / 2
  await page.mouse.move(x, box.y + box.height / 2)
  await page.mouse.down()
  const share = (steps + 0.5) / Number(await handle.getAttribute('aria-valuemax'))
  await page.mouse.move(x, track.y + box.height / 2 + share * (track.height - box.height), { steps: 10 })
  const bubble = page.locator('.month-index__bubble')
  await expect(bubble).toHaveText(month)
  await page.mouse.up()
  await expect(bubble).toBeHidden()
  await expect(handle).toHaveAttribute('aria-valuetext', month)
}

async function openYears(page: Page, perDay: number) {
  await seedYears(page, perDay)
  await page.reload()
  await page.getByRole('navigation').getByRole('link', { name: 'Movimenti' }).click()
  await expect(page.getByRole('link', { name: /Spesa 1 del 2026-11-07/ })).toBeVisible()
  await expect(page.getByRole('slider', { name: 'Vai al mese' })).toBeAttached()
  await pageSettled(page)
}

test('goes to a month of years ago, and comes back there from a transaction', async ({ page }) => {
  // More than 9,000 transactions.
  await openYears(page, 5)
  expect(await rows(page).count()).toBeLessThan(100)
  await dragTo(page, 'Novembre 2023', 36)
  await expect.poll(() => dayOnTop(page)).toEqual({ date: '2023-11-30', top: 12 })
  expect(await rows(page).count()).toBeLessThan(100)

  // A bit further down, so it is not the start of a month that it comes back to.
  await page.mouse.move(200, 400)
  await page.mouse.wheel(0, 1000)
  const row = page.getByRole('link', { name: /Spesa 3 del 2023-11-26/ })
  await expect(row).toBeInViewport()
  const place = await page.evaluate(() => scrollY)
  for (const back of ['button', 'browser']) {
    await row.click()
    await expect(page.getByRole('group', { name: 'Tastierino' })).toBeVisible()
    await pageSettled(page)
    if (back === 'button')
      await page.getByRole('button', { name: 'Chiudi' }).click()
    else
      await page.goBack()
    await expect(row).toBeInViewport()
    await pageSettled(page)
    expect(await page.evaluate(() => scrollY)).toBe(place)
  }
})

test('deletes and restores a transaction deep in the history', async ({ page }) => {
  await openYears(page, 2)
  await dragTo(page, 'Marzo 2022', 56)
  const row = rows(page).filter({ hasText: 'Spesa 2 del 2022-03-30' })
  const box = (await row.boundingBox())!
  const y = box.y + box.height / 2
  await page.mouse.move(box.x + box.width - 60, y)
  await page.mouse.down()
  await page.mouse.move(box.x + 20, y, { steps: 12 })
  await page.mouse.up()
  await expect(row).toHaveCount(0)
  await expect(rows(page).filter({ hasText: 'Spesa 1 del 2022-03-30' })).toBeInViewport()
  await page.getByRole('button', { name: 'Annulla' }).click()
  await expect(row).toBeInViewport()
})

test('goes from month to month with the keyboard, among the filtered ones', async ({ page }) => {
  await openYears(page, 1)
  await page.getByRole('searchbox').fill('2024-0')
  const handle = page.getByRole('slider', { name: 'Vai al mese' })
  await expect(handle).toHaveAttribute('aria-valuemax', '9')
  await handle.press('ArrowDown')
  await expect(handle).toHaveAttribute('aria-valuetext', 'Agosto 2024')
  await expect.poll(() => dayOnTop(page)).toEqual({ date: '2024-08-31', top: 12 })
  await handle.press('Home')
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0)
  await handle.press('End')
  await expect(handle).toHaveAttribute('aria-valuetext', 'Gennaio 2024')
})
