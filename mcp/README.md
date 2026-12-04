# Server MCP di GymTrack (`gymtrack-mcp`)

Worker Cloudflare separato che collega GymTrack a Claude (connettore personalizzato) e all'app Atlas.

- **Letture**: profilo, schede, sedute, progressione per esercizio, volume per gruppo muscolare, pasti,
  catalogo esercizi, misure. Legge la copia server dell'archivio (stessi D1 e R2 di GymTrack) in sola lettura.
- **Modifiche**: non scrive mai nell'archivio. Ogni modifica (pasto, esercizio della scheda, seduta passata,
  peso) diventa una richiesta in R2 sotto `ai-inbox/<scope>/`; l'app GymTrack la applica sul dispositivo con
  `Store.change` (vedi `src/app/services/ai-inbox.ts` e `worker/ai-inbox.js`) e lascia l'esito in `ai-results/`.
  Così la copia server non cambia alle spalle del telefono e non nascono conflitti di copia.
- **Accesso**: OAuth con le stesse credenziali di GymTrack (pagina `/authorize`), token di 24 ore.

## Pubblicazione

Da GitHub Actions con il flusso «Pubblica il server MCP» (`.github/workflows/mcp-deploy.yml`), avvio manuale
o push sul ramo `claude/atlas-mcp`. Usa i segreti `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID` già presenti.
`tools/mcp-ci.mjs` trova il database `gymtrack-accounts`, crea una sola volta lo spazio KV `gymtrack-mcp-oauth`
e scrive `mcp/wrangler.ci.jsonc` (non salvato nel repository).

Indirizzo: `https://gymtrack-mcp.tandu-gymtrack.workers.dev/mcp` (variabile `PUBLIC_URL` in `wrangler.jsonc`).

## Collegarlo a Claude

Impostazioni di Claude → Connettori → «Aggiungi connettore personalizzato»: nome **GymTrack**, URL sopra.
Poi «Connetti» e accedi con nome utente e password di GymTrack.
