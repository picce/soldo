import type { IsoDate } from './dates'

/**
 * Where the days of Movimenti are on the page, without drawing them (docs/specs/released/indice-mesi.md):
 * every row is as tall as the others, so the height of a day comes from how many it has. The
 * list draws only the days near the screen, and the month index jumps to any other.
 */

/** Sizes measured on the page, in CSS pixels. */
export interface DaySizes {
  /** What a day takes besides its rows: heading, borders and the space below. */
  around: number
  row: number
  /** The line between two rows. */
  line: number
}

interface Day {
  date: IsoDate
  transactions: readonly unknown[]
}

export interface MonthStep {
  /** `YYYY-MM`. */
  key: string
  /** Index of its first day in the list: the newest one. */
  day: number
}

/** Top of every day from the top of the list, and at the end the height of the whole list. */
export function dayTops(days: readonly Day[], { around, row, line }: DaySizes): number[] {
  const tops = [0]
  for (const { transactions: { length } } of days)
    tops.push(tops.at(-1)! + around + length * row + Math.max(0, length - 1) * line)
  return tops
}

/** Index of the last value not after `y`, among `values` in ascending order; the first if none. */
export function lastBefore(values: readonly number[], y: number): number {
  let low = 0
  let high = values.length - 1
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if (values[middle]! <= y)
      low = middle
    else
      high = middle - 1
  }
  return Math.max(0, low)
}

/** The days that touch the stretch from `from` to `to`, `end` excluded; always one at least. */
export function daysBetween(tops: readonly number[], from: number, to: number): { start: number, end: number } {
  const count = tops.length - 1
  if (count < 1)
    return { start: 0, end: 0 }
  return {
    start: Math.min(count - 1, lastBefore(tops, from)),
    end: Math.min(count - 1, lastBefore(tops, to)) + 1,
  }
}

/** The months of the list, newest first: only those with something in them. */
export function monthsOf(days: readonly Day[]): MonthStep[] {
  const months: MonthStep[] = []
  days.forEach(({ date }, day) => {
    const key = date.slice(0, 7)
    if (months.at(-1)?.key !== key)
      months.push({ key, day })
  })
  return months
}

/**
 * Where `y` is among the months, from 0 to 1, every month taking the same share however tall it
 * is: a month with two rows is as easy to reach as a busy one.
 */
export function shareAt(months: readonly MonthStep[], tops: readonly number[], y: number): number {
  if (!months.length)
    return 0
  const starts = months.map(month => tops[month.day]!)
  const index = lastBefore(starts, y)
  const start = starts[index]!
  const height = (starts[index + 1] ?? tops.at(-1)!) - start
  const inside = Math.min(1, Math.max(0, (y - start) / height))
  return (index + inside) / months.length
}

/** The month at a share of the index: the opposite of `shareAt`. */
export function monthAtShare(count: number, share: number): number {
  return Math.min(count - 1, Math.max(0, Math.floor(share * count)))
}

/**
 * The years to write along the index, each where it starts, as a share of it. A year whose months
 * take less than `room` (a share too) has none: it would cover the next.
 */
export function yearMarks(months: readonly string[], room: number): { year: string, share: number }[] {
  const starts: { year: string, index: number }[] = []
  months.forEach((month, index) => {
    const year = month.slice(0, 4)
    if (starts.at(-1)?.year !== year)
      starts.push({ year, index })
  })
  return starts.flatMap(({ year, index }, position) => {
    const next = starts[position + 1]?.index ?? months.length
    return (next - index) / months.length >= room
      ? [
          { year, share: index / months.length },
        ]
      : []
  })
}
