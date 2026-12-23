import type { LinkContext, MonefyChoices } from './monefy-links'
import type { Account, Category, CategoryPreset, ImportLink, PaymentMethod, PaymentPreset, Recurrence, Transaction } from '@/db/schema'
import { describe, expect, it } from 'vitest'
import phIcons from '@/assets/icons/ph.json'
import { ACCOUNT_ICONS } from '@/features/accounts/icons'
import { CATEGORY_ICONS } from '@/features/categories/icons'
import { PAYMENT_ICONS } from '@/features/payments/icons'
import { readCsv } from '@/import/csv'
import { monefyExternalIds, monefyTransferIds } from '@/import/external-id'
import { fixtureText } from '@/import/fixtures/files'
import { readMonefy } from '@/import/monefy'
import { splitByDate } from '@/import/monefy-series'
import {
  accountIconsFor,
  allLinked,
  CATEGORY_ICON_RULES,
  categoryIconFor,
  draftAccountId,
  draftCategoryId,
  draftMethodId,
  draftsOf,
  namesOf,
  settleChoices,
  suggestChoices,
} from './monefy-links'
import { buildMonefyPreview, countMonefy, duplicateGroups, toMonefyPlan, withDuplicates } from './monefy-preview'

const record = { createdAt: '', updatedAt: '', deletedAt: null }

const cash: Account = {
  ...record,
  id: 'cash',
  preset: 'cash',
  type: 'cash',
  icon: 'wallet',
  color: 1,
  initialBalanceCents: 0,
  currency: 'EUR',
  archived: false,
  order: 0,
}

function method(preset: PaymentPreset, order: number): PaymentMethod {
  return {
    ...record,
    id: preset,
    preset,
    icon: 'wallet',
    accountId: 'cash',
    order,
    archived: false,
  }
}

function category(preset: CategoryPreset, kind: Category['kind'], order: number): Category {
  return {
    ...record,
    id: preset,
    preset,
    kind,
    icon: 'tag',
    color: 1,
    order,
    archived: false,
  }
}

function link(kind: ImportLink['kind'], name: string, targetId: string): ImportLink {
  return {
    ...record,
    id: `link-${name}`,
    source: 'monefy',
    kind,
    name,
    targetId,
  }
}

const context: LinkContext = {
  links: [],
  accounts: [cash],
  methods: [
    method('cash', 0),
    method('card', 1),
    method('satispay', 2),
    method('bankTransfer', 3),
  ],
  categories: [
    category('groceries', 'expense', 0),
    category('restaurants', 'expense', 1),
    category('bills', 'expense', 2),
    category('gifts', 'expense', 3),
    category('other', 'expense', 4),
    category('salary', 'income', 0),
    category('otherIncome', 'income', 1),
  ],
}

const reading = readMonefy(readCsv(fixtureText('monefy.csv')))
const names = namesOf(reading.rows, reading.transfers)

describe('namesOf', () => {
  it('counts the accounts, transfers included, and the categories by kind', () => {
    expect(names.accounts.map(name => [name.name, name.count])).toEqual([
      ['Carta Visa', 16],
      ['Cash', 4],
      ['Conto Banca', 4],
      ['Satispay', 1],
    ])
    expect(names.expense.map(name => name.key)).toEqual([
      'abbonamenti',
      'food',
      'benzina',
      'bills',
      'books',
      'caffe',
      'car',
      'eating out',
      'gifts',
    ])
    expect(names.income.map(name => name.name)).toEqual(['Freelance', 'Salary'])
  })
})

describe('suggestChoices', () => {
  it('goes by name, in both languages, then by the defaults of Monefy', () => {
    const choices = suggestChoices(names, context)
    expect(choices.accounts).toEqual({
      'cash': { kind: 'method', methodId: 'cash' },
      'satispay': { kind: 'method', methodId: 'satispay' },
      'carta visa': { kind: 'newAccount' },
      'conto banca': { kind: 'newAccount' },
    })
    expect(choices.expense).toMatchObject({
      'food': { kind: 'category', categoryId: 'groceries' },
      'eating out': { kind: 'category', categoryId: 'restaurants' },
      'bills': { kind: 'category', categoryId: 'bills' },
      'gifts': { kind: 'category', categoryId: 'gifts' },
      'benzina': { kind: 'new' },
      'caffe': { kind: 'new' },
    })
    expect(choices.income).toEqual({
      salary: { kind: 'category', categoryId: 'salary' },
      freelance: { kind: 'new' },
    })
  })

  it('finds an account with its name, and its first payment method', () => {
    const bank: Account = {
      ...cash,
      id: 'bank',
      preset: undefined,
      name: 'Conto banca',
      type: 'bank',
      order: 1,
    }
    const choices = suggestChoices(names, {
      ...context,
      accounts: [cash, bank],
    })
    expect(choices.accounts['conto banca']).toEqual({
      kind: 'newMethod',
      account: { kind: 'existing', accountId: 'bank' },
    })
    const withMethod = suggestChoices(names, {
      ...context,
      accounts: [cash, bank],
      methods: [
        ...context.methods,
        {
          ...method('other', 9),
          id: 'transfer',
          accountId: 'bank',
        },
      ],
    })
    expect(withMethod.accounts['conto banca']).toEqual({ kind: 'method', methodId: 'transfer' })
  })

  it('puts the saved links first, unless what they point to is gone', () => {
    const choices = suggestChoices(names, {
      ...context,
      links: [
        link('account', 'cash', 'card'),
        link('expense', 'food', 'other'),
        link('expense', 'bills', 'gone'),
        link('income', 'freelance', 'otherIncome'),
      ],
    })
    expect(choices.accounts.cash).toEqual({ kind: 'method', methodId: 'card' })
    expect(choices.expense.food).toEqual({ kind: 'category', categoryId: 'other' })
    expect(choices.expense.bills).toEqual({ kind: 'category', categoryId: 'bills' })
    expect(choices.income.freelance).toEqual({ kind: 'category', categoryId: 'otherIncome' })
  })
})

describe('allLinked', () => {
  it('is true only when every name has a saved link that still works', () => {
    expect(allLinked(names, context)).toBe(false)
    const links = [
      ...names.accounts.map(name => link('account', name.key, 'card')),
      ...names.expense.map(name => link('expense', name.key, 'other')),
      ...names.income.map(name => link('income', name.key, 'salary')),
    ]
    expect(allLinked(names, { ...context, links })).toBe(true)
    expect(allLinked(names, {
      ...context,
      links: links.slice(1),
    })).toBe(false)
    expect(allLinked(names, {
      ...context,
      links: links.map(item => item.kind === 'income'
        ? { ...item, targetId: 'other' }
        : item),
    })).toBe(false)
  })
})

describe('settleChoices', () => {
  it('turns a payment method on an account no longer created into a new account', () => {
    expect(settleChoices({
      a: { kind: 'newAccount' },
      b: {
        kind: 'newMethod',
        account: { kind: 'new', key: 'a' },
      },
      c: {
        kind: 'newMethod',
        account: { kind: 'new', key: 'd' },
      },
      d: { kind: 'method', methodId: 'cash' },
    })).toEqual({
      a: { kind: 'newAccount' },
      b: {
        kind: 'newMethod',
        account: { kind: 'new', key: 'a' },
      },
      c: { kind: 'newAccount' },
      d: { kind: 'method', methodId: 'cash' },
    })
  })
})

describe('icons', () => {
  it.each([
    ['Benzina', 'gas-pump'],
    ['Bar/Risto', 'fork-knife'],
    ['Caffè', 'coffee'],
    ['Abbonamenti', 'repeat'],
    ['Mutuo casa', 'house'],
    ['Car', 'car'],
    ['Cartoleria', 'tag'],
    ['Taxes', 'receipt'],
    ['Communications', 'device-mobile'],
    ['Xyz', 'tag'],
  ])('of the category %s is %s', (name, icon) => {
    expect(categoryIconFor(name)).toBe(icon)
  })

  it.each([
    ['Cash', 'wallet', 'wallet'],
    ['Carta Visa', 'credit-card', 'credit-card'],
    ['Bancomat', 'credit-card', 'credit-card'],
    ['Satispay', 'coins', 'device-mobile'],
    ['Conto Banca', 'bank', 'bank'],
  ])('of the account %s are %s and %s', (name, account, methodIcon) => {
    expect(accountIconsFor(name)).toEqual({ account, method: methodIcon })
  })

  it('are in the pickers of the app and drawn in Light', () => {
    const categories = [
      ...CATEGORY_ICON_RULES.map(([icon]) => icon),
      categoryIconFor('Xyz'),
    ]
    const accounts = [
      'Cash',
      'Carta',
      'Satispay',
      'Risparmi',
      'Banca',
    ].map(accountIconsFor)
    const notIn = (icons: string[], list: readonly string[]) => icons.filter(icon => !list.includes(icon))
    expect(notIn(categories, CATEGORY_ICONS)).toEqual([])
    expect(notIn(accounts.map(icons => icons.account), ACCOUNT_ICONS)).toEqual([])
    expect(notIn(accounts.map(icons => icons.method), PAYMENT_ICONS)).toEqual([])
    // 'plus' marks the new ones in the lists of choices (MonefyLinks).
    const used = [
      ...categories,
      ...accounts.flatMap(icons => [icons.account, icons.method]),
      'plus',
    ]
    expect(used.filter(icon => !(`${icon}-light` in phIcons.icons))).toEqual([])
  })
})

describe('draftsOf', () => {
  const choices: MonefyChoices = {
    ...suggestChoices(names, context),
  }
  choices.accounts['carta visa'] = {
    kind: 'newMethod',
    account: { kind: 'new', key: 'conto banca' },
  }
  const drafts = draftsOf(names, choices, context)

  it('drafts the new accounts, payment methods and categories', () => {
    expect(drafts.accounts.map(account => [account.id, account.name, account.icon])).toEqual([
      [
        draftAccountId('conto banca'),
        'Conto Banca',
        'bank',
      ],
    ])
    expect(drafts.methods.map(item => [item.name, item.accountId])).toEqual([
      [
        'Carta Visa',
        draftAccountId('conto banca'),
      ],
      [
        'Conto Banca',
        draftAccountId('conto banca'),
      ],
    ])
    expect(drafts.methodFor.get('cash')).toBe('cash')
    expect(drafts.methodFor.get('carta visa')).toBe(draftMethodId('carta visa'))
    expect(drafts.categoryFor.get('expense|food')).toBe('groceries')
    expect(drafts.categoryFor.get('expense|benzina')).toBe(draftCategoryId('expense', 'benzina'))
    expect(drafts.categories.find(item => item.name === 'Benzina')).toMatchObject({ kind: 'expense', icon: 'gas-pump', order: 6 })
  })

  it('gives the new categories the colors used least', () => {
    const colors = drafts.categories.filter(item => item.kind === 'expense').map(item => item.color)
    expect(colors.slice(0, 4)).toEqual([2, 3, 4, 5])
  })

  it('shortens the names longer than the app takes', () => {
    const long = namesOf([
      { ...reading.rows[0]!, category: 'Una categoria dal nome molto lungo' },
    ], [])
    const [draft] = draftsOf(long, suggestChoices(long, context), context).categories
    expect(draft!.name).toBe('Una categoria dal nome m')
  })
})

describe('the preview', () => {
  async function preview(choices = suggestChoices(names, context), imported = new Set<string>(), recurrences: Recurrence[] = []) {
    const split = splitByDate(reading.rows, '2026-12-19', '2099-12-15')
    const [pastIds, singleIds, transferIds] = await Promise.all([
      monefyExternalIds(split.past),
      monefyExternalIds(split.single),
      monefyTransferIds(reading.transfers),
    ])
    const drafts = draftsOf(names, choices, context)
    const result = buildMonefyPreview({
      past: split.past.map((row, index) => ({ row, id: pastIds[index]! })),
      single: split.single.map((row, index) => ({ row, id: singleIds[index]! })),
      transfers: reading.transfers.map((transfer, index) => ({ transfer, id: transferIds[index]! })),
      series: split.series,
      imported,
      drafts,
      methods: [
        ...context.methods,
        ...drafts.methods,
      ],
      recurrences,
      today: '2026-12-19',
    })
    return { result, drafts, pastIds }
  }

  it('shows the movements with their links, the future one not ticked', async () => {
    const { result } = await preview()
    expect(result.rows).toHaveLength(11)
    expect(result.rows[0]).toMatchObject({
      future: true,
      include: false,
      categoryId: 'gifts',
      methodId: 'cash',
    })
    const fuel = result.rows.find(row => row.row.description === 'Distributore')!
    expect(fuel).toMatchObject({
      kind: 'expense',
      include: true,
      categoryId: draftCategoryId('expense', 'benzina'),
      methodId: draftMethodId('carta visa'),
      accountId: draftAccountId('carta visa'),
    })
    expect(countMonefy(result)).toEqual({
      add: 10,
      merge: 0,
      transfers: 1,
      series: 1,
    })
  })

  it('proposes the series and the transfer', async () => {
    const { result } = await preview()
    expect(result.series).toHaveLength(1)
    expect(result.series[0]).toMatchObject({
      kind: 'expense',
      categoryId: draftCategoryId('expense', 'abbonamenti'),
      methodId: draftMethodId('carta visa'),
      include: true,
    })
    expect(result.transfers[0]).toMatchObject({
      fromMethodId: draftMethodId('conto banca'),
      toMethodId: 'cash',
      include: true,
      sameAccount: false,
    })
  })

  it('leaves out a transfer between two accounts of Monefy on one account of Soldo', async () => {
    const choices = suggestChoices(names, context)
    choices.accounts['conto banca'] = { kind: 'method', methodId: 'bankTransfer' }
    const { result } = await preview(choices)
    expect(result.transfers[0]).toMatchObject({ include: false, sameAccount: true })
  })

  it('does not propose again a series already in Soldo', async () => {
    const choices = suggestChoices(names, context)
    choices.accounts['carta visa'] = { kind: 'method', methodId: 'card' }
    choices.expense.abbonamenti = { kind: 'category', categoryId: 'other' }
    const series: Recurrence = {
      ...record,
      id: 'streaming',
      template: {
        kind: 'expense',
        amountCents: 999,
        currency: 'EUR',
        accountId: 'cash',
        paymentMethodId: 'card',
        categoryId: 'other',
        note: '',
      },
      freq: 'monthly',
      interval: 1,
      startDate: '2026-01-15',
    }
    expect((await preview(choices, new Set(), [series])).result.series).toEqual([])
  })

  it('counts what was imported before', async () => {
    const first = await preview()
    const { result } = await preview(undefined, new Set([...first.pastIds, first.result.transfers[0]!.key]))
    expect(result.rows.map(row => row.row.description)).toEqual(['Matrimonio'])
    expect(result.importedCount).toBe(11)
  })

  it('merges with what was typed by hand, account by account', async () => {
    const { result } = await preview()
    const groups = duplicateGroups(result.rows)
    expect([
      ...groups.keys(),
    ]).toEqual(['cash'])
    expect(groups.get('cash')!.map(row => row.row.description)).toEqual(['', 'Mercato', 'Mercato'])
    const typed = {
      id: 'typed',
      kind: 'expense',
      amountCents: 2340,
      date: '2026-01-03',
    } as Transaction
    const rows = withDuplicates(result.rows, new Map([
      [groups.get('cash')![0]!.key, typed],
    ]))
    expect(countMonefy({ ...result, rows })).toMatchObject({ add: 9, merge: 1 })
  })
})

describe('toMonefyPlan', () => {
  it('creates only the drafts used, and keeps the links', async () => {
    const split = splitByDate(reading.rows, '2026-12-19', '2099-12-15')
    const ids = await monefyExternalIds(split.past)
    const transferIds = await monefyTransferIds(reading.transfers)
    const choices = suggestChoices(names, context)
    const drafts = draftsOf(names, choices, context)
    const preview = buildMonefyPreview({
      past: split.past.map((row, index) => ({ row, id: ids[index]! })),
      single: [],
      transfers: reading.transfers.map((transfer, index) => ({ transfer, id: transferIds[index]! })),
      series: [],
      imported: new Set(),
      drafts,
      methods: [
        ...context.methods,
        ...drafts.methods,
      ],
      recurrences: [],
      today: '2026-12-19',
    })
    const plan = toMonefyPlan(preview, drafts, names)
    expect(plan.add).toHaveLength(10)
    expect(plan.transfers).toHaveLength(1)
    expect(plan.accounts.map(account => account.name).sort()).toEqual(['Carta Visa', 'Conto Banca'])
    expect(plan.methods.map(item => [item.name, item.account])).toEqual([
      [
        'Carta Visa',
        {
          key: draftAccountId('carta visa'),
        },
      ],
      [
        'Conto Banca',
        {
          key: draftAccountId('conto banca'),
        },
      ],
    ])
    // «Abbonamenti» is only in the series, left out here: no category for it.
    expect(plan.categories.map(item => item.name).sort()).toEqual([
      'Benzina',
      'Books',
      'Caffè',
      'Car',
      'Freelance',
    ])
    expect(plan.links).toContainEqual({
      kind: 'account',
      name: 'cash',
      target: { id: 'cash' },
    })
    expect(plan.links).toContainEqual({
      kind: 'expense',
      name: 'benzina',
      target: {
        key: draftCategoryId('expense', 'benzina'),
      },
    })
    expect(plan.links.some(item => item.name === 'abbonamenti')).toBe(false)
    expect(plan.add.find(row => row.note === 'Distributore')).toMatchObject({
      amountCents: -6000,
      category: {
        key: draftCategoryId('expense', 'benzina'),
      },
      method: {
        key: draftMethodId('carta visa'),
      },
    })
  })
})
