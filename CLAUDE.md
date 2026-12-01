# Istruzioni per Claude Code — GymTrack

Le regole di progetto sono in `AGENTS.md` (già caricato da Claude Code: non
importarlo di nuovo qui). Questo file aggiunge solo il modo di lavorare secondo
le best practice Anthropic, con attenzione al consumo di token.

## Metodo di lavoro

- Esplora → pianifica → implementa → verifica. Per task ampi o ambigui proporre
  prima un piano breve; per task piccoli e chiari agire subito.
- Criterio di successo verificabile: test, `npm run typecheck` o prova nel browser.
  Non dichiarare completato ciò che non è stato verificato.
- Diff minimo e mirato; niente refactoring, commenti o file non richiesti.
- Se un'informazione manca e cambia il risultato, chiedere; altrimenti scegliere
  il default ragionevole e dichiararlo.

## Risparmio token

- Leggere solo i file e gli intervalli di righe necessari; usare Grep/Glob prima
  di aprire file interi. Non rileggere file appena modificati.
- I documenti in `docs/` vanno aperti solo quando il task li riguarda.
- Ricerche estese su molti file: delegarle a un subagente Explore e tenere solo
  la conclusione.
- Verifiche: preferire `npm run test:affected` a `npm test`; `npm run quality`
  solo prima di integrare o rilasciare. Filtrare output lunghi (`tail`, `grep`).
- Chiamate a strumenti indipendenti in parallelo.
- Risposte brevi: file cambiati, controlli eseguiti, limiti rimasti. Niente
  riepiloghi del codice già visibile nel diff.
