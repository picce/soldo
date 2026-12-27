import type { Account, Category, CategoryKind, CategoryPreset, ImportLink, PaletteColor, PaymentMethod } from '@/db/schema'
import type { MonefyRow, MonefyTransfer } from '@/import/monefy'
import { PALETTE_COLORS } from '@/components/palette'
import { MAX_ACCOUNT_NAME } from '@/db/repositories/accounts'
import { MAX_CATEGORY_NAME } from '@/db/repositories/categories'
import { MAX_PAYMENT_METHOD_NAME } from '@/db/repositories/payment-methods'
import { DEFAULT_CURRENCY } from '@/db/schema'
import { normalizeText } from '@/domain/search'
import { i18n, SUPPORTED_LOCALES } from '@/i18n'
import { nameKey } from '@/import/monefy'

/**
 * Where the names of Monefy go in Soldo (docs/specs/released/import-da-monefy.md, "Abbinamenti"): each
 * account to a payment method, which brings its account; each category to a category of the
 * same kind. What does not exist yet is a draft, with an id that starts with `new:`, so the
 * preview can show it before the import creates it.
 */

export interface MonefyName {
  /** The name normalized (nameKey): the key of the links. */
  key: string
  /** The name as Monefy writes it, the first time it appears. */
  name: string
  /** Movements with it. */
  count: number
}

export interface MonefyNames {
  accounts: MonefyName[]
  expense: MonefyName[]
  income: MonefyName[]
}

/** An account of the database, or the one created for another name of Monefy (its key). */
export type AccountTarget = { kind: 'existing', accountId: string } | { kind: 'new', key: string }

export type AccountChoice
  = | { kind: 'method', methodId: string }
    /** A payment method with the name of Monefy, on an account. */
    | { kind: 'newMethod', account: AccountTarget }
    /** An account with the name of Monefy, and its payment method. */
    | { kind: 'newAccount' }

export type CategoryChoice = { kind: 'category', categoryId: string } | { kind: 'new' }

export interface MonefyChoices {
  accounts: Record<string, AccountChoice>
  expense: Record<string, CategoryChoice>
  income: Record<string, CategoryChoice>
}

/** What the database holds: active records only. */
export interface LinkContext {
  links: readonly ImportLink[]
  accounts: readonly Account[]
  methods: readonly PaymentMethod[]
  categories: readonly Category[]
}

export const DRAFT = 'new:'

export const draftAccountId = (key: string) => `${DRAFT}account|${key}`
export const draftMethodId = (key: string) => `${DRAFT}method|${key}`
export const draftCategoryId = (kind: CategoryKind, key: string) => `${DRAFT}${kind}|${key}`

export function isDraft(id: string): boolean {
  return id.startsWith(DRAFT)
}

function count(names: Map<string, MonefyName>, name: string) {
  const key = nameKey(name)
  const found = names.get(key)
  if (found)
    found.count++
  else
    names.set(key, { key, name, count: 1 })
}

const byUse = (a: MonefyName, b: MonefyName) => b.count - a.count || a.name.localeCompare(b.name)

/** The accounts and the categories of the export, the most used first. */
export function namesOf(rows: readonly MonefyRow[], transfers: readonly MonefyTransfer[]): MonefyNames {
  const accounts = new Map<string, MonefyName>()
  const expense = new Map<string, MonefyName>()
  const income = new Map<string, MonefyName>()
  for (const row of rows) {
    count(accounts, row.account)
    count(row.amountCents < 0
      ? expense
      : income, row.category)
  }
  for (const transfer of transfers) {
    count(accounts, transfer.from)
    count(accounts, transfer.to)
  }
  return {
    accounts: [
      ...accounts.values(),
    ].sort(byUse),
    expense: [
      ...expense.values(),
    ].sort(byUse),
    income: [
      ...income.values(),
    ].sort(byUse),
  }
}

/** Every name a record answers to: its own, or its default name in each language of the app. */
export function namesOfRecord(group: 'categories' | 'accounts' | 'payments', record: { name?: string, preset?: string }): string[] {
  if (record.name) {
    return [
      normalizeText(record.name),
    ]
  }
  if (!record.preset)
    return []
  return SUPPORTED_LOCALES.map(locale => normalizeText(i18n.global.t(`presets.${group}.${record.preset}`, {}, { locale })))
}

/**
 * The default categories of Monefy that have another name in Soldo; the others (Bills, Health,
 * Transport, …) already match a default category of Soldo by name. The Italian names of Monefy
 * are not verified on an export.
 */
const MONEFY_DEFAULTS: Record<string, CategoryPreset> = {
  'food': 'groceries',
  'eating out': 'restaurants',
  'house': 'home',
  'entertainment': 'leisure',
  'cibo': 'groceries',
  'mangiare fuori': 'restaurants',
  'intrattenimento': 'leisure',
  'abbigliamento': 'clothes',
}

function linkTarget(context: LinkContext, kind: ImportLink['kind'], key: string): string | undefined {
  return context.links.find(link => link.kind === kind && link.name === key && link.deletedAt === null)?.targetId
}

function firstMethodOf(context: LinkContext, accountId: string): PaymentMethod | undefined {
  return context.methods
    .filter(method => method.accountId === accountId)
    .sort((a, b) => a.order - b.order)[0]
}

export function suggestAccountChoice(name: MonefyName, context: LinkContext): AccountChoice {
  const saved = linkTarget(context, 'account', name.key)
  if (saved && context.methods.some(method => method.id === saved))
    return { kind: 'method', methodId: saved }
  const method = context.methods.find(item => namesOfRecord('payments', item).includes(name.key))
  if (method)
    return { kind: 'method', methodId: method.id }
  const account = context.accounts.find(item => namesOfRecord('accounts', item).includes(name.key))
  if (account) {
    const first = firstMethodOf(context, account.id)
    return first
      ? { kind: 'method', methodId: first.id }
      : {
          kind: 'newMethod',
          account: { kind: 'existing', accountId: account.id },
        }
  }
  return { kind: 'newAccount' }
}

export function suggestCategoryChoice(name: MonefyName, kind: CategoryKind, context: LinkContext): CategoryChoice {
  const ofKind = context.categories.filter(category => category.kind === kind)
  const saved = linkTarget(context, kind, name.key)
  if (saved && ofKind.some(category => category.id === saved))
    return { kind: 'category', categoryId: saved }
  const same = ofKind.find(category => namesOfRecord('categories', category).includes(name.key))
  if (same)
    return { kind: 'category', categoryId: same.id }
  const preset = MONEFY_DEFAULTS[name.key]
  const known = preset && ofKind.find(category => category.preset === preset)
  if (known)
    return { kind: 'category', categoryId: known.id }
  return { kind: 'new' }
}

/** A payment method on the new account of a name that no longer creates one gets its own account. */
export function settleChoices(choices: MonefyChoices['accounts']): MonefyChoices['accounts'] {
  const settled: MonefyChoices['accounts'] = {}
  for (const [key, choice] of Object.entries(choices)) {
    settled[key] = choice.kind === 'newMethod' && choice.account.kind === 'new' && choices[choice.account.key]?.kind !== 'newAccount'
      ? { kind: 'newAccount' }
      : choice
  }
  return settled
}

export function suggestChoices(names: MonefyNames, context: LinkContext): MonefyChoices {
  return {
    accounts: Object.fromEntries(names.accounts.map(name => [
      name.key,
      suggestAccountChoice(name, context),
    ])),
    expense: Object.fromEntries(names.expense.map(name => [
      name.key,
      suggestCategoryChoice(name, 'expense', context),
    ])),
    income: Object.fromEntries(names.income.map(name => [
      name.key,
      suggestCategoryChoice(name, 'income', context),
    ])),
  }
}

/** True when every name of the export has a saved link to something still there: no need to ask. */
export function allLinked(names: MonefyNames, context: LinkContext): boolean {
  const methods = new Set(context.methods.map(method => method.id))
  const categories = new Set(context.categories.map(category => `${category.kind}|${category.id}`))
  const saved = (kind: ImportLink['kind'], key: string) => linkTarget(context, kind, key) ?? ''
  return names.accounts.every(name => methods.has(saved('account', name.key)))
    && names.expense.every(name => categories.has(`expense|${saved('expense', name.key)}`))
    && names.income.every(name => categories.has(`income|${saved('income', name.key)}`))
}

/**
 * Keywords and the icon they bring. A keyword matches the start of a word of the name; one
 * that ends with `=` matches only the whole word.
 */
type IconRule = readonly [icon: string, keywords: readonly string[]]

/** Icons of new categories, all in the picker (src/features/categories/icons.ts). */
export const CATEGORY_ICON_RULES: readonly IconRule[] = [
  [
    'fork-knife',
    [
      'risto',
      'restaurant',
      'eating',
      'mangiare',
      'pizz',
      'pranz',
      'cena',
      'sushi',
    ],
  ],
  [
    'coffee',
    [
      'caff',
      'coffee',
      'bar=',
      'colazion',
      'breakfast',
    ],
  ],
  [
    'shopping-cart',
    [
      'spesa',
      'food',
      'cibo',
      'grocer',
      'supermerc',
      'aliment',
    ],
  ],
  [
    'gas-pump',
    [
      'benz',
      'carbur',
      'fuel',
      'gasol',
      'diesel',
      'petrol',
      'gas=',
    ],
  ],
  [
    'car',
    [
      'auto',
      'car=',
      'cars=',
      'macchin',
      'taxi',
      'parchegg',
      'parking',
      'pedagg',
      'moto',
    ],
  ],
  [
    'train',
    ['treno', 'train', 'metro'],
  ],
  [
    'bus',
    ['bus', 'transport', 'traspor'],
  ],
  [
    'bicycle',
    ['bici', 'bike'],
  ],
  [
    'airplane-tilt',
    [
      'viagg',
      'travel',
      'vacanz',
      'holiday',
      'volo',
      'flight',
    ],
  ],
  [
    'house',
    [
      'casa',
      'home',
      'house',
      'mutuo',
      'mortgage',
      'affitto',
      'rent',
      'fornitur',
      'arred',
      'furniture',
      'condomin',
    ],
  ],
  [
    'lightning',
    [
      'bollett',
      'bill',
      'luce',
      'electric',
      'utilit',
      'energ',
    ],
  ],
  [
    'device-mobile',
    [
      'telefon',
      'phone',
      'communicat',
      'comunicaz',
      'internet',
      'mobile',
      'cellular',
    ],
  ],
  [
    'repeat',
    ['abbonam', 'subscript', 'streaming'],
  ],
  [
    'receipt',
    [
      'tass',
      'tax',
      'impost',
      'f24',
      'contab',
      'commercialist',
      'accountant',
    ],
  ],
  [
    'pill',
    ['farmac', 'pharma', 'medic'],
  ],
  [
    'first-aid',
    [
      'salute',
      'health',
      'doctor',
      'dentist',
      'ospedal',
      'visit',
    ],
  ],
  [
    'barbell',
    [
      'sport',
      'palestr',
      'gym',
      'fitness',
      'calcio',
      'piscin',
    ],
  ],
  [
    'popcorn',
    [
      'svago',
      'entertain',
      'cinema',
      'divertim',
      'leisure',
    ],
  ],
  [
    'television',
    ['tv=', 'netflix', 'televis'],
  ],
  [
    'game-controller',
    ['game', 'gioc', 'videog'],
  ],
  [
    'music-notes',
    ['music', 'concert'],
  ],
  [
    'book-open',
    ['book', 'libr', 'fumett'],
  ],
  [
    'graduation-cap',
    [
      'scuol',
      'school',
      'corso',
      'course',
      'universit',
      'formazion',
      'educat',
    ],
  ],
  [
    'baby',
    ['bambin', 'baby', 'figli', 'kid'],
  ],
  [
    'paw-print',
    [
      'animal',
      'pet',
      'cane',
      'gatto',
      'dog',
      'cat=',
      'cats=',
      'veterin',
    ],
  ],
  [
    't-shirt',
    [
      'vestit',
      'abbigliam',
      'cloth',
      'scarpe',
      'shoes',
      'moda',
    ],
  ],
  [
    'gift',
    ['regal', 'gift'],
  ],
  [
    'shopping-bag',
    ['shopping', 'acquist'],
  ],
  [
    'heart',
    [
      'igien',
      'toilet',
      'cosmet',
      'beauty',
      'bellezz',
      'parrucch',
      'hair',
    ],
  ],
  [
    'briefcase',
    [
      'ufficio',
      'office',
      'lavoro',
      'work',
      'freelanc',
      'consulen',
      'fattur',
      'invoice',
    ],
  ],
  [
    'hand-coins',
    ['stipend', 'salar', 'paga', 'wage'],
  ],
  [
    'piggy-bank',
    ['rispar', 'saving', 'deposit'],
  ],
  [
    'bank',
    [
      'banca',
      'bank',
      'prestit',
      'loan',
      'interess',
      'interest',
    ],
  ],
]

function iconFrom(rules: readonly IconRule[], name: string): string | undefined {
  const words = normalizeText(name).split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  const matches = (word: string, keyword: string) => keyword.endsWith('=')
    ? word === keyword.slice(0, -1)
    : word.startsWith(keyword)
  return rules.find(([, keywords]) => keywords.some(keyword => words.some(word => matches(word, keyword))))?.[0]
}

/** The icon of a new category from its name; a neutral one when the name says nothing. */
export function categoryIconFor(name: string): string {
  return iconFrom(CATEGORY_ICON_RULES, name) ?? 'tag'
}

const ACCOUNT_KIND_RULES: readonly IconRule[] = [
  [
    'cash',
    [
      'cash',
      'contant',
      'wallet',
      'portafogl',
    ],
  ],
  [
    'card',
    [
      'card',
      'cart',
      'bancomat',
      'nexi',
      'visa',
      'mastercard',
      'amex',
      'american',
      'credit',
      'debit',
      'prepagat',
      'postepay',
    ],
  ],
  [
    'app',
    [
      'satispay',
      'paypal',
      'app=',
      'apple',
      'google',
      'buoni',
      'ticket',
    ],
  ],
  [
    'savings',
    [
      'rispar',
      'saving',
      'deposit',
      'salvadanai',
    ],
  ],
]

/** Icons of a new account and of its payment method, from the name (src/features/accounts/icons.ts, src/features/payments/icons.ts). */
export function accountIconsFor(name: string): { account: string, method: string } {
  switch (iconFrom(ACCOUNT_KIND_RULES, name)) {
    case 'cash':
      return { account: 'wallet', method: 'wallet' }
    case 'card':
      return { account: 'credit-card', method: 'credit-card' }
    case 'app':
      return { account: 'coins', method: 'device-mobile' }
    case 'savings':
      return { account: 'piggy-bank', method: 'bank' }
    default:
      return { account: 'bank', method: 'bank' }
  }
}

/** The colors to give, one after the other: the least used first, the earliest in the palette on a tie. */
export function colorPicker(used: readonly PaletteColor[]): () => PaletteColor {
  const uses = new Map<PaletteColor, number>(PALETTE_COLORS.map(color => [color, 0]))
  for (const color of used)
    uses.set(color, (uses.get(color) ?? 0) + 1)
  return () => {
    const color = PALETTE_COLORS.reduce((best, item) => uses.get(item)! < uses.get(best)!
      ? item
      : best)
    uses.set(color, uses.get(color)! + 1)
    return color
  }
}

/** A name within the longest the app takes. */
export function fitName(name: string, max: number): string {
  return name.slice(0, max).trim()
}

const draftRecord = { createdAt: '', updatedAt: '', deletedAt: null }

export interface MonefyDrafts {
  accounts: Account[]
  methods: PaymentMethod[]
  categories: Category[]
  /** Monefy account → payment method, existing or draft. */
  methodFor: Map<string, string>
  /** `kind|key` of a category of Monefy → category, existing or draft. */
  categoryFor: Map<string, string>
}

/** What the choices create, as records not saved yet, and where each name goes. */
export function draftsOf(names: MonefyNames, choices: MonefyChoices, context: LinkContext): MonefyDrafts {
  const accounts: Account[] = []
  const methods: PaymentMethod[] = []
  const categories: Category[] = []
  const methodFor = new Map<string, string>()
  const categoryFor = new Map<string, string>()
  const settled = settleChoices(choices.accounts)

  const nextAccountColor = colorPicker(context.accounts.map(account => account.color))
  let accountOrder = context.accounts.reduce((next, account) => Math.max(next, account.order + 1), 0)
  for (const name of names.accounts) {
    if ((settled[name.key] ?? { kind: 'newAccount' }).kind !== 'newAccount')
      continue
    accounts.push({
      ...draftRecord,
      id: draftAccountId(name.key),
      name: fitName(name.name, MAX_ACCOUNT_NAME),
      type: 'other',
      icon: accountIconsFor(name.name).account,
      color: nextAccountColor(),
      initialBalanceCents: 0,
      currency: DEFAULT_CURRENCY,
      archived: false,
      order: accountOrder++,
    })
  }

  let methodOrder = context.methods.reduce((next, method) => Math.max(next, method.order + 1), 0)
  for (const name of names.accounts) {
    const choice = settled[name.key] ?? { kind: 'newAccount' }
    if (choice.kind === 'method') {
      methodFor.set(name.key, choice.methodId)
      continue
    }
    const accountId = choice.kind === 'newAccount'
      ? draftAccountId(name.key)
      : choice.account.kind === 'existing'
        ? choice.account.accountId
        : draftAccountId(choice.account.key)
    methods.push({
      ...draftRecord,
      id: draftMethodId(name.key),
      name: fitName(name.name, MAX_PAYMENT_METHOD_NAME),
      icon: accountIconsFor(name.name).method,
      accountId,
      order: methodOrder++,
      archived: false,
    })
    methodFor.set(name.key, draftMethodId(name.key))
  }

  for (const kind of ['expense', 'income'] as const) {
    const ofKind = context.categories.filter(category => category.kind === kind)
    const nextColor = colorPicker(ofKind.map(category => category.color))
    let categoryOrder = ofKind.reduce((next, category) => Math.max(next, category.order + 1), 0)
    for (const name of names[kind]) {
      const choice = choices[kind][name.key] ?? { kind: 'new' }
      if (choice.kind === 'category') {
        categoryFor.set(`${kind}|${name.key}`, choice.categoryId)
        continue
      }
      const id = draftCategoryId(kind, name.key)
      categories.push({
        ...draftRecord,
        id,
        kind,
        name: fitName(name.name, MAX_CATEGORY_NAME),
        icon: categoryIconFor(name.name),
        color: nextColor(),
        order: categoryOrder++,
        archived: false,
      })
      categoryFor.set(`${kind}|${name.key}`, id)
    }
  }
  return {
    accounts,
    methods,
    categories,
    methodFor,
    categoryFor,
  }
}
