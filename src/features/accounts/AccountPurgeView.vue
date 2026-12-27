<script setup lang="ts">
import type { AccountPurgeSummary, BalanceChange } from '@/db/repositories/accounts'
import { computed, ref, shallowRef, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { goBack } from '@/app/navigation'
import { showToast } from '@/app/toast'
import { exportBackup } from '@/backup/export'
import { backupState } from '@/backup/state'
import AppIcon from '@/components/AppIcon.vue'
import DangerNote from '@/components/DangerNote.vue'
import SubPage from '@/components/SubPage.vue'
import TextField from '@/components/TextField.vue'
import { accountName } from '@/db/names'
import { accountPurgeSummary, purgeAccountTransactions, PurgeChangedError } from '@/db/repositories/accounts'
import { formatDate, today } from '@/domain/dates'
import { formatAmount } from '@/domain/money'
import { normalizeText } from '@/domain/search'
import { useIntlLocale } from '@/i18n/locale'

/**
 * Deletes for good all the transactions of an account (docs/specs/released/eliminare-movimenti-conto.md): the
 * only deletion with no «Annulla». So it is a page and not a notice: what goes, what changes
 * elsewhere, a backup within reach, and the name of the account to write before the button works.
 */
const props = defineProps<{
  id: string
}>()

const { t } = useI18n()
const router = useRouter()
const intlLocale = useIntlLocale()
const back = computed(() => ({
  name: 'account-edit',
  params: { id: props.id },
}))
const reasonId = useId()

const summary = shallowRef<AccountPurgeSummary>()
const typedName = ref('')
const busy = ref(false)
const exporting = ref(false)
const exported = ref(false)
/** How the last export or attempt to delete ended, when there is something to say. */
const exportMessage = ref('')
const error = ref('')

async function load() {
  const found = await accountPurgeSummary(props.id, today())
  if (!found) {
    void router.replace(back.value)
    return
  }
  summary.value = found
}
void load()

const name = computed(() => summary.value
  ? accountName(summary.value.balance.account)
  : '')

const confirmed = computed(() => !!name.value && normalizeText(typedName.value) === normalizeText(name.value))

const number = computed(() => new Intl.NumberFormat(intlLocale.value))

function counted(key: string, count: number, named: Record<string, string> = {}) {
  return t(key, {
    ...named,
    count: number.value.format(count),
  }, count)
}

function day(date: string) {
  return formatDate(date, intlLocale.value, { day: 'numeric', month: 'long', year: 'numeric' })
}

const period = computed(() => {
  const current = summary.value
  if (!current)
    return ''
  return current.firstDate === current.lastDate
    ? t('accountPurge.onDay', {
        date: day(current.firstDate),
      })
    : t('accountPurge.period', {
        from: day(current.firstDate),
        to: day(current.lastDate),
      })
})

const kinds = computed(() => {
  const current = summary.value
  if (!current)
    return []
  return ([
    'expenses',
    'income',
    'transfers',
    'future',
  ] as const)
    .filter(key => current[key] > 0)
    .map(key => ({
      key,
      label: t(`accountPurge.${key}`),
      count: number.value.format(current[key]),
    }))
})

function balanceText({ beforeCents, afterCents }: BalanceChange) {
  const amount = (cents: number) => formatAmount(cents, intlLocale.value, { currency: true })
  return t('accountPurge.balanceChange', {
    from: amount(beforeCents),
    to: amount(afterCents),
  })
}

async function saveCopy() {
  if (exporting.value)
    return
  exporting.value = true
  exportMessage.value = ''
  try {
    if (await exportBackup() === 'done') {
      exported.value = true
      exportMessage.value = t('accountPurge.copySaved')
    }
    else {
      exportMessage.value = t('accountPurge.copyCancelled')
    }
  }
  catch {
    exportMessage.value = t('backup.exportError')
  }
  finally {
    exporting.value = false
  }
}

async function purge() {
  const current = summary.value
  if (!current || !confirmed.value || busy.value)
    return
  busy.value = true
  error.value = ''
  try {
    const count = await purgeAccountTransactions(props.id, current.snapshot)
    showToast({
      message: counted('accountPurge.done', count, { name: name.value }),
    })
    goBack(router, back.value)
  }
  catch (reason) {
    if (reason instanceof PurgeChangedError) {
      typedName.value = ''
      error.value = t('accountPurge.changed')
      await load()
    }
    else {
      error.value = t('accountPurge.failed')
    }
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <SubPage :title="t('accountPurge.title')" :back="back">
    <template v-if="summary">
      <DangerNote :title="t('accountPurge.warningTitle')">
        {{ t('accountPurge.warning', { name }) }}
      </DangerNote>

      <section class="account-purge__section" aria-labelledby="purge-what">
        <h2 id="purge-what" class="account-purge__title type-label">
          {{ t('accountPurge.what') }}
        </h2>
        <div class="account-purge__card">
          <p class="account-purge__row">
            <span class="type-body-strong">{{ counted('accountPurge.total', summary.total) }}</span>
            <span class="account-purge__muted type-small">{{ period }}</span>
          </p>
          <dl class="account-purge__kinds">
            <div v-for="kind in kinds" :key="kind.key" class="account-purge__kind">
              <dt class="type-body">
                {{ kind.label }}
              </dt>
              <dd class="type-amount">
                {{ kind.count }}
              </dd>
            </div>
          </dl>
        </div>
      </section>

      <section class="account-purge__section" aria-labelledby="purge-changes">
        <h2 id="purge-changes" class="account-purge__title type-label">
          {{ t('accountPurge.changes') }}
        </h2>
        <ul class="account-purge__card account-purge__list">
          <li class="account-purge__row">
            <span class="type-body">{{ t('accountPurge.balanceOf', { name }) }}</span>
            <span class="type-body-strong">{{ balanceText(summary.balance) }}</span>
            <span class="account-purge__muted type-small">{{ t('accountPurge.balanceInitial') }}</span>
          </li>
          <li v-for="other in summary.others" :key="other.account.id" class="account-purge__row">
            <span class="type-body">{{ t('accountPurge.balanceOf', { name: accountName(other.account) }) }}</span>
            <span class="type-body-strong">{{ balanceText(other) }}</span>
            <span class="account-purge__muted type-small">{{ counted('accountPurge.losesTransfers', other.transfers) }}</span>
          </li>
          <li class="account-purge__row type-body">
            {{ t('accountPurge.statistics') }}
          </li>
          <li v-if="summary.activeRecurrences" class="account-purge__row">
            <span class="type-body">{{ counted('accountPurge.recurrences', summary.activeRecurrences) }}</span>
            <RouterLink :to="{ name: 'recurrences' }" class="account-purge__link type-body">
              {{ t('accountPurge.openRecurrences') }}
            </RouterLink>
          </li>
        </ul>
      </section>

      <section class="account-purge__section" aria-labelledby="purge-copy">
        <h2 id="purge-copy" class="account-purge__title type-label">
          {{ t('accountPurge.copy') }}
        </h2>
        <p class="account-purge__text type-body">
          {{ t('accountPurge.copyHint') }}
        </p>
        <p v-if="backupState.connected" class="account-purge__text type-body">
          {{ t('accountPurge.copyCloud') }}
        </p>
        <VvButton
          :label="t('settings.backup.export')"
          modifiers="secondary"
          class="account-purge__export"
          :disabled="exporting || busy"
          @click="saveCopy"
        >
          <template #before>
            <AppIcon :name="exported ? 'check' : 'export'" class="account-purge__icon" />
          </template>
        </VvButton>
        <p class="account-purge__text type-small" role="status">
          {{ exportMessage }}
        </p>
      </section>

      <section class="account-purge__section">
        <TextField
          v-model="typedName"
          :label="t('accountPurge.confirmLabel', { name })"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          enterkeyhint="done"
        />
        <p :id="reasonId" class="account-purge__muted type-small">
          {{ t('accountPurge.confirmHint') }}
        </p>
        <p class="account-purge__error type-body" role="alert">
          {{ error }}
        </p>
        <!-- Not in the bar below: it is reached only after the rest of the page. -->
        <VvButton
          :label="counted('accountPurge.confirm', summary.total)"
          modifiers="danger"
          class="account-purge__action"
          :disabled="!confirmed || busy"
          :aria-describedby="reasonId"
          @click="purge"
        />
      </section>
    </template>

    <template v-if="summary" #footer>
      <VvButton
        :label="t('accountPurge.keep')"
        modifiers="secondary"
        class="account-purge__action account-purge__action--bar"
        :disabled="busy"
        @click="goBack(router, back)"
      />
    </template>
  </SubPage>
</template>

<style scoped>
.account-purge__section {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  margin-top: 0.5rem;
}

.account-purge__title,
.account-purge__text,
.account-purge__muted,
.account-purge__error {
  margin: 0;
}

.account-purge__muted {
  color: var(--color-ink-2);
}

.account-purge__error {
  color: var(--color-danger);
}

.account-purge__card {
  margin: 0;
  padding: 0;
  list-style: none;
  background: var(--color-card);
  border: 1px solid var(--color-line);
  border-radius: var(--rounded);
}

.account-purge__row {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
  margin: 0;
  padding: 0.75rem 0.875rem;
  overflow-wrap: anywhere;
}

.account-purge__list > li + li,
.account-purge__kinds {
  border-top: 1px solid var(--color-line);
}

.account-purge__kinds {
  margin: 0;
  padding: 0.5rem 0.875rem;
}

.account-purge__kind {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
  padding-block: 0.25rem;
}

.account-purge__kind dd {
  margin: 0;
}

.account-purge__link {
  align-self: flex-start;
  padding-block: 0.625rem;
  color: var(--color-pen);
}

.account-purge__link:active {
  color: var(--color-pen-pressed);
}

.account-purge__link:focus-visible {
  outline: 2px solid var(--color-pen);
  outline-offset: 2px;
}

.account-purge__export {
  align-self: flex-start;
  min-height: 2.75rem;
  gap: 0.75rem;
}

.account-purge__icon {
  --app-icon-size: 1.25rem;
}

.account-purge__action {
  min-height: 3.25rem;
  font-size: 1rem;
}

.account-purge__action--bar {
  flex: 1;
}
</style>
