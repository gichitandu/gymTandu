import '@angular/compiler';
import { describe, expect, it } from 'vitest';
import { seed } from '../src/app/core/seed';
import { DataSet, WorkoutLog, WorkoutLogExercise, WorkoutLogSet } from '../src/app/models/domain';
import { chartSeries, epley, exerciseRecords, isComparableUnit, personalRecords, sessionVolume } from '../src/app/services/statistics';
import { buildWorkoutSummary } from '../src/app/services/workout-summary';

// Dati sintetici: nessun archivio reale.
const stamp = (date: string, hour = '17') => `${date}T${hour}:00:00.000Z`;
const workout = (id: string, date: string): WorkoutLog => ({ id, userId: 'local', planId: 'p', dayId: 'd', planName: 'Piano', dayName: 'Seduta', date, startedAt: stamp(date), endedAt: stamp(date, '18'), duration: 60, notes: '', status: 'completed' } as WorkoutLog);
const row = (id: string, workoutId: string, loadUnit?: string): WorkoutLogExercise => ({ id, workoutId, exerciseId: 'exercise-0', name: 'Panca', loadMode: 'external', order: 0, rest: 90, notes: '', ...(loadUnit ? { loadUnit } : {}) });
const set = (id: string, workoutExerciseId: string, weight: number, reps: number): WorkoutLogSet => ({ id, workoutExerciseId, number: 1, weight, reps, completed: true });
function build(unit?: string): DataSet {
  const d = seed();
  d.workouts = [workout('w1', '2026-11-01'), workout('w2', '2026-11-08')];
  d.workoutExercises = [row('r1', 'w1'), row('r2', 'w2', unit)];
  d.sets = [set('s1', 'r1', 80, 5), set('s2', 'r2', 100, 5)];
  return d;
}

describe('unità confrontabile', () => {
  it('esclude le unità da verificare o sconosciute e accetta le altre', () => {
    expect(isComparableUnit(undefined)).toBe(true);
    expect(isComparableUnit('kg')).toBe(true);
    expect(isComparableUnit('kg per manubrio')).toBe(true);
    expect(isComparableUnit('Unità da verificare')).toBe(false);
    expect(isComparableUnit('sconosciuta')).toBe(false);
  });

  it('totale di seduta, grafico per esercizio e volume massimo concordano', () => {
    const d = build('unità da verificare');
    expect(sessionVolume(d, d.workouts[1])).toBe(0);
    expect(chartSeries(d, 'exercise-0', 'p', 0, 'volume').map((p) => p.date)).not.toContain('2026-11-08');
    expect(exerciseRecords(d, 'exercise-0').maxVolume).toBe(400);
  });

  it('con unità note totale, grafico e volume massimo coincidono', () => {
    const d = build();
    expect(sessionVolume(d, d.workouts[1])).toBe(500);
    expect(exerciseRecords(d, 'exercise-0').maxVolume).toBe(500);
    expect(buildWorkoutSummary(d, 'w2').volume).toBe(500);
  });
});

describe('1RM stimato', () => {
  it('una ripetizione vale il carico, otto ripetizioni usano Epley', () => {
    expect(epley(100, 1)).toBe(100);
    expect(epley(80, 8)).toBeCloseTo(101.3333, 3);
  });
});

describe('nuovo record', () => {
  const history = (rows: Partial<WorkoutLogExercise>[], sets: [number, number][]): DataSet => {
    const d = seed();
    d.workouts = sets.map((_, i) => workout('w' + i, `2026-10-${String(i + 1).padStart(2, '0')}`));
    d.workoutExercises = sets.map((_, i) => ({ ...row('r' + i, 'w' + i), ...(rows[i] ?? {}) }));
    d.sets = sets.map(([weight, reps], i) => set('s' + i, 'r' + i, weight, reps));
    return d;
  };

  it('conta il massimale stimato più alto, non il solo carico', () => {
    const d = history([], [[80, 8], [85, 5], [82.5, 8], [90, 3], [80, 10]]);
    expect(personalRecords(d).map((r) => [r.date, r.weight, r.reps])).toEqual([['2026-10-03', 82.5, 8], ['2026-10-05', 80, 10]]);
  });

  it('la prima seduta fa da riferimento e un valore uguale non è un record', () => {
    expect(personalRecords(history([], [[80, 5]]))).toEqual([]);
    expect(personalRecords(history([], [[80, 5], [80, 5]]))).toEqual([]);
  });

  it('non confronta configurazioni macchina diverse', () => {
    const d = history([{}, { machineSetup: { machine: 'Altra panca' } }], [[60, 5], [100, 5]]);
    expect(personalRecords(d)).toEqual([]);
  });

  it('esclude unità da verificare, serie di riscaldamento e carichi non esterni', () => {
    const unverified = history([{}, { loadUnit: 'da verificare' }], [[60, 5], [100, 5]]);
    expect(personalRecords(unverified)).toEqual([]);
    const bodyweight = history([{ loadMode: 'bodyweight' }, { loadMode: 'bodyweight' }], [[0, 6], [0, 9]]);
    expect(personalRecords(bodyweight)).toEqual([]);
    const warmup = history([], [[60, 5], [100, 5]]);
    warmup.sets[1].kind = 'warmup';
    expect(personalRecords(warmup)).toEqual([]);
  });
});

describe('livello atleta e unità', () => {
  it('il dettaglio del prossimo traguardo di forza segue kg o lb', async () => {
    const { computeProgression } = await import('../src/app/services/athlete-level');
    const d = seed();
    d.exercises = [{ id: 'bench', name: 'Panca piana', muscleGroupId: 'm', secondaryMuscleIds: [], description: '', active: true, loadMode: 'external' } as never];
    d.profiles[0] = { ...(d.profiles[0] ?? {}), bodyWeight: 80 } as never;
    d.workouts = [workout('w1', '2026-10-01'), workout('w2', '2026-10-08')];
    d.workoutExercises = [row('r1', 'w1', undefined), row('r2', 'w2', undefined)].map((r) => ({ ...r, exerciseId: 'bench' }));
    d.sets = [set('s1', 'r1', 60, 5), set('s2', 'r2', 62.5, 5)];
    const kg = computeProgression(d, '2026-10-10', 'kg').milestones.find((m) => m.kind === 'lift' && !m.achieved);
    const lb = computeProgression(d, '2026-10-10', 'lb').milestones.find((m) => m.kind === 'lift' && !m.achieved);
    expect(kg?.detail).toMatch(/ kg$/);
    expect(lb?.detail).toMatch(/ lb$/);
    const num = (text?: string) => Number((text ?? '').match(/stimato ([\d.]+)/)?.[1]?.replace('.', ''));
    expect(num(lb?.detail)).toBeGreaterThan(num(kg?.detail) * 2.1);
  });
});
