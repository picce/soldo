import type { CategoryKind, ImportLink, PaletteColor, PaymentMethod, Recurrence, Transaction } from '../schema'
import { isIsoDate } from '@/domain/dates'
import { isValidAmountCents } from '@/domain/money'
import { db } from '../database'
import { newRecord, now } from '../records'
import { DEFAULT_CURRENCY } from '../schema'
import { createAccount } from './accounts'
import { createCategory } from './categories'
import { createPaymentMethod } from './payment-methods'
import { createRecurrence } from './recurrences'
import { validateKind } from './transactions'

/**
 * The import from Monefy in the database (docs/specs/released/import-da-monefy.md, "Dati"): the links of
 * its names, and the import itself, all or nothing, with its undo. What the import creates is
 * named by a key, so a row can point to a category that does not exist yet.
 */

/** A record already in the database, or one created by the same import, by its key. */
export type Ref = { id: string } | { key: string }

export type LinkKind = ImportLink['kind']

export interface MonefyPlan {
  accounts: { key: string, name: string, icon: string, color: PaletteColor }[]
  /** New payment methods; `account` is an account of the database or of `accounts`. */
  methods: { key: string, name: string, icon: string, account: Ref }[]
  categories: { key: string, kind: CategoryKind, name: string, icon: string, color: PaletteColor }[]
  /** Expenses and income, the amount with its sign as read; `method` gives the account. */
  add: { externalId: string, date: string, amountCents: number, note: string, category: Ref, method: Ref }[]
  /** Transfers, the amount positive; the accounts are those of the two payment methods. */
  transfers: { externalId: string, date: string, amountCents: number, note: string, from: Ref, to: Ref }[]
  /** Series, the amount with its sign. */
  recurrences: (Pick<Recurrence, 'freq' | 'interval' | 'startDate' | 'endDate'> & { amountCents: number, note: string, category: Ref, method: Ref })[]
  /** Transactions typed by hand (or added by a series) that the export confirms. */
  merge: { transactionId: string, externalId: string }[]
  /** Names of Monefy (normalized) and where they go: a payment method for accounts. */
  links: { kind: LinkKind, name: string, target: Ref }[]
}

/** What undoMonefyImport needs. */
export interface MonefyImportResult {
  added: string[]
  recurrences: string[]
  categories: string[]
  methods: string[]
  accounts: string[]
  merged: string[]
  linksAdded: string[]
  /** Links as they were before the import changed them. */
  linksBefore: ImportLink[]
}

/** The saved import links still in place for `source` (Monefy by default). */
export async function listImportLinks(source: ImportLink['source'] = 'monefy'): Promise<ImportLink[]> {
  return db.importLinks
    .where('source')
    .equals(source)
    .filter(link => link.deletedAt === null)
    .toArray()
}

function validate(plan: MonefyPlan) {
  const rows = [
    ...plan.add,
    ...plan.transfers,
    ...plan.recurrences.map(item => ({ date: item.startDate, amountCents: item.amountCents })),
  ]
  for (const row of rows) {
    if (!isIsoDate(row.date) || !isValidAmountCents(Math.abs(row.amountCents)))
      throw new RangeError(`Invalid row: ${row.date} ${row.amountCents}`)
  }
}

function resolver(created: ReadonlyMap<string, string>, what: string) {
  return (ref: Ref): string => {
    if ('id' in ref)
      return ref.id
    const id = created.get(ref.key)
    if (id === undefined)
      throw new RangeError(`No new ${what} ${ref.key}`)
    return id
  }
}

/**
 * Creates accounts, payment methods and categories, then adds the movements, the transfers
 * and the series, merges the duplicates and keeps the links, in one transaction. A transfer
 * whose two payment methods are on the same account is left out.
 */
export async function commitMonefyImport(plan: MonefyPlan): Promise<MonefyImportResult> {
  validate(plan)
  return db.transaction('rw', [
    db.accounts,
    db.paymentMethods,
    db.categories,
    db.transactions,
    db.recurrences,
    db.importLinks,
  ], async () => {
    const accountKeys = new Map<string, string>()
    for (const item of plan.accounts) {
      const account = await createAccount({
        name: item.name,
        icon: item.icon,
        color: item.color,
        initialBalanceCents: 0,
      })
      accountKeys.set(item.key, account.id)
    }
    const accountId = resolver(accountKeys, 'account')
    const methodKeys = new Map<string, string>()
    for (const item of plan.methods) {
      const method = await createPaymentMethod({
        name: item.name,
        icon: item.icon,
        accountId: accountId(item.account),
      })
      methodKeys.set(item.key, method.id)
    }
    const categoryKeys = new Map<string, string>()
    for (const item of plan.categories) {
      const category = await createCategory({
        kind: item.kind,
        name: item.name,
        icon: item.icon,
        color: item.color,
      })
      categoryKeys.set(item.key, category.id)
    }
    const categoryId = resolver(categoryKeys, 'category')
    const methodId = resolver(methodKeys, 'payment method')

    const methods = new Map((await db.paymentMethods.toArray()).map(method => [method.id, method]))
    const accounts = new Map((await db.accounts.toArray()).map(account => [account.id, account]))
    const methodOf = (ref: Ref): PaymentMethod => {
      const method = methods.get(methodId(ref))
      if (!method || method.deletedAt !== null || !accounts.get(method.accountId) || accounts.get(method.accountId)!.deletedAt !== null)
        throw new RangeError(`No payment method ${methodId(ref)}`)
      return method
    }
    const currencyOf = (id: string) => accounts.get(id)?.currency || DEFAULT_CURRENCY

    const transactions: Transaction[] = plan.add.map((row) => {
      const method = methodOf(row.method)
      const expense = row.amountCents < 0
      return {
        ...newRecord(),
        kind: expense
          ? 'expense'
          : 'income',
        amountCents: Math.abs(row.amountCents),
        currency: currencyOf(method.accountId),
        date: row.date,
        accountId: method.accountId,
        categoryId: categoryId(row.category),
        note: row.note,
        source: 'import',
        externalId: row.externalId,
        ...(expense
          ? { paymentMethodId: method.id }
          : {}),
      }
    })
    for (const row of plan.transfers) {
      const from = methodOf(row.from).accountId
      const to = methodOf(row.to).accountId
      if (from === to)
        continue
      transactions.push({
        ...newRecord(),
        kind: 'transfer',
        amountCents: Math.abs(row.amountCents),
        currency: currencyOf(from),
        date: row.date,
        accountId: from,
        toAccountId: to,
        categoryId: null,
        note: row.note,
        source: 'import',
        externalId: row.externalId,
      })
    }
    transactions.forEach(validateKind)
    await db.transactions.bulkAdd(transactions)

    const recurrences: string[] = []
    for (const item of plan.recurrences) {
      const method = methodOf(item.method)
      const expense = item.amountCents < 0
      const recurrence = await createRecurrence({
        template: {
          kind: expense
            ? 'expense'
            : 'income',
          amountCents: Math.abs(item.amountCents),
          accountId: method.accountId,
          categoryId: categoryId(item.category),
          note: item.note,
          ...(expense
            ? { paymentMethodId: method.id }
            : {}),
        },
        freq: item.freq,
        interval: item.interval,
        startDate: item.startDate,
        ...(item.endDate
          ? { endDate: item.endDate }
          : {}),
      })
      recurrences.push(recurrence.id)
    }

    const timestamp = now()
    for (const item of plan.merge)
      await db.transactions.update(item.transactionId, { externalId: item.externalId, updatedAt: timestamp })

    const saved = new Map((await db.importLinks.where('source').equals('monefy').toArray())
      .map(link => [`${link.kind}|${link.name}`, link]))
    const linksAdded: string[] = []
    const linksBefore: ImportLink[] = []
    for (const item of plan.links) {
      const targetId = item.kind === 'account'
        ? methodId(item.target)
        : categoryId(item.target)
      const existing = saved.get(`${item.kind}|${item.name}`)
      if (existing) {
        if (existing.targetId === targetId && existing.deletedAt === null)
          continue
        linksBefore.push(existing)
        await db.importLinks.put({
          ...existing,
          targetId,
          updatedAt: timestamp,
          deletedAt: null,
        })
        continue
      }
      const link: ImportLink = {
        ...newRecord(),
        source: 'monefy',
        kind: item.kind,
        name: item.name,
        targetId,
      }
      await db.importLinks.add(link)
      saved.set(`${item.kind}|${item.name}`, link)
      linksAdded.push(link.id)
    }

    return {
      added: transactions.map(transaction => transaction.id),
      recurrences,
      categories: [
        ...categoryKeys.values(),
      ],
      methods: [
        ...methodKeys.values(),
      ],
      accounts: [
        ...accountKeys.values(),
      ],
      merged: plan.merge.map(item => item.transactionId),
      linksAdded,
      linksBefore,
    }
  })
}

/**
 * Undoes commitMonefyImport («Annulla» in the notice): what it added or created goes for good,
 * so the same file can be imported again; the merged movements lose the id; the links go back
 * to what they were.
 */
export async function undoMonefyImport(result: MonefyImportResult): Promise<void> {
  await db.transaction('rw', [
    db.accounts,
    db.paymentMethods,
    db.categories,
    db.transactions,
    db.recurrences,
    db.importLinks,
  ], async () => {
    await db.transactions.bulkDelete(result.added)
    // A series of the import may have added a movement in the meantime: it goes with the series.
    const series = new Set(result.recurrences)
    if (series.size) {
      const generated = await db.transactions.filter(transaction => !!transaction.recurrenceId && series.has(transaction.recurrenceId)).primaryKeys()
      await db.transactions.bulkDelete(generated)
    }
    await db.recurrences.bulkDelete(result.recurrences)
    await db.categories.bulkDelete(result.categories)
    await db.paymentMethods.bulkDelete(result.methods)
    await db.accounts.bulkDelete(result.accounts)
    const timestamp = now()
    for (const id of result.merged) {
      const transaction = await db.transactions.get(id)
      if (transaction) {
        const { externalId: _, ...rest } = transaction
        await db.transactions.put({ ...rest, updatedAt: timestamp })
      }
    }
    await db.importLinks.bulkDelete(result.linksAdded)
    await db.importLinks.bulkPut(result.linksBefore)
  })
}
