import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory } from 'vue-router'
import { createAppRouter } from '@/app/router'
import { db } from '@/db/database'
import { saveImportRule } from '@/db/repositories/import'
import { seedDefaults } from '@/db/seed'
import { testPlugins } from '@/test/plugins'
import ImportRulesView from './ImportRulesView.vue'
import ImportView from './ImportView.vue'

const STATEMENT = [
  'Data;Descrizione;Importo',
  '02/03/2026;PAGAMENTO POS ESSELUNGA MILANO;-45,90',
  '05/03/2026;BONIFICO DA ACME SRL;1.850,00',
].join('\n')

beforeEach(async () => {
  await Promise.all(db.tables.map(table => table.clear()))
  await seedDefaults()
})

async function mountPage(component: typeof ImportView | typeof ImportRulesView, path: string) {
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

async function chooseFile(wrapper: Awaited<ReturnType<typeof mountPage>>['wrapper'], text: string, name = 'marzo.csv') {
  const input = wrapper.find<HTMLInputElement>('input[type="file"]')
  Object.defineProperty(input.element, 'files', {
    value: [
      new File([text], name, { type: 'text/csv' }),
    ],
    configurable: true,
  })
  await input.trigger('change')
}

describe('import page', () => {
  it('goes from the file to the account, the columns and the preview', async () => {
    const { wrapper, router } = await mountPage(ImportView, '/impostazioni/importa')
    await chooseFile(wrapper, STATEMENT)
    await vi.waitFor(() => expect(router.currentRoute.value.query.passo).toBe('conto'))
    // The accounts come from IndexedDB, after the step.
    await vi.waitFor(() => expect(wrapper.findAll('.choice-list__row').length).toBeGreaterThan(0), { timeout: 5000 })

    await wrapper.findAll('.choice-list__row')[0]!.trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.query.passo).toBe('colonne'))
    await flushPromises()
    expect(wrapper.text()).toContain('2 movimenti letti')
    expect(wrapper.text()).toContain('Date lette come giorno/mese/anno.')

    await wrapper.find('.import__action').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.query.passo).toBe('anteprima'))
    await flushPromises()
    expect(wrapper.findAll('.import-row').map(row => row.text())).toEqual([
      expect.stringMatching(/BONIFICO DA ACME SRL.*Altre entrate/),
      expect.stringMatching(/ESSELUNGA.*Altro/),
    ])
    expect(wrapper.find('.import__action').text()).toBe('Importa 2 movimenti')
    wrapper.unmount()
  })

  it('says why a file cannot be read', async () => {
    const { wrapper } = await mountPage(ImportView, '/impostazioni/importa')
    await chooseFile(wrapper, 'nothing to see', 'note.txt')
    await vi.waitFor(() => expect(wrapper.find('[role="alert"]').text()).toBe('In questo file non trovo una tabella con date e importi.'))
    wrapper.unmount()
  })

  it('starts again from the file when a step is opened without one', async () => {
    const { wrapper, router } = await mountPage(ImportView, '/impostazioni/importa?passo=anteprima')
    await vi.waitFor(() => expect(router.currentRoute.value.query.passo).toBeUndefined())
    wrapper.unmount()

    const categoriesStep = await mountPage(ImportView, '/impostazioni/importa?passo=categorie')
    await vi.waitFor(() => expect(categoriesStep.router.currentRoute.value.query.passo).toBeUndefined())
    categoriesStep.wrapper.unmount()
  })

  it('matches known categories, asks about unknown ones, respects saved rules and creates new categories', async () => {
    const restaurants = (await db.categories.toArray()).find(category => category.preset === 'restaurants')!
    await saveImportRule({ pattern: 'bar sport', kind: 'expense', categoryId: restaurants.id })

    const csv = [
      'Data;Descrizione;Categoria;Importo',
      '02/03/2026;ESSELUNGA MILANO;Spesa;-45,90',
      '03/03/2026;VIRGIN ACTIVE;Palestra;-50,00',
      '04/03/2026;BAR SPORT;Svago;-1,50',
      '05/03/2026;ACME SRL;Stipendio;1.850,00',
    ].join('\n')

    const { wrapper, router } = await mountPage(ImportView, '/impostazioni/importa')
    await chooseFile(wrapper, csv, 'con-categorie.csv')
    await vi.waitFor(() => expect(router.currentRoute.value.query.passo).toBe('conto'))
    await vi.waitFor(() => expect(wrapper.findAll('.choice-list__row').length).toBeGreaterThan(0), { timeout: 5000 })

    await wrapper.findAll('.choice-list__row')[0]!.trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.query.passo).toBe('colonne'))
    await flushPromises()
    expect(wrapper.text()).toContain('Categoria')

    await wrapper.find('.import__action').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.query.passo).toBe('categorie'))
    await flushPromises()
    // Bar Sport matched the saved rule (Ristoranti), so Svago is not asked; Palestra is new.
    expect(wrapper.text()).toContain('Palestra')
    expect(wrapper.text()).toContain('Nuova categoria «Palestra»')
    expect(wrapper.text()).not.toContain('Svago')
    expect(wrapper.text()).toContain('Verrà creata una nuova categoria.')

    await wrapper.find('.import__action').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.query.passo).toBe('anteprima'))
    await flushPromises()
    expect(wrapper.findAll('.import-row').map(row => row.text())).toEqual([
      expect.stringMatching(/ACME SRL.*Stipendio/),
      expect.stringMatching(/BAR SPORT.*Ristoranti/),
      expect.stringMatching(/VIRGIN ACTIVE.*Palestra/),
      expect.stringMatching(/ESSELUNGA MILANO.*Spesa/),
    ])

    await wrapper.find('.import__action').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('transactions'))
    const created = (await db.categories.toArray()).find(category => category.name === 'Palestra')
    expect(created).toBeDefined()
    const transactions = await db.transactions.toArray()
    expect(transactions).toHaveLength(4)
    expect(transactions.find(tx => tx.note === 'VIRGIN ACTIVE')?.categoryId).toBe(created!.id)
    expect(transactions.find(tx => tx.note === 'BAR SPORT')?.categoryId).toBe(restaurants.id)
    wrapper.unmount()
  })

  it('skips the categories step when every file category already matches an existing category', async () => {
    const csv = [
      'Data;Descrizione;Categoria;Importo',
      '02/03/2026;ESSELUNGA MILANO;Spesa;-45,90',
      '05/03/2026;ACME SRL;Stipendio;1.850,00',
    ].join('\n')

    const { wrapper, router } = await mountPage(ImportView, '/impostazioni/importa')
    await chooseFile(wrapper, csv, 'note.csv')
    await vi.waitFor(() => expect(router.currentRoute.value.query.passo).toBe('conto'))
    await vi.waitFor(() => expect(wrapper.findAll('.choice-list__row').length).toBeGreaterThan(0), { timeout: 5000 })

    await wrapper.findAll('.choice-list__row')[0]!.trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.query.passo).toBe('colonne'))
    await flushPromises()

    await wrapper.find('.import__action').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.query.passo).toBe('anteprima'))
    await flushPromises()
    expect(wrapper.findAll('.import-row').map(row => row.text())).toEqual([
      expect.stringMatching(/ACME SRL.*Stipendio/),
      expect.stringMatching(/ESSELUNGA MILANO.*Spesa/),
    ])
    expect(wrapper.text()).toContain('Abbina le categorie')
    wrapper.unmount()
  })
})

describe('rules page', () => {
  it('explains how rules are made, then lists them by keyword', async () => {
    const empty = await mountPage(ImportRulesView, '/impostazioni/regole')
    await vi.waitFor(() => expect(empty.wrapper.text()).toContain('Nessuna regola per ora'))
    empty.wrapper.unmount()

    const groceries = (await db.categories.toArray()).find(category => category.preset === 'groceries')!
    await saveImportRule({ pattern: 'Esselunga', kind: 'expense', categoryId: groceries.id })
    await saveImportRule({ pattern: 'Coop', kind: 'expense', categoryId: groceries.id })
    const { wrapper } = await mountPage(ImportRulesView, '/impostazioni/regole')
    await vi.waitFor(() => expect(wrapper.findAll('.import-rules__row').map(row => row.text())).toEqual([
      expect.stringMatching(/«Coop».*Spesa · Uscite/),
      expect.stringMatching(/«Esselunga».*Spesa · Uscite/),
    ]))
    wrapper.unmount()
  })
})
