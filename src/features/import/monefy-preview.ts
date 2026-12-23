import type { MonefyDrafts, MonefyNames } from './monefy-links'
import type { PreviewRow } from './preview'
import type { LinkKind, MonefyPlan, Ref } from '@/db/repositories/monefy'
import type { PaymentMethod, Recurrence, Transaction } from '@/db/schema'
import type { MonefyRow, MonefyTransfer } from '@/import/monefy'
import type { MonefySeries } from '@/import/monefy-series'
import { nameKey } from '@/import/monefy'
import { isDraft } from './monefy-links'

/**
 * The preview of the import from Monefy (docs/specs/released/import-da-monefy.md, "Interfaccia"): the
 * movements with the category and the payment method of their links, the transfers and the
 * series, and from them what commitMonefyImport receives.
 */

export interface MonefyPreviewRow extends PreviewRow {
  /** Payment method of the account of Monefy, existing or draft. */
  methodId: string
  /** Account of that payment method. */
  accountId: string
  /** After today: shown, but not ticked. */
  future: boolean
}

export interface MonefyTransferRow {
  key: string
  transfer: MonefyTransfer
  fromMethodId: string
  toMethodId: string
  fromAccountId: string
  toAccountId: string
  include: boolean
  future: boolean
  /** Both accounts of Monefy go to one account of Soldo: it cannot be a transfer. */
  sameAccount: boolean
}

export interface MonefySeriesRow {
  key: string
  series: MonefySeries
  kind: 'expense' | 'income'
  methodId: string
  accountId: string
  categoryId: string
  include: boolean
}

export interface MonefyPreview {
  rows: MonefyPreviewRow[]
  transfers: MonefyTransferRow[]
  series: MonefySeriesRow[]
  importedCount: number
}

export interface MonefyPreviewInput {
  /** Rows up to today, with their ids. */
  past: readonly { row: MonefyRow, id: string }[]
  /** Rows after today that form no series, with their ids. */
  single: readonly { row: MonefyRow, id: string }[]
  transfers: readonly { transfer: MonefyTransfer, id: string }[]
  series: readonly MonefySeries[]
  /** Ids already in the database. */
  imported: ReadonlySet<string>
  drafts: MonefyDrafts
  /** Active payment methods and the draft ones. */
  methods: readonly PaymentMethod[]
  /** Series already in Soldo: the same one is not proposed again. */
  recurrences: readonly Recurrence[]
  today: string
}

function kindOf(amountCents: number) {
  return amountCents < 0
    ? 'expense'
    : 'income'
}

export function buildMonefyPreview(input: MonefyPreviewInput): MonefyPreview {
  const accountOf = new Map(input.methods.map(method => [method.id, method.accountId]))
  const methodOf = (account: string) => input.drafts.methodFor.get(nameKey(account))!
  const categoryOf = (row: MonefyRow) => input.drafts.categoryFor.get(`${kindOf(row.amountCents)}|${nameKey(row.category)}`)
  let importedCount = 0

  const rows: MonefyPreviewRow[] = []
  const addRow = ({ row, id }: { row: MonefyRow, id: string }, future: boolean) => {
    if (input.imported.has(id)) {
      importedCount++
      return
    }
    const methodId = methodOf(row.account)
    rows.push({
      key: id,
      row: {
        line: row.line,
        date: row.date,
        amountCents: row.amountCents,
        description: row.description,
      },
      kind: kindOf(row.amountCents),
      categoryId: categoryOf(row),
      manual: false,
      include: !future,
      merge: false,
      methodId,
      accountId: accountOf.get(methodId) ?? '',
      future,
    })
  }
  input.past.forEach(item => addRow(item, false))
  input.single.forEach(item => addRow(item, true))
  rows.sort((a, b) => b.row.date.localeCompare(a.row.date) || a.row.line - b.row.line)

  const transfers: MonefyTransferRow[] = []
  for (const { transfer, id } of input.transfers) {
    if (input.imported.has(id)) {
      importedCount++
      continue
    }
    const fromMethodId = methodOf(transfer.from)
    const toMethodId = methodOf(transfer.to)
    const fromAccountId = accountOf.get(fromMethodId) ?? ''
    const toAccountId = accountOf.get(toMethodId) ?? ''
    const future = transfer.date > input.today
    const sameAccount = fromAccountId === toAccountId
    transfers.push({
      key: id,
      transfer,
      fromMethodId,
      toMethodId,
      fromAccountId,
      toAccountId,
      include: !future && !sameAccount,
      future,
      sameAccount,
    })
  }
  transfers.sort((a, b) => b.transfer.date.localeCompare(a.transfer.date) || a.transfer.line - b.transfer.line)

  const series: MonefySeriesRow[] = []
  input.series.forEach((item, index) => {
    const first = item.rows[0]!
    const methodId = methodOf(first.account)
    const accountId = accountOf.get(methodId) ?? ''
    const categoryId = categoryOf(first)
    const kind = kindOf(first.amountCents)
    if (!categoryId)
      return
    const exists = input.recurrences.some(recurrence => recurrence.deletedAt === null
      && recurrence.freq === item.freq
      && recurrence.interval === item.interval
      && recurrence.template.kind === kind
      && recurrence.template.amountCents === Math.abs(first.amountCents)
      && recurrence.template.accountId === accountId
      && recurrence.template.categoryId === categoryId
      && (kind === 'income' || recurrence.template.paymentMethodId === methodId)
      && (!recurrence.endDate || recurrence.endDate >= input.today))
    if (exists)
      return
    series.push({
      key: `series:${index}`,
      series: item,
      kind,
      methodId,
      accountId,
      categoryId,
      include: true,
    })
  })
  return {
    rows,
    transfers,
    series,
    importedCount,
  }
}

/** The rows that may be typed by hand already, by account: only existing accounts, only past rows. */
export function duplicateGroups(rows: readonly MonefyPreviewRow[]): Map<string, MonefyPreviewRow[]> {
  const groups = new Map<string, MonefyPreviewRow[]>()
  for (const row of rows) {
    if (row.future || !row.accountId || isDraft(row.accountId))
      continue
    const group = groups.get(row.accountId)
    if (group)
      group.push(row)
    else
      groups.set(row.accountId, [row])
  }
  return groups
}

/** The rows with the transaction each may duplicate: «Unisci» chosen. */
export function withDuplicates(rows: readonly MonefyPreviewRow[], duplicates: ReadonlyMap<string, Transaction>): MonefyPreviewRow[] {
  return rows.map((row) => {
    const duplicateOf = duplicates.get(row.key)
    return duplicateOf
      ? { ...row, duplicateOf, merge: true }
      : row
  })
}

export interface MonefyCounts {
  add: number
  merge: number
  transfers: number
  series: number
}

export function countMonefy(preview: Pick<MonefyPreview, 'rows' | 'transfers' | 'series'>): MonefyCounts {
  let add = 0
  let merge = 0
  for (const row of preview.rows) {
    if (!row.include)
      continue
    if (row.duplicateOf && row.merge)
      merge++
    else
      add++
  }
  return {
    add,
    merge,
    transfers: preview.transfers.filter(row => row.include).length,
    series: preview.series.filter(row => row.include).length,
  }
}

function ref(id: string): Ref {
  return isDraft(id)
    ? { key: id }
    : { id }
}

/**
 * What commitMonefyImport receives. Only the drafts that something imported uses are created;
 * the links are kept for every name whose target exists after the import.
 */
export function toMonefyPlan(preview: Pick<MonefyPreview, 'rows' | 'transfers' | 'series'>, drafts: MonefyDrafts, names: MonefyNames): MonefyPlan {
  const plan: MonefyPlan = {
    accounts: [],
    methods: [],
    categories: [],
    add: [],
    transfers: [],
    recurrences: [],
    merge: [],
    links: [],
  }
  const used = new Set<string>()
  for (const row of preview.rows) {
    if (!row.include)
      continue
    if (row.duplicateOf && row.merge) {
      plan.merge.push({ transactionId: row.duplicateOf.id, externalId: row.key })
      continue
    }
    if (!row.categoryId)
      continue
    used.add(row.categoryId).add(row.methodId)
    plan.add.push({
      externalId: row.key,
      date: row.row.date,
      amountCents: row.row.amountCents,
      note: row.row.description,
      category: ref(row.categoryId),
      method: ref(row.methodId),
    })
  }
  for (const row of preview.transfers) {
    if (!row.include || row.sameAccount)
      continue
    used.add(row.fromMethodId).add(row.toMethodId)
    plan.transfers.push({
      externalId: row.key,
      date: row.transfer.date,
      amountCents: row.transfer.amountCents,
      note: row.transfer.description,
      from: ref(row.fromMethodId),
      to: ref(row.toMethodId),
    })
  }
  for (const row of preview.series) {
    if (!row.include)
      continue
    used.add(row.categoryId).add(row.methodId)
    const first = row.series.rows[0]!
    plan.recurrences.push({
      amountCents: first.amountCents,
      note: first.description,
      category: ref(row.categoryId),
      method: ref(row.methodId),
      freq: row.series.freq,
      interval: row.series.interval,
      startDate: row.series.startDate,
      ...(row.series.endDate
        ? { endDate: row.series.endDate }
        : {}),
    })
  }

  const methods = drafts.methods.filter(method => used.has(method.id))
  for (const method of methods) {
    if (isDraft(method.accountId))
      used.add(method.accountId)
  }
  plan.accounts = drafts.accounts
    .filter(account => used.has(account.id))
    .map(account => ({
      key: account.id,
      name: account.name ?? '',
      icon: account.icon,
      color: account.color,
    }))
  plan.methods = methods.map(method => ({
    key: method.id,
    name: method.name ?? '',
    icon: method.icon,
    account: ref(method.accountId),
  }))
  plan.categories = drafts.categories
    .filter(category => used.has(category.id))
    .map(category => ({
      key: category.id,
      kind: category.kind,
      name: category.name ?? '',
      icon: category.icon,
      color: category.color,
    }))

  const exists = (id: string | undefined): id is string => !!id && (!isDraft(id) || used.has(id))
  const link = (kind: LinkKind, key: string, target: string | undefined) => {
    if (exists(target)) {
      plan.links.push({
        kind,
        name: key,
        target: ref(target),
      })
    }
  }
  for (const name of names.accounts)
    link('account', name.key, drafts.methodFor.get(name.key))
  for (const kind of ['expense', 'income'] as const) {
    for (const name of names[kind])
      link(kind, name.key, drafts.categoryFor.get(`${kind}|${name.key}`))
  }
  return plan
}
