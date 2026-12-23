# Import da Monefy

> **Stato**: Rilasciata (versione 0.13.0, 2026-12-23)
> **Data**: 2026-12-23
> **Ambito**: L'import da file riconosce l'export CSV di Monefy e porta in Soldo tutti i movimenti con la loro categoria e il loro conto, abbinati una volta a categorie e pagamenti di Soldo (o creati nuovi). Ricompone i trasferimenti e trasforma le ricorrenze future di Monefy in ricorrenze di Soldo.
> **Spec collegate**: estende [`released/import-da-file.md`](./import-da-file.md) (lettura, anteprima, doppioni, «Annulla»); crea conti e pagamenti di [`released/conti-pagamenti-trasferimenti.md`](./conti-pagamenti-trasferimenti.md), categorie di [`released/gestione-categorie.md`](./gestione-categorie.md) e ricorrenze di [`released/ricorrenze.md`](./ricorrenze.md); porta il formato di backup a 5, dopo il 4 dell'import da file.

## Panoramica

Chi arriva da Monefy ha anni di movimenti già divisi per categoria e per conto. L'import da file di oggi li leggerebbe come un estratto conto: un solo conto per tutto il file, e le categorie indovinate dalle regole sulla descrizione. La suddivisione fatta in Monefy andrebbe persa.

L'export in CSV di Monefy invece dice tutto per ogni riga. È un CSV con l'intestazione

```
date,account,category,amount,currency,converted amount,currency,description
```

e righe come `07/11/2021,Cash,Food,"-1,250.50",EUR,"-1,250.50",EUR,Spesa`. Le cose da sapere, verificate su un export vero di circa 3.000 righe e cinque anni:

- date `gg/mm/aaaa`; importi con il punto decimale e la virgola delle migliaia, tra virgolette quando la virgola c'è (`parseAmount` di `src/domain/money.ts` li legge già bene: `-2,002` è 2.002 €, `4,252.5` è 4.252,50 €); uscite negative, entrate positive;
- `account` è il conto di Monefy, che nell'uso reale è un po' di tutto: conti correnti, carte, app di pagamento, contanti;
- `category` è la categoria; ogni categoria compare solo con uscite o solo con entrate. Alcuni nomi hanno spazi in più;
- un **trasferimento** sono due righe, lo stesso giorno e con lo stesso importo: sul conto di partenza la categoria `To 'Conto B'` e l'importo negativo, sul conto d'arrivo `From 'Conto A'` e l'importo positivo;
- le **ricorrenze** di Monefy sono già scritte nel file per un anno avanti: righe con date future, una al mese per serie;
- la descrizione può essere vuota; due righe possono essere identiche (due caffè uguali lo stesso giorno).

Con questa spec il file si apre dallo stesso import, dalle Impostazioni:

1. **File**: si sceglie l'export. Soldo lo riconosce dall'intestazione e salta i passi Conto e Colonne.
2. **Abbina** (passo nuovo): due elenchi già compilati. Ogni conto di Monefy va su un **pagamento** di Soldo, che porta con sé il suo conto; ogni categoria di Monefy va su una categoria di Soldo dello stesso tipo. Quello che non trova posto ha già scelto «Crea», così la suddivisione resta quella di Monefy. Si corregge solo quello che serve.
3. **Anteprima**: i movimenti come oggi, con la categoria e il pagamento abbinati, i trasferimenti e una sezione «Ricorrenze» con le serie trovate tra le righe future.
4. **Importa**: movimenti, trasferimenti, ricorrenze, e le categorie, i conti e i pagamenti nuovi entrano insieme; «Annulla» toglie tutto.

La seconda volta che si apre un export di Monefy, gli abbinamenti sono già ricordati e i movimenti già importati non tornano.

## Obiettivi e non-obiettivi

- **Obiettivi**:
  - riconoscere l'export di Monefy dall'intestazione, in un CSV con qualunque separatore e codifica già gestiti da `src/import/text.ts` e `csv.ts`;
  - leggere data, conto, categoria, importo e descrizione di ogni riga; il formato della data scelto con `detectDateFormat` sulla colonna, come per gli estratti conto;
  - abbinare ogni conto di Monefy a un pagamento di Soldo: uno esistente, uno nuovo su un conto esistente, oppure un conto nuovo con il suo pagamento; le uscite prendono quel pagamento e il suo conto, le entrate solo il conto;
  - abbinare ogni categoria di Monefy a una categoria di Soldo dello stesso tipo, oppure crearla con lo stesso nome, un'icona scelta dal nome quando si può e il colore successivo della tavolozza;
  - proposte automatiche: abbinamenti salvati, poi nomi uguali (senza badare a maiuscole, accenti e spazi, compresi i nomi tradotti delle categorie e dei pagamenti predefiniti, in italiano e in inglese), poi un dizionario delle categorie predefinite di Monefy (per esempio Food → Spesa, Eating out → Ristoranti, Entertainment → Svago);
  - ricordare gli abbinamenti per l'export successivo; se tutti i nomi del file hanno già un abbinamento valido, il passo Abbina si salta;
  - ricomporre i trasferimenti dalle coppie `To '…'` / `From '…'`;
  - le righe con data successiva a oggi non entrano come movimenti: le serie regolari diventano ricorrenze di Soldo proposte nell'anteprima, le righe future isolate restano nell'anteprima non spuntate;
  - niente doppioni: un export che si sovrappone al precedente porta solo i movimenti nuovi; i movimenti scritti a mano o generati da una ricorrenza di Soldo, nello stesso conto, si propongono da unire come nell'import da file;
  - «Annulla» toglie movimenti, ricorrenze, categorie, conti e pagamenti creati, e rimette gli abbinamenti com'erano;
  - gli abbinamenti viaggiano nei backup.
- **Non-obiettivi**:
  - il file di backup di Monefy (non il CSV), che è in un formato proprietario;
  - valute diverse dall'euro: una riga in un'altra valuta usa `converted amount` se quello è in euro, altrimenti non si importa e il riepilogo lo dice;
  - i saldi iniziali dei conti: l'export non li ha. Il riepilogo dopo l'import ricorda di controllarli nella pagina dei conti;
  - le icone e i colori delle categorie di Monefy, che l'export non contiene;
  - riconoscere come serie le righe future isolate (una ricorrenza annuale ha una sola riga nell'anno che Monefy scrive avanti);
  - proporre i movimenti venuti da Monefy come doppioni nell'import di un estratto conto: hanno un `externalId`, e `duplicateCandidates` di `src/db/repositories/import.ts` li esclude (vedi «Rischi»);
  - un altro passo dell'interfaccia per scegliere il pagamento riga per riga: il pagamento viene dall'abbinamento del conto, la categoria si cambia per riga come oggi.

## Design

### Lettura (`src/import/`, funzioni pure)

- `monefy.ts` (nuovo):
  - `isMonefyTable(table)`: la prima riga, normalizzata, è l'intestazione di Monefy (otto colonne, i nomi di sopra).
  - `readMonefy(table)`: le righe in `MonefyRow { line, date, amountCents (con segno), account, category, description }`, con nomi e descrizione ripuliti dagli spazi in più (`.trim()` e spazi multipli ridotti a uno). Le righe senza data o importo leggibili si scartano e si contano. Per la valuta: `amount` se `currency` è `EUR`, altrimenti `converted amount` se la seconda `currency` è `EUR`, altrimenti la riga va tra quelle in un'altra valuta.
  - Trasferimenti: una categoria della forma `<parola> '<nome>'`, dove `<nome>` è un conto presente nel file, è metà di un trasferimento (così non conta la lingua di Monefy). La metà negativa sul conto A verso B si accoppia con la prima metà positiva sul conto B da A, stessa data e stesso importo assoluto. Risultato: `MonefyTransfer { line, date, amountCents, from, to, description }`. Le metà senza compagna non si importano e si contano.
  - Restituisce `{ rows, transfers, skipped: { unreadable, currency, unpaired } }`.
- `monefy-series.ts` (nuovo): `splitByDate(rows, today, horizon)` divide le righe in passate, serie e singole; `horizon` è l'ultima data del file. Considera le righe con data dopo `today`. Le raggruppa per tipo, conto, categoria, importo e descrizione normalizzata; un gruppo di almeno due righe è una serie se una cadenza di Soldo le genera tutte: si prova `daily`, `weekly`, `monthly`, `yearly` con l'intervallo dato dalle prime due date, e si controlla ogni data con `occurrence` di `src/domain/recurrences.ts` (così i giorni 29, 30 e 31 seguono la stessa regola delle ricorrenze di Soldo). La serie comincia dalla prima data futura; ha come fine l'ultima data solo se l'occorrenza successiva cadrebbe ancora entro `horizon` (Monefy scrive un anno avanti: una serie che si ferma prima ha una fine). Le righe future che non formano una serie restano singole. I trasferimenti futuri restano singoli.
- `external-id.ts`: `monefyExternalIds(rows)` e `monefyTransferIds(transfers)`, `'mfy1:' + SHA-256(data | importo | conto | categoria | descrizione normalizzati | n)` (per i trasferimenti: data, importo, conto di partenza e d'arrivo), con `n` che conta le righe uguali del file come in `externalIds`.
- `read.ts`: un CSV o un `.xlsx` che `isMonefyTable` riconosce diventa `{ kind: 'monefy', fileName, table }` in `Statement`, invece di `sheet`.
- `fixtures/monefy.csv` (nuovo): un export inventato con le stesse caratteristiche del vero (importi con le migliaia tra virgolette, un trasferimento, entrate, categorie con spazi in più, due righe identiche, descrizioni vuote e con la virgola, due serie mensili future, una riga futura isolata, una riga in dollari con `converted amount` in euro). Nessun dato reale nel repository.

### Abbinamenti (`src/features/import/monefy-links.ts`, funzioni pure)

- `namesOf(rows, transfers)` raccoglie i nomi di Monefy con il numero di movimenti; `suggestChoices(names, context)` propone una scelta per ciascuno, con `suggestAccountChoice` e `suggestCategoryChoice`; `allLinked` dice se ogni nome ha già un abbinamento salvato e valido (allora si apre subito l'anteprima); `draftsOf(names, choices, context)` costruisce i record nuovi non ancora salvati, con id che cominciano per `new:`, così l'anteprima li mostra.
- `suggestAccountChoice(name, context)`: per ogni conto di Monefy, nell'ordine: l'abbinamento salvato, se il pagamento è ancora attivo; un pagamento con lo stesso nome (o con il nome tradotto del suo preset, in italiano o in inglese: «Cash» trova Contanti); un conto con lo stesso nome, con il suo primo pagamento; altrimenti `{ kind: 'newAccount' }`.
- Un abbinamento di conto è `{ kind: 'method', methodId }` | `{ kind: 'newMethod', account: AccountTarget }` | `{ kind: 'newAccount' }`, dove `AccountTarget` è un conto esistente o un conto nuovo creato in questo import da un altro nome di Monefy. `newAccount` crea il conto «Nome» e il pagamento «Nome».
- `suggestCategoryChoice(name, kind, context)`: per ogni coppia (tipo, nome): l'abbinamento salvato, se la categoria è ancora attiva; una categoria dello stesso tipo con lo stesso nome (anche tradotto dal preset); il dizionario `MONEFY_DEFAULTS` (i nomi predefiniti di Monefy in inglese, quelli dell'export: Food, Eating out, House, Entertainment e gli altri che non coincidono già con il nome inglese di un preset, più qualche nome italiano probabile; quelli italiani veri da verificare con un export in italiano) verso i preset di Soldo, se la categoria del preset c'è ancora; altrimenti `{ kind: 'new' }`.
- `categoryIconFor(name)`: icona di una categoria nuova da parole chiave, solo tra le icone già in `src/assets/icons/ph.json` (per esempio auto → `car`, benzina e carburante → `gas-pump`, caffè → `coffee`, sport e palestra → `barbell`, libri → `book-open`, abbonamenti → `repeat`, tasse → `receipt`, mutuo → `bank`, telefono e comunicazioni → `device-mobile`, ufficio e lavoro → `briefcase`, risparmi e depositi → `piggy-bank`); altrimenti `tag`. Le sei icone che la scelta dell'icona non aveva (`receipt`, `repeat`, `device-mobile`, `bank`, `piggy-bank`, `tag`) entrano in `CATEGORY_ICONS` di `src/features/categories/icons.ts`, così una categoria importata si può modificare senza perdere la sua icona. `accountIconsFor(name)` sceglie le icone di conto e pagamento nuovi: contanti e cash → `wallet` per tutti e due; carta, card, bancomat e i circuiti → `credit-card`; app come Satispay e PayPal → `coins` per il conto e `device-mobile` per il pagamento; risparmi e depositi → `piggy-bank` per il conto e `bank` per il pagamento; altrimenti `bank`; il tipo del conto segue l'icona, come in `createAccount`.
- Nomi oltre `MAX_CATEGORY_NAME`, `MAX_ACCOUNT_NAME` o `MAX_PAYMENT_METHOD_NAME` (24 caratteri) si accorciano.
- I colori di categorie e conti nuovi sono, uno alla volta, quelli della tavolozza usati meno dalle categorie dello stesso tipo (o dai conti).

### Dati

- `src/db/schema.ts`: `ImportLink { source: 'monefy', kind: 'account' | 'expense' | 'income', name, targetId }`, con i campi di `BaseRecord`. `name` è il nome di Monefy normalizzato; `targetId` è un pagamento per `account`, una categoria per gli altri. `SCHEMA_VERSION` 4.
- `src/db/database.ts`: versione 4 con la tabella `importLinks: 'id, source'`.
- `src/db/repositories/monefy.ts` (nuovo, per non allungare `import.ts`):
  - `listImportLinks()`, gli abbinamenti di Monefy;
  - `commitMonefyImport(plan)`, in una sola transazione: crea i conti nuovi, poi i pagamenti nuovi, poi le categorie nuove; aggiunge i movimenti (`source: 'import'`, nota dalla descrizione, `paymentMethodId` solo per le uscite), i trasferimenti (`kind: 'transfer'`, `accountId` e `toAccountId` dai conti dei due pagamenti, `categoryId: null`) e le ricorrenze (template con tipo, importo, conto, pagamento, categoria e nota; `startDate` e `endDate` della serie); unisce i doppioni; salva gli abbinamenti usati (nuovi o cambiati). Il piano (`MonefyPlan`) indica conti, pagamenti e categorie con `{ id }` se esistono e con `{ key }` se nascono in questo import; `toMonefyPlan` di `src/features/import/monefy-preview.ts` lo costruisce dall'anteprima e crea solo i record nuovi che servono. Un trasferimento i cui due conti di Monefy finiscono sullo stesso conto di Soldo non si importa e si conta. Restituisce `MonefyImportResult` con gli id creati e gli abbinamenti di prima;
  - `undoMonefyImport(result)`: movimenti, trasferimenti, ricorrenze, categorie, pagamenti e conti creati spariscono del tutto (così lo stesso file si può importare di nuovo), i movimenti uniti perdono l'`externalId`, gli abbinamenti tornano com'erano.
- `src/backup/format.ts`, `version.ts`, `export.ts`, `import.ts`: formato 5 con `importLinks`; un file di formato 4 o precedente li riceve vuoti.

### Interfaccia (`src/features/import/`)

- `ImportView.vue`: con uno `Statement` di tipo `monefy` mette il file in `monefyFile` (`monefy-file.ts`, in memoria) e apre la pagina `MonefyImportView.vue` (nuova), al percorso `/impostazioni/importa/monefy` (`import-monefy`, `depth` 2). Così `ImportView.vue` non cresce ancora. Passi: Abbina (senza query) e Anteprima (`?passo=anteprima`). Se ogni nome ha già un abbinamento, la pagina si apre sull'anteprima; aperta senza file, torna alla scelta del file.
- `MonefyLinks.vue` (nuovo), passo **Abbina**: titolo, una riga di spiegazione, poi tre gruppi: «Conti», «Categorie di uscita», «Categorie di entrata». Ogni riga: il nome di Monefy con il numero di movimenti, e a destra la scelta («Carta · Conto corrente», «Spesa», «Nuova: Benzina»). Toccandola si apre un `BottomSheet` con `ChoiceList`, nello stesso componente:
  - per un conto: i pagamenti attivi raggruppati per conto, poi «Nuovo pagamento «Nome»» e «Nuovo conto «Nome»»; scegliendo il nuovo pagamento si sceglie il conto, tra quelli esistenti e quelli nuovi di questo import;
  - per una categoria: le categorie attive dello stesso tipo, poi «Crea «Nome»».
  - Sotto, il riepilogo di cosa nascerà («Verranno creati 2 conti, 3 pagamenti e 12 categorie»). In fondo «Continua».
- **Anteprima**: le righe come oggi (`ImportRow.vue`, `DayGroup`), con il pagamento dopo la categoria (prop `where` di `ImportRow`); i trasferimenti in una sezione loro, «Trasferimenti», una `CheckRow` ciascuno con «Conto A → Conto B»: quelli i cui due conti sono lo stesso conto di Soldo si vedono ma non si importano. Le righe future isolate stanno in cima (la lista va dalla più recente), non spuntate, con «Data futura». Toccando una riga, `ImportRowSheet.vue` senza la parte delle regole (prop `rules`): «Da importare» e la griglia delle categorie. Con migliaia di righe la lista si mostra a blocchi di 300 con «Mostra altri», per non creare migliaia di nodi in una volta (da misurare: se il telefono regge la lista intera, il blocco si toglie).
- Sezione **Ricorrenze** nell'anteprima, prima dei movimenti: una `CheckRow` per serie, già spuntata, con il nome della ricorrenza (la nota, o la categoria) e sotto importo, cadenza e inizio («Streaming», «9,99 € · ogni mese dal 15 gennaio 2027»). Una serie uguale a una ricorrenza di Soldo già attiva (stesso tipo, conto, pagamento, categoria, importo e cadenza) non si propone.
- Riepilogo in cima: «1.240 movimenti nuovi · 1 trasferimento · 3 ricorrenze · 1 riga futura · 12 già importati», e sotto, se ci sono, le righe non importabili (altra valuta, trasferimenti incompleti).
- «Importa N movimenti»; poi si torna a Movimenti e l'avviso «Importati N movimenti e M ricorrenze» offre «Annulla» (due plurali in una frase: ogni pezzo è un messaggio suo, `import.done` e `import.monefy.preview.seriesCount`). Una nota nell'anteprima ricorda che l'export non ha i saldi iniziali.
- Passo **File**: il testo dice che si apre anche l'export di Monefy.
- Testi nuovi sotto `import.monefy.*` in `src/i18n/locales/it.json` ed `en.json`; `MonefyLinks` e la riga con il pagamento in `/dev/ui`; screenshot in `docs/design/render/` e descrizione in `docs/design/README.md`, come per l'import da file.

### Test

- Unitari: `monefy.ts` (intestazione, righe, migliaia, valute, trasferimenti accoppiati e no, spazi nei nomi) sulla fixture; `monefy-series.ts` (serie mensile, settimanale, annuale con due righe, giorno 31, serie con fine, righe isolate, trasferimenti futuri); id esterni stabili e diversi per righe uguali; `monefy-links.ts` (salvati, nomi uguali, preset tradotti, dizionario, nuovi, nomi lunghi, icone); repository (commit con creazioni, trasferimenti, ricorrenze, doppioni, abbinamenti; annulla); migrazione del database a 4 e backup di formato 4.
- Componenti: il flusso in `MonefyImportView.test.ts` con `testPlugins()` (dal file all'import, l'avviso, il secondo import che apre l'anteprima senza niente da aggiungere, la pagina senza file); le funzioni di `monefy-links.ts` e `monefy-preview.ts` in `src/features/import/monefy.test.ts`.
- e2e in `e2e/import-monefy.spec.ts`: la fixture si importa, le categorie e i pagamenti nuovi compaiono nelle Impostazioni, il trasferimento è in Movimenti, la ricorrenza è nella sua pagina e la riga futura no; lo stesso file una seconda volta salta Abbina e non porta niente di nuovo; «Annulla» toglie tutto, pagamenti e ricorrenze compresi. Il progetto non usa axe: gli elementi si cercano per ruolo e nome, come negli altri e2e.

## Fasi di rilascio

1. **Lettura**: `monefy.ts`, `monefy-series.ts`, id esterni, `read.ts`, fixture e test.
2. **Dati**: `ImportLink`, database 4, backup di formato 5, `commitMonefyImport` e `undoMonefyImport` con i test.
3. **Abbina**: `monefy-links.ts`, `MonefyLinks.vue`, la pagina `MonefyImportView.vue`.
4. **Anteprima e import**: righe, trasferimenti, ricorrenze, righe future, riepilogo, «Annulla», e2e.
5. **Verifica finale**: `pnpm check` e `pnpm test:e2e` verdi; prova a mano con un export vero di Monefy, in locale e senza aggiungerlo al repository: i totali per categoria e per mese in Statistiche devono coincidere con quelli di Monefy. Fatta il 2026-12-23 sull'anteprima di `develop`, con un export di circa 3.000 righe e otto conti: novembre e dicembre, categoria per categoria, e l'anno 2026 coincidono al centesimo; sette serie diventano ricorrenze, le due righe future isolate restano fuori e il secondo import non porta niente.

## Rischi e domande aperte

- **Export di Monefy in italiano**: non è verificato se intestazione e prefissi dei trasferimenti cambiano con la lingua. I trasferimenti si riconoscono dal nome del conto tra apici, non dalla parola davanti; l'intestazione italiana, se esiste, va aggiunta a `isMonefyTable` con un export di prova.
- **Doppioni con l'estratto conto**: un movimento venuto da Monefy ha un `externalId` e non è proposto come doppione quando si importa poi l'estratto conto della banca. Nel periodo in cui si usano tutti e due, conviene importare l'estratto conto solo dopo l'ultima data di Monefy.
- **Molte categorie nuove**: un export vero ne crea facilmente più di dieci, e la griglia dell'aggiunta rapida si allunga. Si possono archiviare dopo, oppure abbinare a una categoria esistente nel passo Abbina.
- **Ricorrenze già passate tra export e import**: una riga futura nel giorno dell'export può essere passata il giorno dell'import. Il confine è oggi, non la data dell'export: quella riga entra come movimento e la serie comincia dall'occorrenza successiva.
- **Pagamento con lo stesso nome su un altro conto**: un conto di Monefy che ha il nome di un pagamento di Soldo (Satispay) si abbina a quel pagamento, che sta sul conto Contanti: i suoi movimenti pesano sul saldo dei contanti, mentre in Monefy avevano un saldo loro. Nel passo Abbina si può scegliere un conto nuovo.
- **Lunghezza dell'anteprima**: alcune migliaia di righe; il blocco da 300 va confermato su un telefono di fascia media.
