import type { Category, ImportLink, Transaction } from '@/db/schema'
import { describe, expect, it } from 'vitest'
import {
  categoryDraftsOf,
  categoryKey,
  categoryNamesOf,
  hasNewCategory,
  suggestFileCategoryChoices,
} from './category-links'
import { buildPreview, countPreview, recategorize, toPlan, withRule } from './preview'

const rows = [
  {
    line: 1,
    date: '2026-03-02',
    amountCents: -4590,
    description: 'POS ESSELUNGA MILANO',
  },
  {
    line: 2,
    date: '2026-03-05',
    amountCents: 185000,
    description: 'ACME SRL',
  },
  {
    line: 3,
    date: '2026-03-07',
    amountCents: -120,
    description: 'BAR SPORT',
  },
  {
    line: 4,
    date: '2026-03-10',
    amountCents: -1299,
    description: 'NETFLIX.COM',
  },
]
const ids = ['a', 'b', 'c', 'd']
const fallbacks = { expense: 'other', income: 'otherIncome' }
const typed = {
  id: 'coffee',
  kind: 'expense',
  amountCents: 120,
  date: '2026-03-06',
  note: 'Caffè',
} as Transaction

function preview() {
  return buildPreview({
    rows,
    ids,
    imported: new Set(['d']),
    duplicates: new Map([
      ['c', typed],
    ]),
    rules: [
      { pattern: 'esselunga', kind: 'expense', categoryId: 'groceries' },
    ],
    fallbacks,
  })
}

describe('buildPreview', () => {
  it('leaves out what was imported, newest first, with categories from the rules', () => {
    const result = preview()
    expect(result.importedCount).toBe(1)
    expect(result.rows.map(row => [
      row.key,
      row.kind,
      row.categoryId,
      row.merge,
    ])).toEqual([
      ['c', 'expense', 'other', true],
      ['b', 'income', 'otherIncome', false],
      ['a', 'expense', 'groceries', false],
    ])
    expect(countPreview(result.rows)).toEqual({ add: 2, merge: 1 })
  })
})

describe('rules in the preview', () => {
  it('a new rule changes the rows not chosen by hand', () => {
    const { rows: previewRows } = preview()
    const chosen = previewRows.map(row => row.key === 'b'
      ? { ...row, manual: true, categoryId: 'refunds' }
      : row)
    const rules = withRule([], { pattern: 'acme', kind: 'income', categoryId: 'salary' })
    const again = recategorize(chosen, withRule(rules, { pattern: 'BAR', kind: 'expense', categoryId: 'restaurants' }), fallbacks)
    expect(again.map(row => row.categoryId)).toEqual(['restaurants', 'refunds', 'other'])
  })

  it('keeps one rule per keyword and kind', () => {
    const rules = withRule([
      { pattern: 'Bar', kind: 'expense', categoryId: 'a' },
    ], { pattern: 'bar', kind: 'expense', categoryId: 'b' })
    expect(rules).toEqual([
      { pattern: 'bar', kind: 'expense', categoryId: 'b' },
    ])
  })
})

describe('toPlan', () => {
  it('adds, merges and leaves out as chosen', () => {
    const { rows: previewRows } = preview()
    const chosen = previewRows.map(row => row.key === 'a'
      ? { ...row, include: false }
      : row)
    const preset = {
      signature: 's',
      mapping: {
        date: 0,
        description: 1,
        amount: { kind: 'single' as const, column: 2 },
      },
      dateFormat: 'dmy' as const,
    }
    expect(toPlan('bank', chosen, [], preset)).toEqual({
      accountId: 'bank',
      add: [
        {
          externalId: 'b',
          date: '2026-03-05',
          amountCents: 185000,
          note: 'ACME SRL',
          categoryId: 'otherIncome',
        },
      ],
      merge: [
        { transactionId: 'coffee', externalId: 'c' },
      ],
      rules: [],
      preset,
    })
    const unmerged = previewRows.map(row => row.key === 'c'
      ? { ...row, merge: false }
      : row)
    expect(toPlan('bank', unmerged, []).add.map(row => row.externalId)).toEqual(['c', 'b', 'a'])
  })
})

describe('categories from the file', () => {
  const existingCategories: Category[] = [
    {
      id: 'groceries',
      kind: 'expense',
      preset: 'groceries',
      icon: 'shopping-cart',
      color: 1,
      order: 0,
      archived: false,
      createdAt: '',
      updatedAt: '',
      deletedAt: null,
    },
    {
      id: 'salary',
      kind: 'income',
      preset: 'salary',
      icon: 'hand-coins',
      color: 7,
      order: 0,
      archived: false,
      createdAt: '',
      updatedAt: '',
      deletedAt: null,
    },
  ]

  it('matches saved links and preset names in Italian and English, and flags unknown ones as new', () => {
    const fileRows = [
      {
        line: 1,
        date: '2026-03-02',
        amountCents: -4590,
        description: 'Esselunga',
        category: 'Supermercato',
      },
      {
        line: 2,
        date: '2026-03-03',
        amountCents: -1200,
        description: 'Virgin Active',
        category: 'Palestra',
      },
      {
        line: 3,
        date: '2026-03-04',
        amountCents: -2500,
        description: 'Coop',
        category: 'Groceries',
      },
      {
        line: 4,
        date: '2026-03-05',
        amountCents: 185000,
        description: 'Acme',
        category: 'Stipendio',
      },
    ]
    const names = categoryNamesOf(fileRows)
    const links: ImportLink[] = [
      {
        id: 'l1',
        source: 'file',
        kind: 'expense',
        name: 'supermercato',
        targetId: 'groceries',
        createdAt: '',
        updatedAt: '',
        deletedAt: null,
      },
    ]
    const choices = suggestFileCategoryChoices(names, { links, categories: existingCategories })
    expect(choices).toEqual({
      expense: {
        supermercato: { kind: 'category', categoryId: 'groceries' },
        groceries: { kind: 'category', categoryId: 'groceries' },
        palestra: { kind: 'new' },
      },
      income: {
        stipendio: { kind: 'category', categoryId: 'salary' },
      },
    })
    expect(hasNewCategory(names, choices)).toBe(true)

    const drafts = categoryDraftsOf(names, choices, existingCategories)
    expect(drafts.categories).toHaveLength(1)
    expect(drafts.categories[0]).toMatchObject({
      id: 'new:expense|palestra',
      kind: 'expense',
      name: 'Palestra',
      icon: 'barbell',
    })
  })

  it('gives priority to saved rules over the file category and keeps file categories on recategorize', () => {
    const fileRows = [
      {
        line: 1,
        date: '2026-03-02',
        amountCents: -4590,
        description: 'ESSELUNGA',
        category: 'Altro negozio',
      },
      {
        line: 2,
        date: '2026-03-03',
        amountCents: -5000,
        description: 'VIRGIN ACTIVE',
        category: 'Palestra',
      },
      {
        line: 3,
        date: '2026-03-04',
        amountCents: -120,
        description: 'BAR SPORT',
      },
    ]
    const fileCategories = new Map<string, string>([
      [
        categoryKey('expense', 'Altro negozio'),
        'new:expense|altro negozio',
      ],
      [
        categoryKey('expense', 'Palestra'),
        'new:expense|palestra',
      ],
    ])
    const rules = [
      { pattern: 'esselunga', kind: 'expense' as const, categoryId: 'groceries' },
    ]
    const result = buildPreview({
      rows: fileRows,
      ids: ['a', 'b', 'c'],
      imported: new Set(),
      duplicates: new Map(),
      rules,
      fallbacks,
      fileCategories,
    })
    expect(result.rows.map(row => [row.key, row.categoryId])).toEqual([
      ['c', 'other'],
      ['b', 'new:expense|palestra'],
      ['a', 'groceries'],
    ])

    const updated = recategorize(
      result.rows,
      [
        { pattern: 'bar sport', kind: 'expense', categoryId: 'restaurants' },
        ...rules,
      ],
      fallbacks,
      fileCategories,
    )
    expect(updated.map(row => [row.key, row.categoryId])).toEqual([
      ['c', 'restaurants'],
      ['b', 'new:expense|palestra'],
      ['a', 'groceries'],
    ])
  })

  it('creates only draft categories actually used by included rows or rules', () => {
    const fileRows = [
      {
        line: 1,
        date: '2026-03-02',
        amountCents: -5000,
        description: 'VIRGIN',
        category: 'Palestra',
      },
      {
        line: 2,
        date: '2026-03-03',
        amountCents: -999,
        description: 'NETFLIX',
        category: 'Streaming',
      },
    ]
    const names = categoryNamesOf(fileRows)
    const choices = suggestFileCategoryChoices(names, { links: [], categories: existingCategories })
    const drafts = categoryDraftsOf(names, choices, existingCategories)
    const built = buildPreview({
      rows: fileRows,
      ids: ['a', 'b'],
      imported: new Set(),
      duplicates: new Map(),
      rules: [],
      fallbacks,
      fileCategories: drafts.categoryFor,
    })
    // Exclude Netflix: Streaming must neither be created nor linked.
    const edited = built.rows.map(row => row.key === 'b'
      ? { ...row, include: false }
      : row)
    const builtPlan = toPlan('bank', edited, [], undefined, drafts)
    expect(builtPlan.categories?.map(category => category.name)).toEqual(['Palestra'])
    expect(builtPlan.links).toEqual([
      { kind: 'expense', name: 'palestra', targetId: 'new:expense|palestra' },
    ])
  })
})
