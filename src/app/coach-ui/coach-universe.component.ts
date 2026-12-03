import { Component, DestroyRef, ElementRef, NgZone, TemplateRef, afterNextRender, computed, effect, inject, input, isDevMode, output, signal, viewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Store } from '../services/store';
import { AppFeaturesService } from '../services/app-features';
import { ImmersiveService } from '../services/immersive';
import { DevLogReporter } from '../services/dev-log';
import { BODY_COLOR, BODY_LABEL, sceneData, universeData, type BodyKey } from './universe-model';
import type { UniverseScene } from './universe-scene';

const KICKER: Record<BodyKey, string> = { coach: 'Sole · Coach Ombra e AI', forza: 'Pianeta · scheda attiva', sessione: 'Pianeta · sedute', progressi: 'Pianeta · statistiche', nutrizione: 'Pianeta · alimentazione', recupero: 'Pianeta · muscoli e sonno' };
const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');
let fontsRequested = false;
/** Font del riferimento ospitati nell'app; registrati via FontFace perché i @font-face nello Shadow DOM non valgono. */
function loadFonts() {
  if (fontsRequested || typeof FontFace === 'undefined' || !document.fonts) return; fontsRequested = true;
  for (const [family, file, style, weight] of [['Orbita Serif', 'instrument-serif-latin-400-normal', 'normal', '400'], ['Orbita Serif', 'instrument-serif-latin-400-italic', 'italic', '400'], ['Orbita Mono', 'ibm-plex-mono-latin-400-normal', 'normal', '400'], ['Orbita Mono', 'ibm-plex-mono-latin-500-normal', 'normal', '500']]) {
    const f = new FontFace(family, `url(/fonts/${file}.woff2) format("woff2")`, { style, weight, display: 'swap' });
    document.fonts.add(f); f.load().catch(() => { /* resta il fallback di sistema */ });
  }
}

/**
 * Coach 3D «Orbita»: sistema solare WebGL (Three.js caricato in lazy) al posto della stella guida.
 * Il sole apre Coach Ombra e la chat AI (passati come template dal componente padre); ogni pianeta
 * apre un pannello con i dati reali dell'archivio. Nessuna scrittura sull'archivio da qui.
 */
@Component({
  selector: 'gt-coach-universe',
  standalone: true,
  imports: [NgTemplateOutlet, RouterLink],
  template: `
<div class="stage" #stage [class.ready]="ready()" [class.open]="!!open()">
  <canvas #gl aria-hidden="true"></canvas>
  <div class="ov" #ov aria-hidden="true"></div>
  <header class="hud tl"><p class="mark">Orbita</p><p class="sub">Coach · {{u().forza.planName || 'nessuna scheda attiva'}}</p></header>
  <p class="hud bc" [class.off]="hintOff()">Trascina per orbitare · Tocca un corpo celeste</p>
  <div class="cmds"><a class="hbtn" routerLink="/piani"><span aria-hidden="true">‹</span> Schede</a><button type="button" class="hbtn" (click)="openPlan.emit()">Piano e profilo</button></div>
  <nav class="sr" aria-label="Corpi del sistema">@for (k of keys; track k) {<button type="button" (click)="enter(k)">{{label[k]}}</button>}</nav>
  @if (open(); as key) {
  <aside class="upanel" role="dialog" aria-modal="false" aria-labelledby="u-title" [style.--acc]="color(key)">
    <div class="ph" (touchstart)="swipeStart($event)" (touchend)="swipeEnd($event)">
      <div class="grab" aria-hidden="true"></div>
      <button type="button" class="back" (click)="close()" aria-label="Torna all'orbita">← Orbita</button>
      <p class="pk">{{kicker[key]}}</p><h2 id="u-title">{{label[key]}}</h2>
    </div>
    <div class="pb" #pb>
    @switch (key) {
      @case ('coach') { <ng-container [ngTemplateOutlet]="coach()"/> }
      @case ('forza') {
        @let f = u().forza;
        @if (!f.days.length) {<p class="mut">Nessuna scheda attiva. Creane una o salva la proposta del coach.</p>}
        @else {
          <p class="lab">{{f.planName}}</p>
          <div class="big">{{f.days.length}}<small>{{f.days.length === 1 ? 'giorno' : 'giorni'}} in scheda</small></div>
          <p class="sec lab">Lune · giorni della scheda</p>
          <div class="chips">@for (d of f.days; track d.id; let i = $index) {<button type="button" class="chip" [class.on]="i === day()" (click)="pickDay(i)">{{d.name}}</button>}</div>
          @if (f.days[day()]; as d) {
            @for (e of d.exercises; track $index) {<div class="li"><span class="t">{{e.name}}</span><span class="s">{{e.sets}} × {{e.reps}}@if (e.weight) { · {{s.formatWeight(e.weight)}} {{s.settings().unit}}}</span></div>}
            @empty {<p class="mut">Nessun esercizio in questo giorno.</p>}
          }
        }
        <a class="btn" routerLink="/piani">Apri le schede →</a>
      }
      @case ('sessione') {
        @let x = u().sessione;
        <p class="lab">Questa settimana</p>
        <div class="big">{{x.week}}@if (x.goal) {<small>su {{x.goal}} sedute</small>} @else {<small>{{x.week === 1 ? 'seduta' : 'sedute'}}</small>}</div>
        @if (x.goal) {<div class="bar"><i [style.width.%]="pct(x.week, x.goal)"></i></div>}
        @if (x.draft; as d) {<p class="sec lab">In corso</p><div class="li"><span class="t">{{d.dayName}}</span><span class="s">{{d.done}} di {{d.total}} serie</span></div><a class="btn pri" routerLink="/sessione">Riprendi la seduta →</a>}
        @if (x.last; as l) {<p class="sec lab">Ultima seduta</p><a class="li link" [routerLink]="['/riepilogo', l.id]"><span class="t">{{l.dayName}}</span><span class="s">{{date(l.date)}} · {{l.planName}}</span></a>}
        @else {<p class="mut">Nessuna seduta completata.</p>}
        <a class="btn" routerLink="/allenamenti">Storico allenamenti →</a>
      }
      @case ('progressi') {
        @let p = u().progressi;
        <p class="lab">Volume · ultime 9 settimane ({{s.settings().unit}})</p>
        <div class="weeks" role="img" [attr.aria-label]="'Volume settimanale: ' + volLabel()">@for (w of p.weeks; track w.start) {<i [style.height.%]="pct(w.volume, maxVol())" [title]="date(w.start) + ': ' + vol(w.volume)"></i>}</div>
        <p class="note">Ultima settimana: {{vol(p.weeks[p.weeks.length - 1].volume)}} · serie completate × ripetizioni × carico.</p>
        <p class="sec lab">Comete · record personali</p>
        @for (r of p.records.slice(0, 6); track $index) {<div class="li"><span class="t">{{r.name}}</span><span class="s">{{date(r.date)}} · {{s.formatWeight(r.weight)}} {{s.settings().unit}} × {{r.reps}}</span></div>}
        @empty {<p class="mut">Nessun record ancora: arriveranno con le prossime sedute.</p>}
        <a class="btn" routerLink="/progressi">Apri Progressi →</a>
      }
      @case ('nutrizione') {
        @let n = u().nutrizione;
        @if (!features.nutritionEnabled()) {<p class="mut">La sezione Pasti non è attiva per questo account.</p>}
        @else {
          <p class="lab">Oggi · {{n.meals}} {{n.meals === 1 ? 'pasto' : 'pasti'}}</p>
          <div class="big">{{round(n.totals.calories)}}<small>@if (n.goals.calories) {su {{n.goals.calories}} }kcal</small></div>
          @for (m of macros(); track m.name) {<div class="li"><span class="t">{{m.name}}</span><span class="s">{{m.value}}@if (m.goal) { / {{m.goal}}} g</span></div>@if (m.goal) {<div class="bar thin"><i [style.width.%]="pct(m.value, m.goal)"></i></div>}}
          @if (!n.goals.calories) {<p class="note">Imposta gli obiettivi in Profilo per vedere gli strati d'atmosfera riempirsi.</p>}
          <a class="btn" routerLink="/alimentazione">Apri Pasti →</a>
        }
      }
      @case ('recupero') {
        @let r = u().recupero;
        <p class="lab">Zone calde · gruppi lavorati di recente</p>
        @for (h of r.hot; track h.id) {<div class="li"><span class="t">{{h.name}}</span><span class="pill" [class.hot]="h.load > 60">{{h.load > 60 ? 'stanco' : h.load > 30 ? 'in recupero' : 'quasi pronto'}} · {{h.load}}%</span></div><div class="bar thin"><i [style.width.%]="h.load" [class.hot]="h.load > 60"></i></div>}
        @empty {<p class="mut">Nessun gruppo lavorato nelle ultime 130 ore.</p>}
        <p class="note">Stima dalle serie registrate: l'affaticamento cala in circa 40 ore e le serie a RPE 9+ pesano di più. Non è una misura fisiologica.</p>
        <p class="sec lab">Sonno · ultime notti</p>
        @if (r.sleep.length) {<div class="weeks sleep">@for (n of r.sleep; track n.date) {<i [style.height.%]="pct(n.hours, 9)" [title]="date(n.date) + ': ' + n.hours + ' h'"></i>}</div>}
        @else {<p class="mut">Nessun sonno registrato nel check-in.</p>}
        <a class="btn" routerLink="/recupero">Apri Benessere →</a>
      }
    }
    </div>
  </aside>
  }
</div>`,
  styles: [`
:host{display:block;height:100%;--ink:#efeae0;--dim:#8b8679;--faint:#3d3a33;--line:rgba(239,234,224,.15);--acc:#ff6a1a;--serif:"Orbita Serif","Instrument Serif",Georgia,"Times New Roman",serif;--mono:"Orbita Mono","IBM Plex Mono",ui-monospace,Menlo,Consolas,monospace}
.stage{position:relative;overflow:hidden;height:100%;margin:0;background:#000;color:var(--ink);font-family:var(--mono);font-size:13px;line-height:1.5;isolation:isolate}
canvas{position:absolute;inset:0;width:100%;height:100%;display:block;outline:none;opacity:0;transition:opacity .8s}
.ready canvas{opacity:1}
.ov{position:absolute;inset:0;z-index:2;pointer-events:none}
.ov ::ng-deep .u-lbl{position:absolute;left:0;top:0;font:500 9.5px/1 var(--mono);letter-spacing:.16em;text-transform:uppercase;color:rgba(255,255,255,.62);text-shadow:0 0 8px #000,0 0 3px #000;opacity:0;transition:opacity .4s;white-space:nowrap}
.ov ::ng-deep .u-tip{position:absolute;left:0;top:0;opacity:0;font-size:10.5px;letter-spacing:.12em;text-transform:uppercase;white-space:nowrap}
.ov ::ng-deep .u-tip .ln{position:absolute;left:0;bottom:0;width:34px;height:1px;background:var(--acc);transform-origin:left;transform:rotate(-38deg)}
.ov ::ng-deep .u-tip .bx{position:absolute;left:28px;bottom:20px;padding:8px 12px;border-left:1px solid var(--acc);background:rgba(0,0,0,.72)}
.ov ::ng-deep .u-tip .k{color:var(--acc);display:block;margin-bottom:2px}
.ov ::ng-deep .u-tip .v{color:var(--ink)}
.hud{position:absolute;z-index:3;margin:0;font-size:10.5px;letter-spacing:.14em;text-transform:uppercase;color:var(--dim);pointer-events:none;transition:opacity .5s}
.tl{top:calc(18px + env(safe-area-inset-top,0px));left:calc(22px + env(safe-area-inset-left,0px))}
.mark{margin:0;font:400 36px/1 var(--serif);letter-spacing:.01em;color:var(--ink);text-transform:none}
.sub{margin:9px 0 0;display:flex;gap:10px;align-items:center;max-width:70vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sub::before{content:"";flex:none;width:26px;height:1px;background:#ff6a1a}
.bc{left:50%;bottom:calc(78px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);white-space:nowrap;transition:opacity 1s}
.bc.off,.open .bc,.open .tl{opacity:0}
.cmds{position:absolute;z-index:4;left:0;right:0;bottom:0;display:flex;justify-content:space-between;gap:10px;padding:0 calc(16px + env(safe-area-inset-right,0px)) calc(16px + env(safe-area-inset-bottom,0px)) calc(16px + env(safe-area-inset-left,0px));pointer-events:none;transition:opacity .5s}
.open .cmds{opacity:0;visibility:hidden}
.hbtn{pointer-events:auto;display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:0 16px;border:1px solid var(--line);background:rgba(0,0,0,.6);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);color:var(--ink);font-size:10.5px;letter-spacing:.14em;text-transform:uppercase;text-decoration:none;white-space:nowrap;transition:border-color .2s,color .2s}
.hbtn:hover{border-color:var(--acc);color:var(--acc)}
.sr{position:absolute;z-index:3;left:0;top:0;display:flex;gap:6px}
.sr button{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;font:inherit;color:var(--ink);background:#000;border:1px solid var(--acc);padding:8px 12px}
.sr button:focus-visible{position:static;width:auto;height:auto;clip-path:none}
button,a{font:inherit;color:inherit;-webkit-tap-highlight-color:transparent}
button{background:none;border:0;cursor:pointer;text-align:inherit;padding:0}
:focus-visible{outline:1px solid var(--acc);outline-offset:3px}
.upanel{position:absolute;z-index:5;top:0;right:0;bottom:0;width:min(440px,100%);display:flex;flex-direction:column;background:rgba(0,0,0,.9);border-left:1px solid var(--line);animation:pin .75s cubic-bezier(.16,1,.3,1) both}
@keyframes pin{from{opacity:0;transform:translateX(5%)}to{opacity:1;transform:none}}
.grab{display:none;width:44px;height:3px;background:var(--faint);margin:0 auto 8px}
.ph{flex:none;padding:22px 26px 16px;border-bottom:1px solid var(--line)}
.back{display:inline-flex;gap:8px;align-items:center;min-height:32px;font-size:10.5px;letter-spacing:.16em;text-transform:uppercase;color:var(--dim);transition:color .2s}
.back:hover{color:var(--acc)}
.pk{color:var(--acc);font-size:10.5px;letter-spacing:.18em;text-transform:uppercase;margin:12px 0 6px}
h2{margin:0;font:400 46px/1 var(--serif)}
.pb{flex:1;overflow-y:auto;padding:20px 26px calc(40px + env(safe-area-inset-bottom,0px));overscroll-behavior:contain;-webkit-overflow-scrolling:touch}
.pb>*{animation:rise .6s cubic-bezier(.2,.7,.2,1) both}
@keyframes rise{from{opacity:0;transform:translateY(16px)}}
.lab{margin:0;font-size:10px;letter-spacing:.16em;text-transform:uppercase;color:var(--dim)}
.sec{display:flex;align-items:center;gap:12px;margin:26px 0 10px}
.sec::after{content:"";flex:1;height:1px;background:var(--line)}
.big{font:400 58px/1 var(--serif);font-variant-numeric:tabular-nums;margin-top:4px}
.big small{font:400 13px var(--mono);color:var(--dim);margin-left:8px;letter-spacing:.06em}
.mut{color:var(--dim);margin:8px 0}
.note{font-size:11px;color:var(--dim);margin:10px 0 0}
.bar{position:relative;height:2px;background:var(--faint);margin-top:12px;overflow:hidden}
.bar.thin{margin:0 0 4px}
.bar i{position:absolute;inset:0 auto 0 0;background:var(--acc);box-shadow:0 0 10px var(--acc);transition:width .8s cubic-bezier(.2,.7,.2,1)}
.bar i.hot{background:#ff4a2e;box-shadow:0 0 10px #ff4a2e}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:6px}
.chip{max-width:100%;overflow-wrap:break-word;border:1px solid var(--line);min-height:36px;padding:7px 11px;font-size:10.5px;letter-spacing:.1em;text-transform:uppercase;color:var(--dim);transition:border-color .2s,color .2s}
.chip.on{border-color:var(--acc);color:var(--acc)}
.li{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:4px 14px;padding:12px 0;border-bottom:1px solid var(--line);text-decoration:none}
/* il nome ha una base minima: se il testo a destra è lungo va a capo sotto, non schiaccia il nome in verticale */
.li .t{flex:1 1 9rem;min-width:0;font:400 20px/1.15 var(--serif);overflow-wrap:break-word}
.li .s{flex:0 1 auto;max-width:100%;margin-left:auto;font-size:11px;color:var(--dim);letter-spacing:.04em;text-align:right}
.li.link:hover .t{color:var(--acc)}
.pill{margin-left:auto;font-size:10px;letter-spacing:.12em;text-transform:uppercase;border:1px solid var(--acc);color:var(--acc);padding:3px 8px;white-space:nowrap}
.pill.hot{border-color:#ff4a2e;color:#ff4a2e}
.btn{display:flex;align-items:center;justify-content:center;min-height:46px;margin-top:22px;border:1px solid var(--ink);padding:12px 18px;font-size:11px;letter-spacing:.16em;text-transform:uppercase;text-decoration:none;color:var(--ink);transition:border-color .2s,color .2s}
.btn:hover{border-color:var(--acc);color:var(--acc)}
.btn.pri{background:var(--acc);border-color:var(--acc);color:#000;font-weight:500}
.weeks{display:flex;align-items:flex-end;gap:6px;height:90px;margin:12px 0 0}
.weeks i{flex:1;min-height:2px;background:var(--acc);opacity:.85;box-shadow:0 0 8px color-mix(in srgb,var(--acc) 50%,transparent)}
.weeks i:last-child{opacity:1}
.weeks.sleep{height:56px}
@media (max-width:760px),(orientation:portrait) and (max-width:900px){
  .tl{top:calc(14px + env(safe-area-inset-top,0px));left:calc(18px + env(safe-area-inset-left,0px))}.mark{font-size:30px}
  .bc{font-size:9.5px}
  .upanel{top:auto;left:0;width:100%;height:60%;border-left:0;border-top:1px solid var(--line);animation-name:pup}
  @keyframes pup{from{opacity:0;transform:translateY(100%)}to{opacity:1;transform:none}}
  .grab{display:block}
  .ph{padding:10px 20px 12px}
  h2{font-size:34px}.pk{margin:6px 0 4px}
  .pb{padding:16px 20px calc(28px + env(safe-area-inset-bottom,0px))}
  .big{font-size:48px}
}
@media (prefers-reduced-motion:reduce){.upanel,.pb>*{animation-duration:.01s}canvas,.hud,.bar i{transition:none}}
`],
})
export class CoachUniverseComponent {
  readonly s = inject(Store);
  readonly features = inject(AppFeaturesService);
  private zone = inject(NgZone);
  private fx = inject(ImmersiveService);
  private log = inject(DevLogReporter, { optional: true });
  /** Contenuto del pannello del sole: consiglio di Coach Ombra e chat, gestiti dal componente padre. */
  readonly coach = input.required<TemplateRef<unknown>>();
  /** Il coach sta pensando o rispondendo: il sole pulsa. */
  readonly talking = input(false);
  readonly failed = output<void>();
  /** «Piano e profilo»: passa alle schede del coach per questa visita. */
  readonly openPlan = output<void>();
  private stage = viewChild.required<ElementRef<HTMLElement>>('stage');
  private gl = viewChild.required<ElementRef<HTMLCanvasElement>>('gl');
  private ov = viewChild.required<ElementRef<HTMLElement>>('ov');
  private pb = viewChild<ElementRef<HTMLElement>>('pb');
  readonly keys = Object.keys(BODY_LABEL) as BodyKey[];
  readonly label = BODY_LABEL;
  readonly kicker = KICKER;
  readonly open = signal<BodyKey | null>(null);
  readonly day = signal(0);
  readonly ready = signal(false);
  readonly hintOff = signal(false);
  readonly u = computed(() => universeData(this.s.data()));
  readonly maxVol = computed(() => Math.max(1, ...this.u().progressi.weeks.map((w) => w.volume)));
  readonly macros = computed(() => { const n = this.u().nutrizione; return [{ name: 'Proteine', value: this.round(n.totals.protein), goal: n.goals.protein }, { name: 'Carboidrati', value: this.round(n.totals.carbs), goal: n.goals.carbs }, { name: 'Grassi', value: this.round(n.totals.fat), goal: n.goals.fat }]; });
  private scene: UniverseScene | null = null;
  private pending: BodyKey | null = null;
  private swipeY: number | null = null;

  constructor() {
    const destroy = inject(DestroyRef);
    // a tutto schermo la scena del coach copre quella di sfondo: la si calma e si spengono scia e buco nero sul palco
    this.fx.calm(true);
    destroy.onDestroy(() => this.fx.calm(false));
    let alive = true, io: IntersectionObserver | undefined, ro: ResizeObserver | undefined, visible = true, onScreen = true;
    const sync = () => { if (!this.scene) return; if (visible && onScreen) this.scene.resume(); else this.scene.pause(); };
    const onVis = () => { visible = document.visibilityState === 'visible'; sync(); };
    effect(() => { const d = sceneData(this.u()); this.scene?.update(d); });
    effect(() => { const t = this.talking(); this.scene?.talk(t); });
    afterNextRender(() => {
      loadFonts();
      const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches, mobile = matchMedia('(pointer: coarse)').matches || innerWidth < 761;
      this.zone.runOutsideAngular(async () => {
        try {
          const { createUniverseScene } = await import('./universe-scene');
          if (!alive) return;
          this.scene = createUniverseScene(this.gl().nativeElement, this.ov().nativeElement, {
            mobile, reducedMotion: reduced, data: sceneData(this.u()),
            tipFor: (key, moon) => this.tipFor(key, moon),
            onPick: (key, moon) => this.zone.run(() => this.enter(key, moon)),
            onLost: () => this.zone.run(() => { this.log?.capture('Coach 3D: contesto WebGL non ripristinato, torna il Coach 2D', 'client'); this.failed.emit(); }),
            onContextLost: (details) => { const e = new Error('Coach 3D: contesto WebGL perso'); e.stack = details + '\n' + navigator.userAgent; this.log?.capture(e, 'client'); },
            panelWidth: () => Math.min(440, this.stage().nativeElement.clientWidth),
          });
          ro = new ResizeObserver(() => this.scene?.resize()); ro.observe(this.stage().nativeElement);
          io = new IntersectionObserver((e) => { onScreen = e.some((x) => x.isIntersecting); sync(); }); io.observe(this.stage().nativeElement);
          document.addEventListener('visibilitychange', onVis);
          this.zone.run(() => this.ready.set(true));
          setTimeout(() => this.zone.run(() => this.hintOff.set(true)), 12000);
          if (this.pending) { const k = this.pending; this.pending = null; this.zone.run(() => this.enter(k)); }
        } catch (e) {
          this.zone.run(() => { this.log?.capture('Coach 3D: avvio non riuscito, torna il Coach 2D: ' + (e instanceof Error ? e.message : String(e)), 'client'); this.failed.emit(); });
        }
      });
    });
    destroy.onDestroy(() => {
      alive = false; io?.disconnect(); ro?.disconnect(); document.removeEventListener('visibilitychange', onVis);
      const info = this.scene?.dispose(); this.scene = null;
      if (info && isDevMode()) (globalThis as Record<string, unknown>)['__gtUniverseDisposed'] = info;
    });
  }

  color(key: BodyKey) { return hex(BODY_COLOR[key]); }
  enter(key: BodyKey, moon = -1) {
    this.hintOff.set(true);
    if (moon >= 0) { this.day.set(moon); this.scene?.moon(moon); if (this.open() === 'forza') return; }
    if (key === this.open()) return;
    if (!this.scene) { this.pending = key; return; }
    if (key === 'forza' && moon < 0) this.scene.moon(this.day());
    this.open.set(null);
    this.scene.fly(key, () => this.zone.run(() => { this.open.set(key); queueMicrotask(() => this.pb()?.nativeElement.scrollTo(0, 0)); }));
  }
  close() { if (!this.open()) return; this.open.set(null); this.scene?.moon(-1); this.scene?.leave(); }
  pickDay(i: number) { this.day.set(i); this.scene?.moon(i); }
  /** Nel pannello del sole: porta in vista la risposta del coach (chiamato dal padre). */
  reveal(el: Element) { el.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }
  swipeStart(e: TouchEvent) { this.swipeY = e.touches[0]?.clientY ?? null; }
  swipeEnd(e: TouchEvent) { const y = e.changedTouches[0]?.clientY; if (this.swipeY !== null && y !== undefined && y - this.swipeY > 70) this.close(); this.swipeY = null; }

  pct(v: number, max: number) { return max > 0 ? Math.max(0, Math.min(100, v / max * 100)) : 0; }
  round(v: number) { return Math.round(v); }
  vol(kg: number) { return Math.round(this.s.weight(kg)).toLocaleString('it-IT') + ' ' + this.s.settings().unit; }
  volLabel() { return this.u().progressi.weeks.map((w) => this.vol(w.volume)).join(', '); }
  date(d: string) { return new Date(d + 'T12:00:00').toLocaleDateString('it-IT', { day: '2-digit', month: 'short' }).replace('.', ''); }
  private tipFor(key: BodyKey, moon: number): [string, string] {
    const u = this.u();
    if (key === 'forza' && moon >= 0 && u.forza.days[moon]) { const d = u.forza.days[moon]; return [d.name, `${d.exercises.length} esercizi`]; }
    const v: Record<BodyKey, string> = {
      coach: 'Coach Ombra · chiedi al coach',
      forza: u.forza.days.length ? `${u.forza.days.length} giorni · ${u.forza.planName}` : 'Nessuna scheda attiva',
      sessione: u.sessione.goal ? `${u.sessione.week}/${u.sessione.goal} sedute questa settimana` : `${u.sessione.week} sedute questa settimana`,
      progressi: `${u.progressi.records.length} record recenti`,
      nutrizione: this.features.nutritionEnabled() ? `${this.round(u.nutrizione.totals.calories)} kcal oggi` : 'Pasti non attivi',
      recupero: u.recupero.hot[0] ? `${u.recupero.hot[0].name} ${u.recupero.hot[0].load}%` : 'Nessuna zona calda',
    };
    return [BODY_LABEL[key].toUpperCase(), v[key]];
  }
}
