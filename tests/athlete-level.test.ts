import { describe, expect, it } from 'vitest';
import type { DataSet } from '../src/app/models/domain';
import { computeProgression, formatNumber, levelFor, pointsForLevel, weekKey } from '../src/app/services/athlete-level';

const empty = (): DataSet => ({
  wellnessLogs: [], exercisePreferences: [], workoutUi: [], profiles: [], roles: [], creatineLogs: [],
  plans: [], days: [], planExercises: [], exercises: [], muscleGroups: [], workouts: [],
  workoutExercises: [], sets: [], settings: [], meals: [], scheduledWorkouts: [], measurements: [],
} as unknown as DataSet);

/** Archivio sintetico: una seduta per data, con una serie di lavoro sull'esercizio indicato. */
function archive(sessions: { date: string; exercise?: string; weight: number; reps: number }[], goal = 1, bodyWeight?: number) {
  const data = empty();
  data.settings.push({ id: 'local', goals: { workoutsPerWeek: goal } } as DataSet['settings'][number]);
  data.exercises.push({ id: 'bench', name: 'Panca piana' } as DataSet['exercises'][number], { id: 'squat', name: 'Squat' } as DataSet['exercises'][number]);
  if (bodyWeight) data.measurements.push({ id: 'm', date: '2026-11-01', weight: bodyWeight } as DataSet['measurements'][number]);
  sessions.forEach((session, index) => {
    data.workouts.push({ id: 'w' + index, userId: 'local', planId: 'p', dayId: 'd', planName: 'P', dayName: 'A', date: session.date, startedAt: session.date + 'T10:00:00.000Z', duration: 45, notes: '', status: 'completed' });
    data.workoutExercises.push({ id: 'e' + index, workoutId: 'w' + index, exerciseId: session.exercise ?? 'bench', name: 'x', loadMode: 'external', order: 0, rest: 120, notes: '' } as DataSet['workoutExercises'][number]);
    data.sets.push({ id: 's' + index, workoutExerciseId: 'e' + index, number: 1, weight: session.weight, reps: session.reps, completed: true, kind: 'work' } as DataSet['sets'][number]);
    data.sets.push({ id: 'wu' + index, workoutExerciseId: 'e' + index, number: 0, weight: 999, reps: 10, completed: true, kind: 'warmup' } as DataSet['sets'][number]);
  });
  return data;
}

describe('Livello e rango', () => {
  it('parte da Base, livello 0, senza allenamenti', () => {
    const result = computeProgression(empty(), '2026-12-01');
    expect(result.points).toBe(0);
    expect(result.level).toBe(0);
    expect(result.rank).toBe('Base I');
  });

  it('settimana da lunedì e formula del livello trasparente', () => {
    expect(weekKey('2026-12-01')).toBe('2026-11-30');
    expect(weekKey('2026-11-30')).toBe('2026-11-30');
    expect(levelFor(1263)).toBe(14);
    expect(pointsForLevel(15)).toBe(1440);
    expect(formatNumber(1800)).toBe('1.800');
    expect(formatNumber(1.25, 2)).toBe('1,25');
    expect(formatNumber(2, 2)).toBe('2');
  });

  it('conta i record solo quando una seduta supera il massimale stimato precedente e ignora il riscaldamento', () => {
    const data = archive([
      { date: '2026-11-02', weight: 80, reps: 6 },
      { date: '2026-11-09', weight: 82.5, reps: 6 },
      { date: '2026-11-16', weight: 80, reps: 6 },
      { date: '2026-11-23', weight: 85, reps: 6 },
    ]);
    const result = computeProgression(data, '2026-11-24');
    expect(result.records).toBe(2);
    expect(result.recent.map((r) => [r.date, r.weight])).toEqual([['2026-11-23', 85], ['2026-11-09', 82.5]]);
    expect(result.parts.records).toBe(30);
    // Volume: solo serie di lavoro completate.
    expect(result.totalKg).toBe((80 + 82.5 + 80 + 85) * 6);
  });

  it('calcola la costanza: settimane a obiettivo e serie consecutiva che non si spezza nella settimana in corso', () => {
    const data = archive([
      { date: '2026-11-02', weight: 50, reps: 5 }, { date: '2026-11-04', weight: 50, reps: 5 },
      { date: '2026-11-09', weight: 50, reps: 5 }, { date: '2026-11-11', weight: 50, reps: 5 },
      { date: '2026-11-16', weight: 50, reps: 5 },
      { date: '2026-11-23', weight: 50, reps: 5 }, { date: '2026-11-25', weight: 50, reps: 5 },
    ], 2);
    const result = computeProgression(data, '2026-12-01');
    expect(result.goalWeeks).toBe(3);
    expect(result.streak).toBe(1);
    expect(result.parts.consistency).toBe(30);
  });

  it('usa il peso corporeo più recente per la forza relativa sui fondamentali', () => {
    const data = archive([{ date: '2026-11-02', weight: 100, reps: 1 }, { date: '2026-11-03', exercise: 'squat', weight: 120, reps: 1 }], 1, 80);
    const result = computeProgression(data, '2026-11-04');
    expect(result.ratios).toEqual({ bench: 1.25, squat: 1.5, deadlift: 0 });
    expect(result.parts.strength).toBe(Math.round(2.75 * 60));
  });

  it('non assegna un rango superiore senza i requisiti minimi, anche con molti punti', () => {
    const sessions = Array.from({ length: 60 }, (_, i) => {
      const d = new Date('2026-01-05T12:00:00'); d.setDate(d.getDate() + i * 7);
      return { date: d.toISOString().slice(0, 10), weight: 60 + i, reps: 5 };
    });
    const result = computeProgression(archive(sessions, 1), '2027-03-01');
    expect(result.points).toBeGreaterThan(900);
    expect(result.rank.startsWith('Avanzato')).toBe(false);
    expect(result.next.missing.some((m) => m.includes('panca'))).toBe(true);
  });

  it('data i traguardi raggiunti e mostra il prossimo con l’avanzamento', () => {
    // 12 sedute settimanali consecutive con carico in crescita: ogni seduta dopo la prima è un record.
    const sessions = Array.from({ length: 12 }, (_, i) => {
      const d = new Date('2026-09-07T12:00:00'); d.setDate(d.getDate() + i * 7);
      return { date: d.toISOString().slice(0, 10), weight: 70 + i * 2.5, reps: 5 };
    });
    const result = computeProgression(archive(sessions, 1, 90), '2026-11-29');
    const byId = new Map(result.milestones.map((m) => [m.id, m]));
    expect(byId.get('sessions-10')).toMatchObject({ achieved: true, date: sessions[9].date });
    expect(byId.get('sessions-25')).toMatchObject({ achieved: false, detail: '12 di 25' });
    expect(byId.get('sessions-25')!.progress).toBeCloseTo(12 / 25);
    expect(byId.get('streak-4')).toMatchObject({ achieved: true, date: sessions[3].date });
    expect(byId.get('streak-12')).toMatchObject({ achieved: true, date: sessions[11].date });
    expect(byId.get('records-1')).toMatchObject({ achieved: true, date: sessions[1].date });
    expect(byId.get('records-10')).toMatchObject({ achieved: true, date: sessions[10].date });
    // Panca a peso corporeo (90 kg): 1RM stimato (Epley) oltre 90 kg dalla quarta seduta (77,5 kg × 5 → 90,4).
    expect(byId.get('lift-bench')).toMatchObject({ achieved: true, date: sessions[3].date });
    // I raggiunti vengono prima, dal più recente; poi i prossimi, dal più vicino.
    const firstLocked = result.milestones.findIndex((m) => !m.achieved);
    expect(result.milestones.slice(0, firstLocked).every((m) => m.achieved)).toBe(true);
    expect(result.milestones[0].date! >= result.milestones[firstLocked - 1].date!).toBe(true);
    expect(result.milestonesTotal).toBe(6 + 6 + 5 + 3);
  });

  it('senza peso corporeo non propone traguardi di forza relativa', () => {
    const result = computeProgression(archive([{ date: '2026-11-02', weight: 100, reps: 5 }]), '2026-11-04');
    expect(result.milestones.some((m) => m.kind === 'lift')).toBe(false);
    expect(result.milestonesTotal).toBe(6 + 6 + 5);
  });
});
