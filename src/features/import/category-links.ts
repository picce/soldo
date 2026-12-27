import type { CategoryChoice, MonefyName } from './monefy-links'
import type { Category, CategoryKind, ImportLink } from '@/db/schema'
import type { ImportedRow } from '@/import/types'
import { MAX_CATEGORY_NAME } from '@/db/repositories/categories'
import { normalizeText } from '@/domain/search'
import { categoryIconFor, colorPicker, draftCategoryId, fitName, namesOfRecord } from './monefy-links'

/**
 * Matching and creating categories read from a bank statement (docs/specs/released/categorie-nell-import.md):
 * each category name in the file goes to an active category of the same kind, or becomes a draft
 * category (`new:…`) that the preview shows before the import creates it.
 */

export type CategoryName = MonefyName

export interface CategoryNames {
  expense: CategoryName[]
  income: CategoryName[]
}

export interface CategoryChoices {
  expense: Record<string, CategoryChoice>
  income: Record<string, CategoryChoice>
}

export interface CategoryLinkContext {
  links: readonly ImportLink[]
  categories: readonly Category[]
}

export interface CategoryDrafts {
  categories: Category[]
  /** `kind|key` of a file category → existing or draft category id. */
  categoryFor: Map<string, string>
}

export function categoryKey(kind: CategoryKind, name: string): string {
  return `${kind}|${normalizeText(name)}`
}

function count(names: Map<string, CategoryName>, name: string) {
  const key = normalizeText(name)
  if (!key)
    return
  const found = names.get(key)
  if (found)
    found.count++
  else
    names.set(key, { key, name, count: 1 })
}

const byUse = (a: CategoryName, b: CategoryName) => b.count - a.count || a.name.localeCompare(b.name)

/** Distinct categories found in the rows, by kind, the most used first. */
export function categoryNamesOf(rows: readonly ImportedRow[]): CategoryNames {
  const expense = new Map<string, CategoryName>()
  const income = new Map<string, CategoryName>()
  for (const row of rows) {
    if (!row.category)
      continue
    count(row.amountCents < 0
      ? expense
      : income, row.category)
  }
  return {
    expense: [
      ...expense.values(),
    ].sort(byUse),
    income: [
      ...income.values(),
    ].sort(byUse),
  }
}

export function hasCategoryNames(names: CategoryNames): boolean {
  return names.expense.length > 0 || names.income.length > 0
}

/** Suggests a category from saved links first, then exact names and translated presets, else new. */
export function suggestFileCategoryChoice(name: CategoryName, kind: CategoryKind, context: CategoryLinkContext): CategoryChoice {
  const ofKind = context.categories.filter(category => category.kind === kind)
  const saved = context.links.find(link => link.kind === kind && link.name === name.key && link.deletedAt === null)?.targetId
  if (saved && ofKind.some(category => category.id === saved))
    return { kind: 'category', categoryId: saved }
  const same = ofKind.find(category => namesOfRecord('categories', category).includes(name.key))
  if (same)
    return { kind: 'category', categoryId: same.id }
  return { kind: 'new' }
}

export function suggestFileCategoryChoices(names: CategoryNames, context: CategoryLinkContext): CategoryChoices {
  return {
    expense: Object.fromEntries(names.expense.map(name => [
      name.key,
      suggestFileCategoryChoice(name, 'expense', context),
    ])),
    income: Object.fromEntries(names.income.map(name => [
      name.key,
      suggestFileCategoryChoice(name, 'income', context),
    ])),
  }
}

/** True when at least one category in the file is not matched to an existing category. */
export function hasNewCategory(names: CategoryNames, choices: CategoryChoices): boolean {
  return (['expense', 'income'] as const).some(kind =>
    names[kind].some(name => (choices[kind][name.key] ?? { kind: 'new' }).kind === 'new'),
  )
}

const draftRecord = { createdAt: '', updatedAt: '', deletedAt: null }

/** Draft categories to create and where each file category name resolves. */
export function categoryDraftsOf(names: CategoryNames, choices: CategoryChoices, existing: readonly Category[]): CategoryDrafts {
  const categories: Category[] = []
  const categoryFor = new Map<string, string>()

  for (const kind of ['expense', 'income'] as const) {
    const ofKind = existing.filter(category => category.kind === kind)
    const nextColor = colorPicker(ofKind.map(category => category.color))
    let categoryOrder = ofKind.reduce((next, category) => Math.max(next, category.order + 1), 0)
    for (const name of names[kind]) {
      const choice = choices[kind][name.key] ?? { kind: 'new' }
      if (choice.kind === 'category') {
        categoryFor.set(`${kind}|${name.key}`, choice.categoryId)
        continue
      }
      const id = draftCategoryId(kind, name.key)
      categories.push({
        ...draftRecord,
        id,
        kind,
        name: fitName(name.name, MAX_CATEGORY_NAME),
        icon: categoryIconFor(name.name),
        color: nextColor(),
        order: categoryOrder++,
        archived: false,
      })
      categoryFor.set(`${kind}|${name.key}`, id)
    }
  }
  return { categories, categoryFor }
}
