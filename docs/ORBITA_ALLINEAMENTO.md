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
| Coach | `/coach` | fatta (colori fissi ai token); sistema solare WebGL, **da verificare su iPhone** |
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

## Coach 3D «Orbita» (WebGL)

Solo con lo stile 3D, `/coach` mostra al posto della stella guida 2D un sistema solare Three.js, **a tutto schermo**
(sopra intestazione e barra in basso, con le aree sicure dell'iPhone). È il porting di
`docs/anteprime-immersivo/orbita-coach-riferimento.html` con gli stessi shader e parametri: ACES con esposizione
0,92, bloom 0,48 (0,62 al passaggio), orbite 15,5 / 21,5 / 28 / 38,5 / 47 e opacità delle orbite 0,07.
Non sono stati portati la costellazione, la stazione spaziale e `claude.use("sample")`.

- File:
  - `coach-ui/universe-model.ts`: logica pura (dati → corpi, layout, qualità), con i test in
    `tests/coach-universe.test.ts`.
  - `universe-shaders.ts`: gli shader del riferimento.
  - `universe-scene.ts`: la scena, caricata solo su `/coach`.
  - `coach-universe.component.ts`: palco, nomi e pannelli.
  - `coach-orbita.component.ts`: sceglie tra 3D e 2D e ridisegna la chat.
- Caricamento: Three.js `0.169.0` e il post-processing stanno nel chunk separato `universe-scene`
  (~575 kB, ~123 kB gzip), che parte solo quando si apre `/coach` con lo stile 3D.
- Font: Instrument Serif e IBM Plex Mono (OFL) sono nel progetto, in `public/fonts`, e vengono caricati con
  l'API FontFace perché la pagina usa lo Shadow DOM.
- Corpi e dati (tutti reali, nessuna scrittura nell'archivio):
  - Sole = Coach Ombra: consiglio e chat AI, con la quota invariata.
  - Forza = scheda attiva: una luna per ogni giorno.
  - Sessione = obiettivo settimanale e bozza in corso.
  - Progressi = volume di 9 settimane e record.
  - Nutrizione = pasti di oggi.
  - Recupero = zone calde, cioè i gruppi lavorati nelle ultime 130 ore con decadimento, più il sonno di 7 notti.
- Schermate (`coachScreen` in `universe-model.ts`, scelta in `coach-page.component.ts`):
  - **Sistema solare a tutto schermo**: predefinita con lo stile 3D e WebGL. In basso «‹ Schede» (torna a `/piani`) e
    «Piano e profilo». Il pannello del Coach contiene anche «Serie per muscolo» e «Rigenera la proposta».
  - **Schede del coach** (piano, allenamento, profilo, metodo): «Piano e profilo» le apre per quella visita, con
    «‹ Orbita» per tornare. Non cambia l'impostazione.
  - **Vecchia schermata** (stella guida 2D nella pagina): con l'impostazione **«Coach classico»**
    (Profilo › Tema › Esperienza 3D, solo su questo dispositivo, **spenta di default**), oppure senza WebGL o a contesto perso.
    Con gli altri stili `/coach` non cambia.
  - A tutto schermo lo sfondo spaziale si calma (`ImmersiveService.calm`) e scia e buco nero non partono sul palco
    (`data-fx-quiet` sull'host della pagina).
- Layout:
  - PC: camera `0,44,88`, pianeti ×1,45, pannello a destra.
  - Verticale: orbite ×0,74, pianeti ×1,05, camera `0,128,104`, pannello in basso. Se il riquadro è più basso
    dello schermo intero del riferimento, la camera si avvicina fino al 25%. A tutto schermo il palco coincide con la
    finestra, quindi non si avvicina; la regola resta per il riquadro minimo.
- Nomi sotto i corpi, nascosti durante i voli. Su schermi stretti, se due nomi si toccano, il più basso
  scende di una riga.
- Prestazioni:
  - Su touch: DPR massimo 1,5, niente ombre, rumore ridotto (`uLow`), meno asteroidi e meno polvere.
  - Su tutti i dispositivi: la qualità scende di un livello dopo 3 finestre di fila sotto i 40 fps.
  - Pausa a scheda nascosta o palco fuori vista.
  - Con `prefers-reduced-motion` la scena è statica.
  - Senza WebGL, o se il contesto si perde, torna la stella 2D.
- Uscita: renderer, geometrie, materiali, render target e listener vengono liberati e il contesto WebGL viene
  rilasciato.
- Verifica in Chromium con WebGL software (SwiftShader) e dati sintetici, a 1280×760, 390×844 e 320×568:
  - la scena si avvia e i nomi non si sovrappongono;
  - il tocco funziona su ognuno dei 6 corpi, con ritorno alla vista d'insieme;
  - contesti WebGL creati = rilasciati, e nessun listener resta dopo aver lasciato `/coach`.
  - Gli FPS misurati (5 / 26 / 34) dipendono dal rendering software e non dicono nulla sull'iPhone.
  - La prova sull'iPhone reale è a cura del proprietario.
- Righe dei pannelli (`.li`): il nome ha una base minima e il testo a destra va a capo sotto. Prima, con un testo lungo
  («2 dic · nome della scheda»), la colonna del nome si riduceva a una lettera e «Gambe» si leggeva in verticale.
  Provato a 390×844, 320×568 e 1280×760 con una scheda sintetica a nome lungo, senza testi in verticale né overflow.

## Limiti noti e punti aperti

- Il testo non segue la dimensione di sistema di iOS (il tema usa pixel): non è stato affrontato.
- Gli errori GT-14 e GT-19 (raggio negativo su canvas) hanno solo una mitigazione, la causa non è stata trovata.
- GT-15 (notifica push a schermo bloccato) e GT-17 (etichetta «OGGI») restano aperti. GT-16: «Esci dall'app» nella
  panoramica del Profilo ora chiede conferma (da verificare dopo la pubblicazione).
- Il crash entrando nella gestione esercizi (GT-20) ha una causa probabile corretta (liste a pagine, niente
  sfocatura per riga) da confermare sul dispositivo dopo la pubblicazione.
- Tecnico: ~1.377 `!important` e 20 fogli CSS globali sempre caricati non sono stati ridotti.
- Coach 3D: Three.js non è condiviso con altre pagine e il chunk pesa circa 575 kB. Il consiglio di Coach Ombra
  appare solo quando le schede hanno ripetizioni minime e massime. FPS, calore e batteria vanno misurati
  sull'iPhone reale.
