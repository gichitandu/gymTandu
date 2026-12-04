// Accesso con le stesse credenziali di GymTrack (tabella users del database D1 dell'app).
const enc = new TextEncoder();
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');

// Stesso algoritmo di worker/index.js (PBKDF2-SHA256, 100.000 iterazioni).
async function passwordHash(password, salt) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 100000}, key, 256));
}
function equal(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0; for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Limite tentativi: 8 ogni 15 minuti per indirizzo, conservato in KV.
async function throttle(env, request) {
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  const key = 'login-limit:' + ip, now = Date.now();
  const row = JSON.parse(await env.OAUTH_KV.get(key) || 'null');
  const state = row && row.resetAt > now ? row : {count: 0, resetAt: now + 15 * 60 * 1000};
  state.count += 1;
  await env.OAUTH_KV.put(key, JSON.stringify(state), {expirationTtl: 60 * 20});
  return {blocked: state.count > 8, key};
}

export async function verifyLogin(env, request, identifierRaw, password) {
  const identifier = identifierRaw.trim().toLowerCase();
  if (!identifier || identifier.length > 254 || !password || password.length > 128) return {ok: false, error: 'Inserisci nome utente (o email) e password di GymTrack.'};
  const limit = await throttle(env, request);
  if (limit.blocked) return {ok: false, error: 'Troppi tentativi. Riprova tra qualche minuto.'};
  const u = await env.DB.prepare(identifier.includes('@') ? 'SELECT * FROM users WHERE email=?' : 'SELECT * FROM users WHERE username=?').bind(identifier).first();
  const hash = await passwordHash(password, u?.salt || 'unknown-account-dummy-salt');
  if (!u || !u.active || !equal(hash, u.password_hash)) return {ok: false, error: 'Nome utente, email o password non validi.'};
  await env.OAUTH_KV.delete(limit.key);
  return {ok: true, id: String(u.id), name: String(u.name || u.username || 'GymTrack')};
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

export function loginPage(client, error = '', status = 200) {
  const app = esc(client?.clientName || 'Claude');
  const html = `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Collega GymTrack</title>
<style>
:root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#02050A;color:#EAF6FA;font:16px/1.5 system-ui,-apple-system,sans-serif}
main{width:min(380px,92vw);padding:28px;border-radius:24px;background:#07101A;border:1px solid rgba(95,227,255,.18)}
h1{margin:0 0 6px;font-size:24px;font-weight:500}p{margin:0 0 20px;color:#A9BBC3;font-size:14px}
label{display:block;font-size:13px;color:#A9BBC3;margin:14px 0 6px}input{width:100%;height:48px;border-radius:14px;border:1px solid rgba(234,246,250,.16);background:#02050A;color:#EAF6FA;padding:0 14px;font-size:16px}
input:focus{outline:2px solid #5FE3FF;outline-offset:1px}button{margin-top:22px;width:100%;height:50px;border:0;border-radius:25px;background:#5FE3FF;color:#02050A;font-size:16px;font-weight:600}
.err{color:#FF8FA9;font-size:14px;margin-top:14px}small{display:block;margin-top:16px;color:#7F929B;font-size:12px}
</style></head><body><main>
<h1>Collega GymTrack</h1><p>${app} chiede di leggere i tuoi allenamenti, pasti e schede e di proporre modifiche che l’app GymTrack applicherà alla prossima apertura.</p>
<form method="post"><label for="i">Nome utente o email di GymTrack</label><input id="i" name="identifier" autocomplete="username" required>
<label for="p">Password</label><input id="p" name="password" type="password" autocomplete="current-password" required>
${error ? `<div class="err" role="alert">${esc(error)}</div>` : ''}<button type="submit">Collega</button></form>
<small>La password non viene salvata: serve solo a verificare l’account.</small></main></body></html>`;
  return new Response(html, {status, headers: {'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https:; frame-ancestors 'none'"}});
}
