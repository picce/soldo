import type { MonefyRow } from './monefy'
import { describe, expect, it } from 'vitest'
import { readCsv } from './csv'
import { monefyExternalIds, monefyTransferIds } from './external-id'
import { fixtureBytes, fixtureText } from './fixtures/files'
import { isMonefyTable, readMonefy } from './monefy'
import { splitByDate } from './monefy-series'
import { readStatementBytes } from './read'

const table = () => readCsv(fixtureText('monefy.csv'))

function row(date: string, amountCents: number, line = 2, extra: Partial<MonefyRow> = {}): MonefyRow {
  return {
    line,
    date,
    amountCents,
    account: 'Carta',
    category: 'Abbonamenti',
    description: 'Streaming',
    ...extra,
  }
}

describe('isMonefyTable', () => {
  it('knows the header of the export', () => {
    expect(isMonefyTable(table())).toBe(true)
    expect(isMonefyTable([
      [
        'Date',
        'Account',
        'Category',
        'Amount',
        'Currency',
        'Converted amount',
        'Currency',
        'Description',
        '',
      ],
    ])).toBe(true)
  })

  it('does not take a bank statement for it', () => {
    expect(isMonefyTable(readCsv(fixtureText('banca-importo.csv')))).toBe(false)
    expect(isMonefyTable([
      [
        'date',
        'account',
        'category',
        'amount',
      ],
    ])).toBe(false)
    expect(isMonefyTable([])).toBe(false)
  })
})

describe('readStatementBytes', () => {
  it('opens the export of Monefy as such', async () => {
    const reading = await readStatementBytes(fixtureBytes('monefy.csv'), 'Monefy.Data.csv')
    expect(reading.ok && [reading.statement.kind, reading.statement.format]).toEqual(['monefy', 'csv'])
  })
})

describe('readMonefy', () => {
  const reading = readMonefy(table())

  it('reads date, account, category, amount and description', () => {
    expect(reading.rows[0]).toEqual({
      line: 2,
      date: '2026-01-03',
      amountCents: -2340,
      account: 'Cash',
      category: 'Food',
      description: 'Mercato',
    })
    expect(reading.rows.find(item => item.category === 'Eating out')?.description).toBe('Pizza, birra')
  })

  it('reads the thousands written with a comma', () => {
    expect(reading.rows.find(item => item.category === 'Salary')?.amountCents).toBe(215_075)
    expect(reading.rows.find(item => item.category === 'Freelance')?.amountCents).toBe(120_000)
  })

  it('keeps two equal rows, cleans the names and allows an empty description', () => {
    expect(reading.rows.filter(item => item.category === 'Food')).toHaveLength(2)
    expect(reading.rows.find(item => item.amountCents === -1890)?.category).toBe('Books')
    expect(reading.rows.find(item => item.category === 'Caffè')?.description).toBe('')
  })

  it('uses the converted amount of another currency, when it is in euro', () => {
    expect(reading.rows.find(item => item.category === 'Car')?.amountCents).toBe(-41_530)
    expect(reading.skipped.currency).toBe(1)
  })

  it('puts the two rows of a transfer back together', () => {
    expect(reading.transfers).toEqual([
      {
        line: 8,
        date: '2026-01-20',
        amountCents: 20_000,
        from: 'Conto Banca',
        to: 'Cash',
        description: 'Prelievo',
      },
    ])
    expect(reading.rows.some(item => item.category.includes('\''))).toBe(false)
    expect(reading.skipped.unpaired).toBe(1)
  })

  it('tells a quoted name that is no account from a transfer', () => {
    const read = readMonefy([
      [
        'date',
        'account',
        'category',
        'amount',
        'currency',
        'converted amount',
        'currency',
        'description',
      ],
      [
        '01/02/2026',
        'Cash',
        'Regalo \'Anna\'',
        '-20',
        'EUR',
        '-20',
        'EUR',
        '',
      ],
      [
        '01/02/2026',
        'Cash',
        'To \'Cash\'',
        '-20',
        'EUR',
        '-20',
        'EUR',
        '',
      ],
    ])
    expect(read.rows.map(item => item.category)).toEqual(['Regalo \'Anna\'', 'To \'Cash\''])
    expect(read.transfers).toEqual([])
  })

  it('counts the rows it cannot read', () => {
    const read = readMonefy([
      [
        'date',
        'account',
        'category',
        'amount',
        'currency',
        'converted amount',
        'currency',
        'description',
      ],
      [
        '01/02/2026',
        'Cash',
        'Food',
        '-20',
        'EUR',
        '-20',
        'EUR',
        '',
      ],
      [
        'ieri',
        'Cash',
        'Food',
        '-20',
        'EUR',
        '-20',
        'EUR',
        '',
      ],
      [
        '02/02/2026',
        'Cash',
        'Food',
        'molto',
        'EUR',
        'molto',
        'EUR',
        '',
      ],
      [
        '03/02/2026',
        '',
        'Food',
        '-5',
        'EUR',
        '-5',
        'EUR',
        '',
      ],
      [
        '04/02/2026',
        'Cash',
        'Food',
        '0',
        'EUR',
        '0',
        'EUR',
        '',
      ],
    ])
    expect(read.rows).toHaveLength(1)
    expect(read.skipped.unreadable).toBe(4)
  })
})

describe('splitByDate', () => {
  it('turns the future rows of the export into a series and leaves the rest', () => {
    const { rows } = readMonefy(table())
    const split = splitByDate(rows, '2026-12-19', '2099-12-15')
    expect(split.past).toHaveLength(10)
    expect(split.series).toHaveLength(1)
    expect(split.series[0]).toMatchObject({ freq: 'monthly', interval: 1, startDate: '2099-01-15' })
    expect(split.series[0]!.rows).toHaveLength(12)
    expect(split.series[0]!.endDate).toBeUndefined()
    expect(split.single.map(item => item.description)).toEqual(['Matrimonio'])
  })

  it('follows the end of the month as the recurrences of Soldo do', () => {
    const dates = [
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
    ]
    const split = splitByDate(dates.map((date, index) => row(date, -999, index + 2)), '2026-12-31', '2027-12-31')
    expect(split.series[0]).toMatchObject({
      freq: 'monthly',
      interval: 1,
      startDate: '2027-01-31',
      endDate: '2027-04-30',
    })
  })

  it('finds weekly, every other month and yearly series', () => {
    const weekly = splitByDate(['2027-01-04', '2027-01-11', '2027-01-18'].map(date => row(date, -500)), '2027-01-01', '2027-01-20')
    expect(weekly.series[0]).toMatchObject({ freq: 'weekly', interval: 1 })
    expect(weekly.series[0]!.endDate).toBeUndefined()
    const bimonthly = splitByDate(['2027-01-10', '2027-03-10', '2027-05-10'].map(date => row(date, -500)), '2027-01-01', '2027-06-30')
    expect(bimonthly.series[0]).toMatchObject({ freq: 'monthly', interval: 2 })
    const yearly = splitByDate(['2027-03-01', '2028-03-01'].map(date => row(date, -500)), '2027-01-01', '2028-03-01')
    expect(yearly.series[0]).toMatchObject({ freq: 'yearly', interval: 1 })
  })

  it('ends a series that stops before the last date of the file', () => {
    const split = splitByDate(['2027-01-10', '2027-02-10', '2027-03-10'].map(date => row(date, -500)), '2027-01-01', '2027-12-28')
    expect(split.series[0]!.endDate).toBe('2027-03-10')
  })

  it('keeps apart the rows that differ, and the irregular ones', () => {
    const split = splitByDate([
      row('2027-01-10', -500),
      row('2027-02-10', -600),
      row('2027-01-05', -700),
      row('2027-02-05', -700),
      row('2027-03-09', -700),
      row('2027-01-20', -800),
      row('2027-01-20', -800),
    ], '2027-01-01', '2027-12-31')
    expect(split.series).toEqual([])
    expect(split.single).toHaveLength(7)
  })

  it('takes today as a past day', () => {
    const split = splitByDate([
      row('2027-01-10', -500),
      row('2027-02-10', -500),
    ], '2027-01-10', '2027-02-10')
    expect(split.past).toHaveLength(1)
    expect(split.single).toHaveLength(1)
  })
})

describe('monefy ids', () => {
  it('are stable, and two equal rows get two ids', async () => {
    const { rows, transfers } = readMonefy(table())
    const ids = await monefyExternalIds(rows)
    expect(await monefyExternalIds(rows)).toEqual(ids)
    expect(new Set(ids).size).toBe(rows.length)
    expect(ids[0]).toMatch(/^mfy1:[0-9a-f]{32}$/)
    const [transfer] = await monefyTransferIds(transfers)
    expect(transfer).toMatch(/^mfy1:/)
    expect(ids).not.toContain(transfer)
  })

  it('change with the account or the category', async () => {
    const [a, b, c] = await Promise.all([
      monefyExternalIds([
        row('2026-01-01', -500),
      ]),
      monefyExternalIds([
        row('2026-01-01', -500, 2, { account: 'Cash' }),
      ]),
      monefyExternalIds([
        row('2026-01-01', -500, 2, { category: 'Svago' }),
      ]),
    ])
    expect(new Set([a[0], b[0], c[0]]).size).toBe(3)
  })
})
