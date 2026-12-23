import type { MonefyRow } from './monefy'
import type { RecurrenceFrequency } from '@/db/schema'
import type { IsoDate } from '@/domain/dates'
import { differenceInCalendarDays, differenceInCalendarMonths } from 'date-fns'
import { fromIsoDate } from '@/domain/dates'
import { isValidInterval, occurrence } from '@/domain/recurrences'
import { nameKey } from './monefy'

/**
 * The recurring movements of Monefy (docs/specs/released/import-da-monefy.md, "Lettura"): Monefy writes
 * them in the export a year ahead, one row per date. The rows after today that a schedule of
 * Soldo generates all of become a series; the others stay single.
 */

export interface MonefySeries {
  /** The rows of the series, by date. */
  rows: MonefyRow[]
  freq: RecurrenceFrequency
  interval: number
  startDate: IsoDate
  /** Only when the series stops before the last date of the file. */
  endDate?: IsoDate
}

export interface MonefyDates {
  /** Rows up to today: they become transactions. */
  past: MonefyRow[]
  series: MonefySeries[]
  /** Rows after today that form no series. */
  single: MonefyRow[]
}

type Cadence = Pick<MonefySeries, 'freq' | 'interval'>

/** Rows of the same series: same amount (and so kind), account, category and description. */
function seriesKey(row: MonefyRow): string {
  return [
    row.amountCents,
    nameKey(row.account),
    nameKey(row.category),
    nameKey(row.description),
  ].join('|')
}

/** The cadences that bring `first` to `second`, the longer unit first. */
function cadences(first: IsoDate, second: IsoDate): Cadence[] {
  const from = fromIsoDate(first)
  const to = fromIsoDate(second)
  const months = differenceInCalendarMonths(to, from)
  const days = differenceInCalendarDays(to, from)
  const found: Cadence[] = []
  if (months > 0) {
    if (months % 12 === 0)
      found.push({ freq: 'yearly', interval: months / 12 })
    found.push({ freq: 'monthly', interval: months })
  }
  if (days > 0) {
    if (days % 7 === 0)
      found.push({ freq: 'weekly', interval: days / 7 })
    found.push({ freq: 'daily', interval: days })
  }
  return found.filter(cadence => isValidInterval(cadence.interval))
}

/** The cadence that generates every date, from the first; none if no cadence of Soldo does. */
function cadenceOf(dates: readonly IsoDate[]): Cadence | undefined {
  if (dates.length < 2)
    return undefined
  const startDate = dates[0]!
  return cadences(startDate, dates[1]!).find(cadence =>
    dates.every((date, k) => occurrence({ ...cadence, startDate }, k) === date))
}

/**
 * Splits the rows at today. `horizon` is the last date of the file: a series whose next date
 * would still fall before it has stopped, and ends with its last row.
 */
export function splitByDate(rows: readonly MonefyRow[], today: IsoDate, horizon: IsoDate): MonefyDates {
  const past: MonefyRow[] = []
  const groups = new Map<string, MonefyRow[]>()
  for (const row of rows) {
    if (row.date <= today) {
      past.push(row)
      continue
    }
    const key = seriesKey(row)
    const group = groups.get(key)
    if (group)
      group.push(row)
    else
      groups.set(key, [row])
  }

  const series: MonefySeries[] = []
  const single: MonefyRow[] = []
  for (const group of groups.values()) {
    const sorted = [...group].sort((a, b) => a.date.localeCompare(b.date) || a.line - b.line)
    const cadence = cadenceOf(sorted.map(row => row.date))
    if (!cadence) {
      single.push(...sorted)
      continue
    }
    const startDate = sorted[0]!.date
    const next = occurrence({ ...cadence, startDate }, sorted.length)
    series.push({
      rows: sorted,
      ...cadence,
      startDate,
      ...(next <= horizon
        ? { endDate: sorted[sorted.length - 1]!.date }
        : {}),
    })
  }
  series.sort((a, b) => a.startDate.localeCompare(b.startDate) || a.rows[0]!.line - b.rows[0]!.line)
  single.sort((a, b) => a.date.localeCompare(b.date) || a.line - b.line)
  return { past, series, single }
}
