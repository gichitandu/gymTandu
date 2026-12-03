import { describe, expect, it } from 'vitest';
import { seed } from '../src/app/core/seed';
import type { DataSet, WorkoutLog, WorkoutLogExercise, WorkoutLogSet } from '../src/app/models/domain';
import { PLANETS, adaptQuality, initialQuality, qualitySettings, sceneData, universeData, universeLayout } from '../src/app/coach-ui/universe-model';

// Dati sintetici: mercoledì 2 dicembre 2026, ore 18.
const NOW = new Date(2026, 11, 2, 18, 0, 0);
const at = (date: string, h = 17) => new Date(`${date}T${String(h).padStart(2, '0')}:00:00`).toISOString();
function workout(id: string, date: string, status: WorkoutLog['status'] = 'completed'): WorkoutLog { return { id, userId: 'local', planId: 'p', dayId: 'd1', planName: 'Scheda prova', dayName: 'Spinta', date, startedAt: at(date, 16), endedAt: at(date, 17), duration: 60, notes: '', status }; }
function row(id: string, workoutId: string, exerciseId: string): WorkoutLogExercise { return { id, workoutId, exerciseId, name: 'Esercizio', loadMode: 'external', order: 0, rest: 90, notes: '' } as WorkoutLogExercise; }
function set(id: string, rowId: string, o: Partial<WorkoutLogSet> = {}): WorkoutLogSet { return { id, workoutExerciseId: rowId, number: 1, weight: 60, reps: 8, completed: true, ...o }; }
function data(): DataSet {
  const d = seed();
  const chest = d.exercises.find((e) => e.muscleGroupId === 'muscle-0')!;
  d.plans = [{ id: 'p', userId: 'local', name: 'Scheda prova', description: '', createdAt: at('2026-11-01'), updatedAt: at('2026-11-01'), active: true, archived: false }];
  d.days = [{ id: 'd1', planId: 'p', name: 'Spinta', order: 0 }, { id: 'd2', planId: 'p', name: 'Trazione', order: 1 }];
  d.planExercises = [{ id: 'pe1', dayId: 'd1', exerciseId: chest.id, sets: 3, repsMin: 6, repsMax: 8, targetWeight: 70, rest: 120, notes: '', order: 0 } as DataSet['planExercises'][number]];
  d.workouts = [workout('old', '2026-10-28'), workout('w1', '2026-11-30'), workout('w2', '2026-12-02'), workout('live', '2026-12-02', 'draft')];
  d.workoutExercises = [row('r0', 'old', chest.id), row('r1', 'w1', chest.id), row('r2', 'w2', chest.id), row('rl', 'live', chest.id)];
  d.sets = [set('s0', 'r0', { weight: 50 }), set('s1', 'r1'), set('s2', 'r2', { weight: 65, rpe: 9 }), set('s3', 'r2', { kind: 'warmup', weight: 200 }), set('l1', 'rl'), set('l2', 'rl', { completed: false })];
  d.meals = [{ id: 'm1', date: '2026-12-02', name: 'Pranzo', grams: 400, calories: 700, protein: 40, carbs: 80, fat: 20, notes: '' }];
  d.settings[0] = { ...d.settings[0], goals: { calories: 2800, protein: 160, workoutsPerWeek: 4 } };
  d.wellnessLogs = [{ id: 'wl', date: '2026-12-02', sleepMinutes: 450, soreness: {}, notes: '' }];
  return d;
}

describe('Coach 3D: mappatura dati → corpi', () => {
  it('usa solo dati reali dell’archivio', () => {
    const u = universeData(data(), NOW);
    expect(u.forza.planName).toBe('Scheda prova');
    expect(u.forza.days.map((d) => d.name)).toEqual(['Spinta', 'Trazione']);
    expect(u.forza.days[0].exercises[0]).toMatchObject({ sets: 3, reps: '6–8', weight: 70 });
    expect(u.sessione).toMatchObject({ week: 2, goal: 4, draft: { dayName: 'Spinta', done: 1, total: 2 } });
    expect(u.sessione.last?.id).toBe('w2');
    // 9 settimane; l'ultima contiene w1 (30/11) e w2 (2/12), il riscaldamento non conta.
    expect(u.progressi.weeks).toHaveLength(9);
    expect(u.progressi.weeks.at(-1)!.volume).toBe(60 * 8 + 65 * 8);
    expect(u.progressi.records.map((r) => r.weight)).toEqual([65, 60]);
    expect(u.nutrizione.totals.calories).toBe(700);
    expect(u.recupero.sleep).toEqual([{ date: '2026-12-02', hours: 7.5 }]);
  });
  it('zone calde: solo i gruppi lavorati nelle ultime 130 ore, con decadimento', () => {
    const u = universeData(data(), NOW);
    expect(u.recupero.hot).toHaveLength(1);
    expect(u.recupero.hot[0]).toMatchObject({ id: 'muscle-0', zone: 'petto', sets: 2 });
    // RPE 9 un'ora fa (1,25 × e^(-1/40)) + seduta di 49 ore fa (e^(-49/40)) → ×10
    expect(u.recupero.hot[0].load).toBe(Math.round((1.25 * Math.exp(-1 / 40) + Math.exp(-49 / 40)) * 10));
    expect(universeData(data(), new Date(2026, 11, 9, 12)).recupero.hot).toEqual([]);
  });
  it('archivio vuoto: nessun dato inventato', () => {
    const d = seed(); d.plans = []; const u = universeData(d, NOW), v = sceneData(u);
    expect(u.forza.days).toEqual([]); expect(u.sessione.last).toBeNull(); expect(u.progressi.records).toEqual([]);
    expect(v).toMatchObject({ moons: [], comets: 0, sats: [], hot: [], sleep: [], rings: [0, 0, 0], shells: [0, 0, 0, 0] });
  });
  it('valori per la scena tra 0 e 1', () => {
    const v = sceneData(universeData(data(), NOW));
    expect(v.moons).toEqual(['Spinta', 'Trazione']);
    expect(v.rings).toEqual([.5, .5, 0]);
    expect(v.shells[0]).toBeCloseTo(.25); expect(v.shells[1]).toBeCloseTo(.25); expect(v.shells[2]).toBe(0);
    expect(v.comets).toBe(2);
    expect(v.hot[0].zone).toBe('petto'); expect(v.hot[0].load).toBeGreaterThan(0); expect(v.hot[0].load).toBeLessThanOrEqual(1);
  });
});

describe('Coach 3D: layout e qualità', () => {
  it('orizzontale come nel riferimento (PC 1280×760)', () => {
    expect(universeLayout(1280, 760)).toMatchObject({ portrait: false, rs: 1, ps: 1.45, home: [0, 44, 88], focusVO: { x: 220, y: 0 } });
  });
  it('verticale iPhone 14 (390×844): orbite 0,74, pianeti 1,05, camera 0,128,104', () => {
    const l = universeLayout(390, 844);
    expect(l).toMatchObject({ portrait: true, rs: .74, ps: 1.05, home: [0, 128, 104] });
    expect(l.focusVO.y).toBeCloseTo(844 * .28);
    // Riquadro della pagina meno alto dello schermo: camera più vicina, al massimo del 25%;
    // nessun avvicinamento nel riquadro minimo dei telefoni bassi (iPhone SE).
    expect(universeLayout(340, 640).home[2]).toBeCloseTo(104 * (390 / 844) / (340 / 640));
    expect(universeLayout(378, 544).home).toEqual([0, 128 * .75, 104 * .75]);
    expect(universeLayout(308, 400).home).toEqual([0, 128, 104]);
  });
  it('orbite approvate', () => {
    expect(Object.values(PLANETS).map((p) => p.R)).toEqual([15.5, 21.5, 28, 38.5, 47]);
  });
  it('DPR massimo 1,5 su iPhone, 2 su PC; uLow sempre su touch', () => {
    expect(initialQuality(true)).toBe(2); expect(initialQuality(false)).toBe(3);
    expect(qualitySettings(initialQuality(true), 3, true)).toMatchObject({ pixelRatio: 1.5, low: true, shadows: false });
    expect(qualitySettings(initialQuality(false), 2, false)).toMatchObject({ pixelRatio: 2, low: false, shadows: true, bloomScale: .5 });
    expect(qualitySettings(0, 3, false)).toMatchObject({ pixelRatio: .75, sky: false, dustFraction: .5 });
  });
  it('scende di un livello dopo 3 finestre sotto i 40 fps', () => {
    let s = { q: 3, slow: 0 };
    for (let i = 0; i < 2; i++) { const r = adaptQuality(s, 1 / 30); expect(r.changed).toBe(false); s = r; }
    const r = adaptQuality(s, 1 / 30); expect(r).toMatchObject({ q: 2, slow: 0, changed: true });
    expect(adaptQuality({ q: 2, slow: 2 }, 1 / 60)).toMatchObject({ q: 2, slow: 1, changed: false });
    expect(adaptQuality({ q: 0, slow: 5 }, 1 / 20).changed).toBe(false);
  });
});
