import '@angular/compiler';
import { describe, expect, it } from 'vitest';
import { seed } from '../src/app/core/seed';
import { DataSet, WorkoutLog, WorkoutLogExercise, WorkoutLogSet } from '../src/app/models/domain';
import { chartSeries, epley, exerciseRecords, isComparableUnit, sessionVolume } from '../src/app/services/statistics';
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
