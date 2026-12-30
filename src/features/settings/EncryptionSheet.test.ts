import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dismissToast, useToast } from '@/app/toast'
import { backupEncryption, disableEncryption } from '@/backup/encryption'
import { testPlugins } from '@/test/plugins'
import EncryptionSheet from './EncryptionSheet.vue'

const { toast } = useToast()

async function mountSheet() {
  const wrapper = mount(EncryptionSheet, {
    props: {
      'open': true,
      'onUpdate:open': (open: boolean) => wrapper.setProps({ open }),
    },
    global: {
      plugins: testPlugins(),
      // VvDialog opens its <dialog> when its transition runs: the default stub never does.
      stubs: { transition: false },
    },
  })
  await flushPromises()
  return wrapper
}

type Sheet = Awaited<ReturnType<typeof mountSheet>>

async function enable(wrapper: Sheet) {
  for (const input of wrapper.findAll('input'))
    await input.setValue('nuvola di carta')
  await wrapper.findAll('button').find(button => button.text() === 'Cifra i backup')!.trigger('click')
}

beforeEach(() => {
  disableEncryption()
  dismissToast()
})

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('encryptionSheet', () => {
  it('says in the sheet that the passphrase was not saved, until the next attempt', async () => {
    vi.spyOn(crypto.subtle, 'deriveKey').mockRejectedValueOnce(new Error('No crypto'))
    const wrapper = await mountSheet()
    await enable(wrapper)
    await vi.waitFor(() => expect(wrapper.get('dialog[open] [role="alert"]').text())
      .toBe('Non è stato possibile salvare la passphrase. Riprova.'))
    // A toast would be drawn under the sheet.
    expect(toast.value).toBeNull()
    expect(backupEncryption.value).toBeNull()

    await enable(wrapper)
    await vi.waitFor(() => expect(toast.value?.message).toBe('Da ora i backup sono cifrati.'))
    expect(wrapper.props('open')).toBe(false)
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })
})
