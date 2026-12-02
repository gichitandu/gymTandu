import { safeRadius } from '../shared/canvas-safe';
import { Component, DestroyRef, ElementRef, Injector, NgZone, afterNextRender, computed, effect, inject, input, untracked, viewChild, viewChildren } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconComponent } from '../shared/icon.component';
import { ProfileLinkComponent } from '../shared/profile-link.component';
import { computeProgression, formatNumber } from '../services/athlete-level';
import { CountUpDirective } from '../shared/count-up.directive';
import { localDate } from '../models/domain';
import type { HomeComponent, HomeUpcomingSession } from './home.component';
import { Store } from '../services/store';
import { AppFeaturesService } from '../services/app-features';
import { ThemeService } from '../services/theme';
import { muscleWork } from '../services/wellness';
import { sessionVolume } from '../services/statistics';
import { orbitColors, type OrbitColors } from '../shared/orbita-draw';

const DAY_NAMES = ['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica'];
const DAY_SHORT = ['LUN', 'MAR', 'MER', 'GIO', 'VEN', 'SAB', 'DOM'];
const OR = { cx: 195, cy: 118, rx: 168, ry: 52, a: -8 * Math.PI / 180 };
const tt = (t: number): [number, number] => {
  const X = OR.rx * Math.cos(t), Y = OR.ry * Math.sin(t);
  return [OR.cx + X * Math.cos(OR.a) - Y * Math.sin(OR.a), OR.cy + X * Math.sin(OR.a) + Y * Math.cos(OR.a)];
};
const ell = (a0: number, a1: number) => {
  if (a1 <= a0) return '';
  let d = '';
  for (let i = 0; i <= 72; i++) { const [X, Y] = tt(a0 + (a1 - a0) * i / 72); d += (i ? 'L' : 'M') + X.toFixed(1) + ',' + Y.toFixed(1); }
  return d;
};
const ease = (t: number) => 1 - Math.pow(1 - t, 3);

/**
 * Home dello stile 3D «Orbita»: anello della settimana in orbita, seduta di oggi, tre numeri,
 * livello e quattro portali. Usa solo dati e azioni della Home esistente.
 */
@Component({
  selector: 'gt-home-immersive',
  standalone: true,
  imports: [RouterLink, IconComponent, ProfileLinkComponent, CountUpDirective],
  templateUrl: './home-immersive.component.html',
  styleUrl: './home-immersive.component.css',
})
export class HomeImmersiveComponent {
  readonly home = input.required<HomeComponent>();
  readonly s = inject(Store);
  readonly features = inject(AppFeaturesService);
  private theme = inject(ThemeService);
  private zone = inject(NgZone);
  readonly fmt = formatNumber;
  private orbit = viewChild<ElementRef<HTMLElement>>('orbit');
  private portals = viewChildren<ElementRef<HTMLCanvasElement>>('pic');
  private reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  private loops: number[] = [];
  private visible = true;

  readonly progression = computed(() => computeProgression(this.s.data(), this.home().today, this.s.settings().unit));
  readonly progressPct = computed(() => Math.round(this.progression().progress * 100));

  readonly greeting = computed(() => {
    const hour = new Date().getHours(), name = this.home().firstName().trim();
    const hello = hour >= 5 && hour < 13 ? 'Buongiorno' : hour >= 13 && hour < 18 ? 'Buon pomeriggio' : 'Buonasera';
    if (!name || name.toLocaleLowerCase('it-IT') === 'atleta') return hello;
    return `${hello}, ${name.charAt(0).toLocaleUpperCase('it-IT')}${name.slice(1)}`;
  });

  /** «Mercoledì 2 dicembre · settimana 2 di 8» (la settimana solo se la scheda ha un programma). */
  readonly dateLine = computed(() => {
    const label = this.home().todayLabel, session = this.home().upcoming();
    const parts = label.split(' '), day = parts[0] ?? '';
    const plan = session ? this.s.data().plans.find((item) => item.id === session.planId) : undefined;
    const week = this.s.data().days.find((d) => d.id === session?.dayId)?.week;
    return { day: day.charAt(0).toLocaleUpperCase('it-IT') + day.slice(1), rest: parts.slice(1).join(' '), week: week ? `settimana ${week}${plan?.program?.weeks ? ' di ' + plan.program.weeks : ''}` : '' };
  });

  /** Allenamenti della settimana e obiettivo: riempiono l'anello. */
  readonly ring = computed(() => {
    const h = this.home(), done = h.weekCount(), goal = h.goals()?.workoutsPerWeek ?? 0;
    const frac = goal ? Math.min(1, done / goal) : Math.min(1, done / 7);
    // prossima seduta in programma dopo oggi: nodo sull'anello con il giorno
    const next = this.s.data().scheduledWorkouts.filter((e) => e.date > h.today && (e.kind ?? 'workout') === 'workout' && !e.workoutId).sort((a, b) => a.date.localeCompare(b.date))[0];
    const nextLabel = next && h.week.some((d) => d.date === next.date) ? DAY_SHORT[(new Date(next.date + 'T12:00:00').getDay() + 6) % 7] : '';
    const nextFrac = goal ? Math.min(1, (done + 1) / goal) : Math.min(1, (done + 1) / 7);
    return { done, goal, frac, next: nextLabel, nextFrac };
  });

  readonly rows = computed(() => {
    const session = this.home().upcoming();
    if (!session) return [];
    const draft = this.s.draft(), exercises = this.s.data().exercises;
    if (session.kind === 'draft' && draft) {
      return this.s.workoutExercises(draft.id).map((row) => {
        const sets = this.s.sets(row.id).filter((set) => set.kind !== 'warmup');
        const weight = Math.max(0, ...sets.map((set) => set.weight || 0));
        return { name: row.name, sets: sets.length, reps: row.repsMin && row.repsMax ? (row.repsMin === row.repsMax ? `${row.repsMin}` : `${row.repsMin}–${row.repsMax}`) : '', weight };
      });
    }
    return this.s.planExercises(session.dayId).map((row) => ({
      name: exercises.find((exercise) => exercise.id === row.exerciseId)?.name ?? 'Esercizio',
      sets: row.sets,
      reps: row.repsMin === row.repsMax ? `${row.repsMin}` : `${row.repsMin}–${row.repsMax}`,
      weight: row.targetWeight ?? 0,
    }));
  });
  readonly minutes = computed(() => {
    const session = this.home().upcoming();
    if (!session) return 0;
    return session.durationMinutes || Math.max(15, Math.round((session.setCount * 2.75) / 5) * 5);
  });

  /** Volume dell'ultima settimana conclusa e variazione sulla precedente. */
  readonly volume = computed(() => {
    const weeks = this.home().volumeWeeks(), current = weeks[6] ?? 0, previous = weeks[5] ?? 0;
    const delta = previous > 0 ? Math.round(((current - previous) / previous) * 100) : null;
    return { current: Math.round(current), delta };
  });
  readonly record = computed(() => this.progression().recent[0]);

  readonly universeSets = computed(() => {
    const to = this.home().today, d = new Date(to + 'T12:00:00');
    d.setDate(d.getDate() - 6);
    return muscleWork(this.s.data(), localDate(d), to).reduce((sum, m) => sum + m.sets, 0);
  });
  readonly lastWorkout = computed(() => {
    const last = [...this.s.completed()].sort((a, b) => b.date.localeCompare(a.date) || (b.endedAt ?? '').localeCompare(a.endedAt ?? ''))[0];
    if (!last) return null;
    const today = this.home().today, days = Math.round((new Date(today + 'T12:00:00').getTime() - new Date(last.date + 'T12:00:00').getTime()) / 86400000);
    const when = days === 0 ? 'Oggi' : days === 1 ? 'Ieri' : days < 7 ? DAY_NAMES[(new Date(last.date + 'T12:00:00').getDay() + 6) % 7] : new Date(last.date + 'T12:00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
    const kg = Math.round(sessionVolume(this.s.data(), last));
    return { id: last.id, label: when + (kg ? ' · ' + formatNumber(kg) + ' kg' : '') };
  });
  readonly meals = computed(() => {
    if (!this.features.nutritionEnabled()) return null;
    const kcal = Math.round(this.home().totals().calories), goal = this.home().goals()?.calories;
    return goal ? `${formatNumber(kcal)} di ${formatNumber(goal)} kcal` : `${formatNumber(kcal)} kcal oggi`;
  });

  sessionWhen(session: HomeUpcomingSession) { return this.home().tagLabel(session); }
  kg(value: number) { return formatNumber(value, 1); }
  dateShort(date: string) { return new Date(date + 'T12:00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'short' }); }

  constructor() {
    const destroy = inject(DestroyRef);
    const onVisibility = () => { this.visible = !document.hidden; };
    document.addEventListener('visibilitychange', onVisibility);
    destroy.onDestroy(() => { this.loops.forEach(cancelAnimationFrame); document.removeEventListener('visibilitychange', onVisibility); });
    afterNextRender(() => {
      effect(() => {
        const ring = this.ring(); this.theme.config(); this.portals();
        untracked(() => this.zone.runOutsideAngular(() => requestAnimationFrame(() => this.draw(ring))));
      }, { injector: this.injector });
    });
  }
  private injector = inject(Injector);

  private draw(ring: { frac: number; next: string; nextFrac: number }) {
    this.loops.forEach(cancelAnimationFrame); this.loops = [];
    const c = orbitColors();
    const el = this.orbit()?.nativeElement;
    if (el) this.drawOrbit(el, ring, c);
    this.drawPortals(c);
  }

  /** Anello della settimana: metà posteriore dietro il numero, metà anteriore davanti. */
  private drawOrbit(el: HTMLElement, ring: { frac: number; next: string; nextFrac: number }, c: OrbitColors) {
    const { ACC, HI, TRK, MU, NODE, TXT, light } = c, start = Math.PI * .55, split = Math.PI;
    const back = el.querySelector('.back')!, front = el.querySelector('.front')!;
    back.innerHTML = `<defs><linearGradient id="o-tb" x1="0" x2="1"><stop offset="0" stop-color="${TRK}" stop-opacity="${light ? .18 : .22}"/><stop offset=".5" stop-color="${TRK}" stop-opacity=".05"/><stop offset="1" stop-color="${TRK}" stop-opacity=".12"/></linearGradient>
 <linearGradient id="o-pb" x1="0" x2="1"><stop offset="0" stop-color="${ACC}" stop-opacity=".3"/><stop offset="1" stop-color="${light ? ACC : HI}"/></linearGradient>
 <radialGradient id="o-halo"><stop offset="0" stop-color="${ACC}" stop-opacity="${light ? .16 : .22}"/><stop offset="1" stop-color="${ACC}" stop-opacity="0"/></radialGradient></defs>
 <ellipse cx="${OR.cx}" cy="${OR.cy}" rx="150" ry="95" fill="url(#o-halo)"/>
 <path d="${ell(Math.PI, 2 * Math.PI)}" fill="none" stroke="url(#o-tb)" stroke-width="10" opacity=".6"/>
 <path class="pback" fill="none" stroke="url(#o-pb)" stroke-width="10" opacity=".75"/><circle class="sat" r="2.2" fill="${light ? ACC : '#fff'}" opacity=".8"/>`;
    const na = start + ring.nextFrac * 2 * Math.PI, [nx, ny] = tt(na);
    const nextNode = ring.next && ring.nextFrac > ring.frac ? `<circle cx="${nx}" cy="${ny}" r="4" fill="${NODE}" stroke="${MU}" stroke-opacity=".7" stroke-width="1.5"/><text x="${nx}" y="${ny - 13}" text-anchor="middle" fill="${MU}" font-size="11" font-weight="600" letter-spacing=".06em">${ring.next}</text>` : '';
    front.innerHTML = `<defs><linearGradient id="o-tf" x1="0" x2="1"><stop offset="0" stop-color="${TRK}" stop-opacity="${light ? .22 : .3}"/><stop offset=".6" stop-color="${TRK}" stop-opacity="${light ? .07 : .08}"/><stop offset="1" stop-color="${TRK}" stop-opacity="${light ? .14 : .18}"/></linearGradient>
 <linearGradient id="o-pf" x1="0" x2="1"><stop offset="0" stop-color="${light ? ACC : HI}"/><stop offset="1" stop-color="${ACC}"/></linearGradient>
 <radialGradient id="o-dg"><stop offset="0" stop-color="#fff"/><stop offset=".35" stop-color="${HI}"/><stop offset="1" stop-color="${ACC}" stop-opacity="0"/></radialGradient></defs>
 <path d="${ell(0, Math.PI)}" fill="none" stroke="url(#o-tf)" stroke-width="12"/>
 <path class="pfront" fill="none" stroke="url(#o-pf)" stroke-width="12"/>
 <path d="${ell(0.18, Math.PI * 0.48)}" fill="none" stroke="#fff" stroke-opacity="${light ? .9 : .35}" stroke-width="1.2" transform="translate(0 -5)"/>
 <circle cx="${tt(start)[0]}" cy="${tt(start)[1]}" r="6" fill="${light ? ACC : HI}"/>${nextNode}
 <circle class="glow" r="16" fill="url(#o-dg)"/><circle class="dot" r="4.5" fill="#fff"/><text class="lab" text-anchor="middle" fill="${TXT}" font-size="11" font-weight="700" letter-spacing=".06em" opacity="0">OGGI</text>`;
    const pb = back.querySelector('.pback')!, pf = front.querySelector('.pfront')!, dot = front.querySelector('.dot')!, glow = front.querySelector('.glow')!, lab = front.querySelector('.lab') as SVGTextElement, sat = back.querySelector('.sat')!;
    const paint = (p: number) => {
      const end = start + ring.frac * 2 * Math.PI * p;
      pf.setAttribute('d', ell(start, Math.min(end, split))); pb.setAttribute('d', end > split ? ell(split, end) : '');
      const [x, y] = tt(end);
      for (const n of [dot, glow]) { n.setAttribute('cx', String(x)); n.setAttribute('cy', String(y)); }
      lab.setAttribute('x', String(x)); lab.setAttribute('y', String(y - 20));
    };
    if (this.reduced) { paint(1); lab.setAttribute('opacity', '1'); return; }
    const t0 = performance.now();
    const loop = (now: number) => {
      const p = Math.min(1, (now - t0) / 1600);
      if (p < 1 || !lab.dataset['on']) paint(ease(p));
      if (p >= 1 && !lab.dataset['on']) { lab.dataset['on'] = '1'; lab.animate([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 400, fill: 'forwards' }); }
      if (this.visible) {
        // un piccolo satellite percorre la parte posteriore dell'orbita; l'alone respira
        const k = (now - t0) / 1000, t = Math.PI + ((k * .18) % 1) * Math.PI, [x, y] = tt(t);
        sat.setAttribute('cx', String(x)); sat.setAttribute('cy', String(y)); sat.setAttribute('opacity', (Math.sin(t - Math.PI) * .8).toFixed(2));
        glow.setAttribute('r', (15 + Math.sin(k * 2.4) * 3).toFixed(1));
      }
      this.loops[0] = requestAnimationFrame(loop);
    };
    this.loops[0] = requestAnimationFrame(loop);
  }

  /** Quattro portali animati: stella guida, universo, ampolla, disco. */
  private drawPortals(c: OrbitColors) {
    const cs = this.portals().map((p) => p.nativeElement);
    if (!cs.length) return;
    const { light } = c, A = c.rgb.join(','), seed = { v: 4 }, r = () => { seed.v = (seed.v * 16807) % 2147483647; return (seed.v - 1) / 2147483646; };
    const dots = Array.from({ length: 60 }, () => ({ a: r() * 6.28, rad: 6 + r() * 16, sp: .4 + r() * .8 }));
    const t0 = performance.now();
    const frame = (now: number) => {
      if (this.visible) {
        const k = this.reduced ? 0 : (now - t0) / 1000;
        for (const cv of cs) {
          const g = cv.getContext('2d'); if (!g) continue;
          g.setTransform(2, 0, 0, 2, 0, 0); g.clearRect(0, 0, 52, 52);
          const cx = 26, cy = 26, t = cv.dataset['pic'];
          if (t === 'coach') {
            const gr = g.createRadialGradient(cx, cy, 0, cx, cy, 24); gr.addColorStop(0, `rgba(${A},.35)`); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 52, 52);
            for (const d of dots) { const a = d.a + k * d.sp * 1.4 / Math.sqrt(d.rad / 6); g.fillStyle = d.rad < 10 ? (light ? `rgba(${A},.9)` : 'rgba(255,255,255,.9)') : (light ? `rgba(${A},.8)` : `rgba(${A},.85)`); g.fillRect(cx + Math.cos(a) * d.rad, cy + Math.sin(a) * d.rad * .38, 1.2, 1.2); }
            const cc = g.createRadialGradient(cx, cy, 0, cx, cy, 6 + Math.sin(k * 2)); cc.addColorStop(0, '#fff'); cc.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = cc; g.fillRect(cx - 8, cy - 8, 16, 16);
          }
          if (t === 'uni') {
            for (let i = 0; i < 6; i++) {
              const a = i / 6 * 6.28 + k * .3, x = cx + Math.cos(a) * 18, y = cy + Math.sin(a) * 12;
              g.strokeStyle = `rgba(${A},.3)`; g.lineWidth = .6; g.beginPath(); g.moveTo(cx, cy); g.lineTo(x, y); g.stroke();
              const u = (k * .6 + i * .17) % 1; g.fillStyle = light ? `rgba(${A},.9)` : 'rgba(255,255,255,.9)'; g.fillRect(cx + (x - cx) * u, cy + (y - cy) * u, 1.2, 1.2);
              const gr = g.createRadialGradient(x, y, 0, x, y, 4); gr.addColorStop(0, light ? `rgba(${A},.9)` : `rgba(${A},.9)`); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x - 4, y - 4, 8, 8);
            }
            g.fillStyle = light ? c.ACC : '#fff'; g.beginPath(); g.arc(cx, cy, 2.2, 0, 7); g.fill();
          }
          if (t === 'orb') {
            const R = 18, lvl = cy + R - 2 * R * .54;
            g.save(); g.beginPath(); g.arc(cx, cy, R, 0, 7); g.clip(); g.fillStyle = light ? 'rgba(255,255,255,.7)' : 'rgba(255,255,255,.06)'; g.fillRect(0, 0, 52, 52);
            g.beginPath(); g.moveTo(cx - R, lvl); for (let x = 0; x <= 2 * R; x += 2) g.lineTo(cx - R + x, lvl + Math.sin(x / 5 + k * 2.4) * 1.4); g.lineTo(cx + R, cy + R); g.lineTo(cx - R, cy + R); g.closePath();
            const lg = g.createLinearGradient(0, lvl, 0, cy + R); lg.addColorStop(0, c.HI); lg.addColorStop(1, c.ACC); g.fillStyle = lg; g.fill(); g.restore();
            g.strokeStyle = light ? `rgba(${A},.6)` : 'rgba(255,255,255,.3)'; g.lineWidth = 1; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.stroke();
            g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 1.6; g.beginPath(); g.arc(cx, cy, safeRadius(R - 4), 3.6, 4.4); g.stroke();
          }
          if (t === 'plate') {
            g.save(); g.translate(cx, cy + 4); g.scale(1, .42);
            g.fillStyle = light ? c.HI : '#16243A'; g.beginPath(); g.arc(0, 8, 20, 0, 7); g.fill();
            const pg = g.createRadialGradient(-6, -8, 2, 0, 0, 20); pg.addColorStop(0, light ? c.HI : '#3A4D63'); pg.addColorStop(1, light ? c.ACC : '#0F1B2C'); g.fillStyle = pg; g.beginPath(); g.arc(0, 0, 20, 0, 7); g.fill();
            g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1; g.beginPath(); g.arc(0, 0, 14, 0, 7); g.stroke();
            g.fillStyle = light ? c.LO : '#02060C'; g.beginPath(); g.arc(0, 0, 4, 0, 7); g.fill();
            const a = k * 1.2 % 6.28; g.strokeStyle = light ? '#fff' : c.HI; g.lineWidth = 2.2; g.beginPath(); g.arc(0, 0, 20, a, a + .9); g.stroke(); g.restore();
          }
        }
      }
      if (!this.reduced) this.loops[1] = requestAnimationFrame(frame);
    };
    this.loops[1] = requestAnimationFrame(frame);
  }
}
