import { DestroyRef, Injectable, NgZone, effect, inject, signal, untracked } from '@angular/core';
import { NavigationEnd, NavigationStart, Router } from '@angular/router';
import { ThemeService } from './theme';
import { isHubUrl } from '../hub/hub-access';
import type { OrbitaColors, OrbitaScene } from './orbita-scene';
import type { ImmersiveScene } from './immersive-scene';
import { animateOrbitaLogo, orbitaLogoMarkup } from '../shared/orbita-draw';
export type SceneIntensity = 'sobria' | 'standard' | 'piena';
/** «orbita»: galassia 2D con effetti al tocco. «universo»: scena 3D con pianeta, nebulosa e polvere interattiva. */
export type SceneKind = 'orbita' | 'universo';

/** Preferenze dell'esperienza immersiva: legate al dispositivo, perché dipendono dalle sue prestazioni. */
export interface ImmersiveSettings {
  background: boolean;
  particles: boolean;
  sounds: boolean;
  volume: number;
  intensity: SceneIntensity;
  scene: SceneKind;
}
export const IMMERSIVE_SETTINGS_KEY = 'gymtrack-immersive-v1';
export const DEFAULT_IMMERSIVE: ImmersiveSettings = { background: true, particles: true, sounds: false, volume: 35, intensity: 'standard', scene: 'orbita' };

export function readImmersiveSettings(raw: string | null): ImmersiveSettings {
  try {
    const value = JSON.parse(raw || 'null') as Partial<ImmersiveSettings> | null;
    if (!value || typeof value !== 'object') return { ...DEFAULT_IMMERSIVE };
    return {
      background: typeof value.background === 'boolean' ? value.background : DEFAULT_IMMERSIVE.background,
      particles: typeof value.particles === 'boolean' ? value.particles : DEFAULT_IMMERSIVE.particles,
      sounds: typeof value.sounds === 'boolean' ? value.sounds : DEFAULT_IMMERSIVE.sounds,
      volume: typeof value.volume === 'number' && value.volume >= 0 && value.volume <= 100 ? Math.round(value.volume) : DEFAULT_IMMERSIVE.volume,
      intensity: value.intensity === 'sobria' || value.intensity === 'piena' || value.intensity === 'standard' ? value.intensity : DEFAULT_IMMERSIVE.intensity,
      scene: value.scene === 'universo' || value.scene === 'orbita' ? value.scene : DEFAULT_IMMERSIVE.scene,
    };
  } catch {
    return { ...DEFAULT_IMMERSIVE };
  }
}

type SceneOptionsLite = { intensity: SceneIntensity; particles: boolean; reducedMotion: boolean };
/** Scena 3D con pianeta usata come sfondo: gli effetti propri di Orbita (onde, scia, buco nero…) non esistono e restano inerti. */
function universeAdapter(scene: ImmersiveScene, accent: () => OrbitaColors, options: () => Omit<SceneOptionsLite, 'colors'>): OrbitaScene {
  const noop = () => {};
  return {
    update: () => scene.update({ ...options(), colors: { ...accent(), text: getComputedStyle(document.body).getPropertyValue('--text').trim() || '#E8EDF5' }, small: innerWidth < 760 || matchMedia('(pointer: coarse)').matches }), region: noop, setFocus: (f) => scene.setFocus(f), warp: () => scene.warp(),
    parallax: (x, y) => scene.pointer((x + .5) * innerWidth, (y + .5) * innerHeight),
    ripple: noop, kick: noop, trail: noop, clearTrail: noop, holdStart: noop, holdMove: noop, holdEnd: noop, holding: () => false,
    comet: noop, sparks: noop, supernova: noop, chalk: noop, well: noop,
    pause: () => scene.pause(), resume: () => scene.resume(), dispose: () => scene.dispose(),
  };
}

/** Zone in cui scia e buco nero non compaiono mai: campi, bottoni, link e registrazione delle serie. */
const QUIET = 'input,textarea,select,[contenteditable],gt-active-workout,[data-fx-quiet],dialog[open]';
const INTERACTIVE = QUIET + ',button,a,label,summary,[role=button],[role=tab],[role=slider],[tabindex]:not([tabindex="-1"]),mat-slider,canvas[data-fx-own]';
/** Pulsanti principali: al tocco liberano scintille dal cerchio d'azione. */
const PRIMARY = '.su-primary,.x3-pri,.o-pri,button.primary,.entry-primary';

/** Regione della galassia per ogni pagina dell'app. */
export function sceneRegion(url: string): string {
  const path = (url || '/').split(/[?#]/, 1)[0] || '/';
  if (path === '/') return 'home';
  if (/^\/sessione/.test(path)) return 'seduta';
  if (/^\/(piani|piano\/|importa-excel|gruppo)/.test(path)) return 'schede';
  if (/^\/anteprima-allenamento/.test(path)) return 'esercizio';
  if (/^\/catalogo/.test(path)) return 'catalogo';
  if (/^\/esercizio\//.test(path)) return 'esercizio';
  if (/^\/calendario/.test(path)) return 'calendario';
  if (/^\/(allenamenti|recupera-allenamenti)/.test(path)) return 'storico';
  if (/^\/progressi/.test(path)) return 'progressi';
  if (/^\/universo/.test(path)) return 'universo';
  if (/^\/(analisi|focus-muscolare)/.test(path)) return 'analisi';
  if (/^\/recupero/.test(path)) return 'benessere';
  if (/^\/coach/.test(path)) return 'coach';
  if (/^\/riepilogo\//.test(path)) return 'riepilogo';
  if (/^\/alimentazione/.test(path)) return 'pasti';
  if (/^\/profilo/.test(path)) return 'profilo';
  return 'servizio';
}

/**
 * Scena «Orbita» dello stile 3D: sfondo galattico, scia, onde, buco nero e comete.
 * Tutto gira fuori dalla change detection di Angular e si ferma quando la pagina non è visibile.
 */
@Injectable({ providedIn: 'root' })
export class ImmersiveService {
  private zone = inject(NgZone);
  private theme = inject(ThemeService);
  private router = inject(Router, { optional: true });
  readonly settings = signal<ImmersiveSettings>(this.load());
  readonly active = signal(false);
  /** GT Hub e GT Garage hanno la propria cornice: lo stile 3D vale solo per GymTrack. */
  private readonly gym = signal(true);
  readonly reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  private scene: OrbitaScene | null = null;
  private sceneKind: SceneKind = 'orbita';
  private loading: Promise<void> | null = null;
  private sceneCanvas: HTMLCanvasElement | null = null;
  private fxCanvas: HTMLCanvasElement | null = null;
  private focus = false;
  private region = 'home';
  private listening = false;
  private navFrom: DOMRect | null = null;
  private topbar: HTMLElement | null = null;

  constructor() {
    if (typeof document === 'undefined') return;
    effect(() => {
      const on = this.theme.config().style === '3d' && this.gym(), settings = this.settings();
      this.theme.systemLight();
      this.theme.config();
      untracked(() => this.sync(on, settings));
    });
    this.router?.events.subscribe((event) => {
      if (event instanceof NavigationStart) {
        this.navFrom = this.navIcon()?.getBoundingClientRect() ?? null;
        if (event.url.startsWith('/sessione') && !this.focus && this.scene) this.scene.warp();
      }
      if (event instanceof NavigationEnd) {
        const url = event.urlAfterRedirects;
        this.gym.set(!isHubUrl(url));
        this.setFocus(url.startsWith('/sessione'));
        this.region = sceneRegion(url);
        this.scene?.region(this.region);
        this.navComet();
        setTimeout(() => this.paintTopbar(), 60);
      }
    });
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  update(patch: Partial<ImmersiveSettings>) {
    const next = { ...this.settings(), ...patch };
    this.settings.set(next);
    try { localStorage.setItem(IMMERSIVE_SETTINGS_KEY, JSON.stringify(next)); } catch { /* preferenza solo di sessione */ }
  }

  private load(): ImmersiveSettings {
    try { return readImmersiveSettings(localStorage.getItem(IMMERSIVE_SETTINGS_KEY)); } catch { return { ...DEFAULT_IMMERSIVE }; }
  }

  private colors(): OrbitaColors {
    const style = getComputedStyle(document.body);
    const read = (name: string, fallback: string) => {
      const value = style.getPropertyValue(name).trim();
      return /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback;
    };
    return { background: read('--bg', '#02060C'), accent: read('--accent', '#0DD9FF'), light: document.body.classList.contains('light'), neutral: document.body.dataset['themePalette'] === 'nero' };
  }

  private options() {
    const s = this.settings();
    return { colors: this.colors(), reducedMotion: this.reducedMotion, particles: s.particles, intensity: s.intensity };
  }

  private sync(on: boolean, settings: ImmersiveSettings) {
    this.active.set(on);
    document.body.classList.toggle('orbita', on);
    document.body.classList.toggle('immersive-space', on && settings.background);
    if (!on) { this.stop(); return; }
    this.zone.runOutsideAngular(() => {
      this.listen();
      this.boot();
      if (!settings.background || (this.scene && this.sceneKind !== settings.scene)) { this.disposeScene(); if (!settings.background) return; }
      // i colori del tema vengono applicati al body in modo sincrono: si leggono al fotogramma dopo
      requestAnimationFrame(() => {
        if (!this.active() || !this.settings().background) return;
        if (this.scene) { this.scene.update(this.options()); return; }
        if (this.loading) return;
        const sky = this.sceneCanvas ?? Object.assign(document.createElement('canvas'), { className: 'gt-space' });
        const fx = this.fxCanvas ?? Object.assign(document.createElement('canvas'), { className: 'gt-trail' });
        for (const c of [sky, fx]) c.setAttribute('aria-hidden', 'true');
        this.sceneCanvas = sky; this.fxCanvas = fx;
        if (!sky.isConnected) document.body.prepend(sky);
        if (!fx.isConnected) document.body.append(fx);
        const kind = this.settings().scene;
        if (kind === 'universo') {
          this.sceneKind = kind;
          this.loading = import('./immersive-scene').then(({ createImmersiveScene }) => {
            this.loading = null;
            if (!this.active() || !this.settings().background || this.settings().scene !== kind) return;
            try {
              const opts = () => ({ intensity: this.settings().intensity, particles: this.settings().particles, reducedMotion: this.reducedMotion });
              const native = createImmersiveScene(sky, { ...opts(), colors: { ...this.colors(), text: '#E8EDF5' }, small: innerWidth < 760 || matchMedia('(pointer: coarse)').matches });
              this.scene = universeAdapter(native, () => this.colors(), opts);
              this.scene.update(this.options());
              this.scene.setFocus(this.focus);
              document.body.classList.remove('immersive-fallback');
            } catch { document.body.classList.add('immersive-fallback'); }
          }).catch(() => { this.loading = null; document.body.classList.add('immersive-fallback'); });
          return;
        }
        this.sceneKind = kind;
        this.loading = import('./orbita-scene').then(({ createOrbitaScene }) => {
          this.loading = null;
          if (!this.active() || !this.settings().background || this.settings().scene !== kind) return;
          try {
            this.scene = createOrbitaScene(sky, fx, this.options());
            this.scene.region(this.region);
            this.scene.setFocus(this.focus);
            document.body.classList.remove('immersive-fallback');
          } catch {
            document.body.classList.add('immersive-fallback');
          }
        }).catch(() => { this.loading = null; document.body.classList.add('immersive-fallback'); });
      });
    });
  }

  // ---------- Effetti richiamabili dalle pagine (no-op fuori dallo stile 3D o con movimento ridotto) ----------
  /** Scintille in un punto dello schermo (tocco su un bottone, stella dei preferiti). */
  sparks(x: number, y: number, n?: number) { if (!this.focus) this.scene?.sparks(x, y, n); }
  sparksAt(element: Element | null | undefined, n?: number) { const r = element?.getBoundingClientRect(); if (r) this.sparks(r.left + r.width / 2, r.top + r.height / 2, n); }
  /** Lampo, onda d'urto e frammenti: record e momenti importanti. */
  supernova(x: number, y: number) { if (!this.focus) this.scene?.supernova(x, y); }
  supernovaAt(element: Element | null | undefined) { const r = element?.getBoundingClientRect(); if (r && r.width) this.supernova(r.left + r.width / 2, r.top + r.height / 2); }
  /** Polvere di magnesite che sale da un elemento (disco del riepilogo). */
  chalk(element: Element | null | undefined) { const r = element?.getBoundingClientRect(); if (r && !this.focus) this.scene?.chalk(r); }
  /** Comete piccole da un punto a un elemento: flussi dalla stella del coach alla risposta. */
  flow(x0: number, y0: number, target: Element, n = 26) {
    if (!this.scene || this.reducedMotion || this.focus) return;
    const t = target.getBoundingClientRect();
    for (let i = 0; i < n; i++) setTimeout(() => this.scene?.comet({ x0: x0 + (Math.random() - .5) * 20, y0: y0 + (Math.random() - .5) * 10, x1: t.left + 18 + Math.random() * Math.max(1, t.width - 36), y1: t.top + 8 + Math.random() * 12, q: true, s: .45 }), i * 28);
  }
  /** Buco nero guidato dal codice (Rigenera la proposta): si chiude con una supernova. */
  collapse(x: number, y: number, ms = 1300) {
    if (!this.scene || this.reducedMotion) return;
    this.scene.well(x, y, 40); this.scene.holdStart(x, y, true);
    setTimeout(() => this.scene?.holdEnd(), ms);
  }

  private navIcon() { return document.querySelector('gt-shell .bottom-nav a.selected :is(gt-icon,svg,.nav-icon)') as HTMLElement | null ?? document.querySelector('gt-shell .bottom-nav a.selected') as HTMLElement | null; }

  /** Cometa che vola tra le voci della barra in basso al cambio sezione. */
  private navComet() {
    const from = this.navFrom; this.navFrom = null;
    if (!from || !this.scene || this.focus || this.reducedMotion) return;
    setTimeout(() => {
      const to = this.navIcon()?.getBoundingClientRect();
      if (!to || !to.width || Math.abs(to.left - from.left) < 4) return;
      this.scene?.comet({ x0: from.left + from.width / 2, y0: from.top + from.height / 2, x1: to.left + to.width / 2, y1: to.top + to.height / 2 });
    }, 60);
  }

  /** Lampo breve a metà del salto iperspaziale. */
  private flash(delay = 380) {
    if (this.reducedMotion) return;
    setTimeout(() => {
      const flash = Object.assign(document.createElement('div'), { className: 'x3-flash' });
      flash.setAttribute('aria-hidden', 'true');
      document.body.append(flash);
      setTimeout(() => flash.remove(), 700);
    }, delay);
  }

  /**
   * Banner breve e non bloccante per i momenti chiave (record, nuovo livello), solo con lo stile 3D.
   * Il testo arriva dai dati: si scrive con textContent, mai come markup.
   */
  celebrate(event: { kind: 'record' | 'level'; title: string; detail: string }) {
    if (!this.active() || typeof document === 'undefined') return;
    this.zone.runOutsideAngular(() => {
      document.querySelector('.x3-toast')?.remove();
      const toast = document.createElement('div');
      toast.className = 'x3-toast x3-toast-' + event.kind;
      toast.setAttribute('role', 'status');
      toast.setAttribute('aria-live', 'polite');
      const path = event.kind === 'record'
        ? 'M8 3h8v5a4 4 0 0 1-8 0zM8 5H4v3a4 4 0 0 0 4 4m8-7h4v3a4 4 0 0 1-4 4m-4 0v6m-4 3h8m-4-3-3 3m3-3 3 3'
        : 'M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2zM19 2v4M21 4h-4';
      toast.innerHTML = `<span class="x3-toast-hex" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg></span><span class="x3-toast-text"><b></b><small></small></span>`;
      toast.querySelector('b')!.textContent = event.title;
      toast.querySelector('small')!.textContent = event.detail;
      document.body.append(toast);
      requestAnimationFrame(() => requestAnimationFrame(() => toast.classList.add('on')));
      if (event.kind === 'level') this.flash(0);
      setTimeout(() => { toast.classList.remove('on'); setTimeout(() => toast.remove(), 500); }, 2800);
    });
  }

  /** Avvio: logo che si disegna e tre righe di stato, una volta per sessione; un tocco lo salta. */
  private boot() {
    if (this.reducedMotion || document.querySelector('.x3-boot')) return;
    try { if (sessionStorage.getItem('gymtrack-3d-boot') === '1') return; sessionStorage.setItem('gymtrack-3d-boot', '1'); } catch { return; }
    const boot = document.createElement('div');
    boot.className = 'x3-boot';
    boot.setAttribute('role', 'status');
    boot.innerHTML = '<div class="x3-boot-logo"><div class="o-logo">' + orbitaLogoMarkup() + '</div></div>'
      + '<ol><li>Archivio sul dispositivo<em>pronto</em></li><li>Scena spaziale<em>caricata</em></li><li>GymTrack<em>attivo</em></li></ol>'
      + '<div class="x3-boot-bar"><i></i></div><p>Tocca per entrare</p>';
    document.body.append(boot);
    animateOrbitaLogo(boot);
    let closed = false;
    const close = () => { if (closed) return; closed = true; boot.classList.add('off'); setTimeout(() => boot.remove(), 800); };
    boot.addEventListener('click', close);
    boot.querySelectorAll('li').forEach((line, i) => setTimeout(() => line.classList.add('on'), 250 + i * 330));
    requestAnimationFrame(() => requestAnimationFrame(() => boot.classList.add('run')));
    setTimeout(close, 1700);
  }

  private setFocus(focus: boolean) {
    this.focus = focus;
    document.body.classList.toggle('immersive-focus', focus);
    this.scene?.setFocus(focus);
  }

  private disposeScene() {
    this.scene?.dispose();
    this.scene = null;
    this.sceneCanvas?.remove();
    this.sceneCanvas = null;
    this.fxCanvas?.remove();
    this.fxCanvas = null;
  }

  private stop() {
    this.disposeScene();
    document.body.classList.remove('orbita', 'immersive-space', 'immersive-fallback', 'immersive-focus');
    this.topbar?.remove(); this.topbar = null;
  }

  private listen() {
    if (this.listening) return;
    this.listening = true;
    const quiet = (target: EventTarget | null) => !!(target as Element | null)?.closest?.(QUIET);
    const interactive = (target: EventTarget | null) => !!(target as Element | null)?.closest?.(INTERACTIVE);
    // Nelle pagine con Shadow DOM (Coach) event.target è l'host: serve l'elemento toccato davvero.
    const hit = (event: Event) => (event.composedPath?.()[0] ?? event.target) as Element | null;
    let down = false, gestureFx = false, holdTimer = 0;
    const live = () => this.active() && !!this.scene && !this.focus && !this.reducedMotion;
    addEventListener('pointermove', (event) => {
      if (!this.active() || !this.scene) return;
      this.scene.parallax(event.clientX / innerWidth - .5, event.clientY / innerHeight - .5);
      if (this.scene.holding()) { this.scene.holdMove(event.clientX, event.clientY); return; }
      if (!live()) return;
      if (down || event.pointerType === 'mouse') this.tilt(event, hit(event));
      if (!this.settings().particles) return;
      if (down && gestureFx) this.scene.kick(event.clientX, event.clientY, 2.4, 70);
      const trailOk = down ? gestureFx : event.pointerType === 'mouse' && !interactive(hit(event));
      if (!trailOk) { this.scene.clearTrail(); return; }
      for (const e of event.getCoalescedEvents?.() ?? [event]) this.scene.trail(e.clientX, e.clientY);
    }, { passive: true });
    addEventListener('pointerdown', (event) => {
      down = true;
      if (!live()) return;
      gestureFx = !interactive(hit(event));
      if (!quiet(hit(event)) && this.settings().particles) this.scene!.ripple(event.clientX, event.clientY);
      clearTimeout(holdTimer);
      if (gestureFx && this.settings().particles) {
        const x = event.clientX, y = event.clientY;
        holdTimer = window.setTimeout(() => { if (down && live()) this.scene!.holdStart(x, y); }, 260);
      }
    }, { passive: true });
    const release = (cancel: boolean) => {
      down = false; gestureFx = false; clearTimeout(holdTimer);
      this.untilt();
      if (cancel) this.scene?.clearTrail();
      if (this.scene?.holding()) this.scene.holdEnd();
    };
    addEventListener('pointerup', () => release(false), { passive: true });
    // Lo scroll col dito genera pointercancel: la scia si ferma e non insegue lo scorrimento.
    addEventListener('pointercancel', () => release(true), { passive: true });
    addEventListener('click', (event) => {
      if (!live()) return;
      const target = hit(event);
      // flash della fotocamera su «Fotografa il pasto»
      if (target?.closest?.('[data-o-flash]')) {
        const flash = Object.assign(document.createElement('div'), { className: 'o-flash' });
        flash.setAttribute('aria-hidden', 'true'); document.body.append(flash);
        flash.animate([{ opacity: .9 }, { opacity: 0 }], { duration: 500 }).onfinish = () => flash.remove();
      }
      // scintilla sulla stella dei preferiti
      const star = target?.closest?.('.favorite-button,.catalog-favorite,.ex-favorite,[data-o-star],button[aria-label*="preferit" i]');
      if (star) { this.sparksAt(star, 10); (star as HTMLElement).animate?.([{ transform: 'scale(1.35)' }, { transform: 'scale(1)' }], { duration: 450, easing: 'cubic-bezier(.3,1.7,.5,1)' }); }
      const primary = target?.closest?.(PRIMARY) as HTMLElement | null;
      if (!primary || (primary as HTMLButtonElement).disabled) return;
      this.sparksAt(primary.querySelector('.o-go,gt-icon') ?? primary);
    }, { passive: true, capture: true });
    addEventListener('deviceorientation', (event) => {
      if (event.gamma == null || !this.scene || this.focus) return;
      this.scene.parallax(Math.max(-1, Math.min(1, event.gamma / 30)) * .5, Math.max(-1, Math.min(1, ((event.beta ?? 45) - 45) / 30)) * .5);
    }, { passive: true });
    // Barra compatta sfocata con il titolo della pagina quando si scorre.
    let ticking = false;
    addEventListener('scroll', () => {
      if (ticking) return; ticking = true;
      requestAnimationFrame(() => { ticking = false; this.paintTopbar(); });
    }, { passive: true });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.scene?.pause();
      else this.scene?.resume();
    });
  }

  private paintTopbar() {
    const show = this.active() && !this.focus && scrollY > 90 && this.region !== 'universo';
    if (!show && !this.topbar) return;
    if (!this.topbar) {
      this.topbar = Object.assign(document.createElement('div'), { className: 'o-topbar' });
      this.topbar.setAttribute('aria-hidden', 'true');
      this.topbar.append(document.createElement('span'));
      document.body.append(this.topbar);
    }
    if (show) {
      const title = (document.querySelector('gt-shell main [data-o-title]')?.getAttribute('data-o-title') || document.querySelector('gt-shell main h1')?.textContent || '').replace(/\s+/g, ' ').trim();
      this.topbar.firstElementChild!.textContent = title;
    }
    this.topbar.classList.toggle('on', show);
  }

  private tilted: HTMLElement | null = null;
  /** Inclinazione 3D del pannello sotto il dito o il puntatore, con riflesso che lo segue. */
  private tilt(event: PointerEvent, target: Element | null) {
    const panel = target?.closest?.(QUIET) ? null : target?.closest?.('gt-shell main :is(.x3-panel,.o-slab,.su-card,.card,.rc3-card,.ref-card,.o-tile,.o-portal)') as HTMLElement | null;
    if (this.tilted && this.tilted !== panel) this.untilt();
    if (!panel) return;
    const box = panel.getBoundingClientRect(), x = (event.clientX - box.left) / box.width, y = (event.clientY - box.top) / box.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) { this.untilt(); return; }
    panel.classList.add('x3-live');
    panel.style.setProperty('--x3-rx', ((0.5 - y) * 6).toFixed(2) + 'deg');
    panel.style.setProperty('--x3-ry', ((x - 0.5) * 7).toFixed(2) + 'deg');
    panel.style.setProperty('--x3-mx', (x * 100).toFixed(1) + '%');
    panel.style.setProperty('--x3-my', (y * 100).toFixed(1) + '%');
    this.tilted = panel;
  }
  private untilt() {
    if (!this.tilted) return;
    this.tilted.classList.remove('x3-live');
    this.tilted.style.removeProperty('--x3-rx');
    this.tilted.style.removeProperty('--x3-ry');
    this.tilted = null;
  }
}
