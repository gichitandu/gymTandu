import {inject, Injectable} from '@angular/core';
import {AuthService} from './auth';
import {Store} from './store';
import {DataSet, localDate, Meal, TrainingPlanExercise, WorkoutLog, WorkoutLogExercise, WorkoutLogSet} from '../models/domain';

/**
 * Richieste di Atlas (assistente su Claude, server MCP gymtrack-mcp).
 * Il server MCP non modifica mai la copia server dell'archivio: lascia le richieste in una coda
 * (/api/ai-inbox) e qui l'app le applica sul dispositivo con `Store.change`, come una modifica
 * fatta a mano. Così passano da validazione, coda di scrittura e copia server senza conflitti.
 */
export interface AiInboxItem {v: 1; id: string; createdAt: string; kind: string; payload: Record<string, unknown>; summary?: string;}
export interface AiInboxResult {id: string; ok: boolean; error?: string;}

const finite = (value: unknown, min: number, max: number, label: string, integer = false) => {
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n))) throw Error(label + ' non valido.');
  return n;
};
const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const isoDate = (value: unknown) => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : localDate());
const rid = (item: AiInboxItem, suffix = '') => 'atlas-' + item.id + suffix;

/** Applica una richiesta all'archivio in modifica. Lancia un errore leggibile se non è applicabile. */
export function applyAiRequest(d: DataSet, item: AiInboxItem, today = localDate()): {touchPlans: boolean} {
  const p = item.payload || {};
  switch (item.kind) {
    case 'meal.add': {
      if (d.meals.some(m => m.id === rid(item))) return {touchPlans: false};
      const meal: Meal = {
        id: rid(item), date: isoDate(p['date']), name: text(p['name'], 120) || 'Pasto', grams: finite(p['grams'], 1, 10000, 'Peso del pasto'),
        calories: finite(p['calories'], 0, 20000, 'Calorie'), protein: finite(p['protein'], 0, 2000, 'Proteine'), carbs: finite(p['carbs'], 0, 3000, 'Carboidrati'), fat: finite(p['fat'], 0, 2000, 'Grassi'),
        notes: text(p['notes'], 1000) || 'Registrato da Atlas', source: p['fromPhoto'] ? 'photo-suggestion' : 'manual', createdAt: item.createdAt || new Date().toISOString(),
      };
      const type = p['mealType'];
      if (type === 'breakfast' || type === 'lunch' || type === 'dinner' || type === 'snack') meal.mealType = type;
      d.meals.push(meal);
      return {touchPlans: false};
    }
    case 'plan.exercise.add': {
      if (d.planExercises.some(e => e.id === rid(item))) return {touchPlans: true};
      const day = d.days.find(x => x.id === p['dayId']);
      if (!day) throw Error('Il giorno della scheda non esiste più.');
      const exercise = d.exercises.find(x => x.id === p['exerciseId']);
      if (!exercise || exercise.active === false) throw Error('L’esercizio non è attivo nel catalogo.');
      const repsMin = finite(p['repsMin'], 1, 100, 'Ripetizioni', true), repsMax = finite(p['repsMax'] ?? repsMin, 1, 100, 'Ripetizioni', true);
      if (repsMin > repsMax) throw Error('Le ripetizioni minime superano le massime.');
      const order = Math.max(-1, ...d.planExercises.filter(e => e.dayId === day.id).map(e => e.order)) + 1;
      const row: TrainingPlanExercise = {id: rid(item), dayId: day.id, exerciseId: exercise.id, sets: finite(p['sets'], 1, 20, 'Numero di serie', true), repsMin, repsMax, rest: finite(p['rest'] ?? 90, 0, 900, 'Recupero', true), notes: text(p['notes'], 500), order};
      if (p['targetWeight'] !== undefined && p['targetWeight'] !== null) row.targetWeight = finite(p['targetWeight'], 0, 1000, 'Carico target');
      d.planExercises.push(row);
      return {touchPlans: true};
    }
    case 'plan.exercise.update': {
      const row = d.planExercises.find(e => e.id === p['id']);
      if (!row || (p['expectedExerciseId'] && row.exerciseId !== p['expectedExerciseId'])) throw Error('L’esercizio della scheda è cambiato o non esiste più.');
      const patch = (p['patch'] || {}) as Record<string, unknown>;
      const next = {...row};
      if (patch['sets'] !== undefined) next.sets = finite(patch['sets'], 1, 20, 'Numero di serie', true);
      if (patch['repsMin'] !== undefined) next.repsMin = finite(patch['repsMin'], 1, 100, 'Ripetizioni', true);
      if (patch['repsMax'] !== undefined) next.repsMax = finite(patch['repsMax'], 1, 100, 'Ripetizioni', true);
      if (patch['rest'] !== undefined) next.rest = finite(patch['rest'], 0, 900, 'Recupero', true);
      if (patch['targetWeight'] !== undefined) next.targetWeight = finite(patch['targetWeight'], 0, 1000, 'Carico target');
      if (patch['notes'] !== undefined) next.notes = text(patch['notes'], 500);
      if (next.repsMin > next.repsMax) throw Error('Le ripetizioni minime superano le massime.');
      Object.assign(row, next);
      return {touchPlans: true};
    }
    case 'plan.exercise.remove': {
      const row = d.planExercises.find(e => e.id === p['id']);
      if (!row) return {touchPlans: true};
      if (p['expectedExerciseId'] && row.exerciseId !== p['expectedExerciseId']) throw Error('L’esercizio della scheda è cambiato.');
      d.planExercises = d.planExercises.filter(e => e.id !== row.id);
      return {touchPlans: true};
    }
    case 'workout.log': {
      if (d.workouts.some(w => w.id === rid(item))) return {touchPlans: false};
      const date = isoDate(p['date']);
      if (date > today) throw Error('La seduta è nel futuro.');
      const day = typeof p['dayId'] === 'string' ? d.days.find(x => x.id === p['dayId']) : undefined;
      const plan = day ? d.plans.find(x => x.id === day.planId) : undefined;
      const list = Array.isArray(p['exercises']) ? (p['exercises'] as Record<string, unknown>[]) : [];
      if (!list.length || list.length > 20) throw Error('Seduta senza esercizi.');
      const minutes = p['durationMinutes'] === undefined || p['durationMinutes'] === null ? 0 : finite(p['durationMinutes'], 1, 600, 'Durata', true);
      const workout: WorkoutLog = {
        id: rid(item), userId: d.profiles[0]!.id, planId: plan?.id || '', dayId: day?.id || '', planName: plan?.name || 'Atlas', dayName: day?.name || text(p['dayName'], 80) || 'Seduta registrata da Atlas',
        date, startedAt: date + 'T12:00:00.000Z', endedAt: date + 'T12:00:00.000Z', duration: minutes * 60, notes: text(p['notes'], 1000), status: 'completed',
      };
      if (!minutes) workout.durationUnknown = true;
      const exercises: WorkoutLogExercise[] = [], sets: WorkoutLogSet[] = [];
      list.forEach((entry, index) => {
        const exercise = d.exercises.find(x => x.id === entry['exerciseId']);
        if (!exercise) throw Error('Esercizio non trovato nel catalogo.');
        const id = rid(item, '-e' + index);
        exercises.push({id, workoutId: workout.id, exerciseId: exercise.id, name: exercise.name, loadMode: exercise.loadMode || 'external', order: index, rest: 90, notes: ''});
        const rows = Array.isArray(entry['sets']) ? (entry['sets'] as Record<string, unknown>[]) : [];
        if (!rows.length || rows.length > 15) throw Error('Serie non valide per ' + exercise.name + '.');
        rows.forEach((s, n) => {
          const set: WorkoutLogSet = {id: id + '-s' + n, workoutExerciseId: id, number: n + 1, weight: finite(s['weight'] ?? 0, 0, 1000, 'Carico'), reps: finite(s['reps'], 1, 100, 'Ripetizioni', true), completed: true, kind: 'work'};
          if (s['rpe'] !== undefined && s['rpe'] !== null) set.rpe = finite(s['rpe'], 1, 10, 'RPE');
          sets.push(set);
        });
      });
      d.workouts.push(workout);
      d.workoutExercises.push(...exercises);
      d.sets.push(...sets);
      return {touchPlans: false};
    }
    case 'measurement.add': {
      const date = isoDate(p['date']);
      const existing = d.measurements.find(m => m.date === date);
      const row = {id: existing?.id || rid(item), date, weight: finite(p['weight'], 20, 400, 'Peso')} as DataSet['measurements'][number];
      if (p['waist'] !== undefined && p['waist'] !== null) row.waist = finite(p['waist'], 30, 300, 'Vita');
      else if (existing?.waist !== undefined) row.waist = existing.waist;
      if (p['bodyFat'] !== undefined && p['bodyFat'] !== null) row.bodyFat = finite(p['bodyFat'], 1, 80, 'Grasso corporeo');
      else if (existing?.bodyFat !== undefined) row.bodyFat = existing.bodyFat;
      d.measurements = d.measurements.filter(m => m.date !== date).concat(row);
      return {touchPlans: false};
    }
    default:
      throw Error('Richiesta di Atlas non supportata da questa versione di GymTrack.');
  }
}

@Injectable({providedIn: 'root'})
export class AiInboxService {
  private auth = inject(AuthService);
  private store = inject(Store);
  private running = false;
  private timer?: ReturnType<typeof setInterval>;
  private readonly visible = () => { if (document.visibilityState === 'visible') void this.run(); };

  constructor() {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    document.addEventListener('visibilitychange', this.visible);
    window.addEventListener('online', this.visible);
    this.timer = setInterval(() => { if (document.visibilityState === 'visible') void this.run(); }, 60000);
    setTimeout(() => void this.run(), 4000);
  }

  /** Legge la coda e applica le richieste una alla volta; conferma solo ciò che è stato deciso. */
  async run() {
    if (this.running || navigator.onLine === false || !this.auth.user() || this.auth.offlineMode() || !this.store.ready() || this.store.conflicted()) return;
    this.running = true;
    try {
      const response = await this.auth.request('ai-inbox') as {items?: AiInboxItem[]};
      const items = (response.items || []).filter(item => item && item.v === 1 && typeof item.id === 'string');
      if (!items.length) return;
      const results: AiInboxResult[] = [], applied: string[] = [];
      for (const item of items) {
        let failure = '';
        const ok = await this.store.change(d => { try { applyAiRequest(d, item); } catch (error) { failure = error instanceof Error ? error.message : String(error); throw error; } }, '', item.kind.startsWith('plan.')).catch(() => false);
        // Un errore della richiesta stessa va confermato come rifiutato; uno dell'archivio (non pronto, conflitto) si riprova.
        if (!ok && !failure) {
          if (!this.store.ready() || this.store.conflicted()) break;
          failure = this.store.error() || 'Non compatibile con l’archivio.';
        }
        if (ok) applied.push(item.summary || 'Modifica di Atlas');
        results.push(ok ? {id: item.id, ok: true} : {id: item.id, ok: false, error: failure});
      }
      if (results.length) await this.auth.request('ai-inbox/ack', {results});
      if (applied.length) this.store.message.set(applied.length === 1 ? 'Atlas: ' + applied[0] : 'Atlas ha applicato ' + applied.length + ' modifiche.');
    } catch {
      /* Rete o server non disponibili: la coda resta sul server e si riprova più tardi. */
    } finally {
      this.running = false;
    }
  }
}
