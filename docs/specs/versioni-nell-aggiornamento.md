# Versioni nell'avviso di aggiornamento

> **Stato**: Parziale (implementata e provata in locale il 2026-12-30; resta il rilascio)
> **Data**: 2026-12-30
> **Ambito**: L'avviso «Nuova versione disponibile» dice da quale versione a quale si passa.
> **Spec collegate**: [Versione dell'app nelle Impostazioni](released/versione-app.md) (da lì viene il numero della versione in uso)

## Panoramica

Quando c'è un aggiornamento, l'avviso dice solo «Aggiorna per usare l'ultima versione di Soldo.». Il 2026-12-30 è stato chiesto che dica anche le due versioni: quella in uso e quella che arriva.

L'avviso lo disegna la versione vecchia, che conosce solo il proprio numero. La versione nuova la sa il service worker nuovo, già scaricato e in attesa: l'app la chiede a lui.

## Obiettivi e non-obiettivi

- **Obiettivi**:
  - il testo sotto il titolo diventa «Passi dalla versione 0.16.0 alla 0.17.0.», in italiano e in inglese;
  - il numero è quello del service worker in attesa, quindi giusto anche senza rete e anche se nel frattempo è uscita una versione ancora più nuova.
- **Non-obiettivi**:
  - le novità della versione dentro l'avviso;
  - altri pulsanti: restano «Più tardi» e «Aggiorna».

## Design

### Service worker

- `build-info.ts`: il plugin di Vite `swVersion()` scrive nella build `/sw-version.js`, che risponde al messaggio `GET_VERSION` con la `version` di `package.json`.
- `vite.config.ts`: usa il plugin e aggiunge `/sw-version.js` agli `importScripts` di Workbox, accanto a `/share-target.js`.

Scartato un `version.json` letto dalla rete: senza rete non risponde, e può dare una versione diversa da quella che «Aggiorna» installa davvero.

### Avviso

- `src/app/update.ts` (nuovo): `waitingVersion()` manda `GET_VERSION` al service worker in attesa e aspetta la risposta per al massimo 2 secondi.
- `src/app/components/ReloadPrompt.vue`: l'avviso compare quando la risposta è arrivata, così il testo non cambia sotto gli occhi. Senza risposta, o se il numero è lo stesso (due build della stessa versione, come nell'anteprima di `develop`), resta il testo di oggi.
- Testi in `src/i18n/locales/it.json` ed `en.json`: `pwa.updateVersions`.

La versione che porta questa modifica viene annunciata ancora con il testo vecchio, perché l'avviso lo disegna quella già installata: i due numeri si vedono dall'aggiornamento successivo.

### Test

- `src/app/update.test.ts`: la risposta, nessun service worker in attesa, nessuna risposta.
- `e2e/update.spec.ts`: l'aggiornamento intero, con un server che a un certo punto pubblica una versione nuova.

## Fasi di rilascio

1. **Implementazione**: `pnpm check` e `pnpm test:e2e` verdi.
2. **Pubblicazione**: con la prossima versione.
