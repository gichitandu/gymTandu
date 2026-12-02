# Allineamento delle schermate al tema «Orbita»

Stato del lavoro di allineamento delle schermate di GymTrack al tema Orbita (`body.orbita`, attivo con lo
stile «3D»). Riguarda solo la funzione palestra: GT Hub e GT Garage restano fuori (`.hub-mode`), così come
gli altri stili (classico, elegante, rimodernizzato, sportivo, cronografo).

Le verifiche indicate sono state fatte su dati sintetici, in Chromium a 390×844 e a 320×568, non su iPhone.

## Censimento

Stato: **fatta** = allineata e misurata; **solo testi/tocco** = ritoccati dimensioni di testo e bersagli di
tocco, senza riprogettare; **non toccata** = serve l'approvazione del proprietario (account, sync, backup,
pubblicazione del tema a tutti); **non verificabile** = dipende da funzioni attivate dal server.

| Schermata | Route | Stato |
|---|---|---|
| Home | `/` | fatta (verifica; anello e portali seguono l'accento anche in chiaro) |
| Seduta: guscio, registrazione, timer, sedute aperte, avvio | `/sessione` | fatta |
| Anteprima, Riepilogo | `/anteprima-allenamento`, `/riepilogo/:id` | fatta |
| Scelta macchina, sostituzione, progressione | componenti della Seduta | fatta |
| Catalogo, Dettaglio esercizio | `/catalogo`, `/esercizio/:id` | fatta (liste a pagine) |
| Schede | `/piani` | fatta |
| Dashboard scheda, Importa Excel, Gruppo | `/piano/:id`, `/importa-excel`, `/gruppo` | solo testi/tocco |
| Storico | `/allenamenti` | fatta (liste a pagine) |
| Progressi, Analisi, Focus muscolare, Il tuo universo | `/progressi`, `/analisi`, `/focus-muscolare`, `/universo` | fatta |
| Diario benessere | `/recupero` | fatta (valutazioni a un tocco, codice morto rimosso) |
| Calendario | `/calendario` | solo testi/tocco (CSS da 2.300 righe invariato) |
| Coach | `/coach` | fatta (colori fissi ai token) |
| Pasti | `/alimentazione` | non verificabile |
| Profilo e Impostazioni, pannelli | `/profilo` | fatta |
| Tema e colori | pannello Tema del Profilo | solo testi/tocco |
| Login, accesso, registrazione | schermata di accesso | solo testi/tocco (verificata a 390 e 320px; logica invariata) |
| Account e sicurezza, Backup e ripristino | pannelli del Profilo | **non toccata** (nessuna approvazione) |
| Utenti, Registro, Design Studio | `/utenti`, `/registro`, `/design-studio` | solo testi/tocco, **non verificata a vista** (accessibile solo a Super Admin) |

## Componenti, funzioni e token condivisi creati

- `--o-neg` (errore, da `--danger`), `--o-deep` (superficie scura sempre scura), `--page-bg` (fondo della pagina).
- Tema chiaro che segue la palette scelta (accento, testo, superfici); `orbitColors()` e la scena derivano
  dall'accento anche in chiaro.
- Focus ring Orbita; stile Orbita per `su-sheet`, `su-field`, `.modal`, dialog di conferma, avvio seduta e
  sostituzione.
- `statistics.ts`: `isComparableUnit` (unità confrontabile) e `personalRecords` (unica definizione di «nuovo
  record»: massimale stimato Epley, per esercizio e configurazione macchina).
- `rest-alert.ts` (vibrazione e notifica locale a fine recupero), `storage-retry.ts` (un nuovo tentativo per gli
  errori transitori di IndexedDB su iPhone), `canvas-safe.ts` (raggio non negativo nei disegni).
- Classe `.skel` (segnaposto di caricamento), nota offline nella shell, `quickSteps` del peso per kg e lb.

## Cambi di calcolo (spiegati nei commit)

- «Nuovo record» = massimale stimato più alto (Epley), per esercizio e configurazione macchina, in Progressi,
  Riepilogo, livello atleta e avviso in Seduta. Prima: carico massimo (Progressi), carico o ripetizioni
  (Riepilogo), massimale stimato (livello).
- Il grafico per esercizio e il volume massimo escludono le unità «da verificare», come già i totali.
- Il 1RM del dettaglio esercizio usa la formula comune (senza tetto a 12 ripetizioni).
- Colonne 3D con base a zero (altezza proporzionale al valore).

Nessuna modifica a schema dati, formato di backup/sync, revisioni o API.

## Limiti noti e punti aperti

- Il testo non segue la dimensione di sistema di iOS (il tema usa pixel): non è stato affrontato.
- Gli errori GT-14 e GT-19 (raggio negativo su canvas) hanno solo una mitigazione, la causa non è stata trovata.
- GT-15 (notifica push a schermo bloccato) e GT-17 (etichetta «OGGI») restano aperti. GT-16: «Esci dall'app» nella
  panoramica del Profilo ora chiede conferma (da verificare dopo la pubblicazione).
- Il crash entrando nella gestione esercizi (GT-20) ha una causa probabile corretta (liste a pagine, niente
  sfocatura per riga) da confermare sul dispositivo dopo la pubblicazione.
- Tecnico: ~1.377 `!important` e 20 fogli CSS globali sempre caricati non sono stati ridotti.
