import { AfterViewInit, Component, ElementRef, NgZone, OnDestroy, effect, inject, input, signal, viewChild } from '@angular/core';
import { ImmersiveService } from '../services/immersive';
import type { CrystalHandle, ObjectColors, OrbitDayState, OrbitHandle } from '../services/immersive-objects';

function sceneColors(): ObjectColors {
  const value = getComputedStyle(document.body).getPropertyValue('--accent').trim();
  return { accent: /^#[0-9a-fA-F]{6}$/.test(value) ? value : '#6FA6FF', light: document.body.classList.contains('light') };
}

export interface OrbitDay { letter: string; number: number; state: OrbitDayState; title: string; detail: string; }

/** Orbita 3D della settimana: satelliti accesi per i giorni fatti, anelli per quelli in programma. */
@Component({
  selector: 'gt-week-orbit',
  standalone: true,
  template: `
<div class="wo" #host (pointerleave)="leave()">
  <canvas #canvas aria-hidden="true"></canvas>
  @for(day of days(); track $index){<span class="wo-l" [class.today]="day.state==='today'" [attr.data-i]="$index">{{day.letter}}<b>{{day.number}}</b></span>}
  @if(tip();as t){<div class="wo-tip" role="status" [style.left.px]="t.x" [style.top.px]="t.y"><b>{{t.title}}</b>{{t.detail}}</div>}
  @if(failed()){<ol class="wo-list">@for(day of days(); track $index){<li [attr.data-state]="day.state"><b>{{day.letter}} {{day.number}}</b> {{day.title}}</li>}</ol>}
  <p class="sr-only">@for(day of days(); track $index){{{day.title}} {{day.number}}: {{day.detail}}. }</p>
</div>`,
  styles: [`
:host{display:block}
.wo{position:relative;height:280px}
canvas{position:absolute;inset:0;width:100%;height:100%}
.wo-l{position:absolute;left:0;top:0;transform:translate(-50%,20px);font-size:11px;font-weight:600;color:var(--muted);text-align:center;line-height:1.15;pointer-events:none;white-space:nowrap;transition:opacity .2s}
.wo-l b{display:block;font-size:13px;color:var(--text);font-variant-numeric:tabular-nums}
.wo-l.today b{color:var(--accent-text,var(--accent))}
.wo-l.back{transform:translate(-50%,-38px);opacity:.5}
.wo-tip{position:absolute;z-index:3;transform:translate(-50%,calc(-100% - 16px));padding:8px 11px;border-radius:10px;background:var(--card);box-shadow:0 12px 30px -12px #0009,inset 0 0 0 1px color-mix(in srgb,var(--text) 12%,transparent);font-size:12px;white-space:nowrap;pointer-events:none}
.wo-tip b{display:block;font-size:13px}
.wo-list{position:absolute;inset:0;margin:0;padding:8px 0;list-style:none;display:grid;gap:6px;font-size:13px}
.wo-list li[data-state=done],.wo-list li[data-state=today]{color:var(--accent-text,var(--accent))}
.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
@media (max-width:760px){.wo{height:240px}}
`],
})
export class WeekOrbitComponent implements AfterViewInit, OnDestroy {
  readonly days = input.required<OrbitDay[]>();
  private zone = inject(NgZone);
  private immersive = inject(ImmersiveService);
  private host = viewChild.required<ElementRef<HTMLDivElement>>('host');
  private canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  readonly tip = signal<{ x: number; y: number; title: string; detail: string } | null>(null);
  readonly failed = signal(false);
  private orbit: OrbitHandle | null = null;
  private observer?: ResizeObserver;
  private raf = 0;
  private destroyed = false;
  private hovered = -1;
  private signature = '';

  constructor() {
    effect(() => {
      const days = this.days(), signature = JSON.stringify(days.map((d) => d.state)) + this.immersive.settings().intensity;
      if (signature !== this.signature && this.orbit) { this.signature = signature; this.build(); }
    });
  }

  ngAfterViewInit() { this.signature = JSON.stringify(this.days().map((d) => d.state)) + this.immersive.settings().intensity; this.build(); }

  private build() {
    this.zone.runOutsideAngular(async () => {
      try {
        const { createWeekOrbit } = await import('../services/immersive-objects');
        if (this.destroyed) return;
        this.orbit?.dispose();
        this.orbit = createWeekOrbit(this.canvas().nativeElement, this.days().map((d) => d.state), sceneColors(), this.immersive.reducedMotion);
        const host = this.host().nativeElement;
        this.observer?.disconnect();
        // Dopo ogni ridimensionamento le etichette si riposizionano (anche con «Riduci movimento»).
        this.observer = new ResizeObserver(() => { this.orbit?.resize(host.clientWidth, host.clientHeight); this.loop(); });
        this.observer.observe(host);
        host.onpointermove = (event) => this.move(event);
        host.onpointerdown = (event) => this.move(event);
        this.loop();
      } catch {
        this.zone.run(() => this.failed.set(true));
      }
    });
  }

  /** Etichette dei giorni e suggerimento seguono i satelliti proiettati sullo schermo. */
  private loop() {
    cancelAnimationFrame(this.raf);
    const step = () => {
      this.raf = 0;
      if (!this.orbit || this.destroyed) return;
      const host = this.host().nativeElement, w = host.clientWidth, h = host.clientHeight, points = this.orbit.project();
      const tip = this.hovered >= 0 && this.tip() ? host.querySelector<HTMLElement>('.wo-tip') : null, tipHalf = tip ? tip.offsetWidth / 2 : 0;
      // Etichette e suggerimento restano sempre dentro il riquadro: mai testo tagliato o fuori pagina.
      const inside = (x: number, half: number) => Math.min(Math.max(x, half), Math.max(half, w - half));
      host.querySelectorAll<HTMLElement>('.wo-l').forEach((label, i) => {
        const p = points[i]; if (!p) return;
        label.style.left = inside(p.x * w, 12) + 'px'; label.style.top = p.y * h + 'px'; label.classList.toggle('back', p.back);
      });
      const p = tip ? points[this.hovered] : undefined;
      if (tip && p) { tip.style.left = inside(p.x * w, tipHalf + 4) + 'px'; tip.style.top = p.y * h + 'px'; }
      if (!this.immersive.reducedMotion) this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }

  private move(event: PointerEvent) {
    if (!this.orbit) return;
    const box = this.host().nativeElement.getBoundingClientRect(), x = (event.clientX - box.left) / box.width, y = (event.clientY - box.top) / box.height;
    this.orbit.pointer(x * 2 - 1, y * 2 - 1);
    let best = -1, distance = 30 * 30;
    this.orbit.project().forEach((p, i) => { const dx = (p.x - x) * box.width, dy = (p.y - y) * box.height, d = dx * dx + dy * dy; if (d < distance) { distance = d; best = i; } });
    if (best !== this.hovered) {
      this.hovered = best;
      this.orbit.hover(best);
      const day = this.days()[best];
      this.zone.run(() => this.tip.set(day ? { x: 0, y: 0, title: `${day.title} ${day.number}`, detail: day.detail } : null));
      if (this.immersive.reducedMotion) this.loop();
    }
  }

  leave() { this.hovered = -1; this.orbit?.hover(-1); this.orbit?.pointer(0, 0); this.tip.set(null); }

  ngOnDestroy() { this.destroyed = true; cancelAnimationFrame(this.raf); this.observer?.disconnect(); this.orbit?.dispose(); }
}

/** Cristallo 3D del rango con anello di avanzamento verso il grado successivo. */
@Component({
  selector: 'gt-rank-crystal',
  standalone: true,
  template: `<div class="rc" #host><canvas #canvas aria-hidden="true"></canvas></div>`,
  styles: [`:host{display:block}.rc{position:relative;height:250px}canvas{position:absolute;inset:0;width:100%;height:100%}`],
})
export class RankCrystalComponent implements AfterViewInit, OnDestroy {
  readonly progress = input(0);
  readonly level = input(0);
  private zone = inject(NgZone);
  private immersive = inject(ImmersiveService);
  private host = viewChild.required<ElementRef<HTMLDivElement>>('host');
  private canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private crystal: CrystalHandle | null = null;
  private observer?: ResizeObserver;
  private destroyed = false;
  private lastLevel = -1;

  constructor() {
    effect(() => {
      const progress = this.progress(), level = this.level();
      this.crystal?.setProgress(progress);
      if (this.crystal && this.lastLevel >= 0 && level > this.lastLevel) { this.crystal.spin(); this.crystal.flash(); }
      this.lastLevel = level;
    });
  }

  ngAfterViewInit() {
    this.zone.runOutsideAngular(async () => {
      try {
        const { createRankCrystal } = await import('../services/immersive-objects');
        if (this.destroyed) return;
        this.crystal = createRankCrystal(this.canvas().nativeElement, this.progress(), sceneColors(), this.immersive.reducedMotion);
        const host = this.host().nativeElement;
        this.observer = new ResizeObserver(() => this.crystal?.resize(host.clientWidth, host.clientHeight));
        this.observer.observe(host);
        host.onpointermove = (event) => { const box = host.getBoundingClientRect(); this.crystal?.pointer((event.clientX - box.left) / box.width * 2 - 1, (event.clientY - box.top) / box.height * 2 - 1); };
        host.onpointerleave = () => this.crystal?.pointer(0, 0);
      } catch { /* senza WebGL resta il resto della card */ }
    });
  }

  ngOnDestroy() { this.destroyed = true; this.observer?.disconnect(); this.crystal?.dispose(); }
}
