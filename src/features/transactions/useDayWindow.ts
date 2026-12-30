import type { Ref } from 'vue'
import type { DayGroup } from '@/domain/days'
import { useEventListener, useResizeObserver } from '@vueuse/core'
import { computed, onMounted, reactive, ref, shallowRef, watch } from 'vue'
import { daysBetween, dayTops, monthAtShare, monthsOf, shareAt } from '@/domain/day-layout'

/**
 * Draws only the days of Movimenti near the screen (docs/specs/released/indice-mesi.md), from one screen
 * above to one below, with empty space as tall as the others before and after them: the page has
 * its real height at once, so it can jump to a month of years ago and come back to where it was.
 * Whole days, never a part of one: rows that open, close and are swiped work as in a plain list.
 */

/** The index shows from this many months, and from this many screens of list. */
const MONTHS_FOR_INDEX = 3
const SCREENS_FOR_INDEX = 3

/** Sizes of the default text size, until the page is measured; then kept for the next visit. */
let measured = { around: 52, row: 60, line: 1 }

export function useDayWindow<T>(list: Readonly<Ref<HTMLElement | null>>, days: Readonly<Ref<DayGroup<T>[]>>) {
  const sizes = shallowRef(measured)
  const screen = ref(window.innerHeight)
  /** The top of the screen, from the top of the list. */
  const top = ref(0)

  const tops = computed(() => dayTops(days.value, sizes.value))
  const height = computed(() => tops.value.at(-1)!)
  const months = computed(() => monthsOf(days.value))

  const near = computed(() => daysBetween(tops.value, top.value - screen.value, top.value + 2 * screen.value))
  // Two numbers and not the object: the list draws again only when they change, not at every scroll.
  const start = computed(() => near.value.start)
  const end = computed(() => near.value.end)

  const shownDays = computed(() => days.value.slice(start.value, end.value))
  const space = computed(() => ({
    paddingTop: `${tops.value[start.value]}px`,
    paddingBottom: `${height.value - tops.value[end.value]!}px`,
  }))

  const hasIndex = computed(() => months.value.length >= MONTHS_FOR_INDEX && height.value >= screen.value * SCREENS_FOR_INDEX)
  const place = reactive({ month: 0, position: 0 })
  /** Where `goTo` left the page: until it is scrolled by hand, the index stays on the month chosen. */
  let placed: number | null = null

  function follow() {
    if (!list.value)
      return
    screen.value = window.innerHeight
    top.value = -list.value.getBoundingClientRect().top
    if (placed !== null && Math.abs(window.scrollY - placed) < 1)
      return
    placed = null
    // Read at a line that goes from the top to the bottom of the screen as the page does: the
    // handle touches both ends of its track when the list does.
    const room = document.documentElement.scrollHeight - window.innerHeight
    const line = room > 0
      ? (window.scrollY / room) * window.innerHeight
      : 0
    place.position = shareAt(months.value, tops.value, top.value + line)
    place.month = monthAtShare(months.value.length, place.position)
  }

  /** Brings the newest day of a month to the top of the screen; the newest month, the whole page. */
  function goTo(month: number, position: number) {
    const target = months.value[month]
    if (!list.value || !target)
      return
    const margin = Number.parseFloat(getComputedStyle(list.value).scrollMarginTop) || 0
    const y = window.scrollY + list.value.getBoundingClientRect().top + tops.value[target.day]! - margin
    window.scrollTo(0, month === 0
      ? 0
      : y)
    placed = window.scrollY
    place.month = month
    place.position = position
    follow()
  }

  /** Width of the list when it was measured: only a new one can change the sizes. */
  let measuredAt = 0

  /** Every row is as tall as the others: the first day drawn gives the sizes of all. */
  function measure() {
    const width = list.value?.clientWidth
    const day = list.value?.firstElementChild
    const rows = day?.querySelectorAll('li')
    if (!width || width === measuredAt || !day || !rows?.length)
      return
    const [first, second] = [...rows].map(row => row.getBoundingClientRect().height)
    if (!first)
      return
    measuredAt = width
    const line = second
      ? second - first
      : measured.line
    const outer = day.getBoundingClientRect().height + (Number.parseFloat(getComputedStyle(day).marginBottom) || 0)
    const next = { around: outer - rows.length * first - (rows.length - 1) * line, row: first, line }
    if (Object.entries(next).some(([key, value]) => Math.abs(value - measured[key as keyof typeof next]) > 0.01))
      measured = next
    sizes.value = measured
  }

  useEventListener(window, ['scroll', 'resize'], follow, { passive: true })
  onMounted(follow)
  // The first days drawn, then a change of width. Not a row that opens or closes: half open, it
  // would give the wrong sizes.
  useResizeObserver(list, () => {
    measure()
    follow()
  })
  watch(tops, () => {
    placed = null
    follow()
  }, { flush: 'post' })

  return {
    shownDays,
    space,
    months,
    hasIndex,
    place,
    goTo,
  }
}
