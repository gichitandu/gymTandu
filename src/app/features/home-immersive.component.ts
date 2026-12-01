import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconComponent } from '../shared/icon.component';
import { ProfileLinkComponent } from '../shared/profile-link.component';
import { WeekOrbitComponent, type OrbitDay } from '../shared/immersive-objects.component';
import { computeProgression, formatNumber, weekKey, type Milestone } from '../services/athlete-level';
import { CountUpDirective } from '../shared/count-up.directive';
import { localDate } from '../models/domain';
import type { HomeComponent, HomeUpcomingSession } from './home.component';
import { Store } from '../services/store';

const DAY_NAMES = ['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica'];

/**
 * Parte alta della Home nello stile «3D»: seduta con proiettore olografico, orbita della settimana,
 * strumenti e traguardi. Usa solo dati e azioni della Home esistente, non ne cambia il comportamento.
 */
@Component({
  selector: 'gt-home-immersive',
  standalone: true,
  imports: [RouterLink, IconComponent, WeekOrbitComponent, ProfileLinkComponent, CountUpDirective],
  templateUrl: './home-immersive.component.html',
  styleUrl: './home-immersive.component.css',
})
export class HomeImmersiveComponent {
  readonly home = input.required<HomeComponent>();
  readonly s = inject(Store);
  readonly fmt = formatNumber;

  readonly progression = computed(() => computeProgression(this.s.data(), this.home().today));
  readonly progressPct = computed(() => Math.round(this.progression().progress * 100));
  /** Punti guadagnati da lunedì: differenza con il calcolo fermo a domenica scorsa. */
  readonly weekGain = computed(() => {
    const sunday = new Date(weekKey(this.home().today) + 'T12:00:00');
    sunday.setDate(sunday.getDate() - 1);
    return Math.max(0, this.progression().points - computeProgression(this.s.data(), localDate(sunday)).points);
  });

  /** Saluto secondo l'ora, con il nome del profilo. */
  readonly greeting = computed(() => {
    const hour = new Date().getHours(), name = this.home().firstName().trim();
    const hello = hour >= 5 && hour < 13 ? 'Buongiorno' : hour >= 13 && hour < 18 ? 'Buon pomeriggio' : 'Buonasera';
    // «Atleta» è il nome segnaposto del profilo nuovo: non si saluta come se fosse un nome vero.
    if (!name || name.toLocaleLowerCase('it-IT') === 'atleta') return hello;
    return `${hello}, ${name.charAt(0).toLocaleUpperCase('it-IT')}${name.slice(1)}`;
  });

  /** «Martedì 1 dicembre · settimana 2 di 8» (la settimana solo se la scheda ha un programma). */
  readonly dateLine = computed(() => {
    const label = this.home().todayLabel, session = this.home().upcoming();
    const date = label.charAt(0).toLocaleUpperCase('it-IT') + label.slice(1);
    const plan = session ? this.s.data().plans.find((item) => item.id === session.planId) : undefined;
    const week = this.s.data().days.find((day) => day.id === session?.dayId)?.week;
    return { date, week: week ? `settimana ${week}${plan?.program?.weeks ? ' di ' + plan.program.weeks : ''}` : '' };
  });

  /** Riepilogo dall'ultima seduta conclusa: «Lunedì hai chiuso Seduta B con 6.240 kg. Oggi Seduta A.» */
  readonly recap = computed(() => {
    const home = this.home(), last = [...this.s.completed()].sort((a, b) => b.date.localeCompare(a.date) || (b.endedAt ?? '').localeCompare(a.endedAt ?? ''))[0];
    const session = home.upcoming(), today = home.today;
    const next = session && (session.date === today || !session.date) && session.kind !== 'draft' ? ` Oggi ${session.title}.` : session?.kind === 'draft' ? ` ${session.title} è in corso.` : '';
    if (!last) return (home.weekNote() + '.' + next).replace('..', '.');
    const days = Math.round((new Date(today + 'T12:00:00').getTime() - new Date(last.date + 'T12:00:00').getTime()) / 86400000);
    const when = days === 0 ? 'Oggi' : days === 1 ? 'Ieri' : days < 7 ? DAY_NAMES[(new Date(last.date + 'T12:00:00').getDay() + 6) % 7] : `Il ${this.dateShort(last.date)}`;
    const volume = this.workoutVolume(last.id);
    return `${when} hai chiuso ${last.dayName}${volume ? ' con ' + formatNumber(volume) + ' kg' : ''}.${next}`;
  });
  private workoutVolume(workoutId: string) {
    return this.s.workoutExercises(workoutId).filter((row) => row.loadMode === 'external')
      .reduce((sum, row) => sum + this.s.sets(row.id).reduce((total, set) => total + (set.completed && set.kind !== 'warmup' ? (set.weight || 0) * (set.reps || 0) : 0), 0), 0);
  }

  /** Esercizi della prossima seduta con serie, ripetizioni e carico previsti. */
  readonly rows = computed(() => {
    const session = this.home().upcoming();
    if (!session) return [];
    const draft = this.s.draft(), exercises = this.s.data().exercises;
    if (session.kind === 'draft' && draft) {
      return this.s.workoutExercises(draft.id).map((row) => {
        const sets = this.s.sets(row.id).filter((set) => set.kind !== 'warmup');
        const weight = Math.max(0, ...sets.map((set) => set.weight || 0));
        return { exerciseId: row.exerciseId, name: row.name, sets: sets.length, reps: row.repsMin && row.repsMax ? (row.repsMin === row.repsMax ? `${row.repsMin}` : `${row.repsMin}–${row.repsMax}`) : '', weight };
      });
    }
    return this.s.planExercises(session.dayId).map((row) => ({
      exerciseId: row.exerciseId,
      name: exercises.find((exercise) => exercise.id === row.exerciseId)?.name ?? 'Esercizio',
      sets: row.sets,
      reps: row.repsMin === row.repsMax ? `${row.repsMin}` : `${row.repsMin}–${row.repsMax}`,
      weight: row.targetWeight ?? 0,
    }));
  });

  /** Distribuzione del lavoro per gruppo muscolare, in percentuale delle serie. */
  readonly distribution = computed(() => {
    const groups = this.s.data().muscleGroups, exercises = this.s.data().exercises, totals = new Map<string, number>();
    let all = 0;
    for (const row of this.rows()) {
      const groupId = exercises.find((exercise) => exercise.id === row.exerciseId)?.muscleGroupId;
      const name = groups.find((group) => group.id === groupId)?.name ?? 'Altro';
      totals.set(name, (totals.get(name) ?? 0) + row.sets);
      all += row.sets;
    }
    return [...totals].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([name, sets]) => ({ name, pct: all ? Math.round((sets / all) * 100) : 0 }));
  });

  readonly minutes = computed(() => {
    const session = this.home().upcoming();
    if (!session) return 0;
    return session.durationMinutes || Math.max(15, Math.round((session.setCount * 2.75) / 5) * 5);
  });
  readonly heaviest = computed(() => [...this.rows()].sort((a, b) => b.weight - a.weight)[0]);

  /** Giorni della settimana per l'orbita 3D. */
  readonly orbitDays = computed<OrbitDay[]>(() => {
    const home = this.home(), data = this.s.data();
    return home.week.map((day, i) => {
      const info = home.dayInfo(day.date), isToday = day.date === home.today;
      const done = this.s.completed().filter((w) => w.date === day.date);
      const scheduled = data.scheduledWorkouts.find((e) => e.date === day.date && (e.kind ?? 'workout') === 'workout');
      const state = info.state === 'done' ? 'done' : isToday ? 'today' : info.state === 'plan' ? 'plan' : 'rest';
      const detail = done.length ? done.map((w) => w.dayName).join(', ') + ' · fatto' : scheduled ? scheduled.dayName + (isToday ? ' · oggi' : ' · in programma') : info.state === 'rest' ? 'Riposo' : isToday ? 'Nessuna seduta' : 'Libero';
      return { letter: day.label.slice(0, 1), number: home.dayNumber(day.date), state, title: isToday ? 'Oggi' : DAY_NAMES[i], detail };
    });
  });

  /** Serie della settimana: fatte (solo lavoro) e previste in totale. */
  readonly weekSets = computed(() => {
    const home = this.home(), dates = new Set(home.week.map((day) => day.date)), data = this.s.data();
    const done = this.s.completed().filter((w) => dates.has(w.date));
    const ids = new Set(data.workoutExercises.filter((e) => done.some((w) => w.id === e.workoutId)).map((e) => e.id));
    const doneSets = data.sets.filter((set) => ids.has(set.workoutExerciseId) && set.completed && set.kind !== 'warmup').length;
    const pending = data.scheduledWorkouts.filter((e) => dates.has(e.date) && (e.kind ?? 'workout') === 'workout' && !done.some((w) => w.id === e.workoutId));
    const planned = pending.reduce((sum, e) => sum + this.s.planExercises(e.dayId).reduce((total, row) => total + row.sets, 0), 0);
    return { done: doneSets, total: Math.max(doneSets, doneSets + planned) };
  });
  readonly gauge = computed(() => {
    const { done, total } = this.weekSets(), c = 2 * Math.PI * 48, arc = c * 0.75;
    return { arc, c, offset: arc * (1 - (total ? Math.min(1, done / total) : 0)) };
  });

  readonly volume = computed(() => {
    // Si confronta l'ultima settimana conclusa con quella prima: la settimana in corso è parziale.
    const weeks = this.home().volumeWeeks(), current = weeks[6], previous = weeks[5];
    const max = Math.max(1, ...weeks), min = Math.min(...weeks);
    const range = Math.max(1, max - min), x = (i: number) => (i * 300) / 7, y = (v: number) => 58 - ((v - min) / range) * 50;
    const line = weeks.map((v, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1)).join(' ');
    const delta = previous > 0 ? Math.round(((current - previous) / previous) * 1000) / 10 : null;
    return { current, line, area: line + ' L300 64 L0 64Z', delta };
  });

  /** Tre traguardi: i due raggiunti più recenti e il prossimo più vicino (o altri, se mancano). */
  readonly trophies = computed(() => {
    const all = this.progression().milestones, done = all.filter((m) => m.achieved), next = all.filter((m) => !m.achieved);
    const pick = [...done.slice(0, next.length ? 2 : 3), ...next.slice(0, 1)];
    for (const item of [...done, ...next]) if (pick.length < 3 && !pick.includes(item)) pick.push(item);
    return pick.slice(0, 3);
  });
  readonly achievedCount = computed(() => this.progression().milestones.filter((m) => m.achieved).length);
  milestoneIcon(item: Milestone) { return item.kind === 'sessions' ? 'calendar' : item.kind === 'streak' ? 'fire' : item.kind === 'records' ? 'trophy' : 'strength'; }
  pct(value: number) { return Math.round(value * 100); }

  sessionWhen(session: HomeUpcomingSession) { return this.home().tagLabel(session); }
  bars(count: number) { return Array.from({ length: Math.min(8, Math.max(0, count)) }); }
  kg(value: number) { return formatNumber(value, 1); }
  dateShort(date: string) { return new Date(date + 'T12:00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'short' }); }
}
