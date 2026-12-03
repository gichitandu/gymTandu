import type { DataSet } from '../models/domain';
import { personalRecords, sessionVolume } from '../services/statistics';
import { muscleZoneFor, type MuscleZone } from '../services/muscle-zones';

/**
 * Logica pura del Coach 3D «Orbita»: parametri della scena (dal riferimento approvato
 * docs/anteprime-immersivo/orbita-coach-riferimento.html), layout, qualità adattiva e
 * mappatura dei dati reali dell'archivio sui corpi celesti. Nessuna dipendenza da WebGL.
 */
export type PlanetKey = 'forza' | 'sessione' | 'progressi' | 'nutrizione' | 'recupero';
export type BodyKey = 'coach' | PlanetKey;

export interface PlanetSpec { R: number; r: number; spd: number; tilt: number; ph: number; A: number; B: number; C: number; ty: number; band: number; sc: number; glow: number; rough: number; rot: number; atmo: number; atmoInt: number; }
/** Tabella `PL` del riferimento: palette naturale, orbite approvate. */
export const PLANETS: Record<PlanetKey, PlanetSpec> = {
  forza: { R: 15.5, r: 2.5, spd: .11, tilt: .05, ph: .6, A: 0xe8c79a, B: 0x6b3e22, C: 0xc9643a, ty: 0, band: 7, sc: 1.4, glow: .04, rough: 1.1, rot: .25, atmo: 0xf2d2a8, atmoInt: .55 },
  sessione: { R: 21.5, r: 1.9, spd: .085, tilt: -.04, ph: 2.4, A: 0x7d8a4a, B: 0x0a2a4a, C: 0x1d5f8a, ty: 1, band: 3, sc: 1.8, glow: .03, rough: 1, rot: .3, atmo: 0x6fb4ff, atmoInt: .55 },
  progressi: { R: 28, r: 2.05, spd: .065, tilt: .07, ph: 4.1, A: 0xcfe6f2, B: 0x4f7488, C: 0xffffff, ty: 2, band: 0, sc: 2.2, glow: .03, rough: 1, rot: .2, atmo: 0xcfefff, atmoInt: .55 },
  nutrizione: { R: 38.5, r: 2.7, spd: .04, tilt: -.06, ph: 5.3, A: 0xd98fb0, B: 0x3a1638, C: 0xf3d6e4, ty: 3, band: 5, sc: 1.2, glow: .04, rough: 1.3, rot: .18, atmo: 0xe8a8d0, atmoInt: .3 },
  recupero: { R: 47, r: 1.75, spd: .03, tilt: .03, ph: 1.5, A: 0xa8a29a, B: 0x2f2c29, C: 0x6e6862, ty: 4, band: 0, sc: 2.6, glow: 0, rough: 1, rot: .12, atmo: 0x777777, atmoInt: .12 },
};
export const PLANET_KEYS = Object.keys(PLANETS) as PlanetKey[];
export const BODY_COLOR: Record<BodyKey, number> = { coach: 0xff6a1a, forza: 0xffb020, sessione: 0xb8ff2a, progressi: 0x5fe6ff, nutrizione: 0xff2e93, recupero: 0xe9e2d0 };
export const BODY_LABEL: Record<BodyKey, string> = { coach: 'Coach', forza: 'Forza', sessione: 'Sessione', progressi: 'Progressi', nutrizione: 'Nutrizione', recupero: 'Recupero' };

export interface UniverseLayout { portrait: boolean; rs: number; ps: number; fd: number; home: [number, number, number]; baseVO: { x: number; y: number }; focusVO: { x: number; y: number }; }
/** `onResize` del riferimento: verticale (telefono) e orizzontale (PC). */
export function universeLayout(width: number, height: number, panelWidth = 440): UniverseLayout {
  const aspect = width / Math.max(1, height), portrait = aspect < .9;
  // Il riferimento è a schermo intero (390×844): in un riquadro meno alto la camera si avvicina
  // verso la stessa larghezza. Non sui telefoni bassi (riquadro minimo), dove il fondo finirebbe
  // sotto la barra dell'app.
  const near = height < 460 ? 1 : Math.max(.75, Math.min(1, (390 / 844) / aspect));
  return portrait
    ? { portrait, rs: .74, ps: 1.05, fd: 1.9, home: [0, 128 * near, 104 * near], baseVO: { x: 0, y: height * .06 }, focusVO: { x: 0, y: height * .28 } }
    : { portrait, rs: 1, ps: 1.45, fd: 1, home: [0, 44, 88], baseVO: { x: 0, y: 0 }, focusVO: { x: Math.min(panelWidth, width) / 2, y: 0 } };
}

/** Schermata di /coach: sistema solare a tutto schermo, schede del coach aperte da «Piano e profilo», oppure la pagina di prima. */
export type CoachScreen = 'universe' | 'plan' | 'legacy';
/**
 * Il sistema solare è la schermata predefinita con lo stile 3D. Torna la pagina di prima se l'utente attiva «Coach classico»,
 * se WebGL manca o il contesto è andato perso. `webgl` è una funzione perché la prova crea un contesto: si esegue solo se serve.
 */
export function coachScreen(o: { style3d: boolean; legacy: boolean; lost: boolean; classic: boolean; webgl: () => boolean }): CoachScreen {
  if (!o.style3d || o.legacy || o.lost || !o.webgl()) return 'legacy';
  return o.classic ? 'plan' : 'universe';
}

export interface QualitySettings { pixelRatio: number; bloomScale: number; low: boolean; dustFraction: number; sky: boolean; shadows: boolean; }
/** Livello di partenza: 2 sui dispositivi touch (DPR max 1,5), 3 su PC. */
export function initialQuality(mobile: boolean): number { return mobile ? 2 : 3; }
export function qualitySettings(q: number, dpr: number, mobile: boolean): QualitySettings {
  const level = Math.max(0, Math.min(3, Math.round(q))), ratio = dpr || 1;
  const pixelRatio = [.75, 1, Math.min(ratio, 1.5), Math.min(ratio, mobile ? 1.5 : 2)][level];
  return { pixelRatio, bloomScale: level >= 2 ? .5 : .35, low: level <= 1 || mobile, dustFraction: level <= 1 ? .5 : 1, sky: level > 0, shadows: !mobile && level >= 2 };
}
/** Qualità adattiva del riferimento: tre finestre consecutive sotto i 40 fps fanno scendere di un livello. */
export function adaptQuality(state: { q: number; slow: number }, avgFrameSeconds: number): { q: number; slow: number; changed: boolean } {
  let slow = avgFrameSeconds > 1 / 40 ? state.slow + 1 : Math.max(0, state.slow - 1);
  if (slow >= 3 && state.q > 0) return { q: state.q - 1, slow: 0, changed: true };
  return { q: state.q, slow, changed: false };
}

export interface UniverseDay { id: string; name: string; exercises: { name: string; sets: number; reps: string; weight?: number }[]; }
export interface UniverseHot { id: string; name: string; zone: MuscleZone | null; load: number; sets: number; }
export interface UniverseRecord { date: string; name: string; weight: number; reps: number; estimated: number; }
export interface UniverseData {
  forza: { planId: string; planName: string; days: UniverseDay[] };
  sessione: { week: number; goal: number; draft: { dayName: string; done: number; total: number } | null; last: { id: string; date: string; dayName: string; planName: string } | null };
  progressi: { weeks: { start: string; volume: number }[]; records: UniverseRecord[] };
  nutrizione: { meals: number; totals: { calories: number; protein: number; carbs: number; fat: number }; goals: { calories?: number; protein?: number; carbs?: number; fat?: number } };
  recupero: { hot: UniverseHot[]; sleep: { date: string; hours: number }[] };
}
/** Valori pronti per la scena (tutti tra 0 e 1, tranne i conteggi). */
export interface UniverseSceneData { moons: string[]; rings: [number, number, number]; weekly: number[]; sats: number[]; shells: [number, number, number, number]; hot: { zone: MuscleZone; load: number }[]; sleep: number[]; comets: number; }

const DAY = 864e5;
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const monday = (now: Date) => { const d = new Date(now); d.setHours(12, 0, 0, 0); return new Date(d.getTime() - ((d.getDay() + 6) % 7) * DAY); };
const clamp01 = (v: number) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));

/** Mappa i dati veri dell'archivio sui corpi. Sola lettura: nessuna scrittura. */
export function universeData(data: DataSet, now = new Date()): UniverseData {
  const completed = data.workouts.filter((w) => w.status === 'completed').sort((a, b) => a.date.localeCompare(b.date) || (a.startedAt || '').localeCompare(b.startedAt || ''));
  const names = new Map(data.exercises.map((e) => [e.id, e.name]));
  // Forza: giorni della scheda attiva (al massimo 7, prima settimana del programma).
  const plan = data.plans.find((p) => p.active && !p.archived);
  const planDays = plan ? data.days.filter((d) => d.planId === plan.id).sort((a, b) => (a.week ?? 0) - (b.week ?? 0) || a.order - b.order) : [];
  const firstWeek = planDays[0]?.week;
  const days: UniverseDay[] = planDays.filter((d) => d.week === firstWeek).slice(0, 7).map((d) => ({
    id: d.id, name: d.name,
    exercises: data.planExercises.filter((p) => p.dayId === d.id).sort((a, b) => a.order - b.order).map((p) => ({ name: names.get(p.exerciseId) ?? 'Esercizio', sets: p.sets, reps: p.repsMin === p.repsMax ? String(p.repsMin) : `${p.repsMin}–${p.repsMax}`, ...(p.targetWeight ? { weight: p.targetWeight } : {}) })),
  }));
  // Sessione: sedute di questa settimana, seduta in corso, ultima seduta chiusa.
  const weekStart = ymd(monday(now));
  const week = completed.filter((w) => w.date >= weekStart).length;
  const goal = data.settings[0]?.goals?.workoutsPerWeek || days.length || 0;
  const draftLog = data.workouts.find((w) => w.status === 'draft');
  let draft: UniverseData['sessione']['draft'] = null;
  if (draftLog) {
    const rows = new Set(data.workoutExercises.filter((e) => e.workoutId === draftLog.id).map((e) => e.id));
    const sets = data.sets.filter((s) => rows.has(s.workoutExerciseId) && s.kind !== 'warmup');
    draft = { dayName: draftLog.dayName, done: sets.filter((s) => s.completed).length, total: sets.length };
  }
  const lastLog = completed.at(-1);
  // Progressi: volume delle ultime 9 settimane e record personali.
  const weeks: { start: string; volume: number }[] = [];
  const m = monday(now).getTime();
  for (let i = 8; i >= 0; i--) {
    const a = ymd(new Date(m - i * 7 * DAY)), b = ymd(new Date(m - (i - 1) * 7 * DAY));
    weeks.push({ start: a, volume: completed.filter((w) => w.date >= a && w.date < b).reduce((sum, w) => sum + sessionVolume(data, w), 0) });
  }
  const records = personalRecords(data).slice(-12).reverse().map((r) => ({ date: r.date, name: r.name, weight: r.weight, reps: r.reps, estimated: Math.round(r.estimated * 10) / 10 }));
  // Nutrizione: pasti di oggi contro gli obiettivi personali, se impostati.
  const today = ymd(now), meals = data.meals.filter((x) => x.date === today);
  const totals = meals.reduce((t, x) => ({ calories: t.calories + (x.calories || 0), protein: t.protein + (x.protein || 0), carbs: t.carbs + (x.carbs || 0), fat: t.fat + (x.fat || 0) }), { calories: 0, protein: 0, carbs: 0, fat: 0 });
  const g = data.settings[0]?.goals ?? {};
  // Recupero: «zone calde» = gruppi lavorati nelle ultime 130 ore, con decadimento di circa 40 ore (RPE 9+ pesa di più).
  const groups = new Map(data.muscleGroups.map((x) => [x.id, x.name])), exGroup = new Map(data.exercises.map((e) => [e.id, e.muscleGroupId]));
  const rowsById = new Map(data.workoutExercises.map((e) => [e.id, e]));
  const recent = new Map(completed.map((w) => [w.id, w]));
  const load = new Map<string, { load: number; sets: number }>();
  for (const s of data.sets) {
    if (!s.completed || s.kind === 'warmup') continue;
    const row = rowsById.get(s.workoutExerciseId), w = row && recent.get(row.workoutId); if (!row || !w) continue;
    const end = Date.parse(w.endedAt || w.startedAt || `${w.date}T18:00:00`), hours = (now.getTime() - (Number.isFinite(end) ? end : Date.parse(`${w.date}T18:00:00`))) / 36e5;
    if (hours < 0 || hours > 130) continue;
    const group = exGroup.get(row.exerciseId); if (!group) continue;
    const cur = load.get(group) ?? { load: 0, sets: 0 };
    cur.load += ((s.rpe ?? 0) >= 9 ? 1.25 : 1) * Math.exp(-hours / 40); cur.sets++; load.set(group, cur);
  }
  const hot = [...load].map(([id, v]) => { const name = groups.get(id) ?? 'Gruppo'; return { id, name, zone: muscleZoneFor(name) ?? null, load: Math.min(100, Math.round(v.load * 10)), sets: v.sets }; }).sort((a, b) => b.load - a.load);
  const sleep = data.wellnessLogs.filter((x) => typeof x.sleepMinutes === 'number' && x.sleepMinutes > 0).sort((a, b) => a.date.localeCompare(b.date)).slice(-7).map((x) => ({ date: x.date, hours: Math.round(x.sleepMinutes! / 6) / 10 }));
  return {
    forza: { planId: plan?.id ?? '', planName: plan?.name ?? '', days },
    sessione: { week, goal, draft, last: lastLog ? { id: lastLog.id, date: lastLog.date, dayName: lastLog.dayName, planName: lastLog.planName } : null },
    progressi: { weeks, records },
    nutrizione: { meals: meals.length, totals, goals: { calories: g.calories, protein: g.protein, carbs: g.carbs, fat: g.fat } },
    recupero: { hot, sleep },
  };
}

/** Riduce i dati ai valori visivi della scena. */
export function sceneData(u: UniverseData): UniverseSceneData {
  const n = u.nutrizione, frac = (v: number, goal?: number) => goal ? clamp01(v / goal) : 0;
  const zones = new Map<MuscleZone, number>();
  for (const h of u.recupero.hot) if (h.zone && h.load > 12) zones.set(h.zone, Math.max(zones.get(h.zone) ?? 0, h.load / 100));
  const byExercise = new Map<string, number>(); for (const r of u.progressi.records) byExercise.set(r.name, (byExercise.get(r.name) ?? 0) + 1);
  return {
    moons: u.forza.days.map((d) => d.name),
    rings: [u.sessione.goal ? clamp01(u.sessione.week / u.sessione.goal) : 0, u.sessione.draft?.total ? clamp01(u.sessione.draft.done / u.sessione.draft.total) : 0, 0],
    weekly: u.progressi.weeks.map((w) => w.volume),
    sats: [...byExercise.values()].sort((a, b) => b - a).slice(0, 3).map((c) => Math.max(.2, Math.min(1, c / 5))),
    shells: [frac(n.totals.calories, n.goals.calories), frac(n.totals.protein, n.goals.protein), frac(n.totals.carbs, n.goals.carbs), frac(n.totals.fat, n.goals.fat)],
    hot: [...zones].map(([zone, load]) => ({ zone, load })),
    sleep: u.recupero.sleep.map((s) => s.hours),
    comets: Math.min(5, u.progressi.records.length),
  };
}
