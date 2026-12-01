---
name: migliora-ui
description: Metodo da product designer senior per implementare o migliorare in modo significativo l'interfaccia di GymTrack su richiesta esplicita dell'utente. Usala SOLO quando l'utente chiede di migliorare, rifare, ridisegnare, rendere più bella/chiara/professionale o implementare la UI di una pagina, di un flusso o di un componente (es. «migliora la UI della Home», «rifai la schermata della seduta», «/migliora-ui progressi»). Non usarla per bug funzionali, dati o Worker senza richiesta sulla UI.
---

# Migliora UI — lavorare come un product designer senior

L'obiettivo non è «abbellire»: è rendere una schermata **più facile da usare in palestra**,
più leggibile e più coerente, con un salto di qualità visibile. Si lavora come un
professionista: prima si guarda e si misura, poi si decide con motivazioni, poi si
costruisce, poi si verifica sul rendering reale, poi si fa criticare il lavoro da
qualcun altro (l'agente `critico-ui`), poi si consegna con prima/dopo.

Regole di progetto valide sempre: `AGENTS.md`. Questa skill le aggiunge, non le sostituisce.

## 0. Prima di toccare qualcosa

1. Esegui la skill `registro-sviluppo` (punto 1): cerca voci aperte o risolte sulla stessa
   pagina, così non ripeti ritocchi già fatti o smentiti.
2. Riformula la richiesta come **brief** in 4 righe e scrivila all'utente prima di iniziare:
   - *Chi e quando*: chi usa la schermata e in che momento (es. tra una serie e l'altra,
     iPhone in una mano, fiato corto, luce della palestra, guanti/mani sudate).
   - *Compito principale*: l'unica cosa che la schermata deve far fare in fretta.
   - *Problema*: cosa oggi lo ostacola (da confermare con l'audit).
   - *Criterio di successo*: osservabile (es. «il peso della prossima serie si legge
     a un braccio di distanza», «avvia l'allenamento con un tocco dal pollice»).
3. Chiedi all'utente (con AskUserQuestion) **solo** se l'ambito è davvero ambiguo
   (quale pagina, se è ammesso cambiare la struttura o solo l'aspetto). Altrimenti decidi.

## 1. Audit sul rendering reale («prima»)

Non giudicare dal solo codice: guarda la schermata.

1. Build: `npm run build` (o `npm run build:sandbox` nei limiti descritti nel README).
2. Server QA locale con API in memoria e dati sintetici, da riavviare per ogni giro di catture:
   `node tests/runtime/design-studio-qa-server.mjs` (in background, porta 4173).
3. Catture: `node .claude/skills/migliora-ui/scripts/screenshots.mjs --out <scratchpad>/prima --routes "/,/piani" --looks classic,elegant,modern,sport,cronografo --modes dark,light --widths 390`
   (aggiungi `320,430` e `--full` per la verifica finale). Gli stili reali sono classico,
   elegante, rimodernizzato (`modern`), sportivo e cronografo, ciascuno chiaro e scuro:
   una pagina migliorata deve reggere in tutti.
   Se servono dati (storico, piani, serie) seminali come in
   `tests/runtime/home-reference-browser.mjs`: solo dati sintetici.
4. Guarda **davvero** le immagini con Read. Poi leggi il componente, il template e l'intera
   pila di CSS che lo colpisce: `styleUrls` del componente (spesso 3–5 file stratificati:
   `*-design.css`, `*-reference.css`, `*-redesign.css`, `*-v3.css`), più i fogli globali in
   `src/` (`styles.css`, `style-*.css`, `ui-polish.css`, `theme-finishes.css`…) e
   `src/app/design/` se ci sono `data-design-id`.

## 2. Diagnosi da professionista

Elenca i problemi in ordine di gravità. Ogni voce: **cosa** (con riferimento allo screenshot),
**perché è un problema** (principio, non gusto), **impatto** sul compito principale.
Lenti da usare, nell'ordine:

1. **Compito e gerarchia** — in 3 secondi si capisce cosa fare? C'è un solo elemento
   primario? Il dato che conta (peso, ripetizioni, recupero, prossimo esercizio) è il più
   grande? Ci sono elementi che competono o informazioni ripetute?
2. **Contesto palestra** — zona del pollice (azioni frequenti in basso, raggiungibili con una
   mano), target ≥ 44×44 pt con spazio tra loro, numeri leggibili a distanza (cifre
   tabulari, peso visivo), niente gesti fini o precisi durante la seduta, feedback immediato.
3. **Struttura e ritmo** — griglia e spaziature su una scala coerente (4/8 px), allineamenti,
   raggruppamento per prossimità, densità adeguata (né muro di card né vuoto senza scopo).
4. **Coerenza** — stessi componenti per stesse funzioni (usa `src/app/shared/`), stessi token
   (`--bg`, `--card`, `--raised`, `--line`, `--text`, `--muted`, `--accent`, `--accent-soft`,
   `--accent-ink`, `--green`, `--danger`…), stessa tipografia e stesse icone (`IconComponent`).
5. **Stati** — caricamento, vuoto (con un'unica azione utile), errore (via `feedback.ts`),
   offline, disabilitato, testi lunghi, numeri grandi, zero elementi e molti elementi.
6. **Accessibilità** — contrasto testo ≥ 4.5:1 (3:1 per testo grande e icone), focus
   visibile, etichette per screen reader, `prefers-reduced-motion`, nessuna informazione
   affidata solo al colore.
7. **Testi** — italiano naturale, breve, verbo d'azione sui pulsanti, nessun gergo tecnico.

## 3. Direzione

- Proponi al massimo **due** direzioni con il compromesso di ciascuna, scegline una e dì
  perché. Se la richiesta è grande (più pagine o cambio di struttura), mostra il piano
  all'utente prima di implementare; se è una pagina, procedi.
- «Significativo» vuol dire risolvere i problemi alti della diagnosi: gerarchia, flusso,
  leggibilità, stati mancanti. Cambiare solo colori e raggi non è un miglioramento significativo.
- **Da evitare** (aspetto «generato da AI» e non da prodotto):
  gradienti viola/blu decorativi, glassmorphism e bagliori ovunque, ombre multiple a caso,
  emoji al posto delle icone, tutto dentro card con lo stesso peso, testi gonfi
  («Inizia il tuo viaggio fitness!»), badge e chip senza funzione, animazioni gratuite,
  font o colori nuovi fuori dai token, numeri «finti» o decorativi.
- Prendi a riferimento app di allenamento e prodotti iOS ben fatti per i pattern (tabelle
  serie, timer, riepiloghi), non per copiarne l'aspetto. Se è utile un confronto, usa la
  skill `ui-design-review:ui-compare`.

## 4. Implementazione

- Diff limitato alla pagina richiesta e ai componenti condivisi strettamente necessari.
- **Non aggiungere un altro strato di CSS** (`*-v4.css`, `*-redesign2.css`): modifica il foglio
  giusto e, se tocchi una regola sovrascritta da più file, consolida rimuovendo le regole
  morte dagli strati precedenti della stessa pagina. Riduci `!important`, non aggiungerne.
- Le regole valide per un solo stile vanno sotto la sua classe (`body.style-elegant`,
  `body.style-modern`, `body.style-sport`, `body.style-cronografo`, `body.light`) e solo lì.
- Non cambiare handler, `routerLink`, `formControl`, query, stati `disabled`, valori calcolati,
  testi bloccati, né i `data-design-id` (ID stabili del Design Studio). Se un elemento
  registrato si sposta, deve restare lo stesso elemento con lo stesso ID.
- Nessuna nuova dipendenza, font remoto o immagine esterna senza chiederlo all'utente.
- Logica e dati passano dallo Store come da `AGENTS.md`; un cambio di formato dati usa la
  skill `schema-dati` (raro in un lavoro di UI: se succede, fermati e chiedi).

## 5. Verifica

1. `npm run typecheck` e `npm run test:affected` (più i test della pagina se esistono).
2. Nuova build, **nuovo** server QA, catture «dopo» con gli stessi parametri del «prima»
   più `--widths 320,390,430 --full`. Guarda ogni immagine: niente testo tagliato, nessuno
   scroll orizzontale, nessuno stile rotto, nessuna eccezione segnalata dallo script.
3. Revisione indipendente: avvia l'agente `critico-ui` passandogli **solo** brief, pagina,
   percorsi delle catture prima/dopo e file modificati — non il tuo ragionamento.
   Correggi i problemi «alti» e «medi» che condividi; per quelli che scarti, scrivi perché.
   Al massimo due giri, poi consegna dicendo cosa resta.

## 6. Consegna

Rispondi all'utente in italiano, breve e concreto:

- Brief (2 righe) e i 3–5 problemi principali trovati.
- Cosa hai cambiato e **perché**, ciascuna scelta legata a un problema.
- Prima/dopo: invia le catture più significative con `SendUserFile` (stessa schermata,
  stesso stile, affiancate); non tutte.
- Controlli realmente eseguiti, con esito; osservazioni del critico accolte e scartate.
- Limiti: le catture sono Chromium su dati sintetici, **non** una prova su iPhone; indica cosa
  controllare sul dispositivo (`QA_CHECKLIST.md`).
- Commit e push solo se l'utente lo ha autorizzato per questo task; poi segui
  `registro-sviluppo` (punto 3) se il lavoro chiude una voce `GT-n`.
