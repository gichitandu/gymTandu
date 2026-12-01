import { DataSet, localDate } from '../models/domain';
import { epley, sessionVolume } from './statistics';

/**
 * Livello e rango: derivano solo da allenamenti già registrati e si ricalcolano
 * sull'intero storico a ogni lettura. Non c'è nulla da salvare: i dati di partenza
 * sono già nell'archivio sincronizzato, quindi ogni dispositivo ottiene lo stesso risultato.
 */
export const PROGRESSION_RULES = {
  pointsPerGoalWeek: 10,
  kgPerVolumePoint: 2000,
  pointsPerRecord: 15,
  pointsPerBodyweightMultiple: 60,
  levelDivisor: 6.4,
} as const;

export interface RankDefinition { name: string; points: number; streak: number; bench?: number; squat?: number; deadlift?: number; requirement: string; }
export const RANKS: RankDefinition[] = [
  { name: 'Base', points: 0, streak: 0, requirement: 'Primo allenamento' },
  { name: 'Regolare', points: 300, streak: 4, requirement: '4 settimane di fila a obiettivo' },
  { name: 'Avanzato', points: 900, streak: 8, bench: 1, requirement: '8 settimane di fila, panca ≥ 1 × peso' },
  { name: 'Esperto', points: 1800, streak: 12, bench: 1.25, squat: 1.75, deadlift: 2, requirement: '12 di fila, panca 1,25 ×, squat 1,75 ×, stacco 2 ×' },
  { name: 'Élite', points: 3000, streak: 16, bench: 1.5, squat: 2, deadlift: 2.5, requirement: '16 di fila, panca 1,5 ×, squat 2 ×, stacco 2,5 ×' },
];
const GRADES = ['I', 'II', 'III'];

export type MilestoneKind = 'sessions' | 'streak' | 'records' | 'lift';
/** Traguardo calcolato dallo storico: raggiunto (con la data) oppure il prossimo, con l'avanzamento. */
export interface Milestone { id: string; kind: MilestoneKind; title: string; detail: string; achieved: boolean; date?: string; progress: number; }
export const MILESTONE_STEPS = { sessions: [10, 25, 50, 100, 250, 500], streak: [4, 8, 12, 16, 26, 52], records: [1, 10, 25, 50, 100] } as const;
const LIFT_GOALS = [
  { lift: 'bench', multiple: 1, title: 'Panca a peso corporeo' },
  { lift: 'squat', multiple: 1.5, title: 'Squat 1,5 × peso corporeo' },
  { lift: 'deadlift', multiple: 2, title: 'Stacco 2 × peso corporeo' },
] as const;

export interface Progression {
  points: number;
  parts: { consistency: number; volume: number; records: number; strength: number };
  goalWeeks: number;
  streak: number;
  totalKg: number;
  records: number;
  bodyWeight?: number;
  ratios: { bench: number; squat: number; deadlift: number };
  level: number;
  nextLevelPoints: number;
  rank: string;
  rankIndex: number;
  grade: number;
  /** Prossimo traguardo di rango o di grado e quanto manca. */
  next: { name: string; points: number; missing: string[] };
  progress: number;
  /** Ultimi record personali, dal più recente. */
  recent: { exerciseId: string; name: string; date: string; weight: number; reps: number; estimated: number }[];
  /** Settimane a obiettivo nelle ultime 12 (dalla più vecchia alla corrente). */
  lastWeeks: boolean[];
  /** Traguardi raggiunti (dal più recente) e prossimi (dal più vicino). */
  milestones: Milestone[];
  milestonesTotal: number;
}

/** Lunedì della settimana di una data locale AAAA-MM-GG. */
export function weekKey(date: string): string {
  const d = new Date(date + 'T12:00:00');
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return localDate(d);
}

const LIFTS: Record<'bench' | 'squat' | 'deadlift', RegExp> = {
  bench: /^panca piana( con bilanciere)?$/i,
  squat: /^(back )?squat( con bilanciere)?$/i,
  deadlift: /^stacco da terra( con bilanciere)?$/i,
};

/** Numeri all'italiana con separatore delle migliaia anche a quattro cifre (1.800). */
export function formatNumber(value: number, decimals = 0): string {
  const [int, frac] = Math.abs(value).toFixed(decimals).split('.');
  return (value < 0 ? '−' : '') + int.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (frac && Number(frac) ? ',' + frac.replace(/0+$/, '') : '');
}

export const levelFor = (points: number) => Math.floor(Math.sqrt(Math.max(0, points) / PROGRESSION_RULES.levelDivisor));
export const pointsForLevel = (level: number) => Math.ceil(PROGRESSION_RULES.levelDivisor * level * level);

export function computeProgression(data: DataSet, today = localDate()): Progression {
  const goal = data.settings[0]?.goals?.workoutsPerWeek ?? 3;
  const workouts = data.workouts.filter((w) => w.status === 'completed' && w.date <= today).sort((a, b) => a.date.localeCompare(b.date) || a.startedAt.localeCompare(b.startedAt));
  // Costanza: settimane con l'obiettivo raggiunto e serie consecutiva più recente.
  const perWeek = new Map<string, number>();
  for (const w of workouts) perWeek.set(weekKey(w.date), (perWeek.get(weekKey(w.date)) ?? 0) + 1);
  const goalWeeks = [...perWeek.values()].filter((count) => count >= goal).length;
  let streak = 0;
  const cursor = new Date(weekKey(today) + 'T12:00:00');
  // La settimana in corso conta solo se l'obiettivo è già raggiunto; altrimenti non interrompe la serie.
  if ((perWeek.get(localDate(cursor)) ?? 0) >= goal) streak++;
  cursor.setDate(cursor.getDate() - 7);
  while ((perWeek.get(localDate(cursor)) ?? 0) >= goal) { streak++; cursor.setDate(cursor.getDate() - 7); }
  // Volume complessivo, con la stessa definizione delle statistiche.
  const totalKg = workouts.reduce((sum, w) => sum + sessionVolume(data, w), 0);
  // Record: ogni seduta che supera il massimale stimato precedente di un esercizio (la prima fa da riferimento).
  const exercises = new Map(data.workoutExercises.map((e) => [e.id, e]));
  const setsByExercise = new Map<string, typeof data.sets>();
  for (const set of data.sets) if (set.completed && set.kind !== 'warmup') (setsByExercise.get(set.workoutExerciseId) ?? setsByExercise.set(set.workoutExerciseId, []).get(set.workoutExerciseId)!).push(set);
  const byWorkout = new Map<string, typeof data.workoutExercises>();
  for (const e of exercises.values()) if (e.loadMode === 'external') (byWorkout.get(e.workoutId) ?? byWorkout.set(e.workoutId, []).get(e.workoutId)!).push(e);
  const latestMeasure = [...data.measurements].sort((a, b) => b.date.localeCompare(a.date))[0]?.weight;
  const latestWorkout = [...workouts].reverse().find((w) => w.bodyWeight)?.bodyWeight;
  const bodyWeight = latestMeasure || latestWorkout || data.profiles[0]?.bodyWeight || undefined;
  const liftOf = new Map<string, keyof typeof LIFTS>();
  for (const e of data.exercises) for (const lift of Object.keys(LIFTS) as (keyof typeof LIFTS)[]) if (LIFTS[lift].test(e.name.trim())) liftOf.set(e.id, lift);
  const liftBest: Record<keyof typeof LIFTS, number> = { bench: 0, squat: 0, deadlift: 0 };
  const liftDate: Partial<Record<keyof typeof LIFTS, string>> = {};
  const recordDates: string[] = [];
  const best = new Map<string, number>();
  let records = 0;
  const recent: Progression['recent'] = [];
  const names = new Map(data.exercises.map((e) => [e.id, e.name]));
  for (const w of workouts) {
    const seen = new Map<string, { top: number; weight: number; reps: number }>();
    for (const e of byWorkout.get(w.id) ?? []) {
      for (const s of setsByExercise.get(e.id) ?? []) {
        const top = epley(s.weight, s.reps);
        if (top > (seen.get(e.exerciseId)?.top ?? 0)) seen.set(e.exerciseId, { top, weight: s.weight, reps: s.reps });
      }
    }
    for (const [id, set] of seen) {
      const previous = best.get(id);
      if (previous !== undefined && set.top > previous + 0.01) {
        records++;
        recordDates.push(w.date);
        recent.unshift({ exerciseId: id, name: names.get(id) ?? 'Esercizio', date: w.date, weight: set.weight, reps: set.reps, estimated: set.top });
      }
      if (previous === undefined || set.top > previous) best.set(id, set.top);
      const lift = liftOf.get(id);
      if (lift && set.top > liftBest[lift]) {
        liftBest[lift] = set.top;
        const goal = LIFT_GOALS.find((item) => item.lift === lift)!;
        if (bodyWeight && !liftDate[lift] && set.top >= goal.multiple * bodyWeight) liftDate[lift] = w.date;
      }
    }
  }
  const lastWeeks = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(weekKey(today) + 'T12:00:00');
    d.setDate(d.getDate() - (11 - i) * 7);
    return (perWeek.get(localDate(d)) ?? 0) >= goal;
  });
  // Forza relativa sui fondamentali.
  const ratio = (lift: keyof typeof LIFTS) => {
    if (!bodyWeight) return 0;
    const ids = data.exercises.filter((e) => LIFTS[lift].test(e.name.trim())).map((e) => e.id);
    const top = Math.max(0, ...ids.map((id) => best.get(id) ?? 0));
    return Math.round((top / bodyWeight) * 100) / 100;
  };
  const ratios = { bench: ratio('bench'), squat: ratio('squat'), deadlift: ratio('deadlift') };
  const parts = {
    consistency: goalWeeks * PROGRESSION_RULES.pointsPerGoalWeek,
    volume: Math.floor(totalKg / PROGRESSION_RULES.kgPerVolumePoint),
    records: records * PROGRESSION_RULES.pointsPerRecord,
    strength: Math.round((ratios.bench + ratios.squat + ratios.deadlift) * PROGRESSION_RULES.pointsPerBodyweightMultiple),
  };
  const points = parts.consistency + parts.volume + parts.records + parts.strength;
  // Rango: servono i punti e i requisiti minimi; i gradi dividono in tre i punti fino al rango successivo.
  const meets = (rank: RankDefinition) => points >= rank.points && streak >= rank.streak && ratios.bench >= (rank.bench ?? 0) && ratios.squat >= (rank.squat ?? 0) && ratios.deadlift >= (rank.deadlift ?? 0);
  let rankIndex = 0;
  while (rankIndex < RANKS.length - 1 && meets(RANKS[rankIndex + 1])) rankIndex++;
  if (!workouts.length) rankIndex = 0;
  const rank = RANKS[rankIndex], upper = RANKS[rankIndex + 1];
  const span = (upper?.points ?? rank.points * 1.5 + 1000) - rank.points, step = span / 3;
  const grade = Math.min(2, Math.max(0, Math.floor((points - rank.points) / step)));
  let next: Progression['next'];
  if (grade < 2 || !upper) {
    const target = Math.round(rank.points + step * Math.min(3, grade + 1));
    next = { name: grade < 2 ? `${rank.name} ${GRADES[grade + 1]}` : `${rank.name} oltre III`, points: target, missing: points < target ? [`${formatNumber(target - points)} punti`] : [] };
  } else {
    const missing: string[] = [];
    if (points < upper.points) missing.push(`${formatNumber(upper.points - points)} punti`);
    if (streak < upper.streak) missing.push(`${upper.streak - streak} settimane di fila`);
    for (const [key, label] of [['bench', 'panca'], ['squat', 'squat'], ['deadlift', 'stacco']] as const) {
      const need = upper[key];
      if (need && ratios[key] < need) missing.push(`${label} a ${formatNumber(need, 2)} × peso`);
    }
    next = { name: `${upper.name} I`, points: upper.points, missing };
  }
  const from = rank.points + step * grade, progress = Math.max(0, Math.min(1, (points - from) / Math.max(1, next.points - from)));
  const level = levelFor(points);
  return {
    points, parts, goalWeeks, streak, totalKg, records, bodyWeight, ratios, level, nextLevelPoints: pointsForLevel(level + 1),
    rank: `${rank.name} ${GRADES[grade]}`, rankIndex, grade, next, progress, recent: recent.slice(0, 6), lastWeeks,
    ...milestonesFor({ workouts, perWeek, goal, today, streak, recordDates, bodyWeight, liftBest, liftDate }),
  };
}

/** Traguardi dallo storico: per ogni famiglia quelli raggiunti, con la data, e il prossimo con l'avanzamento. */
function milestonesFor(input: {
  workouts: DataSet['workouts']; perWeek: Map<string, number>; goal: number; today: string; streak: number;
  recordDates: string[]; bodyWeight?: number; liftBest: Record<keyof typeof LIFTS, number>; liftDate: Partial<Record<keyof typeof LIFTS, string>>;
}): { milestones: Milestone[]; milestonesTotal: number } {
  const { workouts, perWeek, goal, today, streak, recordDates, bodyWeight, liftBest, liftDate } = input;
  const done: Milestone[] = [], next: Milestone[] = [];
  const ladder = (kind: MilestoneKind, steps: readonly number[], value: number, dateAt: (step: number) => string | undefined, title: (step: number) => string, detail: (step: number) => string) => {
    for (const step of steps) {
      if (value >= step) done.push({ id: `${kind}-${step}`, kind, title: title(step), detail: '', achieved: true, date: dateAt(step), progress: 1 });
      else { next.push({ id: `${kind}-${step}`, kind, title: title(step), detail: detail(step), achieved: false, progress: value / step }); break; }
    }
  };
  // Sedute completate: la data è quella dell'n-esima seduta.
  ladder('sessions', MILESTONE_STEPS.sessions, workouts.length, (n) => workouts[n - 1]?.date, (n) => `${formatNumber(n)} sedute`, (n) => `${workouts.length} di ${formatNumber(n)}`);
  // Settimane consecutive a obiettivo: la serie più lunga dello storico, datata quando ha toccato la soglia.
  const reached = new Map<number, string>();
  let run = 0, longest = 0;
  if (workouts.length) {
    const lastDate = new Map<string, string>();
    for (const w of workouts) lastDate.set(weekKey(w.date), w.date);
    const cursor = new Date(weekKey(workouts[0].date) + 'T12:00:00'), end = weekKey(today);
    while (localDate(cursor) <= end) {
      const key = localDate(cursor), hit = (perWeek.get(key) ?? 0) >= goal;
      if (hit) {
        run++;
        longest = Math.max(longest, run);
        for (const step of MILESTONE_STEPS.streak) if (run === step && !reached.has(step)) reached.set(step, lastDate.get(key) ?? key);
      } else if (key !== end) run = 0;
      cursor.setDate(cursor.getDate() + 7);
    }
  }
  ladder('streak', MILESTONE_STEPS.streak, longest, (n) => reached.get(n), (n) => `${n} settimane costanti`, (n) => `${streak} di ${n} di fila`);
  ladder('records', MILESTONE_STEPS.records, recordDates.length, (n) => recordDates[n - 1], (n) => n === 1 ? 'Primo record personale' : `${n} record personali`, (n) => `${recordDates.length} di ${n}`);
  let total = MILESTONE_STEPS.sessions.length + MILESTONE_STEPS.streak.length + MILESTONE_STEPS.records.length;
  if (bodyWeight) {
    total += LIFT_GOALS.length;
    for (const goalLift of LIFT_GOALS) {
      const target = goalLift.multiple * bodyWeight, value = liftBest[goalLift.lift];
      const id = `lift-${goalLift.lift}`;
      if (liftDate[goalLift.lift]) done.push({ id, kind: 'lift', title: goalLift.title, detail: '', achieved: true, date: liftDate[goalLift.lift], progress: 1 });
      else if (value > 0) next.push({ id, kind: 'lift', title: goalLift.title, detail: `1RM stimato ${formatNumber(Math.round(value))} di ${formatNumber(Math.round(target))} kg`, achieved: false, progress: Math.min(0.99, value / target) });
    }
  }
  done.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  next.sort((a, b) => b.progress - a.progress);
  return { milestones: [...done, ...next], milestonesTotal: total };
}
