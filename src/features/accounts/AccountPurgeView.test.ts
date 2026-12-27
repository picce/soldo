import type { VueWrapper } from '@vue/test-utils'
import type { Account } from '@/db/schema'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory } from 'vue-router'
import { createAppRouter } from '@/app/router'
import { dismissToast, useToast } from '@/app/toast'
import { exportBackup } from '@/backup/export'
import { patchBackupState, resetBackupState } from '@/backup/state'
import { db } from '@/db/database'
import { createAccount, getDefaultAccount } from '@/db/repositories/accounts'
import { createRecurrence } from '@/db/repositories/recurrences'
import { addTransaction } from '@/db/repositories/transactions'
import { seedDefaults } from '@/db/seed'
import { testPlugins } from '@/test/plugins'
import AccountPurgeView from './AccountPurgeView.vue'

vi.mock('@/backup/export', () => ({
  exportBackup: vi.fn(),
}))

let bank: Account

beforeEach(async () => {
  await Promise.all(db.tables.map(table => table.clear()))
  await seedDefaults()
  bank = await createAccount({
    name: 'Società Banca',
    icon: 'bank',
    color: 7,
    initialBalanceCents: 120000,
  })
})

afterEach(() => {
  dismissToast()
  resetBackupState()
  vi.mocked(exportBackup).mockReset()
})

function spend(amountCents = 1000) {
  return addTransaction({
    kind: 'expense',
    amountCents,
    date: '2026-11-06',
    accountId: bank.id,
    categoryId: 'any',
    note: '',
  })
}

async function mountPurge() {
  const router = createAppRouter(createMemoryHistory())
  await router.push(`/impostazioni/conti/${bank.id}/elimina-movimenti`)
  const wrapper = mount(AccountPurgeView, {
    props: { id: bank.id },
    global: {
      plugins: testPlugins(router),
    },
  })
  await vi.waitFor(() => expect(wrapper.find('input').exists()).toBe(true))
  return { wrapper, router }
}

function button(wrapper: VueWrapper, label: RegExp | string) {
  return wrapper.findAll('button').find(item => item.text().match(label))!
}

function isDisabled(wrapper: VueWrapper, label: RegExp | string) {
  return (button(wrapper, label).element as HTMLButtonElement).disabled
}

describe('accountPurgeView', () => {
  it('deletes only once the name is written, and leaves no «Annulla»', async () => {
    await spend()
    await spend()
    const { wrapper, router } = await mountPurge()
    expect(wrapper.text()).toContain('non c\'è «Annulla»')
    expect(isDisabled(wrapper, 'Elimina 2 movimenti')).toBe(true)

    await wrapper.get('input').setValue('Società')
    expect(isDisabled(wrapper, 'Elimina 2 movimenti')).toBe(true)

    await wrapper.get('input').setValue('  societa  BANCA ')
    expect(isDisabled(wrapper, 'Elimina 2 movimenti')).toBe(false)
    await wrapper.get('input').trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(await db.transactions.count()).toBe(2)

    await button(wrapper, 'Elimina 2 movimenti').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('account-edit'))
    expect(await db.transactions.count()).toBe(0)
    expect(useToast().toast.value).toMatchObject({ message: 'Eliminati 2 movimenti di Società Banca' })
    expect(useToast().toast.value?.action).toBeUndefined()
  })

  it('goes back to the account without transactions', async () => {
    const router = createAppRouter(createMemoryHistory())
    await router.push(`/impostazioni/conti/${bank.id}/elimina-movimenti`)
    mount(AccountPurgeView, {
      props: { id: bank.id },
      global: {
        plugins: testPlugins(router),
      },
    })
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('account-edit'))
  })

  it('says only what concerns the account', async () => {
    await spend()
    const plain = await mountPurge()
    expect(plain.wrapper.text()).toContain('Saldo di Società Banca')
    expect(plain.wrapper.text()).not.toContain('Saldo di Contanti')
    expect(plain.wrapper.text()).not.toContain('Vedi le ricorrenze')
    expect(plain.wrapper.text()).not.toContain('backup automatico')
    plain.wrapper.unmount()

    await addTransaction({
      kind: 'transfer',
      amountCents: 500,
      date: '2026-11-06',
      accountId: bank.id,
      toAccountId: (await getDefaultAccount())!.id,
      categoryId: null,
      note: '',
    })
    await createRecurrence({
      template: {
        kind: 'income',
        amountCents: 100,
        accountId: bank.id,
        categoryId: 'any',
        note: '',
      },
      freq: 'monthly',
      interval: 1,
      startDate: '2026-09-01',
    })
    patchBackupState({ connected: true })
    const full = await mountPurge()
    expect(full.wrapper.text()).toContain('Saldo di Contanti')
    expect(full.wrapper.text()).toContain('Perde 1 trasferimento con questo conto.')
    expect(full.wrapper.text()).toContain('1 ricorrenza resta attiva')
    expect(full.wrapper.text()).toContain('Il backup automatico di oggi verrà sostituito')
  })

  it('says a copy is saved only when it is', async () => {
    await spend()
    const { wrapper } = await mountPurge()
    const status = () => wrapper.get('[role="status"]').text()
    vi.mocked(exportBackup).mockResolvedValueOnce('cancelled')
    await button(wrapper, 'Esporta backup').trigger('click')
    await flushPromises()
    expect(status()).toBe('Nessuna copia salvata.')

    vi.mocked(exportBackup).mockRejectedValueOnce(new Error('disk'))
    await button(wrapper, 'Esporta backup').trigger('click')
    await flushPromises()
    expect(status()).toBe('Non è stato possibile esportare. Riprova.')

    vi.mocked(exportBackup).mockResolvedValueOnce('done')
    await button(wrapper, 'Esporta backup').trigger('click')
    await flushPromises()
    expect(status()).toBe('Copia salvata.')
  })

  it('asks again when the transactions changed in the meantime', async () => {
    await spend()
    const { wrapper } = await mountPurge()
    await wrapper.get('input').setValue('Società Banca')
    await spend()
    await button(wrapper, 'Elimina 1 movimento').trigger('click')
    await vi.waitFor(() => expect(wrapper.get('[role="alert"]').text()).toContain('I movimenti sono cambiati'))
    await vi.waitFor(() => expect(isDisabled(wrapper, 'Elimina 2 movimenti')).toBe(true))
    expect((wrapper.get('input').element as HTMLInputElement).value).toBe('')
    expect(await db.transactions.count()).toBe(2)
  })
})
