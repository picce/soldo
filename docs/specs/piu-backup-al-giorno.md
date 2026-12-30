# Più backup nello stesso giorno

> **Stato**: Parziale (implementata e provata con i servizi finti; mancano il rilascio e la prova con un Drive vero)
> **Data**: 2026-12-30
> **Ambito**: Il backup automatico resta uno al giorno. «Esegui backup ora» ne aggiunge ogni volta un altro, che l'automatico non tocca. Vale per Google Drive, Dropbox e OneDrive.
> **Spec collegate**: estende [`backup-google-drive.md`](./backup-google-drive.md) (motore, conservazione, foglio) e [`backup-dropbox-onedrive.md`](./backup-dropbox-onedrive.md) (backup in una cartella); tocca [`released/eliminare-movimenti-conto.md`](./released/eliminare-movimenti-conto.md) (l'avviso sul backup di oggi)

## Panoramica

Fino alla versione 0.15.0 sul cloud c'è un file al giorno. L'automatico lo riscrive 10 secondi dopo ogni modifica, e «Esegui backup ora» riscrive lo stesso file. Ci sono tre problemi:

- chi fa un backup a mano se ne aspetta uno nuovo, e invece ne trova sempre uno solo;
- se si cancella qualcosa per sbaglio, dopo 10 secondi il backup buono di oggi non c'è più, anche se era stato fatto a mano;
- la conferma è un avviso della pagina, disegnato dietro il foglio: chi tocca «Esegui backup ora» non vede nessuna risposta.

La regola nuova è una sola: **l'automatico ne tiene uno al giorno, a mano se ne fa sempre un altro**. Nessun pulsante in più.

## Obiettivi e non-obiettivi

- **Obiettivi**:
  - ogni tocco su «Esegui backup ora» crea un file nuovo, anche se i dati non sono cambiati;
  - un backup fatto a mano non viene mai riscritto, né dall'automatico né dopo un ripristino;
  - si riconoscono nell'elenco del ripristino;
  - si tengono gli ultimi 20 fatti a mano, oltre a quelli automatici;
  - la conferma si vede.
- **Non-obiettivi**:
  - pulsanti nuovi, per esempio per aggiornare a mano il backup di oggi: lo fa già l'automatico;
  - dare un nome a un backup, o eliminarlo dall'app;
  - cambiare quando parte il backup automatico, o quanti giorni e mesi tiene;
  - rimettere in coda un backup a mano chiesto senza rete: salverebbe dati diversi da quelli che l'utente voleva tenere.

## Design

### Due tipi di backup

| | Automatico | A mano |
|---|---|---|
| Quanti | Uno al giorno, riscritto | Uno per ogni tocco, mai riscritto |
| Nome del file | `soldo-backup-AAAA-MM-GG` | `soldo-backup-AAAA-MM-GG-HHMMSS` (ora locale) |
| Conservazione | 14 giorni e 12 mesi | Gli ultimi 20 |

Le estensioni restano `.json.gz` e `.soldo` (cifrato). Il formato del backup non cambia.

### Destinazioni

- `src/backup/provider.ts`: `RemoteBackup` e `BackupUpload` hanno `manual`; `backupName` aggiunge l'ora ai backup a mano.
- `src/backup/google/drive.ts`: un backup a mano ha `appProperties.soldo` uguale a `manual`, non a `backup`. La ricerca chiede entrambi. Una versione di Soldo precedente, su un altro telefono, cerca solo `backup`: non vede quelli a mano, e quindi non li sposta nel cestino con la sua regola di un file al giorno.
- `src/backup/folder.ts` (Dropbox e OneDrive): il tipo si legge dal nome del file, quindi vale anche se l'indice si rovina. Anche qui una versione precedente ignora i nomi che non conosce.

### Motore

In `src/backup/auto.ts`, `runBackup()` resta l'automatico e perde l'opzione `force`, che serviva solo al pulsante. `runManualBackup()` è il backup a mano:

- non cambia il file di oggi, il suo checksum né le modifiche in sospeso: l'automatico segue la sua strada;
- aggiorna l'ora dell'ultimo backup e toglie un eventuale errore;
- valgono le regole di sempre: mai prima del primo avvio, e se il servizio ha già i backup di un altro telefono prima si sceglie;
- se un'altra scheda sta facendo un backup, aspetta che finisca invece di rinunciare;
- se non va a buon fine lo dice e basta. Solo un permesso scaduto diventa lo stato del backup, perché ferma anche l'automatico.

**Ripristino**: `markRestoredFromDrive` non prende mai un backup a mano come file di oggi, altrimenti l'automatico ci scriverebbe sopra.

**Conservazione**: in `src/backup/retention.ts` i backup a mano si contano per conto loro (`KEEP_MANUAL = 20`). Non occupano i giorni e i mesi degli automatici.

### Interfaccia

- `src/features/settings/DriveSheet.vue`: gli stessi pulsanti di prima. La spiegazione dice «uno al giorno in automatico, più quelli che fai tu» e quanti se ne tengono. L'esito compare nel foglio, sopra i pulsanti (`role="status"`); se il foglio è stato chiuso nel frattempo, con il solito avviso. Mentre gira l'automatico il pulsante è disattivato, così un tocco non va perso in silenzio.
- `src/features/settings/DriveRestoreSheet.vue`: «fatto da te» accanto al numero di movimenti.
- `src/features/accounts/AccountPurgeView.vue`: l'avviso sul backup di oggi nomina anche un backup fatto prima dalle Impostazioni.
- Testi in `src/i18n/locales/it.json` ed `en.json`, sezioni `drive` e `accountPurge`.

### Test

- **Unit**: nomi e tipi nelle tre destinazioni; conservazione; motore (il backup a mano non cambia quello di oggi, non perde le modifiche in sospeso, resiste a un ripristino e alle modifiche successive; senza rete e con errori).
- **E2E** (`e2e/drive.spec.ts`): due backup a mano di seguito, poi una spesa; l'automatico si aggiorna, i due restano com'erano e uno si ripristina dall'elenco.
- **A mano**: con un Drive vero, insieme alla prova che manca alla Fase 3.

## Fasi di rilascio

1. **Dati**: destinazioni, conservazione e motore, con i test.
2. **Interfaccia**: foglio, elenco del ripristino, testi. Verifica: `pnpm check` e `pnpm test:e2e` verdi, foglio guardato in chiaro e in scuro.
3. **Rilascio** con la prossima versione.

## Rischi

- La ricerca con due valori su Google Drive è prevista dalla documentazione, ma qui è provata solo con il Drive finto.
- Venti backup a mano e fino a 26 automatici allungano l'elenco del ripristino. L'ordine dal più recente e «fatto da te» dovrebbero bastare.
