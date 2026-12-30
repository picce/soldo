# Scorrimento laterale in Statistiche

> **Stato**: Parziale (implementata su `feature/scorrimento-statistiche`, in attesa di rilascio)
> **Data**: 2026-12-30
> **Ambito**: In Statistiche si passa al mese o all'anno vicino scorrendo di lato con il dito, come in Home. Sui grafici lo stesso gesto continua a leggere i valori.
> **Spec collegate**: porta il gesto di [`released/home-rendiconto.md`](./released/home-rendiconto.md) nella pagina di [`released/statistiche.md`](./released/statistiche.md)

## Panoramica

In Home, scorrendo di lato sul rendiconto o sulle categorie si cambia periodo. In Statistiche bisogna invece tornare su e toccare le frecce, anche se le due pagine hanno lo stesso selettore.

La differenza sono i grafici: lì il dito che si muove di lato legge i giorni o i mesi, e deve continuare a farlo.

## Obiettivi e non-obiettivi

- **Obiettivi**:
  - verso sinistra il periodo dopo, verso destra quello prima, con «Mese» e con «Anno», come le frecce;
  - il gesto vale su tutta la pagina sotto il selettore, tranne che sul disegno dei grafici;
  - un gesto partito su una categoria non la apre;
  - la pagina resta dov'è: chi guarda le categorie confronta i mesi senza tornare in cima.
- **Non-obiettivi**:
  - la pagina che segue il dito;
  - lo stesso gesto in Budget e nell'andamento di una categoria.

## Design

- `src/components/useHorizontalSwipe.ts` (da `src/features/home/`): ora è di due pagine. Ignora un gesto che parte dentro un elemento con `data-own-drag`, cioè che ha già un trascinamento laterale suo.
- `src/components/LineChart.vue` e `BarChart.vue`: `data-own-drag` sul disegno.
- `src/features/stats/StatsView.vue`:
  - il gesto sul pannello del periodo, con `touch-action: pan-y` (lo scorrimento verticale resta al browser);
  - finché il periodo nuovo non è letto restano le cifre di quello prima, come in Home. Prima il contenuto spariva per un istante: la pagina si accorciava e tornava in cima. Vale anche per le frecce.
- `src/app/scroll.ts`: con `meta.keepScroll` (dichiarato in `src/env.d.ts`, usato solo da `stats` in `src/app/router.ts`) la pagina resta dov'è se cambia solo la parte dell'indirizzo dopo il `?`. Non vale per tutte: nell'import quella parte è il passo, e un passo nuovo comincia dall'alto.

### Test

- `src/components/useHorizontalSwipe.test.ts`: un gesto sul grafico non cambia periodo.
- `src/app/scroll.test.ts`: `keepScroll`.
- `e2e/stats.spec.ts`: con un tocco vero, il mese cambia nei due versi; sul grafico si leggono i giorni e il mese resta; da una categoria, a metà pagina, il mese cambia, la categoria non si apre e la pagina non si muove.

## Fasi di rilascio

1. Gesto, periodo che resta a schermo e posizione della pagina: fatto.
2. Prova su un telefono vero.
