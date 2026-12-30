import type { BackupUpload } from '@/backup/provider'
import type { FakeDrive } from '@/test/fake-drive'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dismissToast, useToast } from '@/app/toast'
import { resetGoogleAuth } from '@/backup/google/auth'
import { forgetDriveFolder, googleDrive } from '@/backup/google/drive'
import { patchBackupState, resetBackupState } from '@/backup/state'
import { createFakeDrive, fakeDriveFetch } from '@/test/fake-drive'
import { testPlugins } from '@/test/plugins'
import DriveRestoreSheet from './DriveRestoreSheet.vue'

const DOWNLOAD_ERROR = 'Non è stato possibile scaricare il backup. Riprova.'

const { toast } = useToast()
let drive: FakeDrive

/** A file with the marks of a backup, that holds something else. */
const DAMAGED: BackupUpload = {
  day: '2026-11-04',
  bytes: new Uint8Array([1, 2, 3]),
  summary: {
    exportedAt: '2026-11-04T20:00:00.000Z',
    transactions: 12,
    categories: 16,
    accounts: 1,
    checksum: 'a'.repeat(64),
  },
}

async function mountSheet() {
  const wrapper = mount(DriveRestoreSheet, {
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
  await vi.waitFor(() => expect(wrapper.find('li button').exists()).toBe(true))
  return wrapper
}

beforeEach(async () => {
  drive = createFakeDrive()
  vi.stubGlobal('fetch', fakeDriveFetch(drive))
  resetGoogleAuth()
  forgetDriveFolder()
  resetBackupState()
  patchBackupState({ connected: true })
  dismissToast()
  await googleDrive.upload(DAMAGED)
})

afterEach(() => {
  localStorage.clear()
})

describe('driveRestoreSheet', () => {
  it('says in the sheet that the download failed, until the next attempt', async () => {
    const wrapper = await mountSheet()
    drive.queue(drive.error(500, 'backendError'))
    await wrapper.get('li button').trigger('click')
    await vi.waitFor(() => expect(wrapper.get('dialog[open] [role="alert"]').text()).toBe(DOWNLOAD_ERROR))
    // A toast would be drawn under the sheet.
    expect(toast.value).toBeNull()

    await wrapper.get('li button').trigger('click')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    // This time the file arrives, and it is not a backup.
    await vi.waitFor(() => expect(wrapper.get('dialog[open] [role="alert"]').text())
      .toBe('Questo file non è un backup di Soldo.'))
    expect(toast.value).toBeNull()
    expect(wrapper.emitted('chosen')).toBeUndefined()
  })

  it('opens again without the old error', async () => {
    const wrapper = await mountSheet()
    drive.queue(drive.error(500, 'backendError'))
    await wrapper.get('li button').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[role="alert"]').exists()).toBe(true))
    await wrapper.setProps({ open: false })
    await wrapper.setProps({ open: true })
    await flushPromises()
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('uses a toast when the sheet was closed during the download', async () => {
    const wrapper = await mountSheet()
    drive.queue(drive.error(500, 'backendError'))
    await wrapper.get('li button').trigger('click')
    await wrapper.setProps({ open: false })
    await vi.waitFor(() => expect(toast.value?.message).toBe(DOWNLOAD_ERROR))
  })
})
