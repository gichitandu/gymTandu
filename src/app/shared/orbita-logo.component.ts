import { Component, ElementRef, afterNextRender, inject } from '@angular/core';
import { animateOrbitaLogo, orbitaLogoMarkup } from './orbita-draw';

/** Logo «GT» dello stile 3D (pianeta, anello e satellite). La grafica e i colori sono in style-orbita.css. */
@Component({ selector: 'gt-orbita-logo', standalone: true, template: '' })
export class OrbitaLogoComponent {
  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    host.innerHTML = orbitaLogoMarkup();
    // la luna parte quando il logo è nella pagina
    afterNextRender(() => animateOrbitaLogo(host));
  }
}
