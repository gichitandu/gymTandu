import { DestroyRef, Directive, ElementRef, NgZone, effect, inject, input, untracked } from '@angular/core';
import { formatNumber } from '../services/athlete-level';

/**
 * Numero che scorre fino al valore: dal basso al primo ingresso, dal valore precedente quando cambia.
 * Gira fuori dalla change detection; con «Riduci movimento» mostra subito il valore finale.
 * L'elemento ospite non deve avere testo proprio: il contenuto lo scrive la direttiva.
 */
@Directive({ selector: '[gtCountUp]', standalone: true })
export class CountUpDirective {
  readonly gtCountUp = input.required<number>();
  readonly countDecimals = input(0);
  private element = inject<ElementRef<HTMLElement | SVGElement>>(ElementRef);
  private zone = inject(NgZone);
  private shown: number | null = null;
  private frame = 0;

  constructor() {
    effect(() => {
      const target = this.gtCountUp(), decimals = this.countDecimals();
      untracked(() => this.animate(Number.isFinite(target) ? target : 0, decimals));
    });
    inject(DestroyRef).onDestroy(() => cancelAnimationFrame(this.frame));
  }

  private animate(target: number, decimals: number) {
    const host = this.element.nativeElement, first = this.shown === null, from = this.shown ?? 0;
    this.shown = target;
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || from === target || typeof requestAnimationFrame !== 'function') { host.textContent = formatNumber(target, decimals); return; }
    cancelAnimationFrame(this.frame);
    const start = performance.now(), duration = first ? 1100 : 480;
    this.zone.runOutsideAngular(() => {
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / duration), eased = 1 - Math.pow(1 - t, 3);
        host.textContent = formatNumber(from + (target - from) * eased, decimals);
        if (t < 1) this.frame = requestAnimationFrame(step);
      };
      host.textContent = formatNumber(from, decimals);
      this.frame = requestAnimationFrame(step);
    });
  }
}
