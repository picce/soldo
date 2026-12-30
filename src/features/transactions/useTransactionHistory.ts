import type { Ref } from 'vue'
import type { TransactionQuery } from '@/db/repositories/transactions'
import type { Transaction } from '@/db/schema'
import { computed, nextTick, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { pageChanged } from '@/app/page-transitions'
import { now } from '@/db/records'
import { listRecentTransactions, listTransactions, refreshTransactions } from '@/db/repositories/transactions'
import { useLiveQuery } from '@/db/useLiveQuery'

/** Transactions with the query they answer, so the page knows what it is showing. */
interface History {
  key: string
  rows: Transaction[]
  /** False for the newest days alone, while the rest is read. */
  complete: boolean
  /** When the read started: what is written from then on may be missing. */
  readAt: string
}

/** The last whole history read, for whoever comes back to the page. In memory only. */
let last: History | undefined

/**
 * The transactions of Movimenti. A long history takes a while to read, and holds up everything
 * else meanwhile: a quick read shows first, and the whole one starts when the page has settled.
 * The quick read is the newest days. Coming back from a transaction, instead, it is the last
 * history read with what was written since: the page has its full height at once, to return to
 * where it was (docs/specs/released/indice-mesi.md).
 * `narrowed` is a search or a filter that needs all of them: with the newest alone it would say
 * «nothing found» for a moment.
 */
export function useTransactionHistory(query: Readonly<Ref<TransactionQuery>>, narrowed: Readonly<Ref<boolean>>, recentRows: number) {
  const key = computed(() => JSON.stringify(query.value))
  const kept = useRouter().options.history.state.forward && last?.key === key.value
    ? last
    : undefined

  const { data: quick } = useLiveQuery(async (): Promise<History> => {
    const read = {
      key: key.value,
      readAt: now(),
    }
    return kept?.key === read.key
      ? { ...read, rows: await refreshTransactions(kept.rows, query.value, kept.readAt), complete: true }
      : { ...read, rows: await listRecentTransactions(query.value, recentRows), complete: false }
  }, [key])

  const settled = ref(false)
  watch(quick, async () => {
    await nextTick()
    await pageChanged()
    settled.value = true
  }, { once: true })
  const reading = computed(() => settled.value || (narrowed.value && !kept))

  const { data: whole } = useLiveQuery(async (): Promise<History | undefined> => {
    if (!reading.value)
      return undefined
    const read = {
      key: key.value,
      readAt: now(),
    }
    return { ...read, rows: await listTransactions(query.value), complete: true }
  }, [key, reading])
  watch(whole, (history) => {
    last = history ?? last
  })

  return computed(() => {
    if (whole.value?.key === key.value)
      return whole.value
    if (quick.value?.key === key.value && (quick.value.complete || !narrowed.value))
      return quick.value
    // While another query is read, the page keeps what it was showing.
    return whole.value
  })
}
