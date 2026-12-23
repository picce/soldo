import type { MonefyPlan } from './monefy'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../database'
import { setClock } from '../records'
import { seedDefaults } from '../seed'
import { listAccounts } from './accounts'
import { listCategories } from './categories'
import { commitMonefyImport, listImportLinks, undoMonefyImport } from './monefy'
import { listPaymentMethods } from './payment-methods'
import { generateDueOccurrences, listRecurrences } from './recurrences'
import { addTransaction } from './transactions'

let tick = 0
let cashAccount: string
let methods: Record<string, string>
let categories: Record<string, string>

beforeEach(async () => {
  await Promise.all(db.tables.map(table => table.clear()))
  tick = 0
  setClock(() => new Date(Date.UTC(2026, 11, 20, 12, 0, tick++)))
  await seedDefaults()
  cashAccount = (await db.accounts.toArray())[0]!.id
  methods = Object.fromEntries((await db.paymentMethods.toArray()).map(method => [method.preset!, method.id]))
  categories = Object.fromEntries((await db.categories.toArray()).map(category => [category.preset!, category.id]))
})

afterEach(() => setClock())

/** «Cash» on Contanti; a new account «Conto Banca» with its payment; a new category «Benzina». */
function plan(overrides: Partial<MonefyPlan> = {}): MonefyPlan {
  return {
    accounts: [
      {
        key: 'conto banca',
        name: 'Conto Banca',
        icon: 'bank',
        color: 2,
      },
    ],
    methods: [
      {
        key: 'conto banca',
        name: 'Conto Banca',
        icon: 'bank',
        account: { key: 'conto banca' },
      },
    ],
    categories: [
      {
        key: 'expense|benzina',
        kind: 'expense',
        name: 'Benzina',
        icon: 'gas-pump',
        color: 3,
      },
    ],
    add: [
      {
        externalId: 'mfy1:a',
        date: '2026-01-03',
        amountCents: -2340,
        note: 'Mercato',
        category: { id: categories.groceries! },
        method: { id: methods.cash! },
      },
      {
        externalId: 'mfy1:b',
        date: '2026-02-02',
        amountCents: -6000,
        note: 'Distributore',
        category: { key: 'expense|benzina' },
        method: { key: 'conto banca' },
      },
      {
        externalId: 'mfy1:c',
        date: '2026-01-10',
        amountCents: 215_075,
        note: 'Stipendio',
        category: { id: categories.salary! },
        method: { key: 'conto banca' },
      },
    ],
    transfers: [
      {
        externalId: 'mfy1:t',
        date: '2026-01-20',
        amountCents: 20_000,
        note: 'Prelievo',
        from: { key: 'conto banca' },
        to: { id: methods.cash! },
      },
    ],
    recurrences: [
      {
        amountCents: -999,
        note: 'Streaming',
        category: { key: 'expense|benzina' },
        method: { key: 'conto banca' },
        freq: 'monthly',
        interval: 1,
        startDate: '2027-01-15',
      },
    ],
    merge: [],
    links: [
      {
        kind: 'account',
        name: 'cash',
        target: { id: methods.cash! },
      },
      {
        kind: 'account',
        name: 'conto banca',
        target: { key: 'conto banca' },
      },
      {
        kind: 'expense',
        name: 'benzina',
        target: { key: 'expense|benzina' },
      },
      {
        kind: 'expense',
        name: 'food',
        target: { id: categories.groceries! },
      },
    ],
    ...overrides,
  }
}

describe('commitMonefyImport', () => {
  it('creates what is new and adds the movements where the links say', async () => {
    await commitMonefyImport(plan())
    const bank = (await listAccounts()).find(account => account.name === 'Conto Banca')!
    expect(bank).toMatchObject({ type: 'bank', initialBalanceCents: 0 })
    const bankMethod = (await listPaymentMethods()).find(method => method.name === 'Conto Banca')!
    expect(bankMethod.accountId).toBe(bank.id)
    const fuel = (await listCategories({ kind: 'expense' })).find(category => category.name === 'Benzina')!
    expect(fuel).toMatchObject({ icon: 'gas-pump', color: 3 })

    const byId = new Map((await db.transactions.toArray()).map(transaction => [transaction.externalId, transaction]))
    expect(byId.get('mfy1:a')).toMatchObject({
      kind: 'expense',
      amountCents: 2340,
      accountId: cashAccount,
      paymentMethodId: methods.cash,
      categoryId: categories.groceries,
      source: 'import',
      note: 'Mercato',
    })
    expect(byId.get('mfy1:b')).toMatchObject({
      kind: 'expense',
      accountId: bank.id,
      paymentMethodId: bankMethod.id,
      categoryId: fuel.id,
    })
    expect(byId.get('mfy1:c')).toMatchObject({
      kind: 'income',
      amountCents: 215_075,
      accountId: bank.id,
      categoryId: categories.salary,
    })
    expect(byId.get('mfy1:c')!.paymentMethodId).toBeUndefined()
    expect(byId.get('mfy1:t')).toMatchObject({
      kind: 'transfer',
      amountCents: 20_000,
      accountId: bank.id,
      toAccountId: cashAccount,
      categoryId: null,
    })
  })

  it('creates the series, which start after today', async () => {
    await commitMonefyImport(plan())
    const [recurrence] = await listRecurrences()
    expect(recurrence).toMatchObject({ freq: 'monthly', interval: 1, startDate: '2027-01-15' })
    expect(recurrence!.template).toMatchObject({ kind: 'expense', amountCents: 999, note: 'Streaming' })
    expect(recurrence!.template.paymentMethodId).toBeDefined()
    expect(await generateDueOccurrences('2026-12-20')).toEqual([])
  })

  it('leaves out a transfer within one account', async () => {
    await commitMonefyImport(plan({
      transfers: [
        {
          externalId: 'mfy1:t',
          date: '2026-01-20',
          amountCents: 500,
          note: '',
          from: { id: methods.card! },
          to: { id: methods.cash! },
        },
      ],
    }))
    expect(await db.transactions.where('externalId').equals('mfy1:t').count()).toBe(0)
  })

  it('keeps the links, and changes those chosen again', async () => {
    await commitMonefyImport(plan())
    const links = await listImportLinks()
    expect(links.map(link => `${link.kind}:${link.name}`).sort()).toEqual([
      'account:cash',
      'account:conto banca',
      'expense:benzina',
      'expense:food',
    ])

    const result = await commitMonefyImport(plan({
      accounts: [],
      methods: [],
      categories: [],
      add: [],
      transfers: [],
      recurrences: [],
      links: [
        {
          kind: 'expense',
          name: 'food',
          target: { id: categories.restaurants! },
        },
      ],
    }))
    expect((await listImportLinks()).find(link => link.name === 'food')!.targetId).toBe(categories.restaurants)
    await undoMonefyImport(result)
    expect((await listImportLinks()).find(link => link.name === 'food')!.targetId).toBe(categories.groceries)
  })

  it('merges a movement typed by hand', async () => {
    const typed = await addTransaction({
      kind: 'expense',
      amountCents: 2340,
      date: '2026-01-04',
      accountId: cashAccount,
      categoryId: categories.groceries!,
      note: '',
    })
    const result = await commitMonefyImport(plan({
      add: [],
      merge: [
        { transactionId: typed.id, externalId: 'mfy1:a' },
      ],
    }))
    expect((await db.transactions.get(typed.id))!.externalId).toBe('mfy1:a')
    await undoMonefyImport(result)
    expect((await db.transactions.get(typed.id))!.externalId).toBeUndefined()
  })

  it('adds nothing when a row is wrong', async () => {
    await expect(commitMonefyImport(plan({
      add: [
        {
          externalId: 'mfy1:x',
          date: '2026-02-30',
          amountCents: -100,
          note: '',
          category: { id: categories.other! },
          method: { id: methods.cash! },
        },
      ],
    }))).rejects.toThrow(RangeError)
    await expect(commitMonefyImport(plan({
      add: [
        {
          externalId: 'mfy1:x',
          date: '2026-02-01',
          amountCents: -100,
          note: '',
          category: { key: 'missing' },
          method: { id: methods.cash! },
        },
      ],
    }))).rejects.toThrow(RangeError)
    expect(await db.transactions.count()).toBe(0)
    expect(await db.accounts.count()).toBe(1)
    expect(await db.categories.count()).toBe(16)
    expect(await db.importLinks.count()).toBe(0)
  })
})

describe('undoMonefyImport', () => {
  it('takes away everything the import added or created', async () => {
    const result = await commitMonefyImport(plan())
    await undoMonefyImport(result)
    expect(await db.transactions.count()).toBe(0)
    expect(await db.recurrences.count()).toBe(0)
    expect(await db.accounts.count()).toBe(1)
    expect(await db.paymentMethods.count()).toBe(5)
    expect(await db.categories.count()).toBe(16)
    expect(await db.importLinks.count()).toBe(0)
  })

  it('so the same import can be done again', async () => {
    await undoMonefyImport(await commitMonefyImport(plan()))
    await commitMonefyImport(plan())
    expect(await db.transactions.count()).toBe(4)
  })
})
