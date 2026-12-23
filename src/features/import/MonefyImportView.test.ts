import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory } from 'vue-router'
import { createAppRouter } from '@/app/router'
import { dismissToast, useToast } from '@/app/toast'
import { db } from '@/db/database'
import { seedDefaults } from '@/db/seed'
import { readCsv } from '@/import/csv'
import { fixtureText } from '@/import/fixtures/files'
import { testPlugins } from '@/test/plugins'
import ImportView from './ImportView.vue'
import { monefyFile } from './monefy-file'
import MonefyImportView from './MonefyImportView.vue'

beforeEach(async () => {
  await Promise.all(db.tables.map(table => table.clear()))
  await seedDefaults()
  monefyFile.value = undefined
})

afterEach(() => {
  monefyFile.value = undefined
})

async function mountPage(component: typeof ImportView | typeof MonefyImportView, path: string) {
  const router = createAppRouter(createMemoryHistory())
  await router.push(path)
  const wrapper = mount(component, {
    global: {
      plugins: testPlugins(router),
    },
    attachTo: document.body,
  })
  await flushPromises()
  return { wrapper, router }
}

function chooseMonefy() {
  monefyFile.value = {
    fileName: 'Monefy.Data.csv',
    table: readCsv(fixtureText('monefy.csv')),
  }
}

describe('import from Monefy', () => {
  it('opens its own page when the file is an export of Monefy', async () => {
    const { wrapper, router } = await mountPage(ImportView, '/impostazioni/importa')
    const input = wrapper.find<HTMLInputElement>('input[type="file"]')
    Object.defineProperty(input.element, 'files', {
      value: [
        new File([
          fixtureText('monefy.csv'),
        ], 'Monefy.Data.csv', { type: 'text/csv' }),
      ],
      configurable: true,
    })
    await input.trigger('change')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('import-monefy'), { timeout: 5000 })
    expect(monefyFile.value?.fileName).toBe('Monefy.Data.csv')
    wrapper.unmount()
  })

  it('matches, previews and imports, with the series and the transfer', async () => {
    chooseMonefy()
    const { wrapper, router } = await mountPage(MonefyImportView, '/impostazioni/importa/monefy')
    await vi.waitFor(() => expect(wrapper.findAll('.monefy-links__row').length).toBeGreaterThan(0), { timeout: 5000 })
    const rows = wrapper.findAll('.monefy-links__row').map(row => row.text())
    expect(rows).toContainEqual(expect.stringMatching(/Carta Visa · 16 movimenti.*Nuovo conto «Carta Visa»/))
    expect(rows).toContainEqual(expect.stringMatching(/Cash · 4 movimenti.*Contanti/))
    expect(rows).toContainEqual(expect.stringMatching(/Food · 2 movimenti.*Spesa/))
    expect(rows).toContainEqual(expect.stringMatching(/Benzina · un movimento.*Nuova categoria «Benzina»/))
    expect(wrapper.text()).toContain('Verranno creati 2 conti, 2 pagamenti e 6 categorie.')

    await wrapper.find('.monefy__action').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.query.passo).toBe('anteprima'), { timeout: 5000 })
    await flushPromises()
    expect(wrapper.text()).toContain('10 movimenti nuovi · un trasferimento · una ricorrenza · una riga futura')
    expect(wrapper.text()).toContain('Streaming')
    expect(wrapper.find('.monefy__action').text()).toBe('Importa 11 movimenti')

    await wrapper.find('.monefy__action').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('transactions'), { timeout: 5000 })
    expect(useToast().toast.value?.message).toBe('Importati 11 movimenti e una ricorrenza')
    dismissToast()
    expect(await db.transactions.count()).toBe(11)
    expect(await db.recurrences.count()).toBe(1)
    expect((await db.accounts.toArray()).map(account => account.name ?? account.preset).sort()).toEqual(['Carta Visa', 'Conto Banca', 'cash'])
    const names = (await db.categories.toArray()).map(category => category.name).filter(Boolean).sort()
    expect(names).toEqual([
      'Abbonamenti',
      'Benzina',
      'Books',
      'Caffè',
      'Car',
      'Freelance',
    ])
    expect(monefyFile.value).toBeUndefined()
    wrapper.unmount()

    chooseMonefy()
    const again = await mountPage(MonefyImportView, '/impostazioni/importa/monefy')
    await vi.waitFor(() => expect(again.router.currentRoute.value.query.passo).toBe('anteprima'), { timeout: 5000 })
    await vi.waitFor(() => expect(again.wrapper.text()).toContain('11 già importati'), { timeout: 5000 })
    expect(again.wrapper.text()).toContain('Nessun movimento nuovo · ')
    expect(again.wrapper.find('.monefy__action').attributes('disabled')).toBeDefined()
    again.wrapper.unmount()
  })

  it('starts again from the import without a file', async () => {
    const { wrapper, router } = await mountPage(MonefyImportView, '/impostazioni/importa/monefy?passo=anteprima')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('import'), { timeout: 5000 })
    wrapper.unmount()
  })
})
