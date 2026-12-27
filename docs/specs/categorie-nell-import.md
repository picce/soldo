# Categorie nell'import da file

> **Stato**: Parziale (implementata su `feature/categorie-nell-import`, in attesa di rilascio)
> **Data**: 2026-12-27
> **Ambito**: L'import da file (CSV, Excel `.xlsx`, QIF e OFX) legge anche la categoria dei movimenti quando è presente nel file. Le regole salvate in Soldo restano prioritarie; per il resto, le categorie riconosciute si abbinano subito e per quelle sconosciute l'utente sceglie prima dell'anteprima se abbinarle a una categoria esistente o crearne una nuova.
> **Spec collegate**: estende [`released/import-da-file.md`](./released/import-da-file.md) (lettura colonne, anteprima, regole, preset, «Annulla»); riusa la logica di abbinamento e creazione categorie di [`released/import-da-monefy.md`](./released/import-da-monefy.md); porta il formato di backup a 6.

## Panoramica

Molti estratti conto bancari (CSV ed Excel) e file QIF/OFX includono già una colonna o un campo «Categoria». Oggi l'import da file legge solo data, descrizione e importo, ignorando la categoria del file e affidandosi solo alle regole sulle descrizioni (o al ripiego «Altro» / «Altre entrate»).

Con questa spec, quando il file contiene categorie:

1. **Colonne** (CSV ed Excel): compare il campo facoltativo «Categoria», proposto automaticamente se c'è un'intestazione come `Categoria` o `Category`, e ricordato nel preset della banca.
2. **Abbina categorie** (solo quando nel file ci sono categorie sconosciute non già coperte da regole): mostra le categorie trovate nei movimenti nuovi del file, divise tra uscite ed entrate. Quelle che coincidono con una categoria di Soldo (per nome, preset in italiano o inglese, o abbinamento già ricordato) sono già abbinate; quelle sconosciute propongono «Nuova categoria «Nome»», e con un tocco si può invece scegliere una categoria esistente di Soldo. Se tutte le categorie del file sono già riconosciute o ricordate, questo passo si salta (e dall'anteprima resta il collegamento «Abbina le categorie»).
3. **Anteprima**: per ogni movimento la categoria segue l'ordine: modifica manuale nell'anteprima, regola di importazione (nuove e salvate), categoria del file abbinata (esistente o nuova bozza), ripiego («Altro» / «Altre entrate»).
4. **Importa**: le eventuali nuove categorie usate dai movimenti o dalle nuove regole vengono create insieme ai movimenti, e gli abbinamenti scelti si ricordano per i prossimi import. «Annulla» toglie movimenti, regole e categorie create, e ripristina gli abbinamenti com'erano.

## Obiettivi e non-obiettivi

- **Obiettivi**:
  - campo facoltativo `category` su `ImportedRow` (`src/import/types.ts`) e su `ImportColumnMapping` (`src/db/schema.ts`), ricordato nei preset della banca;
  - rilevamento automatico della colonna categoria nei CSV ed Excel dal nome dell'intestazione (`Categoria`, `Category`, ecc.), senza confonderla con la descrizione;
  - lettura del campo categoria in QIF (linea `L`, ignorando i trasferimenti tra parentesi quadre `[…]` e togliendo l'eventuale classe `/…`) e OFX (`<CATEGORY>` se presente);
  - precedenza chiara: le regole salvate in Soldo vincono sulla categoria del file; la categoria del file entra in gioco quando nessuna regola corrisponde;
  - abbinamento automatico tramite collegamenti salvati (`ImportLink` con `source: 'file'`) e nomi/preset delle categorie attive di Soldo (in italiano e in inglese, senza badare a maiuscole, accenti e spazi);
  - passo «Abbina le categorie» mostrato solo se c'è almeno una categoria sconosciuta tra i movimenti nuovi non già coperti da una regola;
  - creazione delle sole nuove categorie effettivamente usate da almeno un movimento importato o una nuova regola, con icona suggerita dal nome e colore meno usato della tavolozza;
  - «Annulla» completo: elimina movimenti, regole nuove e categorie create, e ripristina gli abbinamenti di categoria;
  - retrocompatibilità dei backup (formato 6, i backup di formato 5 e precedenti si aprono senza modifiche) e degli `externalId` esistenti (non cambiano, così i file già importati non si duplicano).
- **Non-obiettivi**:
  - lettura di categorie da CAMT.053 (non contiene nomi di categoria leggibili);
  - creare automaticamente categorie o modificare icone/colori durante il passo di abbinamento (si possono modificare poi in Impostazioni → Categorie);
  - mostrare gli abbinamenti dei file in una pagina dedicata nelle Impostazioni (si aggiornano direttamente dal passo «Abbina le categorie»).

## Design

### Lettura dei file (`src/import/`)

- `src/import/types.ts`: campo facoltativo `category?: string` in `ImportedRow`.
- `src/import/columns.ts`:
  - `GuessedMapping` aggiunge `category?: number`;
  - `guessMapping` cerca una colonna testo la cui intestazione corrisponda a `CATEGORY_NAMES` (`categoria`, `category`, ecc.) prima di scegliere le descrizioni, riservandola come categoria quando resta almeno un'altra colonna di testo per la descrizione;
  - `rowsOf` legge `mapping.category` (se presente), ripulisce gli spazi con `oneLine` e popola `category` sulla riga solo se non vuoto.
- `src/import/qif.ts`: legge la linea `L`; ignora `[…]` (trasferimento) e taglia dopo `/` (classe); imposta `category` se non vuoto.
- `src/import/ofx.ts`: legge `<CATEGORY>` se presente; imposta `category` se non vuoto.
- `src/import/external-id.ts`: invariato, così la deduplicazione dei file già importati non si rompe.

### Abbinamenti e anteprima (`src/features/import/`)

- `src/features/import/category-links.ts` (nuovo, condiviso con `monefy-links.ts`):
  - tipi `CategoryName`, `CategoryNames`, `CategoryChoice`, `CategoryChoices`, `CategoryDrafts`;
  - `categoryNamesOf(rows)`: raccoglie le categorie distinte per tipo (`expense`, `income`), ordinate per frequenza decrescente;
  - `suggestCategoryChoice` e `suggestCategoryChoices`: controlla prima i collegamenti salvati (`ImportLink`), poi i nomi e i preset tradotti delle categorie attive di Soldo; altrimenti propone `{ kind: 'new' }`;
  - `hasNewCategory(names, choices)`: vero se almeno una categoria ha scelta `{ kind: 'new' }`;
  - `categoryDraftsOf(names, choices, categories)`: costruisce le categorie bozza (`new:<kind>|<key>`) usando `categoryIconFor`, `colorPicker` e `fitName` (riusato anche in `monefy-links.ts` per evitare duplicazioni).
- `src/features/import/preview.ts`:
  - `categoryFor` accetta `fileCategoryId?: string` con precedenza `matchRule → fileCategoryId → fallbacks`;
  - `buildPreview` e `recategorize` accettano la mappa `categoryFor?: ReadonlyMap<string, string>` (chiave `${kind}|${nameKey(category)}`) così la creazione di una nuova regola nell'anteprima non cancella le categorie da file delle altre righe;
  - `toPlan` raccoglie le sole bozze di categoria usate da `add` o `rules`, popola `plan.categories` e `plan.links` (escludendo link verso bozze non create).

### Dati e backup

- `src/db/schema.ts`: `category?: number` in `ImportColumnMapping`; `'file'` aggiunto a `IMPORT_LINK_SOURCES`.
- `src/db/repositories/monefy.ts`: `listImportLinks(source = 'monefy')` per leggere anche i collegamenti di `source: 'file'`.
- `src/db/repositories/import.ts`:
  - `ImportPlan` aggiunge `categories?` e `links?`;
  - `commitImport` crea le categorie nuove nella stessa transazione, risolve eventuali id `new:…` su movimenti, regole e collegamenti, salva i collegamenti `source: 'file'` e restituisce `categoriesCreated`, `linksAdded`, `linksBefore` in `ImportResult`;
  - `undoImport` elimina `categoriesCreated` e `linksAdded`, e ripristina `linksBefore` e le regole salvate che l'import aveva cambiato (`rulesBefore`).
- `src/backup/format.ts`, `src/backup/version.ts`, `src/backup/import.ts`: `category: column.optional()` in `importPresetSchema`, `BACKUP_FORMAT` a `6` (i backup di formato 5 e precedenti si leggono senza migrazione).

### Interfaccia (`src/features/import/`)

- `src/features/import/ImportColumns.vue`: campo facoltativo `category` (con opzione «Nessuna», come `description2`).
- `src/features/import/ImportCategories.vue` (nuovo, mostrato anche in `src/features/dev/DevUiView.vue`): elenca le categorie di uscita ed entrata trovate nel file, con la scelta attuale e un `BottomSheet` con `ChoiceList` per abbinarle a una categoria esistente o crearne una nuova, più il conteggio di quante categorie verranno create.
- `src/features/import/ImportView.vue`:
  - aggiunge il passo `categories` (`?passo=categorie`) tra `columns` e `preview`;
  - raccoglie i nomi di categoria solo dai movimenti nuovi non ancora coperti da una regola salvata;
  - apre il passo `categories` se `hasNewCategory` è vero, altrimenti va subito all'anteprima;
  - nell'anteprima mostra il collegamento «Abbina le categorie» se il file ha categorie, passa le categorie esistenti + bozze a `ImportRow` e `ImportRowSheet`, e gestisce commit e «Annulla» completi.
- Testi in `src/i18n/locales/it.json` ed `en.json`.

### Test

- Unitari: `src/import/columns.test.ts` (rilevamento colonna categoria, lettura `rowsOf`, CSV esportato da Soldo), `src/import/formats.test.ts` (QIF `L` e OFX `<CATEGORY>`), `src/features/import/preview.test.ts` (precedenza regole > categoria file > ripiego, `recategorize`, `toPlan` con bozze e link), `src/db/repositories/import.test.ts` (commit/undo con creazione categorie, regole su categorie nuove, collegamenti), `src/backup/import.test.ts` (formato 5 e persistenza `mapping.category` e `importLinks` di tipo `file`).
- Componenti: `src/features/import/ImportView.test.ts` (flusso con categorie note e sconosciute, creazione nuova categoria e abbinamento a esistente, salto del passo al secondo import).
- E2E: `e2e/import.spec.ts` (CSV con colonna `Categoria` mista: una esistente, una sconosciuta creata nuova, una abbinata a esistente, verifica precedenza regola e «Annulla» completo).

## Fasi di rilascio

1. **Lettura dei file e schema**: `types.ts`, `columns.ts`, `qif.ts`, `ofx.ts`, `schema.ts`, backup formato 6 e test unitari.
2. **Abbinamento, anteprima e repository**: `category-links.ts`, refactoring `monefy-links.ts`, `preview.ts`, `import.ts` e test unitari.
3. **Interfaccia e verifica**: `ImportColumns.vue`, `ImportCategories.vue`, `ImportView.vue`, `DevUiView.vue`, traduzioni IT/EN, test componenti ed e2e, `pnpm check` e `pnpm test:e2e` verdi.
