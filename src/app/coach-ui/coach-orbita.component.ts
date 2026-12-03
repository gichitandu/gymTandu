import { Component, DestroyRef, ElementRef, NgZone, afterNextRender, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { CoachUniverseComponent } from './coach-universe.component';
import { Store } from '../services/store';
import { ImmersiveService } from '../services/immersive';
import { buildWorkoutSummary } from '../services/workout-summary';
import { coachHistory, coachNextSession, exerciseWeightStep, isCompoundExercise, type CoachSuggestion } from '../services/coach-shadow';
import { readSetFeedback } from '../services/coach-expert-adapter';
import { coachSessionReview } from '../services/coach-review';
import { CoachAiService, coachAiSessionContext } from '../services/coach-ai';
import { orbitColors } from '../shared/orbita-draw';

interface Answer { id: number; question: string; words: string[]; shown: number; error?: string; pending: boolean; }
/** Fascia consigliata di serie settimanali per gruppo muscolare. */
const BAND = { min: 10, max: 20, scale: 30 };
const QUICK = ['Seduta più corta', 'Ho 25 minuti', 'Fastidio alla spalla', 'Più lavoro sul core'];

/**
 * Parte alta del Coach nello stile 3D «Orbita»: stella guida a particelle, consiglio di Coach Ombra,
 * domande al coach AI (con i limiti del server) e serie per muscolo nella fascia 10–20.
 * Mostrata solo con lo stile 3D: usa servizi e dati esistenti, nessuna risposta inventata.
 */
@Component({
  selector: 'gt-coach-orbita',
  standalone: true,
  imports: [NgTemplateOutlet, CoachUniverseComponent],
  host: { '[class.u3d]': 'fullscreen()', '[class.fs]': 'fullscreen()' },
  template: `
@if (fullscreen()) {
<gt-coach-universe [coach]="coachPanel" [talking]="talking()" (failed)="unavailable.emit()" (openPlan)="openPlan.emit()"/>
} @else {
<div class="pulsar" #pulsarBox data-fx-quiet><canvas #pulsar aria-hidden="true"></canvas></div>
<div class="pcap"><p class="eyebrow">Il tuo coach</p><h1 class="hello">Il prossimo passo,<br><em>chiaro.</em></h1></div>

<ng-container [ngTemplateOutlet]="coachPanel"/>
}

<ng-template #coachPanel>
@if (tip(); as t) {
  @if (!tipHidden()) {
  <section class="slab tip" [class.done]="applied()">
    <p class="eyebrow">Prossima volta · Coach Ombra</p>
    <h2>{{t.name}}: prova <span class="num">{{t.target}}</span>@if(applied()){<span class="ok"> · applicato</span>}</h2>
    <p class="meta">{{t.reason}}</p>
    @if (!applied()) {
    <div class="acts">
      @if (t.canApply) {<button type="button" class="pri sm" (click)="apply()" [disabled]="s.busy()"><span>Applica alla seduta</span><span class="go" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span></button>}
      <button type="button" class="ghost" (click)="tipHidden.set(true)">Non ora</button>
    </div>
    }
  </section>
  }
}

<p class="h2s">Chiedi al coach</p>
@if (!lastWorkoutId()) {
  <p class="note">Completa un allenamento: il coach risponde partendo dalla tua ultima seduta.</p>
} @else if (!ai.online()) {
  <p class="note">Il coach AI richiede la connessione e l’accesso all’account. Il Coach Ombra funziona anche offline.</p>
} @else {
  @if (quota(); as q) {
    @if (q.stop) {<p class="note warn" role="status">Quota AI di oggi esaurita ({{q.pct}}%): il coach AI torna disponibile {{q.reset}}.</p>}
    @else if (q.warn) {<p class="note warn" role="status">Quota AI di oggi quasi esaurita: {{q.pct}}% usato.</p>}
  }
  <div class="qchips">@for (q of quick; track q) {<button type="button" class="chip" (click)="ask(q)" [disabled]="blocked()">{{q}}</button>}</div>
  <form class="askbar" (submit)="$event.preventDefault(); ask(field.value); field.value=''">
    <input #field maxlength="300" placeholder="Scrivi una domanda…" autocomplete="off" aria-label="Domanda per il coach" [disabled]="blocked()">
    <button class="send" aria-label="Invia" [disabled]="blocked()"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button>
  </form>
}
<div class="answers">
  @for (a of answers(); track a.id) {
    <div class="qme">{{a.question}}</div>
    <div class="slab ans" [attr.data-ans]="a.id" aria-live="polite">
      <div class="who"><i></i>Coach</div>
      @if (a.pending) {<div class="dots"><i></i><i></i><i></i></div>}
      @else if (a.error) {<p class="err">{{a.error}}</p>}
      @else {<p>{{a.words.slice(0, a.shown).join(' ')}}</p>}
    </div>
  }
</div>

@if (volume().length) {
  <p class="h2s">Serie per muscolo · programmate</p>
  <div class="slab cbars">
    @for (b of volume(); track b.id) {
      <div class="cbar" [class.low]="b.sets < band.min">
        <span class="n">{{b.name}}</span>
        <span class="tr"><span class="band" [style.left.%]="band.min / band.scale * 100" [style.width.%]="(band.max - band.min) / band.scale * 100"></span><span class="fill" [style.width.%]="grown() ? fill(b.sets) : 0"></span></span>
        <span class="v num">{{b.sets}}</span>
        @if (b.sets < band.min) {<button type="button" class="fix" (click)="prioritize.emit(b.id)">Dai priorità a {{b.name.toLocaleLowerCase('it-IT')}}</button>}
      </div>
    }
    <div class="legendc"><span><i></i>Fascia consigliata: {{band.min}}–{{band.max}} serie a settimana</span></div>
  </div>
}
<button type="button" class="sec regen" (click)="regen()"><span>Rigenera la proposta</span><span class="go" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 12c2.5-1.5 2-5-1-5.5C7.5 6 5 9 5.5 12.5 6 17 11 19.5 15 17.5c4-2 5-7 2.5-10.5"/></svg></span></button>
</ng-template>
`,
  styles: [`
:host{display:block;color:var(--o-text,var(--text));font-family:"Inter Orbita",Inter,system-ui,sans-serif;--serif:"Orbita Serif","Instrument Serif",Georgia,serif;--mono:"Orbita Mono","IBM Plex Mono",ui-monospace,Menlo,monospace}
.pulsar{position:relative;height:250px;margin:0 0 -30px}
.pulsar canvas{position:absolute;inset:0;width:100%;height:100%}
.pcap{position:relative;text-align:center}
.eyebrow{margin:0;font-size:12px;font-weight:650;letter-spacing:.1em;text-transform:uppercase;color:var(--o-acc-text)}
.hello{margin:6px 0 0;font-size:30px;font-weight:700;letter-spacing:-.035em;line-height:1.1}
.hello em{font-style:normal;font-weight:300;color:var(--o-muted)}
.slab{position:relative;padding:20px 20px 18px;border-radius:26px;background:linear-gradient(90deg,transparent,var(--o-rim),transparent) no-repeat 24px 0/52% 1px,var(--o-slab);box-shadow:var(--o-slab-sh);-webkit-backdrop-filter:blur(18px);backdrop-filter:blur(18px)}
.tip{margin-top:20px}
.tip h2{margin:6px 0 0;font-size:22px;font-weight:700;letter-spacing:-.03em;overflow-wrap:anywhere}
.tip .ok{color:var(--o-pos);font-size:15px;font-weight:600}
.meta{margin:6px 0 0;color:var(--o-muted);font-size:14px;line-height:1.5}
.acts{display:flex;gap:10px;align-items:center;margin-top:14px}
button{font:inherit;cursor:pointer;border:0}
button:disabled{opacity:.5;cursor:default}
.pri,.sec{display:flex;align-items:center;justify-content:space-between;gap:10px;border-radius:999px;white-space:nowrap;transition:transform .38s cubic-bezier(.3,1.7,.5,1)}
.pri:active,.sec:active,.chip:active{transform:translateY(1px) scale(.97);transition-duration:.08s}
.pri{flex:1;min-width:0;height:48px;padding:0 6px 0 20px;font-size:15px;font-weight:640;color:var(--o-ink);background:linear-gradient(180deg,var(--o-acc-hi) 0%,var(--o-acc) 46%,var(--o-acc-lo) 100%);box-shadow:var(--o-pri-sh)}
.pri span:first-child{overflow:hidden;text-overflow:ellipsis}
.go{flex:none;width:36px;height:36px;border-radius:50%;display:grid;place-items:center;background:var(--o-deep);color:var(--o-acc-hi)}
.go svg,.send svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
.ghost{height:48px;padding:0 16px;background:none;color:var(--o-muted);font-size:15px}
.h2s{font-size:13px;font-weight:650;letter-spacing:.08em;text-transform:uppercase;color:var(--o-muted);margin:22px 2px 8px}
.note{margin:0 2px 10px;font-size:14px;line-height:1.5;color:var(--o-muted)}
.note.warn{color:var(--o-warn)}
.qchips{display:flex;flex-wrap:wrap;gap:8px}
.chip{display:inline-flex;align-items:center;min-height:36px;padding:0 15px;border-radius:999px;font-size:14px;font-weight:600;color:var(--o-text);background:var(--o-ctl);box-shadow:var(--o-ctl-sh)}
.askbar{display:flex;align-items:center;gap:8px;margin-top:12px;height:54px;padding:0 6px 0 18px;border-radius:999px;background:var(--o-ctl-down);box-shadow:var(--o-well-sh)}
.askbar input{flex:1;min-width:0;border:0;background:none;font:inherit;font-size:16px;color:var(--o-text);outline:none}
.askbar input::placeholder{color:var(--o-muted)}
.send{width:42px;height:42px;border-radius:50%;display:grid;place-items:center;color:var(--o-ink);background:linear-gradient(180deg,var(--o-acc-hi),var(--o-acc) 50%,var(--o-acc-lo))}
.answers{display:grid;gap:10px;margin-top:12px}
.qme{justify-self:end;max-width:80%;padding:10px 14px;border-radius:18px 18px 6px 18px;font-size:15px;background:color-mix(in srgb,var(--o-acc) 16%,var(--o-ctl));box-shadow:var(--o-ctl-sh);overflow-wrap:anywhere}
.ans{padding:16px 18px}
.who{display:flex;align-items:center;gap:8px;font-size:12px;font-weight:650;letter-spacing:.08em;text-transform:uppercase;color:var(--o-acc-text)}
.who i{width:8px;height:8px;border-radius:50%;background:var(--o-acc);box-shadow:0 0 10px var(--o-acc)}
.ans p{margin:8px 0 0;font-size:15px;line-height:1.55;overflow-wrap:anywhere}
.ans p.err{color:var(--o-warn)}
.dots{display:inline-flex;gap:4px;margin-top:10px}
.dots i{width:6px;height:6px;border-radius:50%;background:var(--o-muted);animation:dot 1s infinite ease-in-out}
.dots i:nth-child(2){animation-delay:.15s}.dots i:nth-child(3){animation-delay:.3s}
@keyframes dot{0%,100%{opacity:.25;transform:translateY(0)}50%{opacity:1;transform:translateY(-3px)}}
.cbars{padding:10px 18px 14px}
.cbar{display:grid;grid-template-columns:minmax(64px,auto) minmax(0,1fr) 34px;align-items:center;gap:10px;padding:9px 0;font-size:14px}
.cbar .n{min-width:0;overflow-wrap:anywhere}
.tr{position:relative;height:6px;border-radius:6px;background:rgba(var(--o-trk),.08)}
.band{position:absolute;top:-4px;bottom:-4px;border-radius:4px;background:color-mix(in srgb,var(--o-pos) 22%,transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--o-pos) 55%,transparent)}
.fill{position:absolute;z-index:1;left:0;top:0;bottom:0;border-radius:6px;background:linear-gradient(90deg,color-mix(in srgb,var(--o-acc) 35%,transparent),var(--o-acc));transition:width 1.1s cubic-bezier(.16,1,.3,1)}
.fill::after{content:"";position:absolute;right:-3px;top:-2px;width:10px;height:10px;border-radius:50%;background:#fff;box-shadow:0 0 0 3px color-mix(in srgb,var(--o-acc) 30%,transparent),0 0 10px var(--o-acc)}
.v{text-align:right;font-weight:650;font-variant-numeric:tabular-nums}
.cbar.low .v{color:var(--o-warn)}
.fix{grid-column:2/4;justify-self:start;margin-top:2px;min-height:32px;padding:0 12px;border-radius:999px;font-size:13px;font-weight:650;color:var(--o-acc-text);background:color-mix(in srgb,var(--o-acc) 13%,transparent);text-align:left}
.legendc{display:flex;gap:14px;font-size:12px;color:var(--o-muted);margin-top:6px}
.legendc i{display:inline-block;width:14px;height:8px;border-radius:3px;margin-right:6px;background:color-mix(in srgb,var(--o-pos) 18%,transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--o-pos) 35%,transparent)}
.sec{width:100%;margin-top:14px;height:54px;padding:0 8px 0 22px;font-size:16px;font-weight:640;color:var(--o-text);background:var(--o-ctl);box-shadow:var(--o-ctl-sh)}
.sec .go{width:38px;height:38px;background:color-mix(in srgb,var(--o-acc) 14%,transparent);color:var(--o-acc-text)}
@media (min-width:760px){.pulsar{margin-inline:0}}
/* Nel pannello del sole: stile del riferimento (serif per il coach, mono per il resto). */
:host(.u3d) .u3d-skip{display:none}
:host(.u3d) .slab{background:none;box-shadow:none;-webkit-backdrop-filter:none;backdrop-filter:none;border-radius:0;padding:0}
:host(.u3d) .tip{margin:0;padding-bottom:18px;border-bottom:1px solid rgba(239,234,224,.15)}
:host(.u3d) :is(.eyebrow,.h2s,.who){font-family:var(--mono);font-size:10px;font-weight:400;letter-spacing:.16em;color:#ff6a1a}
:host(.u3d) .h2s{color:#8b8679;margin:24px 0 10px}
:host(.u3d) .tip h2{font:400 28px/1.15 var(--serif);letter-spacing:0;color:#efeae0}
:host(.u3d) :is(.meta,.note){font-family:var(--mono);font-size:12px;color:#8b8679}
:host(.u3d) .note.warn{color:#ff6a1a}
:host(.u3d) .chip{min-height:34px;border:1px solid rgba(239,234,224,.15);border-radius:0;background:none;box-shadow:none;font-family:var(--mono);font-size:10.5px;font-weight:400;letter-spacing:.1em;text-transform:uppercase;color:#8b8679}
:host(.u3d) .chip:hover{color:#efeae0;border-color:#8b8679}
:host(.u3d) .askbar{height:auto;padding:0;border-radius:0;background:none;box-shadow:none;align-items:flex-end;gap:10px}
:host(.u3d) .askbar input{padding:10px 0;border-bottom:1px solid rgba(239,234,224,.15);font-family:var(--mono);font-size:16px;color:#efeae0}
:host(.u3d) .askbar input:focus{border-color:#ff6a1a}
:host(.u3d) .send{border-radius:0;width:auto;height:auto;padding:11px 16px;background:#ff6a1a;color:#000}
:host(.u3d) .answers{gap:16px;margin-top:20px}
:host(.u3d) .qme{max-width:80%;padding:0 10px 0 0;border-radius:0;background:none;box-shadow:none;border-right:1px solid #ff6a1a;font-family:var(--mono);font-size:12px;color:#8b8679;text-align:right}
:host(.u3d) .ans p{margin:6px 0 0;font:400 21px/1.3 var(--serif);color:#efeae0;max-width:92%}
:host(.u3d) .ans p.err{font:12px/1.5 var(--mono);color:#ff6a1a}
:host(.u3d) .who i{background:#ff6a1a;box-shadow:0 0 10px #ff6a1a}
:host(.u3d) .dots i{width:5px;height:5px;background:#ff6a1a;animation:dt 1s infinite}
@keyframes dt{0%,100%{opacity:.3}50%{opacity:1}}
:host(.u3d) .cbars{padding:0}
:host(.u3d) .cbar{font-family:var(--mono);font-size:12px}
:host(.u3d) .fill{border-radius:0;background:var(--acc,#ff6a1a)}
:host(.u3d) :is(.tr,.band){border-radius:0}
:host(.u3d) .fix{border-radius:0;font-family:var(--mono);font-size:10.5px;letter-spacing:.08em;text-transform:uppercase;color:#ff6a1a;background:none;box-shadow:inset 0 0 0 1px #ff6a1a}
:host(.u3d) .regen{border-radius:0;height:46px;padding:0 18px;justify-content:center;background:none;box-shadow:inset 0 0 0 1px #efeae0;color:#efeae0;font-family:var(--mono);font-size:11px;font-weight:400;letter-spacing:.16em;text-transform:uppercase}
:host(.u3d) .regen .go{display:none}
:host(.fs){position:fixed;inset:0;z-index:100;display:block;background:#000}
:host(.u3d) .pri{border-radius:0;height:46px;background:#ff6a1a;box-shadow:none;color:#000;font-family:var(--mono);font-size:11px;letter-spacing:.16em;text-transform:uppercase}
:host(.u3d) .pri .go{display:none}
:host(.u3d) .ghost{font-family:var(--mono);font-size:11px;letter-spacing:.14em;text-transform:uppercase}
@media (prefers-reduced-motion:reduce){.dots i{animation:none}.fill{transition:none}}
`],
})
export class CoachOrbitaComponent {
  readonly s = inject(Store);
  readonly ai = inject(CoachAiService);
  private fx = inject(ImmersiveService);
  private zone = inject(NgZone);
  /** Serie settimanali programmate per gruppo, dal piano del coach. */
  readonly volumeRows = input<{ id: string; name: string; sets: number }[]>([]);
  readonly regenerate = output<void>();
  readonly prioritize = output<string>();
  readonly band = BAND;
  readonly quick = QUICK;
  private canvas = viewChild<ElementRef<HTMLCanvasElement>>('pulsar');
  private host = inject(ElementRef<HTMLElement>);
  /** A tutto schermo: sistema solare WebGL. Altrimenti (vecchio Coach) resta la stella guida 2D nella pagina. */
  readonly fullscreen = input(false);
  /** WebGL assente o contesto perso: la pagina torna alla vecchia schermata. */
  readonly unavailable = output<void>();
  /** Dal sistema solare alle schede del coach (piano, allenamento, profilo, metodo). */
  readonly openPlan = output<void>();
  readonly talking = signal(false);
  private reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  private think = 0; private thinkT = 0; private loop = 0;
  private wake = () => {};
  readonly tipHidden = signal(false);
  readonly applied = signal(false);
  readonly grown = signal(false);
  readonly answers = signal<Answer[]>([]);
  readonly quota = signal<{ pct: number; warn: boolean; stop: boolean; reset: string } | null>(null);
  readonly blocked = computed(() => this.ai.busy() || !!this.quota()?.stop);
  readonly volume = computed(() => this.volumeRows());

  readonly lastWorkoutId = computed(() => [...this.s.completed()].sort((a, b) => b.date.localeCompare(a.date) || (b.endedAt ?? '').localeCompare(a.endedAt ?? ''))[0]?.id ?? '');

  /** Consiglio di Coach Ombra per la prossima volta, sul primo esercizio dell'ultima seduta (stessa logica del riepilogo). */
  readonly next = computed(() => {
    const id = this.lastWorkoutId(); if (!id) return [] as { rowId: string; exerciseId: string; dayId: string; name: string; coach: CoachSuggestion; target: string }[];
    const data = this.s.data(), summary = buildWorkoutSummary(data, id), workout = summary.workout; if (!workout) return [];
    const unit = (kg: number) => this.s.formatWeight(kg) + ' ' + this.s.settings().unit;
    return summary.rows.flatMap((row) => {
      if (row.repsMin === undefined || row.repsMax === undefined) return [];
      const completed = this.s.sets(row.id).filter((set) => set.completed && set.kind !== 'warmup').map((set) => { const f = readSetFeedback(set.notes); return { weight: set.weight, reps: set.reps, rpe: set.rpe, ...(f ? { rir: f.rir ?? null, technique: f.technique, pain: f.pain } : {}) }; });
      const step = this.s.preference(row.exerciseId)?.weightStep ?? (this.s.settings().unit === 'kg' ? exerciseWeightStep(data, row.exerciseId, row.machineSetup) : undefined) ?? this.s.kg(2.5);
      const coach = coachNextSession({ repsMin: row.repsMin, repsMax: row.repsMax, incrementKg: step, incrementInferred: !this.s.preference(row.exerciseId)?.weightStep && this.s.settings().unit === 'kg' && !!exerciseWeightStep(data, row.exerciseId, row.machineSetup), loadMode: row.loadMode, targetRpe: row.rirMin === undefined ? undefined : 10 - (row.rirMin + (row.rirMax ?? row.rirMin)) / 2, history: coachHistory(data, row, 12), completed, formatWeight: unit, compound: isCompoundExercise(this.s.exercise(row.exerciseId) ?? row), bodyWeight: workout.bodyWeight ?? data.profiles[0]?.bodyWeight });
      if (!coach) return [];
      const target = row.loadMode === 'bodyweight' ? coach.reps + ' rip.' : unit(coach.weight) + ' × ' + coach.reps;
      return [{ rowId: row.id, exerciseId: row.exerciseId, dayId: workout.dayId, name: row.name, coach, target }];
    });
  });
  readonly tip = computed(() => {
    const first = this.next()[0]; if (!first) return null;
    const planRow = this.s.data().planExercises.find((p) => p.dayId === first.dayId && p.exerciseId === first.exerciseId);
    return { name: first.name, target: first.target, reason: first.coach.reason, canApply: !!planRow && first.coach.weight > 0, planRow, weight: first.coach.weight };
  });

  constructor() {
    const destroy = inject(DestroyRef);
    destroy.onDestroy(() => cancelAnimationFrame(this.loop));
    afterNextRender(() => {
      this.zone.runOutsideAngular(() => this.drawPulsar());
      requestAnimationFrame(() => requestAnimationFrame(() => this.grown.set(true)));
      void this.loadQuota();
    });
  }

  private setThink(v: number) { this.thinkT = v; this.talking.set(v > 0); }
  /** Stato della quota AI: avviso dal 90%, stop dal 95% (soglia del server). */
  private async loadQuota() {
    if (!this.ai.online()) return;
    try {
      const r = await fetch('/api/coach-ai', { credentials: 'same-origin', cache: 'no-store' });
      if (!r.ok) return;
      const d = await r.json();
      const pct = Number(d?.usedPercent), stopAt = Number(d?.thresholdPercent) || 95;
      const reset = typeof d?.resetAt === 'string' || typeof d?.resetAt === 'number' ? 'dalle ' + new Date(d.resetAt).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) : 'domani';
      const exhausted = d?.blocked === true || d?.remaining === 0;
      if (Number.isFinite(pct) || exhausted) this.quota.set({ pct: Number.isFinite(pct) ? Math.round(pct) : 100, warn: pct >= 90, stop: exhausted || pct >= stopAt, reset });
    } catch { /* la quota si scopre alla prima domanda */ }
  }

  async apply() {
    const t = this.tip(); if (!t?.planRow) return;
    await this.s.savePlanExercise({ ...t.planRow, targetWeight: t.weight });
    this.applied.set(true);
  }

  async ask(question: string) {
    question = question.trim(); const id = this.lastWorkoutId();
    if (!question || !id || this.blocked()) return;
    const n = Date.now();
    this.answers.update((list) => [...list, { id: n, question, words: [], shown: 0, pending: true }]);
    this.setThink(1); this.wake();
    setTimeout(() => this.flowTo(n), 350);
    try {
      const data = this.s.data(), summary = buildWorkoutSummary(data, id), w = summary.workout!, review = coachSessionReview(data, id);
      if (!review) throw Error('Il coach non ha abbastanza dati dall’ultima seduta per rispondere.');
      const context = coachAiSessionContext({ dayName: w.dayName, planName: w.planName, date: w.date, duration: summary.duration, unit: this.s.settings().unit, review, next: this.next().map((row) => ({ name: row.name, target: row.target, title: row.coach.title })), records: summary.improvements, toUnit: (kg) => this.s.weight(kg) });
      const advice = await this.ai.ask('session', context, question);
      const text = [advice.answer, advice.advice].filter(Boolean).join(' ');
      this.reveal(n, text.split(/\s+/));
      if (typeof advice.remaining === 'number' && advice.remaining <= 0) this.quota.set({ pct: 100, warn: true, stop: true, reset: 'domani' });
    } catch (error) {
      this.answers.update((list) => list.map((a) => a.id === n ? { ...a, pending: false, error: error instanceof Error ? error.message : 'Coach AI non disponibile. Riprova più tardi.' } : a));
      this.setThink(0);
      void this.loadQuota();
    }
  }

  /** La risposta compare parola per parola mentre la stella «pensa». */
  private reveal(id: number, words: string[]) {
    this.answers.update((list) => list.map((a) => a.id === id ? { ...a, pending: false, words, shown: this.reduced ? words.length : 0 } : a));
    if (this.reduced) { this.setThink(0); return; }
    const iv = setInterval(() => {
      let done = false;
      this.answers.update((list) => list.map((a) => { if (a.id !== id) return a; const shown = a.shown + 1; done = shown >= a.words.length; return { ...a, shown }; }));
      if (done) { clearInterval(iv); this.setThink(0); }
    }, 38);
  }

  private flowTo(id: number) {
    const root = this.host.nativeElement.getRootNode() as Document | ShadowRoot, el = root.querySelector(`[data-ans="${id}"]`), box = this.canvas()?.nativeElement;
    if (!el) return;
    if (!box) { el.scrollIntoView({ behavior: this.reduced ? 'auto' : 'smooth', block: 'nearest' }); return; }
    const r = box.getBoundingClientRect();
    (el as HTMLElement).scrollIntoView({ behavior: this.reduced ? 'auto' : 'smooth', block: 'center' });
    setTimeout(() => this.fx.flow(r.left + r.width / 2, r.top + r.height * .46, el), 300);
  }

  regen() {
    const box = this.canvas()?.nativeElement;
    if (box) { const r = box.getBoundingClientRect(); this.fx.collapse(r.left + r.width / 2, r.top + r.height * .46, 1300); }
    this.setThink(1); this.wake(); this.grown.set(false);
    setTimeout(() => { this.regenerate.emit(); this.setThink(0); requestAnimationFrame(() => requestAnimationFrame(() => this.grown.set(true))); }, this.reduced ? 0 : 1300);
  }

  fill(sets: number) { return Math.min(100, sets / BAND.scale * 100); }

  /** Stella guida a particelle: respira, e quando pensa accelera e accende i raggi. */
  private drawPulsar() {
    const cv = this.canvas()?.nativeElement; if (!cv) return;
    const DPR = Math.min(2, devicePixelRatio || 1), W = cv.clientWidth, H = cv.clientHeight; if (!W || !H) return;
    cv.width = W * DPR; cv.height = H * DPR;
    const g = cv.getContext('2d')!; g.setTransform(DPR, 0, 0, DPR, 0, 0);
    let seed = 21; const r = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    const P = Array.from({ length: 1100 }, () => { const ring = r() < .7 ? 0 : 1, rad = ring ? (r() < .5 ? 96 : 132) + (r() - .5) * 14 : 14 + Math.pow(r(), .55) * 150; return { rad, a: r() * 6.28, sp: (ring ? .25 : .6) / Math.sqrt(rad / 30) * (r() < .5 ? 1 : 1.08), y: (r() - .5) * (ring ? 3 : 10) * (1 - rad / 120), s: .5 + r() * 1.4, al: .3 + r() * .6 }; });
    const t0 = performance.now(); let last = t0;
    const frame = (now: number) => {
      const c = orbitColors(), light = c.light, [cr, cg, cb] = c.rgb;
      const dt = Math.min(.05, (now - last) / 1000); last = now; this.think += (this.thinkT - this.think) * .06;
      const k = (now - t0) / 1000, cx = W / 2, cy = H * .46, think = this.think, sp = 1 + think * 3.2, pull = 1 - think * .22;
      g.clearRect(0, 0, W, H);
      const br = 1 + Math.sin(k * 1.6) * .06 + think * .5;
      g.save(); g.translate(cx, cy); g.rotate(-.22); g.strokeStyle = light ? 'rgba(150,112,46,.18)' : `rgba(${cr},${cg},${cb},.14)`; g.lineWidth = 1;
      for (const R of [96, 132]) { g.beginPath(); g.ellipse(0, 0, R * pull, R * pull * .34, 0, 0, 7); g.stroke(); } g.restore();
      let gr = g.createRadialGradient(cx, cy, 0, cx, cy, 170 * br); gr.addColorStop(0, `rgba(${cr},${cg},${cb},${.3 + think * .2})`); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
      g.save(); g.translate(cx, cy); g.rotate(-.22); g.globalCompositeOperation = light ? 'source-over' : 'lighter';
      for (const p of P) {
        if (!this.reduced) p.a += p.sp * dt * sp;
        const rr = p.rad * pull, x = Math.cos(p.a) * rr, y = Math.sin(p.a) * rr * .34 + p.y, front = Math.sin(p.a) > 0, al = p.al * (front ? 1 : .5) * (1 + think * .6);
        g.fillStyle = p.rad < 30 ? (light ? `rgba(120,90,30,${al})` : `rgba(255,255,255,${al})`) : (light ? `rgba(150,112,46,${al})` : `rgba(${cr},${cg},${cb},${al})`); g.fillRect(x, y, p.s, p.s);
      }
      g.restore();
      gr = g.createRadialGradient(cx, cy, 0, cx, cy, 34 * br); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.3, light ? 'rgba(255,236,190,.9)' : `rgba(${Math.min(255, cr + 120)},${Math.min(255, cg + 40)},255,.85)`); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(cx - 50, cy - 50, 100, 100);
      g.strokeStyle = `rgba(255,255,255,${.35 + think * .3})`; g.lineWidth = .8; g.beginPath(); g.moveTo(cx - 22 * br, cy); g.lineTo(cx + 22 * br, cy); g.moveTo(cx, cy - 14 * br); g.lineTo(cx, cy + 14 * br); g.stroke();
      if (think > .05) { g.save(); g.translate(cx, cy); g.rotate(k * .6); for (let i = 0; i < 4; i++) { g.rotate(Math.PI / 2); const lg = g.createLinearGradient(0, 0, 90, 0); lg.addColorStop(0, `rgba(255,255,255,${.35 * think})`); lg.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = lg; g.fillRect(0, -.7, 90, 1.4); } g.restore(); }
      g.globalCompositeOperation = 'source-over';
      // con «Riduci movimento» la stella resta ferma, salvo mentre pensa
      if (!this.reduced || think > .01 || this.thinkT) this.loop = requestAnimationFrame(frame); else this.loop = 0;
    };
    this.wake = () => { if (!this.loop) { last = performance.now(); this.loop = requestAnimationFrame(frame); } };
    this.loop = requestAnimationFrame(frame);
  }
}

/** WebGL2 disponibile: senza, il Coach 3D non parte e resta la vecchia schermata. */
export function webglAvailable() {
  try { const c = document.createElement('canvas'), gl = c.getContext('webgl2'); gl?.getExtension('WEBGL_lose_context')?.loseContext(); return !!gl; } catch { return false; }
}
