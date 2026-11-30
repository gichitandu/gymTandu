---
name: schema-dati
description: Guida le modifiche al formato dell'archivio di GymTrack (nuova tabella, nuovo campo, nuovo indice, cambio di forma dei dati) tenendo allineati client, backup, integrità, Worker e D1 senza perdere dati. Usala quando aggiungi o cambi tabelle o campi in `DataSet`/`TABLES`, quando tocchi `database.ts`, `backup.ts`, `integrity.ts`, `worker/archive.js` o lo schema D1, e prima di chiudere un task che cambia il formato dei dati.
---

# Modifiche allo schema dei dati

L'archivio vive in quattro posti che devono restare coerenti. Dimenticarne uno significa
backup non importabili, copie server rifiutate o dati azzerati su un aggiornamento.
Regole generali: `AGENTS.md` (sezione «Dati, API e sicurezza»). Esempio completo e recente:
la tabella `creatineLogs` (backup v12, Dexie v9), test in `tests/creatine.test.ts`.

## 0. Prima di iniziare

1. Decidi il tipo di cambio:
   - **A. nuova tabella** (es. `creatineLogs`): tutti i passi sotto.
   - **B. nuovo campo opzionale** su una tabella esistente: salta Dexie `stores()` (serve solo
     se il campo è indicizzato) e la versione di backup, ma aggiorna tipo, integrità e Worker.
   - **C. campo obbligatorio, rinomina, cambio di forma**: serve una migrazione che trasformi i
     dati esistenti, sia in Dexie sia nel backup. Chiedi conferma all'utente prima di procedere.
2. Non cambiare mai il significato di un campo già salvato senza migrazione. Gli snapshot storici
   degli allenamenti (`workouts`, `workoutExercises`, `sets`) sono la fonte di verità: non
   riscriverli per «sistemarli».
3. Leggi `docs/GT_PROTEZIONE_E_RECUPERO_ALLENAMENTI.md` se il cambio tocca allenamenti o checkpoint.

## 1. Checklist (nell'ordine)

Valori attuali da verificare nel codice prima di incrementare: `BACKUP_VERSION` in
`src/app/services/backup.ts`, `ARCHIVE_CURRENT_SCHEMA_VERSION` in `worker/archive.js`,
ultima `this.version(n)` in `src/app/core/database.ts`.

### Modello e archivio locale
- [ ] `src/app/models/domain.ts`: interfaccia (`extends Entity`), campo in `DataSet`,
      nome in `TABLES`. L'ordine di `TABLES` non cambia i dati ma resta stabile: aggiungi in coda.
- [ ] `src/app/core/database.ts`: **nuova** `this.version(n+1).stores({...})`. Non modificare
      mai una `version()` già pubblicata. Indici solo se servono (`'id,&date'` per unicità).
      Se serve trasformare dati esistenti usa `.upgrade(tx=>…)` e non azzerare le tabelle.
- [ ] `src/app/core/seed.ts`: valore iniziale vuoto (`[]`) nel dataset di partenza.
- [ ] `src/app/services/store.ts`: le scritture passano solo da `this.change(d=>…)`, con
      validazione; niente mutazioni dirette del dataset dei Signals.

### Backup e integrità
- [ ] `src/app/services/backup.ts`: incrementa `BACKUP_VERSION` e aggiungi in `migrations`
      la voce per la versione precedente (es. `11: v=>({...v, creatineLogs: []})`), così i
      backup vecchi si importano con la tabella vuota.
- [ ] `src/app/services/integrity.ts`: controlli in `validateIntegrity` (array, limite di righe,
      validità di ogni riga, ID e date duplicati se l'indice è unico). Messaggi in italiano nello
      stile esistente («… non valido»). Il controllo di ID duplicati su `TABLES` è già automatico.
- [ ] `src/app/services/archive-sync.ts`: se la tabella conta come «dati presenti» (riga
      ~42) o compare nell'elenco delle tabelle sincronizzate (riga ~289), aggiungila lì.

### Worker e D1
- [ ] `worker/archive.js`: `ARCHIVE_CURRENT_SCHEMA_VERSION` = nuova `BACKUP_VERSION`;
      nome in `archiveTables`, limite in `archiveRowLimits`; in `archiveValidate` la riga
      `if(name==='<tabella>'&&rows===undefined&&backup.schemaVersion<n)continue;` così le copie
      server vecchie restano valide; eventuali controlli di dominio come per `creatineLogs`.
- [ ] D1: serve solo se il Worker salva il dato in colonne/tabelle proprie. Le copie
      dell'archivio sono JSON in R2 e non richiedono migrazioni D1. Se serve: aggiorna
      `db/schema.ts`, esegui `npm run db:generate` (genera il file in `drizzle/`, **non** lo
      applica) e dichiara all'utente che la migrazione va applicata al database reale.
- [ ] Moduli nuovi del Worker: vanno inseriti esplicitamente in `tools/package-worker.mjs`.

## 2. Test (dati sintetici, mai archivi reali)

Copia la struttura di `tests/creatine.test.ts` per la nuova tabella:
- [ ] roundtrip export/import del backup;
- [ ] backup della versione precedente (senza la tabella) → importato con tabella vuota;
- [ ] apertura di un database Dexie della versione precedente con dati già presenti: dopo
      l'aggiornamento i dati vecchi ci sono ancora e la tabella nuova è vuota;
- [ ] righe non valide e duplicati rifiutati da `validateIntegrity`, e `replace()` non tocca
      lo stato salvato;
- [ ] `tests/archive-worker.test.ts`: copia server con e senza la tabella accettata/rifiutata
      correttamente.

## 3. Verifiche prima di chiudere

```
npm run test:affected      # i moduli critici ampliano da soli la selezione
npm run typecheck
npm run build && npm run verify:build && npm run test:package   # se hai toccato worker/
```
Prima di una release: `npm run quality` e `npm run format:setup`.

## 4. Da riportare all'utente

- Versioni prima/dopo: Dexie, `BACKUP_VERSION`, `ARCHIVE_CURRENT_SCHEMA_VERSION`.
- Se c'è una migrazione D1 da applicare a mano.
- Cosa è stato provato con dati sintetici e cosa no (nessun controllo su iPhone o su dati
  reali). Non dichiarare «recuperata» o «migrata» una seduta reale sulla base dei soli test.
- Con una voce `GT-n` collegata, usa la skill `registro-sviluppo` e segna la correzione come
  «da verificare».

## Errori da evitare

- Incrementare `BACKUP_VERSION` ma non `ARCHIVE_CURRENT_SCHEMA_VERSION` (o viceversa): il
  Worker rifiuta le copie nuove con «archivio non valido».
- Dimenticare la voce in `migrations`: l'import dei backup vecchi fallisce con
  «Versione backup non migrabile».
- Modificare una `version()` Dexie esistente invece di aggiungerne una nuova.
- Rendere il campo obbligatorio in `validateIntegrity` senza migrazione: i dati esistenti
  diventano «non validi» e `replace()` li rifiuta.
- Risolvere un conflitto di revisione con una sovrascrittura automatica: non va fatto.
