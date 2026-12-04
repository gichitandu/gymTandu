// Server MCP di GymTrack (Worker separato «gymtrack-mcp").
// Legge la copia server dell'archivio (D1 + R2, stessi binding dell'app) in sola lettura.
// Le modifiche non toccano mai l'archivio: diventano richieste nella coda «ai-inbox/» di R2,
// che l'app GymTrack applica sul dispositivo con le sue normali operazioni (niente conflitti di copia).
import OAuthProvider from '@cloudflare/workers-oauth-provider';
import {TOOLS, callTool} from './tools.js';
import {loginPage, verifyLogin} from './auth.js';

const SERVER_INFO = {name: 'gymtrack-mcp', title: 'GymTrack', version: '1.0.0'};
const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

function rpcResult(id, result) { return {jsonrpc: '2.0', id, result}; }
function rpcError(id, code, message) { return {jsonrpc: '2.0', id: id ?? null, error: {code, message}}; }

async function handleRpc(message, env, props) {
  if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') return rpcError(message?.id, -32600, 'Richiesta non valida');
  const {id, method, params} = message;
  const isNotification = id === undefined || id === null;
  try {
    if (method === 'initialize') {
      const asked = params?.protocolVersion;
      return rpcResult(id, {
        protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
        capabilities: {tools: {listChanged: false}},
        serverInfo: SERVER_INFO,
        instructions: 'Dati di GymTrack di ' + (props?.name || 'questo utente') + '. Le letture usano l’ultima copia sincronizzata dall’app. Gli strumenti che modificano creano una richiesta che l’app GymTrack applica alla prossima apertura: dillo all’utente.',
      });
    }
    if (method.startsWith('notifications/')) return null;
    if (method === 'ping') return rpcResult(id, {});
    if (method === 'tools/list') return rpcResult(id, {tools: TOOLS.map(({name, title, description, inputSchema, annotations}) => ({name, title, description, inputSchema, annotations}))});
    if (method === 'tools/call') {
      const name = params?.name, args = params?.arguments ?? {};
      try {
        const data = await callTool(name, args, env, props);
        return rpcResult(id, {content: [{type: 'text', text: JSON.stringify(data)}], structuredContent: data, isError: false});
      } catch (error) {
        if (error?.rpc) throw error;
        return rpcResult(id, {content: [{type: 'text', text: error?.message || 'Operazione non riuscita.'}], isError: true});
      }
    }
    if (isNotification) return null;
    return rpcError(id, -32601, 'Metodo non supportato: ' + method);
  } catch (error) {
    return rpcError(id, error?.code || -32603, error?.message || 'Errore interno');
  }
}

const apiHandler = {
  async fetch(request, env, ctx) {
    if (request.method === 'GET') return new Response('Usa POST per il protocollo MCP.', {status: 405, headers: {Allow: 'POST'}});
    if (request.method === 'DELETE') return new Response(null, {status: 204});
    if (request.method !== 'POST') return new Response('Metodo non consentito', {status: 405});
    let body;
    try { body = await request.json(); } catch { return Response.json(rpcError(null, -32700, 'JSON non valido'), {status: 400}); }
    const props = ctx.props || {};
    const batch = Array.isArray(body);
    const replies = (await Promise.all((batch ? body : [body]).map(m => handleRpc(m, env, props)))).filter(Boolean);
    if (!replies.length) return new Response(null, {status: 202});
    return Response.json(batch ? replies : replies[0], {headers: {'Cache-Control': 'no-store'}});
  },
};

const defaultHandler = {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/authorize') {
      let info;
      try { info = await env.OAUTH_PROVIDER.parseAuthRequest(request); } catch (error) { return new Response('Richiesta di autorizzazione non valida: ' + (error?.message || ''), {status: 400}); }
      const client = await env.OAUTH_PROVIDER.lookupClient(info.clientId).catch(() => null);
      if (request.method === 'POST') {
        const form = await request.formData();
        const user = await verifyLogin(env, request, String(form.get('identifier') || ''), String(form.get('password') || ''));
        if (!user.ok) return loginPage(client, user.error, 401);
        const {redirectTo} = await env.OAUTH_PROVIDER.completeAuthorization({
          request: info, userId: user.id, metadata: {label: 'GymTrack'}, scope: info.scope || [],
          props: {userId: user.id, name: user.name},
        });
        return Response.redirect(redirectTo, 302);
      }
      return loginPage(client);
    }
    if (url.pathname === '/' || url.pathname === '') {
      return new Response('GymTrack MCP · aggiungi ' + url.origin + '/mcp come connettore personalizzato in Claude.', {headers: {'Content-Type': 'text/plain; charset=utf-8'}});
    }
    return new Response('Non trovato', {status: 404});
  },
};

let provider;
let providerFor;
// L'indirizzo pubblico serve all'avvio della libreria OAuth (RFC 9728): arriva da PUBLIC_URL.
export default {
  fetch(request, env, ctx) {
    const base = String(env.PUBLIC_URL || new URL(request.url).origin).replace(/\/$/, '');
    if (!provider || providerFor !== base) {
      providerFor = base;
      provider = new OAuthProvider({
        apiRoute: '/mcp',
        apiHandler,
        defaultHandler,
        authorizeEndpoint: '/authorize',
        tokenEndpoint: '/token',
        clientRegistrationEndpoint: '/register',
        accessTokenTTL: 60 * 60 * 24,
        resourceMetadata: {resource: base + '/mcp', resource_name: 'GymTrack'},
      });
    }
    return provider.fetch(request, env, ctx);
  },
};
