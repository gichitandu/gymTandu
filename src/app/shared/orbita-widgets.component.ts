import { RouterLink } from '@angular/router';
import { Component, DestroyRef, ElementRef, NgZone, afterNextRender, computed, effect, inject, input, signal, untracked, viewChild, viewChildren, Injector } from '@angular/core';
import { orbitColors } from './orbita-draw';
import { formatNumber } from '../services/athlete-level';
import { CountUpDirective } from './count-up.directive';
import { ImmersiveService } from '../services/immersive';

export interface OrbitaColumn { value: number; label: string; }

/** Colonne 3D del volume che crescono una dopo l'altra; l'ultima è illuminata. */
@Component({
  selector: 'gt-orbita-cols',
  standalone: true,
  template: `
<div class="oc-h o-num"><div><small>{{title()}}</small><b>{{fmt(last())}} {{unit()}}</b></div>@if(delta(); as d){<span class="o-pill" [class.up]="d.up" [class.down]="!d.up">{{d.text}}</span>}</div>
<svg class="oc" viewBox="0 0 320 150" role="img" [attr.aria-label]="aria()">
  <defs><linearGradient id="oc-f" x1="0" x2="0" y1="0" y2="1"><stop offset="0" style="stop-color:var(--oc-top)"/><stop offset="1" style="stop-color:var(--o-acc,var(--accent))" [attr.stop-opacity]="light() ? .35 : .25"/></linearGradient>
  <radialGradient id="oc-g"><stop offset="0" style="stop-color:var(--o-acc,var(--accent))" stop-opacity=".55"/><stop offset="1" style="stop-color:var(--o-acc,var(--accent))" stop-opacity="0"/></radialGradient></defs>
  @for(y of grid; track $index){<line x1="0" x2="320" [attr.y1]="y" [attr.y2]="y" class="oc-grid" [attr.stroke-opacity]="$index ? .06 : .14"/>}
  @for(c of geo().cols; track $index){
    <g class="oc-col" [style.--c]="$index" [attr.opacity]="c.op">
      <path [attr.d]="c.side" class="oc-side"/><rect [attr.x]="c.x" [attr.y]="c.y" [attr.width]="geo().w" [attr.height]="c.h" fill="url(#oc-f)"/><path [attr.d]="c.top" [class.oc-last]="c.last" class="oc-top"/>
    </g>
  }
  @if(geo().glow; as g){<ellipse class="oc-glow" [attr.cx]="g.x" [attr.cy]="g.y" rx="22" ry="11" fill="url(#oc-g)"/>}
</svg>
<div class="oc-x o-num">@for(l of xLabels(); track $index){<span>{{l}}</span>}</div>`,
  styles: [`
:host{display:block;--oc-top:var(--o-acc-hi,var(--accent))}
:host-context(body.light){--oc-top:var(--o-acc,var(--accent))}
.oc-h{display:flex;justify-content:space-between;align-items:flex-end;gap:10px}
.oc-h small{display:block;color:var(--o-muted,var(--muted));font-size:13px}
.oc-h b{display:block;font-size:clamp(24px,7.5vw,30px);font-weight:650;letter-spacing:-.02em;margin-top:2px;white-space:nowrap}
.o-pill.up{color:var(--o-pos,#6FE3B0);background:color-mix(in srgb,var(--o-pos,#6FE3B0) 14%,transparent)}
.oc{display:block;width:100%;height:150px;margin-top:12px;overflow:visible}
.oc-grid{stroke:rgb(var(--o-trk,255,255,255))}
.oc-side{fill:var(--o-acc-lo,var(--accent))}
.oc-top{fill:var(--o-acc-hi,var(--accent));opacity:.8}
.oc-top.oc-last{fill:#fff;opacity:.95}
.oc-col{transform-box:fill-box;transform-origin:50% 100%;animation:oc-grow .9s cubic-bezier(.16,1,.3,1) backwards;animation-delay:calc(.25s + var(--c)*55ms)}
@keyframes oc-grow{from{transform:scaleY(0)}}
.oc-glow{animation:oc-pulse 2.6s ease-in-out infinite}
@keyframes oc-pulse{0%,100%{opacity:.4}50%{opacity:1}}
.oc-x{display:flex;justify-content:space-between;font-size:12px;color:var(--o-muted,var(--muted));margin-top:8px}
@media (prefers-reduced-motion:reduce){.oc-col,.oc-glow{animation:none}}
:host-context(body.immersive-focus) :is(.oc-col,.oc-glow){animation:none}
`],
})
export class OrbitaColumnsComponent {
  readonly values = input.required<OrbitaColumn[]>();
  readonly title = input('Volume settimanale');
  readonly unit = input('kg');
  readonly range = input('');
  /** L'ultima colonna è il periodo in corso: titolo e variazione usano l'ultimo periodo concluso. */
  readonly partialLast = input(true);
  readonly grid = [138, 104, 70, 36];
  fmt = (v: number) => formatNumber(Math.round(v));
  readonly light = computed(() => typeof document !== 'undefined' && document.body.classList.contains('light'));
  readonly last = computed(() => { const v = this.values(); return (this.partialLast() && v.length > 1 ? v.at(-2) : v.at(-1))?.value ?? 0; });
  readonly delta = computed(() => {
    const v = this.values(), first = v.find((x) => x.value > 0)?.value ?? 0, last = this.last();
    if (!first || v.length < 2) return null;
    const d = Math.round((last - first) / first * 100);
    return { up: d >= 0, text: (d > 0 ? '+' : '') + d + '%' + (this.range() ? ' in ' + this.range() : '') };
  });
  readonly aria = computed(() => this.title() + ': ' + this.values().map((v) => `${v.label} ${formatNumber(Math.round(v.value))} ${this.unit()}`).join(', '));
  readonly xLabels = computed(() => {
    const v = this.values(); if (v.length <= 5) return v.map((x) => x.label);
    const step = (v.length - 1) / 3; return [0, 1, 2, 3].map((i) => v[Math.round(i * step)].label);
  });
  readonly geo = computed(() => {
    const vals = this.values().map((v) => v.value), n = Math.max(1, vals.length), W = 320, base = 138, dx = 6, dy = -5;
    const w = Math.max(6, Math.min(16, (W - dx) / n * .55)), gap = n > 1 ? (W - dx - n * w) / (n - 1) : 0;
    // Base a zero: l'altezza è proporzionale al valore, così un +5% non sembra un raddoppio.
    const max = Math.max(1, ...vals);
    const H = (v: number) => v <= 0 ? 2 : Math.max(4, v / max * 118);
    const cols = vals.map((v, i) => {
      const h = H(v), x = i * (w + gap), y = base - h, last = i === n - 1;
      return { x, y, h, last, op: last ? 1 : .45 + .45 * i / n, side: `M${x + w},${y} l${dx},${dy} v${h} l${-dx},${-dy}Z`, top: `M${x},${y} l${dx},${dy} h${w} l${-dx},${-dy}Z` };
    });
    const l = cols.at(-1);
    return { w, cols, glow: l && vals.at(-1)! > 0 ? { x: l.x + w / 2 + dx / 2, y: l.y + dy / 2 } : null };
  });
}

/** Anteprima de «Il tuo universo»: nebulose dei gruppi muscolari, disegnate una volta. */
@Component({
  selector: 'gt-universe-mini',
  standalone: true,
  template: `<canvas #cv width="224" height="128" aria-hidden="true"></canvas>`,
  styles: [`:host{display:block;width:112px;height:64px;flex:none;border-radius:14px;overflow:hidden;background:rgba(0,0,0,.25)}
:host-context(body.light){background:rgba(255,255,255,.6)}
canvas{display:block;width:112px;height:64px}`],
})
export class UniverseMiniComponent {
  readonly sets = input.required<number[]>();
  private canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('cv');
  private zone = inject(NgZone);
  private injector = inject(Injector);
  constructor() {
    afterNextRender(() => effect(() => { const sets = this.sets(); untracked(() => this.zone.runOutsideAngular(() => this.draw(sets))); }, { injector: this.injector }));
  }
  private draw(sets: number[]) {
    const cv = this.canvas().nativeElement, g = cv.getContext('2d'); if (!g) return;
    const c = orbitColors(), [cr, cg, cb] = c.rgb; let seed = 9; const r = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    g.setTransform(2, 0, 0, 2, 0, 0); g.clearRect(0, 0, 112, 64);
    const cx = 56, cy = 32, n = Math.max(1, sets.length);
    g.globalCompositeOperation = c.light ? 'source-over' : 'lighter';
    sets.forEach((s, i) => {
      const a = i / n * 6.28 - 1.57, x = cx + Math.cos(a) * 40, y = cy + Math.sin(a) * 22, R = 3 + Math.sqrt(s);
      for (let j = 0; j < Math.min(120, s * 3); j++) { const q = r() * 6.28, d = r() * R; g.fillStyle = `rgba(${cr},${cg},${cb},${.4 + r() * .5})`; g.fillRect(x + Math.cos(q) * d, y + Math.sin(q) * d * .8, 1, 1); }
      g.strokeStyle = `rgba(${cr},${cg},${cb},.25)`; g.lineWidth = .6; g.beginPath(); g.moveTo(cx, cy); g.quadraticCurveTo((cx + x) / 2 + 6, (cy + y) / 2 - 6, x, y); g.stroke();
    });
    const gr = g.createRadialGradient(cx, cy, 0, cx, cy, 12); gr.addColorStop(0, c.light ? `rgba(${cr},${cg},${cb},.95)` : 'rgba(255,255,255,.95)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(cx - 12, cy - 12, 24, 24);
  }
}

/** Disco del bilanciere che atterra, con polvere di magnesite e il volume che conta; supernova sul record. */
@Component({
  selector: 'gt-orbita-plate',
  standalone: true,
  imports: [CountUpDirective],
  template: `
<div class="pl" #box>
  <svg viewBox="0 0 390 230" aria-hidden="true">
    <defs>
      <linearGradient id="pl-s" x1="0" x2="1"><stop offset="0" [attr.stop-color]="st[1]"/><stop offset=".3" [attr.stop-color]="st[0]"/><stop offset=".7" [attr.stop-color]="st[2]"/><stop offset="1" [attr.stop-color]="st[1]"/></linearGradient>
      <radialGradient id="pl-t" cx=".3" cy=".2" r="1"><stop offset="0" [attr.stop-color]="st[0]"/><stop offset=".6" [attr.stop-color]="st[1]"/><stop offset="1" [attr.stop-color]="st[2]"/></radialGradient>
      <linearGradient id="pl-r" x1="0" x2="1"><stop offset="0" style="stop-color:var(--pl-rim)"/><stop offset=".5" style="stop-color:var(--o-acc,var(--accent))" stop-opacity=".15"/><stop offset="1" style="stop-color:var(--o-acc,var(--accent))" stop-opacity=".5"/></linearGradient>
      <radialGradient id="pl-g"><stop offset="0" style="stop-color:var(--o-acc,var(--accent))" [attr.stop-opacity]="light ? .18 : .28"/><stop offset="1" style="stop-color:var(--o-acc,var(--accent))" stop-opacity="0"/></radialGradient>
      <linearGradient id="pl-w" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" [attr.stop-opacity]="light ? .7 : .35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
      <clipPath id="pl-c"><ellipse cx="195" cy="158" rx="150" ry="46"/></clipPath>
    </defs>
    <ellipse cx="195" cy="158" rx="190" ry="110" fill="url(#pl-g)"/>
    <ellipse cx="205" cy="198" rx="135" ry="25" fill="#000" [attr.opacity]="light ? .1 : .5" class="pl-sh"/>
    <path d="M45,158 v22 A150,46 0 0 0 345,180 v-22Z" fill="url(#pl-s)"/>
    <ellipse cx="195" cy="158" rx="150" ry="46" fill="url(#pl-t)"/>
    @for(k of rings; track $index){<ellipse cx="195" cy="158" [attr.rx]="150 * k[0]" [attr.ry]="46 * k[0]" fill="none" stroke="#fff" [attr.stroke-opacity]="light ? k[1] * 1.6 : k[1] * .5" stroke-width="1.2"/>}
    <g clip-path="url(#pl-c)"><rect class="pl-sweep" x="-75" y="112" width="90" height="92" fill="url(#pl-w)"/></g>
    <ellipse cx="195" cy="158" rx="30" ry="9.2" [attr.fill]="oc ? oc.HI : '#0C1626'" stroke="#fff" stroke-opacity=".4"/>
    <ellipse cx="195" cy="161" rx="16.5" ry="5" [attr.fill]="oc ? oc.LO : '#02060C'"/>
    <path d="M45,158 A150,46 0 0 1 225,112.9" fill="none" stroke="url(#pl-r)" stroke-width="2.4"/>
  </svg>
  <div class="pv o-num"><b [gtCountUp]="value()"></b><small>{{caption()}}</small></div>
</div>`,
  styles: [`
:host{display:block;--pl-rim:var(--o-acc-hi,var(--accent))}
:host-context(body.light){--pl-rim:var(--o-acc,var(--accent))}
.pl{position:relative;height:240px;margin:8px 0 0}
.pl svg{position:absolute;inset:0;width:100%;height:100%;animation:pl-in 1.1s cubic-bezier(.34,1.4,.5,1) backwards .15s}
@keyframes pl-in{from{transform:translateY(-70px) scale(.8);opacity:0}}
.pl-sh{filter:blur(6px)}
.pl-sweep{transform:skewX(-20deg);animation:pl-sweep 1.6s ease 1s both}
@keyframes pl-sweep{from{transform:skewX(-20deg) translateX(-40px)}to{transform:skewX(-20deg) translateX(460px)}}
.pv{position:absolute;left:0;right:0;top:6px;text-align:center}
.pv b{display:block;font-size:clamp(44px,14vw,56px);font-weight:300;letter-spacing:-.05em;line-height:1}
.pv small{display:block;font-size:13px;color:var(--o-muted,var(--muted));margin-top:6px}
@media (min-width:760px){.pl{margin-inline:0}}
@media (prefers-reduced-motion:reduce){.pl svg,.pl-sweep{animation:none}}
`],
})
export class OrbitaPlateComponent {
  readonly value = input.required<number>();
  readonly caption = input('kg sollevati oggi');
  readonly record = input(false);
  private box = viewChild.required<ElementRef<HTMLElement>>('box');
  private fx = inject(ImmersiveService);
  readonly light = typeof document !== 'undefined' && document.body.classList.contains('light');
  readonly oc = this.light ? orbitColors() : null;
  readonly st = this.oc ? [this.oc.HI, this.oc.ACC, this.oc.LO] : ['#3A4D63', '#16243A', '#0A1320'];
  readonly rings: [number, number][] = [[.86, .35], [.7, .22], [.56, .3]];
  constructor() {
    afterNextRender(() => {
      const el = this.box().nativeElement;
      setTimeout(() => { if (el.isConnected) this.fx.chalk(el.querySelector('svg')); }, 650);
      if (this.record()) setTimeout(() => { if (el.isConnected) this.fx.supernovaAt(el.querySelector('.pv b')); }, 1500);
    });
  }
}

export interface OrbitaOrb { label: string; value: number; goal?: number; unit: string; }

/** Tre ampolle con liquido e bollicine: il livello è la quota dell'obiettivo (o della ripartizione dei macro). */
@Component({
  selector: 'gt-orbita-orbs',
  standalone: true,
  template: `
<div class="orbs o-num">
  @for (o of items(); track o.label; let i = $index) {
    <div>
      <svg viewBox="0 0 100 110" #orb aria-hidden="true">
        <defs><clipPath [attr.id]="'oc' + i"><circle cx="50" cy="52" r="38.5"/></clipPath>
          <linearGradient [attr.id]="'ol' + i" x1="0" x2="0" y1="0" y2="1"><stop offset="0" [attr.stop-color]="cols[i][0]"/><stop offset="1" [attr.stop-color]="cols[i][1]"/></linearGradient>
          <radialGradient [attr.id]="'og' + i" cx=".35" cy=".3"><stop offset="0" stop-color="#fff" [attr.stop-opacity]="light ? .9 : .22"/><stop offset=".7" stop-color="#fff" [attr.stop-opacity]="light ? .35 : .07"/><stop offset="1" stop-color="#fff" [attr.stop-opacity]="light ? .6 : .18"/></radialGradient></defs>
        <ellipse cx="54" cy="100" rx="30" ry="5" fill="#000" [attr.opacity]="light ? .12 : .45"/><circle cx="50" cy="52" r="40" [attr.fill]="'url(#og' + i + ')'"/>
        <g [attr.clip-path]="'url(#oc' + i + ')'"><path class="liq" [attr.fill]="'url(#ol' + i + ')'" opacity=".92"/><path class="crest" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="1.2"/><g class="bub"></g></g>
        <circle cx="50" cy="52" r="40" fill="none" stroke="#fff" [attr.stroke-opacity]="light ? .9 : .22" stroke-width="1.2"/><path d="M22,36.8 A32,32 0 0 1 46,20" fill="none" stroke="#fff" stroke-opacity=".75" stroke-width="3" stroke-linecap="round"/>
      </svg>
      <b>{{fmt(o.value)}} {{o.unit}}</b><small>{{o.label}}@if (o.goal) {<br>su {{fmt(o.goal)}} {{o.unit}}}</small>
    </div>
  }
</div>`,
  styles: [`
.orbs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:20px;text-align:center}
.orbs svg{width:100px;max-width:100%;height:110px;display:block;margin:0 auto;overflow:visible}
.orbs b{display:block;font-size:18px;font-weight:650;margin-top:6px;white-space:nowrap}
.orbs small{display:block;font-size:12px;color:var(--o-muted,var(--muted));margin-top:2px}
`],
})
export class OrbitaOrbsComponent {
  readonly items = input.required<OrbitaOrb[]>();
  private orbs = viewChildren<ElementRef<SVGSVGElement>>('orb');
  private zone = inject(NgZone);
  private reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  readonly light = typeof document !== 'undefined' && document.body.classList.contains('light');
  private oc = this.light ? orbitColors() : null;
  readonly cols = this.oc ? [[this.oc.HI, this.oc.ACC], [this.oc.HI, this.oc.ACC], [this.oc.ACC, this.oc.LO]] : [['var(--o-acc-hi)', 'var(--o-acc)'], ['#9FF4FF', '#2CC9EE'], ['#56D0F0', '#0A8FB8']];
  private loop = 0;
  fmt = (v: number) => formatNumber(Math.round(v));
  constructor() {
    inject(DestroyRef).onDestroy(() => cancelAnimationFrame(this.loop));
    afterNextRender(() => this.zone.runOutsideAngular(() => {
      const t0 = performance.now();
      const frame = (now: number) => {
        const k = (now - t0) / 1000, fill = this.reduced ? 1 : ease(Math.min(1, k / 1.6)), items = this.items();
        this.orbs().forEach((ref, i) => {
          const sv = ref.nativeElement, o = items[i]; if (!o) return;
          const target = o.goal ? Math.min(1, o.value / o.goal) : Math.min(1, o.value / Math.max(1, items.reduce((s, x) => s + x.value, 0)));
          const f = target * fill, cx = 50, cy = 52, R = 40, lvl = cy + R - 2 * R * f, amp = fill < 1 ? 3.2 : 1.8;
          let crest = '';
          for (let x = 0; x <= 2 * R + 4; x += 3) { const X = cx - R - 2 + x, Y = lvl + Math.sin(x / 9 + k * 2.2 + i * 1.7) * amp + Math.sin(x / 5 - k * 1.3) * .7; crest += (x ? ' L' : 'M') + X.toFixed(1) + ',' + Y.toFixed(1); }
          sv.querySelector('.crest')!.setAttribute('d', crest);
          sv.querySelector('.liq')!.setAttribute('d', crest + ` L${cx + R + 2},${cy + R + 4} L${cx - R - 2},${cy + R + 4}Z`);
          let b = '';
          for (let j = 0; j < 4; j++) { const ph = (k * .35 + j * .27 + i * .13) % 1, by = cy + R - ph * (cy + R - lvl), bx = cx - 18 + j * 12 + Math.sin(k * 2 + j) * 3; if (by > lvl + 3) b += `<circle cx="${bx.toFixed(1)}" cy="${by.toFixed(1)}" r="${1 + j % 2}" fill="#fff" opacity="${(.5 * (1 - ph)).toFixed(2)}"/>`; }
          sv.querySelector('.bub')!.innerHTML = this.reduced ? '' : b;
        });
        if (!this.reduced) this.loop = requestAnimationFrame(frame);
      };
      this.loop = requestAnimationFrame(frame);
    }));
  }
}
const ease = (t: number) => 1 - Math.pow(1 - t, 3);

export interface OrbitaDeckDay { id: string; name: string; letter: string; when: string; exercises: { name: string; scheme: string }[]; sets: number; }

/** Schede: settimane come linea di avanzamento e sedute come mazzo di carte in profondità. */
@Component({
  selector: 'gt-orbita-deck',
  standalone: true,
  imports: [RouterLink],
  template: `
@if (weeks(); as w) {
  <div class="weeks o-num" role="img" [attr.aria-label]="'Settimana ' + w.current + ' di ' + w.total" [style.--done]="(w.total > 1 ? (w.current - 1) / (w.total - 1) * 88 : 0) + '%'" [style.grid-template-columns]="'repeat(' + w.total + ',minmax(0,1fr))'">
    @for (n of range(w.total); track n) {<span [class.cur]="n === w.current"><i [class.ok]="n < w.current" [class.cur]="n === w.current"></i>@if (w.total <= 12 || n === 1 || n === w.current || n === w.total) {{{n}}}</span>}
  </div>
}
@if (order().length) {
  <div class="deck" [style.padding-top.px]="Math.min(2, order().length - 1) * 32">
    @for (d of order(); track d.id; let i = $index) {
      @if (i === 0) {
        <div class="card c1 o-slab">
          <div class="row"><span class="o-badge">{{d.letter}}</span>@if (d.when) {<span class="o-pill">{{d.when}}</span>}</div>
          <h2>{{d.name}}</h2><p class="meta o-num">{{d.exercises.length}} {{d.exercises.length === 1 ? 'esercizio' : 'esercizi'}} · {{d.sets}} serie</p>
          <ul class="ex o-num">@for (x of d.exercises.slice(0, 3); track $index) {<li><span>{{x.name}}@if ($index === 2 && d.exercises.length > 3) { · +{{d.exercises.length - 3}}}</span><span>{{x.scheme}}</span></li>}</ul>
          <a class="o-pri open" routerLink="/anteprima-allenamento" [queryParams]="{day: d.id, return: 'piani'}"><span>Apri la seduta {{d.letter}}</span><span class="o-go" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></span></a>
        </div>
      } @else if (i < 3) {
        <button type="button" class="card back" [class.c2]="i === 1" [class.c3]="i === 2" [style.top.px]="(Math.min(2, order().length - 1) - i) * 32" (click)="bring(i)" [attr.aria-label]="'Porta davanti ' + d.name">
          <span class="o-badge n">{{d.letter}}</span><b>{{d.name}}</b><small>{{d.when}}</small>
        </button>
      }
    }
  </div>
}`,
  styles: [`
:host{display:block;margin-top:14px}
.weeks{position:relative;display:grid;margin:4px 0 8px}
.weeks::before{content:"";position:absolute;left:6%;right:6%;top:8px;height:2px;background:rgba(var(--o-trk),.1);border-radius:2px}
.weeks::after{content:"";position:absolute;left:6%;width:var(--done,0%);top:8px;height:2px;background:linear-gradient(90deg,color-mix(in srgb,var(--o-acc) 40%,transparent),var(--o-acc));border-radius:2px}
.weeks span{position:relative;z-index:1;display:grid;justify-items:center;gap:6px;font-size:11px;color:var(--o-muted);min-height:34px}
.weeks i{width:18px;height:18px;border-radius:50%;background:var(--o-node);box-shadow:inset 0 0 0 1.5px rgba(var(--o-trk),.18)}
.weeks i.ok{background:var(--o-acc);box-shadow:none}
.weeks i.cur{box-shadow:inset 0 0 0 2px var(--o-acc),0 0 0 4px color-mix(in srgb,var(--o-acc) 18%,transparent)}
.weeks span.cur{color:var(--o-acc-text);font-weight:700}
.deck{position:relative;margin-top:14px}
.card{position:absolute;left:0;right:0;border-radius:26px;transition:transform .55s cubic-bezier(.3,1.3,.5,1),top .55s cubic-bezier(.3,1.3,.5,1),opacity .4s}
.back{display:flex;align-items:flex-start;gap:10px;height:90px;padding:6px 18px 0;border:0;font:inherit;text-align:left;color:var(--o-text);background:var(--o-slab);box-shadow:var(--o-slab-sh);cursor:pointer}
.back b{flex:1;min-width:0;font-weight:600;line-height:26px;font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.back small{line-height:26px;color:var(--o-muted);font-size:13px}
.back .o-badge{width:26px;height:26px;font-size:12px}
.c3{transform:scale(.88);transform-origin:50% 0;opacity:.75}
.c2{transform:scale(.94);transform-origin:50% 0;opacity:.92}
.c1{position:relative;z-index:3;padding:18px 20px 16px;background:linear-gradient(90deg,transparent,var(--o-rim),transparent) no-repeat 24px 0/52% 1px,var(--o-slab);box-shadow:var(--o-slab-sh)}
.back{z-index:1}.c2{z-index:2}
.row{display:flex;justify-content:space-between;align-items:center;gap:10px}
h2{margin:12px 0 0;font-size:24px;font-weight:700;letter-spacing:-.03em;overflow-wrap:anywhere}
.meta{margin:4px 0 0;color:var(--o-muted);font-size:14px}
.ex{list-style:none;margin:12px 0 14px;padding:0}
.ex li{display:flex;justify-content:space-between;gap:10px;padding:10px 0;font-size:15px;border-top:1px solid var(--o-line)}
.ex li span:first-child{min-width:0;overflow-wrap:anywhere}
.ex li span:last-child{color:var(--o-muted);white-space:nowrap}
.open{width:100%;text-decoration:none}
.o-go svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
@media (prefers-reduced-motion:reduce){.card{transition:none}}
`],
})
export class OrbitaDeckComponent {
  readonly days = input.required<OrbitaDeckDay[]>();
  readonly weeks = input<{ current: number; total: number } | null>(null);
  readonly front = signal(0);
  readonly Math = Math;
  readonly order = computed(() => { const d = this.days(), f = this.front() % Math.max(1, d.length); return [...d.slice(f), ...d.slice(0, f)]; });
  range(n: number) { return Array.from({ length: n }, (_, i) => i + 1); }
  bring(i: number) { this.front.set((this.front() + i) % Math.max(1, this.days().length)); }
}
