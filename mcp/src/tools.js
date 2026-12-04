// Strumenti MCP di GymTrack: letture dalla copia server e richieste di modifica nella coda.
const enc = new TextEncoder();
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const sha256 = async text => hex(await crypto.subtle.digest('SHA-256', enc.encode(text)));
const fail = message => { throw new Error(message); };
const round = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
const isDate = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(v + 'T12:00:00Z').toISOString().slice(0, 10) === v;
const todayRome = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Rome'}).format(new Date());
const addDays = (date, n) => { const d = new Date(date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const mondayOf = date => { const d = new Date(date + 'T12:00:00Z'); const wd = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - wd); return d.toISOString().slice(0, 10); };
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

export const scopeFor = userId => sha256('account:' + userId);

async function loadArchive(env, props) {
  if (!props?.userId) fail('Accesso a GymTrack non valido: ricollega il connettore.');
  const scope = await scopeFor(props.userId);
  const head = await env.DB.prepare('SELECT object_key,content_hash,revision,updated_at FROM archive_heads WHERE scope=?').bind(scope).first();
  if (!head) fail('Nessuna copia server di GymTrack per questo account: apri l’app GymTrack con la connessione attiva per sincronizzarla.');
  const object = await env.BUCKET.get(head.object_key);
  if (!object) fail('La copia server di GymTrack non è disponibile. Riprova tra poco.');
  const text = await object.text();
  if (await sha256(text) !== head.content_hash) fail('La copia server di GymTrack non ha superato la verifica di integrità.');
  const backup = JSON.parse(text);
  const d = backup.data || {};
  for (const key of ['profiles', 'plans', 'days', 'planExercises', 'exercises', 'muscleGroups', 'workouts', 'workoutExercises', 'sets', 'settings', 'meals', 'measurements', 'scheduledWorkouts']) if (!Array.isArray(d[key])) d[key] = [];
  return {d, scope, syncedAt: new Date(Number(head.updated_at)).toISOString(), revision: head.revision};
}

function index(d) {
  const groups = new Map(d.muscleGroups.map(g => [g.id, g.name]));
  const exercises = new Map(d.exercises.map(e => [e.id, e]));
  const completed = d.workouts.filter(w => w.status === 'completed').sort((a, b) => a.date.localeCompare(b.date));
  const wexByWorkout = new Map();
  for (const e of d.workoutExercises) { if (!wexByWorkout.has(e.workoutId)) wexByWorkout.set(e.workoutId, []); wexByWorkout.get(e.workoutId).push(e); }
  const setsByWex = new Map();
  for (const s of d.sets) { if (!setsByWex.has(s.workoutExerciseId)) setsByWex.set(s.workoutExerciseId, []); setsByWex.get(s.workoutExerciseId).push(s); }
  const workSets = wexId => (setsByWex.get(wexId) || []).filter(s => s.completed && s.kind !== 'warmup').sort((a, b) => a.number - b.number);
  const groupOf = exerciseId => groups.get(exercises.get(exerciseId)?.muscleGroupId) || 'Altro';
  return {groups, exercises, completed, wexByWorkout, workSets, groupOf};
}

function findExercise(d, ix, query) {
  if (!query) return null;
  if (ix.exercises.has(query)) return ix.exercises.get(query);
  const q = norm(query);
  const list = d.exercises.filter(e => e.active !== false);
  return list.find(e => norm(e.name) === q) || list.find(e => norm(e.name).includes(q)) || list.find(e => q.split(/\s+/).every(w => norm(e.name).includes(w))) || null;
}

const e1rm = (w, r) => r > 0 && w > 0 ? round(w * (1 + Math.min(r, 12) / 30), 1) : 0;

// ---------- letture ----------
async function profilo(env, props) {
  const {d, syncedAt} = await loadArchive(env, props);
  const p = d.profiles[0] || {}, s = d.settings[0] || {};
  const lastWeight = [...d.measurements].sort((a, b) => b.date.localeCompare(a.date))[0];
  const active = d.plans.filter(x => x.active && !x.archived).map(x => x.name);
  return {nome: p.name, peso: lastWeight?.weight ?? p.bodyWeight ?? null, altezza: p.height ?? null, obiettivo: p.goal || null, obiettiviPersonali: s.goals || {}, unita: s.unit || 'kg', schedeAttive: active, sedute_completate: d.workouts.filter(w => w.status === 'completed').length, copiaSincronizzata: syncedAt};
}

async function schede(env, props, {soloAttive = true} = {}) {
  const {d, syncedAt} = await loadArchive(env, props); const ix = index(d);
  const plans = d.plans.filter(p => !p.archived && (!soloAttive || p.active || !d.plans.some(x => x.active)));
  return {copiaSincronizzata: syncedAt, schede: plans.map(p => ({
    id: p.id, nome: p.name, attiva: !!p.active, descrizione: p.description || '',
    giorni: d.days.filter(x => x.planId === p.id).sort((a, b) => a.order - b.order).slice(0, 60).map(day => ({
      id: day.id, nome: day.name, giornoSettimana: day.weekday ?? null, settimana: day.week ?? null,
      esercizi: d.planExercises.filter(e => e.dayId === day.id).sort((a, b) => a.order - b.order).map(e => ({
        id: e.id, esercizioId: e.exerciseId, nome: ix.exercises.get(e.exerciseId)?.name || 'Esercizio', gruppo: ix.groupOf(e.exerciseId),
        serie: e.sets, ripetizioni: e.repsMin === e.repsMax ? String(e.repsMin) : e.repsMin + '-' + e.repsMax, recuperoSec: e.rest, caricoTarget: e.targetWeight ?? null, note: e.notes || '',
      })),
    })),
  }))};
}

async function allenamenti(env, props, {dal, al, limite = 10} = {}) {
  const {d, syncedAt} = await loadArchive(env, props); const ix = index(d);
  const to = isDate(al) ? al : todayRome(), from = isDate(dal) ? dal : addDays(to, -60);
  const rows = ix.completed.filter(w => w.date >= from && w.date <= to).slice(-Math.min(Math.max(1, limite | 0), 40)).reverse();
  return {copiaSincronizzata: syncedAt, periodo: {dal: from, al: to}, sedute: rows.map(w => ({
    data: w.date, scheda: w.planName, giorno: w.dayName, durataMin: w.duration ? Math.round(w.duration / 60) : null, note: w.notes || '',
    esercizi: (ix.wexByWorkout.get(w.id) || []).sort((a, b) => a.order - b.order).map(e => ({nome: e.name, gruppo: ix.groupOf(e.exerciseId), serie: ix.workSets(e.id).map(s => ({kg: s.weight, rip: s.reps, rpe: s.rpe ?? undefined, drop: s.drop || undefined}))})).filter(e => e.serie.length),
  }))};
}

async function progressiEsercizio(env, props, {esercizio, settimane = 12} = {}) {
  const {d, syncedAt} = await loadArchive(env, props); const ix = index(d);
  const ex = findExercise(d, ix, esercizio);
  if (!ex) fail('Esercizio non trovato: usa catalogo_esercizi per cercare il nome esatto.');
  const from = addDays(todayRome(), -7 * Math.min(Math.max(1, settimane | 0), 104));
  const points = [];
  for (const w of ix.completed) {
    if (w.date < from) continue;
    for (const e of (ix.wexByWorkout.get(w.id) || []).filter(x => x.exerciseId === ex.id)) {
      const sets = ix.workSets(e.id); if (!sets.length) continue;
      const top = sets.reduce((a, b) => (b.weight > a.weight || (b.weight === a.weight && b.reps > a.reps)) ? b : a);
      points.push({data: w.date, caricoTop: top.weight, ripTop: top.reps, e1rm: Math.max(...sets.map(s => e1rm(s.weight, s.reps))), volume: round(sets.reduce((n, s) => n + s.weight * s.reps, 0), 0), serie: sets.length});
    }
  }
  const first = points[0], last = points[points.length - 1];
  const best = points.reduce((a, b) => (!a || b.e1rm > a.e1rm) ? b : a, null);
  return {copiaSincronizzata: syncedAt, esercizio: ex.name, gruppo: ix.groupOf(ex.id), sedute: points,
    sintesi: points.length ? {dal: first.data, al: last.data, caricoIniziale: first.caricoTop, caricoAttuale: last.caricoTop, variazionePct: first.caricoTop ? round((last.caricoTop - first.caricoTop) / first.caricoTop * 100, 0) : null, record: best && {data: best.data, e1rm: best.e1rm}, ultimoERecord: !!best && best.data === last.data} : null};
}

async function volumeSettimanale(env, props, {settimane = 8, gruppi} = {}) {
  const {d, syncedAt} = await loadArchive(env, props); const ix = index(d);
  const n = Math.min(Math.max(1, settimane | 0), 26), thisMonday = mondayOf(todayRome());
  const weeks = Array.from({length: n}, (_, i) => addDays(thisMonday, -7 * (n - 1 - i)));
  const filter = Array.isArray(gruppi) && gruppi.length ? new Set(gruppi.map(norm)) : null;
  const table = {};
  for (const w of ix.completed) {
    const wk = mondayOf(w.date); const col = weeks.indexOf(wk); if (col < 0) continue;
    for (const e of ix.wexByWorkout.get(w.id) || []) {
      const g = ix.groupOf(e.exerciseId); if (filter && !filter.has(norm(g))) continue;
      table[g] ??= weeks.map(() => ({serie: 0, volume: 0}));
      for (const s of ix.workSets(e.id)) { table[g][col].serie += 1; table[g][col].volume += s.weight * s.reps; }
    }
  }
  return {copiaSincronizzata: syncedAt, settimane: weeks, gruppi: Object.entries(table).map(([g, cols]) => ({gruppo: g, seriePerSettimana: cols.map(c => c.serie), volumeKg: cols.map(c => round(c.volume, 0))})).sort((a, b) => b.seriePerSettimana.reduce((x, y) => x + y, 0) - a.seriePerSettimana.reduce((x, y) => x + y, 0))};
}

async function pasti(env, props, {dal, al} = {}) {
  const {d, syncedAt} = await loadArchive(env, props);
  const to = isDate(al) ? al : todayRome(), from = isDate(dal) ? dal : to;
  const goals = d.settings[0]?.goals || {};
  const meals = d.meals.filter(m => m.date >= from && m.date <= to).sort((a, b) => (a.date + a.createdAt).localeCompare(b.date + b.createdAt));
  const days = {};
  for (const m of meals) { const t = days[m.date] ??= {kcal: 0, proteine: 0, carboidrati: 0, grassi: 0}; t.kcal += m.calories; t.proteine += m.protein; t.carboidrati += m.carbs; t.grassi += m.fat; }
  for (const t of Object.values(days)) for (const k of Object.keys(t)) t[k] = round(t[k], 0);
  return {copiaSincronizzata: syncedAt, periodo: {dal: from, al: to}, obiettivi: {kcal: goals.calories ?? null, proteine: goals.protein ?? null, carboidrati: goals.carbs ?? null, grassi: goals.fat ?? null},
    totaliPerGiorno: days, pasti: meals.slice(-80).map(m => ({data: m.date, tipo: m.mealType || null, nome: m.name, grammi: m.grams, kcal: m.calories, proteine: m.protein, carboidrati: m.carbs, grassi: m.fat}))};
}

async function catalogoEsercizi(env, props, {cerca = '', gruppo = ''} = {}) {
  const {d} = await loadArchive(env, props); const ix = index(d);
  const q = norm(cerca), g = norm(gruppo);
  const list = d.exercises.filter(e => e.active !== false && (!q || q.split(/\s+/).every(w => norm(e.name).includes(w))) && (!g || norm(ix.groupOf(e.id)).includes(g)));
  return {totale: list.length, esercizi: list.slice(0, 40).map(e => ({id: e.id, nome: e.name, gruppo: ix.groupOf(e.id), attrezzatura: e.equipment || ''}))};
}

async function misure(env, props) {
  const {d, syncedAt} = await loadArchive(env, props);
  return {copiaSincronizzata: syncedAt, misure: [...d.measurements].sort((a, b) => a.date.localeCompare(b.date)).slice(-60).map(m => ({data: m.date, peso: m.weight, vita: m.waist ?? null, grassoPct: m.bodyFat ?? null}))};
}

// ---------- richieste di modifica (coda per l'app) ----------
const num = (v, min, max, label, int = false) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max || (int && !Number.isInteger(n))) fail(label + ' non valido (' + min + '–' + max + ').');
  return n;
};
const text = (v, max, label, required = false) => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (required && !s) fail(label + ' mancante.');
  if (s.length > max) fail(label + ' troppo lungo.');
  return s;
};

async function enqueue(env, props, kind, payload, summary) {
  const scope = await scopeFor(props.userId);
  const list = await env.BUCKET.list({prefix: 'ai-inbox/' + scope + '/', limit: 200});
  if ((list.objects || []).length >= 100) fail('Ci sono già 100 richieste in attesa: apri GymTrack per applicarle prima di aggiungerne altre.');
  const id = crypto.randomUUID(), createdAt = new Date().toISOString();
  const item = {v: 1, id, createdAt, kind, payload, summary, source: 'atlas'};
  await env.BUCKET.put('ai-inbox/' + scope + '/' + String(Date.now()).padStart(15, '0') + '-' + id + '.json', JSON.stringify(item), {httpMetadata: {contentType: 'application/json'}});
  return {stato: 'in_attesa', id, riepilogo: summary, nota: 'Richiesta salvata. GymTrack la applica automaticamente alla prossima apertura dell’app (o entro un minuto se è già aperta).'};
}

async function aggiungiPasto(env, props, a) {
  const date = isDate(a.data) ? a.data : todayRome();
  const type = ['breakfast', 'lunch', 'dinner', 'snack'].includes(a.tipo) ? a.tipo : undefined;
  const p = {date, mealType: type, name: text(a.nome, 120, 'Nome del pasto', true), grams: num(a.grammi, 1, 10000, 'Peso in grammi'), calories: num(a.kcal, 0, 20000, 'Calorie'), protein: num(a.proteine, 0, 2000, 'Proteine'), carbs: num(a.carboidrati, 0, 3000, 'Carboidrati'), fat: num(a.grassi, 0, 2000, 'Grassi'), notes: text(a.note, 1000, 'Note'), fromPhoto: !!a.daFoto};
  return enqueue(env, props, 'meal.add', p, 'Pasto «' + p.name + '» del ' + date + ': ' + Math.round(p.calories) + ' kcal, ' + Math.round(p.protein) + ' g proteine');
}

async function aggiungiEsercizioScheda(env, props, a) {
  const {d} = await loadArchive(env, props); const ix = index(d);
  const day = d.days.find(x => x.id === a.giornoId); if (!day) fail('Giorno della scheda non trovato: usa schede per leggere gli id.');
  const ex = findExercise(d, ix, a.esercizio); if (!ex) fail('Esercizio non trovato nel catalogo: usa catalogo_esercizi.');
  const repsMin = num(a.ripMin, 1, 100, 'Ripetizioni minime', true), repsMax = num(a.ripMax ?? a.ripMin, 1, 100, 'Ripetizioni massime', true);
  if (repsMin > repsMax) fail('Le ripetizioni minime superano le massime.');
  const p = {dayId: day.id, exerciseId: ex.id, sets: num(a.serie, 1, 20, 'Numero di serie', true), repsMin, repsMax, rest: num(a.recuperoSec ?? 90, 0, 900, 'Recupero', true), targetWeight: a.caricoTarget == null ? undefined : num(a.caricoTarget, 0, 1000, 'Carico target'), notes: text(a.note, 500, 'Note')};
  return enqueue(env, props, 'plan.exercise.add', p, 'Aggiungo ' + ex.name + ' ' + p.sets + '×' + (repsMin === repsMax ? repsMin : repsMin + '-' + repsMax) + ' a «' + day.name + '»');
}

async function modificaEsercizioScheda(env, props, a) {
  const {d} = await loadArchive(env, props); const ix = index(d);
  const pe = d.planExercises.find(x => x.id === a.id); if (!pe) fail('Esercizio della scheda non trovato: usa schede per leggere gli id.');
  const patch = {};
  if (a.serie != null) patch.sets = num(a.serie, 1, 20, 'Numero di serie', true);
  if (a.ripMin != null) patch.repsMin = num(a.ripMin, 1, 100, 'Ripetizioni minime', true);
  if (a.ripMax != null) patch.repsMax = num(a.ripMax, 1, 100, 'Ripetizioni massime', true);
  if (a.recuperoSec != null) patch.rest = num(a.recuperoSec, 0, 900, 'Recupero', true);
  if (a.caricoTarget != null) patch.targetWeight = num(a.caricoTarget, 0, 1000, 'Carico target');
  if (a.note != null) patch.notes = text(a.note, 500, 'Note');
  if (!Object.keys(patch).length) fail('Nessuna modifica indicata.');
  if ((patch.repsMin ?? pe.repsMin) > (patch.repsMax ?? pe.repsMax)) fail('Le ripetizioni minime superano le massime.');
  const day = d.days.find(x => x.id === pe.dayId);
  return enqueue(env, props, 'plan.exercise.update', {id: pe.id, expectedExerciseId: pe.exerciseId, patch}, 'Modifico ' + (ix.exercises.get(pe.exerciseId)?.name || 'esercizio') + ' in «' + (day?.name || 'scheda') + '»');
}

async function rimuoviEsercizioScheda(env, props, a) {
  const {d} = await loadArchive(env, props); const ix = index(d);
  const pe = d.planExercises.find(x => x.id === a.id); if (!pe) fail('Esercizio della scheda non trovato.');
  const day = d.days.find(x => x.id === pe.dayId);
  return enqueue(env, props, 'plan.exercise.remove', {id: pe.id, expectedExerciseId: pe.exerciseId}, 'Rimuovo ' + (ix.exercises.get(pe.exerciseId)?.name || 'esercizio') + ' da «' + (day?.name || 'scheda') + '»');
}

async function registraAllenamento(env, props, a) {
  const {d} = await loadArchive(env, props); const ix = index(d);
  const date = isDate(a.data) ? a.data : todayRome();
  if (date > todayRome()) fail('Non posso registrare un allenamento nel futuro.');
  const day = a.giornoId ? d.days.find(x => x.id === a.giornoId) : null;
  if (a.giornoId && !day) fail('Giorno della scheda non trovato.');
  if (!Array.isArray(a.esercizi) || !a.esercizi.length || a.esercizi.length > 20) fail('Indica da 1 a 20 esercizi.');
  const exercises = a.esercizi.map(item => {
    const ex = findExercise(d, ix, item?.esercizio); if (!ex) fail('Esercizio non trovato: ' + String(item?.esercizio || '').slice(0, 60));
    if (!Array.isArray(item.serie) || !item.serie.length || item.serie.length > 15) fail('Indica da 1 a 15 serie per ' + ex.name + '.');
    return {exerciseId: ex.id, name: ex.name, sets: item.serie.map(s => ({weight: num(s.kg ?? 0, 0, 1000, 'Carico'), reps: num(s.rip, 1, 100, 'Ripetizioni', true), rpe: s.rpe == null ? undefined : num(s.rpe, 1, 10, 'RPE')}))};
  });
  const p = {date, dayId: day?.id, dayName: day?.name || text(a.nome, 80, 'Nome della seduta') || 'Seduta registrata da Atlas', durationMinutes: a.durataMin == null ? undefined : num(a.durataMin, 1, 600, 'Durata', true), notes: text(a.note, 1000, 'Note'), exercises};
  return enqueue(env, props, 'workout.log', p, 'Seduta del ' + date + ': ' + exercises.map(e => e.name + ' ' + e.sets.length + ' serie').join(', '));
}

async function registraPeso(env, props, a) {
  const date = isDate(a.data) ? a.data : todayRome();
  const p = {date, weight: num(a.peso, 20, 400, 'Peso'), waist: a.vita == null ? undefined : num(a.vita, 30, 300, 'Vita'), bodyFat: a.grassoPct == null ? undefined : num(a.grassoPct, 1, 80, 'Grasso corporeo')};
  return enqueue(env, props, 'measurement.add', p, 'Peso del ' + date + ': ' + p.weight + ' kg');
}

async function modificheInAttesa(env, props) {
  const scope = await scopeFor(props.userId);
  const pending = await env.BUCKET.list({prefix: 'ai-inbox/' + scope + '/', limit: 100});
  const items = await Promise.all((pending.objects || []).map(async o => { const obj = await env.BUCKET.get(o.key); return obj ? JSON.parse(await obj.text()) : null; }));
  const done = await env.BUCKET.list({prefix: 'ai-results/' + scope + '/', limit: 50});
  const results = (await Promise.all((done.objects || []).sort((a, b) => b.uploaded - a.uploaded).slice(0, 20).map(async o => { const obj = await env.BUCKET.get(o.key); return obj ? JSON.parse(await obj.text()) : null; }))).filter(Boolean);
  return {inAttesa: items.filter(Boolean).map(i => ({id: i.id, creata: i.createdAt, riepilogo: i.summary})), ultimiEsiti: results.map(r => ({id: r.id, riepilogo: r.summary, applicata: r.ok, errore: r.error || undefined, quando: r.appliedAt}))};
}

const S = (properties, required = []) => ({type: 'object', properties, required, additionalProperties: false});
const RO = {readOnlyHint: true, destructiveHint: false, openWorldHint: false};
const WR = {readOnlyHint: false, destructiveHint: false, openWorldHint: false};

export const TOOLS = [
  {name: 'profilo', title: 'Profilo e obiettivi', description: 'Profilo dell’utente di GymTrack: nome, peso, altezza, obiettivo, obiettivi nutrizionali, schede attive.', inputSchema: S({}), annotations: RO, run: profilo},
  {name: 'schede', title: 'Schede di allenamento', description: 'Schede di allenamento con giorni ed esercizi (serie, ripetizioni, recupero, carico target) e i loro id, necessari per modificarle.', inputSchema: S({soloAttive: {type: 'boolean', description: 'Solo le schede attive (predefinito sì)'}}), annotations: RO, run: schede},
  {name: 'allenamenti', title: 'Sedute completate', description: 'Sedute completate in un periodo con esercizi e serie (kg, ripetizioni, RPE).', inputSchema: S({dal: {type: 'string', description: 'Data AAAA-MM-GG'}, al: {type: 'string', description: 'Data AAAA-MM-GG'}, limite: {type: 'integer', minimum: 1, maximum: 40}}), annotations: RO, run: allenamenti},
  {name: 'progressi_esercizio', title: 'Progressione di un esercizio', description: 'Andamento di un esercizio per seduta: carico top, ripetizioni, 1RM stimato, volume, record.', inputSchema: S({esercizio: {type: 'string', description: 'Nome (anche parziale) o id dell’esercizio'}, settimane: {type: 'integer', minimum: 1, maximum: 104}}, ['esercizio']), annotations: RO, run: progressiEsercizio},
  {name: 'volume_settimanale', title: 'Volume per gruppo muscolare', description: 'Serie allenanti e volume (kg) per gruppo muscolare in ciascuna delle ultime settimane.', inputSchema: S({settimane: {type: 'integer', minimum: 1, maximum: 26}, gruppi: {type: 'array', items: {type: 'string'}, description: 'Filtra per nomi di gruppo, es. Petto, Schiena'}}), annotations: RO, run: volumeSettimanale},
  {name: 'pasti', title: 'Pasti e calorie', description: 'Pasti registrati in un periodo, totali giornalieri e obiettivi nutrizionali.', inputSchema: S({dal: {type: 'string'}, al: {type: 'string'}}), annotations: RO, run: pasti},
  {name: 'catalogo_esercizi', title: 'Catalogo esercizi', description: 'Cerca esercizi nel catalogo di GymTrack per nome o gruppo muscolare (restituisce gli id).', inputSchema: S({cerca: {type: 'string'}, gruppo: {type: 'string'}}), annotations: RO, run: catalogoEsercizi},
  {name: 'misure', title: 'Peso e misure', description: 'Storico di peso corporeo, girovita e percentuale di grasso.', inputSchema: S({}), annotations: RO, run: misure},
  {name: 'aggiungi_pasto', title: 'Registra un pasto', description: 'Chiede a GymTrack di registrare un pasto. Usalo solo dopo che l’utente ha confermato valori e porzioni.', inputSchema: S({data: {type: 'string'}, tipo: {type: 'string', enum: ['breakfast', 'lunch', 'dinner', 'snack']}, nome: {type: 'string'}, grammi: {type: 'number'}, kcal: {type: 'number'}, proteine: {type: 'number'}, carboidrati: {type: 'number'}, grassi: {type: 'number'}, note: {type: 'string'}, daFoto: {type: 'boolean'}}, ['nome', 'grammi', 'kcal', 'proteine', 'carboidrati', 'grassi']), annotations: WR, run: aggiungiPasto},
  {name: 'aggiungi_esercizio_scheda', title: 'Aggiungi esercizio alla scheda', description: 'Chiede a GymTrack di aggiungere un esercizio a un giorno di una scheda. Solo dopo conferma dell’utente.', inputSchema: S({giornoId: {type: 'string'}, esercizio: {type: 'string', description: 'Nome o id dal catalogo'}, serie: {type: 'integer'}, ripMin: {type: 'integer'}, ripMax: {type: 'integer'}, recuperoSec: {type: 'integer'}, caricoTarget: {type: 'number'}, note: {type: 'string'}}, ['giornoId', 'esercizio', 'serie', 'ripMin']), annotations: WR, run: aggiungiEsercizioScheda},
  {name: 'modifica_esercizio_scheda', title: 'Modifica esercizio della scheda', description: 'Chiede a GymTrack di cambiare serie, ripetizioni, recupero, carico target o note di un esercizio della scheda. Solo dopo conferma.', inputSchema: S({id: {type: 'string', description: 'id dell’esercizio della scheda'}, serie: {type: 'integer'}, ripMin: {type: 'integer'}, ripMax: {type: 'integer'}, recuperoSec: {type: 'integer'}, caricoTarget: {type: 'number'}, note: {type: 'string'}}, ['id']), annotations: WR, run: modificaEsercizioScheda},
  {name: 'rimuovi_esercizio_scheda', title: 'Rimuovi esercizio dalla scheda', description: 'Chiede a GymTrack di togliere un esercizio da un giorno della scheda. Solo dopo conferma esplicita.', inputSchema: S({id: {type: 'string'}}, ['id']), annotations: {...WR, destructiveHint: true}, run: rimuoviEsercizioScheda},
  {name: 'registra_allenamento', title: 'Registra una seduta passata', description: 'Chiede a GymTrack di salvare una seduta già svolta con esercizi e serie. Per la seduta in corso l’utente usa GymTrack. Solo dopo conferma.', inputSchema: S({data: {type: 'string'}, giornoId: {type: 'string'}, nome: {type: 'string'}, durataMin: {type: 'integer'}, note: {type: 'string'}, esercizi: {type: 'array', items: S({esercizio: {type: 'string'}, serie: {type: 'array', items: S({kg: {type: 'number'}, rip: {type: 'integer'}, rpe: {type: 'number'}}, ['rip'])}}, ['esercizio', 'serie'])}}, ['esercizi']), annotations: WR, run: registraAllenamento},
  {name: 'registra_peso', title: 'Registra il peso', description: 'Chiede a GymTrack di salvare il peso corporeo (e facoltativamente vita e grasso).', inputSchema: S({data: {type: 'string'}, peso: {type: 'number'}, vita: {type: 'number'}, grassoPct: {type: 'number'}}, ['peso']), annotations: WR, run: registraPeso},
  {name: 'modifiche_in_attesa', title: 'Richieste in attesa ed esiti', description: 'Elenca le richieste non ancora applicate da GymTrack e gli esiti delle ultime applicate.', inputSchema: S({}), annotations: RO, run: modificheInAttesa},
];

export async function callTool(name, args, env, props) {
  const tool = TOOLS.find(t => t.name === name);
  if (!tool) throw Object.assign(new Error('Strumento sconosciuto: ' + name), {rpc: true, code: -32602});
  if (args && (typeof args !== 'object' || Array.isArray(args))) fail('Argomenti non validi.');
  return tool.run(env, props, args || {});
}
