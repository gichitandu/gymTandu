import '@angular/compiler';
import { computed, createEnvironmentInjector, EnvironmentInjector, runInInjectionContext, signal } from '@angular/core';
import { Router } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { HomeComponent } from '../src/app/features/home.component';
import { Store } from '../src/app/services/store';
import { TodayService } from '../src/app/services/today';
import { seed } from '../src/app/core/seed';

/** Home with a synthetic archive: Wednesday 4 November 2026, week from Monday 2 to Sunday 8. */
function withHome(run: (home: HomeComponent, data: ReturnType<typeof signal<ReturnType<typeof seed>>>) => void) {
  const data = signal(seed()), today = signal('2026-11-04');
  const store = {
    data, settings: computed(() => data().settings[0]), profile: () => data().profiles[0],
    completed: computed(() => data().workouts.filter(workout => workout.status === 'completed')),
    nextDay: () => undefined, draft: () => undefined,
  };
  const injector = createEnvironmentInjector([
    {provide: Store, useValue: store}, {provide: TodayService, useValue: {date: today}}, {provide: Router, useValue: {}},
  ], null as unknown as EnvironmentInjector);
  try { run(runInInjectionContext(injector, () => new HomeComponent()), data); }
  finally { injector.destroy(); }
}
function workout(id: string, date: string, startedAt: string, duration: number) {
  return { id, date, status: 'completed' as const, userId: 'local', planId: 'p', dayId: 'd', planName: 'Piano', dayName: 'Seduta', startedAt, duration, notes: '' };
}

describe('«Cronografo» weekly dial', () => {
  it('draws one tick per hour of the week and lights the hours actually trained', () => withHome((home, data) => {
    // Monday 18:00 for 90 minutes → hours 18 and 19 of the first day.
    data.update(value => ({...value, workouts: [workout('mon', '2026-11-02', '2026-11-02T18:00:00', 90)]}));
    const dial = home.dial();
    expect(dial.ticks).toHaveLength(168);
    expect(dial.labels.map(label => label.text)).toEqual(['L', 'M', 'M', 'G', 'V', 'S', 'D']);
    expect(dial.labels.filter(label => label.now)).toHaveLength(1);
    expect(dial.labels[2].now).toBe(true);
    expect(dial.ticks[18].cls).toBe('tr');
    expect(dial.ticks[19].cls).toBe('tr');
    expect(dial.ticks[20].cls).not.toBe('tr');
    // Each new day starts with a longer tick, unless that hour was trained.
    expect([0, 24, 48, 72, 96, 120, 144].every(i => dial.ticks[i].cls === 'day')).toBe(true);
    // The needle sits on today (Wednesday): between 48 and 72 hours of 168.
    expect(dial.angle).toBeGreaterThanOrEqual(48 / 168 * 360);
    expect(dial.angle).toBeLessThan(72 / 168 * 360);
  }));
  it('ignores workouts outside the current week', () => withHome((home, data) => {
    data.update(value => ({...value, workouts: [workout('old', '2026-11-01', '2026-11-01T18:00:00', 60), workout('next', '2026-11-09', '2026-11-09T18:00:00', 60)]}));
    expect(home.dial().ticks.some(tick => tick.cls === 'tr')).toBe(false);
  }));
  it('never shows an unexplained number in the centre', () => withHome((home, data) => {
    data.update(value => ({...value, workouts: [workout('mon', '2026-11-02', '2026-11-02T18:00:00', 60)]}));
    expect(home.dialCenter()).toEqual({label: 'Questa settimana', big: '1', unit: '', name: 'allenamento'});
  }));
  it('shows the time of a scheduled session, or the exercise count with its unit', () => withHome(home => {
    const session = {kind: 'scheduled', title: 'Petto e spalle', date: '2026-11-04', time: '18:30', exerciseCount: 6};
    Object.assign(home, {upcoming: () => session});
    expect(home.dialCenter()).toEqual({label: 'Oggi', big: '18:30', unit: '', name: 'Petto e spalle'});
  }));
  it('labels an ongoing session with its exercises', () => withHome(home => {
    Object.assign(home, {upcoming: () => ({kind: 'draft', title: 'Gambe', exerciseCount: 1})});
    expect(home.dialCenter()).toEqual({label: 'In corso', big: '1', unit: 'esercizio', name: 'Gambe'});
  }));
});
