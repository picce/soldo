# Eliminare tutti i movimenti di un conto

> **Stato**: Parziale (implementata su `feature/eliminare-movimenti-conto`, in attesa di rilascio)
> **Data**: 2026-12-27
> **Ambito**: Dalla pagina di un conto si eliminano per sempre tutti i suoi movimenti, con una pagina dedicata che dice cosa si perde, propone un backup e chiede di scrivere il nome del conto. È l'unica eliminazione di Soldo senza «Annulla».
> **Spec collegate**: estende [`released/conti-pagamenti-trasferimenti.md`](./released/conti-pagamenti-trasferimenti.md) (pagina del conto, saldi, trasferimenti); tocca [`released/movimenti.md`](./released/movimenti.md) (eliminazione), [`released/ricorrenze.md`](./released/ricorrenze.md), [`released/import-da-file.md`](./released/import-da-file.md) (doppioni), [`released/backup-manuale.md`](./released/backup-manuale.md) e [`backup-google-drive.md`](./backup-google-drive.md)

## Panoramica

Oggi i movimenti si eliminano uno alla volta. Chi ha importato un file sul conto sbagliato, o vuole ricominciare da capo con un conto, non ha una strada: deve scorrere centinaia di righe. Inoltre l'eliminazione di oggi tiene la riga nel database (`deletedAt`), e per questo l'import considera quei movimenti «già importati» e non li riporta.

Questa spec aggiunge una cancellazione **definitiva**: le righe escono dal database. È un'operazione pericolosa, perché non si annulla e tocca anche dati fuori dal conto (il saldo degli altri conti, le statistiche, il backup di oggi sul cloud). Per questo non è un pulsante con un avviso, ma una pagina a sé che l'utente attraversa di proposito.

## Obiettivi e non-obiettivi

- **Obiettivi**:
  - eliminare in un colpo solo tutti i movimenti di un conto: uscite, entrate, trasferimenti in partenza e in arrivo, di ogni data, futuri compresi;
  - cancellazione vera delle righe, comprese quelle del conto già eliminate una alla volta: nessun «Annulla» e nessun residuo, così lo stesso file si può reimportare;
  - l'utente sa cosa succede prima di confermare: numeri reali del suo conto, effetti sugli altri conti, ricorrenze ancora attive, cosa resta nei backup;
  - una copia di sicurezza a un tocco di distanza, nella stessa pagina;
  - una conferma che non si dà per sbaglio: scrivere il nome del conto;
  - tutto o niente, in una sola transazione, anche senza rete.
- **Non-obiettivi**:
  - eliminare per periodo, per categoria o con una selezione multipla;
  - eliminare anche il conto, i suoi tipi di pagamento, le categorie, i budget, le regole o gli abbinamenti dell'import;
  - fermare o eliminare le ricorrenze: la pagina le segnala, si gestiscono dove si gestiscono oggi;
  - cancellare o riscrivere i backup passati, sul cloud o nei file;
  - cambiare l'eliminazione del singolo movimento, che resta con «Annulla».

## Design

### Cosa viene eliminato

| Dato | Cosa succede |
|---|---|
| Uscite ed entrate del conto | Eliminate per sempre |
| Trasferimenti da o verso il conto | Eliminati per intero: il saldo dell'altro conto cambia |
| Movimenti del conto già eliminati (`deletedAt`) | Eliminati per sempre anche loro |
| Saldo iniziale | Resta: dopo l'operazione il saldo del conto è quello iniziale |
| Ricorrenze che usano il conto | Restano attive e aggiungeranno i prossimi movimenti; quelli passati non tornano |
| Conto, pagamenti, categorie, budget, regole, preset | Restano |
| Backup già fatti | Non cambiano, tranne quello automatico di oggi (vedi «Backup») |

Un trasferimento non diventa un'entrata o un'uscita dell'altro conto: servirebbe inventare una categoria, e le statistiche conterebbero come spesa un denaro solo spostato. La conseguenza sull'altro saldo si mostra prima, con le cifre.

### Dove si trova

- `src/features/accounts/AccountEditView.vue`: in fondo alla pagina, dopo «Vedi movimenti» e staccata dal resto, una riga «Elimina tutti i movimenti» in `--color-danger`, con l'icona `trash`. Non sta nella barra in basso, accanto ad «Archivia» e «Salva». Compare se il conto ha almeno un movimento (`usage > 0`), anche se è archiviato o è l'unico attivo.
- Un tocco non elimina niente: apre la pagina di conferma.
- `src/app/router.ts`: percorso `/impostazioni/conti/:id/elimina-movimenti` (`account-purge`), `fullscreen`, `depth: 3`. Con un conto che non esiste o senza movimenti torna alla pagina del conto.

### La pagina di conferma

`src/features/accounts/AccountPurgeView.vue` (nuovo), con `SubPage`. Una pagina e non un `BottomSheet`: un foglio si chiude e si conferma con lo stesso gesto distratto, e qui c'è da leggere. Dall'alto:

1. **Avviso**: riquadro con bordo `--color-danger`, icona `warning` e testo «Operazione definitiva. I movimenti di {conto} si cancellano per sempre: non c'è Annulla.» Il pericolo sta nelle parole e nell'icona, non solo nel colore.
2. **Cosa elimini**: numero totale, poi uscite, entrate e trasferimenti, dalla prima all'ultima data; una riga a parte per i movimenti futuri, se ci sono.
3. **Cosa cambia**: solo le voci che riguardano quel conto:
   - saldo del conto, da oggi a dopo («1.240,00 € → 300,00 €, il saldo iniziale»);
   - per ogni altro conto toccato dai trasferimenti, il saldo da e a, con il numero di trasferimenti;
   - «Home, statistiche e budget dei mesi passati si ricalcolano senza questi movimenti»;
   - con ricorrenze attive sul conto: quante sono, e che continueranno ad aggiungere movimenti, con il collegamento alla pagina delle ricorrenze.
4. **Prima salva una copia**: spiega che un backup è l'unico modo di tornare indietro, e che ripristinarlo sostituisce tutti i dati del telefono. Pulsante «Esporta backup» (`exportBackup` di `src/backup/export.ts`); a esportazione riuscita la riga dice «Copia salvata». Se il backup automatico è collegato, aggiunge: «Il backup automatico di oggi verrà sostituito con i dati senza questi movimenti.»
5. **Conferma**: campo `TextField` «Per confermare scrivi {conto}».

Sotto il campo, in fondo alla pagina, «Elimina {n} movimenti» (`modifiers="danger"`, già nei token): non sta nella barra in basso, così ci si arriva solo dopo aver attraversato il resto. Nella barra c'è solo «Tieni i movimenti» (secondario). Il pulsante per eliminare resta disattivato finché il nome non coincide, senza badare a maiuscole, accenti e spazi in eccesso (`normalizeText`). Invio nel campo non conferma. Il campo non prende il focus da solo.

Il backup è consigliato ma non obbligatorio: chi ha appena sbagliato un import non deve essere costretto a salvare un file. Se l'esportazione viene chiusa o fallisce, la pagina lo dice e non segna la copia come salvata.

Dopo l'eliminazione si torna alla pagina del conto, con l'avviso «Eliminati {n} movimenti di {conto}», senza azione. Se nessuna ricorrenza usa il conto e non è l'unico attivo, lì compare anche «Elimina conto», come oggi per i conti vuoti.

### Dati

`src/db/repositories/accounts.ts`:

- `accountPurgeSummary(id, today)`: conteggi per tipo, prima e ultima data, movimenti futuri, saldi prima e dopo del conto e degli altri conti toccati (con `accountBalances` di `src/domain/balances.ts`, così le cifre sono quelle che l'app mostra) e un'impronta dei movimenti visibili (`snapshot`: id e data di modifica);
- `purgeAccountTransactions(id, snapshot)`: in una transazione su `transactions` rilegge i movimenti visibili del conto; se non sono più quelli del riepilogo (un'altra scheda, una ricorrenza scattata a mezzanotte) lancia `PurgeChangedError` e non elimina niente; altrimenti `bulkDelete` di tutte le righe con `accountId` o `toAccountId` uguale al conto, eliminate comprese. Restituisce quanti movimenti visibili ha tolto.

Con `PurgeChangedError` la pagina resta aperta, ricarica i numeri, svuota il campo del nome e dice «I movimenti sono cambiati: ricontrolla». Con qualsiasi altro errore non è stato eliminato niente, e la pagina lo scrive.

- **Eccezione alla cancellazione morbida**: `BaseRecord.deletedAt` in `src/db/schema.ts` tiene le righe eliminate per una futura sincronizzazione tra dispositivi. Qui le righe spariscono, come già fa `undoImport`: il commento va aggiornato. Se un giorno arriverà la sincronizzazione, servirà una traccia di questa operazione (vedi «Rischi»).
- **Ricorrenze**: `generateDueOccurrences` riparte da `lastGeneratedDate`, quindi i movimenti passati di una serie non si ricreano anche se le righe non ci sono più. Va coperto da un test.
- **Import**: senza righe, `importedExternalIds` non riconosce più quei movimenti e lo stesso file rientra per intero. Per i movimenti di un trasferimento importato vale lo stesso.
- Nessuna nuova versione del database e nessun cambio al formato dei backup.

### Backup

Il backup automatico parte circa 10 secondi dopo una modifica e nello stesso giorno sostituisce il proprio file (`replaceId` in `src/backup/auto.ts`). Dopo l'eliminazione, quindi, il file di oggi sul cloud non contiene più quei movimenti; quelli dei giorni prima sì, finché le regole di conservazione li tengono. Per questo la pagina propone un file separato e non rimanda al cloud.

Il motore non cambia. «Definitiva» vale per i dati del telefono: i movimenti restano nei backup passati, e la pagina non deve promettere il contrario.

### Testi e accessibilità

- Testi in `src/i18n/locales/it.json` ed `en.json`, sotto `accountPurge` (più la riga in `accountEdit`), con i plurali.
- Avviso leggibile dai lettori di schermo prima del resto; esito dell'esportazione e «I movimenti sono cambiati» in un'area `role="status"`; il pulsante disattivato spiega il perché con `aria-describedby`.
- Durante l'eliminazione i pulsanti sono disattivati, così un doppio tocco non fa partire due operazioni.
- Il riquadro di avviso è `src/components/DangerNote.vue` (nuovo), mostrato anche in `/dev/ui`. Immagini della pagina in `docs/design/README.md`, senza mockup, come per le pagine dell'import.

### Test

- `src/db/repositories/accounts.test.ts`: elimina uscite, entrate e trasferimenti nei due versi, anche futuri e già eliminati; non tocca gli altri conti, le ricorrenze e il saldo iniziale; riepilogo e saldi prima e dopo; rifiuta tutto se i movimenti sono cambiati.
- `src/db/repositories/recurrences.test.ts`: dopo l'eliminazione i movimenti passati della serie non tornano, il prossimo sì.
- `src/db/repositories/import.test.ts`: lo stesso `externalId` si può reimportare.
- `src/features/accounts/AccountPurgeView.test.ts` (nuovo): pulsante attivo solo con il nome giusto, Invio che non conferma, esportazione riuscita e chiusa, voci mostrate solo quando servono, movimenti cambiati nel frattempo.
- `e2e/accounts.spec.ts` o un file nuovo: percorso completo con un trasferimento, i saldi dei due conti e nessun «Annulla» alla fine; uscita con «Tieni i movimenti» senza perdere niente.

## Fasi di rilascio

1. **Dati**: riepilogo, eliminazione ed errore, con i test su ricorrenze e import. Verifica: `pnpm test` verde.
2. **Interfaccia**: riga nella pagina del conto, percorso, pagina di conferma, testi in italiano e inglese, `/dev/ui`. Verifica: test dei componenti, chiaro e scuro, lettore di schermo.
3. **Chiusura**: e2e, immagini nel README del design, `pnpm check` e `pnpm test:e2e` verdi, note di rilascio.

## Rischi e domande aperte

- **Trasferimenti (deciso il 2026-12-27)**: si eliminano per intero, mostrando prima il nuovo saldo degli altri conti. Scartata l'alternativa di rifiutare l'operazione finché ci sono trasferimenti: quasi inutile per chi ne ha molti.
- **Ricorrenze (deciso il 2026-12-27)**: restano attive e la pagina le segnala. Scartata la casella «Ferma anche le ricorrenze di questo conto».
- **Conto con soli movimenti già eliminati**: la riga non compare, perché non c'è niente di visibile da togliere, e quei movimenti continuano a bloccare un nuovo import dello stesso file. Si può affrontare a parte se capita nell'uso reale.
- **Telefono in mano ad altri**: chi apre l'app può cancellare i movimenti scrivendo un nome che vede sullo schermo. Protegge il blocco con PIN all'apertura; chiedere di nuovo il PIN qui è un'aggiunta possibile.
- **Sincronizzazione futura**: senza righe con `deletedAt`, un altro dispositivo non saprebbe dell'eliminazione e potrebbe riportare i movimenti. Oggi la sincronizzazione non esiste.
