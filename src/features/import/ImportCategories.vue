<script setup lang="ts">
import type { CategoryChoices, CategoryDrafts, CategoryName, CategoryNames } from './category-links'
import type { CategoryChoice } from './monefy-links'
import type { Choice } from '@/components/ChoiceList.vue'
import type { Category, CategoryKind } from '@/db/schema'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import AppIcon from '@/components/AppIcon.vue'
import BottomSheet from '@/components/BottomSheet.vue'
import ChoiceList from '@/components/ChoiceList.vue'
import { categoryName } from '@/db/names'

/**
 * The step «Abbina le categorie» of the import from a file (docs/specs/released/categorie-nell-import.md):
 * a row for each category name found in the file, with where it goes (an active category of the
 * same kind or a new one with its name); a tap opens the list.
 */
const props = defineProps<{
  names: CategoryNames
  /** Active categories of both kinds already in Soldo. */
  categories: Category[]
  drafts: CategoryDrafts
}>()

const choices = defineModel<CategoryChoices>({ required: true })

const { t } = useI18n()

const allCategories = computed(() => new Map<string, Category>([
  ...props.categories,
  ...props.drafts.categories,
].map(category => [category.id, category])))

interface Shown {
  title: string
  icon: string
  color?: number
}

function shownCategory(kind: CategoryKind, name: CategoryName): Shown {
  const category = allCategories.value.get(props.drafts.categoryFor.get(`${kind}|${name.key}`) ?? '')
  const isNew = choices.value[kind][name.key]?.kind !== 'category'
  return {
    title: isNew
      ? t('import.categories.newCategory', {
          name: category
            ? categoryName(category)
            : name.name,
        })
      : category
        ? categoryName(category)
        : '',
    icon: category?.icon ?? 'tag',
    ...(category
      ? { color: category.color }
      : {}),
  }
}

const groups = computed(() => (['expense', 'income'] as const)
  .filter(kind => props.names[kind].length)
  .map(kind => ({
    id: kind,
    title: t(`import.categories.${kind}`),
    rows: props.names[kind].map(name => ({
      name,
      shown: shownCategory(kind, name),
    })),
  })))

const NEW_CATEGORY = 'new'
const picking = ref<{ kind: CategoryKind, name: CategoryName }>()
const sheetOpen = computed({
  get: () => picking.value !== undefined,
  set: (open) => {
    if (!open)
      picking.value = undefined
  },
})

const sheetTitle = computed(() => picking.value
  ? t('import.categories.chooseCategory', { name: picking.value.name.name })
  : '')

const sheetChoices = computed<Choice[]>(() => {
  const current = picking.value
  if (!current)
    return []
  return [
    ...props.categories
      .filter(category => category.kind === current.kind)
      .map(category => ({
        id: category.id,
        title: categoryName(category),
        icon: category.icon,
        color: category.color,
      })),
    {
      id: NEW_CATEGORY,
      title: t('import.categories.newCategory', { name: current.name.name }),
      icon: 'plus',
    },
  ]
})

const sheetSelected = computed(() => {
  const current = picking.value
  if (!current)
    return null
  const choice = choices.value[current.kind][current.name.key]
  return choice?.kind === 'category'
    ? choice.categoryId
    : NEW_CATEGORY
})

function choose(id: string) {
  const current = picking.value
  if (!current)
    return
  const next: CategoryChoice = id === NEW_CATEGORY
    ? { kind: 'new' }
    : { kind: 'category', categoryId: id }
  choices.value = {
    ...choices.value,
    [current.kind]: { ...choices.value[current.kind], [current.name.key]: next },
  }
  picking.value = undefined
}
</script>

<template>
  <div class="import-categories">
    <section
      v-for="group in groups"
      :key="group.id"
      class="import-categories__group"
      :aria-labelledby="`import-categories-${group.id}`"
    >
      <h3 :id="`import-categories-${group.id}`" class="import-categories__label type-label">
        {{ group.title }}
      </h3>
      <ul class="import-categories__card">
        <li v-for="row in group.rows" :key="row.name.key">
          <button type="button" class="import-categories__row" @click="picking = { kind: group.id, name: row.name }">
            <AppIcon
              :name="row.shown.icon"
              class="import-categories__icon"
              :style="row.shown.color ? { color: `var(--color-category-${row.shown.color})` } : undefined"
            />
            <span class="import-categories__text">
              <span class="type-small import-categories__from">
                {{ row.name.name }} · {{ t('import.categories.movements', row.name.count) }}
              </span>
              <span class="type-body import-categories__to">{{ row.shown.title }}</span>
            </span>
            <AppIcon name="caret-down" class="import-categories__caret" />
          </button>
        </li>
      </ul>
    </section>

    <p class="import-categories__created type-small" role="status">
      {{ t('import.categories.created', drafts.categories.length) }}
    </p>

    <BottomSheet v-model="sheetOpen" :title="sheetTitle">
      <ChoiceList :choices="sheetChoices" :selected="sheetSelected" :aria-label="sheetTitle" @select="choose" />
    </BottomSheet>
  </div>
</template>

<style scoped>
.import-categories {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}

.import-categories__group {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.import-categories__label,
.import-categories__created {
  margin: 0;
}

.import-categories__created {
  color: var(--color-ink-2);
}

.import-categories__card {
  margin: 0;
  padding: 0;
  overflow: hidden;
  list-style: none;
  background: var(--color-card);
  border: 1px solid var(--color-line);
  border-radius: var(--rounded);
}

.import-categories__card > li + li {
  border-top: 1px solid var(--color-line);
}

.import-categories__row {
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
  .import-categories__row:hover {
    background: var(--color-hover);
  }
}

/* Pressed at once, released in a moment (docs/design/README.md, "Movimento"). */
.import-categories__row:active {
  background: var(--color-pressed);
  transition-duration: 0s;
}

.import-categories__row:focus-visible {
  outline: 2px solid var(--color-pen);
  outline-offset: -2px;
}

@media (prefers-reduced-motion: reduce) {
  .import-categories__row {
    transition: none;
  }
}

.import-categories__icon {
  --app-icon-size: 1.375rem;

  flex-shrink: 0;
  color: var(--color-ink-2);
}

.import-categories__text {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}

.import-categories__from {
  color: var(--color-ink-2);
}

.import-categories__from,
.import-categories__to {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.import-categories__caret {
  --app-icon-size: 1.125rem;

  flex-shrink: 0;
  color: var(--color-ink-2);
}
</style>
