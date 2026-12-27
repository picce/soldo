<script setup lang="ts">
import type { AccountChoice, CategoryChoice, LinkContext, MonefyChoices, MonefyDrafts, MonefyName, MonefyNames } from './monefy-links'
import type { Choice } from '@/components/ChoiceList.vue'
import type { Account, Category, CategoryKind, PaymentMethod } from '@/db/schema'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import AppIcon from '@/components/AppIcon.vue'
import BottomSheet from '@/components/BottomSheet.vue'
import ChoiceList from '@/components/ChoiceList.vue'
import { accountName, categoryName, paymentMethodName } from '@/db/names'
import { settleChoices } from './monefy-links'

/**
 * The step «Abbina» of the import from Monefy (docs/specs/released/import-da-monefy.md, "Interfaccia"): a row
 * for each account and each category of the export, with where it goes; a tap opens the list.
 * An account goes to a payment method, a new one (on an account to choose) or a new account
 * with its payment method; a category to one of its kind, or a new one with its name.
 */
const props = defineProps<{
  names: MonefyNames
  context: LinkContext
  drafts: MonefyDrafts
}>()

const choices = defineModel<MonefyChoices>({ required: true })

const { t } = useI18n()

const accounts = computed(() => new Map<string, Account>([
  ...props.context.accounts,
  ...props.drafts.accounts,
].map(account => [account.id, account])))
const methods = computed(() => new Map<string, PaymentMethod>([
  ...props.context.methods,
  ...props.drafts.methods,
].map(method => [method.id, method])))
const categories = computed(() => new Map<string, Category>([
  ...props.context.categories,
  ...props.drafts.categories,
].map(category => [category.id, category])))

interface Shown {
  title: string
  detail: string
  icon: string
  color?: number
}

function shownAccount(name: MonefyName): Shown {
  const method = methods.value.get(props.drafts.methodFor.get(name.key) ?? '')
  const account = method && accounts.value.get(method.accountId)
  const choice = settleChoices(choices.value.accounts)[name.key]
  if (choice?.kind === 'newAccount') {
    return {
      title: t('import.monefy.links.newAccount', {
        name: account
          ? accountName(account)
          : name.name,
      }),
      detail: t('import.monefy.links.newAccountDetail', {
        name: method
          ? paymentMethodName(method)
          : name.name,
      }),
      icon: account?.icon ?? 'bank',
    }
  }
  return {
    title: choice?.kind === 'newMethod'
      ? t('import.monefy.links.newMethod', {
          name: method
            ? paymentMethodName(method)
            : name.name,
        })
      : method
        ? paymentMethodName(method)
        : '',
    detail: account
      ? accountName(account)
      : '',
    icon: method?.icon ?? 'credit-card',
  }
}

function shownCategory(kind: CategoryKind, name: MonefyName): Shown {
  const category = categories.value.get(props.drafts.categoryFor.get(`${kind}|${name.key}`) ?? '')
  const isNew = choices.value[kind][name.key]?.kind !== 'category'
  return {
    title: isNew
      ? t('import.monefy.links.newCategory', {
          name: category
            ? categoryName(category)
            : name.name,
        })
      : category
        ? categoryName(category)
        : '',
    detail: '',
    icon: category?.icon ?? 'tag',
    ...(category
      ? { color: category.color }
      : {}),
  }
}

const groups = computed(() => [
  {
    id: 'accounts' as const,
    title: t('import.monefy.links.accounts'),
    hint: t('import.monefy.links.accountsHint'),
    rows: props.names.accounts.map(name => ({
      name,
      shown: shownAccount(name),
    })),
  },
  ...(['expense', 'income'] as const)
    .filter(kind => props.names[kind].length)
    .map(kind => ({
      id: kind,
      title: t(`import.monefy.links.${kind}`),
      hint: '',
      rows: props.names[kind].map(name => ({
        name,
        shown: shownCategory(kind, name),
      })),
    })),
])

// The sheet: which name, and for an account whether the payment method or its account is chosen.
const picking = ref<{ group: 'accounts' | CategoryKind, name: MonefyName, level: 'method' | 'account' }>()
const sheetOpen = computed({
  get: () => picking.value !== undefined,
  set: (open) => {
    if (!open)
      picking.value = undefined
  },
})

function open(group: 'accounts' | CategoryKind, name: MonefyName) {
  picking.value = { group, name, level: 'method' }
}

const sheetTitle = computed(() => {
  const current = picking.value
  if (!current)
    return ''
  if (current.group !== 'accounts')
    return t('import.monefy.links.chooseCategory', { name: current.name.name })
  return current.level === 'method'
    ? t('import.monefy.links.chooseMethod', { name: current.name.name })
    : t('import.monefy.links.chooseAccount', { name: current.name.name })
})

const NEW_METHOD = 'newMethod'
const NEW_ACCOUNT = 'newAccount'
const NEW_CATEGORY = 'new'

const sheetChoices = computed<Choice[]>(() => {
  const current = picking.value
  if (!current)
    return []
  const name = current.name.name
  if (current.group !== 'accounts') {
    return [
      ...props.context.categories
        .filter(category => category.kind === current.group)
        .map(category => ({
          id: category.id,
          title: categoryName(category),
          icon: category.icon,
          color: category.color,
        })),
      {
        id: NEW_CATEGORY,
        title: t('import.monefy.links.newCategory', { name }),
        icon: 'plus',
      },
    ]
  }
  if (current.level === 'method') {
    return [
      ...props.context.methods.map((method) => {
        const account = accounts.value.get(method.accountId)
        return {
          id: method.id,
          title: paymentMethodName(method),
          icon: method.icon,
          ...(account
            ? {
                detail: accountName(account),
              }
            : {}),
        }
      }),
      {
        id: NEW_METHOD,
        title: t('import.monefy.links.newMethod', { name }),
        detail: t('import.monefy.links.newMethodDetail'),
        icon: 'plus',
      },
      {
        id: NEW_ACCOUNT,
        title: t('import.monefy.links.newAccount', { name }),
        detail: t('import.monefy.links.newAccountDetail', { name }),
        icon: 'plus',
      },
    ]
  }
  const settled = settleChoices(choices.value.accounts)
  return [
    ...props.context.accounts.map(account => ({
      id: `existing:${account.id}`,
      title: accountName(account),
      icon: account.icon,
      color: account.color,
    })),
    ...props.names.accounts
      .filter(other => other.key !== current.name.key && settled[other.key]?.kind === 'newAccount')
      .map(other => ({
        id: `new:${other.key}`,
        title: t('import.monefy.links.newAccount', { name: other.name }),
        icon: 'plus',
      })),
  ]
})

const sheetSelected = computed(() => {
  const current = picking.value
  if (!current)
    return null
  if (current.group !== 'accounts') {
    const choice = choices.value[current.group][current.name.key]
    return choice?.kind === 'category'
      ? choice.categoryId
      : NEW_CATEGORY
  }
  const choice = settleChoices(choices.value.accounts)[current.name.key]
  if (current.level === 'account') {
    return choice?.kind === 'newMethod'
      ? (choice.account.kind === 'existing'
          ? `existing:${choice.account.accountId}`
          : `new:${choice.account.key}`)
      : null
  }
  if (choice?.kind === 'method')
    return choice.methodId
  return choice?.kind ?? null
})

function setAccount(key: string, choice: AccountChoice) {
  choices.value = {
    ...choices.value,
    accounts: settleChoices({ ...choices.value.accounts, [key]: choice }),
  }
}

function setCategory(kind: CategoryKind, key: string, choice: CategoryChoice) {
  choices.value = {
    ...choices.value,
    [kind]: { ...choices.value[kind], [key]: choice },
  }
}

function choose(id: string) {
  const current = picking.value
  if (!current)
    return
  const key = current.name.key
  if (current.group !== 'accounts') {
    setCategory(current.group, key, id === NEW_CATEGORY
      ? { kind: 'new' }
      : { kind: 'category', categoryId: id })
  }
  else if (current.level === 'method') {
    if (id === NEW_METHOD) {
      picking.value = { ...current, level: 'account' }
      return
    }
    setAccount(key, id === NEW_ACCOUNT
      ? { kind: 'newAccount' }
      : { kind: 'method', methodId: id })
  }
  else {
    setAccount(key, {
      kind: 'newMethod',
      account: id.startsWith('existing:')
        ? {
            kind: 'existing',
            accountId: id.slice('existing:'.length),
          }
        : {
            kind: 'new',
            key: id.slice('new:'.length),
          },
    })
  }
  picking.value = undefined
}

const created = computed(() => {
  const parts = [
    t('import.monefy.links.accountsCount', props.drafts.accounts.length),
    t('import.monefy.links.methodsCount', props.drafts.methods.length),
    t('import.monefy.links.categoriesCount', props.drafts.categories.length),
  ].filter((_, index) => [props.drafts.accounts, props.drafts.methods, props.drafts.categories][index]!.length)
  if (!parts.length)
    return t('import.monefy.links.nothingNew')
  const what = parts.length === 1
    ? parts[0]!
    : t('import.monefy.links.and', {
        list: parts.slice(0, -1).join(', '),
        last: parts[parts.length - 1],
      })
  return t('import.monefy.links.created', { what })
})
</script>

<template>
  <div class="monefy-links">
    <section v-for="group in groups" :key="group.id" class="monefy-links__group" :aria-labelledby="`monefy-links-${group.id}`">
      <h3 :id="`monefy-links-${group.id}`" class="monefy-links__label type-label">
        {{ group.title }}
      </h3>
      <p v-if="group.hint" class="monefy-links__hint type-small">
        {{ group.hint }}
      </p>
      <ul class="monefy-links__card">
        <li v-for="row in group.rows" :key="row.name.key">
          <button type="button" class="monefy-links__row" @click="open(group.id, row.name)">
            <AppIcon
              :name="row.shown.icon"
              class="monefy-links__icon"
              :style="row.shown.color ? { color: `var(--color-category-${row.shown.color})` } : undefined"
            />
            <span class="monefy-links__text">
              <span class="type-small monefy-links__from">
                {{ row.name.name }} · {{ t('import.monefy.links.movements', row.name.count) }}
              </span>
              <span class="type-body monefy-links__to">{{ row.shown.title }}</span>
              <span v-if="row.shown.detail" class="type-small monefy-links__detail">{{ row.shown.detail }}</span>
            </span>
            <AppIcon name="caret-down" class="monefy-links__caret" />
          </button>
        </li>
      </ul>
    </section>

    <p class="monefy-links__created type-small" role="status">
      {{ created }}
    </p>

    <BottomSheet v-model="sheetOpen" :title="sheetTitle">
      <ChoiceList :choices="sheetChoices" :selected="sheetSelected" :aria-label="sheetTitle" @select="choose" />
    </BottomSheet>
  </div>
</template>

<style scoped>
.monefy-links {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}

.monefy-links__group {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.monefy-links__label,
.monefy-links__hint,
.monefy-links__created {
  margin: 0;
}

.monefy-links__hint,
.monefy-links__created {
  color: var(--color-ink-2);
}

.monefy-links__card {
  margin: 0;
  padding: 0;
  overflow: hidden;
  list-style: none;
  background: var(--color-card);
  border: 1px solid var(--color-line);
  border-radius: var(--rounded);
}

.monefy-links__card > li + li {
  border-top: 1px solid var(--color-line);
}

.monefy-links__row {
  display: flex;
  align-items: center;
  gap: 0.875rem;
  width: 100%;
  min-height: 3.75rem;
  padding: 0.5rem 1rem;
  border: 0;
  background: none;
  color: var(--color-ink);
  font: inherit;
  text-align: start;
  cursor: pointer;
  transition: background-color var(--motion-press) var(--motion-ease);
}

@media (hover: hover) {
  .monefy-links__row:hover {
    background: var(--color-hover);
  }
}

/* Pressed at once, released in a moment (docs/design/README.md, "Movimento"). */
.monefy-links__row:active {
  background: var(--color-pressed);
  transition-duration: 0s;
}

.monefy-links__row:focus-visible {
  outline: 2px solid var(--color-pen);
  outline-offset: -2px;
}

@media (prefers-reduced-motion: reduce) {
  .monefy-links__row {
    transition: none;
  }
}

.monefy-links__icon {
  --app-icon-size: 1.375rem;

  flex-shrink: 0;
  color: var(--color-ink-2);
}

.monefy-links__text {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}

.monefy-links__from,
.monefy-links__detail {
  color: var(--color-ink-2);
}

.monefy-links__from,
.monefy-links__to,
.monefy-links__detail {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.monefy-links__caret {
  --app-icon-size: 1.125rem;

  flex-shrink: 0;
  color: var(--color-ink-2);
}
</style>
