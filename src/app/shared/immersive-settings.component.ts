import { Component, computed, inject } from '@angular/core';
import { ImmersiveService, type ImmersiveSettings } from '../services/immersive';
import { ThemeService } from '../services/theme';
import { UI_SOUND_LABELS, UiSoundService, type UiSound } from '../services/ui-sound';
import type { SceneIntensity, SceneKind } from '../services/immersive';

/** Opzioni dell'esperienza immersiva e dei suoni. Valgono su questo dispositivo. */
@Component({
  selector: 'gt-immersive-settings',
  standalone: true,
  template: `
<section class="im" aria-labelledby="im-title">
  <h3 id="im-title">Esperienza 3D</h3>
  <p class="im-note">@if(theme.immersive()){Attiva con lo stile 3D. Le scelte valgono su questo dispositivo.}@else{Scegli lo stile «3D» per lo sfondo spaziale e le particelle. I suoni funzionano con ogni stile.}</p>
  <div class="im-list">
    <div class="im-row im-block" [class.off]="!theme.immersive()"><span><strong id="im-sc">Scena dello sfondo</strong><small>{{settings().scene==='universo' ? 'Universo 3D: pianeta, nebulosa e polvere che segue il dito' : 'Orbita: galassia con onde, scia e buco nero al tocco'}}</small></span>
      <div class="im-seg im-seg2" role="group" aria-labelledby="im-sc">@for(kind of scenes; track kind.value){<button type="button" [attr.aria-pressed]="settings().scene===kind.value" [disabled]="!theme.immersive()" (click)="set({scene: kind.value})">{{kind.label}}</button>}</div></div>
    <div class="im-row" [class.off]="!theme.immersive()"><span id="im-bg"><strong>Sfondo spaziale</strong><small>{{light() ? 'Polvere e costellazioni sottili nel colore del tema' : 'Stelle a strati, nebulosa lenta, pianeta all’orizzonte'}}</small></span>
      <button type="button" class="im-sw" role="switch" aria-labelledby="im-bg" [attr.aria-checked]="settings().background" [disabled]="!theme.immersive()" (click)="set({background: !settings().background})"></button></div>
    <div class="im-row" [class.off]="!theme.immersive()"><span id="im-pt"><strong>Particelle</strong><small>Scia del puntatore e impulso al tocco, mai sopra i campi</small></span>
      <button type="button" class="im-sw" role="switch" aria-labelledby="im-pt" [attr.aria-checked]="settings().particles" [disabled]="!theme.immersive()" (click)="set({particles: !settings().particles})"></button></div>
    <div class="im-row im-block" [class.off]="!theme.immersive()"><strong id="im-int">Intensità</strong>
      <div class="im-seg" role="group" aria-labelledby="im-int">@for(level of levels; track level.value){<button type="button" [attr.aria-pressed]="settings().intensity===level.value" [disabled]="!theme.immersive()" (click)="set({intensity: level.value})">{{level.label}}</button>}</div></div>
    <div class="im-row"><span id="im-snd"><strong>Suoni dell'interfaccia</strong><small>Conferme brevi e morbide, sotto i 150 ms</small></span>
      <button type="button" class="im-sw" role="switch" aria-labelledby="im-snd" [attr.aria-checked]="settings().sounds" (click)="set({sounds: !settings().sounds})"></button></div>
    <label class="im-row im-range" [class.off]="!settings().sounds"><span>Volume</span>
      <input type="range" min="0" max="100" step="5" [value]="settings().volume" [disabled]="!settings().sounds" (input)="set({volume: +$any($event.target).value})" (change)="sound.play('set', true)" aria-label="Volume dei suoni"/>
      <span class="im-num">{{settings().volume}}%</span></label>
    <div class="im-row im-block"><strong>Ascolta</strong>
      <div class="im-chips">@for(item of sounds; track item.value){<button type="button" (click)="sound.play(item.value, true)">{{item.label}}</button>}</div></div>
  </div>
  @if(immersive.reducedMotion){<p class="im-note">«Riduci movimento» è attivo nel sistema: la scena resta ferma e la scia è disattivata.</p>}
</section>`,
  styles: [`
.im{margin-top:20px}
h3{margin:0 0 4px;font-size:16px;font-weight:650}
.im-note{margin:0 0 12px;color:var(--muted);font-size:13px;line-height:1.45}
.im-list{border-radius:16px;background:var(--card);box-shadow:inset 0 0 0 1px var(--line);overflow:hidden}
.im-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:16px;align-items:center;min-height:60px;padding:12px 16px}
.im-row+.im-row{border-top:1px solid var(--line)}
.im-row.off{opacity:.5}
.im-row span{min-width:0}
.im-row strong{display:block;font-weight:600}
.im-row small{display:block;color:var(--muted);font-size:13px;line-height:1.4;margin-top:2px}
.im-block{grid-template-columns:minmax(0,1fr);gap:10px}
.im-range{grid-template-columns:auto minmax(0,1fr) 44px}
.im-num{text-align:right;font-variant-numeric:tabular-nums;color:var(--muted);font-size:13px}
.im-sw{flex:none;position:relative;width:52px;height:44px;padding:0;margin:0;border:0;background:none;cursor:pointer}
/* il bottone è l'area di tocco (44 px); binario e pomello sono disegnati qui sotto */
.im-sw::before{content:"";position:absolute;left:0;top:calc(50% - 15.5px);width:51px;height:31px;border-radius:999px;background:color-mix(in srgb,var(--text) 18%,transparent);transition:background-color .2s}
.im-sw::after{content:"";position:absolute;left:2px;top:calc(50% - 13.5px);width:27px;height:27px;border-radius:50%;background:#fff;box-shadow:0 2px 5px #0000004d;transition:transform .32s cubic-bezier(.16,1,.3,1)}
.im-sw[aria-checked=true]::before{background:var(--accent)}
.im-sw[aria-checked=true]::after{transform:translateX(20px)}
button:focus-visible,input[type=range]:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
input[type=range]{width:100%;accent-color:var(--accent);min-height:44px}
.im-seg{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));padding:3px;border-radius:12px;background:color-mix(in srgb,var(--text) 6%,transparent)}
.im-seg button,.im-chips button{min-height:44px;border:0;border-radius:9px;background:none;color:var(--muted);font:inherit;font-size:14px;font-weight:560;cursor:pointer}
.im-seg button[aria-pressed=true]{background:var(--card);color:var(--text);box-shadow:0 1px 2px #0000001f,inset 0 0 0 1px var(--line)}
.im-seg2{grid-template-columns:repeat(2,minmax(0,1fr))}
.im-chips{display:flex;flex-wrap:wrap;gap:8px}
.im-chips button{padding:0 14px;color:var(--text);background:color-mix(in srgb,var(--text) 6%,transparent);box-shadow:inset 0 0 0 1px var(--line)}
button:disabled,input:disabled{cursor:default}
`],
})
export class ImmersiveSettingsComponent {
  readonly immersive = inject(ImmersiveService);
  readonly theme = inject(ThemeService);
  readonly sound = inject(UiSoundService);
  readonly settings = this.immersive.settings;
  readonly light = computed(() => this.theme.isLight());
  readonly levels: { value: SceneIntensity; label: string }[] = [
    { value: 'sobria', label: 'Sobria' }, { value: 'standard', label: 'Standard' }, { value: 'piena', label: 'Piena' },
  ];
  readonly scenes: { value: SceneKind; label: string }[] = [{ value: 'orbita', label: 'Orbita' }, { value: 'universo', label: 'Universo 3D' }];
  readonly sounds = (Object.keys(UI_SOUND_LABELS) as UiSound[]).map((value) => ({ value, label: UI_SOUND_LABELS[value] }));
  set(patch: Partial<ImmersiveSettings>) { this.immersive.update(patch); }
}
