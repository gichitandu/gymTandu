// Cattura le schermate di GymTrack su un server QA locale con dati sintetici.
// Uso (dalla root, dopo `npm run build` o `npm run build:sandbox`):
//   node tests/runtime/design-studio-qa-server.mjs &        # API in memoria su :4173
//   node .claude/skills/migliora-ui/scripts/screenshots.mjs --out <cartella> \
//        [--routes "/,/piani,/progressi"] [--looks classic,elegant,modern,sport,cronografo]
//        [--modes dark,light] [--widths 390] [--palette carbonio] [--full]
// Nessun dato reale: account e archivio esistono solo nel server in memoria e nel profilo
// Chromium temporaneo. Non usare contro l'app pubblicata.
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, value, index, all) => {
  if (value.startsWith('--')) acc.push([value.slice(2), all[index + 1]?.startsWith('--') || all[index + 1] === undefined ? 'true' : all[index + 1]]);
  return acc;
}, []));
const list = (value, fallback) => (value ? String(value).split(',').map(v => v.trim()).filter(Boolean) : fallback);
const origin = args.origin || 'http://localhost:4173';
const out = path.resolve(args.out || 'ui-shots');
const routes = list(args.routes, ['/']);
const looks = list(args.looks, ['classic']);
const modes = list(args.modes, ['dark']);
const widths = list(args.widths, ['390']).map(Number);
const palette = args.palette || 'carbonio';
const full = args.full === 'true';
const password = 'fixture-only-test-password';

// Playwright preinstallato nell'ambiente: `require` lo trova anche fuori da node_modules del progetto.
const loadPlaywright = async () => {
  if (process.env.GYMTRACK_PLAYWRIGHT_MODULE) return import(process.env.GYMTRACK_PLAYWRIGHT_MODULE);
  try { return await import('playwright'); } catch { return createRequire(import.meta.url)('playwright'); }
};
const { chromium } = await loadPlaywright();
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const errors = [];
try {
  const context = await browser.newContext({ viewport: { width: widths[0], height: 844 }, deviceScaleFactor: 2, timezoneId: 'Europe/Rome', locale: 'it-IT', serviceWorkers: 'block' });
  const post = (p, data) => context.request.post(origin + '/api/' + p, { headers: { Origin: origin }, data });
  const setup = await post('auth/setup', { password });
  if (!setup.ok() && setup.status() !== 409) throw Error('auth/setup ' + setup.status() + ': avvia un server QA nuovo');
  if (setup.status() === 409) {
    throw Error('Il server QA è già stato usato: riavvialo per avere un archivio sintetico pulito.');
  }
  const { user } = await setup.json();
  // Apre direttamente GymTrack invece della schermata «scegli l'app» della suite.
  await context.addInitScript(id => {
    try { localStorage.setItem('gymtrack-app-launch-v1:' + id, JSON.stringify({ mode: 'gymtrack', last: 'gymtrack' })); } catch { /* ignora */ }
  }, user.id);
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(e.message));
  for (const look of looks) for (const mode of modes) {
    const themeConfig = { palette, mode, ...(look === 'classic' ? {} : { style: look }) };
    const saved = await post('preferences', { backgroundColor: mode === 'light' ? '#F6F5F2' : '#111214', themeConfig });
    if (!saved.ok()) throw Error('preferences ' + saved.status() + ' per ' + JSON.stringify(themeConfig));
    // La cache locale del tema ha la precedenza finché non si riallinea al server: la si svuota.
    await page.goto(origin + '/#/');
    await page.evaluate(async () => {
      for (const { name } of await indexedDB.databases()) {
        const db = await new Promise(resolve => { const r = indexedDB.open(name); r.onsuccess = () => resolve(r.result); });
        // Solo il database del tema (unica tabella `preferences`), mai l'archivio allenamenti.
        if (db.objectStoreNames.length === 1 && db.objectStoreNames.contains('preferences')) for (const store of db.objectStoreNames) {
          await new Promise(resolve => { const t = db.transaction(store, 'readwrite'); t.objectStore(store).clear(); t.oncomplete = resolve; t.onerror = resolve; });
        }
        db.close();
      }
    });
    for (const width of widths) {
      await page.setViewportSize({ width, height: 844 });
      for (const route of routes) {
        await page.goto(origin + '/#' + route);
        await page.reload();
        await page.waitForLoadState('networkidle');
        try {
          await page.waitForFunction(({ look, mode }) => {
            const b = document.body.classList;
            const styleOk = look === 'classic' ? !['style-elegant', 'style-modern', 'style-sport', 'style-cronografo'].some(c => b.contains(c)) : b.contains('style-' + look);
            return b.contains('theme-ready') && styleOk && b.contains('light') === (mode === 'light');
          }, { look, mode }, { timeout: 15000 });
        } catch {
          throw Error(`Tema ${look}/${mode} non applicato su ${route}: controlla palette (${palette}) e cache preferenze.`);
        }
        await page.waitForTimeout(500);
        const name = [route.replace(/^\/|\/$/g, '').replace(/[^a-z0-9-]+/gi, '_') || 'home', look, mode, width].join('__') + '.png';
        await page.screenshot({ path: path.join(out, name), fullPage: full });
        console.log('OK', name);
      }
    }
  }
} finally {
  await browser.close();
}
if (errors.length) {
  console.log('\nEccezioni della pagina (da indagare, non ignorare):');
  for (const e of [...new Set(errors)]) console.log(' -', e);
  process.exitCode = 1;
}
