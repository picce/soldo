<script setup lang="ts">
import { useElementSize, useEventListener, useTimeoutFn } from '@vueuse/core'
import { computed, ref, useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'
import AppIcon from '@/components/AppIcon.vue'
import { monthAtShare, yearMarks } from '@/domain/day-layout'
import { periodLabel } from '@/domain/periods'
import { useIntlLocale } from '@/i18n/locale'

/**
 * A handle on the right edge of a long list, to jump to a month of years ago
 * (docs/specs/released/indice-mesi.md). It shows while the page scrolls; dragged, it says month and year
 * next to the finger, with the years along the edge. Every month takes the same step, so a month
 * with two rows is as easy to reach as a busy one. The list moves when the finger rests on a
 * month or lets go: drawing every month on the way would be work nobody sees. For the keyboard
 * and screen readers it is a slider, a month at a time. It is fixed above «− Uscita».
 */
const props = defineProps<{
  /** The months of the list, `YYYY-MM`, newest first. */
  months: string[]
  /**
   * Where the list is: the index of its month, and the position from 0 to 1. A reactive object
   * and not two values: it changes at every scroll, and only this component draws again.
   */
  place: Readonly<{ month: number, position: number }>
}>()

const emit = defineEmits<{
  pick: [month: number, position: number]
}>()

/** True while the handle is dragged: the page steps the list back. */
const dragging = defineModel<boolean>('dragging', { default: false })

/** How long the handle stays after the last scroll, in ms. */
const HIDE_AFTER = 1500
/** How long the finger rests on a month before the list goes there, in ms. */
const REST = 120
/** Room a year needs along the edge, in pixels. */
const YEAR_ROOM = 24

const { t } = useI18n()
const intlLocale = useIntlLocale()

const track = useTemplateRef<HTMLElement>('track')
const handle = useTemplateRef<HTMLElement>('handle')
const { height } = useElementSize(track)

// While dragged, the handle is where the finger is; otherwise where the list is.
const held = ref({ month: 0, position: 0 })
const now = computed(() => dragging.value
  ? held.value
  : props.place)

const labels = computed(() => props.months.map(month => periodLabel({ unit: 'month', anchor: `${month}-01` }, intlLocale.value)))
const label = computed(() => labels.value[now.value.month] ?? '')
const year = computed(() => props.months[now.value.month]?.slice(0, 4))
const years = computed(() => {
  const room = height.value - (handle.value?.offsetHeight ?? 0)
  return room > 0
    ? yearMarks(props.months, YEAR_ROOM / room)
    : []
})

const awake = ref(false)
const focused = ref(false)
const hovered = ref(false)
const { start: hideLater } = useTimeoutFn(() => {
  awake.value = false
}, HIDE_AFTER, { immediate: false })
const visible = computed(() => awake.value || focused.value || hovered.value || dragging.value)

function wake() {
  awake.value = true
  hideLater()
}
useEventListener(window, 'scroll', wake, { passive: true })

const { start: pickLater, stop: cancelPick } = useTimeoutFn(() => {
  emit('pick', held.value.month, held.value.position)
}, REST, { immediate: false })

/** From the finger to the track: where the center of the handle can go, and how far it was taken from it. */
let grab: { id: number, from: number, span: number, startedAt: number } | null = null

function onPointerDown(event: PointerEvent) {
  if (!event.isPrimary || event.button !== 0 || !track.value || !handle.value)
    return
  const rail = track.value.getBoundingClientRect()
  const box = handle.value.getBoundingClientRect()
  grab = {
    id: event.pointerId,
    from: rail.top + (event.clientY - box.top),
    span: Math.max(1, rail.height - box.height),
    startedAt: props.place.position,
  }
  handle.value.setPointerCapture?.(event.pointerId)
  held.value = { ...props.place }
  dragging.value = true
}

function onPointerMove(event: PointerEvent) {
  if (event.pointerId !== grab?.id)
    return
  const position = Math.min(1, Math.max(0, (event.clientY - grab.from) / grab.span))
  const month = monthAtShare(props.months.length, position)
  if (month !== held.value.month)
    pickLater()
  held.value = { month, position }
}

function onPointerEnd(event: PointerEvent) {
  if (event.pointerId !== grab?.id)
    return
  cancelPick()
  // A tap that moved nothing goes nowhere.
  if (held.value.position !== grab.startedAt)
    emit('pick', held.value.month, held.value.position)
  grab = null
  dragging.value = false
  wake()
}

/** Months per key; up is towards today, as the handle goes. */
const STEPS: Record<string, number> = {
  ArrowUp: -1,
  ArrowDown: 1,
  PageUp: -12,
  PageDown: 12,
  Home: -Infinity,
  End: Infinity,
}

function onKeydown(event: KeyboardEvent) {
  const step = STEPS[event.key]
  if (step === undefined)
    return
  event.preventDefault()
  focused.value = true
  const month = Math.min(props.months.length - 1, Math.max(0, props.place.month + step))
  emit('pick', month, month / props.months.length)
}

/** Reached with the keyboard it stays in sight; a finger gives it the focus too, but lets go. */
function onFocus() {
  focused.value = handle.value?.matches(':focus-visible') ?? false
}
</script>

<template>
  <div ref="track" class="month-index" :class="{ 'month-index--visible': visible, 'month-index--dragging': dragging }">
    <span class="month-index__rail" aria-hidden="true" />
    <span
      v-for="mark in years"
      :key="mark.year"
      class="month-index__year type-label"
      :class="{ 'month-index__year--on': mark.year === year }"
      :style="{ '--share': mark.share }"
      aria-hidden="true"
    >{{ mark.year }}</span>
    <span v-if="dragging" class="month-index__bubble" :style="{ '--share': now.position }" aria-hidden="true">{{ label }}</span>
    <div
      ref="handle"
      class="month-index__handle"
      :style="{ '--share': now.position }"
      role="slider"
      tabindex="0"
      aria-orientation="vertical"
      :aria-label="t('transactions.monthIndex')"
      aria-valuemin="1"
      :aria-valuemax="months.length"
      :aria-valuenow="months.length - now.month"
      :aria-valuetext="label"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerEnd"
      @pointercancel="onPointerEnd"
      @pointerenter="hovered = $event.pointerType === 'mouse'"
      @pointerleave="hovered = false"
      @focus="onFocus"
      @blur="focused = false"
      @keydown="onKeydown"
    >
      <AppIcon name="caret-up" weight="regular" />
      <AppIcon name="caret-down" weight="regular" />
    </div>
  </div>
</template>

<style scoped>
/* In the margin of the page, from under the status bar to above «− Uscita». */
.month-index {
  --handle-height: 2.75rem;

  position: fixed;
  top: calc(env(safe-area-inset-top) + 0.75rem);
  bottom: calc(var(--bottom-nav-height) + env(safe-area-inset-bottom) + var(--quick-add-height) + 1.5rem);
  /* On a wide screen it stays at the edge of the column of the page. */
  inset-inline-end: max(0px, calc((100vw - 40rem) / 2));
  z-index: 9;
  width: var(--page-gutter);
  opacity: 0;
  pointer-events: none;
  transition: opacity var(--motion-quick) var(--motion-ease-exit);
}

.month-index--visible {
  opacity: 1;
  transition-timing-function: var(--motion-ease);
}

.month-index__rail {
  position: absolute;
  inset-block: 0;
  inset-inline-end: 0.5625rem;
  width: 2px;
  background: var(--color-line);
  border-radius: 1px;
}

.month-index__rail,
.month-index__year {
  opacity: 0;
  transition: opacity var(--motion-quick) var(--motion-ease);
}

.month-index--dragging .month-index__rail,
.month-index--dragging .month-index__year {
  opacity: 1;
}

.month-index__handle {
  position: absolute;
  top: calc(var(--share) * (100% - var(--handle-height)));
  inset-inline-end: 0.125rem;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.375rem;
  width: 1rem;
  height: var(--handle-height);
  background: var(--color-card);
  border: 1px solid var(--color-ink);
  border-radius: 0.5rem;
  color: var(--color-ink);
  cursor: grab;
  touch-action: none;
  user-select: none;
  -webkit-touch-callout: none;
}

/* A 44 x 54 px touch area, over the edge of the rows. */
.month-index__handle::before {
  content: '';
  position: absolute;
  inset: -0.375rem -0.1875rem -0.375rem -1.6875rem;
}

.month-index--visible .month-index__handle {
  pointer-events: auto;
}

@media (hover: hover) {
  .month-index__handle:hover {
    background: var(--color-hover);
  }
}

.month-index--dragging .month-index__handle {
  background: var(--color-pen);
  border-color: var(--color-pen);
  color: var(--color-on-pen);
  cursor: grabbing;
}

.month-index__handle:focus-visible {
  outline: 2px solid var(--color-pen);
  outline-offset: 2px;
}

.month-index__handle .app-icon {
  --app-icon-size: 0.625rem;
}

.month-index__year {
  position: absolute;
  top: calc(var(--share) * (100% - var(--handle-height)) + var(--handle-height) / 2 - 0.625rem);
  inset-inline-end: 1.625rem;
  display: flex;
  align-items: center;
  height: 1.25rem;
  padding-inline: 0.3125rem;
  background: var(--color-card);
  border: 1px solid var(--color-line);
  border-radius: 0.25rem;
  color: var(--color-ink-2);
}

.month-index__year--on {
  border-color: var(--color-ink);
  color: var(--color-ink);
}

/* Far enough from the edge for the finger not to cover it. */
.month-index__bubble {
  position: absolute;
  top: calc(var(--share) * (100% - var(--handle-height)));
  inset-inline-end: 4.75rem;
  display: flex;
  align-items: center;
  height: var(--handle-height);
  padding-inline: 1rem;
  background: var(--color-card);
  border: 1px solid var(--color-ink);
  border-radius: var(--rounded);
  color: var(--color-ink);
  font-size: 1.125rem;
  font-weight: 600;
  white-space: nowrap;
}

@media (prefers-reduced-motion: reduce) {
  .month-index,
  .month-index__rail,
  .month-index__year {
    transition: none;
  }
}
</style>
