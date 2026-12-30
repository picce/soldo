import { describe, expect, it } from 'vitest'
import { daysBetween, dayTops, monthAtShare, monthsOf, shareAt, yearMarks } from './day-layout'

const SIZES = { around: 50, row: 60, line: 1 }

function day(date: string, rows = 1) {
  return {
    date,
    transactions: Array.from({ length: rows }),
  }
}

describe('dayTops', () => {
  it('adds up the rows, the lines between them and what is around', () => {
    expect(dayTops([
      day('2026-11-05', 1),
      day('2026-11-04', 3),
    ], SIZES)).toEqual([0, 110, 342])
    expect(dayTops([], SIZES)).toEqual([0])
  })
})

describe('daysBetween', () => {
  const tops = [0, 100, 200, 300, 400]

  it('takes every day that touches the stretch', () => {
    expect(daysBetween(tops, 150, 250)).toEqual({ start: 1, end: 3 })
    expect(daysBetween(tops, 100, 199)).toEqual({ start: 1, end: 2 })
  })

  it('stays inside the list above its top and below its end', () => {
    expect(daysBetween(tops, -500, 50)).toEqual({ start: 0, end: 1 })
    expect(daysBetween(tops, 900, 1200)).toEqual({ start: 3, end: 4 })
    expect(daysBetween([0], 0, 1000)).toEqual({ start: 0, end: 0 })
  })
})

describe('the months of the index', () => {
  // Three days in November, one in October, none in September, one in August.
  const days = [
    day('2026-11-05', 9),
    day('2026-11-04', 9),
    day('2026-11-01', 9),
    day('2026-10-20'),
    day('2026-08-02'),
  ]
  const tops = dayTops(days, SIZES)
  const months = monthsOf(days)

  it('are those with something in them, each from its newest day', () => {
    expect(months).toEqual([
      { key: '2026-11', day: 0 },
      { key: '2026-10', day: 3 },
      { key: '2026-08', day: 4 },
    ])
  })

  it('take the same share each, whatever their height', () => {
    expect(shareAt(months, tops, tops[0]!)).toBe(0)
    expect(shareAt(months, tops, tops[3]!)).toBeCloseTo(1 / 3)
    expect(shareAt(months, tops, tops[4]!)).toBeCloseTo(2 / 3)
    expect(shareAt(months, tops, tops[5]!)).toBe(1)
    expect(shareAt([], [0], 10)).toBe(0)
  })

  it('never go back while the list goes down', () => {
    const shares = Array.from({ length: 200 }, (_, i) => shareAt(months, tops, -50 + i * 12))
    expect(shares).toEqual([...shares].sort((a, b) => a - b))
  })

  it('are found again from their share', () => {
    expect([0, 0.32, 0.34, 0.7, 1].map(share => monthAtShare(3, share))).toEqual([0, 0, 1, 2, 2])
  })
})

describe('yearMarks', () => {
  function year(key: number, count: number) {
    return Array.from({ length: count }, (_, i) => `${key}-${String(count - i).padStart(2, '0')}`)
  }

  it('marks a year where it starts', () => {
    expect(yearMarks([
      ...year(2026, 12),
      ...year(2025, 12),
    ], 0.1)).toEqual([
      { year: '2026', share: 0 },
      { year: '2025', share: 0.5 },
    ])
  })

  it('leaves out a year with no room, such as the new one in January', () => {
    const marks = yearMarks([
      ...year(2027, 1),
      ...year(2026, 12),
      ...year(2025, 12),
    ], 0.1)
    expect(marks.map(mark => mark.year)).toEqual(['2026', '2025'])
  })
})
