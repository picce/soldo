<script setup lang="ts">
import type { RowChange } from './ImportRowSheet.vue'
import type { LinkContext, MonefyChoices, MonefyNames } from './monefy-links'
import type { MonefyPreview, MonefyPreviewRow, MonefySeriesRow, MonefyTransferRow } from './monefy-preview'
import type { Account, Category, PaymentMethod, Recurrence, Transaction } from '@/db/schema'
import type { MonefyReading, MonefyRow } from '@/import/monefy'
import type { MonefyDates } from '@/import/monefy-series'
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { showToast } from '@/app/toast'
import AppIcon from '@/components/AppIcon.vue'
import CheckRow from '@/components/CheckRow.vue'
import SubPage from '@/components/SubPage.vue'
import { accountName, paymentMethodName, transferRoute } from '@/db/names'
import { listAccounts } from '@/db/repositories/accounts'
import { listCategories } from '@/db/repositories/categories'
import { duplicateCandidates, importedExternalIds } from '@/db/repositories/import'
import { commitMonefyImport, listImportLinks, undoMonefyImport } from '@/db/repositories/monefy'
import { listPaymentMethods } from '@/db/repositories/payment-methods'
import { listRecurrences } from '@/db/repositories/recurrences'
import { formatDate, today } from '@/domain/dates'
import { formatAmount } from '@/domain/money'
import { describeEveryInline, recurrenceName } from '@/features/recurrences/describe'
import DayGroup from '@/features/transactions/DayGroup.vue'
import { useIntlLocale } from '@/i18n/locale'
import { findPossibleDuplicates } from '@/import/duplicates'
import { monefyExternalIds, monefyTransferIds } from '@/import/external-id'
import { readMonefy } from '@/import/monefy'
import { splitByDate } from '@/import/monefy-series'
import ImportRow from './ImportRow.vue'
import ImportRowSheet from './ImportRowSheet.vue'
import { monefyFile } from './monefy-file'
import { allLinked, draftsOf, namesOf, suggestChoices } from './monefy-links'
import { buildMonefyPreview, countMonefy, duplicateGroups, toMonefyPlan, withDuplicates } from './monefy-preview'
import MonefyLinks from './MonefyLinks.vue'

/**
 * The import from Monefy (docs/specs/released/import-da-monefy.md, "Interfaccia"), after the file chosen in
 * the import: «Abbina» (the address without `passo`), then the preview (`?passo=anteprima`).
 * When every name of the export already has its link, it opens on the preview.
 */
type Step = 'links' | 'preview'

const { t } = useI18n()
const intlLocale = useIntlLocale()
const route = useRoute()
const router = useRouter()

const step = computed<Step>(() => route.query.passo === 'anteprima'
  ? 'preview'
  : 'links')

/** How many rows of the preview are drawn at first, and added by «Mostra altri». */
const PAGE = 300

// The export, read once.
const reading = shallowRef<MonefyReading>()
const dates = shallowRef<MonefyDates>()
const idOf = shallowRef(new Map<MonefyRow, string>())
const transferIds = shallowRef<string[]>([])
const imported = shallowRef(new Set<string>())
const context = shallowRef<LinkContext>({
  links: [],
  accounts: [],
  methods: [],
  categories: [],
})
const recurrences = shallowRef<Recurrence[]>([])
const names = shallowRef<MonefyNames>({ accounts: [], expense: [], income: [] })
const choices = ref<MonefyChoices>({ accounts: {}, expense: {}, income: {} })
const ready = ref(false)

const drafts = computed(() => draftsOf(names.value, choices.value, context.value))

async function prepare(): Promise<boolean> {
  const file = monefyFile.value
  if (!file)
    return false
  const read = readMonefy(file.table)
  const horizon = [
    ...read.rows.map(row => row.date),
    ...read.transfers.map(transfer => transfer.date),
  ].sort().pop() ?? today()
  const [rowIds, transfers] = await Promise.all([
    monefyExternalIds(read.rows),
    monefyTransferIds(read.transfers),
  ])
  const [accounts, methods, categories, links, series, done] = await Promise.all([
    listAccounts(),
    listPaymentMethods(),
    listCategories(),
    listImportLinks(),
    listRecurrences(),
    importedExternalIds([
      ...rowIds,
      ...transfers,
    ]),
  ])
  reading.value = read
  dates.value = splitByDate(read.rows, today(), horizon)
  idOf.value = new Map(read.rows.map((row, index) => [row, rowIds[index]!]))
  transferIds.value = transfers
  imported.value = done
  context.value = { links, accounts, methods, categories }
  recurrences.value = series
  names.value = namesOf(read.rows, read.transfers)
  choices.value = suggestChoices(names.value, context.value)
  ready.value = true
  return true
}

// The preview.
const preview = shallowRef<MonefyPreview>()
const visible = ref(PAGE)

async function preparePreview() {
  const read = reading.value
  const split = dates.value
  if (!read || !split)
    return
  const current = drafts.value
  const withId = (row: MonefyRow) => ({
    row,
    id: idOf.value.get(row)!,
  })
  const built = buildMonefyPreview({
    past: split.past.map(withId),
    single: split.single.map(withId),
    transfers: read.transfers.map((transfer, index) => ({ transfer, id: transferIds.value[index]! })),
    series: split.series,
    imported: imported.value,
    drafts: current,
    methods: [
      ...context.value.methods,
      ...current.methods,
    ],
    recurrences: recurrences.value,
    today: today(),
  })
  const groups = duplicateGroups(built.rows)
  const duplicates = new Map<string, Transaction>()
  if (groups.size) {
    const days = [
      ...groups.values(),
    ].flat().map(row => row.row.date).sort()
    const candidates = await duplicateCandidates(days[0]!, days[days.length - 1]!)
    for (const [accountId, rows] of groups) {
      const ofAccount = candidates.filter(candidate => candidate.transaction.accountId === accountId)
      const byId = new Map(ofAccount.map(candidate => [candidate.id, candidate.transaction]))
      const found = findPossibleDuplicates(rows.map(row => ({ key: row.key, date: row.row.date, amountCents: row.row.amountCents })), ofAccount)
      for (const [key, id] of found)
        duplicates.set(key, byId.get(id)!)
    }
  }
  preview.value = {
    ...built,
    rows: withDuplicates(built.rows, duplicates),
  }
  visible.value = PAGE
}

async function confirmLinks() {
  await preparePreview()
  await router.push({
    query: { passo: 'anteprima' },
  })
}

const accounts = computed(() => new Map<string, Account>([
  ...context.value.accounts,
  ...drafts.value.accounts,
].map(account => [account.id, account])))
const methods = computed(() => new Map<string, PaymentMethod>([
  ...context.value.methods,
  ...drafts.value.methods,
].map(method => [method.id, method])))
const allCategories = computed<Category[]>(() => [
  ...context.value.categories,
  ...drafts.value.categories,
])
const categoryById = computed(() => new Map(allCategories.value.map(category => [category.id, category])))

const counts = computed(() => preview.value
  ? countMonefy(preview.value)
  : {
      add: 0,
      merge: 0,
      transfers: 0,
      series: 0,
    })
const total = computed(() => counts.value.add + counts.value.merge + counts.value.transfers)
const futureCount = computed(() => preview.value?.rows.filter(row => row.future).length ?? 0)

const summary = computed(() => {
  const value = preview.value
  if (!value)
    return ''
  const newRows = value.rows.length - futureCount.value
  return [
    t('import.preview.new', newRows),
    ...(counts.value.merge
      ? [
          t('import.preview.merge', counts.value.merge),
        ]
      : []),
    ...(value.transfers.length
      ? [
          t('import.monefy.preview.transfersCount', value.transfers.length),
        ]
      : []),
    ...(value.series.length
      ? [
          t('import.monefy.preview.seriesCount', value.series.length),
        ]
      : []),
    ...(futureCount.value
      ? [
          t('import.monefy.preview.futureCount', futureCount.value),
        ]
      : []),
    ...(value.importedCount
      ? [
          t('import.preview.imported', value.importedCount),
        ]
      : []),
  ].join(' · ')
})

const skipped = computed(() => {
  const counts = reading.value?.skipped
  if (!counts)
    return []
  return (['currency', 'unpaired', 'unreadable'] as const)
    .filter(key => counts[key])
    .map(key => t(`import.monefy.preview.${key}`, counts[key]))
})

const nothing = computed(() => !!preview.value
  && !preview.value.rows.length
  && !preview.value.transfers.length
  && !preview.value.series.length)

/** Under the category of a row: the payment method of an expense, the account of an income. */
function whereOf(row: MonefyPreviewRow): string {
  const method = methods.value.get(row.methodId)
  const account = accounts.value.get(row.accountId)
  const where = row.kind === 'expense'
    ? (method
        ? paymentMethodName(method)
        : '')
    : (account
        ? accountName(account)
        : '')
  return [
    where,
    row.future
      ? t('import.monefy.preview.future')
      : '',
  ].filter(Boolean).join(' · ')
}

const days = computed(() => {
  const groups: { date: string, rows: MonefyPreviewRow[], totalCents: number }[] = []
  for (const row of preview.value?.rows.slice(0, visible.value) ?? []) {
    let group = groups[groups.length - 1]
    if (!group || group.date !== row.row.date) {
      group = { date: row.row.date, rows: [], totalCents: 0 }
      groups.push(group)
    }
    group.rows.push(row)
    if (row.include && !(row.duplicateOf && row.merge))
      group.totalCents += row.row.amountCents
  }
  return groups
})
const more = computed(() => (preview.value?.rows.length ?? 0) > visible.value)

const longDate = (date: string) => formatDate(date, intlLocale.value, { day: 'numeric', month: 'long', year: 'numeric' })
const money = (cents: number) => formatAmount(Math.abs(cents), intlLocale.value, { currency: true })

function seriesLabel(row: MonefySeriesRow): string {
  const first = row.series.rows[0]!
  return recurrenceName({ kind: row.kind, note: first.description }, categoryById.value.get(row.categoryId))
}

function seriesHint(row: MonefySeriesRow): string {
  const values = {
    amount: money(row.series.rows[0]!.amountCents),
    every: describeEveryInline(row.series),
    date: longDate(row.series.startDate),
    ...(row.series.endDate
      ? {
          end: longDate(row.series.endDate),
        }
      : {}),
  }
  return row.series.endDate
    ? t('import.monefy.preview.seriesUntil', values)
    : t('import.monefy.preview.seriesDetail', values)
}

function transferLabel(row: MonefyTransferRow): string {
  return `${transferRoute(accounts.value.get(row.fromAccountId), accounts.value.get(row.toAccountId))} · ${money(row.transfer.amountCents)}`
}

function transferHint(row: MonefyTransferRow): string {
  return [
    longDate(row.transfer.date),
    row.transfer.description,
    row.future
      ? t('import.monefy.preview.future')
      : '',
  ].filter(Boolean).join(' · ')
}

function setSeries(key: string, include: boolean) {
  if (preview.value) {
    preview.value = {
      ...preview.value,
      series: preview.value.series.map(row => row.key === key
        ? { ...row, include }
        : row),
    }
  }
}

function setTransfer(key: string, include: boolean) {
  if (preview.value) {
    preview.value = {
      ...preview.value,
      transfers: preview.value.transfers.map(row => row.key === key
        ? { ...row, include }
        : row),
    }
  }
}

const editing = ref<MonefyPreviewRow | null>(null)
const rowSheetOpen = ref(false)

function openRow(row: MonefyPreviewRow) {
  editing.value = row
  rowSheetOpen.value = true
}

function applyRow(change: RowChange) {
  const target = editing.value
  if (!target || !preview.value)
    return
  preview.value = {
    ...preview.value,
    rows: preview.value.rows.map(row => row.key === target.key
      ? {
          ...row,
          include: change.include,
          merge: change.merge,
          categoryId: change.categoryId,
          manual: row.manual || change.categoryId !== row.categoryId,
        }
      : row),
  }
}

const busy = ref(false)

async function commit() {
  const value = preview.value
  if (!value || busy.value)
    return
  busy.value = true
  try {
    const plan = toMonefyPlan(value, drafts.value, names.value)
    const result = await commitMonefyImport(plan)
    const count = plan.add.length + plan.merge.length + plan.transfers.length
    const series = plan.recurrences.length
    monefyFile.value = undefined
    await router.replace({ name: 'transactions' })
    showToast({
      // Two plurals in one sentence: each its own message, so each picks its form.
      message: !series
        ? t('import.done', count)
        : count
          ? t('import.monefy.done', {
              movements: t('import.done', count),
              series: t('import.monefy.preview.seriesCount', series),
            })
          : t('import.monefy.doneSeries', series),
      action: {
        label: t('common.undo'),
        run: async () => {
          await undoMonefyImport(result)
          showToast({
            message: t('import.undone'),
          })
        },
      },
    })
  }
  catch {
    showToast({
      message: t('import.failed'),
    })
  }
  finally {
    busy.value = false
  }
}

// Without the file (a reload, an address typed by hand) it starts again from the import.
onMounted(async () => {
  if (!await prepare()) {
    await router.replace({ name: 'import' })
    return
  }
  if (step.value === 'preview' || allLinked(names.value, context.value)) {
    await preparePreview()
    if (step.value !== 'preview') {
      await router.replace({
        query: { passo: 'anteprima' },
      })
    }
  }
})

// Back to «Abbina» and then forward again: the preview follows the new choices.
watch(choices, () => {
  if (step.value === 'links')
    preview.value = undefined
}, { deep: true })
watch(step, async (current, previous) => {
  if (current === 'preview' && previous === 'links' && ready.value && !preview.value)
    await preparePreview()
})
</script>

<template>
  <SubPage :title="t('import.monefy.title')" :back="{ name: 'import' }">
    <p v-if="!ready" class="monefy__muted type-small" role="status">
      {{ t('import.file.reading') }}
    </p>

    <section v-else-if="step === 'links'" class="monefy__step" aria-labelledby="monefy-links">
      <h2 id="monefy-links" class="monefy__title type-title">
        {{ t('import.monefy.links.title') }}
      </h2>
      <p class="monefy__muted type-small">
        {{ monefyFile?.fileName }} · {{ t('import.monefy.links.hint') }}
      </p>
      <MonefyLinks v-model="choices" :names="names" :context="context" :drafts="drafts" />
    </section>

    <section v-else-if="preview" class="monefy__step" aria-labelledby="monefy-preview">
      <h2 id="monefy-preview" class="monefy__title type-title">
        {{ t('import.preview.title') }}
      </h2>
      <p class="monefy__muted type-small">
        {{ summary }}
      </p>
      <p v-for="line in skipped" :key="line" class="monefy__muted type-small">
        {{ line }}
      </p>
      <button type="button" class="monefy__link type-body" @click="router.push({ query: {} })">
        {{ t('import.monefy.links.preview') }}
      </button>

      <p v-if="nothing" class="monefy__text type-body">
        {{ t('import.monefy.preview.nothing') }}
      </p>
      <template v-else>
        <p class="monefy__note type-small">
          <AppIcon name="warning" class="monefy__note-icon" />
          {{ t('import.monefy.preview.balances') }}
        </p>

        <section v-if="preview.series.length" class="monefy__group" aria-labelledby="monefy-series">
          <h3 id="monefy-series" class="monefy__label type-label">
            {{ t('import.monefy.preview.series') }}
          </h3>
          <p class="monefy__muted type-small">
            {{ t('import.monefy.preview.seriesHint') }}
          </p>
          <div class="monefy__card">
            <CheckRow
              v-for="row in preview.series"
              :key="row.key"
              :model-value="row.include"
              :label="seriesLabel(row)"
              :hint="seriesHint(row)"
              @update:model-value="setSeries(row.key, $event)"
            />
          </div>
        </section>

        <section v-if="preview.transfers.length" class="monefy__group" aria-labelledby="monefy-transfers">
          <h3 id="monefy-transfers" class="monefy__label type-label">
            {{ t('import.monefy.preview.transfers') }}
          </h3>
          <div class="monefy__card">
            <template v-for="row in preview.transfers" :key="row.key">
              <p v-if="row.sameAccount" class="monefy__same type-small">
                <span class="type-body">{{ transferLabel(row) }}</span>
                <span>{{ transferHint(row) }} · {{ t('import.monefy.preview.sameAccount') }}</span>
              </p>
              <CheckRow
                v-else
                :model-value="row.include"
                :label="transferLabel(row)"
                :hint="transferHint(row)"
                @update:model-value="setTransfer(row.key, $event)"
              />
            </template>
          </div>
        </section>

        <section v-if="preview.rows.length" class="monefy__group" aria-labelledby="monefy-rows">
          <h3 id="monefy-rows" class="monefy__label type-label">
            {{ t('import.monefy.preview.movements') }}
          </h3>
          <p class="monefy__muted type-small">
            {{ t('import.preview.hint') }}
          </p>
          <div class="monefy__days" role="region" :aria-label="t('import.preview.list')">
            <DayGroup v-for="day in days" :key="day.date" :date="day.date" :total-cents="day.totalCents">
              <li v-for="row in day.rows" :key="row.key">
                <ImportRow
                  :item="row"
                  :category="row.categoryId ? categoryById.get(row.categoryId) : undefined"
                  :where="whereOf(row)"
                  @open="openRow(row)"
                />
              </li>
            </DayGroup>
          </div>
          <VvButton v-if="more" :label="t('import.monefy.preview.more')" class="monefy__more" @click="visible += PAGE" />
        </section>
      </template>
      <ImportRowSheet v-model:open="rowSheetOpen" :item="editing" :categories="allCategories" :rules="false" @apply="applyRow" />
    </section>

    <template v-if="ready && (step === 'links' || (preview && !nothing))" #footer>
      <VvButton
        v-if="step === 'links'"
        :label="t('import.monefy.links.continue')"
        modifiers="primary"
        class="monefy__action"
        @click="confirmLinks"
      />
      <VvButton
        v-else
        :label="busy ? t('import.preview.busy') : t('import.preview.commit', total)"
        modifiers="primary"
        class="monefy__action"
        :disabled="!(total || counts.series) || busy"
        @click="commit"
      >
        <template #before>
          <AppIcon name="check" class="monefy__action-icon" />
        </template>
      </VvButton>
    </template>
  </SubPage>
</template>

<style scoped>
.monefy__step {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.monefy__group {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  margin-top: 0.5rem;
}

.monefy__title,
.monefy__text,
.monefy__muted,
.monefy__label,
.monefy__note {
  margin: 0;
}

.monefy__muted {
  color: var(--color-ink-2);
}

.monefy__note {
  display: flex;
  gap: 0.5rem;
  align-items: flex-start;
  color: var(--color-ink-2);
}

.monefy__note-icon {
  --app-icon-size: 1.125rem;

  flex-shrink: 0;
}

.monefy__card {
  display: flex;
  flex-direction: column;
  padding: 0.25rem 0.75rem;
  background: var(--color-card);
  border: 1px solid var(--color-line);
  border-radius: var(--rounded);
}

.monefy__same {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
  margin: 0;
  padding: 0.75rem 0;
  color: var(--color-ink-2);
}

.monefy__days {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
  margin-top: 0.25rem;
}

.monefy__more {
  align-self: center;
  min-height: 2.75rem;
}

/* A quiet action, as «Cambia le colonne» in the import from a file. */
.monefy__link {
  align-self: flex-start;
  min-height: 2.75rem;
  margin-inline: -0.75rem;
  padding: 0 0.75rem;
  border: 0;
  background: none;
  border-radius: var(--rounded);
  color: var(--color-pen);
  font: inherit;
  cursor: pointer;
  transition: background-color var(--motion-press) var(--motion-ease);
}

@media (hover: hover) {
  .monefy__link:hover {
    background: var(--color-hover);
  }
}

/* Pressed at once, released in a moment (docs/design/README.md, "Movimento"). */
.monefy__link:active {
  background: var(--color-pressed);
  transition-duration: 0s;
}

.monefy__link:focus-visible {
  outline: 2px solid var(--color-pen);
  outline-offset: 2px;
}

@media (prefers-reduced-motion: reduce) {
  .monefy__link {
    transition: none;
  }
}

.monefy__action {
  flex: 1;
  min-height: 3.25rem;
  gap: 0.75rem;
  font-size: 1rem;
}

.monefy__action-icon {
  --app-icon-size: 1.25rem;
}
</style>
