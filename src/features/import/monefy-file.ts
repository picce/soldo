import type { Cell } from '@/import/types'
import { shallowRef } from 'vue'

/**
 * The export of Monefy chosen in the import from a file, waiting for its own page
 * (docs/specs/released/import-da-monefy.md): kept in memory only, so a reload starts from the file again.
 */
export const monefyFile = shallowRef<{ fileName: string, table: Cell[][] }>()
