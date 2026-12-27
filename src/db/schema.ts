/**
 * Records stored in IndexedDB (docs/specs/released/dati-locali.md). Schema v1 holds the tables of
 * the roadmap; v2 adds the payment methods (docs/specs/released/conti-pagamenti-trasferimenti.md);
 * v3 the rules and presets of the import from a bank statement (docs/specs/released/import-da-file.md);
 * v4 the links of the import from Monefy (docs/specs/released/import-da-monefy.md).
 */

export const SCHEMA_VERSION = 4

export const DEFAULT_CURRENCY = 'EUR'

/** Fields shared by every record. */
export interface BaseRecord {
  /** UUID generated on the device. */
  id: string
  /** ISO 8601 timestamps. */
  createdAt: string
  updatedAt: string
  /**
   * Soft delete: the row stays, so a future sync between devices can merge deletions. Two things
   * remove the rows for good: undoing an import and `purgeAccountTransactions`.
   */
  deletedAt: string | null
}

/** One of the eight category colors, in the fixed order of the palette (docs/design). */
export type PaletteColor = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8

// Value lists are arrays too, so a backup file can be checked against them (src/backup/format.ts).

export const ACCOUNT_TYPES = ['cash', 'card', 'bank', 'other'] as const
export type AccountType = typeof ACCOUNT_TYPES[number]

export const ACCOUNT_PRESETS = ['cash'] as const
export type AccountPreset = typeof ACCOUNT_PRESETS[number]

export interface Account extends BaseRecord {
  /** Name chosen by the user. Without it, the name is the translation of `preset`. */
  name?: string
  preset?: AccountPreset
  type: AccountType
  icon: string
  color: PaletteColor
  initialBalanceCents: number
  currency: string
  archived: boolean
  order: number
}

export const PAYMENT_PRESETS = [
  'cash',
  'card',
  'satispay',
  'bankTransfer',
  'other',
] as const
export type PaymentPreset = typeof PAYMENT_PRESETS[number]

/** How an expense is paid, tied to the account it is charged to. */
export interface PaymentMethod extends BaseRecord {
  /** Name chosen by the user. Without it, the name is the translation of `preset`. */
  name?: string
  preset?: PaymentPreset
  /** Phosphor icon name (scripts/build-icons.js). */
  icon: string
  /** Account the expenses paid this way are charged to. */
  accountId: string
  order: number
  archived: boolean
}

export const CATEGORY_KINDS = ['expense', 'income'] as const
export type CategoryKind = typeof CATEGORY_KINDS[number]

export const EXPENSE_PRESETS = [
  'groceries',
  'home',
  'restaurants',
  'transport',
  'leisure',
  'bills',
  'health',
  'clothes',
  'gifts',
  'travel',
  'pets',
  'other',
] as const
export type ExpensePreset = typeof EXPENSE_PRESETS[number]

export const INCOME_PRESETS = [
  'salary',
  'refunds',
  'giftsReceived',
  'otherIncome',
] as const
export type IncomePreset = typeof INCOME_PRESETS[number]

export type CategoryPreset = ExpensePreset | IncomePreset

export interface Category extends BaseRecord {
  kind: CategoryKind
  /** Name chosen by the user. Without it, the name is the translation of `preset`. */
  name?: string
  preset?: CategoryPreset
  /** Phosphor icon name (scripts/build-icons.js). */
  icon: string
  color: PaletteColor
  order: number
  archived: boolean
}

export const TRANSACTION_KINDS = ['expense', 'income', 'transfer'] as const
export type TransactionKind = typeof TRANSACTION_KINDS[number]

export const TRANSACTION_SOURCES = [
  'manual',
  'recurring',
  'import',
  'bank',
] as const
export type TransactionSource = typeof TRANSACTION_SOURCES[number]

export interface Transaction extends BaseRecord {
  kind: TransactionKind
  /** Always a positive integer: the sign comes from `kind`. */
  amountCents: number
  currency: string
  /** Local calendar date, `YYYY-MM-DD`. */
  date: string
  accountId: string
  /** Destination account, transfers only. */
  toAccountId?: string
  /** Expenses only. Expenses saved before Phase 4 have none. */
  paymentMethodId?: string
  /** Null for transfers. */
  categoryId: string | null
  note: string
  recurrenceId?: string
  occurrenceDate?: string
  source: TransactionSource
  /** Stable id of an imported row, to skip duplicates (Phase 6). */
  externalId?: string
}

/** Monthly budget, total (`categoryId` null) or per category (docs/specs/released/budget-mensili.md). */
export interface Budget extends BaseRecord {
  /** `YYYY-MM`. */
  month: string
  categoryId: string | null
  amountCents: number
  repeat: boolean
  /** Last month of a repeating budget, `YYYY-MM`. Without it, it repeats until another one replaces it. */
  endMonth?: string
}

export const RECURRENCE_FREQUENCIES = ['daily', 'weekly', 'monthly', 'yearly'] as const
export type RecurrenceFrequency = typeof RECURRENCE_FREQUENCIES[number]

/** What every transaction of a series has in common: all but the date. */
export type RecurrenceTemplate = Pick<Transaction, 'kind' | 'amountCents' | 'currency' | 'accountId' | 'toAccountId' | 'paymentMethodId' | 'categoryId' | 'note'>

/** Rule that generates transactions (docs/specs/released/ricorrenze.md). */
export interface Recurrence extends BaseRecord {
  template: RecurrenceTemplate
  freq: RecurrenceFrequency
  /** Every how many days, weeks, months or years: 1 to 99. */
  interval: number
  /** First date, `YYYY-MM-DD`. */
  startDate: string
  /** Last possible date, included. */
  endDate?: string
  /** Date of the last transaction added: the next ones come after it. */
  lastGeneratedDate?: string
}

/** Longest keyword of an import rule, in characters. */
export const MAX_RULE_PATTERN = 40

/**
 * «The description contains `pattern` → `categoryId`», for expenses or income
 * (docs/specs/released/import-da-file.md). Case and accents of the keyword do not matter.
 */
export interface ImportRule extends BaseRecord {
  pattern: string
  kind: 'expense' | 'income'
  categoryId: string
}

export const DATE_FORMATS = ['dmy', 'mdy', 'ymd'] as const

/** Which columns of a sheet hold what, by index (src/import/types.ts). */
export interface ImportColumnMapping {
  date: number
  description: number
  description2?: number
  category?: number
  amount:
    | { kind: 'single', column: number }
    | { kind: 'split', debit: number, credit: number }
}

/** How the statement of a bank is read, recognized by its column names. */
export interface ImportPreset extends BaseRecord {
  /** Column names, normalized and joined (src/import/columns.ts, signatureOf). */
  signature: string
  mapping: ImportColumnMapping
  dateFormat: typeof DATE_FORMATS[number]
  accountId: string
}

export const IMPORT_LINK_SOURCES = ['monefy', 'file'] as const
export const IMPORT_LINK_KINDS = ['account', 'expense', 'income'] as const

/**
 * Where a name of another app goes in Soldo (docs/specs/released/import-da-monefy.md): an account of
 * Monefy to a payment method, a category to a category of the same kind.
 */
export interface ImportLink extends BaseRecord {
  source: typeof IMPORT_LINK_SOURCES[number]
  kind: typeof IMPORT_LINK_KINDS[number]
  /** The name in the other app, normalized (src/import/monefy.ts, nameKey). */
  name: string
  /** A payment method for `account`, a category for the others. */
  targetId: string
}

/** Rows of the `settings` and `meta` tables. */
export interface KeyValue<T = unknown> {
  key: string
  value: T
}

/** Keys of the `meta` table. */
export type MetaKey = 'schemaVersion' | 'onboardedAt' | 'lastExportAt'
