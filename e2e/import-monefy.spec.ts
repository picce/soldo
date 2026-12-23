import type { Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { expect, pageSettled, test } from './fixtures'

/**
 * Import of an export of Monefy (docs/specs/released/import-da-monefy.md), from the invented export of the
 * unit tests: four accounts, a transfer, a monthly series in 2099 and a single row in 2099.
 */
const EXPORT = readFileSync(new URL('../src/import/fixtures/monefy.csv', import.meta.url))

async function chooseExport(page: Page) {
  await page.getByRole('navigation', { name: 'Navigazione principale' }).getByRole('link', { name: 'Impostazioni' }).click()
  await page.getByRole('link', { name: /Importa estratto conto/ }).click()
  await expect(page.getByRole('heading', { name: 'Dall\'home banking a Soldo' })).toBeVisible()
  await page.locator('input[type="file"]').setInputFiles({
    name: 'Monefy.Data.23-12-2026.csv',
    mimeType: 'text/csv',
    buffer: EXPORT,
  })
}

async function importAll(page: Page) {
  await chooseExport(page)
  await page.getByRole('button', { name: 'Continua' }).click()
  await page.getByRole('button', { name: 'Importa 11 movimenti' }).click()
  await expect(page).toHaveURL(/\/movimenti$/)
}

test('an export of Monefy comes in with its accounts, categories, transfer and series', async ({ page }) => {
  await chooseExport(page)

  // What Soldo knows is matched, the rest is created with the names of Monefy.
  await expect(page).toHaveURL(/\/impostazioni\/importa\/monefy$/)
  await expect(page.getByRole('heading', { name: 'Abbina conti e categorie' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Cash · 4 movimenti\s+Contanti/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Carta Visa · 16 movimenti\s+Nuovo conto «Carta Visa»/ })).toBeVisible()
  await expect(page.getByText('Verranno creati 2 conti, 2 pagamenti e 6 categorie.')).toBeVisible()

  await pageSettled(page)
  await page.getByRole('button', { name: /^Benzina · un movimento/ }).click()
  const sheet = page.getByRole('dialog', { name: 'Dove vanno i movimenti di «Benzina»' })
  await sheet.getByRole('button', { name: 'Trasporti', exact: true }).click()
  await expect(page.getByRole('button', { name: /^Benzina · un movimento\s+Trasporti/ })).toBeVisible()
  await expect(page.getByText('Verranno creati 2 conti, 2 pagamenti e 5 categorie.')).toBeVisible()

  await page.getByRole('button', { name: 'Continua' }).click()
  await expect(page).toHaveURL(/passo=anteprima/)
  await expect(page.getByText('10 movimenti nuovi · un trasferimento · una ricorrenza · una riga futura')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: /^Streaming 9,99\s€ · ogni mese dal 15 gennaio 2099/ })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: /^Conto Banca → Contanti · 200,00\s€/ })).toBeChecked()

  await page.getByRole('button', { name: 'Importa 11 movimenti' }).click()
  await expect(page).toHaveURL(/\/movimenti$/)
  await expect(page.getByRole('status').filter({ hasText: 'Importati 11 movimenti e una ricorrenza' })).toBeVisible()
  await expect(page.getByRole('link', { name: /^Prelievo Conto Banca → Contanti/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /Distributore/ })).toContainText('Trasporti')
  // The row of 2099 alone is left out: it was unchecked.
  await expect(page.getByRole('link', { name: /Matrimonio/ })).toHaveCount(0)

  await page.goto('/impostazioni/ricorrenze')
  await expect(page.getByRole('link', { name: /^Streaming Ogni mese · dal 15 gen 2099/ })).toBeVisible()
  await page.goto('/impostazioni/pagamenti')
  await expect(page.getByRole('link', { name: /Carta Visa/ })).toBeVisible()
  await page.goto('/impostazioni/categorie')
  await expect(page.getByRole('link', { name: /Books/ })).toBeVisible()

  // The same export again: the links are known, so it opens on the preview, with nothing to add.
  await page.goto('/impostazioni')
  await chooseExport(page)
  await expect(page).toHaveURL(/passo=anteprima/)
  await expect(page.getByText(/11 già importati/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Importa', exact: true })).toBeDisabled()
})

test('«Annulla» takes the import from Monefy back, with what it created', async ({ page }) => {
  await importAll(page)
  await expect(page.getByRole('link', { name: /Stipendio gennaio/ })).toBeVisible()
  await page.getByRole('status').getByRole('button', { name: 'Annulla' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Import annullato' })).toBeVisible()
  await expect(page.getByRole('link', { name: /Stipendio gennaio/ })).toHaveCount(0)

  await page.goto('/impostazioni/pagamenti')
  await expect(page.getByRole('link', { name: /Contanti/ }).first()).toBeVisible()
  await expect(page.getByRole('link', { name: /Carta Visa/ })).toHaveCount(0)
  await page.goto('/impostazioni/ricorrenze')
  await expect(page.getByRole('link', { name: /^Streaming/ })).toHaveCount(0)
})
