import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { Store } from '../services/store';
import { computeProgression, formatNumber, PROGRESSION_RULES, RANKS, type Milestone } from '../services/athlete-level';
import { ImmersiveService } from '../services/immersive';
import { IconComponent } from './icon.component';
import { CountUpDirective } from './count-up.directive';
import { UiSoundService } from '../services/ui-sound';
import { ThemeService } from '../services/theme';
import { RankCrystalComponent } from './immersive-objects.component';

const SEEN_KEY = 'gymtrack-level-seen-v1:';

/** Livello e rango calcolati dallo storico, con la spiegazione della formula. */
@Component({
  selector: 'gt-athlete-level',
  standalone: true,
  imports: [RankCrystalComponent, IconComponent, CountUpDirective],
  template: `
@if(p();as p){
<section class="su-card al" [class.al-compact]="compact()" [class.al-3d]="immersive()" [class.x3-holo]="immersive() && !compact()" aria-labelledby="al-title">@if(immersive()){<span class="x3-cn tl" aria-hidden="true"></span><span class="x3-cn br" aria-hidden="true"></span>}
  @if(celebrate()){<p class="al-new" role="status">Nuovo livello · {{p.level}}</p>}
  <div class="al-top">
    <div><p class="al-over">Rango</p><h2 id="al-title">{{p.rank}}</h2></div>
    <div class="al-level"><span>Livello</span><strong [gtCountUp]="p.level"></strong></div>
  </div>
  @if(immersive() && !compact()){<gt-rank-crystal [progress]="p.progress" [level]="p.level"/>}
  <div class="al-bar" [class.x3-flow]="immersive()" role="progressbar" aria-label="Avanzamento verso il grado successivo" aria-valuemin="0" aria-valuemax="100" [attr.aria-valuenow]="pct()"><i [style.width.%]="pct()"></i></div>
  <p class="al-next">Verso <b>{{p.next.name}}</b>@if(p.next.missing.length){: mancano {{p.next.missing.join(', ')}}}@else{: requisiti raggiunti}</p>
  @if(!compact()){
  <ul class="al-parts">
    <li><span>Costanza · {{p.goalWeeks}} settimane a obiettivo, {{p.streak}} di fila</span><b>{{fmt(p.parts.consistency)}} pt</b><i class="al-tb" [style.--w]="share(p.parts.consistency)"></i></li>
    <li><span>Volume · {{fmt(round(p.totalKg / 1000))}} t in totale</span><b>{{fmt(p.parts.volume)}} pt</b><i class="al-tb" [style.--w]="share(p.parts.volume)"></i></li>
    <li><span>Record personali · {{p.records}}</span><b>{{fmt(p.parts.records)}} pt</b><i class="al-tb" [style.--w]="share(p.parts.records)"></i></li>
    <li><span>Forza relativa · @if(p.bodyWeight){{{dec(p.ratios.bench + p.ratios.squat + p.ratios.deadlift)}} × peso corporeo}@else{aggiungi il peso corporeo}</span><b>{{fmt(p.parts.strength)}} pt</b><i class="al-tb" [style.--w]="share(p.parts.strength)"></i></li>
  </ul>
  @if(goals().length){
  <section class="al-goals" aria-labelledby="al-goals-title">
    <p class="al-goals-head"><b id="al-goals-title">{{goalsTitle()}}</b><span>{{achieved()}} di {{p.milestonesTotal}} raggiunti</span></p>
    <ul>
      @for(goal of goals(); track goal.id){
      <li [class.done]="goal.achieved">
        <span class="al-goal-ico" [class.x3-hex]="immersive()" [class.lock]="immersive() && !goal.achieved" aria-hidden="true"><gt-icon [name]="icon(goal)"/></span>
        <span class="al-goal-text"><b>{{goal.title}}</b><small>{{goal.achieved ? 'Raggiunto il ' + dateShort(goal.date) : goal.detail}}</small>@if(!goal.achieved){<i class="al-goal-bar"><i [style.width.%]="percent(goal.progress)"></i></i>}</span>
        <strong>@if(goal.achieved){<gt-icon name="check" aria-label="Raggiunto"/>}@else{{{percent(goal.progress)}}%}</strong>
      </li>
      }
    </ul>
  </section>
  }
  <details class="al-how"><summary>Come si calcolano livello e rango</summary>
    <p>Tutto deriva da allenamenti registrati e si ricalcola sull'intero storico. Aprire l'app non dà punti.</p>
    <ul>
      <li>Costanza: {{rules.pointsPerGoalWeek}} punti per ogni settimana in cui raggiungi l'obiettivo settimanale.</li>
      <li>Volume: 1 punto ogni {{fmt(rules.kgPerVolumePoint / 1000)}} tonnellate sollevate nelle serie di lavoro.</li>
      <li>Record: {{rules.pointsPerRecord}} punti ogni volta che una seduta supera il tuo massimale stimato su un esercizio.</li>
      <li>Forza relativa: {{rules.pointsPerBodyweightMultiple}} punti per ogni multiplo del peso corporeo, sommando panca piana, squat e stacco da terra.</li>
      <li>Livello: parte intera di √(punti ÷ {{dec(rules.levelDivisor)}}). Il prossimo livello arriva a {{fmt(p.nextLevelPoints)}} punti.</li>
    </ul>
    <div class="al-table" role="table" aria-label="Ranghi">
      @for(rank of ranks; track rank.name; let i = $index){<div role="row" [class.on]="i===p.rankIndex"><span role="cell">{{rank.name}}</span><span role="cell">{{rank.requirement}}</span><span role="cell">{{fmt(rank.points)}} pt</span></div>}
    </div>
    <p>Ogni rango ha tre gradi (I, II, III) che dividono in parti uguali i punti fino al rango successivo.</p>
  </details>
  }
</section>}`,
  styles: [`
.al{position:relative;padding:18px 20px;margin:14px 0}
.al-new{margin:0 0 10px;padding:6px 10px;display:inline-block;border-radius:8px;background:color-mix(in srgb,var(--accent) 16%,transparent);color:var(--accent-text,var(--accent));font-size:12px;font-weight:650;letter-spacing:.04em;animation:al-in .6s cubic-bezier(.16,1,.3,1)}
@keyframes al-in{from{opacity:0;transform:translateY(-6px)}}
.al-top{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px;align-items:end}
.al-over{margin:0;font-size:12px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
h2{margin:4px 0 0;font-size:24px;line-height:1.1;font-weight:650;letter-spacing:-.02em}
.al-level{text-align:right;color:var(--muted);font-size:12px}
.al-level strong{display:block;color:var(--text);font-size:36px;line-height:1;font-weight:600;font-variant-numeric:tabular-nums}
.al-bar{height:6px;margin:14px 0 8px;border-radius:4px;background:color-mix(in srgb,var(--text) 10%,transparent);overflow:hidden}
.al-bar i{display:block;height:100%;border-radius:inherit;background:linear-gradient(90deg,var(--accent),color-mix(in srgb,var(--accent) 55%,#fff));transition:width 1s cubic-bezier(.16,1,.3,1)}
.al-next{margin:0;font-size:14px;color:var(--muted);line-height:1.45}
.al-next b{color:var(--text);font-weight:600}
.al-parts{list-style:none;margin:14px 0 0;padding:0}
.al-parts li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px;padding:9px 0;border-top:1px solid color-mix(in srgb,var(--text) 10%,transparent);font-size:14px}
.al-parts b{font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap}
.al-tb{display:none}
/* stile 3D: cristallo, barra a flusso e barre delle componenti */
.al-3d{padding:24px}
.al-3d .al-parts li{border-top:0;padding:6px 0}
.al-3d .al-tb{display:block;grid-column:1/-1;height:5px;border-radius:4px;background:linear-gradient(90deg,var(--accent),color-mix(in srgb,var(--accent) 55%,#fff)) 0 0/var(--w,0%) 100% no-repeat,color-mix(in srgb,var(--text) 7%,transparent)}
.al-3d .al-bar{height:10px;border-radius:8px}
.al-3d .al-level strong{font-size:44px}
.al-3d h2{font-size:32px}
.al-goals{margin-top:16px;padding-top:14px;border-top:1px solid color-mix(in srgb,var(--text) 10%,transparent)}
.al-goals-head{display:flex;justify-content:space-between;align-items:baseline;gap:12px;margin:0 0 6px;font-size:14px}
.al-goals-head span{color:var(--muted);font-size:13px;font-variant-numeric:tabular-nums}
.al-goals ul{list-style:none;margin:0;padding:0;display:grid;gap:2px}
.al-goals li{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:12px;align-items:center;padding:8px 0;font-size:14px}
.al-goals li b{display:block;font-weight:600}
.al-goals li small{display:block;color:var(--muted);font-size:13px;font-variant-numeric:tabular-nums}
.al-goals li strong gt-icon{width:18px;height:18px}
.al-goals li strong{font-weight:650;font-variant-numeric:tabular-nums;color:var(--accent-text,var(--accent))}
.al-goal-ico{display:grid;place-items:center;width:36px;height:36px;border-radius:10px;color:var(--accent-text,var(--accent));background:color-mix(in srgb,var(--accent) 12%,transparent)}
.al-goal-ico.x3-hex{width:40px;height:46px;border-radius:0}
.al-goal-ico gt-icon{width:18px;height:18px}
.al-goal-bar{display:block;height:3px;margin-top:6px;border-radius:2px;background:color-mix(in srgb,var(--text) 9%,transparent);overflow:hidden}
.al-goal-bar i{display:block;height:100%;border-radius:inherit;background:var(--accent)}
.al-how{margin-top:10px;font-size:14px}
.al-how summary{min-height:44px;display:flex;align-items:center;cursor:pointer;font-weight:600;color:var(--accent-text,var(--accent))}
.al-how p{color:var(--muted);line-height:1.5}
.al-how ul{padding-left:18px;line-height:1.5}
.al-table{display:grid;margin:10px 0}
.al-table>div{display:grid;grid-template-columns:minmax(64px,auto) minmax(0,1fr) auto;gap:10px;padding:8px 0;border-top:1px solid color-mix(in srgb,var(--text) 10%,transparent)}
.al-table>div span:last-child{white-space:nowrap;font-variant-numeric:tabular-nums}
.al-table>div.on{color:var(--accent-text,var(--accent));font-weight:600}
@media (prefers-reduced-motion:reduce){.al-new{animation:none}.al-bar i{transition:none}}
`],
})
export class AthleteLevelComponent {
  private store = inject(Store);
  private sound = inject(UiSoundService);
  readonly compact = input(false);
  readonly rules = PROGRESSION_RULES;
  readonly ranks = RANKS;
  readonly p = computed(() => this.store.ready() ? computeProgression(this.store.data()) : null);
  readonly pct = computed(() => Math.round((this.p()?.progress ?? 0) * 100));
  readonly celebrate = signal(false);
  private immersiveFx = inject(ImmersiveService, { optional: true });
  /** Prossimi tre traguardi (o, se sono tutti raggiunti, gli ultimi tre). */
  readonly goals = computed(() => {
    const all = this.p()?.milestones ?? [], next = all.filter((m) => !m.achieved);
    return (next.length ? next : all.filter((m) => m.achieved)).slice(0, 3);
  });
  readonly goalsTitle = computed(() => this.goals().some((m) => !m.achieved) ? 'Prossimi traguardi' : 'Ultimi traguardi');
  readonly achieved = computed(() => (this.p()?.milestones ?? []).filter((m) => m.achieved).length);
  icon(goal: Milestone) { return goal.kind === 'sessions' ? 'calendar' : goal.kind === 'streak' ? 'fire' : goal.kind === 'records' ? 'trophy' : 'strength'; }
  percent(value: number) { return Math.round(value * 100); }
  dateShort(date?: string) { return date ? new Date(date + 'T12:00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'short' }) : ''; }
  private theme = inject(ThemeService, { optional: true });
  readonly immersive = computed(() => this.theme?.config().style === '3d');
  share(value: number) { const p = this.p(); if (!p) return '0%'; const max = Math.max(1, p.parts.consistency, p.parts.volume, p.parts.records, p.parts.strength) * 1.25; return (value / max * 100).toFixed(1) + '%'; }
  constructor() {
    // Celebrazione breve e non bloccante quando il livello sale rispetto all'ultima visita.
    effect(() => {
      const p = this.p(), key = SEEN_KEY + this.store.archiveKey();
      if (!p) return;
      untracked(() => {
        let seen: number | null = null;
        try { const raw = localStorage.getItem(key); seen = raw === null ? null : Number(raw); } catch { return; }
        if (seen !== null && p.level > seen) {
          this.celebrate.set(true);
          this.sound.play('level');
          this.immersiveFx?.celebrate({ kind: 'level', title: `Livello ${p.level}`, detail: `${formatNumber(p.points)} punti · ${p.rank}` });
        }
        try { localStorage.setItem(key, String(p.level)); } catch { /* solo celebrazione */ }
      });
    });
  }
  fmt(value: number) { return formatNumber(value); }
  dec(value: number) { return formatNumber(value, 2); }
  round(value: number) { return Math.round(value); }
}
