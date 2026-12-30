# Indice dei mesi in Movimenti

> **Stato**: Parziale (implementata su `feature/indice-mesi`, in attesa della prova su telefono e di rilascio)
> **Data**: 2026-12-30
> **Ambito**: Scorrendo Movimenti compare sul bordo destro una maniglia: trascinandola si va in un attimo a un mese di anni fa, con mese e anno scritti accanto al dito. Per poterlo fare la lista disegna solo i giorni vicini allo schermo, e tornando da un movimento riprende dal punto in cui era.
> **Spec collegate**: cambia la lista di [`released/movimenti.md`](./released/movimenti.md); rivede una scelta di [`rifiniture-fase-5.md`](./rifiniture-fase-5.md) (non disegnare solo le righe visibili); usa le regole di movimento di [`released/sensazione-nativa.md`](./released/sensazione-nativa.md) e convive con il pulsante «Uscita» di [`released/aggiunta-meno-tocchi.md`](./released/aggiunta-meno-tocchi.md)

## Panoramica

Oggi, per rivedere una spesa di tre anni fa, si scorre tutta la lista, che si allunga di 80 righe alla volta. Con 9.000 movimenti in cinque anni vuol dire più di cento allungamenti. L'alternativa è la ricerca, se ci si ricorda la nota.

La soluzione è quella delle rubriche telefoniche: una maniglia da trascinare e un fumetto che dice dove si è. Qui, al posto della lettera, il mese e l'anno.

| | Chiaro | Scuro |
|---|---|---|
| Scorrendo | <img src="../design/render/indice-mesi-scorrendo-chiaro.png" width="220" alt="Movimenti mentre si scorre, con la maniglia sul bordo destro, in chiaro"> | <img src="../design/render/indice-mesi-scorrendo-scuro.png" width="220" alt="Movimenti mentre si scorre, con la maniglia sul bordo destro, in scuro"> |
| Trascinando | <img src="../design/render/indice-mesi-trascinando-chiaro.png" width="220" alt="Movimenti mentre si trascina la maniglia su marzo 2023, in chiaro"> | <img src="../design/render/indice-mesi-trascinando-scuro.png" width="220" alt="Movimenti mentre si trascina la maniglia su marzo 2023, in scuro"> |

A 360 px: [trascinando](../design/render/indice-mesi-trascinando-360-chiaro.png). Le immagini vengono da un prototipo che si trascina davvero, con movimenti inventati: `node docs/design/mockup-indice-mesi/prototipo.cjs . <cartella>` lo scrive in `<cartella>/prototipo.html`, `node docs/design/mockup-indice-mesi/shoot.cjs <cartella>` rifà le immagini.

### Cosa è emerso preparando la spec

Prove del 2026-12-30 sulla 0.15.0, in locale e in produzione, con Chromium in formato Pixel 7.

- **Tornando da un movimento la lista riparte dall'inizio**, anche da poca profondità (800 px), sia con «Indietro» sia con la «x». `src/app/scroll.ts` dovrebbe impedirlo, ma con le transizioni di pagina non ci riesce. Le cause sono due:
  - le righe lette dal database entrano con l'animazione di apertura (`expand`), che durante una transizione resta ferma: la pagina è alta uno schermo e non c'è dove scorrere;
  - `whenScrollable` aspetta con `requestAnimationFrame`, fermo anche lui: si arriva sempre al limite di un secondo.

  Con «Riduci movimento» funziona. Togliendo le due cause, nella prova, la posizione torna in circa 0,2 secondi.
- **Le linee tra le righe di un giorno non ci sono**, mentre nei mockup sì. In `DayGroup.vue` la regola `:slotted(li + li)` non si applica, perché le righe passano da un `TransitionGroup` e non ricevono l'attributo che la regola cerca.

La prima serve a questo lavoro: andare al 2021, aprire una spesa e ritrovarsi a oggi lo renderebbe inutile. La seconda è una riga di CSS nello stesso componente.

Implementandola è emersa una terza cosa: con 9.000 movimenti, a ogni apertura di Movimenti si traducevano i nomi di categoria e conto di tutte le righe, che servono solo alla ricerca. Con il processore rallentato di quattro volte erano 1,5 secondi a pagina ferma, abbastanza da perdere la posizione al ritorno. Ora si fa solo se si cerca.

## Obiettivi e non-obiettivi

- **Obiettivi**:
  - una maniglia che compare scorrendo e sparisce 1,5 secondi dopo che ci si è fermati;
  - trascinandola, un fumetto con mese e anno («Marzo 2023») e gli anni lungo il bordo; durante lo scorrimento normale niente fumetto, perché coprirebbe gli importi e i giorni dicono già la data;
  - ogni mese con movimenti raggiungibile, anche se ne ha uno solo;
  - la lista si ferma all'inizio del mese scelto, cioè sul suo giorno più recente;
  - funziona con la ricerca, i filtri e il conto scelto: i mesi sono quelli della lista che si vede;
  - usabile da tastiera e con un lettore di schermo;
  - tornando da un movimento, a qualunque profondità, la lista è dov'era;
  - le linee tra le righe di un giorno, come nei mockup.
- **Non-obiettivi**:
  - una pagina o un foglio per scegliere il mese da un calendario;
  - lo stesso indice in altre liste (anteprime dell'import, ricorrenze);
  - intestazioni dei giorni o dei mesi che restano in alto mentre si scorre;
  - una maniglia sempre visibile;
  - lo scorrimento fine, che rallenta allontanando il dito dal bordo: con 15 anni di storico ogni mese ha circa 3 px, e un mese di scarto si corregge scorrendo.

## Design

### La maniglia

- **Dove**: nel margine destro della pagina, fuori dalle schede, da sotto la barra di stato a sopra il pulsante «Uscita». Su schermo largo sta sul bordo della colonna, come «Uscita».
- **Aspetto**: 16 × 44 px, raggio 8 px, su `superficie` con bordo `inchiostro` e le icone `caret-up` e `caret-down` da 10 px. Presa, è piena in `biro` con le icone in `su-biro`. L'area che si tocca è più grande: 44 × 54 px.
- **Quando c'è**: con almeno tre mesi nella lista e almeno tre schermi di altezza, dopo che lo storico è stato letto tutto. Compare e sparisce in dissolvenza (`--motion-quick`). Resta finché è presa, ha il fuoco o ha sopra il mouse.
- **Un passo per mese**: la corsa è divisa in parti uguali, una per ogni mese con movimenti. In proporzione ai movimenti, un mese con due spese non si riuscirebbe a centrare. Scorrendo a mano la maniglia segue la lista e tocca i due estremi quando li tocca la lista.
- **Trascinando**:
  - il fumetto sta a sinistra della maniglia, a 76 px dal bordo così il dito non lo copre: 44 px di altezza, `superficie` con bordo `inchiostro`, testo da 18 px peso 600;
  - gli anni stanno lungo il bordo, ognuno dove comincia, in Etichetta su `superficie` con bordo `linea`; quello del mese scelto ha testo e bordo in `inchiostro`. Un anno che occupa meno di 24 px (a gennaio, l'anno nuovo) non ha l'etichetta: il fumetto lo dice comunque;
  - la lista si attenua (opacità 40%), così mese e anni si leggono sopra gli importi;
  - il fumetto cambia subito; la lista va al mese quando il dito ci resta 120 ms, oppure al rilascio. Seguire ogni mese attraversato vorrebbe dire disegnare decine di schermate che nessuno guarda.
- **Al rilascio** la maniglia resta dov'è finché non si scorre a mano. Il mese più recente riporta in cima alla pagina, con ricerca e filtri. Gli ultimi mesi possono non riempire lo schermo: la lista si ferma in fondo, con il mese comunque visibile.
- **Barra di scorrimento del sistema**: sui telefoni disegna una lineetta sullo stesso bordo, ad altezza diversa perché segue i pixel e non i mesi. Dove il puntatore è un dito (`pointer: coarse`) si nasconde finché c'è la maniglia.
- **Accessibilità**: la maniglia è uno `slider` verticale, «Vai al mese», con il mese come valore letto («Marzo 2023»). Frecce: un mese; Pag su e Pag giù: dodici; Inizio e Fine: il più recente e il più vecchio. Con il fuoco si vede sempre. Con «Riduci movimento» niente dissolvenze.

### La lista: solo i giorni vicini

Per saltare al 2021 la lista di oggi dovrebbe disegnare tutto quello che c'è in mezzo. La [spec delle rifiniture](./rifiniture-fase-5.md) aveva scartato l'idea di disegnare solo le righe visibili: per scorrere non serviva, e le righe che si aprono, si chiudono e si trascinano funzionano meglio in una lista normale. Per saltare serve. Si tiene però il vantaggio della lista normale: l'unità è il giorno intero, non la riga, quindi `SwipeRow`, `DayGroup` e le animazioni restano come sono.

- Si disegnano i giorni da uno schermo sopra a uno schermo sotto quello che si vede. Prima e dopo c'è spazio vuoto alto quanto i giorni che mancano: la pagina ha da subito la sua altezza vera.
- L'altezza di un giorno si calcola: testata, righe, spazio sotto. Le tre misure si prendono dalla pagina alla prima lista disegnata e quando cambia la larghezza, così valgono anche con il testo ingrandito. Perché il calcolo sia esatto la testata del giorno sta su una riga sola: se non ci sta, l'etichetta finisce con i puntini e il totale resta intero. Dai conti succede solo in inglese, a 360 px, con «Yesterday · …».
- Un giorno si apre o si chiude con l'animazione solo se è comparso o sparito dai dati (un movimento eliminato, duplicato, ripristinato). Un giorno che entra nello schermo scorrendo, o con la prima lettura, c'è e basta. È anche la correzione della prima causa del ritorno all'inizio.
- `overflow-anchor: none` sulla lista: Chrome, vedendo cambiare i giorni sopra lo schermo, sposta lo scorrimento per conto suo. Nel prototipo la lista si fermava circa 200 px prima del mese scelto.
- La prima schermata resta quella letta con `listRecentTransactions`. Lo storico intero si legge dopo, a transizione di pagina finita: leggerlo insieme bloccava l'animazione e le prime righe.
- Le righe aspettano i nomi di categorie, conti e metodi: senza titolo una riga è più bassa, e le misure prese lì varrebbero per tutta la lista.

### Tornare dov'era

- `whenScrollable` aspetta con un timer invece che con `requestAnimationFrame`, fermo durante una transizione.
- Per tornare in fondo a uno storico lungo la pagina deve avere subito l'altezza giusta, e la lettura completa può durare più dell'attesa (500 ms). `useTransactionHistory` tiene quindi in memoria l'ultima lettura completa, con i filtri con cui è stata fatta, e tornando indietro la mostra finché arriva quella nuova. Prima la aggiorna con i movimenti scritti da allora (`refreshTransactions`, dall'indice `updatedAt`: una lettura breve), così un importo appena corretto è già giusto. Vive quanto l'app aperta: non si salva niente.

### File

- `src/domain/day-layout.ts` (nuovo, funzioni pure): posizioni dei giorni dalle misure, giorni in un tratto della pagina (ricerca binaria), mesi con la loro posizione, posizione della maniglia da quella della pagina e viceversa, anni con l'etichetta.
- `src/components/MonthIndex.vue` (nuovo): maniglia, fumetto e anni. Riceve i mesi (etichetta e anno) e la posizione, emette il mese scelto; non sa niente di movimenti. Va nella pagina `/dev/ui`.
- `src/features/transactions/useDayWindow.ts` (nuovo): misure, giorni da disegnare, spazi prima e dopo, salto a un mese.
- `src/features/transactions/useTransactionHistory.ts` (nuovo): lettura breve per la prima schermata, storico intero dopo, ultima lettura per chi torna indietro. `src/db/repositories/transactions.ts`: `refreshTransactions`. `src/app/page-transitions.ts`: `pageChanged`, per sapere quando la transizione è finita.
- `src/features/transactions/TransactionsView.vue`: usa i tre qui sopra; via `rowLimit`, il segnaposto in fondo e il suo `IntersectionObserver`. `RECENT_ROWS` è la misura della prima lettura.
- `src/features/transactions/DayGroup.vue`: testata su una riga; le linee tra le righe con `:deep(li + li)`. Il componente è anche nelle anteprime dell'import, da ricontrollare.
- `src/app/scroll.ts`: l'attesa. `src/theme/app.css`: la barra di scorrimento del sistema, nascosta dove c'è la maniglia.
- `src/i18n/locales/it.json` ed `en.json`: `transactions.monthIndex`, «Vai al mese» e «Go to month». Il nome del mese viene da `periodLabel`.
- `scripts/build-icons.js`: `caret-up` e `caret-down` ci sono solo nel peso Light, troppo sottile a 10 px; si aggiunge il Regular, poi `pnpm icons`.
- `docs/design/README.md`: la maniglia tra i componenti di Movimenti, e in «Movimento» la regola sui giorni che si aprono. `AGENTS.md`: i file nuovi nella struttura.

Nessun dato nuovo, nessuna modifica allo schema né ai backup; funziona senza rete.

### Test

- `src/domain/day-layout.test.ts`: posizioni, giorni in un tratto, un mese con un solo movimento, un mese che manca, maniglia agli estremi, posizione che non torna mai indietro scorrendo in giù, etichette degli anni quando non ci stanno.
- `src/components/MonthIndex.test.ts`: trascinamento, scelta dopo la pausa e al rilascio, tastiera, valore letto, assente con meno di tre mesi.
- `src/features/transactions/TransactionsView.test.ts`: con uno storico lungo si disegna solo una parte dei giorni; un giorno che entra scorrendo non si anima, uno ripristinato con «Annulla» sì; i mesi seguono i filtri.
- `src/app/scroll.test.ts`: l'attesa senza `requestAnimationFrame`. `src/app/page-transitions.test.ts`: `pageChanged`. `src/db/repositories/transactions.test.ts`: `refreshTransactions` dà le stesse righe di una lettura intera.
- `e2e/month-index.spec.ts` (nuovo), con uno storico di cinque anni scritto nel database del browser e le transizioni attive:
  - trascinando fino a un mese di tre anni fa, il fumetto e il primo giorno in alto sono di quel mese;
  - aprendo un movimento da lì e tornando indietro, la posizione è la stessa;
  - una riga si elimina scorrendola anche in fondo allo storico, e «Annulla» la riporta;
  - da tastiera si va di mese in mese tra i risultati di una ricerca.

### Rischi

- **Bordo destro su Android**: è anche il bordo del gesto «indietro». Un trascinamento verticale non dovrebbe attivarlo, ma si vede solo su un telefono vero. Se capita, l'area che si tocca si allarga verso l'interno.
- **Scorrimento veloce su un telefono lento**: con un colpo forte si può vedere per un istante lo spazio vuoto prima dei giorni. Il rimedio è disegnare più di uno schermo sopra e sotto.
- **iPhone**: la barra del sistema si nasconde con `scrollbar-width`, da verificare con l'app installata.
- **Ultima lettura in memoria**: `refreshTransactions` non vede le righe cancellate per sempre (un import annullato, i movimenti di un conto eliminati) né quelle di un backup ripristinato. Tornando a Movimenti con «Indietro» subito dopo, la lista le mostra com'erano finché non arriva la lettura completa.

## Fasi di rilascio

1. **Tornare dov'era e linee tra le righe**. Verifica: da 800 px, nella lista di oggi, si torna a 800 px, con le transizioni attive; nelle immagini dell'app le linee ci sono, anche nelle anteprime dell'import.
2. **Solo i giorni vicini**. Verifica: con 9.000 movimenti in cinque anni sono disegnate meno di 100 righe in qualunque punto; si torna dov'era anche dal fondo; eliminare, duplicare e «Annulla» come prima.
3. **La maniglia**. Verifica: i test elencati sopra, `/dev/ui` in chiaro e in scuro, `pnpm check` e `pnpm test:e2e` verdi.
4. **Telefono vero**: Android e iPhone, con l'app installata, per i rischi qui sopra. Poi regole di design, struttura in `AGENTS.md` e note di rilascio.
