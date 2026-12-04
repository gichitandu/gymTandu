// Coda delle richieste di Atlas. Modulo autonomo, incorporato nel Worker da tools/package-worker.mjs.
function aiInboxFail(message, status = 400) { throw Object.assign(new Error(message), {status}); }
const aiInboxJson = data => Response.json(data, {headers: {'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff'}});
const aiInboxHex = buffer => [...new Uint8Array(buffer)].map(byte => byte.toString(16).padStart(2, '0')).join('');
async function aiInboxBody(request, limit) {
 const declared = request.headers.get('content-length');
 if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > limit)) aiInboxFail('Richiesta troppo grande.', 413);
 const text = await request.text();
 if (text.length > limit) aiInboxFail('Richiesta troppo grande.', 413);
 try { return JSON.parse(text); } catch { aiInboxFail('Richiesta non valida.'); }
}
/**
 * Richieste di Atlas (server MCP gymtrack-mcp): il server MCP non tocca l'archivio, le mette in R2
 * sotto ai-inbox/<scope>/ e l'app le applica sul dispositivo con le operazioni dello Store.
 * Qui l'app le legge (GET) e, dopo averle applicate o rifiutate, le conferma (POST ack):
 * la richiesta esce dalla coda e l'esito resta in ai-results/ per Atlas (ultimi 50).
 */
export async function aiInboxApi(request, env, me, path) {
 if (!me) aiInboxFail('Accedi al tuo account.', 401);
 if (!env.BUCKET) return aiInboxJson({items: []});
 const scope = aiInboxHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('account:' + me.id)));
 const prefix = 'ai-inbox/' + scope + '/';
 if (path === '/api/ai-inbox') {
  if (request.method !== 'GET') aiInboxFail('Metodo non supportato.', 405);
  const list = await env.BUCKET.list({prefix, limit: 50});
  const keys = (list.objects || []).map(o => o.key).sort().slice(0, 25);
  const items = [];
  for (const key of keys) {
   const object = await env.BUCKET.get(key);
   if (!object) continue;
   try { const item = JSON.parse(await object.text()); if (item && item.v === 1 && typeof item.id === 'string' && typeof item.kind === 'string') items.push(item); } catch { /* richiesta illeggibile: resta in coda e non blocca le altre */ }
  }
  return aiInboxJson({items});
 }
 if (request.method !== 'POST') aiInboxFail('Metodo non supportato.', 405);
 const b = await aiInboxBody(request, 32768);
 const results = Array.isArray(b?.results) ? b.results.slice(0, 25) : [];
 if (!results.length) aiInboxFail('Nessun esito da confermare.');
 const list = await env.BUCKET.list({prefix, limit: 200}), keys = (list.objects || []).map(o => o.key);
 const at = new Date().toISOString();
 let done = 0;
 for (const r of results) {
  if (typeof r?.id !== 'string' || !/^[a-f0-9-]{36}$/.test(r.id)) continue;
  const key = keys.find(k => k.endsWith('-' + r.id + '.json'));
  if (!key) continue;
  const object = await env.BUCKET.get(key);
  let summary = '';
  if (object) { try { summary = String(JSON.parse(await object.text()).summary || '').slice(0, 300); } catch { /* riepilogo facoltativo */ } }
  await env.BUCKET.put('ai-results/' + scope + '/' + r.id + '.json', JSON.stringify({id: r.id, ok: r.ok === true, error: r.ok === true ? undefined : String(r.error || 'Non applicata').slice(0, 300), summary, appliedAt: at}), {httpMetadata: {contentType: 'application/json'}});
  await env.BUCKET.delete(key);
  done++;
 }
 const old = await env.BUCKET.list({prefix: 'ai-results/' + scope + '/', limit: 200});
 const stale = (old.objects || []).sort((x, y) => y.uploaded - x.uploaded).slice(50).map(o => o.key);
 if (stale.length) await env.BUCKET.delete(stale);
 return aiInboxJson({acknowledged: done});
}
