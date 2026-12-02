import '@angular/compiler';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { seed } from '../src/app/core/seed';
import { DataSet, WorkoutLog, WorkoutLogExercise, WorkoutLogSet, localDate, shiftMonths } from '../src/app/models/domain';
import { formatSeconds, remainingSeconds } from '../src/app/services/rest-clock';
import { chartSeries, epley, exerciseRecords, sessionVolume } from '../src/app/services/statistics';
import { Store } from '../src/app/services/store';
import { buildWorkoutSummary } from '../src/app/services/workout-summary';
import { ExerciseReplacementComponent } from '../src/app/shared/exercise-replacement.component';

// Dati sintetici: nessun archivio reale.
const stamp = (date: string, hour = '17') => `${date}T${hour}:00:00.000Z`;
function workout(id: string, date: string, options: Partial<WorkoutLog> = {}): WorkoutLog {
  return { id, userId: 'local', planId: 'p', dayId: 'd', planName: 'Piano', dayName: 'Seduta', date, startedAt: stamp(date), endedAt: stamp(date, '18'), duration: 60, notes: '', status: 'completed', ...options };
}
function row(id: string, workoutId: string, options: Partial<WorkoutLogExercise> = {}): WorkoutLogExercise {
  return { id, workoutId, exerciseId: 'exercise-0', name: 'Panca', loadMode: 'external', order: 0, rest: 90, notes: '', ...options };
}
function set(id: string, workoutExerciseId: string, weight: number, reps: number, options: Partial<WorkoutLogSet> = {}): WorkoutLogSet {
  return { id, workoutExerciseId, number: 1, weight, reps, completed: true, ...options };
}
function data(workouts: WorkoutLog[], rows: WorkoutLogExercise[], sets: WorkoutLogSet[]): DataSet {
  const d = seed();
  d.workouts = workouts;
  d.workoutExercises = rows;
  d.sets = sets;
  return d;
}

describe('formato di carichi e volumi', () => {
  const format = (unit: 'kg' | 'lb') => {
    const store = Object.create(Store.prototype) as Store;
    Object.defineProperty(store, 'settings', { value: () => ({ unit }) });
    return store;
  };
  it('conserva i quarti di disco in kg invece di arrotondarli', () => {
    const kg = format('kg');
    expect(kg.formatWeight(71.25)).toBe('71,25');
    expect(kg.formatWeight(1.25)).toBe('1,25');
    expect(kg.formatWeight(72.5)).toBe('72,5');
    expect(kg.formatWeight(80)).toBe('80');
  });
  it('in libbre resta a un decimale per non mostrare residui della conversione', () => {
    expect(format('lb').formatWeight(71.25)).toBe('157,1');
  });
  it('mostra i volumi come interi in entrambe le unità', () => {
    expect(format('kg').formatVolume(5231.25)).toBe('5231');
    expect(format('kg').formatVolume(56868.75)).toBe('56.869');
    expect(format('lb').formatVolume(100)).toBe('220');
    expect(format('kg').formatVolume(0)).toBe('0');
  });
});

describe('statistiche di base', () => {
  it('epley: una ripetizione è il carico stesso, valori nulli o negativi danno zero', () => {
    expect(epley(100, 1)).toBe(100);
    expect(epley(100, 10)).toBeCloseTo(133.33, 2);
    expect(epley(0, 10)).toBe(0);
    expect(epley(100, 0)).toBe(0);
    expect(epley(-20, 5)).toBe(0);
  });

  it('i record ignorano riscaldamento, serie non confermate e sedute in bozza', () => {
    const d = data(
      [workout('done', '2026-11-02'), workout('open', '2026-11-03', { status: 'draft' })],
      [row('r1', 'done'), row('r2', 'open')],
      [set('s1', 'r1', 60, 8), set('warm', 'r1', 120, 3, { kind: 'warmup' }), set('todo', 'r1', 200, 5, { completed: false }), set('draft', 'r2', 150, 5)],
    );
    const records = exerciseRecords(d, 'exercise-0');
    expect(records.maxWeight).toBe(60);
    expect(records.maxReps).toBe(8);
    expect(records.maxVolume).toBe(480);
    expect(records.estimated1RM).toBeCloseTo(76, 5);
  });

  it('il volume di seduta esclude le unità di carico da verificare', () => {
    const d = data(
      [workout('w', '2026-11-02')],
      [row('known', 'w'), row('unknown', 'w', { loadUnit: 'Da verificare' }), row('body', 'w', { loadMode: 'bodyweight' })],
      [set('a', 'known', 50, 10), set('b', 'unknown', 999, 10), set('c', 'body', 70, 10)],
    );
    expect(sessionVolume(d, d.workouts[0])).toBe(500);
  });
});

describe('periodo dei grafici a fine mese', () => {
  it('shiftMonths limita il giorno all’ultimo del mese di arrivo e non modifica la data originale', () => {
    const at = (value: string) => new Date(value + 'T12:00:00');
    const source = at('2026-03-31');
    expect(localDate(shiftMonths(source, -1))).toBe('2026-02-28');
    expect(localDate(source)).toBe('2026-03-31');
    expect(localDate(shiftMonths(at('2028-03-31'), -1))).toBe('2028-02-29');
    expect(localDate(shiftMonths(at('2026-01-31'), 1))).toBe('2026-02-28');
    expect(localDate(shiftMonths(at('2026-01-15'), -2))).toBe('2025-11-15');
    expect(localDate(shiftMonths(at('2026-12-31'), 12))).toBe('2027-12-31');
  });
  const d = () => data(
    [workout('feb', '2026-02-27'), workout('mar1', '2026-03-01'), workout('mar2', '2026-03-02'), workout('mar31', '2026-03-31')],
    [row('a', 'feb'), row('b', 'mar1'), row('c', 'mar2'), row('e', 'mar31')],
    [set('1', 'a', 40, 5), set('2', 'b', 50, 5), set('3', 'c', 55, 5), set('4', 'e', 60, 5)],
  );
  it('«ultimo mese» dal 31 marzo comprende l’inizio di marzo e non sfora oltre fine febbraio', () => {
    const dates = chartSeries(d(), 'exercise-0', '', 1, 'weight', undefined, { today: '2026-03-31' }).map(point => point.date);
    expect(dates).toEqual(['2026-03-01', '2026-03-02', '2026-03-31']);
  });
  it('tre mesi dal 31 maggio partono dall’ultimo giorno di febbraio', () => {
    const dates = chartSeries(d(), 'exercise-0', '', 3, 'weight', undefined, { today: '2026-05-31' }).map(point => point.date);
    expect(dates).toEqual(['2026-03-01', '2026-03-02', '2026-03-31']);
  });
  it('un mese dal 15 marzo resta il 15 febbraio', () => {
    const dates = chartSeries(d(), 'exercise-0', '', 1, 'weight', undefined, { today: '2026-03-15' }).map(point => point.date);
    expect(dates).toEqual(['2026-02-27', '2026-03-01', '2026-03-02']);
  });
});

describe('riepilogo della seduta', () => {
  it('confronta con l’ultima seduta, segnala il miglioramento sul migliore storico e conta le serie aperte', () => {
    const d = data(
      [workout('best', '2026-10-01'), workout('last', '2026-10-20'), workout('now', '2026-11-02')],
      [row('r-best', 'best'), row('r-last', 'last'), row('r-now', 'now')],
      [
        set('b1', 'r-best', 80, 5),
        set('l1', 'r-last', 70, 8),
        set('n0', 'r-now', 40, 10, { kind: 'warmup' }),
        set('n1', 'r-now', 82.5, 5),
        set('n2', 'r-now', 82.5, 4, { completed: false }),
      ],
    );
    const summary = buildWorkoutSummary(d, 'now');
    expect(summary.completed).toBe(1);
    expect(summary.warmups).toBe(1);
    expect(summary.pending).toBe(1);
    expect(summary.volume).toBe(412.5);
    expect(summary.reps).toBe(5);
    expect(summary.comparisons).toEqual([{ name: 'Panca', before: 70, after: 82.5, kind: 'load', date: '2026-10-20' }]);
    // Record = massimale stimato (Epley): 80×5 → 93,33; 82,5×5 → 96,25.
    expect(summary.improvements).toHaveLength(1);
    expect(summary.improvements[0]).toMatchObject({ name: 'Panca', kind: 'e1rm' });
    expect(summary.improvements[0].before).toBeCloseTo(93.333, 3);
    expect(summary.improvements[0].after).toBeCloseTo(96.25, 3);
  });
  it('non confronta macchine diverse né sedute successive', () => {
    const d = data(
      [workout('later', '2026-12-01'), workout('other', '2026-10-01'), workout('now', '2026-11-02')],
      [row('r-later', 'later'), row('r-other', 'other', { machineSetup: { machine: 'Altra panca' } }), row('r-now', 'now')],
      [set('x', 'r-later', 100, 5), set('y', 'r-other', 20, 5), set('z', 'r-now', 60, 5)],
    );
    const summary = buildWorkoutSummary(d, 'now');
    expect(summary.comparisons).toEqual([]);
    expect(summary.improvements).toEqual([]);
  });
  it('a corpo libero confronta le ripetizioni e non calcola un volume', () => {
    const d = data(
      [workout('old', '2026-10-01'), workout('now', '2026-11-02')],
      [row('r-old', 'old', { loadMode: 'bodyweight', exerciseId: 'pull' }), row('r-now', 'now', { loadMode: 'bodyweight', exerciseId: 'pull', name: 'Trazioni' })],
      [set('o', 'r-old', 0, 6), set('n', 'r-now', 0, 9)],
    );
    const summary = buildWorkoutSummary(d, 'now');
    expect(summary.volumeKnown).toBe(false);
    expect(summary.improvements).toEqual([{ name: 'Trazioni', before: 6, after: 9, kind: 'reps' }]);
  });
  it('senza durata registrata non inventa minuti', () => {
    const d = data([workout('now', '2026-11-02', { duration: 0 })], [], []);
    expect(buildWorkoutSummary(d, 'now').duration).toBeNull();
  });
});

describe('timer di recupero', () => {
  it('arrotonda per eccesso i secondi residui e non scende sotto zero', () => {
    expect(remainingSeconds(10_000, 8_500)).toBe(2);
    expect(remainingSeconds(10_000, 10_000)).toBe(0);
    expect(remainingSeconds(10_000, 20_000)).toBe(0);
  });
  it('formatta minuti e secondi anche oltre l’ora e con valori non validi', () => {
    expect(formatSeconds(90)).toBe('01:30');
    expect(formatSeconds(3725)).toBe('62:05');
    expect(formatSeconds(59.9)).toBe('00:59');
    expect(formatSeconds(-5)).toBe('00:00');
  });
});

describe('riepilogo: valutazione del coach', () => {
  it('il pallino dell’esito resta tondo e non si allarga come il testo', () => {
    const css = readFileSync('src/app/features/workout-summary.component.css', 'utf8');
    const grow = css.split('\n').find(line => line.startsWith('.summary-row > span:not('));
    expect(grow).toContain(':not(.review-dot)');
    expect(css).toMatch(/\.review-dot \{[^}]*flex: none;[^}]*width: 28px; height: 28px;/);
  });
});

describe('sostituzione esercizio: riepilogo', () => {
  const summary = (dayIds: string[]) => {
    const component = Object.create(ExerciseReplacementComponent.prototype) as ExerciseReplacementComponent;
    Object.defineProperty(component, 'targets', { value: () => dayIds.map((dayId, index) => ({ id: 'pe-' + index, dayId })) });
    return component.targetSummary();
  };
  it('usa il singolare per una sola occorrenza e un solo allenamento', () => {
    expect(summary(['d1'])).toBe('1 occorrenza in 1 allenamento del piano.');
    expect(summary(['d1', 'd1'])).toBe('2 occorrenze in 1 allenamento del piano.');
    expect(summary(['d1', 'd2', 'd3'])).toBe('3 occorrenze in 3 allenamenti del piano.');
  });
});
