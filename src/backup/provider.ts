/**
 * A place where the automatic backup goes (docs/specs/released/backup-google-drive.md): Google Drive
 * today, Dropbox and OneDrive in Phase 5. The backup to a file of Phase 2 is not one: it
 * needs the user's tap to share or download, so the engine cannot write it by itself.
 */

/** What a backup holds, stored next to the file so a list does not download it. */
export interface BackupSummary {
  exportedAt: string
  transactions: number
  categories: number
  accounts: number
  /** SHA-256 of the data, hex: the same data gives the same checksum. */
  checksum: string
  /** The file is encrypted with a passphrase (docs/specs/released/backup-cifrati.md). */
  encrypted?: boolean
}

export interface RemoteBackup extends BackupSummary {
  id: string
  name: string
  /** Local calendar day of the backup, `YYYY-MM-DD`. */
  day: string
  /**
   * Made by hand next to the backup of the day, and never written over
   * (docs/specs/released/piu-backup-al-giorno.md). The backup of the day is one file, updated.
   */
  manual?: boolean
}

export interface BackupUpload {
  day: string
  /** The backup file, compressed and maybe encrypted (`sealBackup` of pack.ts). */
  bytes: Uint8Array<ArrayBuffer>
  summary: BackupSummary
  /** Today's file, to update instead of adding one; a new file if it is gone. */
  replaceId?: string
  /** A file of its own, next to the backup of the day; never with `replaceId`. */
  manual?: boolean
}

export interface BackupProvider {
  /** Who is signed in (an email address), for the Settings. */
  account: () => Promise<string | undefined>
  /** The backups, newest first. */
  list: () => Promise<RemoteBackup[]>
  upload: (upload: BackupUpload) => Promise<RemoteBackup>
  download: (id: string) => Promise<Uint8Array<ArrayBuffer>>
  remove: (id: string) => Promise<void>
}

/**
 * Why a backup did not go: no network; the permission was revoked or expired (sign in
 * again); the storage is full; the service did not answer (try again later).
 */
export type BackupErrorCode = 'offline' | 'auth' | 'quota' | 'unavailable'

export class BackupProviderError extends Error {
  constructor(readonly code: BackupErrorCode, message?: string) {
    super(message ?? code)
    this.name = 'BackupProviderError'
  }
}

/** The code of any error thrown while backing up: unknown errors count as 'unavailable'. */
export function errorCode(error: unknown): BackupErrorCode {
  return error instanceof BackupProviderError
    ? error.code
    : 'unavailable'
}

/** Local time of a timestamp, `HHMMSS`. */
function timeOf(timestamp: string): string {
  const date = new Date(timestamp)
  return [
    date.getHours(),
    date.getMinutes(),
    date.getSeconds(),
  ].map(part => String(part).padStart(2, '0')).join('')
}

/**
 * One file per day, and one with its time for each manual backup: compressed JSON, or
 * encrypted (docs/specs/released/backup-cifrati.md).
 */
export function backupName({ day, summary, manual }: Pick<BackupUpload, 'day' | 'summary' | 'manual'>): string {
  const stem = manual
    ? `soldo-backup-${day}-${timeOf(summary.exportedAt)}`
    : `soldo-backup-${day}`
  return summary.encrypted
    ? `${stem}.soldo`
    : `${stem}.json.gz`
}
