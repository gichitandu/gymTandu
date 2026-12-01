import { Injectable, NgZone, inject } from '@angular/core';
import { ImmersiveService } from './immersive';

export type UiSound = 'tap' | 'toggle' | 'set' | 'rest' | 'record' | 'level';
export const UI_SOUND_LABELS: Record<UiSound, string> = {
  tap: 'Tocco', toggle: 'Interruttore', set: 'Serie registrata', rest: 'Fine recupero', record: 'Record personale', level: 'Nuovo livello',
};

/**
 * Suoni dell'interfaccia: un'unica famiglia di toni puliti, filtrati passa-basso, sotto i 150 ms.
 * Spenti di default; non si usa la vibrazione, che su iPhone non è disponibile.
 */
@Injectable({ providedIn: 'root' })
export class UiSoundService {
  private immersive = inject(ImmersiveService);
  private context: AudioContext | null = null;
  private master: GainNode | null = null;

  constructor() {
    if (typeof document === 'undefined') return;
    inject(NgZone).runOutsideAngular(() => document.addEventListener('pointerdown', (event) => {
      if (!this.immersive.settings().sounds) return;
      const target = event.target as Element | null;
      if (target?.closest?.('[role=switch],input[type=checkbox],input[type=radio]')) this.play('toggle');
      else if (target?.closest?.('button,a[href],[role=button],[role=tab]')) this.play('tap');
    }, { passive: true, capture: true }));
  }

  play(kind: UiSound, force = false) {
    if (!force && !this.immersive.settings().sounds) return;
    const context = this.audio();
    if (!context) return;
    try {
      const tone = (frequency: number, at: number, duration: number, type: OscillatorType = 'sine', gain = 0.18, detune = 0) => {
        const oscillator = context.createOscillator(), volume = context.createGain(), start = context.currentTime + at;
        oscillator.type = type; oscillator.frequency.value = frequency; oscillator.detune.value = detune;
        volume.gain.setValueAtTime(0, start);
        volume.gain.linearRampToValueAtTime(gain, start + 0.008);
        volume.gain.exponentialRampToValueAtTime(0.0001, start + duration);
        oscillator.connect(volume).connect(this.master!);
        oscillator.start(start); oscillator.stop(start + duration + 0.02);
      };
      switch (kind) {
        case 'tap': tone(1320, 0, 0.045, 'sine', 0.1); break;
        case 'toggle': tone(880, 0, 0.05, 'sine', 0.12); tone(1175, 0.045, 0.06, 'sine', 0.1); break;
        case 'set': tone(660, 0, 0.11, 'triangle', 0.16); tone(990, 0, 0.11, 'sine', 0.08); break;
        case 'rest': tone(784, 0, 0.07, 'sine', 0.14); tone(1046, 0.07, 0.08, 'sine', 0.12); break;
        case 'record': [523, 659, 784].forEach((f, i) => tone(f, i * 0.04, 0.07, 'triangle', 0.13)); tone(1568, 0.09, 0.06, 'sine', 0.04); break;
        case 'level': [523, 784, 1046].forEach((f) => { tone(f, 0, 0.15, 'triangle', 0.1, -4); tone(f, 0, 0.15, 'sine', 0.06, 4); }); tone(1568, 0.06, 0.09, 'sine', 0.05); break;
      }
    } catch { /* l'audio non è essenziale */ }
  }

  private audio(): AudioContext | null {
    if (!this.context) {
      try {
        const Audio = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Audio) return null;
        this.context = new Audio();
        this.master = this.context.createGain();
        const filter = this.context.createBiquadFilter();
        filter.type = 'lowpass'; filter.frequency.value = 3400;
        this.master.connect(filter).connect(this.context.destination);
      } catch { return null; }
    }
    this.master!.gain.value = this.immersive.settings().volume / 100 * 0.5;
    if (this.context.state === 'suspended') void this.context.resume();
    return this.context;
  }
}
