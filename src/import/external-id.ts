import type { MonefyRow, MonefyTransfer } from './monefy'
import type { ImportedRow } from './types'
import { sha256Hex } from '@/backup/pack'
import { normalizeText } from '@/domain/search'

/**
 * The id that tells a movement already imported (docs/specs/released/import-da-file.md, "Lettura dei
 * file"): from date, amount and description, so two statements that overlap give the same
 * ids for the same movements, whatever the file format. Equal rows of the same file are
 * counted, so two equal coffees on the same day stay two.
 */
export function externalIds(rows: readonly ImportedRow[]): Promise<string[]> {
  return countedIds(rows.map(row => `${row.date}|${row.amountCents}|${normalizeText(row.description)}`), 'imp1:')
}

/** The hash of each key with how many equal keys came before it, after `prefix`. */
function countedIds(keys: readonly string[], prefix: string): Promise<string[]> {
  const seen = new Map<string, number>()
  return Promise.all(keys.map((key) => {
    const count = seen.get(key) ?? 0
    seen.set(key, count + 1)
    return sha256Hex(`${key}|${count}`).then(hash => `${prefix}${hash.slice(0, 32)}`)
  }))
}

/**
 * Ids of the rows of a Monefy export (docs/specs/released/import-da-monefy.md): account and category count
 * too, so the same expense in two categories stays two.
 */
export function monefyExternalIds(rows: readonly MonefyRow[]): Promise<string[]> {
  return countedIds(rows.map(row => [
    row.date,
    row.amountCents,
    normalizeText(row.account),
    normalizeText(row.category),
    normalizeText(row.description),
  ].join('|')), 'mfy1:')
}

/** Ids of the transfers of a Monefy export. */
export function monefyTransferIds(transfers: readonly MonefyTransfer[]): Promise<string[]> {
  return countedIds(transfers.map(transfer => [
    'transfer',
    transfer.date,
    transfer.amountCents,
    normalizeText(transfer.from),
    normalizeText(transfer.to),
    normalizeText(transfer.description),
  ].join('|')), 'mfy1:')
}
