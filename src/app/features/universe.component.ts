import { safeRadius } from '../shared/canvas-safe';
import { Component, DestroyRef, ElementRef, NgZone, afterNextRender, computed, effect, inject, signal, untracked, viewChild, Injector } from '@angular/core';
import { Location } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { IconComponent } from '../shared/icon.component';
import { Store } from '../services/store';
import { ThemeService } from '../services/theme';
import { ImmersiveService } from '../services/immersive';
import { muscleWork } from '../services/wellness';
import { sessionVolume } from '../services/statistics';
import { formatNumber } from '../services/athlete-level';
import { localDate } from '../models/domain';
import { orbitColors } from '../shared/orbita-draw';

const DAY_SHORT = ['LUN', 'MAR', 'MER', 'GIO', 'VEN', 'SAB', 'DOM'];
const DAY_LONG = ['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica'];
/** Sotto questa soglia settimanale un gruppo muscolare è cerchiato a tratteggio. */
export const UNIVERSE_MIN_SETS = 8;

export interface UniverseMuscle { id: string; name: string; sets: number; volume: number; previous: number; }
export interface UniverseWorkout { id: string; tag: string; label: string; title: string; minutes: number; volume: number; sets: number; links: Record<string, number>; }

const ease = (t: number) => 1 - Math.pow(1 - t, 3);
const rnd = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

/** Dati della schermata: serie per gruppo (stessa logica del Focus muscolare) e allenamenti degli ultimi 7 giorni. */
export function universeData(data: Parameters<typeof muscleWork>[0], today: string) {
  const day = (offset: number) => { const d = new Date(today + 'T12:00:00'); d.setDate(d.getDate() + offset); return localDate(d); };
  const from = day(-6), prevFrom = day(-13), prevTo = day(-7);
  const previous = new Map(muscleWork(data, prevFrom, prevTo).map((m) => [m.id, m.sets]));
  const muscles: UniverseMuscle[] = muscleWork(data, from, today).filter((m) => m.sets > 0).slice(0, 8)
    .map((m) => ({ id: m.id, name: m.name, sets: m.sets, volume: m.volume, previous: previous.get(m.id) ?? 0 }));
  const workouts: UniverseWorkout[] = data.workouts.filter((w) => w.status === 'completed' && w.date >= from && w.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date) || a.startedAt.localeCompare(b.startedAt))
    .map((w) => {
      const links: Record<string, number> = {};
      for (const m of muscleWork({ ...data, workouts: [w] }, w.date, w.date)) if (m.sets > 0) links[m.id] = m.sets;
      const date = new Date(w.date + 'T12:00:00'), wd = (date.getDay() + 6) % 7;
      return { id: w.id, tag: `${DAY_SHORT[wd]} ${date.getDate()}`, label: `${DAY_LONG[wd]} ${date.getDate()}`, title: w.dayName, minutes: Math.round(w.duration || 0), volume: Math.round(sessionVolume(data, w)), sets: Object.values(links).reduce((a, b) => a + b, 0), links };
    });
  return { muscles, workouts, total: muscles.reduce((a, m) => a + m.sets, 0) };
}

/**
 * «Il tuo universo»: allenamenti degli ultimi 7 giorni come stelle, gruppi muscolari come nebulose
 * proporzionali alle serie, flussi di particelle dall'allenamento al gruppo. Solo dati reali.
 */
@Component({
  selector: 'gt-universe',
  standalone: true,
  imports: [RouterLink, IconComponent],
  template: `
<div class="u-page" data-o-title="Il tuo universo">
  <div class="u-head">
    <button type="button" class="su-iconbtn" (click)="back()" aria-label="Indietro"><gt-icon name="back"/></button>
    <div class="u-t"><b>Il tuo universo</b><small class="o-num">Ultimi 7 giorni · {{u().workouts.length}} {{u().workouts.length === 1 ? 'allenamento' : 'allenamenti'}} · {{u().total}} serie</small></div>
  </div>
  @if(u().muscles.length){
    <div class="u-box"><canvas #cv data-fx-own role="img" [attr.aria-label]="aria()" (pointerdown)="pick($event)"></canvas></div>
    <section class="o-slab u-info" aria-live="polite">
      @switch(sel()?.t){
        @case('m'){
          @let m = u().muscles[sel()!.i];
          <p class="o-eyebrow">Gruppo muscolare</p><h2>{{m.name}}</h2>
          <div class="u-kv o-num"><div><small>Serie</small><b>{{m.sets}}</b></div><div><small>Volume</small><b>{{m.volume ? fmtT(m.volume) : '—'}}</b></div><div><small>Andamento</small><b>{{trend(m)}}</b></div></div>
          @if(m.sets < min){<p class="o-meta">Sotto le {{min}} serie settimanali: aggiungi un esercizio nella prossima seduta.</p>}
          <a class="o-link u-more" routerLink="/focus-muscolare"><div class="t"><small>Focus muscolare</small><b>Apri la mappa dei muscoli</b></div><gt-icon class="o-chev" name="chevron-right"/></a>
        }
        @case('w'){
          @let w = u().workouts[sel()!.i];
          <p class="o-eyebrow">{{w.label}}</p><h2>{{w.title}}</h2>
          <div class="u-kv o-num"><div><small>Durata</small><b>{{w.minutes ? w.minutes + ' min' : '—'}}</b></div><div><small>Volume</small><b>{{w.volume ? s.formatVolume(w.volume) + ' ' + s.settings().unit : '—'}}</b></div><div><small>Serie</small><b>{{w.sets}}</b></div></div>
          <a class="o-link u-more" [routerLink]="['/riepilogo', w.id]"><div class="t"><small>Riepilogo</small><b>Apri la seduta</b></div><gt-icon class="o-chev" name="chevron-right"/></a>
        }
        @default{
          <p class="o-eyebrow">Tocca una nebulosa o una stella</p><h2>Come si distribuisce il lavoro</h2>
          <p class="o-meta">Le stelle sono i tuoi allenamenti. Le nebulose sono i gruppi muscolari: più serie ricevono, più crescono. I flussi mostrano dove è andato il lavoro. Cerchiati a tratteggio: sotto le {{min}} serie.</p>
        }
      }
    </section>
  }@else{
    <section class="o-slab u-info"><p class="o-eyebrow">Ultimi 7 giorni</p><h2>Ancora nessuna stella</h2><p class="o-meta">Completa un allenamento: qui vedrai dove è andato il tuo lavoro, gruppo per gruppo.</p>
      <a class="o-link u-more" routerLink="/"><div class="t"><small>Oggi</small><b>Torna alla Home</b></div><gt-icon class="o-chev" name="chevron-right"/></a></section>
  }
</div>`,
  styles: [`
:host{display:block}
.u-page{min-width:0}
.u-head{display:flex;align-items:center;gap:12px}
.u-t{flex:1;min-width:0}
.u-t b{display:block;font-size:17px;font-weight:650}
.u-t small{display:block;color:var(--o-muted,var(--muted));font-size:13px;margin-top:2px}
.u-box{position:relative;height:min(62vh,470px);margin:10px 0 0}
.u-box canvas{position:absolute;inset:0;width:100%;height:100%;touch-action:manipulation;cursor:pointer}
.u-info{margin-top:8px;padding:20px 20px 18px}
.u-info h2{margin:6px 0 0;font-size:22px;font-weight:700;letter-spacing:-.03em;overflow-wrap:anywhere}
.o-meta{margin:6px 0 0;color:var(--o-muted,var(--muted));font-size:14px;line-height:1.5}
.u-kv{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));margin:14px 0 4px}
.u-kv div{min-width:0}
.u-kv div+div{padding-left:14px;border-left:1px solid var(--o-line,var(--line))}
.u-kv small{display:block;font-size:12px;color:var(--o-muted,var(--muted))}
.u-kv b{display:block;font-size:19px;font-weight:650;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.u-more{margin-top:14px}
@media (min-width:760px){.u-box{margin-inline:0}}
`],
})
export class UniverseComponent {
  private s = inject(Store);
  private theme = inject(ThemeService);
  private fx = inject(ImmersiveService);
  private zone = inject(NgZone);
  private location = inject(Location);
  private injector = inject(Injector);
  private canvas = viewChild<ElementRef<HTMLCanvasElement>>('cv');
  readonly min = UNIVERSE_MIN_SETS;
  readonly u = computed(() => universeData(this.s.data(), localDate()));
  readonly sel = signal<{ t: 'm' | 'w'; i: number } | null>(null);
  readonly aria = computed(() => 'Ultimi 7 giorni: ' + this.u().muscles.map((m) => `${m.name} ${m.sets} serie`).join(', '));
  private loop = 0;
  private redraw = () => {};
  private hit: { MP: { x: number; y: number; R: number }[]; WP: { x: number; y: number }[] } = { MP: [], WP: [] };
  private reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  fmt = (v: number) => formatNumber(v);
  fmtT = (kg: number) => this.s.settings().unit === 'lb' ? this.s.formatVolume(kg) + ' lb' : kg >= 1000 ? formatNumber(kg / 1000, 1) + ' t' : formatNumber(kg) + ' kg';
  trend(m: UniverseMuscle) {
    if (!m.previous) return 'nuovo';
    const d = Math.round((m.sets - m.previous) / m.previous * 100);
    return d === 0 ? 'uguale' : (d > 0 ? '+' : '') + d + '%';
  }
  private router = inject(Router);
  back() { if (history.length > 1) this.location.back(); else void this.router.navigate(['/progressi']); }

  constructor() {
    inject(DestroyRef).onDestroy(() => cancelAnimationFrame(this.loop));
    afterNextRender(() => {
      effect(() => {
        const u = this.u(); this.theme.config(); const cv = this.canvas()?.nativeElement;
        untracked(() => { if (cv) this.zone.runOutsideAngular(() => requestAnimationFrame(() => this.draw(cv, u))); });
      }, { injector: this.injector });
    });
  }

  pick(event: PointerEvent) {
    const cv = this.canvas()?.nativeElement; if (!cv) return;
    const b = cv.getBoundingClientRect(), x = event.clientX - b.left, y = event.clientY - b.top;
    let hit: { t: 'm' | 'w'; i: number } | null = null;
    this.hit.WP.forEach((p, i) => { if (Math.hypot(p.x - x, p.y - y) < 26) hit = { t: 'w', i }; });
    if (!hit) this.hit.MP.forEach((p, i) => { if (Math.hypot(p.x - x, p.y - y) < (p.R || 20) + 16) hit = { t: 'm', i }; });
    const cur = this.sel(), h = hit as { t: 'm' | 'w'; i: number } | null;
    this.sel.set(h && !(cur && cur.t === h.t && cur.i === h.i) ? h : null);
    if (h) this.fx.sparks(event.clientX, event.clientY, 10);
    this.redraw();
  }

  private draw(cv: HTMLCanvasElement, u: ReturnType<typeof universeData>) {
    cancelAnimationFrame(this.loop);
    const DPR = Math.min(2, devicePixelRatio || 1), W = cv.clientWidth, H = cv.clientHeight;
    if (!W || !H) return;
    cv.width = W * DPR; cv.height = H * DPR;
    const g = cv.getContext('2d')!; g.setTransform(DPR, 0, 0, DPR, 0, 0);
    const c = orbitColors(), light = c.light, [cr, cg, cb] = c.rgb, ink = light ? '40,30,12' : '235,245,255', lab = light ? '#4E4636' : '#CFE0EE';
    const UM = u.muscles, UW = u.workouts, r = rnd(5);
    const radius = (sets: number) => 8 + Math.sqrt(sets) * 7;
    const clouds = UM.map((m) => { const R = radius(m.sets); return Array.from({ length: Math.min(400, m.sets * 16) }, () => { const a = r() * 6.28, d = Math.pow(r(), .7) * R; return { a, d, s: .5 + r() * 1.3, al: .25 + r() * .6, sp: .2 + r() * .5 }; }); });
    const flows: { w: number; m: number; ph: number; sp: number; off: number }[] = [];
    UW.forEach((w, wi) => Object.entries(w.links).forEach(([id, n]) => { const m = UM.findIndex((x) => x.id === id); if (m < 0) return; for (let i = 0; i < Math.min(40, n * 2); i++) flows.push({ w: wi, m, ph: r(), sp: .12 + r() * .1, off: (r() - .5) * 18 }); }));
    const t0 = performance.now();
    const frame = (now: number) => {
      const k = this.reduced ? 0 : Math.max(0, (now - t0) / 1000), intro = this.reduced ? 1 : ease(Math.min(1, k / 1.6)), sel = this.sel();
      g.clearRect(0, 0, W, H);
      const cx = W / 2, cy = H * .47, mrx = W * .36, mry = H * .36;
      let gr = g.createRadialGradient(cx, cy, 0, cx, cy, 70);
      gr.addColorStop(0, light ? 'rgba(255,246,224,.95)' : 'rgba(255,248,235,.9)'); gr.addColorStop(.25, `rgba(${cr},${cg},${cb},.35)`); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(cx - 70, cy - 70, 140, 140);
      const MP = UM.map((m, i) => { const a = i / UM.length * 6.28 - 1.57 + k * .035, z = (Math.sin(a) + 1) / 2; return { x: cx + Math.cos(a) * mrx * intro, y: cy + Math.sin(a) * mry * intro, z, sc: .78 + z * .32, R: 0 }; });
      const WP = UW.map((w, i) => { const a = i / Math.max(1, UW.length) * 6.28 + .5 - k * .06; return { x: cx + Math.cos(a) * W * .14 * intro, y: cy + Math.sin(a) * H * .11 * intro }; });
      g.strokeStyle = `rgba(${ink},.07)`; g.lineWidth = 1;
      g.beginPath(); g.ellipse(cx, cy, mrx * intro, mry * intro, 0, 0, 7); g.stroke();
      g.beginPath(); g.ellipse(cx, cy, W * .14 * intro, H * .11 * intro, 0, 0, 7); g.stroke();
      const dim = (wi: number, mi: number) => !sel ? 1 : sel.t === 'm' ? (sel.i === mi ? 1 : .12) : (sel.i === wi ? 1 : .12);
      g.globalCompositeOperation = light ? 'source-over' : 'lighter';
      for (const f of flows) {
        const a = WP[f.w], b = MP[f.m]; if (!a || !b) continue;
        const mx = (a.x + b.x) / 2 + (cy - (a.y + b.y) / 2) * .25 + f.off, my = (a.y + b.y) / 2 - (cx - (a.x + b.x) / 2) * .25, dm = dim(f.w, f.m);
        const uu0 = (f.ph + k * f.sp) % 1, P = (t: number) => [(1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * mx + t * t * b.x, (1 - t) * (1 - t) * a.y + 2 * (1 - t) * t * my + t * t * b.y];
        for (let j = 0; j < 5; j++) {
          const uu = uu0 - j * .012; if (uu < 0) break;
          const [x, y] = P(uu), al = (1 - j / 5) * .85 * dm * Math.sin(Math.PI * uu0);
          g.fillStyle = j ? `rgba(${cr},${cg},${cb},${al})` : `rgba(${light ? '255,250,235' : '255,255,255'},${al})`;
          g.beginPath(); g.arc(x, y, j ? 1.2 : 1.7, 0, 7); g.fill();
        }
      }
      MP.forEach((p, i) => {
        const m = UM[i], dm = dim(-1, i), R = radius(m.sets) * p.sc;
        gr = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, R * 1.8); gr.addColorStop(0, `rgba(${cr},${cg},${cb},${.35 * dm})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr; g.fillRect(p.x - R * 2, p.y - R * 2, R * 4, R * 4);
        for (const q of clouds[i]) { const a = q.a + k * q.sp * (1 - q.d / R / 2), x = p.x + Math.cos(a) * q.d * p.sc, y = p.y + Math.sin(a) * q.d * p.sc * .75; g.fillStyle = `rgba(${q.d < R * .35 ? (light ? '120,90,30' : '255,255,255') : `${cr},${cg},${cb}`},${q.al * dm})`; g.fillRect(x, y, q.s, q.s); }
        if (m.sets < UNIVERSE_MIN_SETS) { g.strokeStyle = `rgba(${ink},${.35 * dm})`; g.setLineDash([3, 4]); g.beginPath(); g.arc(p.x, p.y, safeRadius(R + 8), 0, 7); g.stroke(); g.setLineDash([]); }
        if (sel?.t === 'm' && sel.i === i) { g.strokeStyle = `rgba(${cr},${cg},${cb},.9)`; g.lineWidth = 1.5; g.beginPath(); g.arc(p.x, p.y, safeRadius(R + 12 + Math.sin(k * 3) * 2), 0, 7); g.stroke(); g.lineWidth = 1; }
        p.R = R;
      });
      g.globalCompositeOperation = 'source-over';
      WP.forEach((p, i) => {
        const dm = sel?.t === 'w' && sel.i !== i ? .3 : 1, pulse = 1 + Math.sin(k * 2.2 + i) * .15;
        gr = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, 18 * pulse); gr.addColorStop(0, light ? `rgba(120,90,30,${dm})` : `rgba(255,255,255,${dm})`); gr.addColorStop(.25, `rgba(${cr},${cg},${cb},${.6 * dm})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr; g.fillRect(p.x - 20, p.y - 20, 40, 40);
        g.strokeStyle = light ? `rgba(120,90,30,${.7 * dm})` : `rgba(255,255,255,${.7 * dm})`; g.beginPath(); g.moveTo(p.x - 9 * pulse, p.y); g.lineTo(p.x + 9 * pulse, p.y); g.moveTo(p.x, p.y - 9 * pulse); g.lineTo(p.x, p.y + 9 * pulse); g.stroke();
      });
      g.textAlign = 'center';
      const family = getComputedStyle(cv).fontFamily;
      MP.forEach((p, i) => {
        const m = UM[i];
        g.globalAlpha = (.55 + p.z * .45) * (sel?.t === 'm' && sel.i !== i ? .5 : 1);
        g.font = `600 12px ${family}`; g.fillStyle = lab; g.fillText(m.name.length > 14 ? m.name.slice(0, 13) + '…' : m.name, p.x, p.y + p.R + 20);
        g.font = `500 11px ${family}`; g.fillStyle = c.MU; g.fillText(m.sets + ' serie', p.x, p.y + p.R + 34);
      });
      g.globalAlpha = 1; g.font = `700 10px ${family}`;
      WP.forEach((p, i) => { g.fillStyle = c.TXT; g.fillText(UW[i].tag, p.x, p.y - 16); });
      g.font = `300 22px ${family}`; g.fillStyle = light ? '#121110' : '#F1FBFF'; g.fillText(String(u.total), cx, cy + 7);
      g.font = `600 10px ${family}`; g.fillStyle = c.MU; g.fillText('SERIE', cx, cy + 22);
      this.hit = { MP, WP };
      // con «Riduci movimento» si disegna un solo fotogramma, e di nuovo a ogni selezione
      this.loop = this.reduced ? 0 : requestAnimationFrame(frame);
    };
    this.redraw = () => { if (this.reduced) requestAnimationFrame(frame); };
    this.loop = requestAnimationFrame(frame);
  }
}
