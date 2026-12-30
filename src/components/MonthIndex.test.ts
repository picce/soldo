import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive } from 'vue'
import { testPlugins } from '@/test/plugins'
import MonthIndex from './MonthIndex.vue'

/** November 2026 back to December 2021: 60 months, 10 px each along a track of 600. */
const MONTHS = Array.from({ length: 60 }, (_, index) => {
  const month = 2026 * 12 + 10 - index
  return `${Math.floor(month / 12)}-${String(month % 12 + 1).padStart(2, '0')}`
})
const TRACK = 644
const HANDLE = 44

/** Tells the size of an element as soon as it is observed: happy-dom has no layout. */
class SizesAtOnce {
  constructor(private readonly tell: (entries: { target: Element, contentRect: DOMRect }[]) => void) {}
  observe(target: Element) {
    this.tell([
      {
        target,
        contentRect: target.getBoundingClientRect(),
      },
    ])
  }

  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('ResizeObserver', SizesAtOnce)
  const heightOf = (element: Element) => element.classList.contains('month-index__handle')
    ? HANDLE
    : TRACK
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return new DOMRect(0, 0, 16, heightOf(this))
  })
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return heightOf(this)
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

async function mountIndex(month = 0) {
  const place = reactive({ month, position: month / MONTHS.length })
  const wrapper = mount(MonthIndex, {
    props: { months: MONTHS, place },
    global: {
      plugins: testPlugins(),
    },
  })
  await wrapper.vm.$nextTick()
  const handle = wrapper.get('[role="slider"]')
  const at = (type: string, clientY: number) => handle.trigger(type, {
    pointerId: 1,
    isPrimary: true,
    button: 0,
    clientY,
  })
  return { wrapper, handle, place, at }
}

describe('monthIndex', () => {
  it('says month and year next to the finger, only while dragged', async () => {
    const { wrapper, at } = await mountIndex()
    expect(wrapper.find('.month-index__bubble').exists()).toBe(false)
    await at('pointerdown', 10)
    expect(wrapper.get('.month-index__bubble').text()).toBe('Novembre 2026')
    await at('pointermove', 10 + 445)
    expect(wrapper.get('.month-index__bubble').text()).toBe('Marzo 2023')
    await at('pointerup', 10 + 445)
    expect(wrapper.find('.month-index__bubble').exists()).toBe(false)
  })

  it('goes to a month when the finger rests on it, not to those on the way', async () => {
    const { wrapper, at } = await mountIndex()
    await at('pointerdown', 10)
    for (const y of [30, 60, 90, 125]) {
      await at('pointermove', 10 + y)
      vi.advanceTimersByTime(50)
    }
    expect(wrapper.emitted('pick')).toBeUndefined()
    vi.advanceTimersByTime(100)
    expect(wrapper.emitted('pick')).toEqual([
      [12, 125 / 600],
    ])
  })

  it('goes to the month at once when the finger lets go', async () => {
    const { wrapper, at } = await mountIndex()
    await at('pointerdown', 10)
    await at('pointermove', 10 + 305)
    await at('pointerup', 10 + 305)
    expect(wrapper.emitted('pick')).toEqual([
      [30, 305 / 600],
    ])
    vi.advanceTimersByTime(500)
    expect(wrapper.emitted('pick')).toHaveLength(1)
  })

  it('stops at the newest and at the oldest month', async () => {
    const { wrapper, at } = await mountIndex(20)
    await at('pointerdown', 10)
    await at('pointermove', 5000)
    expect(wrapper.get('.month-index__bubble').text()).toBe('Dicembre 2021')
    await at('pointermove', -5000)
    expect(wrapper.get('.month-index__bubble').text()).toBe('Novembre 2026')
  })

  it('goes nowhere on a tap', async () => {
    const { wrapper, at } = await mountIndex(20)
    await at('pointerdown', 10)
    await at('pointerup', 10)
    vi.advanceTimersByTime(500)
    expect(wrapper.emitted('pick')).toBeUndefined()
  })

  it('writes the years along the edge, with the one of the month in evidence', async () => {
    const { wrapper, at } = await mountIndex()
    await at('pointerdown', 10)
    await at('pointermove', 10 + 445)
    // One month of 2021 has no room for its label.
    expect(wrapper.findAll('.month-index__year').map(year => year.text())).toEqual(['2026', '2025', '2024', '2023', '2022'])
    expect(wrapper.get('.month-index__year--on').text()).toBe('2023')
  })

  it('is a slider for the keyboard, a month or a year at a time', async () => {
    const { wrapper, handle } = await mountIndex(20)
    expect(handle.attributes()).toMatchObject({
      'aria-label': 'Vai al mese',
      'aria-orientation': 'vertical',
      'aria-valuetext': 'Marzo 2025',
      'aria-valuemin': '1',
      'aria-valuemax': '60',
      'aria-valuenow': '40',
    })
    for (const key of [
      'ArrowUp',
      'ArrowDown',
      'PageUp',
      'PageDown',
      'Home',
      'End',
      'Enter',
    ])
      await handle.trigger('keydown', { key })
    expect(wrapper.emitted('pick')!.map(([month]) => month)).toEqual([19, 21, 8, 32, 0, 59])
  })

  it('shows while the page scrolls and hides a moment after', async () => {
    const { wrapper } = await mountIndex()
    expect(wrapper.classes()).not.toContain('month-index--visible')
    window.dispatchEvent(new Event('scroll'))
    await wrapper.vm.$nextTick()
    expect(wrapper.classes()).toContain('month-index--visible')
    await vi.advanceTimersByTimeAsync(1400)
    expect(wrapper.classes()).toContain('month-index--visible')
    await vi.advanceTimersByTimeAsync(200)
    expect(wrapper.classes()).not.toContain('month-index--visible')
  })
})
