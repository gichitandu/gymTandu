import { describe, expect, it } from 'vitest';
import { seed } from '../src/app/core/seed';
import { applyAiRequest, AiInboxItem } from '../src/app/services/ai-inbox';
import { validateIntegrity } from '../src/app/services/backup';
import { aiInboxApi } from '../worker/ai-inbox.js';

// Dati sintetici: archivio di esempio dell'app, nessun dato reale.
const item = (kind: string, payload: Record<string, unknown>, id = '11111111-1111-4111-8111-111111111111'): AiInboxItem => ({ v: 1, id, createdAt: '2026-12-04T08:00:00.000Z', kind, payload });

describe('richieste di Atlas applicate sul dispositivo', () => {
  it('aggiunge un pasto valido una sola volta', () => {
    const d = seed();
    applyAiRequest(d, item('meal.add', { date: '2026-12-04', name: 'Yogurt greco', grams: 250, calories: 240, protein: 25, carbs: 10, fat: 10, mealType: 'snack', fromPhoto: true }));
    applyAiRequest(d, item('meal.add', { date: '2026-12-04', name: 'Yogurt greco', grams: 250, calories: 240, protein: 25, carbs: 10, fat: 10 }));
    expect(d.meals.filter(m => m.id.startsWith('atlas-'))).toHaveLength(1);
    expect(d.meals.at(-1)?.source).toBe('photo-suggestion');
    expect(() => validateIntegrity(d)).not.toThrow();
  });

  it('aggiunge, modifica e rimuove esercizi della scheda', () => {
    const d = seed();
    const exercise = d.exercises.find(e => e.active)!;
    d.plans.push({ id: 'plan-t', userId: d.profiles[0]!.id, name: 'Scheda prova', description: '', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', active: !d.plans.some(p => p.active), archived: false });
    d.days.push({ id: 'day-t', planId: 'plan-t', name: 'Petto e schiena', order: 0 });
    const day = d.days.at(-1)!;
    applyAiRequest(d, item('plan.exercise.add', { dayId: day.id, exerciseId: exercise.id, sets: 3, repsMin: 10, repsMax: 12, rest: 90 }));
    const added = d.planExercises.find(e => e.id.startsWith('atlas-'))!;
    expect(added.order).toBeGreaterThanOrEqual(0);
    applyAiRequest(d, item('plan.exercise.update', { id: added.id, expectedExerciseId: exercise.id, patch: { sets: 4, targetWeight: 22.5 } }, '22222222-2222-4222-8222-222222222222'));
    expect(added.sets).toBe(4);
    expect(added.targetWeight).toBe(22.5);
    expect(() => validateIntegrity(d)).not.toThrow();
    expect(() => applyAiRequest(d, item('plan.exercise.update', { id: added.id, patch: { repsMin: 20 } }, '33333333-3333-4333-8333-333333333333'))).toThrow(/ripetizioni/i);
    applyAiRequest(d, item('plan.exercise.remove', { id: added.id, expectedExerciseId: exercise.id }, '44444444-4444-4444-8444-444444444444'));
    expect(d.planExercises.some(e => e.id === added.id)).toBe(false);
  });

  it('registra una seduta passata completa e rifiuta quelle future', () => {
    const d = seed();
    const exercise = d.exercises.find(e => e.active)!;
    applyAiRequest(d, item('workout.log', { date: '2026-12-02', dayName: 'Petto', durationMinutes: 55, exercises: [{ exerciseId: exercise.id, sets: [{ weight: 60, reps: 8 }, { weight: 60, reps: 7, rpe: 9 }] }] }), '2026-12-04');
    const w = d.workouts.find(x => x.id.startsWith('atlas-'))!;
    expect(w.status).toBe('completed');
    expect(d.sets.filter(s => s.workoutExerciseId.startsWith(w.id))).toHaveLength(2);
    expect(() => validateIntegrity(d)).not.toThrow();
    expect(() => applyAiRequest(d, item('workout.log', { date: '2026-12-09', exercises: [{ exerciseId: exercise.id, sets: [{ weight: 1, reps: 1 }] }] }, '55555555-5555-4555-8555-555555555555'), '2026-12-04')).toThrow(/futuro/);
  });

  it('salva il peso sostituendo la misura dello stesso giorno', () => {
    const d = seed();
    applyAiRequest(d, item('measurement.add', { date: '2026-12-04', weight: 67.4 }));
    applyAiRequest(d, item('measurement.add', { date: '2026-12-04', weight: 67.8 }, '66666666-6666-4666-8666-666666666666'));
    expect(d.measurements.filter(m => m.date === '2026-12-04').map(m => m.weight)).toEqual([67.8]);
    expect(() => validateIntegrity(d)).not.toThrow();
  });

  it('rifiuta richieste sconosciute', () => {
    expect(() => applyAiRequest(seed(), item('other', {}))).toThrow(/non supportata/);
  });
});

describe('coda Atlas nel Worker', () => {
  const bucket = () => {
    const store = new Map<string, string>();
    return {
      store,
      list: async ({ prefix }: { prefix: string }) => ({ objects: [...store.keys()].filter(k => k.startsWith(prefix)).map(key => ({ key, uploaded: new Date() })) }),
      get: async (k: string) => (store.has(k) ? { text: async () => store.get(k)! } : null),
      put: async (k: string, v: string) => void store.set(k, v),
      delete: async (k: string | string[]) => { for (const key of [k].flat()) store.delete(key); },
    };
  };

  it('elenca solo le richieste del proprio account e conferma gli esiti', async () => {
    const b = bucket(), env = { BUCKET: b };
    const scope = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('account:u1')))].map(x => x.toString(16).padStart(2, '0')).join('');
    const id = '77777777-7777-4777-8777-777777777777';
    b.store.set('ai-inbox/' + scope + '/000000000000001-' + id + '.json', JSON.stringify({ v: 1, id, createdAt: 'x', kind: 'meal.add', payload: {}, summary: 'Pasto' }));
    b.store.set('ai-inbox/altro/000000000000001-' + id + '.json', '{}');
    const list = await (await aiInboxApi(new Request('https://gymtrack.test/api/ai-inbox'), env, { id: 'u1' }, '/api/ai-inbox')).json();
    expect(list.items.map((i: AiInboxItem) => i.id)).toEqual([id]);
    const ack = await (await aiInboxApi(new Request('https://gymtrack.test/api/ai-inbox/ack', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ results: [{ id, ok: true }] }) }), env, { id: 'u1' }, '/api/ai-inbox/ack')).json();
    expect(ack.acknowledged).toBe(1);
    expect([...b.store.keys()].some(k => k.startsWith('ai-inbox/' + scope))).toBe(false);
    expect(JSON.parse(b.store.get('ai-results/' + scope + '/' + id + '.json')!)).toMatchObject({ ok: true, summary: 'Pasto' });
    await expect(aiInboxApi(new Request('https://gymtrack.test/api/ai-inbox'), env, null, '/api/ai-inbox')).rejects.toThrow();
  });
});
