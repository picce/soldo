import type { Cell } from './types'
import type { IsoDate } from '@/domain/dates'
import { normalizeText } from '@/domain/search'
import { detectDateFormat, parseDate, parseSignedAmount } from './values'

/**
 * The CSV export of Monefy (docs/specs/released/import-da-monefy.md, "Lettura"): every row says its
 * account and its category, and a transfer is two rows, `To 'B'` on the account it leaves and
 * `From 'A'` on the one it reaches.
 */

/** The header of the export, normalized. The second `currency` is the one of `converted amount`. */
export const MONEFY_HEADER = [
  'date',
  'account',
  'category',
  'amount',
  'currency',
  'converted amount',
  'currency',
  'description',
] as const

const COLUMNS = {
  date: 0,
  account: 1,
  category: 2,
  amount: 3,
  currency: 4,
  converted: 5,
  convertedCurrency: 6,
  description: 7,
} as const

export interface MonefyRow {
  /** Position in the file, from 1 (the header is line 1). */
  line: number
  date: IsoDate
  /** Negative for expenses, positive for income; never zero. */
  amountCents: number
  account: string
  category: string
  description: string
}

/** A transfer between two accounts of Monefy, from its two rows. */
export interface MonefyTransfer {
  /** The line of the row that leaves `from`. */
  line: number
  date: IsoDate
  /** Always positive. */
  amountCents: number
  from: string
  to: string
  description: string
}

export interface MonefyReading {
  rows: MonefyRow[]
  transfers: MonefyTransfer[]
  /** Rows left out: no date or amount, a currency other than the euro, half a transfer. */
  skipped: { unreadable: number, currency: number, unpaired: number }
}

function text(cell: Cell | undefined): string {
  return cell === null || cell === undefined
    ? ''
    : String(cell)
}

/** A name of Monefy as shown: without the spaces it may carry around or inside. */
export function cleanName(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

/** Key of a name of Monefy: case, accents and spaces do not count. */
export function nameKey(value: string): string {
  return normalizeText(value)
}

/** True when the first row of the sheet is the header of a Monefy export. */
export function isMonefyTable(table: readonly (readonly Cell[])[]): boolean {
  const header = table[0]
  if (!header || header.length < MONEFY_HEADER.length)
    return false
  return MONEFY_HEADER.every((name, index) => normalizeText(text(header[index])) === name)
    && header.slice(MONEFY_HEADER.length).every(cell => text(cell).trim() === '')
}

const isEuro = (cell: Cell | undefined) => text(cell).trim().toUpperCase() === 'EUR'

/** `To 'Conto'` or `From 'Conto'`, in whatever language: the word, then a name in quotes. */
const TRANSFER_CATEGORY = /^\S+\s+'(.+)'$/

interface TransferHalf {
  row: MonefyRow
  from: string
  to: string
  used: boolean
}

/** The rows of a Monefy export, with the transfers put back together. */
export function readMonefy(table: readonly (readonly Cell[])[]): MonefyReading {
  const data = table.slice(1)
  const skipped = { unreadable: 0, currency: 0, unpaired: 0 }
  const format = detectDateFormat(data.map(row => row[COLUMNS.date] ?? null))
  const read: MonefyRow[] = []
  data.forEach((cells, index) => {
    const date = format
      ? parseDate(cells[COLUMNS.date] ?? null, format)
      : null
    let amountCell: Cell | undefined = cells[COLUMNS.amount]
    if (!isEuro(cells[COLUMNS.currency])) {
      if (!isEuro(cells[COLUMNS.convertedCurrency])) {
        skipped.currency++
        return
      }
      amountCell = cells[COLUMNS.converted]
    }
    const amountCents = parseSignedAmount(amountCell ?? null)
    const account = cleanName(text(cells[COLUMNS.account]))
    const category = cleanName(text(cells[COLUMNS.category]))
    if (!date || !amountCents || !account || !category) {
      skipped.unreadable++
      return
    }
    read.push({
      line: index + 2,
      date,
      amountCents,
      account,
      category,
      description: cleanName(text(cells[COLUMNS.description])),
    })
  })

  // A category that names another account of the file between quotes is half a transfer.
  const accounts = new Set(read.map(row => nameKey(row.account)))
  const rows: MonefyRow[] = []
  const halves: TransferHalf[] = []
  for (const row of read) {
    const other = TRANSFER_CATEGORY.exec(row.category)?.[1]
    if (other === undefined || !accounts.has(nameKey(other)) || nameKey(other) === nameKey(row.account)) {
      rows.push(row)
      continue
    }
    const named = cleanName(other)
    halves.push(row.amountCents < 0
      ? {
          row,
          from: row.account,
          to: named,
          used: false,
        }
      : {
          row,
          from: named,
          to: row.account,
          used: false,
        })
  }

  const transfers: MonefyTransfer[] = []
  for (const out of halves) {
    if (out.used || out.row.amountCents > 0)
      continue
    const into = halves.find(half => !half.used
      && half.row.amountCents > 0
      && half.row.date === out.row.date
      && half.row.amountCents === -out.row.amountCents
      && nameKey(half.from) === nameKey(out.from)
      && nameKey(half.to) === nameKey(out.to))
    if (!into)
      continue
    out.used = true
    into.used = true
    transfers.push({
      line: out.row.line,
      date: out.row.date,
      amountCents: into.row.amountCents,
      from: out.row.account,
      to: into.row.account,
      description: out.row.description || into.row.description,
    })
  }
  skipped.unpaired = halves.filter(half => !half.used).length
  return { rows, transfers, skipped }
}
